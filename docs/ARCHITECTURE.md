# AI Clearance — architecture

Ce document décrit le contrat entre les moteurs et l'interface, la responsabilité de chaque moteur, les flux
ajoutés par les objectifs bonus S1 à S10 (voir [`STRETCH-GOALS.md`](./STRETCH-GOALS.md)), les modes de défaillance
et les choix de sécurité. Fichiers de référence : `lib/protocol.ts`, `lib/engines/*`, `lib/notify.ts`,
`lib/memory-tool.ts`, `lib/mcp/*`, `app/api/run/route.ts`, `app/api/mcp/route.ts`, `app/api/docx/route.ts`,
`app/api/pptx/route.ts`.

## 1. Vue d'ensemble

```
Navigateur (War Room)                          Serveur Next.js (runtime Node.js)
─────────────────────                          ─────────────────────────────────
GET  /api/run  ──────────────────────────────▶ { engines: ["replay", "direct"?, "managed"?], protected }
POST /api/run  { RunRequest + memory + options } ▶ validation ─▶ resolveEngine ─▶ runEngine(ctx)
               ◀──────── text/event-stream ◀──── emit(RunEvent) … (heartbeat « : keep-alive » / 15 s)
                                                  replay  : runReplay(ctx)                 (notify scénarisés)
                                                  direct  : runDirect(withMessenger(ctx))  ─▶ Claude API
                                                  managed : runManaged(withMessenger(ctx)) ─▶ Managed Agents
POST /api/docx { dossier } ──────────────────▶ isDossier ─▶ buildDossierDocx ─▶ .docx (no-store)
POST /api/pptx { dossier } ──────────────────▶ isDossier ─▶ buildDossierPptx ─▶ .pptx (no-store)
POST /api/mcp  JSON-RPC 2.0 ◀── Claude Managed Agents, Claude Desktop / Code, tout client MCP
localStorage : mémoire « organisation » (par client) + « cabinet » (transverse), MemoryItem[]
Slack (facultatif) ◀── webhook entrant, postée par le Messager (moteurs live)
```

- Chaque moteur exporte `async function runX(ctx: EngineContext): Promise<void>` et pousse des `RunEvent` via
  `ctx.emit`, dans l'ordre, puis rend la main. `ctx.signal` est annulé quand le navigateur ferme la connexion.
- Le flux est sérialisé en SSE : `data: <json>\n\n` (`encodeSse`). L'en-tête `X-Clearance-Engine` indique le moteur
  effectivement retenu.
- `lib/protocol.ts` n'a aucune dépendance d'exécution : il est importé côté serveur et côté client.

## 2. Protocole d'événements (`RunEvent`)

Ordre canonique d'un run complet (tous les motifs actifs ; `[…]` = conditionnel) :

```
run.started → [memory.tool(view)…] → [memory.recalled]
→ coordinator.plan → handoff(brief)×4 (un seul message, S4)
→ agent.status / agent.tool / agent.delta / [mcp.call]… (4 spécialistes en parallèle, S5)
→ agent.output + handoff(report) par spécialiste → verdict.update (provisoire du Juriste)
→ [escalation aiact→senior → agent.status/agent.output(senior) → verdict.update]          (S8, une fois)
→ critic.challenge×n + handoff(challenge) → critic.verdict                                  (S2)
→ agent.status(revising) → agent.output + handoff(revision) → [verdict.update — le flip]
→ [escalation, si la révision rend la qualification haut risque et qu'aucune n'a eu lieu]
→ [vote.started → vote.ballot×3 → vote.result]                                              (S9)
→ [skill.applied (devoteam-voice)] → verdict.update (final) → dossier.ready                 (S1)
→ [deepdive.question → [mcp.call…] → deepdive.answer]×≤N → [dossier.appendix]               (S10)
→ [memory.tool(create / str_replace…)…] → memory.learned                                    (S3)
→ metrics → run.completed
```

`log`, `metrics` et `notify` (S6) peuvent arriver à tout moment. Un run se termine par **exactement un**
`run.completed` ou `run.error`. Dans le replay, l'escalade de CreditSense est jouée après la contre-expertise ; le
moteur direct peut la déclencher dès le premier passage du Juriste.

