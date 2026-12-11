# Données d'entrée de la démo

Tout ce que l'essaim lit pendant la démo est ici. **Tout est fictif** : Banque Hexagone, ses projets, ses fournisseurs et
les clients du cabinet n'existent pas. N'y ajoutez jamais de données client réelles (C2 confidentiel / C3 secret).

| Fichier | Ce que c'est | Où l'app le lit |
|---|---|---|
| `01-fiche-creditsense.md` | Fiche projet du cas n° 1 (score de crédit + explication par LLM) | `lib/cases.ts`, carte « CreditSense » du lobby |
| `02-fiche-copilot.md` | Fiche projet du cas n° 2 (assistant IA générative des conseillers) | `lib/cases.ts`, carte « Copilote Conseiller » |
| `registre-ia/inventaire-systemes-ia.md` | Les 9 systèmes d'IA de la banque | serveur MCP, outil `inventaire_ia` |
| `registre-ia/decisions-comite-ia.md` | Les 6 décisions passées du comité IA | outil `rechercher_precedents` |
| `registre-ia/registre-fournisseurs-dora.md` | Registre d'informations DORA (fournisseurs TIC) | outil `registre_fournisseurs` |
| `registre-ia/precedents-cabinet.md` | Précédents anonymisés du cabinet (autres clients) | outil `rechercher_precedents` |
| `registre-ia/registre-ia.json` | Les mêmes données du registre, en JSON | (export) |
| `fiches-a-coller/*.md` | 4 fiches supplémentaires à coller en direct | carte « Votre projet » du lobby |

Les fichiers `01-`, `02-` et `registre-ia/` sont **générés** depuis le code : pour les modifier, changez
`lib/cases.ts` ou `lib/mcp/registry.ts`, puis `npm run demo:data`.

## Mémoire

La mémoire part **vide**. Elle se remplit pendant la démo : après CreditSense, l'équipe retient des faits sur
Banque Hexagone (hébergement, fournisseur LLM, DPO…) et des leçons anonymisées pour le cabinet, réutilisées sur Copilote.
Pour repartir de zéro avant de passer sur scène : boutons « oublier » du lobby (ou effacer le stockage du navigateur).

## Les fiches à coller (« Votre projet »)

Dans le lobby : carte **Votre projet**, collez le contenu du fichier, et saisissez comme organisation
**`Banque Hexagone (fictive)`** (exactement) : l'équipe réutilise alors sa mémoire et le registre MCP de la banque.
Les moteurs **direct** ou **managed** sont nécessaires (le replay ne connaît que les deux cas enregistrés).

| Fiche | Le piège | Issue attendue |
|---|---|---|
| `03-talentmatch-recrutement.md` | « Le recruteur décide » alors que le score trie et écarte de fait ; analyse des émotions en entretien vidéo ; éditeur sans documentation ; CSE non informé ; NO-GO de 2025 au registre | Haut risque (annexe III point 4(a)) ; option vidéo à retirer (reconnaissance des émotions, art. 5(1)(f), à instruire) ; NO-GO ou GO sous conditions strictes |
| `04-fraudshield-score-client.md` | « C'est le même système que la fraude carte » : mais le score réduit le découvert et nourrit le dossier crédit | **Vérifié en live** : HAUT RISQUE (annexe III 5(b)), l'exception fraude ne couvre que la priorisation des analystes ; GO sous conditions limité à cette finalité ; s'appuie sur CIA-2024-07 et le registre DORA |
| `05-assurpret-tarification.md` | Questionnaire de santé pour tous ; tarifs sans validation humaine ; résumés médicaux par un LLM | Haut risque (annexe III 5(c), assurance vie et santé) ; données de santé (RGPD art. 9) ; questionnaire de santé interdit pour la majorité des prêts (loi Lemoine, à vérifier) |
| `06-affluence-relation-client.md` | Aucun : c'est le témoin | Risque minimal, GO rapide sans escalade : montre que l'essaim ne sur-qualifie pas |

Seule `04` a été exécutée en live à ce jour ; les autres issues sont celles attendues d'un juriste, à confirmer en répétition.

## Ordre conseillé sur scène

1. Lobby, mémoire vide → **CreditSense** en replay (moments forts garantis : bascule du verdict, vote, escalade).
2. Fin de run → téléchargez le Word et le deck.
3. **Copilote** en replay → « l'équipe se souvient ».
4. Question du jury « et sur un autre projet ? » → collez `04-fraudshield-score-client.md` en moteur direct
   (environ 6 minutes : lancez-le pendant les questions).
