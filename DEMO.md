# AI Clearance — script de démo (3 minutes)

Cas joués : **CreditSense** puis **Copilote Conseiller**, Banque Hexagone (fictive). Moteur de scène : **replay**
(déterministe, hors ligne). Le live (direct ou managed) se montre en Q&A si le temps et le réseau le permettent.

URL de scène (tous les motifs actifs, cadence ×1,5) :

```
http://localhost:3000/?case=creditsense&speed=1.5&engine=replay
```

Durées mesurées du replay à `speed=1` : CreditSense ≈ 2 min 25, Copilote ≈ 1 min 10 (≈ 215 s au total, plus que le
créneau). À `speed=1.5` : CreditSense ≈ 1 min 35, Copilote ≈ 45 s. La War Room affiche honnêtement la durée
enregistrée et le facteur « ×1,5 » : ne pas le cacher, le dire si on le demande.

## Ce qu'on narre, ce qu'on laisse jouer

| Beat | Traitement | Pourquoi |
|---|---|---|
| Fan-out (S4) | Une phrase + le badge « 4 briefs envoyés en X s » | Montre le parallélisme, pas d'attente |
| Registre MCP (S5), `#comite-ia` (S6) | **Coups d'œil** : les onglets tournent seuls à gauche, on les pointe sans s'arrêter | Crédibilité « branché sur le SI », zéro temps de parole |
| **Le flip** (S2) | **Narré**, pause d'une seconde | Le moment fort |
| **L'escalade** (S8) | **Narrée**, une phrase | Sonnet → Opus seulement quand ça compte |
| **Le vote** (S9) | **Narré**, laisser tomber les 3 bulletins | Le jugement de comité modélisé, visuellement fort |
| Voix Devoteam (S1) | Une demi-phrase en ouvrant le dossier | Le dossier parle comme le cabinet |
| **Finale Word + deck** (S7) | **Narrée**, deux clics | Le livrable que le comité signe |
| Approfondissements (S10) | **Laisser jouer** pendant les téléchargements, une demi-phrase | L'équipe continue seule, bornée |
| Mémoire (S3) | **Coup d'œil** sur « leçons pour le cabinet », puis narrée sur « Projet suivant » | Le gain au deuxième dossier |

---

## Le déroulé minuté

Repères : `t` = temps écoulé dans le run à `speed=1.5` (arrondi).

### 0:00 — Le problème (20 s)

Écran : le lobby, fiche CreditSense visible, mémoire vide.

> « Une banque a **40 projets d'IA** en attente devant son comité de gouvernance. Chaque diagnostic — AI Act,
> RGPD, cyber, cloud — prend **3 semaines et mobilise 5 experts**. AI Clearance le fait en quelques minutes avec une
> équipe d'agents Claude. L'humain **valide** au lieu de **rédiger**. »

### 0:20 — Lancement et fan-out (25 s)

Cliquer **Lancer l'analyse**.

> « CreditSense : un score de crédit développé **en interne**, plus une explication rédigée par un LLM américain.
> La fiche dit : *score indicatif, le conseiller garde la main*. Retenez cette phrase. »

Au plan (t ≈ 6 s), pointer le badge **« 4 briefs envoyés en … s »** :

> « L'Associé·e IA envoie les quatre briefs **dans un seul message** : juriste AI Act, RGPD, cyber-DORA, cloud. Ils
> travaillent **en parallèle**, chacun avec sa skill, et interrogent le registre de la banque par **MCP**. »

Coup d'œil, sans commentaire long : onglet **Registre MCP** — « RI-0042 : avenant région UE en cours, clauses
art. 30 en attente, stratégie de sortie absente ».

### 0:45 — Lecture provisoire (15 s)

t ≈ 23 s : la jauge affiche **risque limité** (Juriste, dérogation art. 6(3)).

> « Première lecture de la juriste : risque limité. Le Messager vient de le poster dans le canal du comité. »

Pointer l'onglet `#comite-ia` une seconde.

### 1:00 — La contre-expertise et LE FLIP (25 s)

L'Auditeur·rice conteste (t ≈ 40 s), les cartes visées passent en « contesté ».