| Événement | Champs | Quand il est émis |
|---|---|---|
| `run.started` | `runId`, `engine`, `caseId`, `caseTitle`, `organisation`, `roster`, `startedAt` | Premier événement. Le roster contient le Messager ; l'associé·e senior rejoint la War Room sur `escalation`. |
| `coordinator.plan` | `summary`, `briefs[{agent, brief}]` | Le coordinateur a lu la fiche (et la mémoire) et préparé un brief par spécialiste. |
| `agent.status` | `agent`, `status`, `note?` | `idle`, `briefed`, `working`, `waiting`, `challenged`, `revising`, `done`, `error`. |
| `agent.delta` | `agent`, `text` | Texte en streaming (regroupé côté serveur ≈ 80 ms). |
| `agent.output` | `agent`, `text`, `headline` | Texte complet et faisant foi d'une contribution ; réémis après révision ou approfondissement. |
| `handoff` | `from`, `to`, `kind`, `label` | `brief`, `report`, `challenge`, `revision`. Les quatre `brief` partent ensemble (S4). |
| `agent.tool` | `agent`, `label` | Usage d'outil ou de skill digne d'être montré. |
| `memory.recalled` | `items` | La requête contient de la mémoire (deux portées possibles). |
| `memory.tool` | `agent`, `command`, `path` | S3 — l'agent a utilisé l'outil Memory (`view`, `create`, `str_replace`, `insert`, `delete`, `rename`) sur un fichier de `/memories` (direct) ou d'un memory store monté (managed). |
| `mcp.call` | `agent`, `server`, `tool`, `args`, `result` | S5 — appel au serveur `registre-ia` (arguments et résultat résumés en une ligne). |
| `escalation` | `from`, `to`, `reason` | S8 — le Juriste confie une qualification à haut risque à l'associé·e senior. |
| `critic.challenge` | `challenge {id, target, claim, issue, severity}` | Une contestation de l'auditeur (4 au maximum). |
| `critic.verdict` | `verdict` (`VALIDE` \| `A_REVOIR`), `summary` | Fin de la contre-expertise. |
| `verdict.update` | `verdict`, `riskClass`, `confidence`, `reason` | Jauge en direct : provisoire, escalade, révision (le **flip**), valeur finale. |
| `vote.started` | `voteId`, `question`, `voters[{voterId, stance, label}]` | S9 — arbitrage contesté soumis à 3 copies du Juriste. |
| `vote.ballot` | `voteId`, `voterId`, `stance`, `position`, `rationale` | Un bulletin `OUI` / `NON` / `NUANCE`. |
| `vote.result` | `voteId`, `decision`, `rationale`, `tally` | Synthèse du coordinateur ; reprise dans `Dossier.vote` et les conditions. |
| `skill.applied` | `agent`, `skill`, `label` | S1 — la skill `devoteam-voice` a façonné le dossier (badge « Voix Devoteam appliquée »). |
| `dossier.ready` | `dossier` (`Dossier`) | Le dossier structuré est prêt ; l'UI l'affiche et active Word et deck. |
| `deepdive.question` | `iteration`, `question`, `investigator` | S10 — « hypothèse la plus risquée », confiée à un spécialiste. |
| `deepdive.answer` | `iteration`, `answer`, `stop` | Constat ; `stop: true` clôt la boucle. |
| `dossier.appendix` | `deepDives` | Après `dossier.ready` : l'UI fusionne les approfondissements dans le dossier qu'elle détient. |
| `memory.learned` | `items` (avec `scope`) | Faits et leçons nouveaux ou modifiés ; le navigateur les fusionne par `key` dans la bonne portée. |
| `notify` | `channel`, `text`, `delivered` | S6 — ligne du Messager ; `delivered: true` si le webhook Slack l'a acceptée. |
| `metrics` | `elapsedMs`, `inputTokens`, `outputTokens`, `costUsd` | Périodiquement et en fin de run (Messager compris). Coût catalogue, affichage seulement. |
| `log` | `level`, `message`, `agent?` | Narration de la timeline ; `warn` pour les dégradations. |
| `run.completed` | `elapsedMs` | Fin normale. |
| `run.error` | `message`, `recoverable` | Fin anormale. |

Corps de `POST /api/run` (`RunRequest`) : `caseId`, `customSheet?` / `customOrganisation?` (si `caseId === "custom"`),
`engine?`, `memory?` (`MemoryItem[]`, `scope` `organisation` \| `cabinet`), `speed?` (replay), `accessCode?`,
`options?` (`RunOptions` : `firmVoice`, `vote`, `deepDive`, `escalation` — tous `true` par défaut).

## 3. Responsabilités des moteurs

### Routeur — `lib/engines/index.ts`

