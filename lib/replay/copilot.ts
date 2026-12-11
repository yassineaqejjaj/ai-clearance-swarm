/**
 * Recording: Copilote Conseiller (Banque Hexagone, fictive). ~1 min 20 s at speed 1 with every option on.
 *
 * Storyline: shorter run, early GO / risque minimal. Memory views (organisation + cabinet), 4 briefs in
 * ONE message, registry (MCP) calls, no escalation (risque minimal), no contested call (no vote), synthesis
 * in the Devoteam voice, one deep dive then STOP, 2 organisation facts learned. The Messager posts to
 * #comite-ia throughout.
 *
 * When the organisation's memory is sent (typically after CreditSense), the cloud and security agents
 * visibly reuse it and the architect finishes earlier ("l'équipe se souvient"). When the cabinet lesson
 * on purpose limitation is recalled, the Expert·e RGPD applies it in its first pass and the auditor
 * validates without any challenge (no revision round).
 */

import { ORGANISATION } from "../cases";
import type { DeepDive, Dossier, Finding, Gap } from "../dossier";
import { MEMORY_ROOT, organisationFile } from "../memory-tool";
import type { MemoryItem } from "../protocol";
import {
  branch,
  deepDiveSeparator,
  dynamic,
  emit,
  hasCabinetLesson,
  log,
  mcp,
  memoryTool,
  notify,
  organisationMemory,
  output,
  parallel,
  recall,
  REVISION_SEPARATOR,
  status,
  stream,
  tool,
  usage,
  wait,
  when,
  type Recording,
  type ReplayContext,
  type ReplayStep,
} from "./types";

const SOURCE = "Copilote Conseiller";
const ORG_FILE = organisationFile(ORGANISATION);

/** Cabinet lesson on purpose limitation (learned on CreditSense, reused here). */
const PURPOSE_LESSON = /finalit|5\(1\)\(b\)|6\(4\)/i;
const purposeLesson = (ctx: ReplayContext) => hasCabinetLesson(ctx, PURPOSE_LESSON);
const hasOrgMemory = (ctx: ReplayContext) => organisationMemory(ctx).length > 0;

// ---------------------------------------------------------------------------------------------
// Texts
// ---------------------------------------------------------------------------------------------

const READING_BASE = `**Lecture de la fiche.** Le Copilote Conseiller est un assistant d'IA générative pour les conseillers : recherche documentaire (RAG), résumés de contrats, brouillons d'e-mails **relus et envoyés par le conseiller**. La fiche exclut explicitement l'octroi de crédit, la tarification et l'évaluation des clients. Échelle importante : 3 500 conseillers, ~40 000 requêtes par jour sur des données clients.`;

const READING_MEMORY = `${READING_BASE}

La mémoire de l'organisation est disponible : le fournisseur LLM et sa région UE sont déjà connus depuis CreditSense. Je briefe les quatre spécialistes en parallèle, l'architecte peut aller à l'essentiel.`;

const READING_NO_MEMORY = `${READING_BASE}

Même fournisseur LLM que CreditSense, dans sa région UE : le contrat est à vérifier. Je briefe les quatre spécialistes en parallèle.`;

const PLAN_SUMMARY =
  "Assistant d'IA générative pour les conseillers (RAG, résumés, brouillons d'e-mails envoyés par l'humain), sans usage en crédit, tarification ni évaluation. Enjeux : confirmer l'absence de haut risque, transparence et maîtrise de l'IA, finalité des données clients, sécurité du RAG.";

const BRIEFS = {
  aiact:
    "Confirme la qualification (Annexe III, art. 50) d'un assistant rédactionnel sans usage d'évaluation, précise le rôle de la banque, les obligations du fournisseur du modèle et le calendrier.",
  privacy:
    "Examine la base légale, la minimisation dans le RAG, la journalisation de 6 mois et l'opportunité d'une AIPD vu l'échelle (3 500 conseillers).",
  security:
    "Évalue l'injection de prompt via les e-mails et documents, le cloisonnement du RAG et la place du fournisseur LLM dans le dispositif DORA.",
  cloud:
    "Valide l'architecture (région UE du fournisseur, index dans le cloud privé) et chiffre le pilote et la généralisation.",
} as const;

const AIACT_TEXT = `**Conclusion :** Risque minimal : le Copilote n'entre dans aucun cas de l'Annexe III ; assemblé en interne, il a la banque pour fournisseur et déployeur ; la maîtrise de l'IA est le principal chantier.
- Recherche documentaire, résumés et brouillons sont hors Annexe III ; la fiche exclut explicitement crédit, tarification et évaluation des clients (AI Act art. 6(2) ; annexe III, pt 5(b)).
- Aucune pratique interdite identifiée (AI Act art. 5).
- Système assemblé en interne (Direction Data & IA + intégrateur) sur un modèle GPAI tiers et mis en service pour son propre usage : la banque en est fournisseur (fournisseur en aval, AI Act art. 3(3), 3(11) et 3(68)) et déployeur (art. 3(4)). Pour un système qui n'est pas à haut risque, les obligations restent limitées : art. 4, et art. 50(2) sous réserve de son exception (fonction d'assistance à la mise en forme standard, à vérifier).
- Les brouillons sont relus, modifiés et envoyés par le conseiller : pas d'interaction directe avec le client, pas de publication destinée à informer le public (AI Act art. 50(1) et 50(4) non déclenchés).
- Les obligations du modèle d'IA à usage général incombent à son fournisseur, applicables depuis le 2 août 2025 (AI Act art. 53 ; art. 55 le cas échéant).
- Maîtrise de l'IA : plan de formation des 3 500 conseillers, obligation applicable depuis le 2 février 2025 (AI Act art. 4).

**Points à vérifier :**
- Art. 50(2) (marquage des textes générés) : applicabilité à la banque en tant que fournisseur du système et portée de son exception (fonction d'assistance à la mise en forme standard, ou absence de modification substantielle des données d'entrée) ; la rédaction de brouillons complets en relève difficilement.
- Verrouiller l'interdiction d'usage pour évaluer la solvabilité des clients (annexe III pt 5(b)), tarifer une assurance vie ou santé (pt 5(c)) ou évaluer les conseillers (pt 4(b)) : sinon changement de destination et requalification (art. 25(1)(c)).
- Calendrier des obligations de l'art. 50 et aménagements proposés par l'Omnibus numérique : vérifier s'ils ont été adoptés et publiés.`;

