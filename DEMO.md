# AI Clearance — script de démo (3 minutes)

Cas joués : **CreditSense** puis **Copilote Conseiller**, Banque Hexagone (fictive). Moteur de scène : **replay**
(déterministe, hors ligne). Le live (direct ou managed) se montre en Q&A si le temps et le réseau le permettent.

URL de scène :

```
http://localhost:3000/?case=creditsense&autostart=1&speed=1&engine=replay
```

---

## Le déroulé minuté

### 0:00 — Le problème (25 s)

> « Une banque a **40 projets d'IA** en attente devant son comité de gouvernance. Chaque diagnostic — AI Act,
> RGPD, cyber, cloud — prend **3 semaines et mobilise 5 experts**. Le comité est devenu le goulot de la
> transformation. AI Clearance le fait en **4 minutes**. L'humain **valide** au lieu de **rédiger**. »

Écran : la page d'accueil, fiche CreditSense visible.

### 0:25 — Lancement de CreditSense (15 s)

Cliquer **Lancer l'analyse** (ou la page démarre seule avec `autostart=1`).

> « CreditSense : un score de crédit développé **en interne**, plus une explication rédigée par un LLM américain.
> La fiche dit : *score indicatif, le conseiller garde la main*. Retenez cette phrase. »

### 0:40 — Le fan-out (30 s)

Montrer le plan de l'Associé·e IA de confiance, puis les 4 colonnes qui s'animent.

> « L'Associé·e lit la fiche et briefe quatre spécialistes **en parallèle** : la juriste AI Act, l'expert RGPD,
> l'expert cyber et DORA, l'architecte cloud. Chacun suit sa **skill**, un playbook métier versionné. »

Pointer au passage :
- les lignes d'outil (« Consulte sa skill… ») ;
- la jauge de verdict : la Juriste AI Act conclut d'abord **risque limité** ;
- l'Expert·e RGPD qui repère les transactions DSP2 « santé / pharmacie », « dons », « jeux d'argent ».

### ~1:10 — La contre-expertise et LE FLIP (40 s)

L'Auditeur·rice entre en scène, les contestations apparaissent, les colonnes visées passent en « contesté ».

> « Et voici le membre de l'équipe que tous les projets redoutent : l'**Auditeur**. Il ne réécrit pas, il
> conteste. Premier point : le système fait du **profilage** — la dérogation de l'article 6(3) ne joue pas.
> Deuxième point : la banque l'a développé elle-même, elle est **fournisseur**, pas seulement déployeur.
> Et les conseillers suivent le score dans **94 %** des cas : dans la logique de l'arrêt **SCHUFA**, c'est de fait
> une décision automatisée. »

La juriste révise : la jauge bascule.

> « Regardez la jauge : **risque limité → HAUT RISQUE**, Annexe III point 5 b. C'est exactement l'erreur qui
> coûte cher en production — et elle a été attrapée en une minute, par l'équipe elle-même. »

Pause d'une seconde sur la jauge. C'est le moment fort.

### 1:50 — Le dossier et le Word (25 s)

> « L'Associé·e arbitre et rédige le dossier : **GO sous conditions**. Pas de production avant de fermer trois
> écarts bloquants : le dossier de conformité fournisseur, l'AIPD avec le DPO, la neutralisation des catégories
> sensibles. Et des conditions : FRIA, région UE contractualisée, registre DORA. Feuille de route chiffrée,
> signataires nommés. »

Cliquer **Télécharger le dossier Word**, ouvrir le fichier (pré-téléchargé si besoin), montrer la couverture et
le tableau des écarts.

> « Un document que le comité peut relire, corriger et signer. »

### 2:15 — « Projet suivant » : le Copilote, avec mémoire (30 s)

Cliquer **Projet suivant** → Copilote Conseiller. Montrer le panneau **Mémoire de l'organisation** et l'événement
« mémoire rappelée ».

> « Deuxième projet de la même banque : un copilote pour les conseillers. L'équipe **se souvient** : le fournisseur
> LLM est déjà identifié pour le registre DORA et l'avenant région UE est en cours, le modèle d'AIPD existe, la
> gouvernance est connue. Elle ne refait pas le travail. »

