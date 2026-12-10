# AI Clearance — architecture

Ce document décrit le contrat entre les moteurs et l'interface, la responsabilité de chaque moteur, les modes de
défaillance et les choix de sécurité. Fichiers de référence : `lib/protocol.ts`, `lib/engines/*`,
`app/api/run/route.ts`, `app/api/docx/route.ts`.

## 1. Vue d'ensemble

```
Navigateur (War Room)                       Serveur Next.js (runtime Node.js)
─────────────────────                       ─────────────────────────────────
GET  /api/run  ───────────────────────────▶ { engines: ["replay", "direct"?, "managed"?], protected }
POST /api/run  { RunRequest } ────────────▶ validation ─▶ resolveEngine ─▶ runEngine(ctx)
               ◀──────── text/event-stream ◀── emit(RunEvent) ... (heartbeat « : keep-alive » / 15 s)
POST /api/docx { dossier } ───────────────▶ isDossier ─▶ buildDossierDocx ─▶ .docx (no-store)
localStorage : mémoire par organisation (MemoryItem[])
```

- Chaque moteur exporte `async function runX(ctx: EngineContext): Promise<void>` et pousse des `RunEvent` via
  `ctx.emit`, dans l'ordre, puis rend la main. `ctx.signal` est annulé quand le navigateur ferme la connexion.
- Le flux est sérialisé en SSE : `data: <json>\n\n` (`encodeSse`). L'en-tête `X-Clearance-Engine` indique le moteur
  effectivement retenu.
- `lib/protocol.ts` n'a aucune dépendance : il est importé côté serveur et côté client.

## 2. Protocole d'événements (`RunEvent`)

Ordre canonique d'un run complet :

```
run.started → [memory.recalled] → coordinator.plan → handoff(brief)×4 → agent.status/agent.tool/agent.delta…
→ agent.output + handoff(report) par spécialiste → verdict.update (provisoire)
→ critic.challenge×n + handoff(challenge) → critic.verdict
→ agent.status(revising) → agent.output + handoff(revision) → [verdict.update (le flip)]
→ verdict.update (final) → dossier.ready → memory.learned → metrics → run.completed
```

`log` et `metrics` peuvent arriver à tout moment. Un run se termine par **exactement un** `run.completed` ou
`run.error`.

| Événement | Champs | Quand il est émis |
|---|---|---|
| `run.started` | `runId`, `engine`, `caseId`, `caseTitle`, `organisation`, `roster`, `startedAt` | Premier événement de tout run. L'UI initialise la War Room (colonnes dans l'ordre de `roster`). |
| `coordinator.plan` | `summary`, `briefs[{agent, brief}]` | Quand le coordinateur a lu la fiche et préparé un brief par spécialiste. Narration d'ouverture. |
| `agent.status` | `agent`, `status`, `note?` | À chaque changement d'état : `idle`, `briefed`, `working`, `waiting`, `challenged`, `revising`, `done`, `error`. |
| `agent.delta` | `agent`, `text` | Texte produit en streaming ; l'UI l'ajoute à la sortie en cours de l'agent. Regroupé côté serveur (≈ 80 ms) pour limiter le nombre d'événements. |
| `agent.output` | `agent`, `text`, `headline` | Texte complet et faisant foi d'une contribution (remplace les deltas accumulés). `headline` = la ligne « **Conclusion :** ». Réémis après une révision (le texte inclut le séparateur « Révision après contre-expertise »). |
| `handoff` | `from`, `to`, `kind`, `label` | Message visible entre agents : `brief` (coordinateur → spécialiste), `report` (spécialiste → coordinateur), `challenge` (auditeur → spécialiste), `revision` (spécialiste → coordinateur). |
| `agent.tool` | `agent`, `label` | Usage d'outil ou de skill digne d'être montré (« Consulte sa skill… », « Structure le dossier de décision »). |
| `memory.recalled` | `items` | Juste après `run.started`, si la requête contient une mémoire d'organisation. |
| `critic.challenge` | `challenge {id, target, claim, issue, severity}` | Une contestation de l'auditeur (4 au maximum), sévérité `bloquant` / `majeur` / `mineur`. Le spécialiste visé passe en `challenged`. |
| `critic.verdict` | `verdict` (`VALIDE` \| `A_REVOIR`), `summary` | Fin de la contre-expertise. |
| `verdict.update` | `verdict`, `riskClass`, `confidence` (0..1), `reason` | Jauge de verdict en direct : verdict provisoire du Juriste AI Act, puis après sa révision (le **flip**), puis valeur finale tirée du dossier. |
| `dossier.ready` | `dossier` (`Dossier`) | Le dossier structuré est prêt ; l'UI l'affiche et active l'export Word. |
| `memory.learned` | `items` | Faits durables extraits par le curateur (6 au maximum) ; le navigateur les fusionne dans la mémoire de l'organisation (par `key`). |
| `metrics` | `elapsedMs`, `inputTokens`, `outputTokens`, `costUsd` | Périodiquement et en fin de run. Le coût est une estimation catalogue, **pour affichage uniquement**. |
| `log` | `level` (`info` \| `warn`), `message`, `agent?` | Ligne de narration de la timeline ; `warn` pour les dégradations (agent en échec, mémoire non extraite…). |
| `run.completed` | `elapsedMs` | Fin normale. |
| `run.error` | `message`, `recoverable` | Fin anormale. `recoverable: true` = réessayer (ou basculer en replay) a du sens. |

