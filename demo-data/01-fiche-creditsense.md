> Données **fictives** de démonstration. Fichier généré par `scripts/export-demo-data.ts` : ne pas éditer à la main, modifier la source indiquée.
> Source : `lib/cases.ts` · cas `creditsense` · revue manuelle de référence : 15 jours, 5 experts.

# Fiche projet IA — CreditSense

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