Le verdict tombe : **GO**, risque minimal, conditions légères (cloisonnement du RAG testé contre l'injection, charte
d'usage : finalité, conservation des journaux ; formation art. 4).

> « Pas haut risque : le copilote n'intervient ni dans le crédit ni dans l'évaluation, et c'est le conseiller qui
> envoie. L'auditeur valide, avec une seule remarque mineure — il sait aussi dire oui. »

### 2:45 — Clôture (15 s)

> « **40 projets × 3 semaines × 5 experts**, contre quelques minutes par dossier. Les experts ne disparaissent pas :
> ils **valident au lieu de rédiger**. AI Clearance, une équipe d'agents Claude au service de votre comité IA. »

Laisser à l'écran le compteur de temps gagné et le dossier.

---

## Checklist de répétition

**La veille**

- [ ] `npm install && npm run build` passent ; `npm run dev` (ou l'URL Vercel) répond.
- [ ] Jouer le scénario complet au moins 3 fois avec l'URL de scène ; chronométrer. Si le replay déborde du créneau,
      passer à `speed=1.5` (la cadence reste crédible jusqu'à 2).
- [ ] Vérifier que **Projet suivant** envoie bien la mémoire (le Copilote affiche « mémoire rappelée »).
- [ ] Pour rejouer « à froid », vider la mémoire de l'organisation (bouton dédié ou stockage du navigateur) avant
      CreditSense — sinon CreditSense démarre déjà avec des souvenirs.
- [ ] **Pré-télécharger le Word** des deux dossiers et les garder ouverts dans un onglet / sur le bureau.
- [ ] **Vidéo de secours** : enregistrer l'écran d'un run complet (CreditSense + Copilote) en 1080p, sur clé USB et
      en local.
- [ ] Si un live est prévu en Q&A : tester `engine=direct` (et `managed`) sur le réseau du lieu, avec le code d'accès.

**Sur place**

- [ ] Zoom du navigateur réglé pour que les 4 colonnes et la jauge tiennent à l'écran (souvent 90 % à 110 % selon le
      projecteur) ; mode plein écran ; notifications coupées ; mode « ne pas déranger ».
- [ ] Onglet de scène préchargé avec `?case=creditsense&autostart=1&speed=1&engine=replay` — ne recharger qu'au top départ.
- [ ] **Secours hors ligne = replay** : il ne demande ni clé ni réseau. En cas de coupure Wi-Fi, servir en local.
- [ ] Si l'application plante : basculer sur la vidéo, continuer la narration sans s'excuser.
- [ ] Ne jamais taper de données réelles à l'écran (pas de fiche client, rien de C2 / C3).

---

## Préparation des questions du jury

**1. Pourquoi plusieurs agents plutôt qu'un seul ?**
Parce que le travail réel est fait par des expertises distinctes qui se contredisent. Chaque spécialiste a un
périmètre, un playbook et un contexte courts et focalisés ; ils travaillent en parallèle ; et surtout un agent
**indépendant** conteste leurs conclusions. C'est cette tension qui a fait basculer CreditSense en haut risque.

**2. Pourquoi pas un seul gros prompt ?**
Un prompt unique s'auto-valide : il ne revient pas sur sa première qualification. Ici l'auditeur a un mandat
inverse (trouver l'erreur), chaque révision est traçable, et le dossier final est une sortie structurée validée
par un JSON Schema. On obtient aussi du parallélisme (latence) et des skills maintenables par des experts métier,
pas par des développeurs.

**3. Quelle fiabilité, notamment juridique ?**
Trois garde-fous : des skills qui interdisent d'inventer un article, un arrêt ou une date (« à vérifier » sinon) ;
une contre-expertise systématique ; et une **validation humaine obligatoire** — le dossier liste les signataires et
porte « Généré par IA — à valider ». Ce n'est pas un avis juridique, c'est un premier jet argumenté qui fait
gagner des semaines aux experts.

**4. Combien coûte un dossier ?**
Quelques centaines de milliers de tokens par dossier (la War Room affiche la consommation et une estimation en
direct). En tarif catalogue, c'est un ordre de grandeur de quelques dollars, à comparer à environ 75 jours-experts (3 semaines × 5 experts).
Leviers : modèles plus légers pour les spécialistes, cache de prompt sur skills et fiche (déjà en place).

**5. Et la confidentialité des données ?**
La clé API reste côté serveur ; le serveur ne stocke ni fiche ni dossier ; la mémoire vit dans le navigateur.
La démo n'utilise que des données fictives. En production : région UE contractualisée, rétention zéro selon
contrat, pseudonymisation en amont, et jamais de données C2 / C3 dans un environnement non qualifié.

**6. Managed Agents ou orchestration directe ?**
Les deux, derrière le même protocole. Le moteur **direct** orchestre en code (contrôle fin, facile à auditer). Le
moteur **managed** délègue la coordination à Claude Managed Agents : coordinateur + roster + skills hébergés,
sessions conservées comme piste d'audit dans la Console, budget plafonné par session. L'UI ne voit pas la différence.

**7. Comment passer à un portefeuille de 40 projets ?**
Le coordinateur Managed Agents est configuré pour lancer des **workflow runs** au-delà de 5 fiches : chaque fiche
est analysée par les spécialistes en parallèle, puis les résultats sont combinés en une revue de portefeuille. La
mémoire d'organisation accélère chaque dossier suivant (registre DORA, modèle d'AIPD, gouvernance déjà établis).

**8. Que se passe-t-il si un agent échoue ?**
Le run continue en mode dégradé : un spécialiste en échec est signalé « à vérifier » dans le dossier, une
contre-expertise en échec laisse la synthèse se faire sur les analyses initiales. Seule l'absence de qualification
AI Act arrête le run. Et sur scène, le replay ne peut pas échouer.

**9. Le calendrier AI Act est incertain : comment le gérez-vous ?**
Le dossier cite les échéances acquises (interdictions depuis février 2025, IA à usage général depuis août 2025) et,
pour le haut risque, rappelle que l'échéance initiale du 2 août 2026 est passée et que la proposition Digital
Omnibus (nov. 2025) proposait un report : il demande de vérifier si ce report a été adopté et publié — à défaut, les
obligations s'appliquent déjà — au lieu d'affirmer une date.

**10. Et après le hackathon ?**
Brancher les sources de l'organisation (registre DORA, registre des traitements, politiques internes) comme outils
des agents ; mémoire d'organisation côté serveur chiffrée et gouvernée ; revue de portefeuille ; flux de validation
avec signature des experts ; extension à d'autres référentiels (ISO/IEC 42001, normes harmonisées à venir).