> « L'**Auditeur** ne réécrit pas, il conteste. Le système fait du **profilage** : la dérogation de l'article 6(3)
> ne joue pas. La banque l'a développé elle-même : elle est **fournisseur**. Et les conseillers suivent le score
> dans **94 %** des cas : par analogie avec l'arrêt **SCHUFA**, c'est de fait une décision automatisée. »

t ≈ 49 s : la jauge bascule.

> « **Risque limité → HAUT RISQUE**, Annexe III point 5(b). L'erreur qui coûte cher en production, attrapée par
> l'équipe elle-même. »

Pause d'une seconde sur la jauge.

### 1:10 — L'escalade (10 s)

La carte de l'**Associé·e juridique senior** rejoint la War Room.

> « Haut risque : la qualification **monte** du modèle spécialiste, Sonnet, à un associé senior sur **Opus**, qui
> confirme le double rôle fournisseur / déployeur. On ne paie le modèle le plus fort que là où ça compte. »

### 1:17 — Le vote (15 s)

La carte de vote s'ouvre (t ≈ 57 s) : « Faut-il autoriser un pilote restreint (2 agences, score masqué au
conseiller) avant la levée des écarts bloquants ? »

> « Reste un vrai arbitrage. Trois copies de la juriste votent : **prudente — non**, **équilibrée — nuance**,
> **offensive — oui**. Décision : **pilote en mode fantôme uniquement**, sans effet sur la décision d'aucun client. Elle devient une
> condition du dossier. »

### 1:35 — Le dossier, le Word et le deck (30 s)

t ≈ 67 s : badge « Voix Devoteam appliquée » ; t ≈ 75 s : le dossier s'affiche.

> « Verdict : **GO sous conditions**, rédigé dans la voix Devoteam — *ce que cela signifie pour vous*, qui fait
> quoi, pour quand. Trois écarts bloquants : dossier de conformité fournisseur, AIPD avec le DPO, catégories
> sensibles DSP2. Feuille de route chiffrée, signataires nommés. »

