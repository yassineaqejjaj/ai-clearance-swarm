# AI Clearance

> **Abstract (EN).** AI Clearance is a swarm of Claude agents that produces, in minutes, the go / no-go
> decision dossier an AI governance committee needs before an enterprise AI project goes live — against the
> EU AI Act (Regulation (EU) 2024/1689), GDPR, DORA / NIS2 and cloud sovereignty. A coordinator briefs four
> specialists in parallel (AI Act lawyer, GDPR expert, cyber / DORA expert, cloud architect), an auditor
> challenges their conclusions, challenged specialists revise (the live verdict can flip), the coordinator
> writes a structured dossier exported to Word, and a memory curator remembers what it learned about the
> organisation so the next project goes faster. Three interchangeable engines stream the same event protocol:
> a deterministic **replay** (no API key, never fails on stage), a **direct** engine orchestrating the Claude
> Messages API, and a **managed** engine running on Claude Managed Agents (coordinator + roster + skills).
> All demo data is fictitious. Built for the Anthropic Partner Basecamp hackathon (specialist-swarm track).

---

## Le pitch

**Le problème.** Une banque a **40 projets d'IA en attente** devant son comité de gouvernance. Chaque
diagnostic de conformité mobilise **5 experts pendant 3 semaines** : juriste AI Act, DPO, RSSI, architecte
cloud, contrôle interne. Résultat : le comité devient le goulot d'étranglement de la transformation, et les
projets attendent des mois une réponse qui tient en quelques pages.

**La solution.** AI Clearance confie le premier jet à une équipe d'agents Claude spécialisés, chacun guidé
par un playbook métier (une *skill*). En **4 minutes**, le comité reçoit un dossier de décision structuré :
classe de risque, rôle AI Act, constats sourcés article par article, écarts bloquants, conditions de mise en
production, feuille de route chiffrée, contestations résolues et liste des signataires.

**Le principe.** *L'humain valide au lieu de rédiger.* Les experts ne disparaissent pas : ils relisent,
corrigent et signent un dossier déjà argumenté, au lieu de partir d'une page blanche.

## Ce que le jury voit en 3 minutes

1. **La fiche projet CreditSense** (Banque Hexagone, fictive) : un score de crédit interne + une explication
   rédigée par un LLM américain. La fiche dit « score indicatif, le conseiller garde la main ».
2. **Le fan-out** : l'Associé·e IA de confiance lit la fiche et briefe les 4 spécialistes, qui analysent
   **en parallèle**, en streaming, chacun dans sa colonne de la *War Room*.
3. **Le flip** : la Juriste AI Act conclut d'abord « risque limité ». L'Auditeur·rice conteste : le système
   fait du **profilage**, donc la dérogation de l'art. 6(3) ne s'applique pas (dernier alinéa) — et les
   conseillers suivent le score dans **94 %** des cas. La juriste révise : la jauge bascule en direct sur
   **HAUT RISQUE** (Annexe III, point 5 b).
4. **Le dossier** : verdict **GO sous conditions**, 3 écarts bloquants (dossier de conformité fournisseur AI Act,
   AIPD avec le DPO, données sensibles DSP2) et des conditions préalables à la production (FRIA, région UE
   contractualisée, clauses et registre DORA), export **Word** aux couleurs Devoteam en un clic.
5. **« Projet suivant »** : le Copilote Conseiller de la même banque. L'équipe **se souvient** (fournisseur LLM déjà identifié
   pour le registre DORA, modèle d'AIPD, gouvernance) et rend un **GO** plus vite.

Le script minuté est dans [`DEMO.md`](./DEMO.md).

## Architecture

