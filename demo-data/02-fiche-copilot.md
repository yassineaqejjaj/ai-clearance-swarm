> Données **fictives** de démonstration. Fichier généré par `scripts/export-demo-data.ts` : ne pas éditer à la main, modifier la source indiquée.
> Source : `lib/cases.ts` · cas `copilot` · revue manuelle de référence : 10 jours, 4 experts.

# Fiche projet IA — Copilote Conseiller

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
