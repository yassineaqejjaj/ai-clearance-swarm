> Données **fictives** de démonstration. Fichier généré par `scripts/export-demo-data.ts` : ne pas éditer à la main, modifier la source indiquée.
> Source : `lib/mcp/registry.ts`.

# Inventaire des systèmes d'IA — Banque Hexagone (fictive)

Outil MCP : `inventaire_ia`.

| ID | Système | Finalité | Qualification | Statut | Responsable | Note |
|---|---|---|---|---|---|---|
| SIA-01 | Détection de fraude carte (temps réel) | Blocage ou mise en attente des paiements carte suspects. | Hors haut risque : exception « détection de fraude » de l'annexe III 5(b) — risque minimal. | En production depuis 2022 (v2 validée en comité CIA-2024-07). | Direction de la sécurité financière |  |
| SIA-02 | Chatbot FAQ client « Hexa » | Réponses aux questions fréquentes sur le site et l'application (aucun conseil personnalisé). | Risque limité : information des personnes qu'elles interagissent avec une IA (AI Act art. 50(1)). | En production depuis 2025 (CIA-2025-01). | Direction de la relation client |  |
| SIA-03 | Priorisation des alertes LCB-FT | Classement des alertes de blanchiment pour les analystes conformité ; chaque alerte est revue par un humain. | Hors annexe III tel que décrit (aucune évaluation de solvabilité) — à confirmer à chaque évolution. | En production depuis 2026 (CIA-2026-02). | Direction de la conformité |  |
| SIA-04 | Score d'appétence produits | Ciblage marketing des offres d'épargne et d'assurance. | Risque minimal (AI Act) ; profilage au sens du RGPD art. 4(4), droit d'opposition art. 21. | En production depuis 2025 (CIA-2025-06). | Direction marketing | Catégories de transactions sensibles exclues des variables sur demande du DPO. |
| SIA-05 | Présélection des CV | Tri automatique des candidatures (logiciel d'un éditeur RH). | Haut risque : annexe III point 4(a) (recrutement). Banque déployeur. | Suspendu (NO-GO, CIA-2025-03). | Direction des ressources humaines |  |
| SIA-06 | Assistant de code GenAI (DSI) | Complétion et revue de code pour les développeurs internes, sans données clients. | Risque minimal ; maîtrise de l'IA (art. 4). | En production depuis 2025 (CIA-2025-09). | DSI |  |
| SIA-07 | Prévision de trésorerie des agences | Prévision des besoins en espèces des agences et automates. | Risque minimal (aucune personne physique évaluée). | En production depuis 2021. | Direction des opérations |  |
| SIA-08 | CreditSense | Score de solvabilité 0-1 000 + explication rédigée par un LLM pour le crédit à la consommation. | Présumé haut risque : annexe III 5(b) — qualification en cours d'instruction. | Prototype ; demande de passage en production soumise au comité IA. | Direction crédit aux particuliers / Direction Data & IA |  |
| SIA-09 | Copilote Conseiller | Recherche documentaire (RAG), résumés et brouillons d'e-mails pour les conseillers. | Non qualifié à ce stade (cadrage terminé). | Pilote visé au T1 2027 (40 agences). | Direction de la relation client |  |
