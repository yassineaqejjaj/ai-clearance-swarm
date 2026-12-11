# AI Clearance — objectifs bonus de l'atelier (S1 à S10)

L'atelier « Option 3 — Specialist Swarm » ([`workshop/`](../workshop/README.md)) propose, après le socle
coordinateur + spécialistes + skills, une série d'objectifs bonus pensés pour un *Deal Desk*. Ce document
explique comment chacun a été transposé à notre domaine — le dossier go / no-go d'un projet d'IA devant le
comité de gouvernance d'une banque — où il vit dans le code, ce que le jury en voit et comment l'activer ou le
désactiver.

Toutes les données sont **fictives** (Banque Hexagone, précédents anonymisés de clients fictifs).

## Vue d'ensemble

| # | Intention de l'atelier | Ce que nous avons construit | Interrupteur |
|---|---|---|---|
| S1 | Voix de l'entreprise | Skill `devoteam-voice` appliquée au dossier final, puces « Ce que cela signifie pour vous » | Réglages › Voix Devoteam · `?voice=0` · `options.firmVoice` |
| S2 | Critique obligatoire | L'Auditeur·rice conteste toujours avant le dossier | Toujours actif (par conception) |
| S3 | Mémoire entre deals | Deux portées : **organisation** (ce client) et **cabinet** (leçons anonymisées, tous clients) ; outil Memory de Claude (direct), memory stores (managed) | Bouton « Réinitialiser » par portée ; `MANAGED_MEMORY=off` |
| S4 | Fan-out explicite | Les 4 briefs partent dans **un seul message** ; badge « 4 briefs envoyés en X s » | Toujours actif |
| S5 | Outil MCP synthétique | Serveur MCP réel `registre-ia` (`/api/mcp`) : précédents, registre DORA, inventaire IA | Direct : toujours ; managed : `CLEARANCE_PUBLIC_URL` |
| S6 | Notifications Slack | Le Messager (Haiku) publie une ligne par jalon dans `#comite-ia` | `SLACK_WEBHOOK_URL` (fil toujours visible dans la War Room) |
| S7 | Livrable présentable | Deck exécutif 5 diapositives `.pptx` aux règles Devoteam 2026 | Bouton « Deck exécutif (.pptx) » |
| S8 | Escalade | Spécialistes sur Sonnet ; haut risque → Associé·e juridique senior sur Opus | Réglages › Escalade · `?escalation=0` · `options.escalation` |
| S9 | Vote | 3 copies du Juriste (prudent / équilibré / offensif) votent sur l'arbitrage contesté | Réglages › Vote · `?vote=0` · `options.vote` |
| S10 | Récursion | Boucle « hypothèse la plus risquée » après le dossier, bornée en itérations et en coût | Réglages › Approfondissements · `?deepdive=0` · `CLEARANCE_DEEPDIVE_MAX`, `CLEARANCE_MAX_COST_USD` |

