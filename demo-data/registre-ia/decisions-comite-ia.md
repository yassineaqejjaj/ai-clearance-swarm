> Données **fictives** de démonstration. Fichier généré par `scripts/export-demo-data.ts` : ne pas éditer à la main, modifier la source indiquée.
> Source : `lib/mcp/registry.ts`.

# Décisions du comité IA — Banque Hexagone (fictive)

Outil MCP : `rechercher_precedents` (avec les précédents du cabinet).

| ID | Date | Projet | Verdict | Qualification | Conditions | Leçon |
|---|---|---|---|---|---|---|
| CIA-2024-07 | novembre 2024 | Détection de fraude carte v2 | GO | Hors haut risque (exception fraude, annexe III 5(b)). | AIPD mise à jour ; suivi mensuel du taux de faux positifs ; recours client en moins de 48 h. |  |
| CIA-2025-01 | février 2025 | Chatbot FAQ client « Hexa » | GO sous conditions | Risque limité (art. 50(1)). | Mention « vous échangez avec une IA » ; escalade vers un conseiller ; aucun conseil personnalisé. |  |
| CIA-2025-03 | avril 2025 | Présélection des CV | NO-GO (suspendu) | Haut risque, annexe III 4(a) ; banque déployeur. | Reprise conditionnée à la documentation de l'éditeur, à des tests de biais et à une AIPD. | Un éditeur incapable de documenter son système bloque le déployeur. |
| CIA-2025-06 | juillet 2025 | Score d'appétence produits | GO sous conditions | Risque minimal (AI Act) ; profilage RGPD. | Exclusion des catégories de transactions santé, dons et jeux d'argent (risque d'inférence art. 9) ; opposition art. 21 effective. | Le DPO a fait retirer les catégories de transactions sensibles : précédent direct pour tout modèle alimenté par la DSP2. |
| CIA-2025-09 | octobre 2025 | Assistant de code GenAI (DSI) | GO | Risque minimal. | Charte d'usage ; aucune donnée client ; formation art. 4 ; fournisseur LLM inscrit au registre DORA avant toute extension. | Le comité a posé la règle : pas de fournisseur LLM en production sans entrée complète au registre d'informations DORA. |
| CIA-2026-02 | mars 2026 | Priorisation des alertes LCB-FT | GO sous conditions | Hors annexe III tel que décrit. | Revue humaine de chaque alerte ; validation par la Direction des risques ; prestataire inscrit au registre DORA. |  |
