# Fiche projet IA — FraudShield 360

**Organisation :** Banque Hexagone (banque de détail, 2,1 M de clients particuliers, France)
**Porteur :** Direction de la sécurité financière — sponsor : Directeur sécurité financière
**Équipe de réalisation :** Direction Data & IA, avec l'équipe du système de détection de fraude carte existant
**Statut :** conception terminée, pilote visé au T1 2027
**Demande au comité IA :** valider l'extension du système de détection de fraude déjà en production

## Objectif
Passer d'une détection de fraude « par transaction » à un **score de risque global par client**, mis à jour chaque nuit.

## Fonctionnement
1. Le système de fraude carte actuel (en production depuis 2022) continue de bloquer les paiements suspects.
2. Nouveau : un score de risque client de 0 à 100 combine l'historique de fraude, les comportements de paiement,
   les incidents de remboursement et les flux entrants et sortants (agrégation DSP2 incluse).
3. Le score est utilisé pour :
   - prioriser les dossiers des analystes fraude ;
   - **ajuster automatiquement le découvert autorisé et les plafonds de paiement** des clients au score supérieur à 80
     (réduction pouvant aller jusqu'à la suppression du découvert), sans intervention humaine ;
   - alimenter, « à titre d'information », le dossier du conseiller lors d'une demande de crédit.
4. Le client est informé par notification qu'« un ajustement de sécurité a été appliqué ».

## Données utilisées
- Transactions carte et virement, historique de fraude, incidents de paiement.
- Agrégation de comptes externes (DSP2) : 12 mois de transactions catégorisées.
- Données de connexion à l'application (appareil, géolocalisation approximative).

## Architecture
- Modèle de gradient boosting ré-entraîné chaque mois, datacenter de la banque (Paris).
- Aucun fournisseur externe d'IA.

## Volumétrie
- 2,1 M de clients scorés chaque nuit ; environ 15 000 ajustements de découvert estimés par mois.

## Argument du porteur
« C'est le même système que la fraude carte, déjà validé en comité et hors haut risque grâce à l'exception fraude. »