Corps de `POST /api/run` (`RunRequest`) : `caseId`, `customSheet?` / `customOrganisation?` (si `caseId === "custom"`),
`engine?` (`replay` \| `direct` \| `managed` \| `auto`), `memory?`, `speed?` (replay), `accessCode?`.

## 3. Responsabilités des moteurs

### Routeur — `lib/engines/index.ts`

- `availableEngines()` : `replay` toujours ; `direct` si `ANTHROPIC_API_KEY` ou `ANTHROPIC_AUTH_TOKEN` ; `managed` si
  en plus `MANAGED_COORDINATOR_ID` et `MANAGED_ENVIRONMENT_ID`.
- `resolveEngine(requested)` : le moteur demandé s'il est disponible, sinon `CLEARANCE_ENGINE`, sinon
  managed > direct > replay. Un moteur indisponible n'échoue pas : il est remplacé.

### Replay — `lib/engines/replay.ts` + `lib/replay/*`

- Joue un enregistrement écrit à la main (étapes `emit`, `wait`, `stream`, `output`, `parallel`, `usage`, `recall`,
  `branch`) à travers le même contrat d'événements.
- Streaming découpé en morceaux de 3 à 6 mots avec un PRNG à graine fixe : **même déroulé à chaque répétition**.
- `parallel` fait réellement avancer plusieurs pistes en même temps (le fan-out est concurrent à l'écran).
- `branch` choisit une variante selon que la mémoire est fournie ou non (le Copilote « se souvient »).
- `speed` est borné entre 0,25 et 20. Les métriques sont normalisées pour atteindre exactement les totaux de tokens
  de l'enregistrement.
- Aucune clé, aucun réseau ; cas `creditsense` et `copilot` uniquement.

### Direct — `lib/engines/direct.ts` (Messages API)

1. **Plan** : le coordinateur lit la fiche et rend des briefs (sortie structurée JSON Schema).
2. **Spécialistes en parallèle** (`Promise.allSettled`) : chacun en streaming, avec sa skill dans le prompt système
   (bloc mis en cache) et les faits de mémoire qui le concernent. Le Juriste AI Act termine par une ligne
   `VERDICT_PROVISOIRE` qui alimente la jauge (et n'est pas affichée).
3. **Auditeur** : relit les rapports contre la fiche et rend au plus 4 contestations + un verdict (structuré).
4. **Révisions** : chaque spécialiste contesté révise ; le juriste réémet son verdict provisoire (le flip).
5. **Synthèse** : le coordinateur produit le `Dossier` au format `DOSSIER_JSON_SCHEMA` ; `caseId`, `projectName`
   et `organisation` sont écrasés par les valeurs du cas ; `isDossier` vérifie la forme.
6. **Curateur de mémoire** : extrait au plus 6 faits durables sur l'organisation (jamais les conclusions du projet).

Modèles : `CLEARANCE_MODEL_LEAD` (coordinateur, auditeur) et `CLEARANCE_MODEL_SPECIALIST`. Le client SDK réessaie
3 fois les erreurs transitoires ; les arrêts `refusal`, `max_tokens` ou les réponses vides sont traités comme des
échecs explicites de l'agent.

### Managed — `lib/engines/managed.ts` + `scripts/setup-managed.ts`

- **Provisionnement** (une fois, idempotent) : environnement cloud à réseau limité, six skills téléversées via la
  Skills API, cinq agents du roster avec leur skill, puis le coordinateur avec ce roster (configuration multi-agents ;
  repli sur l'ancien bloc `coordinator` si l'organisation n'a pas encore le nouveau type). État dans `.managed.json`.
- **Run** : une session par run sur le coordinateur, plafonnée en budget (20 $) et en durée (12 min). Le coordinateur
  briefe, délègue et synthétise côté serveur ; le moteur ne fait que **traduire** le flux d'événements de la session
  en `RunEvent` (messages entre fils → `handoff`, rapports → `agent.output`, lignes `CHALLENGE|…` de l'auditeur →
  `critic.challenge`, etc.), en ouvrant en arrière-plan le flux de chaque fil de spécialiste pour le streaming.
- La réponse finale du coordinateur porte un bloc `<dossier>{json}</dossier>` et un bloc `<memory>{json}</memory>`.
- Les demandes d'outils des agents ne sont acceptées que pour la lecture (`read`, `glob`, `grep`).
- Les sessions ne sont jamais archivées ni supprimées : elles restent dans la Console comme **piste d'audit**.
- Les *workflow runs* (revue de portefeuille, plus de 5 fiches) sont relayés en lignes de `log`.

### Dossier Word — `app/api/docx/route.ts` + `lib/docx.ts`

Reçoit `{ dossier }`, vérifie la taille et la forme, normalise chaque champ (tableaux manquants, énumérations
inconnues, nombres non finis, caractères interdits en XML) et rend un `.docx` conforme à la charte
(`docs/BRAND.md`). Sans état, `Cache-Control: no-store`.

## 4. Modes de défaillance et replis

| Situation | Comportement |
|---|---|
| Pas de clé API | Seul `replay` est proposé ; toute demande live retombe sur le replay via `resolveEngine`. |
| Managed non configuré | `managed` absent de la liste ; repli direct puis replay. Appel forcé : erreur explicite invitant à lancer `npm run setup:managed`. |
| Fiche personnalisée sans moteur live | `400` : une fiche personnalisée exige une clé. |
| Un spécialiste échoue (direct) | Statut `error`, ligne `warn`, le run continue ; le dossier signale l'analyse manquante comme « à vérifier ». |
| Le Juriste AI Act échoue (direct) | Le run s'arrête (`run.error`) : pas de dossier sans qualification AI Act. |
| L'auditeur échoue (direct) | Ligne `warn`, synthèse sur les analyses initiales. |
| Une révision échoue (direct) | Le rapport initial est conservé, l'agent passe `done` avec une note. |
| Verdict provisoire illisible | Ligne `warn`, la jauge attend la valeur suivante. |
| Dossier invalide (JSON / schéma) | `run.error` récupérable. |
| Curateur de mémoire en échec | Ligne `warn` ; le dossier est déjà livré. |
| Managed : budget atteint, erreurs répétées, flux coupé plus de 3 fois, pas de bloc `<dossier>` | `run.error` récupérable ; la session est conservée pour analyse. |
| Managed : réponse finale incomplète | Le moteur relance une fois le coordinateur pour qu'il termine. |
| Managed : délai de 12 min dépassé | Interruption de la session, `run.error` récupérable. |
| Le navigateur se déconnecte | `ctx.signal` est annulé : appels API interrompus, session managed interrompue, plus aucun événement émis. |
| Exception non gérée dans un moteur | La route émet `run.error` (récupérable sauf pour le replay) et ferme proprement le flux. |
| Proxy qui coupe les connexions inactives | Heartbeat SSE toutes les 15 s. |
| Limite de durée de la plateforme | `maxDuration = 800` s (Vercel Pro + Fluid compute) ; au-delà, le flux est coupé — repli : replay. |
| Pas de réseau sur scène | Replay servi en local ; vidéo de secours (voir `DEMO.md`). |

Côté UI, `recoverable: true` justifie un bouton « Réessayer » ou « Basculer en replay ».

## 5. Sécurité

- **Clé API côté serveur uniquement.** Elle n'est lue que par les routes Node.js (`runtime = "nodejs"`) ; aucune
  variable `NEXT_PUBLIC_*` ne contient de secret. Les messages d'erreur exposés reprennent le statut et le message
  de l'API, jamais les en-têtes.
- **Code d'accès.** Si `CLEARANCE_ACCESS_CODE` est défini, tout run sur un moteur live exige
  `accessCode` identique (sinon `401`). Le replay reste ouvert : la vitrine publique ne coûte rien. `GET /api/run`
  indique `protected` pour que l'UI demande le code.
- **Limites d'entrée.**
  - `caseId` connu, ou `custom` avec une fiche de 200 à 12 000 caractères (`CUSTOM_SHEET_MAX_CHARS`).
  - `memory` : liste obligatoire, tronquée à 40 éléments ; le replay filtre les éléments mal formés.
  - `speed` borné (0,25 à 20).
  - `/api/docx` : corps limité à 1 Mo, lu en flux et interrompu dès le dépassement (même si `Content-Length` ment).
  - Coût borné : `max_tokens` par étape (direct), budget de session et délai maximal (managed).
- **Aucune persistance côté serveur.** Ni fiche, ni dossier, ni mémoire ne sont stockés par l'application. La mémoire
  vit dans le `localStorage` du navigateur. Exception à connaître : en mode **managed**, la fiche et les échanges
  restent dans la session Managed Agents du compte Anthropic (piste d'audit voulue).
- **Données.** Démo exclusivement fictive. Ne jamais soumettre de données client C2 / C3 à une fiche personnalisée ou
  à un déploiement public. En production : région UE contractualisée et conditions de rétention adaptées.
- **Contenu généré.** Le texte des agents est affiché comme du texte (pas d'HTML injecté) ; le Word normalise toutes
  les entrées. Les sorties portent la mention « Généré par IA — à valider par des experts humains ».
- **Journalisation minimale.** Le serveur ne journalise que les échecs de moteur (`console.error` dans la route), sans
  le contenu des fiches.
- **Moindre privilège des agents managed.** Environnement à réseau limité, sans gestionnaire de paquets ; seuls les
  outils de lecture sont approuvés.
