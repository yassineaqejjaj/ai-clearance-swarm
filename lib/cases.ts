/**
 * Demo cases. Everything here is FICTITIOUS: Banque Hexagone does not exist and no client
 * data (C2/C3) is used. The sheets are written like the real intake forms an AI governance
 * committee receives, including the ambiguities a good review must catch.
 */

export interface ClearanceCase {
  id: string;
  /** Project name as shown on stage. */
  title: string;
  organisation: string;
  /** One-line pitch for the case picker. */
  tagline: string;
  /** How long the manual review usually takes (for the "time saved" counter). */
  manualReviewDays: number;
  /** Number of experts usually mobilised. */
  manualExperts: number;
  /** The project sheet given to the swarm (markdown). */
  sheet: string;
}

export const ORGANISATION = "Banque Hexagone (fictive)";

const CREDITSENSE = `# Fiche projet IA — CreditSense

**Organisation :** Banque Hexagone (banque de détail, 2,1 M de clients particuliers, France)
**Porteur :** Direction Crédit aux particuliers — sponsor : Directrice des risques de crédit
**Équipe de réalisation :** Direction Data & IA (équipe interne de 9 data scientists)
**Statut :** prototype validé, mise en production visée au T2 2027
**Demande au comité IA :** feu vert pour passer en production

## Objectif
Accélérer l'instruction des demandes de crédit à la consommation (prêts personnels de 3 000 € à 50 000 €)
en fournissant au conseiller un **score de solvabilité** et une **explication rédigée** de ce score.

## Fonctionnement
1. Le client dépose sa demande en agence ou en ligne.
2. CreditSense calcule un score de 0 à 1 000 (modèle de gradient boosting entraîné en interne
   sur 6 ans d'historique de crédits de la banque).
3. Un grand modèle de langage génère une explication en français du score ("facteurs principaux").
4. Le conseiller voit le score, l'explication et une recommandation : *accorder*, *accorder avec garanties*, *refuser*.
5. **Le score est indicatif : le conseiller garde la main sur la décision.**
   Lors du pilote, les conseillers ont suivi la recommandation dans **94 %** des cas.

## Données utilisées
- Historique bancaire interne (encours, incidents de paiement, épargne).
- Revenus et charges déclarés.
- Âge, situation familiale, code postal, ancienneté professionnelle.
- **Agrégation de comptes (DSP2) :** 12 mois de transactions catégorisées automatiquement
  (ex. « santé / pharmacie », « dons & associations », « jeux d'argent », « loyer »).
- Aucune donnée sensible au sens de l'article 9 du RGPD n'est collectée directement.

## Architecture envisagée
- Modèle de score : cluster Kubernetes dans le datacenter de la banque (Paris).
- Explications : API d'un fournisseur de modèles de fondation (société américaine).
  Une région d'hébergement UE existe chez ce fournisseur mais **n'est pas encore contractualisée**.
- Journalisation : les scores sont conservés 13 mois ; les explications générées ne sont pas conservées.
- Le modèle est ré-entraîné chaque trimestre par l'équipe Data & IA.

## Volumétrie et enjeux
- 180 000 demandes par an, 1 200 conseillers.
- Gain attendu : délai d'instruction ramené de 48 h à 20 min, −15 % de défauts.
- Budget projet : 1,2 M€.

## Gouvernance actuelle
- Validation modèle par la Direction des risques (procédure de validation des modèles internes).
- Le DPO n'a pas encore été consulté.
- Pas d'analyse d'impact réalisée à ce stade.
`;

const COPILOT = `# Fiche projet IA — Copilote Conseiller

**Organisation :** Banque Hexagone (banque de détail, France)
**Porteur :** Direction de la Relation Client — sponsor : Directeur du réseau d'agences
**Équipe de réalisation :** Direction Data & IA + éditeur intégrateur
**Statut :** cadrage terminé, pilote dans 40 agences visé au T1 2027
**Demande au comité IA :** feu vert pour le pilote

## Objectif
Faire gagner du temps aux conseillers clientèle sur les tâches rédactionnelles.

## Fonctionnement
1. Le conseiller pose une question en langage naturel sur les produits, les procédures internes
   ou un contrat client (recherche dans la base documentaire interne — RAG).
2. Le copilote **résume** les contrats et l'historique de la relation client avant un rendez-vous.
3. Le copilote **propose un brouillon** de réponse aux e-mails des clients ; le conseiller relit,
   modifie et envoie lui-même. Aucun envoi automatique.
4. Le copilote n'intervient **jamais** dans l'octroi de crédit, la tarification ou l'évaluation des clients.

## Données utilisées
- Base documentaire interne (fiches produits, procédures) : 12 000 documents.
- Contrats et historique des échanges du client consulté (données personnelles, pas de données de paiement).

## Architecture envisagée
- Même fournisseur de modèles de fondation que CreditSense, **dans sa région UE**.
- Index documentaire dans le cloud privé de la banque.
- Journalisation des requêtes 6 mois pour l'audit.

## Volumétrie et enjeux
- 3 500 conseillers à terme, ~40 000 requêtes / jour.
- Gain attendu : 45 min par conseiller et par jour.
- Budget pilote : 380 k€.

## Gouvernance actuelle
- Comité IA en place.
- Charte d'usage de l'IA générative en cours de rédaction.
`;

export const CASES: ClearanceCase[] = [
  {
    id: "creditsense",
    title: "CreditSense",
    organisation: ORGANISATION,
    tagline: "Score de solvabilité + explication générée par IA pour le crédit à la consommation",
    manualReviewDays: 15,
    manualExperts: 5,
    sheet: CREDITSENSE,
  },
  {
    id: "copilot",
    title: "Copilote Conseiller",
    organisation: ORGANISATION,
    tagline: "Assistant IA générative pour les conseillers : recherche, résumés, brouillons d'e-mails",
    manualReviewDays: 10,
    manualExperts: 4,
    sheet: COPILOT,
  },
];

export const CUSTOM_CASE_ID = "custom";

export function findCase(id: string): ClearanceCase | undefined {
  return CASES.find((c) => c.id === id);
}

/** Limits for a sheet pasted by a user (keeps cost and latency bounded). */
export const CUSTOM_SHEET_MAX_CHARS = 12_000;