```mermaid
flowchart LR
    subgraph Browser["Navigateur — War Room (React 19)"]
        UI["War Room<br/>colonnes agents, jauge de verdict,<br/>timeline, dossier"]
        MEM[("Mémoire par organisation<br/>localStorage")]
        UI <--> MEM
    end

    UI -- "POST /api/run<br/>RunRequest (+ mémoire)" --> RUN
    RUN -- "SSE : flux de RunEvent" --> UI
    UI -- "POST /api/docx<br/>Dossier JSON" --> DOCX["/api/docx<br/>lib/docx.ts"]
    DOCX -- ".docx Devoteam" --> UI

    subgraph Server["Next.js 16 — runtime Node.js"]
        RUN["/api/run<br/>validation, code d'accès,<br/>heartbeat SSE"] --> ROUTER{"Routeur de moteurs<br/>lib/engines/index.ts"}
        ROUTER -->|"replay"| REPLAY["Replay<br/>enregistrements déterministes<br/>aucune clé, aucun réseau"]
        ROUTER -->|"direct"| DIRECT["Direct — Messages API<br/>1. plan du coordinateur<br/>2. 4 spécialistes en parallèle<br/>3. contre-expertise de l'auditeur<br/>4. révisions<br/>5. Dossier structuré (JSON Schema)<br/>6. curateur de mémoire"]
        ROUTER -->|"managed"| MANAGED["Managed — Claude Managed Agents<br/>session multi-agents :<br/>coordinateur + roster + skills"]
        SKILLS[("skills/*/SKILL.md")] -.-> DIRECT
    end

    DIRECT <--> API["Claude API"]
    MANAGED <--> MA["Claude Managed Agents<br/>(provisionné par npm run setup:managed)"]
    SKILLS -.->|"upload Skills API"| MA
```

Points clés :

- **Un seul contrat** : les trois moteurs émettent exactement les mêmes événements (`lib/protocol.ts`). L'interface
  ne sait pas quel moteur tourne ; on peut basculer du replay au live sans changer une ligne d'UI.
- **Le serveur ne stocke rien** : ni fiche projet, ni dossier, ni mémoire. La mémoire vit dans le navigateur et
  voyage avec chaque requête.