const PRIVACY_TEXT = `**Conclusion :** Conformité RGPD atteignable : base légale et minimisation à documenter, AIPD requise en principe avant le pilote (deux critères WP248).
- Intérêt légitime de la banque à outiller ses conseillers, avec mise en balance documentée (RGPD art. 6(1)(f)).
- 3 500 conseillers, ~40 000 requêtes/jour sur des contrats et historiques clients : au moins deux critères WP248 (grande échelle, usage innovant, données hautement personnelles), AIPD requise en principe, à conduire avant l'ouverture du pilote — **mineur** (RGPD art. 35 ; lignes directrices WP248 rév.01).
- Le RAG ne doit exposer que le dossier du client consulté, sous contrôle des habilitations — **mineur**, condition avant pilote (RGPD art. 5(1)(c) et 25).
- Journalisation des requêtes 6 mois : proportionnée pour l'audit si l'accès aux journaux est restreint (RGPD art. 5(1)(e)).
- Contrat de sous-traitance avec le fournisseur, sans réutilisation des données pour l'entraînement (RGPD art. 28).
- Pas de décision automatisée : le conseiller décide et envoie (RGPD art. 22 non applicable).

**Points à vérifier :**
- Information des clients sur l'usage d'un assistant IA dans le traitement de leurs échanges (RGPD art. 13 et 14).`;

/** First pass when the cabinet lesson on purpose limitation was recalled (S3). */
const PRIVACY_TEXT_LESSON = `**Conclusion :** Conformité RGPD atteignable : base légale et minimisation à documenter, AIPD requise en principe avant le pilote ; leçon du cabinet appliquée, la finalité des résumés et journaux est verrouillée d'emblée.
- Leçon du cabinet : toute réutilisation de données clients pour une autre finalité exige un test de compatibilité et une règle écrite. Ici : aucune réutilisation des résumés ni des journaux pour du profilage ou du scoring commercial, inscrite dans la charte et contrôlée techniquement (RGPD art. 5(1)(b) et 6(4)).
- Intérêt légitime de la banque à outiller ses conseillers, avec mise en balance documentée (RGPD art. 6(1)(f)).
- 3 500 conseillers, ~40 000 requêtes/jour sur des contrats et historiques clients : au moins deux critères WP248, AIPD requise en principe, à conduire avant l'ouverture du pilote — **mineur** (RGPD art. 35 ; lignes directrices WP248 rév.01).
- Le RAG ne doit exposer que le dossier du client consulté, sous contrôle des habilitations — **mineur**, condition avant pilote (RGPD art. 5(1)(c) et 25).
- Prompts, résumés et réponses conservés 6 mois au plus, accès réservé à l'audit, purge automatique (RGPD art. 5(1)(e)).
- Contrat de sous-traitance avec le fournisseur, sans réutilisation des données pour l'entraînement (RGPD art. 28).
- Pas de décision automatisée : le conseiller décide et envoie (RGPD art. 22 non applicable).

**Points à vérifier :**
- Information des clients sur l'usage d'un assistant IA dans le traitement de leurs échanges (RGPD art. 13 et 14).`;

const DORA_MEMORY =
  "- Mémoire (CreditSense) : le fournisseur LLM est déjà identifié pour le registre d'informations DORA ; il suffit d'ajouter l'usage Copilote à son entrée — **mineur** (DORA art. 28(3)).";
const DORA_NO_MEMORY =
  "- Le fournisseur LLM doit figurer au registre d'informations, avec les clauses contractuelles DORA ; fonction a priori non critique — **mineur** (DORA art. 28(3) et 30).";

const securityText = (memory: boolean) => `**Conclusion :** Risque cyber modéré : l'injection de prompt indirecte via les e-mails et documents est le scénario principal ; ${
  memory ? "le cadre DORA du fournisseur, déjà engagé pour CreditSense, est à étendre au Copilote" : "le fournisseur LLM est à intégrer au dispositif DORA"
}.
- Les e-mails des clients entrent dans le contexte du modèle : injection de prompt indirecte possible — **mineur**, à tester avant pilote (OWASP LLM01:2025).
- Index RAG : cloisonnement par habilitation pour éviter qu'un conseiller accède au dossier d'un autre client — **mineur**, condition avant pilote (OWASP LLM02 et LLM08:2025).
- Aucun envoi automatique ni action autonome : agentivité limitée (OWASP LLM06:2025).
${memory ? DORA_MEMORY : DORA_NO_MEMORY}
- Fonction a priori non critique ou importante : clauses contractuelles de base suffisantes (DORA art. 30(2)).

**Points à vérifier :**
- Tests d'injection sur un jeu d'e-mails piégés avant l'ouverture du pilote.`;

const CLOUD_COSTS = `- Index documentaire et embeddings dans le cloud privé de la banque : données clients maîtrisées (hypothèse).
- Build ≈ 50 j-h × 800 € ≈ 40 k€ + intégration RAG et habilitations 30 k€ + red teaming 15 k€ ≈ 85 k€ (hypothèse TJM moyen ~800 €, fourchette 700-900 €).
- Run pilote (40 agences, ~5 000 req/jour) : 110 000 req/mois (22 jours ouvrés) × (3 000 + 400 tokens) ≈ 1,65 k€ de LLM + 1,5 k€ d'index + 2 k€ d'exploitation ≈ 5 k€/mois (hypothèse 3 € / 15 € par M tokens).
- Généralisation à 3 500 conseillers : coût LLM × 8 environ, à contenir par cache de prompt et routage vers un modèle plus léger (hypothèse).`;

const CLOUD_MEMORY = `**Conclusion :** Architecture validée : contractualisation de la région UE du fournisseur déjà engagée pour CreditSense, index dans le cloud privé ; étendre l'avenant au Copilote avant le pilote.
- Mémoire : contractualisation de la région UE engagée pour CreditSense (avenant en cours, clause DORA art. 30) — étendre l'avenant au périmètre Copilote avant le pilote (mémoire de l'organisation).
- Pas de transfert hors UE une fois l'avenant signé ; vérifier l'absence d'accès support depuis les États-Unis (RGPD chapitre V).
${CLOUD_COSTS}

**Points à vérifier :**
- Avenant étendu au Copilote signé avant l'ouverture du pilote.`;

