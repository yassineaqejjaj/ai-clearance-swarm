> Données **fictives** de démonstration. Fichier généré par `scripts/export-demo-data.ts` : ne pas éditer à la main, modifier la source indiquée.
> Source : `lib/mcp/registry.ts`.

# Précédents du cabinet (anonymisés, tous clients)

Outil MCP : `rechercher_precedents`.

| ID | Client | Année | Projet | Qualification | Issue | Leçon |
|---|---|---|---|---|---|---|
| PREC-C-01 | Assureur mutualiste (fictif) | 2025 | Modèle de tarification de l'assurance santé individuelle | Haut risque, annexe III 5(c) ; assureur fournisseur et déployeur. | GO sous conditions : FRIA (art. 27), tests de biais par tranche d'âge, revue humaine des refus. | Le point 5(c) vise la tarification et l'évaluation des risques en assurance vie et santé : FRIA requise. |
| PREC-C-02 | Établissement de crédit en ligne (fictif) | 2025 | Seuil de refus automatique appliqué au score d'un bureau de crédit externe | Haut risque, annexe III 5(b) ; établissement déployeur (fournisseur = bureau externe). | NO-GO initial, puis GO sous conditions après revue humaine de tous les refus. | Le refus automatique par seuil est une décision fondée exclusivement sur un traitement automatisé (RGPD art. 22(1)) ; selon CJUE C-634/21 SCHUFA (7 déc. 2023), l'établissement du score par le bureau peut lui-même en constituer une lorsque le prêteur s'y fonde de manière déterminante. |
| PREC-C-03 | Banque régionale (fictive) | 2026 | Score de crédit interne « indicatif », suivi par les conseillers à 92 % | Haut risque, annexe III 5(b) ; dérogation art. 6(3) écartée (profilage) ; banque fournisseur et déployeur. | GO sous conditions ; pilote en mode fantôme dans une agence après AIPD (avis du DPO) et FRIA ; tout pilote avec effet sur les clients attend l'évaluation de conformité ou un plan d'essai en conditions réelles (AI Act art. 60, à vérifier). | Quand les conseillers suivent un score à plus de 90 %, instruire l'art. 22 RGPD et l'art. 14 AI Act. |
| PREC-C-04 | Société de financement automobile (fictive) | 2026 | Explications de décisions générées par un LLM américain via API | LLM intégré au système à haut risque ; transferts hors UE (RGPD chapitre V) ; prestataire TIC tiers (DORA art. 28-30). | GO sous conditions : avenant région UE, clauses art. 30 et stratégie de sortie avant production. | Un LLM d'explication n'est pas un accessoire : il entre dans le périmètre du système et du registre DORA. |