- `availableEngines()` : `replay` toujours ; `direct` si `ANTHROPIC_API_KEY` ou `ANTHROPIC_AUTH_TOKEN` (et, en
  production, `CLEARANCE_ACCESS_CODE` ou `CLEARANCE_ALLOW_OPEN_LIVE=1`) ; `managed` si en plus
  `MANAGED_COORDINATOR_ID` et `MANAGED_ENVIRONMENT_ID`.
- `resolveEngine(requested)` : le moteur demandé s'il est disponible, sinon `CLEARANCE_ENGINE`, sinon
  managed > direct > replay.
- `runEngine` enveloppe **les moteurs live seulement** avec le Messager (`withMessenger`) puis attend
  `settleMessenger` (vidage borné de la file) avant de fermer le flux, que le moteur ait réussi ou levé.

### Replay — `lib/engines/replay.ts` + `lib/replay/*`

- Joue un enregistrement écrit à la main (étapes `emit`, `wait`, `stream`, `output`, `parallel`, `usage`, `recall`,
  `branch`, `dynamic`) à travers le même contrat d'événements, S1 à S10 compris (`mcp.call`, `memory.tool`,
  `escalation`, vote, approfondissements, lignes `notify` scénarisées sur une file ordonnée).
- Déterministe (PRNG à graine fixe) ; `parallel` fait réellement avancer plusieurs pistes.
- `branch` / `dynamic` adaptent le déroulé à la mémoire reçue (portée organisation : le Copilote « se souvient » ;
  leçon cabinet « score suivi > 90 % » : l'Expert·e RGPD instruit l'art. 22 dès la première passe) et aux
  `RunOptions` (vote, voix, escalade, approfondissements désactivables).
- `speed` borné entre 0,25 et 20 ; métriques normalisées sur les totaux de l'enregistrement, au prorata des étapes
  effectivement jouées.

### Direct — `lib/engines/direct.ts` + `lib/engines/direct/*` (Messages API)

1. **Rappel + plan** : si la requête contient de la mémoire, le coordinateur reçoit l'outil Memory **en lecture
   seule** (`view` sur `/memories`, le fichier de l'organisation et `cabinet.md`) ; il peut faire un appel
   `rechercher_precedents` ; il rend les briefs (sortie structurée).
2. **Fan-out (S4)** : les quatre `handoff(brief)` sont émis ensemble ; un log mesure le temps d'envoi.
3. **Spécialistes en parallèle**, sur le modèle *specialist*, avec leur skill (bloc mis en cache), la mémoire qui les
   concerne et les **outils registre** (`lib/engines/direct/tools.ts`, `REGISTRY_ACCESS` : Juriste et senior →
   `rechercher_precedents`, `inventaire_ia` ; Cyber et Cloud → `registre_fournisseurs` ; coordinateur → tous).
   Chaque appel est exécuté localement par `callRegistryTool` et produit un `mcp.call`.
4. **Escalade (S8)** : dès qu'un `VERDICT_PROVISOIRE` du Juriste vaut `HAUT_RISQUE`, `A_QUALIFIER` ou `INTERDIT`
   (premier passage ou révision), une seule fois par run, l'associé·e senior (modèle *lead*, effort élevé)
   confirme ou corrige qualification et obligations ; son avis alimente la jauge et la suite.
5. **Auditeur (S2)**, puis **révisions** des spécialistes contestés (le flip).
6. **Vote (S9)** : le coordinateur décide s'il existe un arbitrage contesté (`CONTENTIOUS_SCHEMA`, question ou
   `null`) ; si oui, trois copies du Juriste (postures prudente / équilibrée / offensive, `BALLOT_SCHEMA`) votent en
   parallèle, le coordinateur synthétise ; la décision devient une condition « Arbitrage du vote : … ».
7. **Synthèse (S1)** : `Dossier` au format `DOSSIER_JSON_SCHEMA`, rédigé avec la skill `devoteam-voice` si
   `firmVoice` (puces `whatThisMeansForYou`, `voice: "devoteam"`), sinon voix neutre (puces vides) ; `vote` attaché
   par le moteur.
8. **Approfondissements (S10)** : boucle `runDeepDives` (`DEEPDIVE_SCHEMA`) — question, enquêteur, enquête avec
   outils registre, STOP ou question suivante ; au plus `CLEARANCE_DEEPDIVE_MAX` tours → `dossier.appendix`.
