# AI Clearance

> **Abstract (EN).** AI Clearance is a swarm of Claude agents that produces, in minutes, the go / no-go
> decision dossier an AI governance committee needs before an enterprise AI project goes live — against the
> EU AI Act (Regulation (EU) 2024/1689), GDPR, DORA / NIS2 and cloud sovereignty. A coordinator briefs four
> specialists in a single fan-out message (AI Act lawyer, GDPR expert, cyber / DORA expert, cloud architect), who
> query the client's registry through a real MCP server; a mandatory auditor challenges their conclusions, the
> live verdict flips, high-risk calls escalate from Sonnet to an Opus senior partner, three copies of the lawyer
> vote on the contentious call, and the coordinator writes the dossier in the Devoteam voice (Word + executive
> PowerPoint deck), then recursively probes its riskiest assumption under a hard cost cap. Memory works across
> deals at two scopes (this client / firm-wide anonymised lessons, via the Claude Memory tool or Managed Agents
> memory stores), and a Haiku messenger posts progress to Slack. Three interchangeable engines stream the same
> event protocol: a deterministic **replay** (no API key, never fails on stage), a **direct** engine on the Claude
> Messages API, and a **managed** engine on Claude Managed Agents. All demo data is fictitious. Built for the
> Anthropic Partner Basecamp hackathon (specialist-swarm track) on the Devoteam 2026 design system.

---

## Le pitch

**Le problème.** Une banque a **40 projets d'IA en attente** devant son comité de gouvernance. Chaque
diagnostic de conformité mobilise **5 experts pendant 3 semaines** : juriste AI Act, DPO, RSSI, architecte
cloud, contrôle interne. Résultat : le comité devient le goulot d'étranglement de la transformation, et les
projets attendent des mois une réponse qui tient en quelques pages.

**La solution.** AI Clearance confie le premier jet à une équipe d'agents Claude spécialisés, chacun guidé
par un playbook métier (une *skill*). En **moins de 10 minutes** (6 à 10 min en live), le comité reçoit un dossier de décision structuré :
classe de risque, rôle AI Act, constats sourcés article par article, écarts bloquants, conditions de mise en
production, feuille de route chiffrée, contestations résolues et liste des signataires.

**Le principe.** *L'humain valide au lieu de rédiger.* Les experts ne disparaissent pas : ils relisent,
corrigent et signent un dossier déjà argumenté, au lieu de partir d'une page blanche.

## Ce que le jury voit en 3 minutes

1. **La fiche projet CreditSense** (Banque Hexagone, fictive) : un score de crédit interne + une explication
   rédigée par un LLM américain. La fiche dit « score indicatif, le conseiller garde la main ».
2. **Le fan-out** : l'Associé·e IA de confiance lit la fiche et envoie **les 4 briefs dans un seul message**
   (badge « 4 briefs envoyés en X s ») ; les spécialistes analysent **en parallèle**, en streaming, et interrogent
   le registre de la banque via un **serveur MCP** (registre DORA, inventaire IA, précédents du comité).
3. **Le flip** : la Juriste AI Act conclut d'abord « risque limité ». L'Auditeur·rice conteste : le système
   fait du **profilage**, donc la dérogation de l'art. 6(3) ne s'applique pas (dernier alinéa) — et les
   conseillers suivent le score dans **94 %** des cas. La juriste révise : la jauge bascule en direct sur
   **HAUT RISQUE** (Annexe III, point 5(b)).
4. **L'escalade** : un haut risque quitte le modèle « spécialiste » (Sonnet) pour l'**Associé·e juridique senior**
   (Opus), qui confirme le double rôle fournisseur / déployeur.
5. **Le vote** : « Faut-il autoriser un pilote restreint avant la levée des écarts bloquants ? » — trois Juristes
   (prudent, équilibré, offensif) votent NON / NUANCE / OUI ; décision : **pilote en mode fantôme uniquement**.
6. **Le dossier** : verdict **GO sous conditions**, écrit dans la **voix Devoteam** (« Ce que cela signifie pour
   vous »), 3 écarts bloquants, conditions, feuille de route chiffrée ; export **Word** et **deck exécutif
   PowerPoint** aux couleurs Devoteam. Pendant ce temps l'équipe creuse seule **l'hypothèse la plus risquée**.
7. **« Projet suivant »** : le Copilote Conseiller de la même banque. L'équipe **se souvient** (faits sur
   l'organisation + leçons du cabinet) et rend un **GO** plus vite. Le Messager a tenu `#comite-ia` informé
   tout du long (Slack si un webhook est configuré).

Le script minuté est dans [`DEMO.md`](./DEMO.md).

## Les objectifs bonus de l'atelier (S1 à S10)

Détail complet (intention, réalisation, code, scène, interrupteurs) : [`docs/STRETCH-GOALS.md`](./docs/STRETCH-GOALS.md).

