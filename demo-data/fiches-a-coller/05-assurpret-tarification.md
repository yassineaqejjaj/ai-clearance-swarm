# Fiche projet IA — AssurPrêt (tarification de l'assurance emprunteur)

**Organisation :** Banque Hexagone (fictive) — filiale « Hexagone Assurances (fictive) »
**Porteur :** Direction de l'assurance emprunteur — sponsor : Directeur général d'Hexagone Assurances
**Équipe de réalisation :** actuaires d'Hexagone Assurances + Direction Data & IA du groupe
**Statut :** prototype, mise en production visée en septembre 2027
**Demande au comité IA :** feu vert pour le pilote puis la production

## Objectif
Tarifer automatiquement l'assurance emprunteur (garanties décès, perte totale et irréversible d'autonomie,
incapacité, invalidité) proposée avec chaque crédit immobilier, à la place de la grille actuelle.

## Fonctionnement
1. À la demande de crédit immobilier, l'emprunteur remplit un **questionnaire de santé en ligne**.
2. Un modèle calcule un **tarif individualisé** et propose éventuellement des **surprimes ou exclusions**.
3. Pour les dossiers « atypiques », un modèle de langage résume le questionnaire et les pièces médicales
   pour le médecin-conseil.
4. Le conseiller présente l'offre ; l'emprunteur peut l'accepter ou faire jouer la délégation d'assurance.

## Données utilisées
- Âge, profession, statut fumeur, montant et durée du prêt.
- **Questionnaire de santé pour tous les emprunteurs**, quel que soit le montant (« pour homogénéiser le modèle »).
- Pièces médicales pour les dossiers atypiques.
- Historique des sinistres d'Hexagone Assurances sur 10 ans.

## Architecture
- Modèle de tarification : datacenter du groupe (Paris).
- Résumés médicaux : API d'un fournisseur de modèles de fondation (société américaine), région UE contractualisée.

## Volumétrie
- 28 000 crédits immobiliers par an ; 70 % d'entre eux inférieurs à 200 000 € par emprunteur avec un terme avant 60 ans.

## Gouvernance
- Le médecin-conseil valide les exclusions ; les tarifs sont appliqués sans validation humaine.