9. **Curateur (S3)** : le coordinateur, avec l'outil Memory en écriture, met à jour le fichier de l'organisation
   (≤ 6 faits) et `cabinet.md` (≤ 3 leçons anonymisées) ; le FS est relu et seuls les éléments nouveaux ou modifiés
   partent dans `memory.learned`.

Modèles par niveau : `CLEARANCE_MODEL_LEAD` (coordinateur, auditeur, senior), `CLEARANCE_MODEL_SPECIALIST`
(spécialistes, copies votantes), `CLEARANCE_MODEL_FAST` (Messager) ; défauts dans `DEFAULT_MODELS`
(`lib/agents.ts`). Le client SDK réessaie les erreurs transitoires ; `refusal`, `max_tokens` ou réponse vide = échec
explicite de l'agent. Test sans réseau : `scripts/direct-mock-test.ts` (client injecté).

### Managed — `lib/engines/managed.ts` + `scripts/setup-managed.ts`

- **Provisionnement** (idempotent) : environnement cloud à réseau limité (endpoints MCP autorisés seulement si le
  registre est attaché) ; sept skills via la Skills API ; memory store « cabinet » `ai-clearance-cabinet` ; si
  `CLEARANCE_PUBLIC_URL` est défini, serveur MCP `registre-ia` attaché **par URL** (`<url>/api/mcp`) au coordinateur,
  au Juriste, à l'Expert·e Cyber et à l'Architecte Cloud (vault *bearer* si `CLEARANCE_MCP_TOKEN`) ; six agents du
  roster (spécialistes sur *specialist*, auditeur et senior sur *lead*) ; coordinateur (*lead*, skills
  `clearance-method` + `devoteam-voice`). État dans `.managed.json`.
- **Run** : une session par run, budget = `CLEARANCE_MAX_COST_USD` (tous les fils compris), délai 12 min 30. Avant la
  session, le moteur résout les memory stores (cabinet + `ai-clearance-org-<slug>`) et les **ré-ensemence** depuis
  la mémoire du navigateur (qui reste la référence) ; ils sont montés dans la session. Le message de lancement
  porte les `RunOptions` et la consigne de fan-out : « délègue aux quatre spécialistes dans un SEUL message ».
- **Traduction** (`ManagedRunMapper`, pur et testable) : messages entre fils → `handoff` / `agent.output` ;
  `VERDICT_PROVISOIRE` → `verdict.update` ; `CHALLENGE|…` → `critic.challenge` ; message au senior ou
  `ESCALADE|…` → `escalation` ; `VOTE_QUESTION|…`, messages `POSTURE|<posture>`, `BULLETIN|…`, `VOTE_DECISION|…` →
  vote ; `APPROFONDISSEMENT|n|agent|question` et `CONSTAT|n|STOP/CONTINUE|…` → approfondissements ;
  `agent.mcp_tool_use` / `agent.mcp_tool_result` → `mcp.call` ; accès à `/mnt/memory/…` → `memory.tool` ;
  `<dossier>{json}</dossier>` → `skill.applied` + `verdict.update` + `dossier.ready` ; `<memory>{json}</memory>` →
  `memory.learned` (fusionné avec le contenu relu des stores).
- Outils approuvés en lecture seule (`read`, `glob`, `grep`) ; sessions jamais archivées ni supprimées (piste
  d'audit dans la Console) ; *workflow runs* (revues de portefeuille) relayés en `log`. Test sans réseau :
  `scripts/managed-mock-test.ts`.

## 4. Le Messager — `lib/notify.ts` (S6)

`withMessenger(ctx: EngineContext): EngineContext` renvoie un contexte dont `emit` :

1. transmet chaque événement tel quel (en ajoutant `messenger` au roster de `run.started` et le coût du Messager aux
   `metrics`) ;
2. en déduit un **jalon** (plan envoyé, rapport reçu avec sa conclusion, contestations, bascule du verdict,
   escalade, résultat du vote, dossier prêt, approfondissement) ;
3. place la ligne dans une **file ordonnée** (40 lignes au plus) : rédaction par le modèle *fast* (délai 6 s, 240
   caractères au plus), sinon gabarit ; émission `notify` ; POST sur `SLACK_WEBHOOK_URL` (https seulement, délai
   5 s) → `delivered` ;
4. retient `run.completed` jusqu'au vidage de la file (au plus 10 s ; après la fin du moteur, les lignes restantes
   sont écrites depuis les gabarits) ; `run.error` passe immédiatement et ferme le Messager.

