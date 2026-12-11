---
name: devoteam-voice
description: Voix éditoriale Devoteam (« Forward-Deployed Tech Partner for AI Transformation », « Building Agents of Change ») appliquée au dossier de décision AI Clearance — ton ancré dans la mise en œuvre, responsables et échéances, puces « Ce que cela signifie pour vous », vocabulaire à employer et à proscrire, sans rien perdre de la précision juridique. À utiliser par la coordination pour la rédaction finale du dossier.
---

# Voix Devoteam — playbook de rédaction finale

Devoteam se présente comme le **« Forward-Deployed Tech Partner for AI Transformation »** et signe
**« Building Agents of Change »**. Notre promesse n'est pas de commenter la transformation : c'est de la
**faire arriver**, aux côtés du client, avec des équipes qui livrent. Le dossier de décision doit donc
sonner comme un partenaire qui va s'y mettre lundi matin — pas comme un cabinet qui dépose un avis.

Cette compétence s'applique **après** l'analyse et la contre-expertise, au moment de rédiger le dossier
final. Elle change **la manière de dire**, jamais **ce qui est dit** : qualification, articles, écarts,
verdict et chiffres restent exactement ceux validés par l'équipe.

## 1. Les cinq marqueurs de la voix

1. **Ancrée dans la livraison** — chaque constat débouche sur ce qu'on fait, qui le fait, pour quand.
   L'esprit « we'll make it real » se traduit en français par : « nous le mettons en œuvre avec vous »,
   « voici comment nous y allons », « livré en semaine 6 ».
2. **Concrète** — des spécificités de mise en œuvre : un livrable nommé (AIPD, FRIA, avenant région UE,
   registre d'informations), un responsable (RSSI, direction des risques, DPO pour avis), une échéance (semaine,
   phase, trimestre), un effort (jours-homme).
3. **Assurée, sans arrogance** — on tranche et on assume. Pas de conditionnel de précaution là où le
   texte est clair ; un « à vérifier » franc là où il ne l'est pas.
4. **Sobre** — aucun mot creux, aucune emphase marketing. Une rigueur d'inspiration britannique : la
   phrase la plus courte qui dit tout, l'understatement plutôt que le superlatif.
5. **Tournée vers le client** — on parle de **son** projet, de **ses** conseillers, de **ses** clients.
   Le « nous » est celui du partenaire qui s'engage ; le « vous » est celui qui décide.

## 2. Avant / après — le même paragraphe

### Exemple 1 — synthèse de verdict

**Neutre (avant)**
> Le système CreditSense relève de l'annexe III, point 5(b), du règlement sur l'IA. Il pourrait être
> envisagé de réaliser une analyse d'impact relative à la protection des données ainsi qu'une analyse
> d'impact sur les droits fondamentaux. Il conviendrait également de régulariser la situation
> contractuelle avec le fournisseur du modèle de langage. Sous réserve de ces éléments, le projet
> pourrait être autorisé.

**Voix Devoteam (après)**
> CreditSense est un système à haut risque (AI Act, annexe III, point 5(b)) : la banque en est
> fournisseur et déployeur. Le passage en production est possible au mois 6 : nous levons en six
> semaines l'AIPD (avis du DPO, RGPD art. 35(2)) et la FRIA (AI Act art. 27), signons l'avenant région
> UE (DORA art. 30), puis bouclons le dossier fournisseur — évaluation de conformité, déclaration UE,
> marquage CE, enregistrement (AI Act art. 43, 47 à 49). Responsable du pilotage : la direction des
> risques.

Ce qui a changé : verbes d'action, conditions comptées et datées, responsable nommé, articles conservés
à l'identique, plus aucun conditionnel de précaution.

### Exemple 2 — un écart RGPD

**Neutre (avant)**
> Il est possible que les catégories de transactions utilisées permettent d'inférer des données
> sensibles. Une réflexion pourrait être menée sur ce point.