const CLOUD_NO_MEMORY = `**Conclusion :** Architecture pertinente (région UE du fournisseur, index dans le cloud privé) sous réserve de confirmer la contractualisation de la région UE.
- Même fournisseur que CreditSense, dans sa région UE : vérifier que le contrat couvre cette région et ce nouvel usage (RGPD chapitre V ; DORA art. 30).
- Vérifier l'absence d'accès support depuis les États-Unis et la non-réutilisation des données pour l'entraînement (RGPD art. 28).
${CLOUD_COSTS}

**Points à vérifier :**
- Contrat région UE signé avant l'ouverture du pilote.`;

const AUDITOR_SUMMARY = `Contre-expertise des quatre rapports. La qualification « risque minimal » est solide : la fiche exclut tout usage d'évaluation et le conseiller envoie lui-même. Un seul point mineur sur la finalité des résumés et des journaux clients. Verdict : **validé**.`;

const PRIVACY_REVISION = `**Conclusion :** J'accepte c1 : la réutilisation des résumés et journaux clients pour du profilage ou du scoring commercial est interdite, et la rétention est encadrée.
- Finalité limitée à l'assistance du conseiller : aucune réutilisation pour du profilage ou du scoring commercial, inscrite dans la charte et contrôlée techniquement (RGPD art. 5(1)(b) et 6(4)).
- Prompts, résumés et réponses conservés 6 mois au plus, accès réservé à l'audit, purge automatique (RGPD art. 5(1)(e)).
- Mention ajoutée à l'AIPD (RGPD art. 35).`;

const AUDITOR_SUMMARY_LESSON = `Contre-expertise des quatre rapports. La qualification « risque minimal » est solide : la fiche exclut tout usage d'évaluation et le conseiller envoie lui-même. La finalité des résumés et la rétention des journaux sont déjà encadrées (leçon du cabinet). Aucune contestation. Verdict : **validé**.`;

const SYNTHESIS_DEVOTEAM = `

---
**Synthèse.** Le Copilote est à **risque minimal** : aucun cas de l'Annexe III, le conseiller relit et envoie. Notre recommandation : **GO** pour le pilote de 40 agences. Dès la semaine 1, la banque lance l'AIPD avec la charte d'usage ; en semaine 10, nous avons cloisonné le RAG, l'avons testé contre l'injection et formé les conseillers du pilote (art. 4). Pas d'écart bloquant, pas de refonte.`;

const SYNTHESIS_NEUTRAL = `

---
**Synthèse.** Le Copilote est à **risque minimal** : aucun cas de l'Annexe III, le conseiller relit et envoie. Pas d'écart bloquant ; trois conditions légères avant le pilote — cloisonnement du RAG testé contre l'injection, AIPD et finalité des résumés verrouillée, formation des conseillers (art. 4). Verdict proposé : **GO**.`;

const DEEPDIVE_QUESTION =
  "L'hypothèse la plus risquée : le Copilote restera cantonné à des usages rédactionnels, sans servir à évaluer des clients. Tient-elle à la généralisation ?";
const DEEPDIVE_TEXT = `**Conclusion :** Hypothèse tenable si le périmètre est verrouillé techniquement, pas seulement par la charte ; un usage d'évaluation ferait basculer le système au point 5(b).
- 3 500 conseillers et un outil généraliste : la tentation de demander « ce client est-il solvable ? » est réelle.
- Verrou à trois niveaux : consigne système refusant toute évaluation de solvabilité ou tarification, détection des requêtes hors périmètre dans les journaux, revue trimestrielle en comité IA.
- Tout usage pour évaluer la solvabilité de personnes physiques relèverait de l'Annexe III, point 5(b) : changement de destination, requalification en haut risque et obligations du fournisseur (AI Act art. 6(2) et 16 ; cf. art. 25(1)(c)).
- Précédent interne (registre-ia, CIA-2025-01) : le périmètre « aucun conseil personnalisé » du chatbot « Hexa » tient depuis 2025 avec ce type de verrou.`;
const DEEPDIVE_ANSWER =
  "Tenable avec un verrou technique (consigne système, détection des requêtes hors périmètre, revue trimestrielle en comité IA) ; sans lui, un usage d'évaluation de solvabilité ferait basculer le Copilote au point 5(b) de l'Annexe III.";

export const COPILOT_DEEP_DIVES: DeepDive[] = [
  {
    iteration: 1,
    question: DEEPDIVE_QUESTION,
    investigator: "aiact",
    finding:
      "Hypothèse tenable si le périmètre rédactionnel est verrouillé techniquement et pas seulement par la charte : consigne système refusant toute évaluation de solvabilité ou de tarification, détection des requêtes hors périmètre dans les journaux, revue trimestrielle en comité IA. Un usage d'évaluation de la solvabilité de personnes physiques relèverait de l'Annexe III, point 5(b) : changement de destination et requalification en haut risque (AI Act art. 6(2) et 16 ; cf. art. 25(1)(c)). Précédent interne : chatbot « Hexa » (CIA-2025-01).",
  },
];

/** S1 — « Ce que cela signifie pour vous », Devoteam delivery voice. */
const WHAT_THIS_MEANS_FOR_YOU = [
  "Vous pouvez ouvrir le pilote dans 40 agences au mois 3 (fin T1 / T2 2027) : aucun écart bloquant, trois conditions légères levées en dix semaines.",
  "Des semaines 4 à 10, nous cloisonnons le RAG par habilitation et le testons sur un jeu d'e-mails piégés ; responsable : RSSI.",
  "Dès la semaine 1, la banque lance l'AIPD et saisit le DPO pour avis ; la charte d'usage exclut crédit, tarification et évaluation ; responsable : direction de la relation client.",
  "Votre budget : ≈ 85 k€ de build et ≈ 5 k€/mois pendant le pilote ; à la généralisation, cache de prompt et routage de modèles contiennent la facture.",
];

// ---------------------------------------------------------------------------------------------
// Dossier
// ---------------------------------------------------------------------------------------------

function cloudFindings(memory: boolean): Finding[] {
  return [
    {
      label: "Région UE du fournisseur",
      detail: memory
        ? "Contractualisation de la région UE engagée pour CreditSense (avenant en cours, mémoire de l'organisation) : étendre l'avenant au périmètre Copilote avant le pilote."
        : "Même fournisseur que CreditSense, région UE prévue : confirmer que le contrat couvre cette région et ce nouvel usage.",
      reference: "RGPD chapitre V ; DORA art. 30",
      status: "a_verifier",
    },
    {
      label: "Index documentaire dans le cloud privé",
      detail: "Embeddings et documents clients restent dans le cloud privé de la banque.",
      reference: "Hypothèse d'architecture",
      status: "conforme",
    },
    {
      label: "Coût du pilote",
      detail: "Build ≈ 85 k€ ; run pilote ≈ 5 k€/mois ; coût LLM à multiplier environ par 8 à la généralisation, hors optimisations.",
      reference: "Hypothèse TJM ~800 € (700-900 €) ; 3 € / 15 € par M tokens",
      status: "a_verifier",
    },
  ];
}