Les quatre interrupteurs de motifs (`RunOptions`, `lib/protocol.ts`) valent `true` par défaut. Ils se règlent dans
la War Room (**Réglages › Motifs de l'essaim**), par paramètre d'URL (`voice`, `vote`, `escalation` / `escalade`,
`deepdive` ; valeurs `0`, `false`, `off`, `non`) ou dans le corps de `POST /api/run` (`options`). Le replay les
respecte aussi : chaque variante reste déterministe.

---

## S1 — Voix de l'entreprise (« firm voice »)

**Intention de l'atelier.** Le livrable final doit sonner comme le cabinet qui le signe, pas comme un modèle
générique : une skill de style appliquée en fin de chaîne.

**Ce que nous avons construit.** La skill [`skills/devoteam-voice/SKILL.md`](../skills/devoteam-voice/SKILL.md)
encode la voix de Devoteam — « Forward-Deployed Tech Partner for AI Transformation », signature « Building Agents
of Change ». Voix ancrée dans la livraison (« nous le mettons en œuvre avec vous »), précisions de mise en œuvre
concrètes, responsables et échéances, ton assuré, sans jargon creux ; une rigueur d'inspiration britannique
transposée à la typographie française. Elle change **la manière de dire**, jamais **ce qui est dit** :
qualification, articles, écarts, verdict et chiffres restent ceux validés par l'équipe.

**Où dans le code.**
- Skill : `skills/devoteam-voice/SKILL.md` (téléversée par `npm run setup:managed`, attachée au coordinateur).
- Contrat : `Dossier.whatThisMeansForYou` (3 à 5 puces, **vide** quand la voix est désactivée — champ requis du
  JSON Schema), `Dossier.voice` (`"devoteam"` \| `"neutre"`) dans `lib/dossier.ts` ; événement `skill.applied`.
- Direct : `lib/engines/direct.ts` (synthèse, `loadVoiceSkill` dans `lib/engines/direct/prompts.ts`).
- Managed : l'événement `skill.applied` est émis à la réception du bloc `<dossier>` quand la voix est active.
- Rendu : section « Ce que cela signifie pour vous » dans le dossier à l'écran, le Word et le deck.

**Sur scène.** Juste avant le dossier, un badge « Voix Devoteam appliquée » sur la carte du coordinateur ; le
dossier s'ouvre sur les puces « Ce que cela signifie pour vous ».

**Interrupteur.** Réglages › Voix Devoteam ; `?voice=0` ; `options.firmVoice: false` (dossier `voice: "neutre"`,
pas de puces, pas d'événement `skill.applied`).

## S2 — Critique obligatoire

**Intention de l'atelier.** Un agent critique relit le travail des spécialistes avant la synthèse.

**Ce que nous avons construit.** Existait dès la version 1 et reste **obligatoire** : l'Auditeur·rice
(`audit-challenge`, modèle *lead*) relit chaque rapport contre la fiche, émet au plus 4 contestations sourcées
(`bloquant` / `majeur` / `mineur`) et un verdict `VALIDE` / `A_REVOIR`. Les spécialistes contestés révisent ; le
dossier conserve les contestations et leur résolution.

**Où dans le code.** `skills/audit-challenge/SKILL.md` ; direct : étape « Auditeur » de `lib/engines/direct.ts` ;
managed : lignes `CHALLENGE|…` / `VERDICT : …` traduites par `ManagedRunMapper` (`lib/engines/managed.ts`).

**Sur scène.** C'est le **flip** : la Juriste conclut « risque limité » (dérogation art. 6(3)), l'Auditeur·rice
rappelle que la dérogation ne s'applique jamais en cas de profilage (art. 6(3), dernier alinéa), la jauge bascule
sur **HAUT RISQUE** (Annexe III, point 5(b)). Sur le Copilote, l'Auditeur·rice valide avec une remarque mineure.

**Interrupteur.** Aucun, volontairement : un dossier sans contre-expertise n'est pas présentable à un comité.

## S3 — Mémoire entre deals (deux portées)

**Intention de l'atelier.** L'équipe se souvient d'un deal à l'autre et ne refait pas le travail.

**Ce que nous avons construit.** Deux portées (`MemoryItem.scope`) :
- **organisation** — faits sur *ce client*, réutilisés sur son projet suivant (fournisseur LLM identifié au
  registre DORA RI-0042, AIPD de CreditSense engagée avec le DPO, procédure de validation des modèles…) ;
- **cabinet** — leçons *transverses* réutilisées pour **tous** les clients, rédigées sans aucun nom ni détail
  client (ex. « Quand les conseillers suivent un score à plus de 90 %, instruire l'art. 22 RGPD dès la première
  passe — raisonnement SCHUFA par analogie »).

Le navigateur reste la **seule source persistante** (`lib/memory.ts`, `localStorage`, clé `clearance.memory.v1`,
format v2 avec `organisations` et `cabinet`) ; il envoie les deux portées à chaque run (`RunRequest.memory`, 40
éléments au plus dont 16 leçons du cabinet au plus).

- **Moteur direct — outil Memory de Claude.** Le coordinateur reçoit l'outil `memory_20250818` (nom `memory`),
  adossé à un **système de fichiers virtuel limité à la requête** (`lib/memory-tool.ts`, classe `MemoryFs`) : il
  est initialisé à partir de la mémoire reçue — `/memories/organisations/<slug>.md` et `/memories/cabinet.md`, une
  puce `- [clé] fait (agent)` par élément — puis relu en `MemoryItem[]` à la fin. Le coordinateur consulte la
  mémoire en lecture seule au moment du plan ; le curateur l'écrit (`create`, `str_replace`, `insert`…) en fin de
  run. Chaque commande produit un événement `memory.tool` ; les faits nouveaux ou modifiés partent dans
  `memory.learned` avec leur portée. Rien ne touche le disque ; chemins normalisés et confinés à `/memories`,
  tailles bornées (`MEMORY_LIMITS`).
- **Moteur managed — memory stores.** Un store « cabinet » (`ai-clearance-cabinet`, créé par
  `npm run setup:managed`) et un store par organisation (créé à la volée), montés dans la session ; le moteur les
  ré-ensemence depuis la mémoire du navigateur avant chaque session (le navigateur reste la référence : vider la
  mémoire dans l'UI vide ce que voient les agents). Les accès des agents à `/mnt/memory/…` deviennent des
  événements `memory.tool`.

**Sur scène.** CreditSense avec une leçon du cabinet en mémoire : l'Expert·e RGPD instruit l'art. 22 dès la
première passe (et l'Auditeur·rice n'a plus à le contester). En fin de run, la finale annonce « N faits · M leçons
pour le cabinet ». « Projet suivant » (Copilote) : événement « mémoire rappelée », l'Architecte Cloud réutilise
l'avenant région UE en cours.

**Interrupteur.** Lobby / panneau mémoire : réinitialiser une organisation, les leçons du cabinet ou tout. Côté
serveur managed : `MANAGED_MEMORY=off` désactive les memory stores (la mémoire voyage alors seulement dans le
prompt), `MANAGED_MEMORY_STORES` fixe les identifiants des stores.

**Confidentialité.** Une leçon « cabinet » est par construction partagée entre clients : le curateur doit la
rédiger anonymisée (aucun nom, chiffre ou détail permettant d'identifier le client). En production, une leçon du
cabinet passe par une revue humaine avant publication (voir Q&A dans `DEMO.md`).

## S4 — Fan-out explicite

**Intention de l'atelier.** Le coordinateur délègue aux spécialistes en parallèle, pas les uns après les autres.

**Ce que nous avons construit.** Les quatre briefs partent **dans un seul message** :
- direct : le plan structuré contient les quatre briefs, émis ensemble (quatre `handoff` de type `brief`), puis
  les quatre spécialistes tournent en parallèle ;
- managed : la consigne du coordinateur dit « délègue aux quatre spécialistes dans UN SEUL message — n'attends
  pas entre eux » ; le moteur émet `coordinator.plan` dès que les quatre fils ont reçu leur brief.

**Où dans le code.** `lib/engines/direct.ts` (étape 2) ; `lib/engines/managed.ts` (mapping
`agent.thread_message_sent`) ; badge calculé par `lib/useRun.ts` à partir des horodatages des briefs.

**Sur scène.** Badge « 4 briefs envoyés en X s » dans la War Room ; quatre impulsions partent ensemble du
coordinateur vers les quatre cartes de la constellation.

**Interrupteur.** Aucun (c'est le comportement de base).

## S5 — Outil MCP synthétique : le registre de l'organisation

**Intention de l'atelier.** Brancher les agents sur un système de l'entreprise via MCP (CRM dans l'atelier).

**Ce que nous avons construit.** Un **serveur MCP réel**, `registre-ia`, qui expose le système de gouvernance
fictif de Banque Hexagone :

| Outil | Contenu (fictif) | Utilisé par |
|---|---|---|
| `rechercher_precedents` | Décisions passées du comité IA (CIA-2024-07 … CIA-2026-02) + 4 précédents **anonymisés** du cabinet (ex. modèle de tarification d'un assureur mutualiste = Annexe III 5 c) | Juriste AI Act, Associé·e senior, coordinateur |
| `registre_fournisseurs` | Registre d'informations DORA (RI-0042 : fournisseur LLM américain, avenant région UE en cours, clauses art. 30 en attente, stratégie de sortie absente…) | Expert·e Cyber, Architecte Cloud, coordinateur |
| `inventaire_ia` | Inventaire AI Act (~9 systèmes : détection de fraude, chatbot FAQ « Hexa », priorisation LCB-FT, CreditSense…) | Juriste AI Act, Associé·e senior, coordinateur |

**Où dans le code.**
- Contrat : `lib/mcp/contract.ts` (`REGISTRY_TOOLS`, `RegistryToolResult`).
- Données et logique : `lib/mcp/registry.ts` (`callRegistryTool`, validation des entrées).
- Serveur : `app/api/mcp/route.ts` — MCP **Streamable HTTP**, JSON-RPC 2.0 en POST, version de protocole
  `2025-06-18` : `initialize`, `notifications/initialized` (202), `tools/list`, `tools/call`, `ping` ; `GET` → 405 ;
  réponses JSON, sans session ; corps limité à 64 Ko ; contrôle de l'en-tête `Origin` ; jeton facultatif
  `CLEARANCE_MCP_TOKEN`.
- Direct : les mêmes outils offerts comme *client tools* (`lib/engines/direct/tools.ts`, `REGISTRY_ACCESS`) —
  aucune URL publique nécessaire.
- Managed : `npm run setup:managed` attache le serveur par URL (`<CLEARANCE_PUBLIC_URL>/api/mcp`) au coordinateur,
  au Juriste, à l'Expert·e Cyber et à l'Architecte Cloud quand `CLEARANCE_PUBLIC_URL` est défini.
- Auto-test : `node scripts/mcp-selftest.mjs http://localhost:3000/api/mcp`.

**Sur scène.** Onglet « Registre MCP » de la War Room : une ligne par appel (`mcp.call` : outil, arguments,
résultat), ex. `registre_fournisseurs(fournisseur="LLM US")` → « RI-0042 : avenant région UE en cours… » ; un
compteur d'appels sur les cartes Cyber et Cloud, le détail dans le tiroir de l'agent. Un coup d'œil, pas une étape
narrée.

**Interrupteur.** Direct : toujours disponible. Managed : sans `CLEARANCE_PUBLIC_URL`, pas de serveur attaché (les
agents travaillent sur la seule fiche). Brancher Claude Desktop / Claude Code : voir le README.

## S6 — Notifications Slack : le Messager

**Intention de l'atelier.** L'essaim tient l'équipe informée dans Slack.

**Ce que nous avons construit.** Un agent **Messager** (`messenger`, niveau *fast* = Haiku) publie une ligne
d'avancement en français à chaque jalon : plan envoyé, chaque rapport (avec sa conclusion), contestations de
l'auditeur, bascule du verdict, escalade, résultat du vote, dossier prêt, approfondissements.

**Où dans le code.** `lib/notify.ts` — `withMessenger(ctx: EngineContext): EngineContext` enveloppe `emit`,
déduit les jalons des événements, rédige la ligne avec Haiku si une clé existe (sinon un gabarit), émet
`{ type: "notify", channel, text, delivered }` et poste sur `SLACK_WEBHOOK_URL` s'il est défini (HTTPS
uniquement, file ordonnée, délai de 5 s, *fire-and-forget*). Rien ne peut bloquer ni casser un run : chaque échec
retombe sur le gabarit ; `run.completed` est relâché une fois la file vidée (attente bornée à 10 s). Le
wrapper n'est appliqué qu'aux moteurs live (`lib/engines/index.ts`) ; le replay scénarise ses propres
`notify` (jamais de doublon).

**Sur scène.** Onglet `#comite-ia` de la War Room (charte Devoteam, pas les couleurs de Slack, avec l'état de
livraison de chaque ligne) ; la carte du Messager montre le nombre de messages et ouvre le fil au clic. Si un webhook est configuré, les mêmes lignes arrivent dans le vrai canal.

**Interrupteur.** `SLACK_WEBHOOK_URL` (vide = fil visible uniquement dans la War Room, `delivered: false`) ;
`SLACK_CHANNEL_LABEL` (défaut `#comite-ia`).

## S7 — Livrable présentable : le deck exécutif

**Intention de l'atelier.** Produire un livrable que le client peut utiliser tel quel.

**Ce que nous avons construit.** En plus du dossier Word, un **deck exécutif de 5 diapositives** (`.pptx`,
pptxgenjs) aux règles Devoteam 2026 :
1. Couverture — logo, « Building Agents of Change », titre, date, mention « Généré par IA » ;
2. Verdict et synthèse en 3 points — tuiles chiffrées (verdict, classe de risque, nombre de conditions) ;
3. Qualification et écarts clés — tableau, ligne d'en-tête Red Poppy ;
4. Feuille de route et budget — étapes et tuiles chiffrées ;
5. Décision demandée et validation humaine.

Titres en phrase-message (~8 mots), Montserrat, texte Dark Grey, Red Poppy en accent seulement, tuiles Light Grey,
ni dégradé ni ombre ni cercle décoratif, logo sur la couverture uniquement, pied de page « Devoteam | Building
Agents of Change » + numéro sur les diapositives de contenu.

**Où dans le code.** `lib/pptx.ts` (`buildDossierPptx`), `app/api/pptx/route.ts` (`POST { dossier }`, 1 Mo max,
miroir de `/api/docx`), bouton dans `components/docx-button.tsx` / `components/finale.tsx`. Auto-test :
`node --experimental-strip-types scripts/pptx-selftest.ts /tmp/deck.pptx`.

**Sur scène.** Dans la finale : « Dossier Word » **et** « Deck exécutif (.pptx) », ouverts côte à côte.

**Interrupteur.** Aucun : le bouton apparaît dès `dossier.ready`.

## S8 — Escalade vers un modèle plus capable

**Intention de l'atelier.** Les tâches courantes tournent sur un modèle rapide ; les cas difficiles montent vers
un modèle plus capable.

**Ce que nous avons construit.** Trois niveaux de modèle (`DEFAULT_MODELS`, `lib/agents.ts`) :

| Niveau | Variable | Défaut | Agents |
|---|---|---|---|
| `lead` | `CLEARANCE_MODEL_LEAD` | `claude-opus-5-5` | Coordinateur, Auditeur·rice, Associé·e juridique senior |
| `specialist` | `CLEARANCE_MODEL_SPECIALIST` | `claude-sonnet-5-5` | Juriste AI Act, Expert·e RGPD, Expert·e Cyber, Architecte Cloud |
| `fast` | `CLEARANCE_MODEL_FAST` | `claude-haiku-5-5` | Messager |

Quand le `VERDICT_PROVISOIRE` du Juriste vaut `HAUT_RISQUE`, `A_QUALIFIER` ou `INTERDIT` (premier passage ou après
révision ; **une fois par run**), il escalade vers l'**Associé·e juridique senior** (`senior`, modèle *lead*,
effort élevé), qui confirme ou corrige la qualification et la répartition des obligations fournisseur (art. 16,
17, 43, 47-49) / déployeur (art. 26, FRIA art. 27, explication art. 86).

**Où dans le code.** `lib/agents.ts` (agent `senior`, `OPTIONAL_AGENTS`) ; direct : `runEscalation` dans
`lib/engines/direct.ts` (`ESCALATION_RISKS` dans `direct/prompts.ts`) ; managed : ligne `ESCALADE|<raison>` du
coordinateur ou message au fil du senior → `escalation`. Événements : `escalation`, `agent.status` / `agent.output`
du senior, `verdict.update`.

**Sur scène.** Juste après le flip, la carte de l'Associé·e senior rejoint la War Room (« Escalade »), confirme
« haut risque, double rôle fournisseur / déployeur » ; la jauge se consolide.

**Interrupteur.** Réglages › Escalade ; `?escalation=0` ; `options.escalation: false`. Économie : seule la
qualification litigieuse paie le modèle le plus cher (voir Q&A).

## S9 — Vote sur un arbitrage contesté

**Intention de l'atelier.** Sur une décision de jugement, plusieurs copies d'un agent votent et le coordinateur
tranche.

**Ce que nous avons construit.** Après les révisions, le coordinateur décide (sortie structurée : une question ou
`null`) s'il reste un **arbitrage contesté**. Pour CreditSense : « Faut-il autoriser un pilote restreint
(2 agences, score masqué au conseiller) avant la levée des écarts bloquants ? ». Trois copies parallèles du Juriste,
postures **prudente / équilibrée / offensive**, votent `OUI` / `NON` / `NUANCE` avec une justification sourcée ;
le coordinateur synthétise (pour CreditSense : « Pilote en mode fantôme uniquement »). La décision est stockée dans
`Dossier.vote` et reprise dans les conditions.

**Où dans le code.** Direct : `runVote` (`lib/engines/direct.ts`, schémas `CONTENTIOUS_SCHEMA`, `BALLOT_SCHEMA`) ;
managed : lignes `VOTE_QUESTION|…`, messages `POSTURE|<posture>`, réponses `BULLETIN|…`, `VOTE_DECISION|…`.
Événements `vote.started`, `vote.ballot` ×3, `vote.result`. UI : `components/vote-card.tsx`.

**Sur scène.** Une carte de vote à trois bulletins qui tombent l'un après l'autre (NON · NUANCE · OUI), puis la
décision ; la carte se replie d'elle-même.

**Interrupteur.** Réglages › Vote ; `?vote=0` ; `options.vote: false`. Pas de vote non plus quand le coordinateur ne
voit aucun arbitrage contesté (Copilote) ou quand le plafond de coût est atteint.

## S10 — Récursion : l'hypothèse la plus risquée

**Intention de l'atelier.** Un agent qui se pose lui-même la question suivante, avec des garde-fous.

**Ce que nous avons construit.** Après `dossier.ready`, le coordinateur se demande « Quelle est l'hypothèse la plus
risquée de ce dossier ? », confie l'enquête à un spécialiste (qui peut interroger `registre-ia`), puis décide
`STOP` ou la question suivante. Pour CreditSense : (1) la région UE du fournisseur LLM sera-t-elle contractualisée
avant le T2 2027 ? → aucune date au registre, jalon en semaine 10 et plan de repli ; (2) la neutralisation des
catégories DSP2 sensibles suffit-elle ? → non, variables proxy à tester dans l'AIPD. Les résultats arrivent en
annexe du dossier (`dossier.appendix { deepDives }`), puis `run.completed`.

**Garde-fous.** `CLEARANCE_DEEPDIVE_MAX` itérations (défaut 3 ; borné 0-5 en direct, 1-5 en managed) et un plafond de
coût **pour tout le run** `CLEARANCE_MAX_COST_USD` (défaut 10 $) : en direct, chaque étape optionnelle (escalade,
vote, approfondissement) vérifie le compteur avant de partir ; en managed, c'est le budget de la session (tous
les fils compris). Le dossier est déjà livré : un arrêt sur plafond n'efface rien.

**Où dans le code.** Direct : `runDeepDives` (`DEEPDIVE_SCHEMA`) ; managed : lignes
`APPROFONDISSEMENT|n|agent|question` et `CONSTAT|n|STOP/CONTINUE|constat`. Événements `deepdive.question`,
`deepdive.answer`, `dossier.appendix`.

**Sur scène.** Pendant que le présentateur télécharge le Word et le deck, la War Room continue : « Approfondissement
n° 1 confié à l'Architecte Cloud… ». On le laisse jouer.

**Interrupteur.** Réglages › Approfondissements ; `?deepdive=0` ; `options.deepDive: false` ;
`CLEARANCE_DEEPDIVE_MAX=0` (direct).
