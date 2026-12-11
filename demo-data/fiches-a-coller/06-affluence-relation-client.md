# Fiche projet IA — Prévision d'affluence du centre de relation client

**Organisation :** Banque Hexagone (banque de détail, 2,1 M de clients particuliers, France)
**Porteur :** Direction de la relation client — sponsor : Responsable du centre de relation client (Lille)
**Équipe de réalisation :** Direction Data & IA (2 data scientists)
**Statut :** prototype validé, mise en production visée en février 2027
**Demande au comité IA :** feu vert pour la production

## Objectif
Prévoir, par tranche de 30 minutes, le volume d'appels et de messages du centre de relation client à 4 semaines,
pour construire les plannings des 180 téléconseillers.

## Fonctionnement
1. Le modèle prévoit les volumes à partir de l'historique agrégé (nombre d'appels par tranche horaire), du calendrier
   (jours fériés, vacances scolaires, dates de prélèvement) et des campagnes marketing prévues.
2. Le responsable planning ajuste la prévision et construit les plannings dans l'outil existant.
3. Le modèle ne produit **aucune évaluation des téléconseillers** et n'est pas utilisé pour leur attribuer des tâches.

## Données utilisées
- Volumes agrégés d'appels et de messages par tranche de 30 minutes (3 ans) — aucune donnée personnelle.
- Calendrier et plan des campagnes marketing.

## Architecture
- Modèle de séries temporelles, datacenter de la banque (Paris). Aucun fournisseur externe d'IA.

## Gouvernance
- Le CSE a été informé du projet de nouvel outil de planification.