function doraGap(memory: boolean): Gap {
  return memory
    ? {
        id: "G4",
        title: "Étendre l'entrée DORA du fournisseur LLM au Copilote",
        detail: "Fournisseur déjà identifié pour le registre d'informations (CreditSense) : ajouter l'usage Copilote et l'étendre à l'avenant région UE en cours.",
        owner: "cloud",
        severity: "mineur",
        reference: "DORA art. 28(3) et 30",
      }
    : {
        id: "G4",
        title: "Fournisseur LLM à intégrer au dispositif DORA",
        detail: "Inscription au registre d'informations, clauses contractuelles et contrat région UE couvrant le Copilote, avant l'ouverture du pilote.",
        owner: "cloud",
        severity: "mineur",
        reference: "DORA art. 28(3) et 30 ; RGPD chapitre V",
      };
}

function baseCopilotDossier(memory: boolean): Dossier {
  return {
    caseId: "copilot",
    projectName: "Copilote Conseiller",
    organisation: "Banque Hexagone (fictive)",
    verdict: "GO",
    riskClass: "RISQUE_MINIMAL",
    role: "FOURNISSEUR_ET_DEPLOYEUR",
    executiveSummary: [
      "Le Copilote Conseiller est à risque minimal au sens de l'AI Act : usages rédactionnels hors Annexe III, aucune évaluation de clients, brouillons relus et envoyés par le conseiller.",
      "Aucun écart bloquant ni majeur : les conditions légères portent sur le cloisonnement du RAG, l'AIPD et la finalité des résumés clients, et la formation des conseillers (AI Act art. 4) ; l'art. 50(2) reste à vérifier.",
      `GO pour le pilote dans 40 agences avec 3 conditions légères ; ≈ 50 j-h, ≈ 85 k€ de build et ≈ 5 k€/mois de run${
        memory ? ", le fournisseur LLM (registre DORA, avenant région UE en cours) étant déjà connu depuis CreditSense" : ""
      }.`,
    ],
    verdictRationale:
      "Le Copilote assiste les conseillers sans jamais décider à leur place ni évaluer les clients : il ne relève d'aucun cas de l'Annexe III. La banque, qui l'assemble et le met en service, en est fournisseur et déployeur, avec des obligations limitées pour un système qui n'est pas à haut risque. Les obligations de l'art. 50(1) et 50(4) ne sont pas déclenchées, le conseiller restant l'auteur des messages envoyés ; l'applicabilité de l'art. 50(2) (marquage des textes générés) et de son exception (fonction d'assistance à la mise en forme standard, ou absence de modification substantielle des données d'entrée) reste à vérifier ; la rédaction de brouillons complets en relève difficilement. Les risques résiduels — injection de prompt via les e-mails, fuite entre dossiers clients dans le RAG, détournement de finalité des résumés — sont maîtrisables par des mesures standard avant le pilote. Le comité peut donner un GO, assorti de trois conditions légères.",
    sections: [
      {
        agent: "aiact",
        title: "Qualification AI Act",
        summary: "Risque minimal, banque fournisseur et déployeur (assemblage interne sur un modèle GPAI) ; maîtrise de l'IA (art. 4), art. 50(2) à vérifier et périmètre d'usage à verrouiller.",
        findings: [
          {
            label: "Hors Annexe III",
            detail: "Recherche documentaire, résumés et brouillons ; la fiche exclut crédit, tarification et évaluation des clients.",
            reference: "AI Act art. 6(2) ; annexe III",
            status: "conforme",
          },
          {
            label: "Transparence (art. 50)",
            detail: "Art. 50(1) et 50(4) non déclenchés (pas d'interaction directe avec le client, pas de publication). Art. 50(2) (marquage des textes générés) : applicabilité à la banque en tant que fournisseur du système et portée de son exception (mise en forme standard ; la rédaction de brouillons complets en relève difficilement) à vérifier, ainsi que le calendrier Omnibus.",
            reference: "AI Act art. 50(1), 50(2) et 50(4)",
            status: "a_verifier",
          },
          {
            label: "Rôle de la banque",
            detail: "Assemblé en interne (Direction Data & IA + intégrateur) sur un modèle GPAI tiers et mis en service pour son propre usage : fournisseur en aval et déployeur.",
            reference: "AI Act art. 3(3), 3(4), 3(11) et 3(68)",
            status: "conforme",
          },
          {
            label: "Maîtrise de l'IA",
            detail: "Plan de formation des conseillers à construire avant l'ouverture du pilote.",
            reference: "AI Act art. 4",
            status: "ecart",
          },
          {
            label: "Périmètre d'usage",
            detail: "Verrouiller l'interdiction d'usage pour évaluer la solvabilité des clients, tarifer une assurance vie ou santé ou évaluer les conseillers : sinon changement de destination et requalification.",
            reference: "AI Act annexe III pts 4(b), 5(b) et 5(c) ; art. 25(1)(c)",
            status: "a_verifier",
          },
        ],
      },
      {
        agent: "privacy",
        title: "Protection des données (RGPD)",
        summary: "Base légale et minimisation à documenter, AIPD requise en principe avant le pilote (deux critères WP248), finalité des résumés et rétention des journaux encadrées.",
        findings: [
          {
            label: "Base légale",
            detail: "Intérêt légitime à outiller les conseillers, avec mise en balance documentée.",
            reference: "RGPD art. 6(1)(f)",
            status: "a_verifier",
          },
          {
            label: "AIPD requise en principe",
            detail: "Au moins deux critères WP248 (grande échelle : 3 500 conseillers, ~40 000 requêtes/jour ; usage innovant ; données financières hautement personnelles) : AIPD à conduire avant l'ouverture du pilote.",
            reference: "RGPD art. 35 ; WP248 rév.01",
            status: "ecart",
          },
          {
            label: "Limitation de la finalité",
            detail: "Aucune réutilisation des résumés ou journaux pour du profilage ou du scoring commercial.",
            reference: "RGPD art. 5(1)(b) et 6(4)",
            status: "ecart",
          },
          {
            label: "Rétention des journaux",
            detail: "Prompts, résumés et réponses conservés 6 mois au plus, accès restreint à l'audit.",
            reference: "RGPD art. 5(1)(e)",
            status: "a_verifier",
          },
        ],
      },
      {
        agent: "security",
        title: "Sécurité IA et résilience (DORA)",
        summary: "Risque modéré centré sur l'injection de prompt et le cloisonnement du RAG ; fonction non critique au sens de DORA.",
        findings: [
          {
            label: "Injection de prompt indirecte",
            detail: "Les e-mails clients entrent dans le contexte du modèle : filtrage et tests avant pilote.",
            reference: "OWASP LLM01:2025",
            status: "ecart",
          },
          {
            label: "Cloisonnement du RAG",
            detail: "Filtrage des documents par habilitation du conseiller et par client consulté.",
            reference: "OWASP LLM02 et LLM08:2025",
            status: "ecart",
          },
          {
            label: "Agentivité limitée",
            detail: "Aucun envoi automatique ni action autonome.",
            reference: "OWASP LLM06:2025",
            status: "conforme",
          },
          {
            label: "Registre d'informations DORA",
            detail: memory
              ? "Fournisseur déjà identifié (CreditSense) : ajouter l'usage Copilote à son entrée."
              : "Fournisseur LLM à inscrire, avec clauses contractuelles de base.",
            reference: "DORA art. 28(3) et 30(2)",
            status: "a_verifier",
          },
        ],
      },
      {
        agent: "cloud",
        title: "Hébergement, souveraineté et coûts",
        summary: memory
          ? "Architecture validée en réutilisant la contractualisation de la région UE engagée pour CreditSense (avenant à étendre) ; coûts maîtrisés pour le pilote."
          : "Architecture pertinente sous réserve du contrat région UE ; coûts maîtrisés pour le pilote.",
        findings: cloudFindings(memory),
      },
      {
        agent: "auditor",
        title: "Contre-expertise",
        summary: "Qualification validée ; une contestation mineure sur la finalité des résumés et la rétention, acceptée.",
        findings: [
          {
            label: "Qualification risque minimal",
            detail: "Cohérente avec la fiche : aucun usage d'évaluation, humain auteur des envois.",
            reference: "AI Act art. 6 et 50",
            status: "conforme",
          },
          {
            label: "Finalité des résumés clients",
            detail: "Interdiction de réutilisation pour profilage ou scoring commercial ajoutée par l'Expert·e RGPD.",
            reference: "RGPD art. 5(1)(b)",
            status: "conforme",
          },
          {
            label: "Rapports Cyber et Cloud",
            detail: "Analyses complètes, sans contestation.",
            reference: "Méthode de contre-expertise",
            status: "conforme",
          },
        ],
      },
    ],
    gaps: [
      {
        id: "G1",
        title: "Injection de prompt et cloisonnement du RAG",
        detail: "Filtrage des entrées, cloisonnement par habilitation et tests d'injection sur un jeu d'e-mails piégés : condition légère avant le pilote.",
        owner: "security",
        severity: "mineur",
        reference: "OWASP LLM01, LLM02 et LLM08:2025",
      },
      {
        id: "G2",
        title: "AIPD et finalité des résumés clients",
        detail: "Conduire l'AIPD avant le pilote ; interdire la réutilisation des résumés et journaux pour du profilage ou du scoring commercial ; purge à 6 mois.",
        owner: "privacy",
        severity: "mineur",
        reference: "RGPD art. 5(1)(b), 5(1)(e), 35",
      },
      {
        id: "G3",
        title: "Plan de maîtrise de l'IA",
        detail: "Former les conseillers du pilote puis du réseau : usage, limites, vérification des brouillons.",
        owner: "aiact",
        severity: "mineur",
        reference: "AI Act art. 4",
      },
      doraGap(memory),
    ],
    conditions: [
      "Cloisonnement du RAG par habilitation et tests d'injection de prompt réussis avant l'ouverture du pilote.",
      "AIPD conduite et charte d'usage finalisée avant le pilote : aucun usage pour le crédit, la tarification ou l'évaluation ; aucune réutilisation des résumés pour du profilage ; journaux purgés à 6 mois.",
      "Formation des conseillers du pilote réalisée (AI Act art. 4).",
    ],
    roadmap: [
      {
        phase: "1. Préparer le pilote",
        horizon: "Semaines 0 à 4",
        actions: [
          "Finaliser la charte d'usage de l'IA générative (périmètre, finalité, rétention)",
          memory ? "Étendre l'avenant région UE et l'entrée DORA du fournisseur au Copilote" : "Confirmer le contrat région UE et inscrire le fournisseur au registre DORA",
          "Lancer l'AIPD",
        ],
        effortDays: 15,
      },
      {
        phase: "2. Sécuriser et former",
        horizon: "Semaines 4 à 10",
        actions: [
          "Cloisonnement du RAG par habilitation",
          "Red teaming : injection de prompt via e-mails et documents",
          "Formation des conseillers des 40 agences pilotes",
        ],
        effortDays: 20,
      },
      {
        phase: "3. Pilote et passage à l'échelle",
        horizon: "Mois 3 à 6",
        actions: [
          "Pilote dans 40 agences avec mesure du gain et des incidents",
          "Optimisation des coûts (cache de prompt, routage de modèles)",
          "Décision de généralisation en comité IA",
        ],
        effortDays: 15,
      },
    ],
    costEstimate: {
      buildEur: 85_000,
      runEurPerMonth: 5_000,
      assumptions: `Build : ≈ 50 j-h × 800 € (TJM moyen, fourchette 700-900 €) ≈ 40 k€, intégration RAG et habilitations 30 k€, red teaming 15 k€, soit ≈ 85 k€. Run pilote (40 agences, ~5 000 requêtes/jour sur 22 jours ouvrés/mois, 3 000 + 400 tokens, 3 € / 15 € par M tokens) : LLM ≈ 1,65 k€, index ≈ 1,5 k€, exploitation ≈ 2 k€ par mois ; ×8 environ sur le LLM à la généralisation, hors optimisations.${
        memory ? " Fournisseur déjà identifié pour le registre DORA et avenant région UE en cours depuis CreditSense : extension de périmètre, pas de nouvelle négociation." : ""
      }`,
    },
    challengesResolved: [
      {
        challenge: "c1 (mineur) — Finalité des résumés et journaux clients non encadrée : risque de réutilisation pour du profilage ou du scoring commercial.",
        resolution: "Accepté : interdiction inscrite dans la charte et contrôlée techniquement, rétention limitée à 6 mois.",
      },
    ],
    humanSignOff: [
      "Directeur du réseau d'agences (sponsor)",
      "DPO (avis consultatif)",
      "RSSI",
      "Comité IA (décision finale)",
    ],
    whatThisMeansForYou: [],
  };
}

