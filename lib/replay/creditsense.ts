/**
 * Recording: CreditSense (Banque Hexagone, fictive). ~2 min 30 s at speed 1 with every option on.
 *
 * Storyline: memory views (organisation + cabinet) -> plan, 4 briefs in ONE message -> 4 specialists in
 * parallel with registry (MCP) calls (the Juriste makes the classic art. 6(3) mistake) -> the auditor
 * raises 4 challenges -> revisions -> THE FLIP to "haut risque" -> escalation to the senior partner ->
 * 3-way vote on the shadow pilot -> synthesis in the Devoteam voice -> dossier -> 2 deep dives -> memory
 * (4 organisation facts, 2 cabinet lessons). The Messager posts to #comite-ia throughout.
 *
 * When the cabinet lesson "score followed > 90 % => art. 22" is recalled, the Expert·e RGPD cites art. 22
 * in its first pass and the auditor has one challenge fewer.
 */

import { ORGANISATION } from "../cases";
import type { DeepDive, Dossier, VoteRecord } from "../dossier";
import { CABINET_FILE, MEMORY_ROOT, organisationFile } from "../memory-tool";
import type { MemoryItem, VotePosition } from "../protocol";
import {
  cabinetMemory,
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

const SOURCE = "CreditSense";
const CABINET_SOURCE = "Dossier de scoring crédit (anonymisé)";
const ORG_FILE = organisationFile(ORGANISATION);

/** Cabinet lesson that makes the Expert·e RGPD instruct art. 22 from the first pass. */
const ART22_LESSON = /suiv\w*[^.]{0,60}9\d\s?%|art\.?\s*22\b|score-suivi/i;
const art22Lesson = (ctx: ReplayContext) => hasCabinetLesson(ctx, ART22_LESSON);

// ---------------------------------------------------------------------------------------------
// Texts
// ---------------------------------------------------------------------------------------------

const COORDINATOR_READING = `**Lecture de la fiche.** CreditSense calcule un score de solvabilité développé **en interne**, assorti d'une explication rédigée par un LLM d'un fournisseur américain dont la région UE n'est **pas contractualisée**. Le score est dit « indicatif », mais les conseillers l'ont suivi dans **94 %** des cas pendant le pilote. Les transactions DSP2 catégorisées (« santé / pharmacie », « dons », « jeux d'argent ») alimentent le modèle. DPO non consulté, aucune analyse d'impact.

Trois questions pivots pour le comité : la qualification AI Act et le rôle exact de la banque, le poids réel du score dans la décision, les flux vers le fournisseur LLM. Je briefe les quatre spécialistes en parallèle.`;

const PLAN_SUMMARY =
  "Score de crédit développé en interne, suivi à 94 % par les conseillers, nourri par des transactions DSP2 catégorisées et expliqué par un LLM américain hors région UE contractualisée. Enjeux : qualification AI Act et rôle de la banque, poids réel du score (RGPD art. 22), flux vers le fournisseur LLM. DPO non consulté, aucune analyse d'impact.";

const BRIEFS = {
  aiact:
    "Qualifie CreditSense au regard de l'Annexe III et de l'art. 6(3), en tenant compte du score « indicatif » et du développement interne. Tranche le rôle de la banque (fournisseur / déployeur) et liste les obligations avec leur calendrier.",
  privacy:
    "Examine la base légale, l'article 22 au regard du taux de suivi de 94 %, l'obligation d'AIPD et le risque d'inférence de données sensibles via les catégories de transactions DSP2.",
  security:
    "Évalue la surface d'attaque IA (API d'explication, ré-entraînement trimestriel, exposition du score) et les exigences DORA de gestion du risque lié aux prestataires TIC pour le fournisseur LLM.",
  cloud:
    "Cartographie les flux vers l'API LLM américaine (région UE non contractualisée), propose l'architecture cible et la réversibilité, et chiffre le build et le run de la mise en conformité.",
} as const;

const AIACT_FIRST = `**Conclusion :** Système relevant de l'Annexe III, point 5(b), mais la dérogation de l'art. 6(3) paraît applicable puisque le conseiller garde la main : risque limité, la banque agissant en déployeur.
- Un score de solvabilité de personnes physiques entre dans le champ de l'Annexe III, point 5(b) (AI Act art. 6(2) ; annexe III pt 5(b)).
- Précédents (registre-ia) : décision CIA-2025-06 (score d'appétence, catégories sensibles exclues) et précédent du cabinet PREC-C-03 (score interne suivi à 92 %, dérogation écartée) ; PREC-C-03 non transposé ici, le score étant présenté comme indicatif.
- La fiche présente le score comme « indicatif », la décision restant au conseiller : la condition de tâche préparatoire semble remplie (AI Act art. 6(3)(d)).
- La dérogation impose de documenter l'évaluation avant la mise sur le marché et d'enregistrer le système (AI Act art. 6(4) ; art. 49(2)).
- La banque utilise le système sous son autorité : qualification de déployeur (AI Act art. 3(4)).
- L'explication est un texte généré par IA : obligations de transparence de l'art. 50 à examiner (AI Act art. 50(2)).
- Maîtrise de l'IA à organiser pour les 1 200 conseillers, obligation applicable depuis le 2 février 2025 (AI Act art. 4).

**Points à vérifier :**
- Rôle exact de la Direction Data & IA dans la conception du modèle.
- Usage effectif du score par les conseillers en production.
- Calendrier des obligations haut risque : initialement fixé au 2 août 2026 ; la proposition « Digital Omnibus » (nov. 2025) proposait un report — vérifier s'il a été adopté et publié.`;

const PRIVACY_FIRST = `**Conclusion :** Traitement à risque élevé : AIPD obligatoire et inférence de données sensibles via les transactions DSP2 ; l'article 22 ne paraît pas déclenché tant que le conseiller décide.
- Scoring de solvabilité à grande échelle (180 000 demandes/an) : AIPD obligatoire avant mise en œuvre — **bloquant** (RGPD art. 35(3)(a) ; liste CNIL des traitements soumis à AIPD).
- DPO non consulté : à associer sans délai — **majeur** (RGPD art. 35(2) et 38(1)).
- Les catégories « santé / pharmacie », « dons & associations », « jeux d'argent » révèlent indirectement santé, convictions ou comportements : données sensibles par inférence — **bloquant** (RGPD art. 9(1) ; CJUE C-184/20, 1er août 2022).
- Les données d'agrégation de comptes ne peuvent servir qu'au service explicitement demandé par le client — **majeur** (DSP2 art. 67(2)(f)).
- Âge, situation familiale et code postal : risque de discrimination indirecte, tests de biais nécessaires — **majeur** (RGPD art. 5(1)(a) ; AI Act art. 10(2)(f)).
- La décision finale revient au conseiller : article 22 a priori non applicable ; information sur la logique du score recommandée (RGPD art. 13 et 14).

**Points à vérifier :**
- Base légale : mesures précontractuelles et obligation légale de vérifier la solvabilité (RGPD art. 6(1)(b) et (c) ; C. consom. art. L. 312-16, numérotation à vérifier après transposition de la directive (UE) 2023/2225).
- Durée de conservation des scores (13 mois) au regard de la durée des crédits.
- Données transmises à l'API d'explication (à confirmer avec l'architecte).`;

/** First pass when the cabinet lesson « suivi > 90 % => art. 22 » was recalled (S3). */
const PRIVACY_FIRST_LESSON = `**Conclusion :** Traitement à risque élevé : AIPD obligatoire, inférence de données sensibles via les transactions DSP2 et, leçon du cabinet à l'appui, article 22 à traiter comme applicable (suivi à 94 %).
- Leçon du cabinet : quand les conseillers suivent un score à plus de 90 %, instruire l'article 22. Ici 94 % en pilote : l'intervention humaine est nominale et le score joue un rôle déterminant (RGPD art. 22(1) ; CJUE C-634/21 SCHUFA, 7 déc. 2023, par analogie — le score y était produit par un tiers ; WP251 rév.01).
- Exception retenue : nécessité pour la conclusion du contrat, avec intervention humaine effective, expression du point de vue et contestation — **majeur** (RGPD art. 22(2)(a) et 22(3)).
- Scoring de solvabilité à grande échelle (180 000 demandes/an) : AIPD obligatoire avant mise en œuvre — **bloquant** (RGPD art. 35(3)(a) ; liste CNIL des traitements soumis à AIPD).
- DPO non consulté : à associer sans délai — **majeur** (RGPD art. 35(2) et 38(1)).
- Les catégories « santé / pharmacie », « dons & associations », « jeux d'argent » révèlent indirectement santé, convictions ou comportements ; aucune décision fondée sur ces données — **bloquant** (RGPD art. 9(1) et 22(4) ; CJUE C-184/20, 1er août 2022).
- Les données d'agrégation de comptes ne peuvent servir qu'au service explicitement demandé par le client — **majeur** (DSP2 art. 67(2)(f)).
- Information sur la logique sous-jacente et ses conséquences (RGPD art. 13(2)(f), 14(2)(g), 15(1)(h) ; CJUE C-203/22, 27 févr. 2025).

**Points à vérifier :**
- Base légale : mesures précontractuelles et obligation légale de vérifier la solvabilité (RGPD art. 6(1)(b) et (c) ; C. consom. art. L. 312-16, numérotation à vérifier après transposition de la directive (UE) 2023/2225).
- Données transmises à l'API d'explication (à confirmer avec l'architecte).`;

const SECURITY_FIRST =`**Conclusion :** Exposition cyber élevée : surface d'attaque propre à l'IA non traitée et fournisseur LLM hors du cadre DORA de gestion des prestataires TIC.
- L'explication est générée à partir de libellés de transactions libres : injection de prompt indirecte et sortie manipulée possibles — **majeur** (OWASP LLM01:2025 ; AI Act art. 15(5)).
- Ré-entraînement trimestriel sur des données en partie externes (DSP2) sans contrôle d'intégrité décrit : risque d'empoisonnement du modèle de score — **majeur** (MITRE ATLAS, empoisonnement des données d'entraînement ; AI Act art. 15(5)).
- Score et facteurs explicatifs exposés à chaque demande : inversion ou extraction de modèle facilitées, limiter détail et fréquence d'interrogation — **mineur** (MITRE ATLAS ; AI Act art. 15(5), attaques sur la confidentialité).
- Le fournisseur LLM soutient l'octroi de crédit, fonction vraisemblablement critique ou importante : inscription au registre d'informations requise — **majeur** (DORA art. 28(3)).
- Contrat sans clauses DORA ni stratégie de sortie documentée — **majeur** (DORA art. 28(8) et 30).
- Inventaire IA (registre-ia, SIA-01) : le modèle de détection de fraude carte est exclu du point 5(b) par l'exception « fraude » ; CreditSense ne peut pas s'en prévaloir, et les deux pipelines de ré-entraînement alimentés par la DSP2 doivent rester cloisonnés — **mineur** (AI Act annexe III pt 5(b)).
- NIS2 : la banque relève de DORA, qui s'applique en lex specialis (NIS2 art. 4).

**Points à vérifier :**
- Qualification « fonction critique ou importante » par la fonction risques TIC.
- Journalisation des appels LLM et détection d'anomalies (DORA art. 10).
- Scénario d'indisponibilité de l'API dans les tests de résilience (DORA art. 24 et 25).`;

const CLOUD_FIRST = `**Conclusion :** Architecture hybride pertinente (score dans le datacenter, explication par API) ; la bascule vers la région UE du fournisseur LLM peut suivre la mise en production.
- Le modèle de score reste sur le cluster Kubernetes de Paris : données de crédit maîtrisées (hypothèse : capacité existante).
- Chaque explication transmet montant, revenus et facteurs du score au fournisseur américain ; la région UE existe mais n'est pas contractualisée (RGPD chapitre V).
- Registre d'informations DORA (registre-ia, RI-0042) : avenant région UE en cours de négociation, clauses art. 30 en attente, stratégie de sortie absente.
- Démarrage possible sur la région actuelle, bascule vers la région UE au T3 2027 — **mineur** (hypothèse de planning).
- Réversibilité : prévoir un modèle alternatif (open-weights hébergé en interne) — **mineur** (DORA art. 28(8)).
- Build ≈ 145 j-h × 800 € ≈ 116 k€ + red teaming et tests externes 40 k€ + MLOps et journalisation 50 k€ + accompagnement juridique 30 k€ ≈ 236 k€ (hypothèse TJM moyen ~800 €, fourchette 700-900 €).
- Run LLM ≈ 15 000 explications/mois × (2 000 + 400 tokens) ≈ 30 M + 6 M tokens ≈ 180 €/mois (hypothèse 3 € / 15 € par M tokens).
- Run total ≈ 7,5 k€/mois : infrastructure et MLOps 3 k€, surveillance du modèle 4 k€, API LLM 0,2 k€, divers 0,3 k€ (hypothèse).

**Points à vérifier :**
- Clauses de non-réutilisation des données pour l'entraînement et rétention côté fournisseur.
- Latence compatible avec l'objectif d'instruction en 20 minutes.`;

const AUDITOR_SUMMARY = `Contre-expertise des quatre rapports. Deux erreurs de qualification côté AI Act changent la classe de risque **et** le rôle de la banque ; l'article 22 est sous-estimé au regard du taux de suivi de 94 % ; le planning d'hébergement expose à des transferts hors UE non encadrés. Le rapport Cyber est solide. Verdict : **à revoir**.`;

const AUDITOR_SUMMARY_LESSON = `Contre-expertise des quatre rapports. Deux erreurs de qualification côté AI Act changent la classe de risque **et** le rôle de la banque ; le planning d'hébergement expose à des transferts hors UE non encadrés. L'article 22 a été instruit dès la première passe (leçon du cabinet) : rien à contester côté RGPD. Le rapport Cyber est solide. Verdict : **à revoir**.`;

const AIACT_REVISION = `**Conclusion :** Haut risque (Annexe III, point 5(b)) : la dérogation de l'art. 6(3) est exclue car CreditSense effectue un profilage ; la banque est fournisseur et déployeur.
- J'accepte c1 : le score évalue la situation économique et la fiabilité de personnes physiques, c'est un profilage ; la dérogation est exclue quelle que soit la place du conseiller (AI Act art. 6(3), dernier alinéa ; RGPD art. 4(4)).
- J'accepte c2 : développé en interne et mis en service sous son nom, le système a la banque pour fournisseur (AI Act art. 3(3) et 16).
- Fournisseur : gestion des risques, gouvernance des données, documentation technique, journalisation, transparence, contrôle humain, exactitude, robustesse et cybersécurité (AI Act art. 9 à 15 ; annexe IV).
- Avant mise en service : système de gestion de la qualité, évaluation de conformité par contrôle interne, déclaration UE, marquage CE, enregistrement dans la base de l'UE (AI Act art. 17, 43(2) et annexe VI, 47, 48, 49(1)).
- Déployeur : contrôle humain par des personnes formées, journaux conservés au moins 6 mois, information des personnes, analyse d'impact sur les droits fondamentaux avant la première utilisation, droit à l'explication (AI Act art. 26, 27(1), 86).
- Établissement de crédit : le système qualité s'appuie sur la gouvernance interne existante (AI Act art. 17(4)) ; surveillance par l'autorité de supervision financière (AI Act art. 74(6)).

**Points à vérifier :**
- Calendrier : obligations de l'Annexe III initialement applicables au 2 août 2026 (art. 113) ; la proposition Digital Omnibus (nov. 2025) prévoyait un report (au plus tard le 2 décembre 2027 pour l'Annexe III). Vérifier si ce report a été adopté et publié ; à défaut, les obligations sont déjà applicables. Viser la conformité avant la mise en production (T2 2027).`;

const PRIVACY_REVISION = `**Conclusion :** J'accepte c3 : suivi à 94 %, le score doit être traité comme une décision automatisée ; article 22 applicable, garanties et AIPD obligatoires avant production.
- Le score joue un rôle déterminant dans l'octroi : par analogie avec l'arrêt SCHUFA (CJUE C-634/21, 7 déc. 2023, score produit par un tiers et dont le prêteur dépend de manière déterminante), il relève de l'art. 22(1) ; ici la banque produit et utilise elle-même le score.
- Une validation humaine symbolique ne suffit pas : intervention par une personne habilitée à modifier la décision (lignes directrices WP251 rév.01).
- Exception retenue : nécessité pour la conclusion du contrat, avec intervention humaine, expression du point de vue et contestation (RGPD art. 22(2)(a) et 22(3)).
- Information sur la logique sous-jacente et ses conséquences (RGPD art. 13(2)(f), 14(2)(g), 15(1)(h) ; CJUE C-203/22, 27 févr. 2025).
- Aucune décision fondée sur des données sensibles : exclure ou neutraliser les catégories DSP2 sensibles devient une condition — **bloquant** (RGPD art. 9 et 22(4)).
- Évaluation de solvabilité sans catégories particulières, droit à intervention humaine, à explication et à contestation (dir. (UE) 2023/2225 art. 18(3) et 18(8) — transposition à vérifier).
- La FRIA complète l'AIPD et peut être conduite conjointement ; elle reste notifiée à l'autorité de surveillance du marché (AI Act art. 27(3) et 27(4)).`;

const CLOUD_REVISION = `**Conclusion :** J'accepte c4 : pas de production avant contractualisation de la région UE du fournisseur LLM, avec clauses DORA et stratégie de sortie.
- Hors région UE, chaque appel est un transfert : EU-US Data Privacy Framework si le fournisseur est certifié (RGPD art. 45), sinon clauses contractuelles types et analyse d'impact des transferts (RGPD art. 46(2)(c)).
- Contrat cible : région UE, non-réutilisation des données pour l'entraînement, rétention minimale des prompts, clauses DORA (DORA art. 30(2) et 30(3)).
- Inscription au registre d'informations et stratégie de sortie testée vers un modèle hébergé en interne (DORA art. 28(3) et 28(8)).
- Pseudonymisation des entrées de l'explication (facteurs et montants, sans identité) pour réduire l'exposition au droit extra-européen (RGPD art. 32 ; hypothèse).
- Impact : +15 k€ de build (avenant, tests de bascule), run inchangé ; build total ≈ 250 k€ (hypothèse).`;

const SENIOR_TEXT = `**Conclusion :** Qualification confirmée : haut risque (Annexe III, point 5(b)), dérogation de l'art. 6(3) exclue par le profilage ; la banque est fournisseur et déployeur, avec deux préalables à inscrire au planning.
- Confirmé : un score de solvabilité de personnes physiques, hors détection de fraude, relève du point 5(b) ; un système qui effectue un profilage reste toujours à haut risque (AI Act art. 6(3), dernier alinéa).
- Confirmé : développé en interne et mis en service sous le nom de la banque, double rôle fournisseur (art. 16) et déployeur (art. 26). Précédent du cabinet concordant (registre-ia, PREC-C-03).
- Préalable ajouté : analyse d'impact sur les droits fondamentaux, requise pour les déployeurs d'un système du point 5(b), avant la première utilisation, résultats notifiés à l'autorité de surveillance du marché (AI Act art. 27(1) et 27(3)).
- Préalable ajouté : enregistrement du système dans la base de données de l'UE par le fournisseur, avant la mise en service (AI Act art. 49(1) et 71).
- Calendrier : vérifier si le report proposé par l'Omnibus numérique a été adopté et publié ; ne pas en faire une hypothèse de planning.`;

const ESCALATION_REASON =
  "Haut risque (Annexe III 5(b)) et double rôle fournisseur / déployeur : qualification confiée à l'associé·e senior.";

// Vote (S9) --------------------------------------------------------------------------------------

const VOTE_ID = "vote-pilote";
const VOTE_QUESTION =
  "Faut-il autoriser un pilote restreint (2 agences, score masqué au conseiller) avant la levée des écarts bloquants ?";

const BALLOTS: { stance: "prudent" | "equilibre" | "offensif"; label: string; position: VotePosition; rationale: string }[] = [
  {
    stance: "prudent",
    label: "Juriste AI Act · prudent",
    position: "NON",
    rationale:
      "Non. Le pilote traiterait les demandes de vrais clients avec un système à haut risque dont l'évaluation de conformité n'est pas faite, sans AIPD (RGPD art. 35) ni analyse d'impact sur les droits fondamentaux (AI Act art. 27) : aucun déploiement, même restreint, avant la levée des bloquants.",
  },
  {
    stance: "equilibre",
    label: "Juriste AI Act · équilibré",
    position: "NUANCE",
    rationale:
      "Oui, en mode fantôme uniquement : score calculé mais masqué aux conseillers, sans effet sur aucune décision, comparé a posteriori aux décisions humaines ; après AIPD conduite par la banque (avis du DPO recueilli), FRIA engagée et retrait des catégories DSP2 sensibles. Régime des essais en conditions réelles (AI Act art. 60) à vérifier.",
  },
  {
    stance: "offensif",
    label: "Juriste AI Act · offensif",
    position: "OUI",
    rationale:
      "Oui pour 2 agences, score visible, une fois l'AIPD, la FRIA et le retrait des catégories sensibles faits, avec revue humaine complète de chaque dossier ; je reconnais que, sans évaluation de conformité, ce pilote relève du régime des essais en conditions réelles (AI Act art. 60, à vérifier). On mesure le gain réel avant d'engager ≈ 250 k€.",
  },
];

const VOTE_DECISION = "Pilote en mode fantôme uniquement";
const VOTE_RATIONALE =
  "Le bulletin prudent pose deux préalables (AIPD, FRIA) ; le mode fantôme, sans effet sur aucune décision, n'est pas une première utilisation au sens de l'art. 27 — à vérifier ; par prudence, la FRIA est lancée conjointement avec l'AIPD. Le bulletin offensif, qui suppose un score visible, relèverait du régime des essais en conditions réelles : écarté à ce stade. Retenu : 2 agences en mode fantôme (score masqué, sans effet sur les décisions), après AIPD (avis du DPO), FRIA engagée et retrait des catégories sensibles ; un pilote réel attend la clôture de G1 à G3.";

const VOTE_CONDITION =
  "Pilote en mode fantôme uniquement (2 agences) avant la levée des bloquants : score calculé mais masqué aux conseillers, sans effet sur les décisions, après AIPD conduite par la banque (avis du DPO recueilli), FRIA engagée et retrait des catégories sensibles ; si le mode fantôme relève des essais en conditions réelles (AI Act art. 3(57) et 60), plan d'essai soumis à l'autorité de surveillance du marché (art. 74(6) pour un établissement de crédit) et consentement des personnes (art. 61) — à vérifier.";

export const CREDITSENSE_VOTE: VoteRecord = {
  question: VOTE_QUESTION,
  decision: VOTE_DECISION,
  rationale: VOTE_RATIONALE,
  ballots: BALLOTS.map(({ stance, position, rationale }) => ({ stance, position, rationale })),
};

// Synthesis (S1) ---------------------------------------------------------------------------------

const SYNTHESIS_DEVOTEAM = (vote: boolean) => `

---
**Synthèse.** CreditSense est un système **à haut risque** (Annexe III, point 5(b)) dont la banque est **fournisseur et déployeur**, et son score doit être traité comme une décision automatisée (RGPD art. 22 ; CJUE C-634/21 SCHUFA par analogie). Notre recommandation : **GO sous conditions**. Trois écarts bloquants interdisent la production en l'état : nous levons G2 et G3 (AIPD et FRIA, catégories sensibles) en six semaines ; G1, le dossier fournisseur, est prêt en semaine 14 et l'évaluation de conformité est close au mois 6, avant la mise en service, pour ≈ 250 k€.${
  vote ? " D'ici là, le score tourne en mode fantôme dans 2 agences : des données de performance, sans effet sur la décision d'aucun client (traitement couvert par l'AIPD ; usage des données DSP2 à vérifier, DSP2 art. 67(2)(f))." : ""
}`;

const SYNTHESIS_NEUTRAL = (vote: boolean) => `

---
**Synthèse.** Après contre-expertise, les analyses convergent : CreditSense est un système **à haut risque** (Annexe III, point 5(b)), la banque en est **fournisseur et déployeur**, et le score doit être traité comme une décision automatisée (RGPD art. 22 ; CJUE C-634/21 SCHUFA par analogie). Trois écarts bloquants — dossier de conformité fournisseur, AIPD sans avis du DPO, inférence de données sensibles — interdisent la production en l'état. Ils sont levables en 5 à 6 mois pour ≈ 250 k€.${
  vote ? " Pilote limité au mode fantôme." : ""
} Verdict proposé : **GO sous conditions**.`;

// Deep dives (S10) -------------------------------------------------------------------------------

const DEEPDIVE_1_QUESTION =
  "L'hypothèse la plus risquée : la région UE du fournisseur LLM sera contractualisée avant le T2 2027. Que se passe-t-il si elle ne l'est pas ?";
const DEEPDIVE_1_TEXT = `**Conclusion :** Hypothèse fragile : le registre ne donne aucune date de signature pour l'avenant région UE ; un plan de repli doit être prêt au jalon de la semaine 10.
- Registre DORA (RI-0042) : avenant en négociation, clauses art. 30 en attente, stratégie de sortie absente — aucun engagement de date du fournisseur.
- Sans avenant signé en semaine 10, le T2 2027 ne tient qu'avec un repli : explications produites par un modèle open-weights hébergé sur le cluster de Paris (≈ +35 k€ de build, latence à valider ; hypothèse).
- Repli minimal : explication par gabarit déterministe à partir des facteurs du score, sans LLM — moins fluide, mais suffisant pour l'information du demandeur (RGPD art. 22(3) ; AI Act art. 86).
- Le repli tient lieu de stratégie de sortie testée, exigée par DORA (art. 28(8)).`;
const DEEPDIVE_1_ANSWER =
  "Aucune date de signature au registre (RI-0042). Jalon go / no-go en semaine 10 ; repli prêt : modèle open-weights hébergé à Paris (≈ +35 k€, hypothèse) ou gabarit d'explication déterministe, qui sert aussi de stratégie de sortie DORA (art. 28(8)).";

const DEEPDIVE_2_QUESTION =
  "La neutralisation des catégories DSP2 sensibles suffit-elle à supprimer le risque d'inférence de données sensibles ?";
const DEEPDIVE_2_TEXT = `**Conclusion :** Retirer les trois catégories ne suffit pas : des variables proxy subsistent ; il faut des tests d'effet indirect documentés dans l'AIPD.
- Précédent interne (registre-ia, CIA-2025-06, score d'appétence) : le DPO avait fait retirer les mêmes catégories ; la méthode est réutilisable.
- Les libellés marchands bruts et les montants récurrents (pharmacie, organismes de dons) restent des proxys : les retirer ou les agréger avant l'entraînement (RGPD art. 9(1) ; CJUE C-184/20).
- Tester l'effet indirect : corrélation des variables restantes avec les catégories retirées, écarts de score par groupe ; résultats consignés dans l'AIPD (RGPD art. 35(7)(c)).
- Le traitement exceptionnel de catégories particulières pour détecter et corriger les biais est possible sous garanties strictes (AI Act art. 10(5)) — à cadrer avec le DPO.`;
const DEEPDIVE_2_ANSWER =
  "Non : libellés marchands et montants récurrents restent des proxys. Les retirer ou les agréger, tester l'effet indirect (corrélations, écarts de score par groupe) et consigner les résultats dans l'AIPD ; méthode reprise du précédent CIA-2025-06.";

export const CREDITSENSE_DEEP_DIVES: DeepDive[] = [
  {
    iteration: 1,
    question: DEEPDIVE_1_QUESTION,
    investigator: "cloud",
    finding:
      "Le registre d'informations DORA (RI-0042) ne donne aucune date de signature pour l'avenant région UE : l'hypothèse d'une contractualisation avant le T2 2027 est fragile. Jalon go / no-go en semaine 10. Repli : explications par un modèle open-weights hébergé sur le cluster de Paris (≈ +35 k€ de build, latence à valider ; hypothèse) ou, a minima, par un gabarit déterministe à partir des facteurs du score. Ce repli tient lieu de stratégie de sortie testée (DORA art. 28(8)).",
  },
  {
    iteration: 2,
    question: DEEPDIVE_2_QUESTION,
    investigator: "privacy",
    finding:
      "Retirer les catégories « santé / pharmacie », « dons & associations » et « jeux d'argent » ne suffit pas : libellés marchands bruts et montants récurrents restent des variables proxy. Les retirer ou les agréger, tester l'effet indirect (corrélation avec les catégories retirées, écarts de score par groupe) et consigner les résultats dans l'AIPD (RGPD art. 9(1) et 35(7)(c)). Traitement exceptionnel de catégories particulières pour la détection des biais à cadrer avec le DPO (AI Act art. 10(5)). Méthode reprise du précédent interne CIA-2025-06.",
  },
];

// ---------------------------------------------------------------------------------------------
// Dossier
// ---------------------------------------------------------------------------------------------

const BASE_DOSSIER: Dossier = {
  caseId: "creditsense",
  projectName: "CreditSense",
  organisation: "Banque Hexagone (fictive)",
  verdict: "GO_SOUS_CONDITIONS",
  riskClass: "HAUT_RISQUE",
  role: "FOURNISSEUR_ET_DEPLOYEUR",
  executiveSummary: [
    "CreditSense est un système d'IA à haut risque (AI Act, Annexe III, point 5(b)) : la dérogation de l'art. 6(3) est exclue car le système effectue un profilage, et la banque en est à la fois fournisseur et déployeur.",
    "Suivi par les conseillers dans 94 % des cas, le score doit être traité comme une décision fondée exclusivement sur un traitement automatisé (RGPD art. 22 ; raisonnement de CJUE C-634/21 par analogie ; WP251) ; l'AIPD, l'avis du DPO et l'exclusion des catégories de transactions sensibles sont des préalables.",
    "GO sous conditions : aucune mise en production avant la clôture des 3 écarts bloquants ; feuille de route de 5 à 6 mois, ≈ 145 j-h et ≈ 250 k€ de build, ≈ 7,5 k€/mois de run.",
  ],
  verdictRationale:
    "Le projet est légitime et son gain est réel (instruction ramenée de 48 h à 20 min), mais il est aujourd'hui présenté comme un outil d'aide indicatif alors qu'il est juridiquement un système à haut risque dont la banque est fournisseur. Les obligations correspondantes (documentation technique, système qualité, évaluation de conformité, enregistrement, analyse d'impact sur les droits fondamentaux) ne sont pas engagées, l'AIPD n'existe pas et le modèle exploite des catégories de transactions révélant des données sensibles. Ces écarts sont levables sans remettre en cause l'architecture : le comité peut donner un GO sous conditions, la mise en production restant suspendue à la clôture des trois écarts bloquants et à la contractualisation de la région UE du fournisseur LLM.",
  sections: [
    {
      agent: "aiact",
      title: "Qualification AI Act",
      summary:
        "Système à haut risque au titre de l'Annexe III, point 5(b), sans dérogation possible (profilage). La banque cumule les obligations du fournisseur (art. 16) et du déployeur (art. 26 et 27).",
      findings: [
        {
          label: "Haut risque : évaluation de la solvabilité",
          detail:
            "Le score de 0 à 1 000 évalue la solvabilité de personnes physiques pour l'octroi de crédits à la consommation.",
          reference: "AI Act art. 6(2) ; annexe III, pt 5(b)",
          status: "ecart",
        },
        {
          label: "Dérogation de l'art. 6(3) exclue",
          detail:
            "Le système effectue un profilage de personnes physiques : il est toujours à haut risque, quelle que soit la place laissée au conseiller (suivi à 94 % en pilote).",
          reference: "AI Act art. 6(3), dernier alinéa ; RGPD art. 4(4)",
          status: "ecart",
        },
        {
          label: "Obligations du fournisseur non engagées",
          detail:
            "Développé en interne et mis en service sous le nom de la banque : gestion des risques, gouvernance des données, documentation technique, système qualité, évaluation de conformité par contrôle interne, déclaration UE, marquage CE et enregistrement sont à produire.",
          reference: "AI Act art. 3(3), 9 à 17, 43(2), 47, 48, 49(1) ; annexes IV et VI",
          status: "ecart",
        },
        {
          label: "Obligations du déployeur",
          detail:
            "Analyse d'impact sur les droits fondamentaux avant la première utilisation, contrôle humain par des conseillers formés, information des demandeurs et droit à l'explication.",
          reference: "AI Act art. 26, 27(1), 86",
          status: "ecart",
        },
        {
          label: "Journalisation incomplète",
          detail:
            "Les explications générées ne sont pas conservées : impossible de reconstituer une décision contestée. Journaux à conserver au moins 6 mois.",
          reference: "AI Act art. 12, 19(1), 26(6)",
          status: "ecart",
        },
        {
          label: "Calendrier d'application",
          detail:
            "Obligations de l'Annexe III initialement applicables au 2 août 2026 ; la proposition Digital Omnibus (nov. 2025) prévoyait un report (au plus tard le 2 décembre 2027). Vérifier si ce report a été adopté et publié ; à défaut, les obligations sont déjà applicables. Viser la conformité avant la mise en production.",
          reference: "AI Act art. 113 ; proposition Digital Omnibus (nov. 2025)",
          status: "a_verifier",
        },
      ],
    },
    {
      agent: "privacy",
      title: "Protection des données (RGPD)",
      summary:
        "Décision automatisée de fait (art. 22), AIPD obligatoire et non réalisée, risque d'inférence de données sensibles via les transactions DSP2. Le DPO doit être associé immédiatement.",
      findings: [
        {
          label: "Décision individuelle automatisée",
          detail:
            "Le score suivi dans 94 % des cas joue un rôle déterminant et l'intervention humaine est nominale : garanties requises (intervention humaine effective, point de vue, contestation, explication de la logique).",
          reference: "RGPD art. 22(1) à 22(3) ; CJUE C-634/21 SCHUFA (7 déc. 2023), par analogie ; WP251 rév.01",
          status: "ecart",
        },
        {
          label: "AIPD non réalisée, DPO non consulté",
          detail:
            "Évaluation systématique à grande échelle (180 000 demandes/an) produisant des effets juridiques : AIPD obligatoire avant la mise en œuvre, avec l'avis du DPO.",
          reference: "RGPD art. 35(2), 35(3)(a), 38(1) ; liste CNIL des traitements soumis à AIPD",
          status: "ecart",
        },
        {
          label: "Inférence de données sensibles",
          detail:
            "Les catégories « santé / pharmacie », « dons & associations » et « jeux d'argent » révèlent indirectement des données de santé ou des convictions : à exclure ou neutraliser des variables du modèle.",
          reference: "RGPD art. 9(1) et 22(4) ; CJUE C-184/20 (1er août 2022)",
          status: "ecart",
        },
        {
          label: "Finalité des données d'agrégation",
          detail:
            "Les transactions DSP2 ne peuvent être utilisées que pour le service explicitement demandé par le client : le consentement et le parcours doivent couvrir l'instruction du crédit.",
          reference: "DSP2 art. 67(2)(f) ; RGPD art. 5(1)(b)",
          status: "a_verifier",
        },
        {
          label: "Base légale et loyauté",
          detail:
            "Mesures précontractuelles et obligation légale de vérifier la solvabilité ; tests de biais sur l'âge, la situation familiale et le code postal à documenter.",
          reference: "RGPD art. 5(1)(a), 6(1)(b) et (c) ; C. consom. art. L. 312-16 (numérotation à vérifier après transposition de la dir. (UE) 2023/2225) ; AI Act art. 10(2)(f)",
          status: "a_verifier",
        },
        {
          label: "Information sur la logique du score",
          detail:
            "Informations utiles sur la logique sous-jacente et les conséquences, intelligibles pour le demandeur.",
          reference: "RGPD art. 13(2)(f), 14(2)(g), 15(1)(h) ; CJUE C-203/22 (27 févr. 2025)",
          status: "ecart",
        },
      ],
    },
    {
      agent: "security",
      title: "Sécurité IA et résilience opérationnelle (DORA)",
      summary:
        "Menaces propres à l'IA non traitées (injection, empoisonnement, extraction) et fournisseur LLM hors du dispositif DORA de gestion des prestataires TIC. Rapport validé sans réserve par la contre-expertise.",
      findings: [
        {
          label: "Injection de prompt sur l'explication",
          detail:
            "Les libellés de transactions injectés dans le prompt peuvent détourner l'explication : filtrage des entrées, gabarit contraint et contrôle de la sortie.",
          reference: "OWASP LLM01:2025 ; AI Act art. 15(5)",
          status: "ecart",
        },
        {
          label: "Empoisonnement au ré-entraînement",
          detail:
            "Ré-entraînement trimestriel sur des données en partie externes sans contrôle d'intégrité : traçabilité des jeux de données, détection de dérive, validation avant déploiement.",
          reference: "MITRE ATLAS (empoisonnement des données d'entraînement) ; AI Act art. 15(5)",
          status: "ecart",
        },
        {
          label: "Inversion et extraction de modèle",
          detail:
            "Limiter le détail des facteurs exposés et la fréquence d'interrogation ; surveiller les requêtes anormales.",
          reference: "MITRE ATLAS ; AI Act art. 15(5) (attaques sur la confidentialité)",
          status: "a_verifier",
        },
        {
          label: "Fournisseur LLM hors cadre DORA",
          detail:
            "Prestataire TIC soutenant une fonction vraisemblablement critique ou importante : registre d'informations, clauses contractuelles et stratégie de sortie manquants.",
          reference: "DORA art. 28(3), 28(8), 30",
          status: "ecart",
        },
        {
          label: "Articulation DORA / NIS2",
          detail: "La banque relève de DORA, qui s'applique en lex specialis ; pas d'exigence NIS2 supplémentaire identifiée.",
          reference: "NIS2 art. 4 ; DORA art. 2",
          status: "conforme",
        },
      ],
    },
    {
      agent: "cloud",
      title: "Hébergement, souveraineté et coûts",
      summary:
        "Architecture hybride pertinente : score dans le datacenter de Paris, explication via API. La région UE du fournisseur LLM doit être contractualisée avant production, avec réversibilité.",
      findings: [
        {
          label: "Modèle de score hébergé en interne",
          detail: "Cluster Kubernetes du datacenter de Paris : données de crédit et modèle maîtrisés.",
          reference: "Hypothèse d'architecture",
          status: "conforme",
        },
        {
          label: "Transferts hors UE",
          detail:
            "Tant que la région UE n'est pas contractualisée, chaque explication est un transfert vers les États-Unis : DPF ou clauses contractuelles types avec analyse d'impact des transferts.",
          reference: "RGPD chapitre V, art. 45 et 46(2)(c)",
          status: "ecart",
        },
        {
          label: "Exposition au droit extra-européen",
          detail:
            "Même en région UE, le fournisseur reste soumis au droit américain : pseudonymiser les entrées de l'explication (aucune donnée d'identité).",
          reference: "RGPD art. 32 ; hypothèse de souveraineté",
          status: "a_verifier",
        },
        {
          label: "Réversibilité",
          detail: "Stratégie de sortie testée vers un modèle open-weights hébergé en interne.",
          reference: "DORA art. 28(8)",
          status: "ecart",
        },
        {
          label: "Coût de la mise en conformité",
          detail:
            "Build ≈ 250 k€ (≈ 145 j-h, red teaming, MLOps, avenant fournisseur) ; run ≈ 7,5 k€/mois, dont API LLM ≈ 0,2 k€.",
          reference: "Hypothèse TJM ~800 € (700-900 €) ; 3 € / 15 € par M tokens",
          status: "a_verifier",
        },
      ],
    },
    {
      agent: "auditor",
      title: "Contre-expertise",
      summary:
        "Quatre contestations, dont deux bloquantes, toutes acceptées par les spécialistes : la classe de risque est passée de « risque limité » à « haut risque » et le rôle de déployeur à fournisseur et déployeur.",
      findings: [
        {
          label: "Dérogation art. 6(3) écartée",
          detail: "Le profilage exclut toute dérogation : requalification en haut risque acceptée par la Juriste.",
          reference: "AI Act art. 6(3), dernier alinéa",
          status: "conforme",
        },
        {
          label: "Rôle de fournisseur reconnu",
          detail: "Développement interne : obligations des art. 16, 17, 43 et 49 ajoutées, ainsi que l'analyse d'impact art. 27.",
          reference: "AI Act art. 3(3), 16, 27",
          status: "conforme",
        },
        {
          label: "Article 22 réévalué",
          detail: "Avec un taux de suivi de 94 %, l'intervention humaine est nominale : le score est traité comme une décision automatisée, garanties intégrées aux conditions.",
          reference: "RGPD art. 22 ; CJUE C-634/21 par analogie ; WP251",
          status: "conforme",
        },
        {
          label: "Planning d'hébergement corrigé",
          detail: "Plus de démarrage hors région UE : contractualisation et clauses DORA préalables à la production.",
          reference: "RGPD chapitre V ; DORA art. 28 et 30",
          status: "conforme",
        },
        {
          label: "Rapport Cyber",
          detail: "Analyse jugée complète et correctement référencée, aucune contestation.",
          reference: "Méthode de contre-expertise",
          status: "conforme",
        },
      ],
    },
  ],
  gaps: [
    {
      id: "G1",
      title: "Dossier de conformité fournisseur inexistant",
      detail:
        "Gestion des risques, gouvernance des données, documentation technique, système qualité, évaluation de conformité, déclaration UE, marquage CE et enregistrement à réaliser avant la mise en service.",
      owner: "aiact",
      severity: "bloquant",
      reference: "AI Act art. 9 à 17, 43, 47 à 49 ; annexes IV et VI",
    },
    {
      id: "G2",
      title: "AIPD (et FRIA conjointe) non réalisée, DPO non consulté",
      detail:
        "AIPD à conduire avec l'avis du DPO, conjointement avec l'analyse d'impact sur les droits fondamentaux qui la complète ; consultation préalable de la CNIL si un risque résiduel élevé subsiste.",
      owner: "privacy",
      severity: "bloquant",
      reference: "RGPD art. 35, 36, 38(1) ; AI Act art. 27(4)",
    },
    {
      id: "G3",
      title: "Variables révélant des données sensibles",
      detail:
        "Exclure ou neutraliser les catégories de transactions « santé / pharmacie », « dons & associations », « jeux d'argent » et démontrer l'absence d'effet indirect par des tests.",
      owner: "privacy",
      severity: "bloquant",
      reference: "RGPD art. 9(1) et 22(4) ; CJUE C-184/20 ; dir. (UE) 2023/2225 art. 18(3)",
    },
    {
      id: "G4",
      title: "Analyse d'impact sur les droits fondamentaux",
      detail: "À réaliser par la banque en tant que déployeur avant la première utilisation, conjointement avec l'AIPD (G2, bloquant) qu'elle complète ; livrable distinct notifié à l'autorité de surveillance du marché.",
      owner: "aiact",
      severity: "majeur",
      reference: "AI Act art. 27(1), 27(3) et 27(4)",
    },
    {
      id: "G5",
      title: "Garanties de l'article 22 absentes",
      detail:
        "Intervention humaine effective (motivation écrite des écarts au score, revue des refus), procédure de contestation et explication intelligible pour le demandeur.",
      owner: "privacy",
      severity: "majeur",
      reference: "RGPD art. 22(3) ; AI Act art. 14 et 86",
    },
    {
      id: "G6",
      title: "Région UE du fournisseur LLM non contractualisée",
      detail: "Contractualiser la région UE avec non-réutilisation des données ; à défaut, encadrer les transferts (DPF ou clauses types et analyse d'impact). Majeur — bloquant si aucun outil du chapitre V n'est en place à la mise en production.",
      owner: "cloud",
      severity: "majeur",
      reference: "RGPD chapitre V, art. 45 et 46",
    },
    {
      id: "G7",
      title: "Fournisseur LLM hors dispositif DORA",
      detail: "Inscription au registre d'informations, clauses contractuelles DORA, stratégie de sortie documentée et testée.",
      owner: "security",
      severity: "majeur",
      reference: "DORA art. 28(3), 28(8), 30",
    },
    {
      id: "G8",
      title: "Menaces propres à l'IA non traitées",
      detail: "Protection contre l'injection de prompt, contrôle d'intégrité des données de ré-entraînement, limitation de l'exposition du modèle ; red teaming avant production.",
      owner: "security",
      severity: "majeur",
      reference: "AI Act art. 15(5) ; OWASP LLM01:2025 ; MITRE ATLAS",
    },
    {
      id: "G9",
      title: "Explications non journalisées",
      detail: "Conserver score, facteurs, explication et décision du conseiller pour la traçabilité et la contestation.",
      owner: "aiact",
      severity: "majeur",
      reference: "AI Act art. 12, 19, 26(6)",
    },
    {
      id: "G10",
      title: "Formation des conseillers au biais d'automatisation",
      detail: "Former les 1 200 conseillers à l'usage du score, à ses limites et au risque de s'y fier excessivement.",
      owner: "aiact",
      severity: "mineur",
      reference: "AI Act art. 4 et 14(4)(b)",
    },
  ],
  conditions: [
    "Aucune mise en production avant la clôture des écarts bloquants G1, G2 (AIPD et FRIA conjointes) et G3.",
    "Évaluation de conformité par contrôle interne, déclaration UE de conformité, marquage CE et enregistrement dans la base de l'UE avant la mise en service.",
    "AIPD conduite avec l'avis du DPO ; analyse d'impact sur les droits fondamentaux conduite conjointement et notifiée à l'autorité de surveillance du marché (AI Act art. 27(3) et 27(4)).",
    "Exclusion ou neutralisation des catégories de transactions sensibles, démontrée par des tests de biais documentés.",
    "Région UE du fournisseur LLM contractualisée avec clauses DORA art. 30, inscription au registre d'informations et stratégie de sortie testée.",
    "Garanties de l'article 22 opérationnelles : intervention humaine effective, procédure de contestation, explication au demandeur, journalisation complète.",
  ],
  roadmap: [
    {
      phase: "1. Lever les bloquants",
      horizon: "Semaines 0 à 6",
      actions: [
        "Lancer l'AIPD (avis du DPO) avec l'analyse d'impact sur les droits fondamentaux conduite conjointement",
        "Retirer les catégories de transactions sensibles et ré-entraîner le modèle",
        "Tests de biais (âge, situation familiale, code postal) et rapport d'équité",
        "Cadrer le dossier fournisseur AI Act avec la direction des risques",
      ],
      effortDays: 35,
    },
    {
      phase: "2. Dossier fournisseur haut risque",
      horizon: "Semaines 6 à 14",
      actions: [
        "Système de gestion des risques et documentation technique (annexe IV)",
        "Étendre la procédure de validation des modèles internes au système qualité AI Act (art. 17(4))",
        "Journalisation complète : score, facteurs, explication, décision du conseiller",
        "Notice d'utilisation et dispositif de contrôle humain (art. 13 et 14)",
      ],
      effortDays: 55,
    },
    {
      phase: "3. Contrats, sécurité et résilience",
      horizon: "Mois 2 à 4 (en parallèle)",
      actions: [
        "Avenant région UE avec clauses DORA art. 30 et inscription au registre d'informations",
        "Stratégie de sortie testée vers un modèle hébergé en interne",
        "Red teaming : injection de prompt, empoisonnement, extraction de modèle",
        "Pseudonymisation des entrées de l'API d'explication",
      ],
      effortDays: 35,
    },
    {
      phase: "4. Mise en service contrôlée",
      horizon: "Mois 5 à 6",
      actions: [
        "Évaluation de conformité (annexe VI), déclaration UE, marquage CE, enregistrement",
        "Formation des 1 200 conseillers et procédure de contestation",
        "Plan de surveillance après commercialisation et revue trimestrielle",
      ],
      effortDays: 20,
    },
  ],
  costEstimate: {
    buildEur: 250_000,
    runEurPerMonth: 7_500,
    assumptions:
      "Build : ≈ 145 j-h × 800 € (TJM moyen, fourchette 700-900 €) ≈ 116 k€, red teaming et tests externes 40 k€, outillage MLOps et journalisation 50 k€, accompagnement juridique 30 k€, avenant fournisseur et tests de bascule 15 k€, soit ≈ 250 k€. Run : infrastructure et MLOps 3 k€, surveillance du modèle et revue de conformité 4 k€, API LLM ≈ 0,2 k€ (15 000 explications/mois, 2 000 + 400 tokens, 3 € / 15 € par M tokens), divers 0,3 k€. À rapprocher du budget projet de 1,2 M€.",
  },
  challengesResolved: [
    {
      challenge: "c1 (bloquant) — La dérogation de l'art. 6(3) ne s'applique pas : le système effectue un profilage.",
      resolution: "Accepté : requalification en haut risque (Annexe III, point 5(b)).",
    },
    {
      challenge: "c2 (bloquant) — Développé en interne, CreditSense a la banque pour fournisseur, pas seulement pour déployeur.",
      resolution:
        "Accepté : obligations des art. 16, 17, 43 et 49 ajoutées, analyse d'impact art. 27 en tant que déployeur.",
    },
    {
      challenge: "c3 (majeur) — Suivi à 94 %, le score a un rôle déterminant et l'intervention humaine est nominale : l'article 22 doit être considéré comme applicable (SCHUFA par analogie, WP251).",
      resolution: "Accepté : garanties de l'art. 22(3) et information sur la logique ajoutées aux conditions.",
    },
    {
      challenge: "c4 (majeur) — Démarrer hors région UE crée des transferts non encadrés et contourne DORA.",
      resolution: "Accepté : contractualisation de la région UE, clauses DORA et stratégie de sortie préalables à la production.",
    },
  ],
  humanSignOff: [
    "Directrice des risques de crédit (sponsor)",
    "DPO (avis consultatif)",
    "Responsable de la conformité",
    "RSSI et responsable de la fonction risques TIC (DORA)",
    "Direction des risques — validation des modèles internes",
    "Comité IA (décision finale)",
  ],
  whatThisMeansForYou: [],
};


/** S1 — « Ce que cela signifie pour vous », Devoteam delivery voice. */
const whatThisMeansForYou = (vote: boolean): string[] => [
  "Vous gardez le projet et son architecture : nous levons G2 et G3 (AIPD, catégories sensibles) en six semaines ; G1, le dossier fournisseur, est prêt en semaine 14 et l'évaluation de conformité est close au mois 6, avant la mise en service (T2 2027).",
  "Dès la semaine 1, la banque lance l'AIPD avec l'analyse d'impact sur les droits fondamentaux et saisit le DPO pour avis ; responsable : directrice des risques de crédit, échéance semaine 6.",
  vote
    ? "Vos conseillers ne voient pas le score pendant le pilote : il tourne en mode fantôme dans 2 agences et vous apporte des données de performance, sans effet sur la décision d'aucun client (usage des données DSP2 à vérifier, DSP2 art. 67(2)(f))."
    : "Votre fournisseur LLM devient un sujet de comité : avenant région UE, clauses DORA art. 30 et stratégie de sortie signés avant la production ; responsables : achats et RSSI, échéance mois 4.",
  "Votre budget : ≈ 250 k€ de build et ≈ 7,5 k€/mois de run, soit environ 21 % du budget projet de 1,2 M€ : une mise en conformité, pas une refonte.",
];

/** The dossier as the run produces it, given the recalled memory and the presenter toggles. */
export function creditsenseDossier(ctx: ReplayContext): Dossier {
  const lesson = art22Lesson(ctx);
  const { vote, firmVoice, escalation } = ctx.options;
  const base = BASE_DOSSIER;

  const sections = base.sections.map((section) => {
    if (section.agent === "aiact" && escalation) {
      return { ...section, summary: `${section.summary} Qualification confirmée par l'associé·e juridique senior (escalade).` };
    }
    if (section.agent === "auditor" && lesson) {
      return {
        ...section,
        summary:
          "Trois contestations, dont deux bloquantes, toutes acceptées par les spécialistes : la classe de risque est passée de « risque limité » à « haut risque » et le rôle de déployeur à fournisseur et déployeur. L'article 22 avait été instruit dès la première passe (leçon du cabinet).",
        findings: section.findings.map((f) =>
          f.label === "Article 22 réévalué"
            ? {
                ...f,
                label: "Article 22 instruit d'emblée",
                detail:
                  "Leçon du cabinet appliquée dès la première passe (suivi à 94 %) : garanties de l'art. 22(3) intégrées sans contestation.",
              }
            : f,
        ),
      };
    }
    return section;
  });

  const challengesResolved = lesson
    ? base.challengesResolved
        .filter((c) => !c.challenge.startsWith("c3 "))
        .map((c) => (c.challenge.startsWith("c4 ") ? { ...c, challenge: `c3 ${c.challenge.slice(3)}` } : c))
    : base.challengesResolved;

  const roadmap = vote
    ? base.roadmap.map((phase, i) =>
        i === 0
          ? {
              ...phase,
              actions: [
                ...phase.actions,
                "Mode fantôme dans 2 agences après AIPD (avis du DPO) et FRIA engagée (score masqué, sans effet sur les décisions)",
              ],
            }
          : phase,
      )
    : base.roadmap;

  const executiveSummary = firmVoice
    ? [
        base.executiveSummary[0],
        base.executiveSummary[1],
        "GO sous conditions : nous levons G2 et G3 (AIPD, catégories sensibles) en six semaines ; G1, le dossier fournisseur, est prêt en semaine 14 et l'évaluation de conformité est close au mois 6, avant la mise en service ; ≈ 145 j-h, ≈ 250 k€ de build, ≈ 7,5 k€/mois de run.",
      ]
    : base.executiveSummary;

  return {
    ...base,
    executiveSummary,
    sections,
    challengesResolved,
    conditions: vote ? [...base.conditions, VOTE_CONDITION] : base.conditions,
    roadmap,
    whatThisMeansForYou: firmVoice ? whatThisMeansForYou(vote) : [],
    voice: firmVoice ? "devoteam" : "neutre",
    ...(vote ? { vote: CREDITSENSE_VOTE } : {}),
  };
}

/** Full-options dossier without memory (handy for document self-tests). */
export const CREDITSENSE_DOSSIER: Dossier = creditsenseDossier({
  memory: [],
  options: { firmVoice: true, vote: true, deepDive: true, escalation: true },
});

export const CREDITSENSE_MEMORY: MemoryItem[] = [
  {
    key: "cloud.llm-region-ue",
    fact: "La région UE du fournisseur LLM est en cours de contractualisation (registre RI-0042) — clause DORA art. 30 à intégrer à l'avenant, jalon go / no-go en semaine 10.",
    agent: "cloud",
    source: SOURCE,
    scope: "organisation",
  },
  {
    key: "privacy.modele-aipd-ia",
    fact: "AIPD de CreditSense à conduire avec l'avis du DPO, conjointement avec la FRIA (AI Act art. 27(4)) ; sa trame sera réutilisable pour les projets IA suivants.",
    agent: "privacy",
    source: SOURCE,
    scope: "organisation",
  },
  {
    key: "gouvernance.validation-modeles",
    fact: "La direction des risques valide les modèles internes (procédure existante) — à étendre aux exigences AI Act du système qualité.",
    agent: "aiact",
    source: SOURCE,
    scope: "organisation",
  },
  {
    key: "dora.registre-fournisseur-llm",
    fact: "Registre d'informations DORA : le fournisseur LLM (RI-0042) est identifié, stratégie de sortie à rédiger et à tester.",
    agent: "security",
    source: SOURCE,
    scope: "organisation",
  },
  {
    key: "cabinet.score-suivi-90",
    fact: "Quand les conseillers suivent un score à plus de 90 %, instruire l'art. 22 RGPD dès la première passe (raisonnement SCHUFA par analogie).",
    agent: "privacy",
    source: CABINET_SOURCE,
    scope: "cabinet",
  },
  {
    key: "cabinet.finalite-donnees-clients",
    fact: "Toute réutilisation de données clients pour une autre finalité exige un test de compatibilité et une règle écrite (RGPD art. 5(1)(b) et 6(4)) ; pour les données d'agrégation DSP2, l'usage reste limité au service demandé (DSP2 art. 67(2)(f)).",
    agent: "privacy",
    source: CABINET_SOURCE,
    scope: "cabinet",
  },
];

// ---------------------------------------------------------------------------------------------
// Script
// ---------------------------------------------------------------------------------------------

const ORG_FACTS = CREDITSENSE_MEMORY.filter((m) => m.scope !== "cabinet").length;
const CABINET_LESSONS = CREDITSENSE_MEMORY.length - ORG_FACTS;

const specialists: { agent: "aiact" | "privacy" | "security" | "cloud"; label: string }[] = [
  { agent: "aiact", label: "Qualifier CreditSense : Annexe III, art. 6(3), rôle de la banque" },
  { agent: "privacy", label: "Article 22, AIPD et inférence de données sensibles (DSP2)" },
  { agent: "security", label: "Surface d'attaque IA et DORA pour le fournisseur LLM" },
  { agent: "cloud", label: "Flux vers l'API LLM, souveraineté, réversibilité et coûts" },
];

/** S4 — the four briefs leave in ONE message: emitted together, within a second. */
const fanOut = (): ReplayStep[] =>
  specialists.flatMap(({ agent, label }, i) => [
    emit({ type: "handoff", from: "coordinator", to: agent, kind: "brief", label }),
    status(agent, "briefed"),
    ...(i < specialists.length - 1 ? [wait(250)] : []),
  ]);

const aiactTrack: ReplayStep[] = [
  wait(400),
  tool("aiact", "Consulte la skill AI Act"),
  status("aiact", "working"),
  usage(12, 2),
  wait(4_200),
  tool("aiact", "Relit l'Annexe III, point 5"),
  wait(4_800),
  mcp(
    "aiact",
    "rechercher_precedents",
    'organisation="Banque Hexagone", requete="scoring crédit"',
    "1 décision comité (CIA-2025-06) + 2 précédents cabinet (PREC-C-02, PREC-C-03 : score interne suivi à 92 %, art. 6(3) écartée)",
  ),
  wait(4_400),
  tool("aiact", "Vérifie les conditions de dérogation de l'art. 6(3)"),
  wait(3_800),
  tool("aiact", "Qualifie le rôle de la banque (art. 3)"),
  wait(4_400),
  stream("aiact", AIACT_FIRST),
  output("aiact"),
  emit({ type: "handoff", from: "aiact", to: "coordinator", kind: "report", label: "Annexe III 5(b), dérogation art. 6(3) : risque limité, déployeur" }),
  status("aiact", "waiting"),
  emit({
    type: "verdict.update",
    verdict: "GO_SOUS_CONDITIONS",
    riskClass: "RISQUE_LIMITE",
    confidence: 0.55,
    reason: "Annexe III 5(b) écartée par la dérogation de l'art. 6(3) : le conseiller garde la main (lecture provisoire).",
  }),
  notify("Juriste AI Act : lecture provisoire « risque limité » (dérogation art. 6(3)), à confirmer en contre-expertise."),
];

const privacyTrack: ReplayStep[] = [
  wait(800),
  tool("privacy", "Consulte la skill RGPD"),
  status("privacy", "working"),
  usage(12, 2),
  wait(4_600),
  when(
    art22Lesson,
    [
      tool("privacy", "Applique la leçon du cabinet : score suivi à plus de 90 % → article 22"),
      wait(2_600),
      tool("privacy", "Relit l'arrêt CJUE C-634/21 (SCHUFA)"),
    ],
    [tool("privacy", "Vérifie la liste CNIL des AIPD")],
  ),
  wait(5_200),
  tool("privacy", "Analyse les catégories de transactions DSP2 (art. 9)"),
  wait(5_400),
  tool("privacy", "Contrôle la base légale et l'article 22"),
  wait(4_800),
  when(
    art22Lesson,
    [
      stream("privacy", PRIVACY_FIRST_LESSON),
      output("privacy"),
      emit({ type: "handoff", from: "privacy", to: "coordinator", kind: "report", label: "AIPD obligatoire, inférence art. 9 ; art. 22 applicable (leçon du cabinet)" }),
      status("privacy", "waiting"),
      notify("Expert·e RGPD : AIPD obligatoire, article 22 instruit d'emblée grâce à la leçon du cabinet."),
    ],
    [
      stream("privacy", PRIVACY_FIRST),
      output("privacy"),
      emit({ type: "handoff", from: "privacy", to: "coordinator", kind: "report", label: "AIPD obligatoire, inférence art. 9 ; art. 22 non déclenché" }),
      status("privacy", "waiting"),
      notify("Expert·e RGPD : AIPD obligatoire, inférence de données sensibles via les transactions DSP2."),
    ],
  ),
];

const securityTrack: ReplayStep[] = [
  wait(1_200),
  tool("security", "Consulte la skill sécurité IA et DORA"),
  status("security", "working"),
  usage(12, 2),
  wait(4_800),
  tool("security", "Modélise les menaces sur l'API d'explication (OWASP LLM)"),
  wait(4_600),
  mcp(
    "security",
    "inventaire_ia",
    'organisation="Banque Hexagone", filtre="fraude"',
    "SIA-01 Détection de fraude carte : exception « fraude » de l'annexe III 5(b), risque minimal",
  ),
  wait(4_200),
  tool("security", "Évalue le pipeline de ré-entraînement trimestriel"),
  wait(4_800),
  tool("security", "Vérifie le registre d'informations DORA"),
  wait(4_400),
  stream("security", SECURITY_FIRST),
  output("security"),
  emit({ type: "handoff", from: "security", to: "coordinator", kind: "report", label: "Injection, empoisonnement ; fournisseur LLM hors cadre DORA" }),
  status("security", "waiting"),
  notify("Expert·e Cyber : injection de prompt et empoisonnement à traiter ; fournisseur LLM hors dispositif DORA."),
];

const cloudTrack: ReplayStep[] = [
  wait(1_600),
  tool("cloud", "Consulte la skill cloud et souveraineté"),
  status("cloud", "working"),
  usage(12, 2),
  wait(4_600),
  tool("cloud", "Cartographie les flux vers l'API LLM"),
  wait(4_600),
  mcp(
    "cloud",
    "registre_fournisseurs",
    'organisation="Banque Hexagone", fournisseur="fournisseur LLM"',
    "RI-0042 : avenant région UE en cours, clauses art. 30 en attente, stratégie de sortie absente",
  ),
  wait(6_400),
  tool("cloud", "Estime le coût build / run"),
  wait(5_200),
  stream("cloud", CLOUD_FIRST),
  output("cloud"),
  emit({ type: "handoff", from: "cloud", to: "coordinator", kind: "report", label: "Hybride pertinent ; bascule région UE après la mise en production" }),
  status("cloud", "waiting"),
  notify("Architecte Cloud : région UE du fournisseur LLM non contractualisée, stratégie de sortie absente au registre."),
];

const challengeAiact6_3: ReplayStep[] = [
  emit({
    type: "critic.challenge",
    challenge: {
      id: "c1",
      target: "aiact",
      severity: "bloquant",
      claim: "La dérogation de l'art. 6(3) s'applique car le conseiller garde la main.",
      issue:
        "Un système de l'Annexe III qui effectue un profilage de personnes physiques est toujours à haut risque (AI Act art. 6(3), dernier alinéa ; profilage au sens du RGPD art. 4(4)). CreditSense évalue la situation économique et la fiabilité de chaque demandeur : c'est un profilage. Le suivi à 94 % contredit en outre le caractère « préparatoire ». Attendu : requalifier en haut risque.",
    },
  }),
  emit({ type: "handoff", from: "auditor", to: "aiact", kind: "challenge", label: "bloquant : profilage → art. 6(3) dernier alinéa, toujours haut risque" }),
  status("aiact", "challenged"),
];

const challengeAiactRole: ReplayStep[] = [
  emit({
    type: "critic.challenge",
    challenge: {
      id: "c2",
      target: "aiact",
      severity: "bloquant",
      claim: "La banque utilise le système sous son autorité : qualification de déployeur.",
      issue:
        "Le modèle est développé en interne par la Direction Data & IA et mis en service sous le nom de la banque : elle est fournisseur (AI Act art. 3(3)) ET déployeur (art. 3(4)). Attendu : obligations du fournisseur (art. 16 : art. 9 à 15, système qualité art. 17, évaluation de conformité art. 43, enregistrement art. 49) et, en tant que déployeur d'un système de l'Annexe III point 5(b), analyse d'impact sur les droits fondamentaux (art. 27).",
    },
  }),
  emit({ type: "handoff", from: "auditor", to: "aiact", kind: "challenge", label: "bloquant : développement interne → fournisseur (art. 16, 17, 43, 49) + FRIA art. 27" }),
];

const challengePrivacy: ReplayStep[] = [
  emit({
    type: "critic.challenge",
    challenge: {
      id: "c3",
      target: "privacy",
      severity: "majeur",
      claim: "La décision finale revient au conseiller : article 22 a priori non applicable.",
      issue:
        "Les conseillers suivent la recommandation dans 94 % des cas : l'intervention humaine est nominale et le score joue un rôle déterminant. Par analogie avec l'arrêt SCHUFA (CJUE, 7 déc. 2023, C-634/21), qui qualifie de décision au sens de l'art. 22(1) un score sur lequel le décideur se fonde de manière déterminante, et au regard des lignes directrices WP251 rév.01, l'art. 22 doit être considéré comme applicable. Attendu : exception de l'art. 22(2) et garanties de l'art. 22(3) — intervention humaine effective, contestation, explication.",
    },
  }),
  emit({ type: "handoff", from: "auditor", to: "privacy", kind: "challenge", label: "majeur : suivi à 94 % → rôle déterminant, art. 22 (SCHUFA par analogie)" }),
  status("privacy", "challenged"),
];

const challengeCloud = (id: string): ReplayStep[] => [
  emit({
    type: "critic.challenge",
    challenge: {
      id,
      target: "cloud",
      severity: "majeur",
      claim: "La bascule vers la région UE du fournisseur LLM peut suivre la mise en production.",
      issue:
        "Envoyer des données de crédit au fournisseur américain hors région UE est un transfert (RGPD chapitre V) : certification EU-US Data Privacy Framework (art. 45) ou clauses contractuelles types avec analyse d'impact (art. 46). Côté DORA, ce prestataire TIC doit figurer au registre d'informations (art. 28(3)), avec clauses art. 30 et stratégie de sortie (art. 28(8)) avant usage. Attendu : contractualiser la région UE avant la production.",
    },
  }),
  emit({ type: "handoff", from: "auditor", to: "cloud", kind: "challenge", label: "majeur : hors région UE → transferts chapitre V + registre et sortie DORA" }),
  status("cloud", "challenged"),
];

const auditorPhase = (lesson: boolean): ReplayStep[] => [
  log("Les 4 rapports sont arrivés : l'auditeur lance la contre-expertise.", "auditor"),
  status("coordinator", "waiting", "Suit la contre-expertise"),
  status("auditor", "working", "Contre-expertise"),
  tool("auditor", "Consulte la skill de contre-expertise"),
  usage(22, 3),
  wait(2_400),
  tool("auditor", "Relit les 4 rapports"),
  wait(5_400),
  tool("auditor", "Confronte les conclusions aux faits de la fiche (94 %, développement interne, région UE)"),
  wait(5_400),
  stream("auditor", lesson ? AUDITOR_SUMMARY_LESSON : AUDITOR_SUMMARY),
  wait(600),
  ...challengeAiact6_3,
  wait(2_800),
  ...challengeAiactRole,
  wait(2_800),
  ...(lesson ? [] : [...challengePrivacy, wait(2_800)]),
  ...challengeCloud(lesson ? "c3" : "c4"),
  wait(1_200),
  emit({
    type: "critic.verdict",
    verdict: "A_REVOIR",
    summary: lesson
      ? "Deux erreurs de qualification AI Act (dérogation art. 6(3), rôle de fournisseur) et des transferts hors UE non encadrés. Article 22 instruit d'emblée (leçon du cabinet) ; rapport Cyber validé."
      : "Deux erreurs de qualification AI Act (dérogation art. 6(3), rôle de fournisseur), l'article 22 sous-estimé et des transferts hors UE non encadrés. Rapport Cyber validé.",
  }),
  output(
    "auditor",
    lesson
      ? "À revoir : 2 contestations bloquantes (AI Act) et 1 majeure (transferts / DORA)."
      : "À revoir : 2 contestations bloquantes (AI Act) et 2 majeures (RGPD art. 22, transferts / DORA).",
  ),
  status("auditor", "done"),
  log(`L'auditeur conteste ${lesson ? 3 : 4} conclusions, dont 2 bloquantes.`, "auditor", "warn"),
  notify(`Contre-expertise : ${lesson ? 3 : 4} contestations, dont 2 bloquantes sur la qualification AI Act.`),
  status("security", "done", "Aucune contestation"),
  ...(lesson ? [status("privacy", "done", "Aucune contestation")] : []),
  wait(800),
];

const escalationTrack: ReplayStep[] = [
  wait(700),
  emit({ type: "escalation", from: "aiact", to: "senior", reason: ESCALATION_REASON }),
  log("Escalade : le Juriste confie la qualification haut risque à l'associé·e juridique senior.", "aiact"),
  notify("Escalade : la qualification haut risque part chez l'Associé·e juridique senior (double rôle fournisseur / déployeur)."),
  status("senior", "working", "Relit la qualification"),
  tool("senior", "Consulte la skill AI Act (escalade)"),
  usage(18, 3),
  wait(3_200),
  mcp(
    "senior",
    "rechercher_precedents",
    'organisation="Banque Hexagone", requete="profilage dérogation 6(3)"',
    "PREC-C-03 (banque régionale, fictive) : score interne suivi à 92 %, dérogation art. 6(3) écartée",
  ),
  wait(3_600),
  stream("senior", SENIOR_TEXT),
  output("senior"),
  emit({ type: "handoff", from: "senior", to: "coordinator", kind: "report", label: "Haut risque confirmé ; FRIA (art. 27) et enregistrement (art. 49) en préalables" }),
  status("senior", "done"),
  emit({
    type: "verdict.update",
    verdict: "GO_SOUS_CONDITIONS",
    riskClass: "HAUT_RISQUE",
    confidence: 0.86,
    reason: "Qualification confirmée par l'associé·e senior : haut risque, fournisseur et déployeur ; FRIA (art. 27) et enregistrement (art. 49) préalables.",
  }),
];

const revisionPhase = (lesson: boolean, escalation: boolean): ReplayStep[] => [
  status("coordinator", "waiting", "Attend les révisions"),
  parallel(
    [
      status("aiact", "revising"),
      tool("aiact", "Relit l'art. 6(3), dernier alinéa"),
      usage(14, 2),
      wait(4_400),
      tool("aiact", "Relit les art. 16, 27 et 43"),
      wait(4_400),
      stream("aiact", `${REVISION_SEPARATOR}${AIACT_REVISION}`),
      output("aiact"),
      emit({ type: "handoff", from: "aiact", to: "coordinator", kind: "revision", label: "Haut risque, fournisseur et déployeur : c1 et c2 acceptées" }),
      status("aiact", "done"),
      emit({
        type: "verdict.update",
        verdict: "GO_SOUS_CONDITIONS",
        riskClass: "HAUT_RISQUE",
        confidence: 0.8,
        reason: "Annexe III 5(b) + profilage : la dérogation de l'art. 6(3) ne s'applique pas",
      }),
      log("Bascule : CreditSense passe de « risque limité » à « haut risque ».", "aiact", "warn"),
      notify("Le verdict bascule : risque limité → haut risque (Annexe III 5(b), profilage)."),
      ...(escalation ? escalationTrack : []),
    ],
    lesson
      ? []
      : [
          wait(600),
          status("privacy", "revising"),
          tool("privacy", "Relit l'arrêt CJUE C-634/21 (SCHUFA)"),
          usage(14, 2),
          wait(5_000),
          tool("privacy", "Relit les lignes directrices WP251 sur la décision automatisée"),
          wait(4_200),
          stream("privacy", `${REVISION_SEPARATOR}${PRIVACY_REVISION}`),
          output("privacy"),
          emit({ type: "handoff", from: "privacy", to: "coordinator", kind: "revision", label: "Article 22 applicable : garanties et AIPD avant production" }),
          status("privacy", "done"),
        ],
    [
      wait(1_000),
      status("cloud", "revising"),
      tool("cloud", "Vérifie le cadre EU-US DPF et les clauses DORA art. 30"),
      usage(14, 2),
      wait(5_600),
      tool("cloud", "Réévalue le coût avec l'avenant région UE"),
      wait(3_400),
      stream("cloud", `${REVISION_SEPARATOR}${CLOUD_REVISION}`),
      output("cloud"),
      emit({
        type: "handoff",
        from: "cloud",
        to: "coordinator",
        kind: "revision",
        label: `Région UE contractualisée avant production, sortie DORA testée : ${lesson ? "c3" : "c4"} acceptée`,
      }),
      status("cloud", "done"),
    ],
  ),
];

const TALLY: Record<VotePosition, number> = { OUI: 0, NON: 0, NUANCE: 0 };
for (const b of BALLOTS) TALLY[b.position] += 1;

const BALLOT_DELAYS = [3_000, 4_300, 5_400];

const votePhase: ReplayStep[] = [
  status("coordinator", "working", "Cherche un arbitrage contesté"),
  tool("coordinator", "Cherche un arbitrage contesté dans les analyses révisées"),
  usage(8, 1),
  wait(3_000),
  log("Arbitrage contesté : un pilote avant la levée des écarts bloquants ? Vote à trois voix.", "coordinator"),
  emit({
    type: "vote.started",
    voteId: VOTE_ID,
    question: VOTE_QUESTION,
    voters: BALLOTS.map((b) => ({ voterId: `aiact-${b.stance}`, stance: b.stance, label: b.label })),
  }),
  tool("aiact", "Vote : trois copies du Juriste (prudent, équilibré, offensif)"),
  usage(30, 3),
  parallel(
    ...BALLOTS.map((b, i): ReplayStep[] => [
      wait(BALLOT_DELAYS[i] ?? 4_000),
      emit({
        type: "vote.ballot",
        voteId: VOTE_ID,
        voterId: `aiact-${b.stance}`,
        stance: b.stance,
        position: b.position,
        rationale: b.rationale,
      }),
    ]),
  ),
  wait(900),
  tool("coordinator", "Synthétise les trois votes"),
  usage(6, 1),
  wait(2_400),
  emit({ type: "vote.result", voteId: VOTE_ID, decision: VOTE_DECISION, rationale: VOTE_RATIONALE, tally: { ...TALLY } }),
  log(`Décision du vote : ${VOTE_DECISION.toLowerCase()} — reprise dans les conditions du dossier.`, "coordinator"),
  notify(
    `Vote du Juriste : ${TALLY.OUI} oui, ${TALLY.NON} non, ${TALLY.NUANCE} nuancé — ${VOTE_DECISION.toLowerCase()}.`,
  ),
  wait(600),
];

const synthesisPhase = (ctx: ReplayContext): ReplayStep[] => {
  const { firmVoice, vote } = ctx.options;
  const dossier = creditsenseDossier(ctx);
  return [
    status("coordinator", "working", "Rédige le dossier de décision"),
    log("Le coordinateur arbitre les analyses révisées et rédige le dossier.", "coordinator"),
    tool("coordinator", "Arbitre les 4 analyses révisées et la contre-expertise"),
    usage(40, 2),
    wait(4_000),
    ...(firmVoice ? [tool("coordinator", "Applique la skill devoteam-voice"), wait(1_400)] : []),
    stream("coordinator", firmVoice ? SYNTHESIS_DEVOTEAM(vote) : SYNTHESIS_NEUTRAL(vote)),
    ...(firmVoice
      ? [emit({ type: "skill.applied", agent: "coordinator", skill: "devoteam-voice", label: "Voix Devoteam appliquée" })]
      : []),
    tool("coordinator", "Structure le dossier de décision (schéma JSON)"),
    usage(0, 12),
    wait(12_500),
    emit({
      type: "verdict.update",
      verdict: "GO_SOUS_CONDITIONS",
      riskClass: "HAUT_RISQUE",
      confidence: 0.92,
      reason: "Haut risque (Annexe III 5(b), profilage) : GO sous conditions, pas de production avant clôture des 3 écarts bloquants.",
    }),
    emit({ type: "dossier.ready", dossier }),
    output("coordinator", dossier.executiveSummary[0]),
    log("Dossier de décision prêt : l'humain valide au lieu de rédiger.", "coordinator"),
    notify(
      `Dossier prêt pour le comité : GO sous conditions, haut risque, ${dossier.conditions.length} conditions, ${
        dossier.gaps.filter((g) => g.severity === "bloquant").length
      } écarts bloquants.`,
    ),
    wait(1_200),
  ];
};

const investigation = (
  iteration: number,
  agent: "cloud" | "privacy",
  question: string,
  registry: ReplayStep,
  text: string,
  headline: string,
): ReplayStep[] => [
  emit({ type: "deepdive.question", iteration, question, investigator: agent }),
  emit({ type: "handoff", from: "coordinator", to: agent, kind: "brief", label: question.length > 110 ? `${question.slice(0, 109)}…` : question }),
  status(agent, "working", `Approfondissement n° ${iteration}`),
  usage(12, 2),
  wait(2_200),
  registry,
  wait(3_200),
  stream(agent, `${deepDiveSeparator(iteration)}${text}`),
  output(agent),
  emit({ type: "handoff", from: agent, to: "coordinator", kind: "report", label: headline }),
  status(agent, "done"),
];

const deepDivePhase: ReplayStep[] = [
  status("coordinator", "working", "Cherche l'hypothèse la plus risquée"),
  tool("coordinator", "Se demande : quelle est l'hypothèse la plus risquée de ce dossier ?"),
  usage(20, 2),
  wait(3_400),
  notify("Approfondissement n° 1 confié à l'Architecte Cloud : la région UE sera-t-elle contractualisée avant le T2 2027 ?"),
  ...investigation(
    1,
    "cloud",
    DEEPDIVE_1_QUESTION,
    mcp(
      "cloud",
      "registre_fournisseurs",
      'organisation="Banque Hexagone", fournisseur="fournisseur LLM"',
      "RI-0042 : avenant région UE en négociation, aucune date de signature ; sortie absente",
    ),
    DEEPDIVE_1_TEXT,
    "Région UE sans date au registre : jalon semaine 10 et repli prêt",
  ),
  tool("coordinator", "Décide : approfondir encore ou s'arrêter"),
  usage(10, 1),
  wait(2_400),
  emit({ type: "deepdive.answer", iteration: 1, answer: DEEPDIVE_1_ANSWER, stop: false }),
  ...investigation(
    2,
    "privacy",
    DEEPDIVE_2_QUESTION,
    mcp(
      "privacy",
      "rechercher_precedents",
      'organisation="Banque Hexagone", requete="catégories DSP2 sensibles"',
      "CIA-2025-06 Score d'appétence : catégories santé, dons et jeux d'argent exclues sur demande du DPO",
    ),
    DEEPDIVE_2_TEXT,
    "Neutralisation insuffisante seule : proxys à retirer, tests d'effet indirect",
  ),
  tool("coordinator", "Décide : approfondir encore ou s'arrêter"),
  usage(10, 1),
  wait(2_200),
  emit({ type: "deepdive.answer", iteration: 2, answer: DEEPDIVE_2_ANSWER, stop: true }),
  log("Le coordinateur s'arrête : les hypothèses restantes sont couvertes par les conditions du dossier.", "coordinator"),
  emit({ type: "dossier.appendix", deepDives: CREDITSENSE_DEEP_DIVES }),
  wait(800),
];

const memoryPhase = (ctx: ReplayContext): ReplayStep[] => {
  const hadOrg = organisationMemory(ctx).length > 0;
  const hadCabinet = cabinetMemory(ctx).length > 0;
  return [
    status("coordinator", "working", "Met à jour la mémoire"),
    log("Le curateur de mémoire extrait les faits durables (organisation) et les leçons transverses (cabinet).", "coordinator"),
    tool("coordinator", "Met à jour la mémoire (organisation + cabinet)"),
    usage(10, 3),
    wait(1_800),
    memoryTool("view", MEMORY_ROOT),
    wait(1_000),
    memoryTool(hadOrg ? "str_replace" : "create", ORG_FILE),
    wait(900),
    ...(hadOrg ? [] : [memoryTool("str_replace", ORG_FILE), wait(800)]),
    memoryTool(hadCabinet ? "str_replace" : "create", CABINET_FILE),
    wait(1_000),
    emit({ type: "memory.learned", items: CREDITSENSE_MEMORY }),
    log(
      `L'équipe retient ${ORG_FACTS} faits pour ${ORGANISATION} et ${CABINET_LESSONS} leçons pour le cabinet.`,
      "coordinator",
    ),
    status("coordinator", "done"),
    notify(
      `${ctx.options.deepDive ? "Approfondissements clos ; m" : "M"}émoire mise à jour : ${ORG_FACTS} faits Banque Hexagone, ${CABINET_LESSONS} leçons cabinet.`,
    ),
    wait(500),
  ];
};

export const CREDITSENSE_RECORDING: Recording = {
  caseId: "creditsense",
  totals: { inputTokens: 240_000, outputTokens: 30_000 },
  steps: [
    status("coordinator", "working", "Ouvre la mémoire"),
    tool("coordinator", "Consulte sa mémoire (organisation + cabinet)"),
    recall("Mémoire de l'organisation : les spécialistes partent des faits déjà établis sur la banque."),
    when(art22Lesson, [
      log("Leçon du cabinet transmise à l'Expert·e RGPD : score suivi à plus de 90 % → instruire l'article 22.", "coordinator"),
    ]),
    log("Le coordinateur ouvre le dossier CreditSense.", "coordinator"),
    status("coordinator", "working", "Lit la fiche projet"),
    tool("coordinator", "Consulte la skill méthode de clearance"),
    usage(10, 1),
    wait(2_600),
    tool("coordinator", "Lit la fiche projet CreditSense"),
    wait(3_000),
    stream("coordinator", COORDINATOR_READING),
    usage(0, 2),
    wait(1_000),
    dynamic((ctx) => [
      emit({
        type: "coordinator.plan",
        summary: PLAN_SUMMARY,
        briefs: [
          { agent: "aiact", brief: BRIEFS.aiact },
          {
            agent: "privacy",
            brief: art22Lesson(ctx)
              ? `${BRIEFS.privacy} Leçon du cabinet : au-delà de 90 % de suivi, instruire l'article 22 d'emblée.`
              : BRIEFS.privacy,
          },
          { agent: "security", brief: BRIEFS.security },
          { agent: "cloud", brief: BRIEFS.cloud },
        ],
      }),
    ]),
    log("Le coordinateur envoie les 4 briefs dans un seul message : les spécialistes travaillent en parallèle.", "coordinator"),
    ...fanOut(),
    notify("Plan envoyé : 4 briefs partis en un seul message (AI Act, RGPD, Cyber, Cloud)."),
    status("coordinator", "waiting", "Attend les rapports"),
    wait(600),

    // Specialists in parallel ---------------------------------------------------------------
    parallel(aiactTrack, privacyTrack, securityTrack, cloudTrack),

    // Auditor, revisions, escalation ----------------------------------------------------------
    dynamic((ctx) => auditorPhase(art22Lesson(ctx))),
    dynamic((ctx) => revisionPhase(art22Lesson(ctx), ctx.options.escalation)),

    // Vote (S9) ---------------------------------------------------------------------------------
    when((ctx) => ctx.options.vote, votePhase),

    // Synthesis (S1) ------------------------------------------------------------------------------
    dynamic(synthesisPhase),

    // Deep dives (S10) ----------------------------------------------------------------------------
    when((ctx) => ctx.options.deepDive, deepDivePhase),

    // Memory (S3) ---------------------------------------------------------------------------------
    dynamic(memoryPhase),
  ],
};