| # | Objectif de l'atelier | Dans AI Clearance | Où | Interrupteur |
|---|---|---|---|---|
| S1 | Voix de l'entreprise | Skill `devoteam-voice` appliquée au dossier final ; puces « Ce que cela signifie pour vous » ; événement `skill.applied` | `skills/devoteam-voice/`, `Dossier.whatThisMeansForYou`, `Dossier.voice` | Réglages › Voix Devoteam, `?voice=0` |
| S2 | Critique obligatoire | L'Auditeur·rice conteste toujours avant le dossier (le flip) | `skills/audit-challenge/` | Toujours actif |
| S3 | Mémoire entre deals | Portées **organisation** et **cabinet** ; outil Memory de Claude sur un FS virtuel (direct), memory stores (managed) ; navigateur = seule source persistante | `lib/memory-tool.ts`, `lib/memory.ts` | Réinitialisation par portée ; `MANAGED_MEMORY=off` |
| S4 | Fan-out explicite | 4 briefs dans **un seul message** ; badge « 4 briefs envoyés en X s » | moteurs direct / managed, `lib/useRun.ts` | Toujours actif |
| S5 | Outil MCP synthétique | Serveur MCP réel `registre-ia` : `rechercher_precedents`, `registre_fournisseurs`, `inventaire_ia` | `app/api/mcp/route.ts`, `lib/mcp/` | Managed : `CLEARANCE_PUBLIC_URL` |
| S6 | Notifications Slack | Le **Messager** (Haiku) publie une ligne par jalon dans `#comite-ia` | `lib/notify.ts` | `SLACK_WEBHOOK_URL` |
| S7 | Livrable présentable | **Deck exécutif** 5 diapositives (`.pptx`) aux règles Devoteam 2026, en plus du Word | `lib/pptx.ts`, `app/api/pptx/route.ts` | Bouton dans la finale |
| S8 | Escalade | Spécialistes sur Sonnet ; haut risque → **Associé·e juridique senior** sur Opus (une fois par run) | `lib/agents.ts`, moteurs | Réglages › Escalade, `?escalation=0` |
| S9 | Vote | 3 copies du Juriste (prudent / équilibré / offensif) sur l'arbitrage contesté ; synthèse dans `Dossier.vote` et les conditions | moteurs, `components/vote-card.tsx` | Réglages › Vote, `?vote=0` |
| S10 | Récursion | Boucle « hypothèse la plus risquée » après le dossier → annexe ; bornée en itérations et en coût | moteurs | Réglages › Approfondissements, `?deepdive=0`, `CLEARANCE_DEEPDIVE_MAX`, `CLEARANCE_MAX_COST_USD` |

Les interrupteurs voyagent dans `RunRequest.options` (`firmVoice`, `vote`, `escalation`, `deepDive`, tous actifs par
défaut) et sont respectés par les trois moteurs, replay compris.

## Architecture

```mermaid
flowchart LR
    subgraph Browser["Navigateur — War Room (React 19)"]
        UI["War Room<br/>constellation d'agents, jauge de verdict,<br/>vote, registre MCP, #comite-ia, dossier"]
        MEM[("Mémoire<br/>organisation + cabinet<br/>localStorage")]
        UI <--> MEM
    end

    UI -- "POST /api/run<br/>RunRequest (+ mémoire, options)" --> RUN
    RUN -- "SSE : flux de RunEvent" --> UI
    UI -- "POST /api/docx · /api/pptx<br/>Dossier JSON" --> DELIV["Livrables<br/>lib/docx.ts · lib/pptx.ts"]
    DELIV -- ".docx / .pptx Devoteam" --> UI

    subgraph Server["Next.js 16 — runtime Node.js"]
        RUN["/api/run<br/>validation, code d'accès,<br/>heartbeat SSE"] --> ROUTER{"Routeur de moteurs<br/>lib/engines/index.ts"}
        ROUTER -->|"replay"| REPLAY["Replay<br/>enregistrements déterministes<br/>(notify scénarisés)"]
        ROUTER -->|"direct"| NOTIFY["Messager<br/>withMessenger (lib/notify.ts)"]
        ROUTER -->|"managed"| NOTIFY
        NOTIFY --> DIRECT["Direct — Messages API<br/>plan + fan-out · spécialistes ∥ (outils registre)<br/>escalade · audit · révisions · vote<br/>dossier (voix) · approfondissements · mémoire"]
        NOTIFY --> MANAGED["Managed — Claude Managed Agents<br/>coordinateur + roster + skills<br/>memory stores + MCP"]
        MCP["/api/mcp<br/>serveur MCP registre-ia"]
        REG[("lib/mcp/registry.ts<br/>données fictives")]
        MCP --> REG
        DIRECT -- "client tools" --> REG
        MEMFS[("FS virtuel /memories<br/>lib/memory-tool.ts")] <--> DIRECT
        SKILLS[("skills/*/SKILL.md")] -.-> DIRECT
    end

    DIRECT <--> API["Claude API"]
    MANAGED <--> MA["Claude Managed Agents"]
    MA -- "MCP par URL<br/>(CLEARANCE_PUBLIC_URL)" --> MCP
    NOTIFY -. "webhook (facultatif)" .-> SLACK["Slack #comite-ia"]
    SKILLS -.->|"upload Skills API"| MA
```

Points clés :

- **Un seul contrat** : les trois moteurs émettent exactement les mêmes événements (`lib/protocol.ts`). L'interface
  ne sait pas quel moteur tourne ; on peut basculer du replay au live sans changer une ligne d'UI.