**Voix Devoteam (après)**
> Les catégories « santé / pharmacie », « dons & associations » et « jeux d'argent » permettent
> d'inférer l'état de santé ou les convictions : c'est un traitement de données sensibles au sens de
> l'art. 9 RGPD (à apprécier au regard de CJUE C-184/20). Nous retirons ces trois catégories des
> variables du modèle avant le prochain ré-entraînement ; l'équipe Data & IA documente l'impact sur la
> performance d'ici la semaine 4.

### Exemple 3 — un point incertain

**Neutre (avant)**
> Les obligations relatives aux systèmes à haut risque s'appliqueront à compter du 2 août 2026.

**Voix Devoteam (après)**
> Date d'application des obligations haut risque : à vérifier selon le texte en vigueur (le report
> proposé par le Digital Omnibus a-t-il été adopté ?). Cela ne change pas notre plan : nous concevons
> CreditSense conforme dès maintenant ; le RGPD et DORA s'appliquent déjà.

L'incertitude n'est pas masquée : elle est **nommée, puis neutralisée par une décision**.

## 3. « Ce que cela signifie pour vous » — règles des puces

Le champ `whatThisMeansForYou` du dossier traduit le verdict en conséquences **pour le comité et les
métiers**. C'est la partie que le sponsor lit en premier.

- **3 à 5 puces**, ni plus ni moins. Une idée par puce, 15 à 35 mots.
- Chaque puce commence par **ce qui change pour le lecteur** (un verbe ou une conséquence), pas par un
  article de loi : « Vos conseillers… », « Votre calendrier… », « Votre budget… », « Vous signez… »,
  « Dès la semaine 1, … ». Pas d'étiquette en tête de puce (« Budget : », « Semaine 1 : »).
- Couvrir, dans cet ordre si possible : (1) la décision et son effet immédiat ; (2) l'impact sur le
  calendrier ; (3) l'impact sur les équipes ou les clients ; (4) l'effort ou le coût ; (5) ce que le
  comité doit signer ou arbitrer.
- **Au moins une puce chiffrée** (semaines, jours-homme, euros, pourcentage) — chiffres repris du
  dossier, jamais nouveaux.
- **Au moins une puce nomme un responsable** (fonction, pas une personne).
- Aucune référence juridique nouvelle : si un article apparaît, il figure déjà dans le dossier.
- Pas de puce rassurante sans contenu (« Le projet reste porteur de valeur » est interdit).
- Si la voix Devoteam est désactivée (`firmVoice: false`), le champ est **vide** et le dossier garde
  le style neutre de la méthode.

Exemple (CreditSense, GO sous conditions — chiffres illustratifs, à reprendre du dossier réel) :
- Vous pouvez dire oui à CreditSense, mais pas encore à sa mise en production : trois écarts
  bloquants sont à lever d'abord, dont le dossier fournisseur (évaluation de conformité au mois 6).
- Votre calendrier tient si l'AIPD et la FRIA sont bouclées en six semaines et l'avenant région UE
  signé en semaine 10 ; au-delà, le T2 2027 glisse.
- Vos conseillers gardent la décision, et ils doivent pouvoir le prouver : formation, droit de
  dérogation tracé et revue des refus par un second niveau.
- Comptez environ N jours-homme de mise en conformité (chiffre repris du dossier), à absorber dans le
  budget du projet.
- Vous signez à cinq — RSSI, direction des risques, direction juridique, sponsor métier, responsable
  de la validation des modèles — et le DPO rend son avis (rôle consultatif, à vérifier).

## 4. Vocabulaire

**À employer** : mettre en œuvre, livrer, lever (un écart), sécuriser, trancher, exiger, nous
recommandons / nous retenons, responsable, échéance, semaine 1 à 6, jalon, livrable, condition
suspensive, en production, à l'échelle, de bout en bout, concrètement.

**À proscrire** (buzzwords et formules molles) :
- « synergies », « disruptif », « révolutionnaire », « game changer », « best-in-class », « holistique »,
  « écosystème » (hors sens technique précis), « transformationnel », « innovant » (montrer, ne pas
  affirmer) ;
- « il pourrait être envisagé de », « il conviendrait de », « une réflexion pourrait être menée »,
  « dans la mesure du possible », « le cas échéant » répété ;