/** The dossier as the run produces it, given the recalled memory and the presenter toggles. */
export function copilotDossier(ctx: ReplayContext): Dossier {
  const base = baseCopilotDossier(hasOrgMemory(ctx));
  const { firmVoice } = ctx.options;
  const lesson = purposeLesson(ctx);
  const sections = lesson
    ? base.sections.map((section) => {
        if (section.agent === "privacy") {
          return {
            ...section,
            summary: `${section.summary} Leçon du cabinet appliquée d'emblée sur la finalité des données clients.`,
          };
        }
        if (section.agent === "auditor") {
          return {
            ...section,
            summary: "Qualification validée sans contestation : la finalité des résumés et la rétention des journaux étaient encadrées dès la première passe (leçon du cabinet).",
            findings: section.findings.map((f) =>
              f.label === "Finalité des résumés clients"
                ? { ...f, detail: "Interdiction de réutilisation pour profilage ou scoring commercial posée d'emblée par l'Expert·e RGPD (leçon du cabinet)." }
                : f,
            ),
          };
        }
        return section;
      })
    : base.sections;
  return {
    ...base,
    sections,
    challengesResolved: lesson ? [] : base.challengesResolved,
    whatThisMeansForYou: firmVoice ? [...WHAT_THIS_MEANS_FOR_YOU] : [],
    voice: firmVoice ? "devoteam" : "neutre",
  };
}