- **Le serveur ne stocke rien** : ni fiche projet, ni dossier, ni mémoire. La mémoire vit dans le navigateur et
  voyage avec chaque requête (exception voulue : les memory stores et sessions du moteur managed).
- **Coût borné** : `CLEARANCE_MAX_COST_USD` (défaut 10 $) plafonne tout un run live.
- Détails (protocole d'événements, flux, modes de défaillance, sécurité) : [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md).

## L'équipe d'agents

Source de vérité : [`lib/agents.ts`](./lib/agents.ts).

| Agent | Identifiant | Rôle | Skill | Niveau | Ce qu'il fait |
|---|---|---|---|---|---|
| Associé·e IA de confiance | `coordinator` | Coordination & synthèse | `clearance-method` (+ `devoteam-voice`) | lead | Lit la fiche, briefe les 4 spécialistes en un message, arbitre, lance le vote, rédige le dossier, conduit les approfondissements. |
| Juriste AI Act | `aiact` | Qualification & obligations | `ai-act-classification` | specialist | Qualifie le système au regard du Règlement (UE) 2024/1689 : rôle, niveau de risque, obligations, calendrier. Ses trois copies votent (S9). |
| Expert·e RGPD | `privacy` | Données personnelles | `gdpr-ai-checklist` | specialist | Base légale, article 22, AIPD, minimisation, inférences art. 9, transferts. |
| Expert·e Cyber | `security` | Sécurité IA · DORA · NIS2 | `ai-security-dora` | specialist | Surface d'attaque propre à l'IA et exigences DORA / NIS2 ; consulte le registre DORA. |
| Architecte Cloud | `cloud` | Hébergement & souveraineté | `cloud-sovereignty` | specialist | Architecture cible, localisation des données, réversibilité, chiffrage. |
| Auditeur·rice | `auditor` | Contre-expertise | `audit-challenge` | lead | Conteste les conclusions des spécialistes (critique obligatoire). |
| Associé·e juridique senior | `senior` | Escalade · haut risque | `ai-act-classification` | lead | Rejoint le run sur escalade (S8) : confirme ou corrige la qualification et les obligations fournisseur / déployeur. |
| Messager | `messenger` | Fil Slack `#comite-ia` | `clearance-method` | fast | Publie une ligne d'avancement par jalon (S6). |

### Modèles par niveau (S8)

| Niveau | Variable | Défaut (`DEFAULT_MODELS`) | Agents |
|---|---|---|---|
| `lead` | `CLEARANCE_MODEL_LEAD` | `claude-opus-5-5` | coordinateur, auditeur·rice, associé·e senior |
| `specialist` | `CLEARANCE_MODEL_SPECIALIST` | `claude-sonnet-5-5` | les quatre spécialistes (et les copies votantes du Juriste) |
| `fast` | `CLEARANCE_MODEL_FAST` | `claude-haiku-5-5` | messager |

## Les skills

Chaque agent suit un playbook métier écrit en français, versionné dans le dépôt : c'est là que réside
l'expertise, pas dans le code.

| Skill | Agent | Contenu |
|---|---|---|
| [`clearance-method`](./skills/clearance-method/SKILL.md) | Coordinateur | Lecture des faits pivots, briefs, arbitrage, règles de verdict GO / GO sous conditions / NO-GO, standards de rédaction du dossier, usage de la mémoire. |
| [`ai-act-classification`](./skills/ai-act-classification/SKILL.md) | Juriste AI Act, Associé·e senior | Arbre de qualification : champ (art. 3), rôle fournisseur / déployeur, pratiques interdites (art. 5), haut risque (art. 6, Annexe III, dérogation 6(3) et profilage), obligations, calendrier. |
| [`gdpr-ai-checklist`](./skills/gdpr-ai-checklist/SKILL.md) | Expert·e RGPD | Rôles, base légale, données sensibles et inférences (art. 9), décision automatisée (art. 22, arrêt SCHUFA C-634/21 par analogie), AIPD (art. 35), transferts (chapitre V). |
| [`ai-security-dora`](./skills/ai-security-dora/SKILL.md) | Expert·e Cyber | Modèle de menaces IA (OWASP LLM 2025, MITRE ATLAS, ANSSI), AI Act art. 15, DORA (registre d'informations, art. 28 à 30), NIS2. |
| [`cloud-sovereignty`](./skills/cloud-sovereignty/SKILL.md) | Architecte Cloud | Architectures de référence, résidence vs souveraineté (CLOUD Act, FISA 702, SecNumCloud, EUCS), réversibilité, chiffrage avec hypothèses explicites. |
| [`audit-challenge`](./skills/audit-challenge/SKILL.md) | Auditeur·rice | Erreurs classiques à traquer, format d'une contestation (preuve tirée de la fiche + référence), verdict VALIDE / A_REVOIR, 4 contestations maximum. |
| [`devoteam-voice`](./skills/devoteam-voice/SKILL.md) | Coordinateur (rédaction finale) | Voix Devoteam « Forward-Deployed Tech Partner for AI Transformation » : ancrée dans la livraison, responsables et échéances, « Ce que cela signifie pour vous », vocabulaire à proscrire, sans toucher au fond juridique. |

- Moteur **direct** : la skill est injectée dans le prompt système de l'agent (bloc mis en cache), via `lib/skills.ts`.
- Moteur **managed** : `npm run setup:managed` téléverse les sept skills via la Skills API et les attache aux agents.
- Le dossier `skills/` est embarqué dans la fonction serverless (`outputFileTracingIncludes` dans `next.config.mjs`).

## La mémoire : « l'équipe se souvient » (S3)

Deux portées, chacune avec sa règle :

| Portée | Contenu | Réutilisée pour | Exemple |
|---|---|---|---|
| `organisation` | Faits durables sur **ce client** | Ses projets suivants | « Registre d'informations DORA : le fournisseur LLM (RI-0042) est identifié, stratégie de sortie à rédiger et à tester. » |
| `cabinet` | Leçons **transverses, anonymisées** | **Tous** les clients | « Quand les conseillers suivent un score à plus de 90 %, instruire l'art. 22 RGPD dès la première passe (raisonnement SCHUFA par analogie). » |

1. En fin de run, un **curateur** extrait des faits durables (jamais les conclusions propres au projet : verdict,
   classe de risque) et des leçons du cabinet rédigées sans nom ni détail client → `memory.learned` (avec `scope`).
2. Le navigateur les stocke (`lib/memory.ts`, `localStorage`) : par organisation, et une liste « cabinet »
   commune ; le lobby et le panneau « Mémoire » les affichent, chacune se réinitialise séparément.
3. Au run suivant, la War Room envoie les deux portées dans `RunRequest.memory` (40 faits au plus, dont 16 leçons
   du cabinet au plus) → `memory.recalled`.
4. **Moteur direct** : le coordinateur dispose du vrai **outil Memory de Claude** (`memory_20250818`, nom `memory`)
   sur un **système de fichiers virtuel limité à la requête** (`lib/memory-tool.ts`) :
   `/memories/organisations/<slug>.md` et `/memories/cabinet.md`, une puce `- [clé] fait (agent)` par élément,
   relu en `MemoryItem` à la fin. Chaque commande (`view`, `create`, `str_replace`…) → événement `memory.tool`.
5. **Moteur managed** : memory stores Managed Agents (`ai-clearance-cabinet` et `ai-clearance-org-<slug>`) montés
   dans la session et ré-ensemencés depuis le navigateur avant chaque run.
6. Le serveur de l'application ne persiste rien : effacer le stockage du navigateur efface la mémoire.

Chaque fait a une clé stable (`dora.registre-fournisseur-llm`, `cabinet.score-suivi-90`…) : un nouveau run met à
jour le fait au lieu de le dupliquer.

## Le serveur MCP `registre-ia` (S5)

`/api/mcp` est un **vrai serveur MCP** (transport Streamable HTTP, JSON-RPC 2.0 en POST, protocole `2025-06-18`,
sans session, réponses JSON) qui expose le système de gouvernance **fictif** de Banque Hexagone :

| Outil | Ce qu'il renvoie |
|---|---|
| `rechercher_precedents` | Décisions passées du comité IA de l'organisation + précédents anonymisés du cabinet (verdict, qualification, conditions). |
| `registre_fournisseurs` | Registre d'informations DORA : statut d'un prestataire TIC (région, clauses art. 30, stratégie de sortie, criticité). |
| `inventaire_ia` | Inventaire AI Act des systèmes déjà recensés (qualification, statut, responsable). |

Méthodes : `initialize`, `notifications/initialized` (202), `tools/list`, `tools/call`, `ping` ; `GET` → 405 ; corps
limité à 64 Ko ; entrées validées contre le schéma de chaque outil ; en-tête `Origin` contrôlé (protection
DNS rebinding) ; jeton facultatif.

- **Moteur direct** : les mêmes outils sont offerts aux agents comme *client tools* (Juriste et associé·e senior :
  précédents + inventaire ; Cyber et Cloud : registre fournisseurs ; coordinateur : tous) → événements `mcp.call`.
- **Moteur managed** : définissez `CLEARANCE_PUBLIC_URL` (URL **https publique** du déploiement) puis relancez
  `npm run setup:managed` : le serveur est attaché par URL (`<url>/api/mcp`) au coordinateur, au Juriste, à
  l'Expert·e Cyber et à l'Architecte Cloud. Si `CLEARANCE_MCP_TOKEN` protège l'endpoint, le script crée un vault
  avec un identifiant *bearer* et affiche `MANAGED_VAULT_ID`.
- **Claude Code** : `claude mcp add --transport http registre-ia http://localhost:3000/api/mcp`
  (ajoutez `--header "Authorization: Bearer <jeton>"` si `CLEARANCE_MCP_TOKEN` est défini).
- **Claude Desktop** : sur un déploiement public en https, *Settings › Connectors › Add custom connector* avec
  l'URL `https://<votre-déploiement>/api/mcp` (sans jeton : les connecteurs distants attendent OAuth). En local,
  passez par un pont stdio ↔ HTTP dans `claude_desktop_config.json`, par exemple
  `{"mcpServers": {"registre-ia": {"command": "npx", "args": ["-y", "mcp-remote", "http://localhost:3000/api/mcp"]}}}`
  (outil tiers, hors dépendances du projet).
- **Auto-test** : `node scripts/mcp-selftest.mjs http://localhost:3000/api/mcp`.

En production, ce serveur synthétique se remplace par les vrais systèmes : GRC (inventaire IA, décisions du
comité), registre DORA, ITSM, CRM.

## Le Messager et Slack (S6)

Le Messager (`messenger`, Haiku) suit les moteurs live via `withMessenger(ctx)` (`lib/notify.ts`) : il déduit les
jalons du flux d'événements (plan envoyé, chaque rapport avec sa conclusion, contestations, bascule du verdict,
escalade, résultat du vote, dossier prêt, approfondissements), rédige une ligne en français et émet un événement
`notify`. Sans clé API, la ligne vient d'un gabarit.

- Le fil est toujours visible dans la War Room (onglet `#comite-ia`).
- Avec `SLACK_WEBHOOK_URL` (webhook entrant, https), chaque ligne est aussi postée dans Slack : file ordonnée,
  délai de 5 s, *fire-and-forget* — un Slack lent ou en panne ne bloque ni ne casse jamais un run
  (`delivered: false`).
- `SLACK_CHANNEL_LABEL` règle le nom affiché (défaut `#comite-ia`).
- Le replay scénarise ses propres lignes : le wrapper ne s'applique qu'aux moteurs live (pas de doublon).

## Les livrables : dossier Word et deck exécutif (S7)

Quand l'événement `dossier.ready` arrive, la War Room affiche le dossier et propose **« Dossier Word »** et
**« Deck exécutif (.pptx) »**. Le navigateur envoie le JSON du dossier à `POST /api/docx` ou `POST /api/pptx`, qui
vérifient la taille (1 Mo maximum) et la forme (`isDossier`), normalisent chaque champ défensivement et renvoient le
fichier en pièce jointe (`Cache-Control: no-store`), sans rien conserver.

- **Word** (`lib/docx.ts`) : couverture, « Ce que cela signifie pour vous », synthèse, verdict, sections par expert,
  écarts, conditions (dont l'arbitrage du vote), feuille de route, chiffrage, contestations résolues,
  approfondissements, signatures.
- **Deck** (`lib/pptx.ts`, 5 diapositives) : 1 couverture (logo, « Building Agents of Change », titre, date) ·
  2 verdict et synthèse en 3 points (tuiles : verdict, classe de risque, nombre de conditions) · 3 qualification et
  écarts clés (tableau à en-tête Red Poppy) · 4 feuille de route et budget · 5 décision demandée et validation
  humaine. Titres-messages en phrase (~8 mots), logo sur la couverture uniquement, pied de page « Devoteam |
  Building Agents of Change » + numéro sur les diapositives de contenu.
- Les deux portent la mention « Généré par IA — à valider par des experts humains ».

Auto-tests hors ligne :
`node --experimental-strip-types scripts/docx-selftest.ts /tmp/dossier.docx` et
`node --experimental-strip-types scripts/pptx-selftest.ts /tmp/deck.pptx`.

## Le design system Devoteam

L'interface, le Word et le deck appliquent la charte officielle Devoteam 2026 « Building Agents of Change »,
traduite dans [`docs/BRAND.md`](./docs/BRAND.md) :

- **Couleurs** : texte Dark Grey `#3C3C3A` (jamais de noir pur), fonds blancs, **Red Poppy `#F8485E`** comme unique
  accent (chiffres clés, bandeaux, en-têtes de tableau, boutons — jamais pour du texte courant), Light Grey
  `#EFEEEE` pour les tuiles ; les couleurs d'accent ne servent qu'à la légende des agents et à la sémantique du
  verdict.
- **Typographie** : Montserrat Light / Medium / SemiBold ; titres en phrase qui énoncent le message ; typographie
  française (espaces insécables, « guillemets »).
- **Composants** : tuiles Light Grey (rayon ≈ 8 px, sans bordure ni ombre) ou cartes blanches à bandeau Red Poppy ;
  tableaux à en-tête Red Poppy ; pastilles Poppy Lighter ; tuiles chiffrées en SemiBold Red Poppy. **Interdits** :
  dégradés, ombres portées, cercles décoratifs, filets sous les titres.
- **Logo** : `public/brand/devoteam-logo.png` (et version blanche), une seule fois par vue, sur la couverture des
  livrables uniquement.
- **Icônes** : bibliothèque officielle convertie dans `components/brand-icons.tsx` (`<BrandIcon name size tone />`,
  24 icônes, gris / rouge / blanc uniquement, jamais sur un disque ou une tuile pleine) ; une icône par agent
  (`AGENTS[id].icon`), famille « statut » pour les verdicts ; PNG 256 px dans `public/brand/icons/png/` pour le Word
  et le deck.

## Données de la démo

Toutes les entrées (fiches projet, registre MCP, fiches à coller en direct) sont dans [`demo-data/`](demo-data/README.md).

## Lancer en local, tout branché (recommandé)

```bash
npm install
echo "ANTHROPIC_API_KEY=sk-ant-..." > .env.local   # la seule ligne à écrire soi-même
npm run local                                     # http://localhost:3000
```

`npm run local` fait tout le câblage, puis lance l'app en production sur `127.0.0.1` :

- génère un **code d'accès** pour les moteurs live et un **jeton** pour le registre MCP (dans `.env.local`, jamais affichés pour le jeton) ;
- provisionne **Claude Managed Agents** au premier lancement (environnement, 7 skills, mémoire du cabinet, 7 agents) et écrit les `MANAGED_*` dans `.env.local` ;
- sert le registre MCP **`registre-ia`** sur `/api/mcp` (protégé par le jeton) ; le moteur **direct** l'interroge directement.

Le code d'accès s'affiche au démarrage : saisissez-le dans les réglages ⚙ de l'app pour les moteurs direct et managed.

### Brancher le MCP sur Managed Agents : `npm run local:public`

Les agents Managed tournent dans le cloud d'Anthropic : ils ne voient pas `localhost`. Avec
[`cloudflared`](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/) installé
(`brew install cloudflared`), `npm run local:public` :

1. ouvre un tunnel Cloudflare gratuit (`https://<aléatoire>.trycloudflare.com`, sans compte) ;
2. relance `setup:managed` avec cette URL : le registre est attaché au coordinateur, au Juriste, à l'expert·e Cyber et à l'architecte Cloud, et le jeton est rangé dans un coffre (vault) Anthropic ;
3. lance l'app : les Managed Agents interrogent alors le registre en direct (événements `mcp.call` dans la War Room).

L'URL du tunnel change à chaque lancement : le script reprovisionne à chaque fois. Un `npm run local` sans
`--public` détache ensuite le registre des agents. Pendant que le tunnel est ouvert, l'app est publique : les moteurs live restent protégés par le code d'accès.

Options : `--port 4000`, `--dev` (rechargement à chaud), `--rebuild`.

## Démarrage rapide (manuel)

Prérequis : Node.js ≥ 20.11.

```bash
npm install
cp .env.example .env.local
npm run dev
# http://localhost:3000
```

**Sans aucune clé**, le moteur **replay** fonctionne : c'est la démo de scène, déterministe et hors ligne.
Lien direct : `http://localhost:3000/?case=creditsense&autostart=1&speed=1&engine=replay`.

### Passer en live (moteur direct)

Renseignez `ANTHROPIC_API_KEY` dans `.env.local` (ou `ANTHROPIC_AUTH_TOKEN`), puis relancez `npm run dev`.
Le moteur **direct** apparaît dans le sélecteur ; il orchestre l'équipe avec la Messages API.

Pour les scripts en ligne de commande (dont `setup:managed`), vous pouvez aussi vous authentifier avec
`ant auth login` : le SDK Anthropic lit alors le profil actif. Attention : l'application web n'active les
moteurs live que si `ANTHROPIC_API_KEY` ou `ANTHROPIC_AUTH_TOKEN` est défini (`lib/engines/index.ts`) ;
`ant auth login` seul suffit pour les scripts, pas pour le sélecteur de moteurs.

Par défaut les spécialistes tournent déjà sur `claude-sonnet-5-5` et seuls le coordinateur, l'auditeur et
l'associé·e senior utilisent `claude-opus-5-5` (S8). Pour une répétition moins coûteuse, désactivez vote et
approfondissements (`?vote=0&deepdive=0`) ou baissez `CLEARANCE_MAX_COST_USD`.

### Moteur Managed Agents

```bash
npm run setup:managed            # idempotent ; --refresh-skills pour republier les skills
```

Le script crée (ou met à jour) un environnement cloud, téléverse les sept skills, crée le memory store du cabinet,
attache le serveur MCP `registre-ia` si `CLEARANCE_PUBLIC_URL` est défini, crée les six agents du roster (quatre
spécialistes sur le modèle *specialist*, auditeur et associé·e senior sur le modèle *lead*) puis le coordinateur,
enregistre l'état dans `.managed.json` (ignoré par git) et affiche :

```
MANAGED_ENVIRONMENT_ID=env_...
MANAGED_COORDINATOR_ID=agent_...
MANAGED_MEMORY_STORES={"cabinet":"memstore_..."}
MANAGED_VAULT_ID=...            # seulement si CLEARANCE_MCP_TOKEN est défini
```

Copiez ces lignes dans `.env.local` (et dans Vercel). Le moteur **managed** devient disponible (il exige
aussi `ANTHROPIC_API_KEY`). Avec `CLEARANCE_ENGINE=auto`, l'ordre de préférence est managed > direct > replay.

### Variables d'environnement

Modèle complet : [`.env.example`](./.env.example).

| Variable | Rôle |
|---|---|
| `ANTHROPIC_API_KEY` | Clé API (serveur uniquement). Sans elle, seul le replay est disponible. |
| `CLEARANCE_ENGINE` | Moteur quand l'UI demande « auto » : `auto` \| `replay` \| `direct` \| `managed`. |
| `CLEARANCE_MODEL_LEAD` | Coordinateur, auditeur·rice, associé·e senior (défaut `claude-opus-5-5`). |
| `CLEARANCE_MODEL_SPECIALIST` | Les quatre spécialistes (défaut `claude-sonnet-5-5`). |
| `CLEARANCE_MODEL_FAST` | Le Messager (défaut `claude-haiku-5-5`). |
| `MANAGED_ENVIRONMENT_ID` / `MANAGED_COORDINATOR_ID` | Produits par `npm run setup:managed`. |
| `MANAGED_MEMORY_STORES` | Identifiants des memory stores (JSON `{"cabinet": "memstore_…", "organisations": {…}}`), produit par le setup ; à défaut, retrouvés ou créés par nom. |
| `MANAGED_MEMORY` | `off` pour désactiver les memory stores du moteur managed. |
| `MANAGED_VAULT_ID` | Vault portant le jeton du serveur MCP (produit par le setup si `CLEARANCE_MCP_TOKEN` est défini). |
| `CLEARANCE_PUBLIC_URL` | URL https publique du déploiement : Managed Agents y joint `registre-ia` (`<url>/api/mcp`). Inutile pour replay et direct. |
| `CLEARANCE_MCP_TOKEN` | Facultatif : exige `Authorization: Bearer <jeton>` sur `/api/mcp`. |
| `CLEARANCE_MCP_ALLOWED_ORIGINS` | Facultatif : origines navigateur autorisées sur `/api/mcp` en plus de la sienne. |
| `SLACK_WEBHOOK_URL` | Facultatif : webhook entrant Slack (https) du Messager. |
| `SLACK_CHANNEL_LABEL` | Nom de canal affiché (défaut `#comite-ia`). |
| `CLEARANCE_DEEPDIVE_MAX` | Nombre maximal d'approfondissements (défaut 3). |
| `CLEARANCE_MAX_COST_USD` | Plafond de coût d'un run live complet, en dollars (défaut 10). |
| `CLEARANCE_ACCESS_CODE` | Protège les moteurs live d'un déploiement public (le replay reste ouvert). En production, sans code, les moteurs live sont désactivés (sauf `CLEARANCE_ALLOW_OPEN_LIVE=1`). |
| `CLEARANCE_MAX_LIVE_RUNS` | Nombre de runs live simultanés par instance (défaut 3). |
| `CLEARANCE_BRAND_NAME` | Nom de marque inscrit dans les livrables (défaut : `NEXT_PUBLIC_BRAND_NAME`, puis « Devoteam »). |

### Vérifications

```bash
npm run typecheck                 # TypeScript strict
npm run build                     # build de production Next.js
npm run test:e2e                  # parcours complet (après build)
node --experimental-strip-types scripts/docx-selftest.ts /tmp/dossier.docx
node --experimental-strip-types scripts/pptx-selftest.ts /tmp/deck.pptx
node --experimental-strip-types scripts/direct-mock-test.ts     # moteur direct, client simulé, sans réseau
node --experimental-strip-types scripts/managed-mock-test.ts    # traduction des événements managed, sans réseau
node scripts/mcp-selftest.mjs http://localhost:3000/api/mcp     # serveur MCP (serveur lancé)
```

## Déploiement sur Vercel

1. Importez le dépôt dans Vercel (framework détecté : Next.js).
2. Variables d'environnement : `ANTHROPIC_API_KEY`, `CLEARANCE_ENGINE`, éventuellement `CLEARANCE_MODEL_*`,
   `MANAGED_*`, `CLEARANCE_PUBLIC_URL` (l'URL Vercel, pour le MCP en managed), `SLACK_WEBHOOK_URL`, et
   **`CLEARANCE_ACCESS_CODE`** pour toute URL publique (sans lui, les moteurs live restent fermés en production).
3. **Durée d'exécution** : un run live dure 6 à 10 minutes avec escalade, vote et approfondissements. `/api/run` déclare `maxDuration = 300` (secondes),
   la limite du plan **Hobby** : un run live plus long y est coupé (le replay n'est pas concerné). Sur le plan **Pro**, passez à `800`.
   Pour une démo live complète, préférez `npm run local:public`.
4. Le flux SSE envoie un *heartbeat* toutes les 15 s pour que les proxys ne ferment pas la connexion.
5. Le replay ne consomme rien et reste accessible sans code : c'est la vitrine publique.

## Les moteurs : lequel utiliser ?

| Moteur | Prérequis | Durée | Quand l'utiliser |
|---|---|---|---|
| **replay** | Aucun (ni clé, ni réseau) | ≈ 2 min 25 (CreditSense) et ≈ 1 min 10 (Copilote) à `speed=1`, réglable de 0,25 à 20 via `speed` | Sur scène, en répétition, en démo publique, en secours hors ligne. Déterministe : même déroulé à chaque fois, S1 à S10 compris (lignes `#comite-ia` scénarisées). Cas CreditSense et Copilote uniquement. |
| **direct** | `ANTHROPIC_API_KEY` | 3 à 8 min | Analyse live d'une vraie fiche (y compris une fiche personnalisée, 200 à 12 000 caractères). Orchestration explicite et lisible dans `lib/engines/direct.ts`, outil Memory réel, outils registre, sorties structurées validées par JSON Schema. |
| **managed** | Clé + `npm run setup:managed` | 4 à 10 min (plafond 12 min 30, budget de session = `CLEARANCE_MAX_COST_USD`) | Montrer l'architecture cible : coordination côté Claude Managed Agents (coordinateur + roster + skills + memory stores + MCP), chaque session reste consultable dans la Console comme piste d'audit. Base pour les revues de portefeuille (workflow runs). |

## IA responsable

- **Données fictives uniquement.** Banque Hexagone n'existe pas. **Ne saisissez jamais de données client
  classées C2 (confidentiel) ou C3 (secret)** dans une démo, une fiche personnalisée ou un déploiement public :
  en mode live, la fiche est envoyée à l'API Claude et, en mode managed, conservée dans la session Managed Agents.
- **Un brouillon, pas une décision.** Le dossier est un premier jet à faire valider par des experts qualifiés ;
  il porte la mention « Généré par IA — à valider par des experts humains » et liste les fonctions qui doivent signer.
- **Pas un conseil juridique.** Les références sont citées pour être vérifiées ; les skills interdisent d'inventer
  un article, un arrêt ou une date et imposent « à vérifier » en cas de doute.
- **Calendrier AI Act mouvant.** Interdictions applicables depuis le 2 février 2025, obligations des modèles
  d'IA à usage général depuis le 2 août 2025 ; les obligations des systèmes à haut risque de l'Annexe III étaient
  prévues pour le 2 août 2026 (art. 113), mais la proposition « Digital Omnibus » (novembre 2025) proposait de les
  reporter (au plus tard au 2 décembre 2027 pour l'Annexe III). Vérifier si ce report a été adopté et publié : à
  défaut, ces obligations sont déjà applicables. Le dossier renvoie toujours au **calendrier en vigueur** plutôt
  que d'affirmer une date.
- **Transparence.** Chaque contribution est attribuée à un agent ; contestations, escalade, bulletins de vote et
  approfondissements sont conservés dans le dossier.
- **Mémoire du cabinet anonymisée.** Une leçon de portée « cabinet » est réutilisée pour tous les clients : elle ne
  doit contenir ni nom, ni chiffre, ni détail permettant d'identifier un client. En production, elle passe par une
  revue humaine avant d'être partagée.
- **Coût maîtrisé.** Chaque run live est plafonné (`CLEARANCE_MAX_COST_USD`) ; la boucle d'approfondissement est
  bornée en nombre d'itérations.

## Crédits

Construit sur **[rosscrooke/specialist-swarm](https://github.com/rosscrooke/specialist-swarm)** — l'atelier
« Option 3 — Specialist Swarm » (coordinateur + spécialistes + skills sur Claude Managed Agents). L'atelier
d'origine (Deal Desk) est conservé intact sous [`workshop/`](./workshop/README.md).

Réalisé par un consultant Devoteam pour l'Anthropic Partner Basecamp. Charte graphique : Devoteam 2026
« Building Agents of Change ».

## Organisation du dépôt

```
app/
  api/run/route.ts        POST -> flux SSE de RunEvent ; GET -> { engines, protected }
  api/docx/route.ts       POST Dossier -> .docx
  api/pptx/route.ts       POST Dossier -> .pptx (deck exécutif, S7)
  api/mcp/route.ts        Serveur MCP registre-ia (Streamable HTTP, S5)
  ...                     War Room (page, composants client)
components/               Composants React (constellation, vote, panneaux registre / #comite-ia, brand-icons.tsx)
lib/
  protocol.ts             Contrat d'événements moteurs <-> UI (RunEvent, RunRequest, RunOptions, EngineContext)
  agents.ts               Roster : noms, rôles, couleurs, icônes, skills, niveaux de modèle, DEFAULT_MODELS
  dossier.ts              Type Dossier, JSON Schema, libellés, isDossier
  cases.ts                Cas de démo fictifs (CreditSense, Copilote) et limites des fiches personnalisées
  skills.ts               Lecture des skills/*/SKILL.md
  docx.ts · pptx.ts       Livrables Word et PowerPoint
  memory.ts               Mémoire côté navigateur (organisation + cabinet)
  memory-tool.ts          FS virtuel de l'outil Memory (moteur direct)
  notify.ts               Le Messager : withMessenger, Slack (S6)
  mcp/                    contract.ts (outils), registry.ts (données fictives)
  engines/                index.ts (routeur), replay.ts, direct.ts (+ direct/), managed.ts
  replay/                 Enregistrements de démo (creditsense.ts, copilot.ts, types.ts)
skills/                   Les sept playbooks métier (SKILL.md)
scripts/
  setup-managed.ts        Provisionnement Managed Agents (idempotent)
  *-selftest.* / *-mock-test.ts / e2e.mjs   Auto-tests hors ligne et parcours de bout en bout
docs/
  ARCHITECTURE.md         Protocole, flux, moteurs, défaillances, sécurité
  STRETCH-GOALS.md        Les objectifs bonus S1 à S10
  BRAND.md                Charte Devoteam appliquée à l'app, au Word et au deck
public/brand/             Logos et icônes Devoteam (SVG + PNG)
workshop/                 Atelier specialist-swarm d'origine (Python, préservé)
DEMO.md                   Script de scène minuté, checklist, préparation des questions
```