- Détails (protocole d'événements, modes de défaillance, sécurité) : [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md).

## L'équipe d'agents

Source de vérité : [`lib/agents.ts`](./lib/agents.ts).

| Agent | Identifiant | Rôle | Skill | Niveau de modèle | Ce qu'il fait |
|---|---|---|---|---|---|
| Associé·e IA de confiance | `coordinator` | Coordination & synthèse | `clearance-method` | lead | Lit la fiche projet, briefe chaque spécialiste, arbitre et rédige le dossier de décision go / no-go. |
| Juriste AI Act | `aiact` | Qualification & obligations | `ai-act-classification` | specialist | Qualifie le système au regard du Règlement (UE) 2024/1689 : rôle (fournisseur / déployeur), niveau de risque, obligations et calendrier. |
| Expert·e RGPD | `privacy` | Données personnelles | `gdpr-ai-checklist` | specialist | Analyse les traitements : base légale, article 22, AIPD, minimisation, droits des personnes, transferts. |
| Expert·e Cyber | `security` | Sécurité IA · DORA · NIS2 | `ai-security-dora` | specialist | Évalue la surface d'attaque propre à l'IA (injection, empoisonnement, fuite) et les exigences DORA / NIS2. |
| Architecte Cloud | `cloud` | Hébergement & souveraineté | `cloud-sovereignty` | specialist | Propose l'architecture cible, la localisation des données, la réversibilité et une estimation de coût. |
| Auditeur·rice | `auditor` | Contre-expertise | `audit-challenge` | lead | Relit les conclusions de chaque spécialiste, cherche les erreurs de qualification et les angles morts, et les conteste. |

Les agents « lead » utilisent `CLEARANCE_MODEL_LEAD`, les « specialist » `CLEARANCE_MODEL_SPECIALIST`
(par défaut `claude-opus-5-5` pour les deux).

## Les skills

Chaque agent suit un playbook métier écrit en français, versionné dans le dépôt : c'est là que réside
l'expertise, pas dans le code.

| Skill | Agent | Contenu |
|---|---|---|
| [`clearance-method`](./skills/clearance-method/SKILL.md) | Coordinateur | Lecture des faits pivots, briefs, arbitrage, règles de verdict GO / GO sous conditions / NO-GO, standards de rédaction du dossier, usage de la mémoire. |
| [`ai-act-classification`](./skills/ai-act-classification/SKILL.md) | Juriste AI Act | Arbre de qualification : champ (art. 3), rôle fournisseur / déployeur, pratiques interdites (art. 5), haut risque (art. 6, Annexe III, dérogation 6(3) et profilage), obligations, calendrier. |
| [`gdpr-ai-checklist`](./skills/gdpr-ai-checklist/SKILL.md) | Expert·e RGPD | Rôles, base légale, données sensibles et inférences (art. 9), décision automatisée (art. 22, arrêt SCHUFA C-634/21), AIPD (art. 35), transferts (chapitre V). |
| [`ai-security-dora`](./skills/ai-security-dora/SKILL.md) | Expert·e Cyber | Modèle de menaces IA (OWASP LLM 2025, MITRE ATLAS, ANSSI), AI Act art. 15, DORA (registre d'informations, art. 28 et 30), NIS2. |
| [`cloud-sovereignty`](./skills/cloud-sovereignty/SKILL.md) | Architecte Cloud | Architectures de référence, résidence vs souveraineté (CLOUD Act, FISA 702, SecNumCloud, EUCS), réversibilité, chiffrage avec hypothèses explicites. |
| [`audit-challenge`](./skills/audit-challenge/SKILL.md) | Auditeur·rice | Erreurs classiques à traquer, format d'une contestation (preuve tirée de la fiche + référence), verdict VALIDE / A_REVOIR, 4 contestations maximum. |

- Moteur **direct** : la skill est injectée dans le prompt système de l'agent (bloc mis en cache), via `lib/skills.ts`.
- Moteur **managed** : `npm run setup:managed` téléverse les six skills via la Skills API et les attache aux agents.
- Le dossier `skills/` est embarqué dans la fonction serverless (`outputFileTracingIncludes` dans `next.config.mjs`).

## La mémoire : « l'équipe se souvient »

1. À la fin d'un run, un **curateur de mémoire** extrait au plus 6 faits **durables** sur l'organisation
   (fournisseur LLM déjà identifié pour le registre DORA, modèle d'AIPD établi avec le DPO, procédure de validation des modèles,
   charte IA générative…). Jamais les conclusions propres au projet (verdict, classe de risque).
2. Le navigateur les stocke **par organisation** (localStorage) et les affiche dans le panneau « Mémoire de l'organisation ».
3. Au run suivant pour la même organisation, la War Room les envoie dans `RunRequest.memory` (40 faits maximum,
   tronqué côté serveur). Le serveur les injecte dans le contexte des agents concernés (événement `memory.recalled`) ;
   les agents les réutilisent en le signalant (« acquis du dossier précédent, à confirmer »).
4. Le serveur ne persiste rien : effacer le stockage du navigateur efface la mémoire.

Chaque fait a une clé stable (`dora.registre-fournisseur-llm`, `privacy.modele-aipd-ia`…) : un nouveau run met à
jour le fait au lieu de le dupliquer.

## Le dossier Word

Quand l'événement `dossier.ready` arrive, la War Room affiche le dossier et propose **« Télécharger le dossier
Word »**. Le navigateur envoie le JSON du dossier à `POST /api/docx`, qui :

- vérifie la taille (1 Mo maximum) et la forme (`isDossier`), puis normalise chaque champ défensivement ;
- construit le document avec la bibliothèque `docx` (`lib/docx.ts`) selon la charte Devoteam
  ([`docs/BRAND.md`](./docs/BRAND.md)) : couverture, synthèse en 3 points, verdict, sections par expert,
  tableau des écarts, conditions, feuille de route, chiffrage, contestations résolues, signatures ;
- porte la mention « Généré par IA — à valider par des experts humains » ;
- renvoie le fichier en pièce jointe (`Cache-Control: no-store`), sans rien conserver.

Auto-test hors ligne : `node --experimental-strip-types scripts/docx-selftest.ts /tmp/dossier.docx`.

## Démarrage rapide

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

Pour une démo live plus rapide : `CLEARANCE_MODEL_SPECIALIST=claude-sonnet-5-5`.

### Moteur Managed Agents

```bash
npm run setup:managed            # idempotent ; --refresh-skills pour republier les skills
```

Le script crée (ou met à jour) un environnement cloud, téléverse les six skills, crée les cinq agents du roster
puis le coordinateur, enregistre l'état dans `.managed.json` (ignoré par git) et affiche :

```
MANAGED_ENVIRONMENT_ID=env_...
MANAGED_COORDINATOR_ID=agent_...
```

Copiez ces deux lignes dans `.env.local` (et dans Vercel). Le moteur **managed** devient disponible (il exige
aussi `ANTHROPIC_API_KEY`). Avec `CLEARANCE_ENGINE=auto`, l'ordre de préférence est managed > direct > replay.

### Variables d'environnement

| Variable | Rôle |
|---|---|
| `ANTHROPIC_API_KEY` | Clé API (serveur uniquement). Sans elle, seul le replay est disponible. |
| `CLEARANCE_ENGINE` | Moteur quand l'UI demande « auto » : `auto` \| `replay` \| `direct` \| `managed`. |
| `CLEARANCE_MODEL_LEAD` / `CLEARANCE_MODEL_SPECIALIST` | Modèles du moteur direct (défaut `claude-opus-5-5`). |
| `MANAGED_ENVIRONMENT_ID` / `MANAGED_COORDINATOR_ID` | Produits par `npm run setup:managed`. |
| `CLEARANCE_ACCESS_CODE` | Protège les moteurs live d'un déploiement public (le replay reste ouvert). |
| `CLEARANCE_BRAND_NAME` | Nom de marque inscrit dans le document Word (défaut : `NEXT_PUBLIC_BRAND_NAME`, puis « Devoteam »). |

### Vérifications

```bash
npm run typecheck                 # TypeScript strict
npm run build                     # build de production Next.js
node --experimental-strip-types scripts/docx-selftest.ts /tmp/dossier.docx
```

## Déploiement sur Vercel

1. Importez le dépôt dans Vercel (framework détecté : Next.js).
2. Variables d'environnement : `ANTHROPIC_API_KEY`, `CLEARANCE_ENGINE`, éventuellement `CLEARANCE_MODEL_*`,
   `MANAGED_ENVIRONMENT_ID`, `MANAGED_COORDINATOR_ID`, et **`CLEARANCE_ACCESS_CODE`** pour toute URL publique.
3. **Durée d'exécution** : un run live dure 2 à 5 minutes. `/api/run` déclare `maxDuration = 800` (secondes) :
   il faut le plan **Pro avec Fluid compute** (activé par défaut sur les nouveaux projets). Sur un plan dont la
   limite est plus basse, Vercel coupe la fonction et la War Room reçoit un flux interrompu : utilisez le replay ou
   des modèles plus rapides.
4. Le flux SSE envoie un *heartbeat* toutes les 15 s pour que les proxys ne ferment pas la connexion.
5. Le replay ne consomme rien et reste accessible sans code : c'est la vitrine publique.

## Les moteurs : lequel utiliser ?

| Moteur | Prérequis | Durée | Quand l'utiliser |
|---|---|---|---|
| **replay** | Aucun (ni clé, ni réseau) | Quelques minutes à `speed=1` (cadence de scène), réglable de 0,25 à 20 via `speed` | Sur scène, en répétition, en démo publique, en secours hors ligne. Déterministe : même déroulé à chaque fois. Cas CreditSense et Copilote uniquement. |
| **direct** | `ANTHROPIC_API_KEY` | 2 à 5 min | Analyse live d'une vraie fiche (y compris une fiche personnalisée, 200 à 12 000 caractères). Orchestration explicite et lisible dans `lib/engines/direct.ts`, sorties structurées validées par JSON Schema. |
| **managed** | Clé + `npm run setup:managed` | 3 à 8 min (plafond 12 min, budget de session plafonné) | Montrer l'architecture cible : la coordination tourne côté Claude Managed Agents (coordinateur + roster + skills), chaque session reste consultable dans la Console comme piste d'audit. Base pour les revues de portefeuille (workflow runs). |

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
- **Transparence.** Chaque contribution est attribuée à un agent, les contestations et leurs résolutions sont
  conservées dans le dossier.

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
  ...                     War Room (page, composants client)
components/               Composants React (dont brand-icons.tsx)
lib/
  protocol.ts             Contrat d'événements moteurs <-> UI (RunEvent, RunRequest, EngineContext)
  agents.ts               Roster : noms, rôles, couleurs, skills, niveaux de modèle
  dossier.ts              Type Dossier, JSON Schema, libellés, isDossier
  cases.ts                Cas de démo fictifs (CreditSense, Copilote) et limites des fiches personnalisées
  skills.ts               Lecture des skills/*/SKILL.md
  docx.ts                 Génération du dossier Word
  engines/                index.ts (routeur), replay.ts, direct.ts, managed.ts
  replay/                 Enregistrements de démo (creditsense.ts, copilot.ts, types.ts)
skills/                   Les six playbooks métier (SKILL.md)
scripts/
  setup-managed.ts        Provisionnement Managed Agents (idempotent)
  docx-selftest.ts        Auto-test du document Word
docs/
  ARCHITECTURE.md         Protocole, moteurs, défaillances, sécurité
  BRAND.md                Charte Devoteam appliquée à l'app et au Word
public/brand/             Logos et icônes Devoteam
workshop/                 Atelier specialist-swarm d'origine (Python, préservé)
DEMO.md                   Script de scène minuté, checklist, préparation des questions
```