/** Full-options dossier without memory (handy for document self-tests). */
export const COPILOT_DOSSIER: Dossier = copilotDossier({
  memory: [],
  options: { firmVoice: true, vote: true, deepDive: true, escalation: true },
});

export const COPILOT_MEMORY: MemoryItem[] = [
  {
    key: "gouvernance.charte-ia-generative",
    fact: "La charte d'usage de l'IA générative (en cours de finalisation) interdit tout usage pour le crédit, la tarification ou l'évaluation, et toute réutilisation des résumés clients pour du profilage.",
    agent: "coordinator",
    source: SOURCE,
    scope: "organisation",
  },
  {
    key: "aiact.plan-maitrise-ia",
    fact: "Plan de formation à la maîtrise de l'IA (AI Act art. 4) à construire pour les conseillers des 40 agences pilotes ; à réutiliser pour tout nouvel outil IA en agence.",
    agent: "aiact",
    source: SOURCE,
    scope: "organisation",
  },
];

// ---------------------------------------------------------------------------------------------
// Script
// ---------------------------------------------------------------------------------------------

const brief = (to: "aiact" | "privacy" | "security" | "cloud", label: string, last = false): ReplayStep[] => [
  emit({ type: "handoff", from: "coordinator", to, kind: "brief", label }),
  status(to, "briefed"),
  ...(last ? [] : [wait(250)]),
];

const REGISTRY_SUPPLIER = mcp(
  "cloud",
  "registre_fournisseurs",
  'organisation="Banque Hexagone", fournisseur="fournisseur LLM"',
  "RI-0042 : avenant région UE en cours de négociation (Copilote prévu au périmètre), clauses art. 30 en attente",
);

const aiactTrack: ReplayStep[] = [
  wait(400),
  tool("aiact", "Consulte la skill AI Act"),
  status("aiact", "working"),
  usage(10, 2),
  wait(3_500),
  mcp(
    "aiact",
    "inventaire_ia",
    'organisation="Banque Hexagone", filtre="IA générative"',
    "SIA-09 Copilote Conseiller : non qualifié ; SIA-02 chatbot « Hexa » : risque limité (art. 50(1))",
  ),
  wait(3_500),
  tool("aiact", "Relit l'Annexe III, points 4 et 5"),
  wait(3_800),
  tool("aiact", "Vérifie les obligations de transparence (art. 50)"),
  wait(3_500),
  stream("aiact", AIACT_TEXT),
  output("aiact"),
  emit({ type: "handoff", from: "aiact", to: "coordinator", kind: "report", label: "Hors Annexe III : risque minimal, fournisseur et déployeur, art. 4" }),
  status("aiact", "waiting"),
  emit({
    type: "verdict.update",
    verdict: "GO",
    riskClass: "RISQUE_MINIMAL",
    confidence: 0.7,
    reason: "Hors Annexe III : usages rédactionnels, aucune évaluation de clients, le conseiller envoie lui-même.",
  }),
  notify("Juriste AI Act : Copilote hors Annexe III, risque minimal ; maîtrise de l'IA (art. 4) à organiser."),
];

const privacyTrack: ReplayStep[] = [
  wait(700),
  tool("privacy", "Consulte la skill RGPD"),
  status("privacy", "working"),
  usage(10, 2),
  wait(4_100),
  when(
    purposeLesson,
    [tool("privacy", "Applique la leçon du cabinet : finalité des données clients (RGPD art. 5(1)(b) et 6(4))"), wait(3_500)],
    [tool("privacy", "Vérifie la liste CNIL des AIPD"), wait(4_900)],
  ),
  tool("privacy", "Contrôle la minimisation dans le RAG et la durée des journaux"),
  wait(5_100),
  when(purposeLesson, [stream("privacy", PRIVACY_TEXT_LESSON)], [stream("privacy", PRIVACY_TEXT)]),
  output("privacy"),
  emit({
    type: "handoff",
    from: "privacy",
    to: "coordinator",
    kind: "report",
    label: "RGPD atteignable : AIPD requise avant pilote, minimisation du RAG",
  }),
  status("privacy", "waiting"),
];

const securityTrack = (memory: boolean): ReplayStep[] => [
  wait(1_400),
  tool("security", "Consulte la skill sécurité IA et DORA"),
  status("security", "working"),
  usage(10, 2),
  wait(4_300),
  tool("security", "Modélise l'injection de prompt via les e-mails clients"),
  wait(4_900),
  ...(memory
    ? [tool("security", "Réutilise la mémoire : fournisseur LLM déjà identifié pour le registre DORA"), wait(2_400)]
    : [tool("security", "Vérifie le registre d'informations DORA"), wait(5_100)]),
  stream("security", securityText(memory)),
  output("security"),
  emit({ type: "handoff", from: "security", to: "coordinator", kind: "report", label: "Injection via e-mails, cloisonnement RAG ; DORA à étendre" }),
  status("security", "waiting"),
];