Aucune erreur du Messager ne remonte au moteur ; rien n'est émis après la fin du run. Le replay n'est pas enveloppé.

## 5. La mémoire — FS virtuel de l'outil Memory (S3)

`lib/memory-tool.ts` implémente le côté client de l'outil Memory de Claude (`memory_20250818`, nom `memory`) :

- **Arborescence** : `/memories/organisations/<slug>.md` (slug ASCII de l'organisation) et `/memories/cabinet.md`.
  Une puce par fait : `- [clé] fait (agent)`.
- **Cycle de vie** : `MemoryFs.fromItems(request.memory, organisation)` au début du run ; commandes du modèle
  exécutées en mémoire ; `memoryItemsFromFs` puis `changedMemoryItems` à la fin → `memory.learned` avec `scope`.
  Le FS disparaît avec la requête ; le navigateur (`lib/memory.ts`, `localStorage`) est la seule persistance.
- **Garde-fous** : chemins normalisés, confinés à `/memories` (pas de `..`) ; limites `MEMORY_LIMITS` (chemin 200,
  fichier 16 000, total 64 000 caractères, 24 fichiers, fait 400, clé 100) ; commande invalide → erreur renvoyée au
  modèle, jamais une exception.
- **Côté navigateur** : stockage v2 `{ organisations: { <org>: items }, cabinet: items }` (lecture de la v1) ;
  40 faits au plus par liste ; à l'envoi, 40 éléments au plus dont 16 leçons du cabinet au plus.

## 6. Le serveur MCP `registre-ia` — `app/api/mcp/route.ts` (S5)

- **Transport** : MCP Streamable HTTP, sans état ni session (`Mcp-Session-Id` absent), JSON-RPC 2.0 en POST,
  réponses `application/json`. Versions acceptées : `2025-06-18` (annoncée), `2025-03-26`, `2024-11-05`.
- **Méthodes** : `initialize`, `ping`, `tools/list`, `tools/call` ; notifications (dont `notifications/initialized`)
  et réponses client → `202 Accepted` ; *batch* refusé (retiré en 2025-06-18) ; `GET` → `405`.
- **Outils** : `REGISTRY_TOOLS` (`lib/mcp/contract.ts`) ; exécution par `callRegistryTool` (`lib/mcp/registry.ts`),
  entrées validées (`validateRegistryInput`), erreurs métier renvoyées en `isError: true`.
- **Données fictives** : inventaire IA de Banque Hexagone (SIA-01 à SIA-09), décisions du comité (CIA-…), registre
  DORA (RI-…, dont RI-0042 : fournisseur LLM américain, avenant région UE en cours, clauses art. 30 en attente,
  stratégie de sortie absente), précédents anonymisés du cabinet (PREC-C-01 à 04).
- **Sécurité** : corps limité à 64 Ko (lecture en flux) ; contrôle de l'en-tête `Origin` (même hôte ou
  `CLEARANCE_MCP_ALLOWED_ORIGINS` ; absent = client non navigateur) ; jeton facultatif `CLEARANCE_MCP_TOKEN`
  (comparaison à temps constant) ; `Cache-Control: no-store`.

## 7. Livrables — `/api/docx` et `/api/pptx` (S7)

Les deux routes reçoivent `{ dossier }`, vérifient taille (1 Mo, lecture en flux) et forme (`isDossier`), normalisent
chaque champ (`normaliseDossier` partagé : tableaux manquants, énumérations inconnues, nombres non finis, caractères
interdits) et rendent un fichier sans état (`Cache-Control: no-store`). `lib/docx.ts` produit le dossier Word ;
`lib/pptx.ts` le deck exécutif de 5 diapositives (pptxgenjs, 16:9, textes tronqués à des budgets pour ne jamais
déborder). Charte : `docs/BRAND.md`.

## 8. Plafonds de coût et bornes

| Borne | Valeur | Où |
|---|---|---|
| Coût d'un run live | `CLEARANCE_MAX_COST_USD` (défaut 10 $) | Direct : compteur `UsageMeter`, vérifié avant escalade, vote et chaque approfondissement. Managed : budget de session (`max_list_cost`). |
| Approfondissements | `CLEARANCE_DEEPDIVE_MAX` (défaut 3 ; 0-5 en direct, 1-5 en managed) | Boucle S10 |
| Escalade | Une fois par run | S8 |
| Contestations | 4 au maximum | Skill `audit-challenge` |
| Lignes du Messager | 40 en file, 240 caractères | `lib/notify.ts` |
| Runs live simultanés | `CLEARANCE_MAX_LIVE_RUNS` (défaut 3) par instance | `/api/run` (429 au-delà) |
| Durée | `maxDuration = 800` s (route) ; 12 min 30 (session managed) | Plateforme / moteur |
| Tokens | `max_tokens` par étape | Direct |

