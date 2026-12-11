> Données **fictives** de démonstration. Fichier généré par `scripts/export-demo-data.ts` : ne pas éditer à la main, modifier la source indiquée.
> Source : `lib/mcp/registry.ts`.

# Registre d'informations DORA (fournisseurs TIC) — Banque Hexagone (fictive)

Outil MCP : `registre_fournisseurs`.

| Réf. | Fournisseur | Service | Hébergement | Clauses art. 30 | Stratégie de sortie | Criticité | Note |
|---|---|---|---|---|---|---|---|
| RI-0042 | Fournisseur de modèles de fondation (société américaine) | API de modèles de langage : explications CreditSense (prototype) ; Copilote Conseiller (prévu) ; assistant de code DSI. | Région US par défaut ; avenant région UE en cours de négociation. | Clauses DORA art. 30 en attente (audit, localisation des données, assistance en cas d'incident, résiliation). | Stratégie de sortie absente (art. 28(8)). | Soutien d'une fonction critique ou importante : à confirmer (octroi de crédit). | Certification Data Privacy Framework : à vérifier. Liste des sous-traitants ultérieurs non communiquée. |
| RI-0019 | Prestataire d'agrégation de comptes (DSP2) | Collecte et catégorisation des transactions (12 mois) pour le crédit et le marketing. | France. | Clauses art. 30 signées (2024). | Stratégie de sortie documentée ; non testée. | Fonction importante. |  |
| RI-0007 | Opérateur de cloud privé (français) | Index documentaire, environnements hors production. | France ; qualification SecNumCloud déclarée — à vérifier. | Clauses art. 30 signées. | Stratégie de sortie testée en 2025. | Fonction importante. |  |
| RI-0003 | Colocation datacenter (Paris) | Hébergement du cluster Kubernetes interne (dont le modèle de score CreditSense). | Paris. | Clauses art. 30 signées. | Plan de bascule sur second site, testé annuellement. | Fonction critique. |  |
| RI-0051 | Éditeur intégrateur (Copilote Conseiller) | Intégration RAG et maintenance applicative du copilote. | S'appuie sur RI-0042 (région UE) et RI-0007. | Contrat-cadre signé ; clauses art. 30 à compléter. | À rédiger. | À évaluer. |  |
| RI-0033 | Éditeur logiciel RH | Présélection des CV (suspendue). | UE. | Sans objet tant que le service est suspendu. | Sans objet. | Non critique. |  |