Cliquer **Dossier Word (.docx)** puis **Deck exécutif (.pptx)** ; montrer la couverture du Word et la diapositive 2
du deck (fichiers pré-téléchargés ouverts si l'ordinateur est lent).

> « Un dossier que le comité relit, corrige et signe — et le deck de cinq slides pour le présenter. »

Pendant ce temps, laisser jouer les approfondissements (t ≈ 75 → 91 s) :

> « Et l'équipe n'a pas fini : elle cherche seule **l'hypothèse la plus risquée** de son propre dossier — bornée en
> itérations et en coût. »

### 2:05 — « Projet suivant » : le Copilote, avec mémoire (35 s)

La finale affiche « … · 2 leçons pour le cabinet » (coup d'œil). Cliquer **Projet suivant** → Copilote
Conseiller ; l'événement « mémoire rappelée » apparaît, onglet **Mémoire** à gauche.

> « Deuxième projet de la même banque. L'équipe **se souvient** : fournisseur LLM déjà au registre DORA, avenant
> région UE en cours, AIPD de CreditSense engagée avec le DPO. Et les **leçons du cabinet**, anonymisées, servent à tous nos clients. »

t ≈ 34 s : verdict **GO**, risque minimal.

> « Pas haut risque : le copilote n'intervient ni dans le crédit ni dans l'évaluation, et c'est le conseiller qui
> envoie. L'auditeur valide — il sait aussi dire oui. »

### 2:40 — Clôture (20 s)

> « **40 projets × 3 semaines × 5 experts**, contre quelques minutes par dossier. Les experts ne disparaissent pas :
> ils **valident au lieu de rédiger**. AI Clearance : une équipe d'agents Claude, *Building Agents of Change*. »

Laisser à l'écran le compteur de temps gagné et le dossier.

**Si l'on prend du retard** : à 2:20 sans dossier Copilote, ne pas attendre le GO — passer à la clôture pendant que
le run se termine. Couper d'abord la phrase sur les approfondissements, puis celle sur le registre MCP. Ne jamais
couper le flip, l'escalade, le vote ni la finale.

---

## Checklist de répétition

**La veille**

- [ ] `npm install && npm run build` passent ; `npm run dev` (ou l'URL Vercel) répond.
- [ ] Jouer le scénario complet au moins 3 fois et chronométrer. **Si les deux replays dépassent 150 s au total à
      `speed=1`** (c'est le cas avec tous les motifs actifs, ≈ 215 s), jouer à **`speed=1.25` à `1.5`** ; 1,5 est la
      valeur de référence de ce script (la cadence reste crédible jusqu'à 2).
- [ ] Vérifier que les quatre motifs sont actifs (Réglages › Motifs de l'essaim : Voix Devoteam, Vote, Escalade,
      Approfondissements) et que l'URL ne contient ni `voice=0`, ni `vote=0`, ni `escalation=0`, ni `deepdive=0`.
- [ ] Vérifier que **Projet suivant** envoie bien la mémoire (le Copilote affiche « mémoire rappelée »).
- [ ] Pour rejouer « à froid », **réinitialiser toute la mémoire** (organisation **et** cabinet) avant CreditSense —
      sinon CreditSense démarre avec des souvenirs et l'auditeur ne conteste plus l'art. 22 (3 contestations au lieu
      de 4 : le flip reste, mais le récit change).
- [ ] **Pré-télécharger le Word et le deck** des deux dossiers et les garder ouverts (police Montserrat installée
      pour que le deck s'affiche à la charte).
- [ ] **Vidéo de secours** : enregistrer l'écran d'un run complet (CreditSense + Copilote) en 1080p, sur clé USB et
      en local.
- [ ] Si un live est prévu en Q&A : tester `engine=direct` (et `managed`) sur le réseau du lieu, avec le code
      d'accès ; prévoir 3 à 8 minutes ; garder `CLEARANCE_MAX_COST_USD` à 10.
- [ ] Facultatif : `SLACK_WEBHOOK_URL` vers un canal de test, Slack ouvert sur un second écran (live uniquement : le
      replay affiche le fil `#comite-ia` mais ne poste pas dans Slack).

**Sur place**

- [ ] Zoom du navigateur réglé pour que la constellation, la jauge et la carte de vote tiennent à l'écran (souvent
      90 % à 110 %) ; plein écran ; notifications coupées ; mode « ne pas déranger ».
- [ ] Onglet de scène préchargé avec l'URL de scène, sur le lobby — lancer au top départ.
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
Quatre garde-fous : des skills qui interdisent d'inventer un article, un arrêt ou une date (« à vérifier » sinon) ;
une contre-expertise obligatoire ; l'escalade des qualifications à haut risque vers un associé senior sur le modèle
le plus capable ; et une **validation humaine obligatoire** — le dossier liste les signataires et porte « Généré
par IA — à valider ». Ce n'est pas un avis juridique, c'est un premier jet argumenté.

**4. Combien coûte un dossier ?**
La War Room affiche la consommation de tokens et une estimation en direct ; c'est un ordre de grandeur de quelques
dollars par dossier, à comparer à environ 75 jours-experts (3 semaines × 5 experts). Un plafond dur par run
(`CLEARANCE_MAX_COST_USD`, 10 $ par défaut) arrête les étapes optionnelles avant tout dépassement.

**5. Pourquoi l'escalade, économiquement ?**
Les quatre spécialistes font le gros du volume de tokens : ils tournent sur **Sonnet**. Seuls le coordinateur,
l'auditeur et — **une fois par run, seulement si la qualification est à haut risque, à qualifier ou interdite** —
l'associé·e senior tournent sur **Opus** ; le Messager sur **Haiku**. On paie le modèle le plus fort sur la seule
décision qui engage la banque. Le Copilote, risque minimal, n'escalade pas.

**6. Pourquoi un vote ?**
Parce que certaines questions ne sont pas des questions de droit mais d'**appétence au risque** : « un pilote avant
la levée des bloquants ? ». Un agent unique tranche selon son biais du moment ; trois postures explicites
(prudente, équilibrée, offensive) rendent visibles l'avis minoritaire et le compromis (ici le mode fantôme), que le
comité peut ensuite assumer. Le vote n'a lieu que s'il existe un arbitrage contesté — pas de vote sur le Copilote.

**7. La récursion ne risque-t-elle pas de tourner sans fin ?**
Non, trois garde-fous. Elle ne démarre qu'**après** la livraison du dossier (rien n'est jamais perdu) ; elle est
bornée en nombre d'itérations (`CLEARANCE_DEEPDIVE_MAX`, 3 par défaut) ; et le plafond de coût du run l'arrête net.
À chaque tour, le coordinateur décide explicitement STOP ou la question suivante ; les constats vont en annexe.

**8. La mémoire « cabinet » ne fait-elle pas fuiter les données d'un client vers un autre ?**
C'est le point à verrouiller. Deux portées séparées : les faits **organisation** ne servent qu'à ce client ; les
leçons **cabinet** sont réutilisées partout et doivent donc être **anonymisées** — une règle de raisonnement (« score
suivi à plus de 90 % → instruire l'art. 22 »), jamais un nom, un chiffre propre au client ni un contrat (un seuil générique est admis). Dans la démo, la mémoire vit
dans le navigateur et chaque portée se réinitialise séparément. En production : stockage serveur chiffré et
cloisonné par client, revue humaine avant qu'une leçon devienne « cabinet », traçabilité de son origine.

**9. Le registre MCP, c'est quoi en production ?**
La démo expose un **vrai serveur MCP** (Streamable HTTP, `/api/mcp`) sur des données fictives : décisions du
comité, registre DORA, inventaire IA. En production, les mêmes outils se branchent sur les systèmes du client :
**GRC** (inventaire IA, décisions du comité), registre d'informations DORA, **ITSM** (incidents, changements),
**CRM** — sans changer les agents. Le serveur se branche aussi tel quel sur Claude Desktop ou Claude Code.

**10. Et la confidentialité des données ?**
La clé API reste côté serveur ; le serveur ne stocke ni fiche ni dossier ; la mémoire vit dans le navigateur.
La démo n'utilise que des données fictives. En production : région UE contractualisée, rétention adaptée par
contrat, pseudonymisation en amont, et jamais de données C2 / C3 dans un environnement non qualifié. En mode
managed, sessions et memory stores restent dans le compte Anthropic (piste d'audit voulue).

**11. Managed Agents ou orchestration directe ?**
Les deux, derrière le même protocole. Le moteur **direct** orchestre en code (contrôle fin, facile à auditer, outil
Memory réel sur un système de fichiers virtuel). Le moteur **managed** délègue la coordination à Claude Managed
Agents : coordinateur + roster + skills, memory stores, serveur MCP attaché par URL, budget plafonné par session.
L'UI ne voit pas la différence.

**12. Que se passe-t-il si un agent échoue ?**
Le run continue en mode dégradé : un spécialiste en échec est signalé « à vérifier » dans le dossier ; une
escalade, un vote ou un approfondissement en échec est journalisé et sauté ; un Slack en panne ne bloque rien.
Seule l'absence de qualification AI Act arrête le run. Et sur scène, le replay ne peut pas échouer.

**13. Le calendrier AI Act est incertain : comment le gérez-vous ?**
Le dossier cite les échéances acquises (interdictions et maîtrise de l'IA — art. 4 — depuis le 2 février 2025,
obligations des fournisseurs de modèles d'IA à usage général depuis le 2 août 2025) et, pour le haut risque,
rappelle que l'échéance initiale du 2 août 2026 est passée et que la proposition Digital Omnibus proposait un
report : il demande de vérifier si ce report a été adopté et publié, au lieu d'affirmer une date.

**14. Et après le hackathon ?**
Brancher le MCP sur les vrais systèmes (GRC, DORA, ITSM, CRM) ; mémoire serveur chiffrée et gouvernée ; revue de
portefeuille (40 fiches) en *workflow runs* Managed Agents ; flux de validation avec signature des experts ;
extension à d'autres référentiels (ISO/IEC 42001, normes harmonisées à venir).