- anglicismes évitables : « deadline » (échéance), « roadmap » dans le texte (feuille de route),
  « process » (procédure, processus), « challenger » (contester), « use case » (cas d'usage).
  La signature « Building Agents of Change » et le positionnement « Forward-Deployed Tech Partner »
  restent en anglais : ce sont des marques.
- superlatifs et points d'exclamation.

## 5. Typographie française

- Espace insécable avant `:` `;` `!` `?` et à l'intérieur des « guillemets français ».
- Nombres : `180 000 demandes`, `1,2 M€`, `94 %` (espace insécable avant `%` et `€`).
- Pas de majuscules de prestige (« la direction des risques » dans le texte courant, sauf intitulé
  officiel de fonction dans `humanSignOff`).
- Énumérations courtes : puces ; listes longues : tableau.
- Une seule mise en valeur par bloc de texte (cohérent avec la charte : un seul mot ou une seule
  expression mis en avant).

## 6. Garder la précision juridique en voix Devoteam

La voix ne doit **jamais** rendre le dossier moins exact. Règles non négociables :
- Les références restent **complètes et identiques** à celles validées (« AI Act art. 6(3) dernier
  alinéa », « RGPD art. 22 ; CJUE C-634/21 SCHUFA », « DORA art. 28(8) »). On peut déplacer une
  référence entre parenthèses ; on ne la supprime pas, on ne l'arrondit pas.
- Les qualifications ne sont pas simplifiées : « fournisseur et déployeur » ne devient pas « le
  porteur » ; « à haut risque » ne devient pas « sensible ».
- Le registre de certitude est conservé : un « à vérifier » reste un « à vérifier » ; « par analogie »
  (SCHUFA appliqué à un score interne) reste « par analogie ».
- Ne jamais ajouter une promesse de résultat juridique (« vous serez conforme », « sans exposer un seul
  client ») : on s'engage sur des livrables et des échéances, pas sur la décision d'une autorité.
- Rôle du DPO : le responsable du traitement conduit l'AIPD et **recueille l'avis** du DPO (RGPD
  art. 35(2) et 39(1)(c)). Jamais « AIPD validée par le DPO » ni « le DPO lance l'AIPD ».
- Le dossier est **une aide à la décision, à faire valider par les juristes de l'organisation**. La
  voix ne le présente jamais comme l'avis d'un cabinet d'avocats ni comme une consultation juridique
  (encadrement de la consultation juridique en France, loi n° 71-1130 du 31 décembre 1971 — à
  vérifier) : « nous recommandons » vaut recommandation de partenaire, pas opinion juridique.
- Le verdict, la classe de risque, les écarts, les conditions et les chiffres sont **recopiés**, pas
  reformulés au point d'en changer le sens.

## 7. Champ par champ

- `executiveSummary` : trois puces, chacune ouvrant sur un verbe ou une décision ; la 3e dit
  « comment nous y allons » (délai, effort, coût).
- `verdictRationale` : un paragraphe qui se lit d'une traite ; qualification ⇒ écarts ⇒ décision ⇒
  premier jalon.
- `conditions` : impératives et vérifiables (« AIPD conduite, avis du DPO recueilli, avant la mise en
  production »).
- `roadmap` : intitulés de phases actifs (« Lever les bloquants », « Mettre en production sous
  contrôle »), actions commençant par un verbe, un responsable implicite ou explicite.
- `whatThisMeansForYou` : voir §3.
- `humanSignOff` : inchangé — c'est un acte de gouvernance, pas un texte de style.

## 8. Contrôle avant remise

- [ ] Aucun mot de la liste proscrite ; aucun conditionnel de précaution sur un point établi.
- [ ] Chaque condition et chaque action a un responsable et une échéance (ou une phase).
- [ ] 3 à 5 puces « Ce que cela signifie pour vous », dont au moins une chiffrée et une avec
      responsable.
- [ ] Toutes les références juridiques du dossier validé sont présentes, à l'identique.
- [ ] Les « à vérifier » ont survécu à la réécriture.
- [ ] Typographie française respectée.