Le dossier est livré **avant** les approfondissements : un plafond atteint à ce stade n'enlève rien au livrable.

## 9. Modes de défaillance et replis

| Situation | Comportement |
|---|---|
| Pas de clé API | Seul `replay` est proposé ; toute demande live retombe sur le replay. |
| Production sans `CLEARANCE_ACCESS_CODE` | Moteurs live fermés (sauf `CLEARANCE_ALLOW_OPEN_LIVE=1`). |
| Managed non configuré | `managed` absent ; repli direct puis replay. |
| Fiche personnalisée sans moteur live | `400`. |
| Un spécialiste échoue (direct) | Statut `error`, ligne `warn`, le run continue ; analyse « à vérifier » dans le dossier. |
| Le Juriste AI Act échoue | `run.error` : pas de dossier sans qualification AI Act. |
| Escalade en échec ou plafond atteint | Ligne `warn` ; la qualification du Juriste est conservée. |
| L'auditeur échoue | Ligne `warn`, synthèse sur les analyses initiales. |
| Une révision échoue | Le rapport initial est conservé. |
| Vote impossible (erreur, plafond) ou pas d'arbitrage contesté | Pas de vote ; le dossier n'a pas de `vote`. |
| Outil registre en erreur | `isError` renvoyé au modèle, qui poursuit sans la donnée. |
| Approfondissement en échec ou plafond atteint | Boucle arrêtée ; les tours déjà faits vont en annexe. |
| Curateur de mémoire en échec | Ligne `warn` ; le dossier est déjà livré. |
| Memory stores indisponibles (managed) | Le run continue sans le store ; le bloc `<memory>` porte ce qui est appris. |
| Slack lent ou en panne | `delivered: false` ; le run n'attend jamais plus de 5 s par ligne, ni plus de 10 s au total à la fin. |
| Modèle *fast* indisponible | Lignes du Messager tirées des gabarits. |
| Managed : budget atteint avant le dossier, flux coupé, pas de `<dossier>` | `run.error` récupérable ; session conservée. Budget atteint après le dossier : approfondissements arrêtés, run terminé normalement. |
| Navigateur déconnecté | `ctx.signal` annulé : appels API et session managed interrompus (un POST Slack en vol reste borné à 5 s) ; plus aucun événement. |
| Exception non gérée | La route émet `run.error` et ferme proprement le flux. |
| Pas de réseau sur scène | Replay servi en local ; vidéo de secours (voir `DEMO.md`). |

## 10. Sécurité

- **Clé API côté serveur uniquement** (routes `runtime = "nodejs"`) ; aucune variable `NEXT_PUBLIC_*` secrète.
- **Code d'accès** (`CLEARANCE_ACCESS_CODE`) pour les moteurs live ; replay ouvert.
- **Limites d'entrée** : fiche personnalisée 200 à 12 000 caractères ; `memory` ≤ 40 éléments aux champs bornés ;
  `speed` 0,25 à 20 ; `/api/docx` et `/api/pptx` ≤ 1 Mo ; `/api/mcp` ≤ 64 Ko ; chemins de l'outil Memory confinés.
- **Aucune persistance côté application** : ni fiche, ni dossier, ni mémoire. Exceptions voulues en mode managed :
  sessions et memory stores dans le compte Anthropic.
- **Mémoire cabinet** : partagée entre clients par construction ; le curateur a pour consigne de l'anonymiser. En
  production, ajouter une revue humaine avant publication d'une leçon et un stockage cloisonné par client.
- **Serveur MCP** : contrôle `Origin` (DNS rebinding), jeton facultatif, aucune donnée réelle ; en production, le
  brancher derrière l'authentification du SI (OAuth) et en lecture seule.
- **Webhook Slack** : https uniquement, contenu limité à des lignes d'avancement (pas de fiche) ; ne pas pointer un
  canal public pour des projets réels.
- **Données** : démo exclusivement fictive ; jamais de données client C2 / C3.
- **Contenu généré** affiché comme du texte ; livrables normalisés ; mention « Généré par IA — à valider par des
  experts humains ».
- **Moindre privilège des agents managed** : environnement à réseau limité ; outils en lecture seule.