const cloudTrack = (memory: boolean): ReplayStep[] =>
  memory
    ? [
        wait(1_800),
        tool("cloud", "Consulte la skill cloud et souveraineté"),
        status("cloud", "working", "Réutilise la mémoire de l'organisation"),
        usage(8, 1),
        wait(2_400),
        tool("cloud", "Réutilise la mémoire : région UE en cours de contractualisation (CreditSense)"),
        wait(1_600),
        REGISTRY_SUPPLIER,
        wait(2_400),
        stream("cloud", CLOUD_MEMORY),
        output("cloud"),
        emit({ type: "handoff", from: "cloud", to: "coordinator", kind: "report", label: "Avenant région UE (CreditSense) à étendre ; pilote ≈ 5 k€/mois" }),
        status("cloud", "waiting"),
        notify("Architecte Cloud : mémoire réutilisée, l'avenant région UE de CreditSense est à étendre au Copilote."),
      ]
    : [
        wait(1_800),
        tool("cloud", "Consulte la skill cloud et souveraineté"),
        status("cloud", "working"),
        usage(12, 2),
        wait(4_300),
        tool("cloud", "Cartographie les flux vers l'API LLM (région UE)"),
        wait(4_600),
        REGISTRY_SUPPLIER,
        wait(4_300),
        tool("cloud", "Estime le coût du pilote et de la généralisation"),
        wait(4_100),
        stream("cloud", CLOUD_NO_MEMORY),
        output("cloud"),
        emit({ type: "handoff", from: "cloud", to: "coordinator", kind: "report", label: "Région UE à confirmer ; pilote ≈ 5 k€/mois" }),
        status("cloud", "waiting"),
        notify("Architecte Cloud : avenant région UE en cours au registre, à confirmer pour le Copilote ; pilote ≈ 5 k€/mois."),
      ];

const auditorPhase = (lesson: boolean): ReplayStep[] => [
  log("Les 4 rapports sont arrivés : l'auditeur lance la contre-expertise.", "auditor"),
  status("auditor", "working", "Contre-expertise"),
  tool("auditor", "Consulte la skill de contre-expertise"),
  usage(16, 2),
  wait(1_900),
  tool("auditor", "Relit les 4 rapports"),
  wait(5_700),
  stream("auditor", lesson ? AUDITOR_SUMMARY_LESSON : AUDITOR_SUMMARY),
  wait(600),
  ...(lesson
    ? []
    : [
        emit({
          type: "critic.challenge",
          challenge: {
            id: "c1",
            target: "privacy",
            severity: "mineur",
            claim: "Journalisation des requêtes 6 mois : proportionnée pour l'audit si l'accès aux journaux est restreint.",
            issue:
              "Les journaux et résumés contiennent des contrats et historiques clients : sans règle explicite, ils pourraient être réutilisés pour du profilage ou du scoring commercial, finalité incompatible (RGPD art. 5(1)(b) et 6(4)). Attendu : interdire cette réutilisation dans la charte et techniquement, et fixer la rétention des prompts et résumés (RGPD art. 5(1)(e)).",
          },
        }),
        emit({ type: "handoff", from: "auditor", to: "privacy", kind: "challenge", label: "mineur : finalité des résumés clients et rétention des prompts" }),
        status("privacy", "challenged"),
        wait(1_600),
      ]),
  emit({
    type: "critic.verdict",
    verdict: "VALIDE",
    summary: lesson
      ? "Qualification « risque minimal » solide ; finalité des résumés et rétention des journaux déjà encadrées (leçon du cabinet). Aucune contestation."
      : "Qualification « risque minimal » solide ; un point mineur sur la finalité des résumés et la rétention des journaux.",
  }),
  output(
    "auditor",
    lesson
      ? "Validé : qualification solide, aucune contestation (leçon du cabinet appliquée)."
      : "Validé : qualification solide, une contestation mineure (finalité des résumés clients).",
  ),
  status("auditor", "done"),
  log(
    lesson
      ? "L'auditeur valide les analyses sans contestation : la leçon du cabinet a évité un aller-retour."
      : "L'auditeur valide les analyses, avec 1 contestation mineure.",
    "auditor",
  ),
  notify(
    lesson
      ? "Contre-expertise : qualification validée, aucune contestation (leçon du cabinet appliquée)."
      : "Contre-expertise : qualification validée, 1 contestation mineure (finalité des résumés clients).",
  ),
  status("aiact", "done", "Aucune contestation"),
  status("security", "done", "Aucune contestation"),
  status("cloud", "done", "Aucune contestation"),
  ...(lesson
    ? [status("privacy", "done", "Aucune contestation"), wait(600)]
    : [
        wait(600),
        status("privacy", "revising"),
        tool("privacy", "Encadre la finalité et la rétention des journaux"),
        usage(10, 1),
        wait(4_100),
        stream("privacy", `${REVISION_SEPARATOR}${PRIVACY_REVISION}`),
        output("privacy"),
        emit({ type: "handoff", from: "privacy", to: "coordinator", kind: "revision", label: "Réutilisation pour profilage interdite, purge à 6 mois" }),
        status("privacy", "done"),
      ]),
];

const synthesisPhase = (ctx: ReplayContext): ReplayStep[] => {
  const { firmVoice, vote } = ctx.options;
  const dossier = copilotDossier(ctx);
  return [
    status("coordinator", "working", "Rédige le dossier de décision"),
    ...(vote
      ? [
          tool("coordinator", "Cherche un arbitrage contesté dans les analyses"),
          usage(6, 1),
          wait(2_400),
          log("Pas d'arbitrage contesté : les spécialistes convergent, pas de vote.", "coordinator"),
        ]
      : []),
    log("Le coordinateur arbitre les analyses et rédige le dossier.", "coordinator"),
    tool("coordinator", "Arbitre les 4 analyses et la contre-expertise"),
    usage(22, 1),
    wait(3_500),
    ...(firmVoice ? [tool("coordinator", "Applique la skill devoteam-voice"), wait(800)] : []),
    stream("coordinator", firmVoice ? SYNTHESIS_DEVOTEAM : SYNTHESIS_NEUTRAL),
    ...(firmVoice
      ? [emit({ type: "skill.applied", agent: "coordinator", skill: "devoteam-voice", label: "Voix Devoteam appliquée" })]
      : []),
    tool("coordinator", "Structure le dossier de décision (schéma JSON)"),
    usage(0, 6),
    wait(7_800),
    emit({
      type: "verdict.update",
      verdict: "GO",
      riskClass: "RISQUE_MINIMAL",
      confidence: 0.9,
      reason: "Risque minimal, aucun écart bloquant : GO avec trois conditions légères avant le pilote.",
    }),
    emit({ type: "dossier.ready", dossier }),
    output("coordinator", dossier.executiveSummary[0]),
    log("Dossier de décision prêt : l'humain valide au lieu de rédiger.", "coordinator"),
    notify(`Dossier prêt pour le comité : GO, risque minimal, ${dossier.conditions.length} conditions légères.`),
    wait(1_400),
  ];
};

