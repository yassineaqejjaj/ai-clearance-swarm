# Fiche projet IA — TalentMatch (reprise de la présélection des CV)

**Organisation :** Banque Hexagone (banque de détail, 2,1 M de clients particuliers, France) — 6 800 collaborateurs
**Porteur :** Direction des ressources humaines — sponsor : DRH adjointe, recrutement et mobilité
**Équipe de réalisation :** éditeur RH « RecrutIA SAS » (France), intégration par la DSI
**Statut :** nouvelle version de l'éditeur disponible, déploiement visé en mars 2027
**Demande au comité IA :** lever la suspension décidée en 2025 et déployer la nouvelle version

## Contexte
La présélection automatique des CV a été suspendue par le comité IA en avril 2025. L'éditeur livre une version 3
et affirme que « l'outil n'est plus qu'une aide : c'est toujours le recruteur qui décide ».

## Fonctionnement
1. Le candidat postule sur le site carrières (CV + lettre).
2. TalentMatch extrait les compétences, attribue un **score d'adéquation de 0 à 100** et classe les candidatures.
3. Les candidatures sous 40 sont placées dans un dossier « à revoir plus tard » (non consulté en pratique, faute de temps).
4. **Nouveauté v3 (option) :** analyse des entretiens vidéo différés : transcription, « aisance orale »,
   et un indicateur d'« enthousiasme » calculé à partir des expressions du visage et du ton de la voix.
5. Le recruteur voit le classement et décide qui convoquer.

## Données utilisées
- CV, lettre de motivation, réponses à un questionnaire de pré-qualification.
- Pour l'option vidéo : enregistrement vidéo et audio de l'entretien.
- Modèle entraîné par l'éditeur sur les recrutements de ses clients (aucun détail fourni), puis ajusté sur
  les 3 dernières années de recrutements de la banque (qui a recruté qui, et qui a validé sa période d'essai).

## Documentation de l'éditeur
- Fiche produit commerciale et attestation de « conformité RGPD » auto-déclarée.
- Documentation technique : « disponible sur demande, sous NDA ». Pas de rapport de tests de biais.

## Volumétrie
- 45 000 candidatures par an, 1 200 recrutements.
- 25 recruteurs utilisateurs.

## Gouvernance
- Le CSE n'a pas été informé du projet à ce stade.
- Hébergement : cloud de l'éditeur, région France.