const deepDivePhase: ReplayStep[] = [
  status("coordinator", "working", "Cherche l'hypothèse la plus risquée"),
  tool("coordinator", "Se demande : quelle est l'hypothèse la plus risquée de ce dossier ?"),
  usage(14, 2),
  wait(3_000),
  emit({ type: "deepdive.question", iteration: 1, question: DEEPDIVE_QUESTION, investigator: "aiact" }),
  emit({ type: "handoff", from: "coordinator", to: "aiact", kind: "brief", label: "Le périmètre rédactionnel tiendra-t-il à la généralisation ?" }),
  notify("Approfondissement n° 1 confié au Juriste AI Act : le périmètre rédactionnel tiendra-t-il à la généralisation ?"),
  status("aiact", "working", "Approfondissement n° 1"),
  usage(10, 2),
  wait(1_900),
  mcp(
    "aiact",
    "rechercher_precedents",
    'organisation="Banque Hexagone", requete="périmètre assistant IA générative"',
    "CIA-2025-01 Chatbot « Hexa » : GO sous conditions, aucun conseil personnalisé",
  ),
  wait(3_000),
  stream("aiact", `${deepDiveSeparator(1)}${DEEPDIVE_TEXT}`),
  output("aiact"),
  emit({ type: "handoff", from: "aiact", to: "coordinator", kind: "report", label: "Tenable avec un verrou technique du périmètre ; sinon point 5(b)" }),
  status("aiact", "done"),
  tool("coordinator", "Décide : approfondir encore ou s'arrêter"),
  usage(8, 1),
  wait(2_200),
  emit({ type: "deepdive.answer", iteration: 1, answer: DEEPDIVE_ANSWER, stop: true }),
  log("Le coordinateur s'arrête : aucune autre hypothèse ne change la décision.", "coordinator"),
  emit({ type: "dossier.appendix", deepDives: COPILOT_DEEP_DIVES }),
  wait(600),
];

const memoryPhase = (ctx: ReplayContext): ReplayStep[] => {
  const hadOrg = hasOrgMemory(ctx);
  return [
    status("coordinator", "working", "Met à jour la mémoire"),
    log("Le curateur de mémoire extrait les faits durables sur la Banque Hexagone.", "coordinator"),
    tool("coordinator", "Met à jour la mémoire (organisation + cabinet)"),
    usage(6, 2),
    wait(1_600),
    memoryTool("view", MEMORY_ROOT),
    wait(900),
    memoryTool(hadOrg ? "str_replace" : "create", ORG_FILE),
    wait(1_400),
    emit({ type: "memory.learned", items: COPILOT_MEMORY }),
    log(`L'équipe retient ${COPILOT_MEMORY.length} nouveaux faits pour ${ORGANISATION} ; aucune nouvelle leçon pour le cabinet.`, "coordinator"),
    status("coordinator", "done"),
    notify(`Mémoire mise à jour : ${COPILOT_MEMORY.length} faits Banque Hexagone (charte IA générative, plan de maîtrise de l'IA).`),
    wait(400),
  ];
};

export const COPILOT_RECORDING: Recording = {
  caseId: "copilot",
  totals: { inputTokens: 120_000, outputTokens: 15_000 },
  steps: [
    status("coordinator", "working", "Ouvre la mémoire"),
    tool("coordinator", "Consulte sa mémoire (organisation + cabinet)"),
    recall("Mémoire : fournisseur LLM et avenant région UE déjà connus — l'architecte gagne du temps."),
    when(purposeLesson, [
      log("Leçon du cabinet transmise à l'Expert·e RGPD : finalité des données clients à verrouiller d'emblée.", "coordinator"),
    ]),
    log("Le coordinateur ouvre le dossier Copilote Conseiller.", "coordinator"),
    status("coordinator", "working", "Lit la fiche projet"),
    tool("coordinator", "Consulte la skill méthode de clearance"),
    usage(10, 1),
    wait(3_400),
    tool("coordinator", "Lit la fiche projet Copilote Conseiller"),
    wait(2_400),
    branch([stream("coordinator", READING_MEMORY)], [stream("coordinator", READING_NO_MEMORY)]),
    usage(0, 2),
    wait(500),
    emit({
      type: "coordinator.plan",
      summary: PLAN_SUMMARY,
      briefs: [
        { agent: "aiact", brief: BRIEFS.aiact },
        { agent: "privacy", brief: BRIEFS.privacy },
        { agent: "security", brief: BRIEFS.security },
        { agent: "cloud", brief: BRIEFS.cloud },
      ],
    }),
    log("Le coordinateur envoie les 4 briefs dans un seul message : les spécialistes travaillent en parallèle.", "coordinator"),
    ...brief("aiact", "Confirmer l'absence de haut risque, art. 50 et maîtrise de l'IA"),
    ...brief("privacy", "Base légale, minimisation du RAG, journaux, AIPD"),
    ...brief("security", "Injection via e-mails, cloisonnement RAG, DORA"),
    ...brief("cloud", "Région UE du fournisseur et coût du pilote", true),
    notify("Plan envoyé : 4 briefs partis en un seul message (AI Act, RGPD, Cyber, Cloud)."),
    status("coordinator", "waiting", "Attend les rapports"),
    wait(500),

    parallel(
      aiactTrack,
      privacyTrack,
      [branch(securityTrack(true), securityTrack(false))],
      [branch(cloudTrack(true), cloudTrack(false))],
    ),

    // Auditor (S2) — no escalation: risque minimal.
    dynamic((ctx) => auditorPhase(purposeLesson(ctx))),

    // Synthesis (S1), no contested call (S9).
    dynamic(synthesisPhase),

    // Deep dive (S10).
    when((ctx) => ctx.options.deepDive, deepDivePhase),

    // Memory (S3).
    dynamic(memoryPhase),
  ],
};
