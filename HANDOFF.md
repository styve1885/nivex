# NIVEX — passation

Pour une session qui reprend le site sans avoir suivi les précédentes.
`CLAUDE.md` fait foi pour la charte, les règles et l'architecture ; ce
document dit le reste : avec qui on travaille et comment, les comptes, la
façon de livrer, le banc d'essai, ce qui reste en suspens. À jour au
6 novembre 2026.

**Le dépôt est public.** Rien de secret ni de personnel ne s'écrit dans un
fichier suivi : ni clé, ni adresse de domicile, ni courriel personnel.

---

## 1. En bref

| | |
|---|---|
| Site | https://www.nivexrepassage.ca (`/fr`, `/en`) ; le domaine sans www redirige en 308 |
| Espace artisan | https://www.nivexrepassage.ca/admin, derrière la session Google de l'artisan |
| Diagnostic | `/api/health` : base, Google, textos ; le détail du schéma n'apparaît qu'une fois connecté |
| Dépôt | https://github.com/styve1885/nivex, branche `main` |
| Production | Vercel, projet `nivex`, déployée à chaque fusion dans `main`, en une à deux minutes |
| Base | Postgres chez Neon ; chaque version d'essai a sa copie (CLAUDE.md, piège 4) |
| Tâche quotidienne | `/api/cron/daily`, 14 h UTC (`vercel.json`) : 9 h à Montréal l'hiver, 10 h l'été |

L'artisan, c'est **Styve**, fondateur de la maison (`FOUNDER`) et celui
qui signe les textos (`SMS_SIGNATURE`, `lib/brand.ts`). Il fait lui-même
ses réglages depuis `/admin`, tient lui-même les consoles (Vercel, Twilio,
Google, OVH) et passe par une session Claude Code pour tout ce qui touche
au code.

---

## 2. Travailler avec Styve

- **En français, en le tutoyant.** Réponses courtes et concrètes ; pas de
  jargon quand une phrase simple suffit.
- **Ses demandes arrivent en brief numéroté** : ce qu'il veut, où, ce qu'il
  ne faut pas toucher, puis un dernier point « AVANT DE DÉPLOYER : … puis
  déploie ». Chaque point se traite, et la réponse finale rend compte de
  chacun, dans l'ordre.
- **Déployer.** La règle de `CLAUDE.md` tient : on demande avant de
  fusionner. Quand sa demande dit « puis déploie », c'est l'accord pour
  cette demande-là, une fois faites et montrées les vérifications de son
  point « AVANT DE DÉPLOYER ». Un accord ne vaut pas pour la demande
  suivante.
- **Il veut voir** : captures au téléphone (390 px) et à l'écran (1280 px),
  la liste des endroits modifiés avec le texte exact, en français et en
  anglais, et les chiffres avant/après quand il y en a (poids de page,
  temps, nombre de créneaux).
- **Jamais de secret.** Ne jamais lui demander, ni accepter qu'il colle,
  `GOOGLE_CLIENT_SECRET`, `CRON_SECRET`, `TWILIO_AUTH_TOKEN`,
  `DATABASE_URL`, `SESSION_SECRET`, `ENCRYPTION_KEY`. Il pose lui-même les
  variables chez Vercel : on lui donne le nom, la valeur quand elle n'est
  pas secrète (un identifiant `MG…`), l'environnement, et on lui rappelle
  de redéployer (une variable n'est lue que par un nouveau déploiement). Une
  capture qu'il envoie ne doit montrer ni clé ni jeton.
- **Sa vie privée.** Son adresse de domicile ne s'écrit nulle part : ni
  code, ni document, ni réponse. La fiche de la maison s'arrête à la ville.
  Ses courriels personnels servent à l'identifier, jamais à les envoyer à
  un service.
- **Dire ce qu'on n'a pas pu vérifier**, et pourquoi, avec le lien pour
  qu'il le fasse lui-même (section 3, étape 8 ; section 9).
- **Les étapes qu'on lui donne** sont numérotées, avec le nom exact des
  menus, l'ordre quand il compte, et ce qu'il doit voir à la fin pour savoir
  que c'est réussi.
- **Les fichiers qu'il joint** (vidéo, photos) arrivent dans le conteneur,
  au chemin cité dans son message. Une vidéo ne se recompresse pas ; une
  photo passe par l'optimiseur de Next. Pour monter une vidéo filmée à
  l'iPhone, la compétence `nivex-montage` de son compte existe, si elle
  figure dans la liste des compétences de la session.

---

## 3. Livrer un changement

1. **Branche** : celle que la session désigne. Après chaque fusion, repartir
   de `main` :
   `git fetch origin main && git checkout -B <branche> origin/main`, puis
   `git push -u origin <branche>` (avec `--force-with-lease` si la branche
   ne porte que de l'historique déjà fusionné).
2. **Écrire le code** selon `CLAUDE.md` : chiffres tirés des réglages,
   textes dans les deux langues, retraits masqués et non effacés, date
   avancée dans `PUBLIC_PAGES` pour toute page publique modifiée (jour de
   Montréal), politique de confidentialité et `LEGAL_UPDATED` si la collecte
   change, `CLAUDE.md` tenu à jour.
3. **Vérifier**, sans exception :
   - `npm test` : six fichiers, puis le contraste à 27/27 ;
   - `npx eslint src` : exactement **deux** erreurs anciennes (`SiteHeader`,
     `reservation/[token]`) ; lire la sortie entière ;
   - la construction : `bash tools/local/build.sh` (section 4), qui
     construit contre la base locale et pose le schéma comme en
     production ;
   - sur le banc : regarder la page au téléphone et à l'écran, éprouver le
     tunnel jusqu'à l'étape de confirmation sans créer de rendez-vous (dans
     Playwright, intercepter les `POST` vers `/api/bookings` et
     `/api/subscriptions`), captures.
4. **Commit** en français : un titre qui dit le changement (« Horaire :
   samedi soir, une seule source, « et le samedi » »), un corps qui dit
   pourquoi et comment c'est vérifié, puis les lignes de fin que la session
   impose. Aucun identifiant de modèle dans un commit, une PR ou le code.
5. **PR vers `main`** par les outils GitHub de la session (MCP) ; il n'y a
   pas de `gh`. Le corps : ce qui change, où, ce qui a été vérifié, ce qui
   reste à faire de son côté.
6. **Version d'essai** : Vercel en construit une par PR, sur une copie de la
   base, mais avec la vraie connexion Google et les vraies clés Twilio. On
   n'y fait **jamais** de vraie réservation : elle écrirait dans l'agenda et
   partirait par courriel et par texto.
7. **Fusion** par commit de fusion (merge), seulement avec l'accord de la
   section 2.
8. **Confirmer la mise en ligne.** Depuis le 13 novembre 2026,
   l'environnement « nivex » joint `www.nivexrepassage.ca` : une page, un
   `/llms.txt` ou `/api/zone?postal=H3P%201A1` (ce que la réservation
   accepte en production) se lisent directement. Le contrôle qui fait foi
   reste celui-ci : après chaque déploiement de production, le workflow
   IndexNow (`.github/workflows/indexnow.yml`) appelle
   `/api/indexnow?sha=<commit>`, qui répond 409 tant que le domaine sert une
   autre version. Un 200 prouve donc que le commit fusionné est en ligne.
   Lire le journal : `actions_list` (`list_workflow_runs`, `indexnow.yml`),
   puis `list_workflow_jobs`, puis `get_job_logs` avec `return_content`.
   Vercel prévient de deux façons, et certaines exécutions sortent
   « skipped » par la condition du workflow : c'est attendu. Parmi celles
   qui tournent, l'une envoie
   (`{"ok":true,"submitted":[…],"status":200}`), l'autre trouve tout déjà
   envoyé (`"skipped":"unchanged"`). Les deux réponses `ok:true` viennent
   d'une route qui a reconnu le commit.
9. **Repartir de `main`** (étape 1), puis rendre compte à Styve : ce qui est
   en ligne, les endroits modifiés, les vérifications faites, ce qu'il doit
   faire lui-même.

---

## 4. Le banc d'essai local

Tout est dans `tools/local/` (mode d'emploi : `tools/local/README.md`). Le
site construit tourne contre un PostgreSQL du conteneur ; un petit relais
imite le protocole HTTP de Neon. Secrets factices, aucune connexion à la
production.

```bash
bash tools/local/setup.sh            # une fois par conteneur
node tools/local/neon-relay.mjs &    # le relais, sur https://localhost
bash tools/local/build.sh            # schéma, ligne de réglages, next build
bash tools/local/start.sh &          # http://localhost:3000
node tools/local/session.mjs         # jeton du cookie nivex_session (espace artisan)
node tools/local/shots.cjs http://localhost:3000/fr /dossier "#presentation"
bash -c 'source tools/local/env.sh && npx tsx tools/local/scenario-deplacement.mjs'
```

Le dernier rejoue un déplacement de visites d'abonné par le vrai code, sur
la base locale, avec un Google simulé (`tests/tools/fake-google.mjs`) :
l'agenda suit, le créneau se libère, chaque refus dit sa raison.

Éprouvé le 3 novembre 2026 sur une base vide : construction, pages
publiques, espace artisan, captures. Les surprises connues (redémarrage
après un enregistrement depuis `/admin`, régénération à cinq minutes,
Chromium sans H.264) sont listées dans le README.

---

## 5. Les comptes et les services

La session n'a accès qu'au dépôt GitHub. Tout le reste se fait par Styve,
avec des étapes qu'on lui donne.

| Service | À quoi il sert | Ce qu'il faut savoir |
|---|---|---|
| GitHub `styve1885/nivex` | Code, PR, workflow IndexNow | Public. Secret de dépôt `CRON_SECRET` pour le workflow (même valeur que chez Vercel) |
| Vercel, projet `nivex` | Construction, hébergement, tâche quotidienne | Les variables : `CLAUDE.md` et `.env.example`. Domaine www ; l'apex redirige en 308 |
| Neon | La base | Par l'intégration Vercel : une branche de base par version d'essai (Preview coché, Production décoché) |
| Google Cloud (OAuth) | La connexion de l'espace artisan | URI de retour : `https://www.nivexrepassage.ca/api/auth/google/callback` |
| Compte Google de l'artisan | Agenda des rendez-vous, envoi des courriels | Branché depuis `/admin`, onglet Connexion ; les avis internes vont à `REQUEST_INBOX` |
| ImprovMX et OVH | `contact@nivexrepassage.ca` (`CONTACT_EMAIL`), renvoyé vers le Gmail de l'artisan | Domaine acheté chez OVH ; MX et SPF dans sa zone DNS. L'adresse ne reçoit rien elle-même |
| Twilio | Les textos et les appels du +1 450 367 6231, le numéro de la maison (`PHONE`) | Webhook « A message comes in » sur le www (Twilio ne suit pas un 308). Appels : webhook `/api/voice/incoming` en méthode principale, TwiML Bin « NIVEX - transfert » en secours. Service de messagerie « NIVEX » : il programmait le texto de deux heures avant, retiré le 14 novembre 2026 ; il ne sert plus. Permissions géographiques : textos au Canada seulement, appels « United States and Canada » (`CLAUDE.md`, « Les textos ») |
| Search Console, Bing Webmaster Tools | Indexation | Propriété www validée (`GOOGLE_SITE_VERIFICATION`) ; plans du site lus |
| Fiche Google (Business Profile) | La fiche de la maison, les avis | `GOOGLE_MAPS_URL` (identifiant `cid`). Le lien d'avis se colle dans `/admin`, Réglages. L'horaire de la fiche se recopie à la main |
| Bing Places | La fiche de la maison chez Bing (Bing Maps) | Importée de la fiche Google. On corrige la fiche Google, puis on touche « Synchronisation » dans Bing Places. Adresse masquée |
| Facebook, Instagram, LinkedIn | Profils | `SOCIAL_PROFILES` (la maison), `FOUNDER_PROFILES` (le fondateur) |
| IndexNow | Bing, donc ChatGPT et Copilot | Clé `INDEXNOW_KEY`, publiée dans `public/<clé>.txt` |

---

## 6. Ce que Styve règle seul, depuis `/admin`

- **Réglages** : taux horaire, durée minimale, pas des créneaux, préavis,
  horizon, prix de la première séance (50 $ par défaut), horaire jour par jour, pause des
  réservations, prestations, lien d'avis Google.
- **Zones et frais** : secteurs, zones, frais.
- **Abonnés** : visite effectuée, seconde série, prix garanti, « arrivée
  15 min avant », frais par visite, déplacer ou annuler une visite.
- **Avertir le client** (27 novembre 2026) : une case sur chaque geste qui
  écrit au client, cochée pour poser des visites, décochée pour les changer ;
  puis « Envoyer la confirmation au client », un seul courriel avec l'horaire
  final. Chaque fiche dit le dernier courriel parti au client, et si
  l'horaire a changé depuis.
- **Entreprises** (1er décembre 2026) : les fiches des nettoyeurs (NIVEX
  Pro en atelier), leurs séances (une, ou chaque semaine jusqu'à une date),
  les heures réelles et le total par semaine pour ses factures. Une séance
  entreprise ferme la réservation en ligne une heure avant et après ; elle
  se crée aussi depuis l'onglet Rendez-vous (« Nouvelle séance
  entreprise »), où elle paraît à l'encre à côté des séances à domicile.
- **Collectes** (6 décembre 2026) : les commandes de collecte et
  livraison, de Réservée à Payée (bordereau, pièces reçues, défauts et
  photos, facture à la livraison) ; la tournée du jour au téléphone ; les
  réglages : produits et prix (en ajouter), frais par zone, gratuité dès
  100 $, débuts de code postal de chaque zone, créneaux par jour, délais.
- **Partenaires** (5 décembre 2026) : les fiches (code, contact, barème),
  le lien partenaire à copier et son code QR, les clients recommandés et
  leurs primes (à verser, versée), le bilan mensuel en PDF à remettre au
  partenaire ; le code partenaire de chaque client se corrige sur sa fiche.
- **Marge de trajet** (2 décembre 2026) : en haut de l'onglet Entreprises,
  1 h par défaut, ce qui n'est plus proposé en ligne avant et après chaque
  séance entreprise.
- **Pièces repassées et confirmation de paiement** (2 décembre 2026) : les
  pièces par catégorie à la fin de chaque séance, dans un encadré sur la
  facture ; « Marquer comme payée » envoie, case cochée, la confirmation de
  paiement au client.
- **Factures** (1er décembre 2026) : « Voir la facture » sur chaque
  séance, cycle d'abonné ou semaine d'entreprise ; « Séance terminée » sur
  un rendez-vous à domicile ; « Envoyer la facture : oui / non » (« oui »
  par défaut à domicile, « non » pour les entreprises et les abonnés, à
  allumer fiche par fiche) ; l'onglet Factures : liste, filtres,
  export CSV, encaissé de l'année et des douze mois avec l'alerte des
  30 000 $, prochain numéro, taxes (désactivées), encaissé hors du site.
  À faire par Styve : inscrire dans « Encaissé en 2026 hors du site » la
  NIV-2026-001 et ce qu'il a encaissé avant.
- **Rendez-vous, Messages** (suppression sur demande de l'auteur),
  **Visites** (son lien « ne pas compter »), **Connexion** (Google, état du
  système).

D'où la règle : un prix, un horaire ou une zone faux sur le site est
presque toujours un réglage, et la base l'emporte sur les valeurs par
défaut du code. Changer une constante ne change rien en production
(`CLAUDE.md`, piège 1).

---

## 7. En suspens

### Côté Styve

À lui rappeler s'il en parle, sans insister.

- **Le suivi de sécurité, en production** (11 décembre 2026) : après la
  mise en ligne, Styve crée le code de `/suivi` dans l'onglet Sécurité, le
  donne à son père, puis clique « Tester l'alerte » et vérifie que
  « [ESSAI] ALERTE NIVEX » arrive à nivexrepassage@gmail.com dans les cinq à
  dix minutes, et que la fausse visite disparaît. Les sauvegardes de Neon
  (durée de « Restore window ») restent à vérifier par lui dans la console.
- **Essai réel du texto et de l'appel** (7 décembre 2026) : le conteneur
  n'a pas les clés Twilio, l'essai s'est fait sur Twilio simulé. Après la
  mise en ligne, Styve l'éprouve depuis l'onglet Messages : « Nouveau
  message » vers son propre cellulaire, puis « Appeler » (son cellulaire
  sonne d'abord, une touche relie). Appeler son propre cellulaire depuis le
  bouton le fait sonner deux fois : un autre numéro (un proche) est un
  meilleur essai.
- **Le numéro de la maison** : réglé et éprouvé. Appels depuis le
  6 novembre 2026 ; depuis le 9, le cellulaire affiche le numéro du client,
  un texto suit chaque appel, et l'onglet Messages écrit aux clients
  (« Les 3 marchent », 10 novembre). Le numéro est sur la fiche Google,
  Bing Places, Facebook, Instagram et ses publicités (10 novembre). La
  vidéo de présentation dit encore l'ancien numéro, qui sonne toujours chez
  lui ; la changer demanderait de remonter sa fin. Facultatif : retirer le
  `callerId` du TwiML Bin « NIVEX - transfert », pour voir aussi le numéro
  du client quand le site ne répond pas.
- **Documents légaux** : leur texte a changé le 9 novembre 2026. La marche
  à suivre pour en redemander l'indexation (Search Console, inspection de
  l'URL, « Demander une indexation », quatre adresses) lui a été donnée le
  10 novembre.
- **Changer l'horaire d'un abonnement** (jour ou heure de toutes ses
  visites) se fait visite par visite. Depuis le 27 novembre 2026, sans
  message au client si la case « Avertir le client » reste décochée, puis un
  seul courriel (« Envoyer la confirmation au client »). Un « Changer
  l'horaire » de toute la série d'un coup reste à faire, s'il le demande.
- **Fiche Google et Bing Places** : la grille compte deux secteurs de plus
  depuis le 13 novembre 2026, Griffintown et Ville de Mont-Royal. La liste
  « Copier pour Google » de l'onglet Zones et frais les donne, à reporter
  dans les zones desservies des deux fiches.
- **Le samedi à 7 h – 22 h dès le 5 décembre 2026** : le site le dit et le
  réserve depuis le 25 novembre ; la fiche Google et Bing Places, elles,
  gardent l'horaire qu'il y a saisi. Le nouvel horaire du samedi s'y
  reporte à la main, idéalement le 5 décembre.
- **Variables mortes** : `NIVEX_HOME_ADDRESS` et `GOOGLE_MAPS_API_KEY` ne
  sont plus lues par le code. S'il les a encore chez Vercel, il peut les
  supprimer.

### Indexation, au 4 novembre 2026

Vérifiée par Styve sur son téléphone, en captures : recherches
`site:nivexrepassage.ca`, inspection d'URL dans les deux consoles. Le
conteneur n'atteint ni Google ni Bing (section 9).

- **Google** : le 3 novembre, 9 des 12 adresses du plan du site étaient
  indexées (les deux accueils, Montréal en français et en anglais, Tarifs
  en français, les quatre documents légaux), plus la page d'abonnement, ce
  qui est voulu. Manquaient la présentation, dans les deux langues, et
  Tarifs en anglais. Google montrait encore l'ancien titre des documents
  légaux (« · NIVEX ») et, pour Tarifs, l'ancien prix (« de 150 $ à
  600 $ ») : des lectures d'avant le 26 octobre et le 1er novembre.
  Indexation demandée le 3 novembre pour `/fr/tarifs`, `/fr/presentation`,
  `/en/tarifs` et `/en/presentation` ; plan du site renvoyé.
- **Le nom du site chez Google** est encore « nivexrepassage.ca », au lieu
  du nom de la maison. À revoir vers le 24 novembre. Piste, si rien ne
  bouge : aligner `og:site_name` (« NIVEX ») sur le nom du `WebSite`
  (« NIVEX Repassage à domicile »), dans `lib/seo.ts`.
- **Bing** : aucune page indexée le 3 novembre. L'inspection de `/fr`
  disait « Découverte mais pas analysée » depuis le 26 octobre, jour du
  premier envoi IndexNow ; le test en direct la disait indexable, sans
  problème SEO. Rien ne bloque : Bing tarde avec un domaine neuf.
  Indexation demandée le 3 novembre pour `/fr`, `/en`, `/fr/tarifs`,
  `/fr/montreal` et `/fr/presentation`.
- **Bing Places** : la fiche, importée de Google fin octobre, est vérifiée
  et attend sa publication (7 à 12 jours). Resynchronisée le 4 novembre,
  horaire du samedi compris ; adresse masquée ; `contact@nivexrepassage.ca`
  ajouté.
- **Fiche Google** : l'horaire du samedi y est depuis le 4 novembre.
- **Au 9 novembre** : Google a les 12 pages du plan du site, plus les deux
  pages d'abonnement ; les documents légaux y gardent leur ancien titre
  (« · NIVEX »), en attendant qu'il les relise. Bing n'a toujours rien,
  alors que l'envoi IndexNow du 6 novembre (12 adresses) a reçu 200 : le
  site n'y est pour rien. À Styve : capture de l'inspection de `/fr` et des
  « Plans de site » dans Bing Webmaster Tools, et l'adresse du site sur
  Facebook, Instagram et la fiche Google. Les avertissements de la Search
  Console (`/$` et `/&` introuvables, l'icône « explorée, non indexée »,
  `/` redirigée, `?formule=` canoniques) sont attendus : `/$` et `/&` sont
  des repères internes de React lus comme des liens.
- **Au 10 novembre** : Bing n'a toujours rien (`site:nivexrepassage.ca`
  vide) ; Google a ses pages. Styve a demandé qu'on « fasse
  l'indexation » : ces demandes se font dans ses comptes Google et Bing, que
  le conteneur n'atteint pas, et IndexNow n'envoie que les pages changées.
  La marche à suivre lui a été redonnée : inspection d'URL et « Demander
  l'indexation » dans les deux consoles, « Plans de site » dans Bing
  Webmaster Tools, adresse du site sur la fiche Google, Facebook et
  Instagram. La fiche Bing Places, resynchronisée le 4 novembre, devait se
  publier vers le 11 à 16 novembre.
- **À refaire vers le 10 novembre** : `site:nivexrepassage.ca` sur Google
  et sur Bing, en captures. Si Bing n'a toujours rien : ses « Plans de
  site » dans Bing Webmaster Tools, puis des liens vers le site depuis la
  fiche Google, Facebook, Instagram et des annuaires.

### Questions ouvertes

Décisions de Styve : ne rien changer sans lui.

- **L'heure en anglais** s'écrit « 6 pm » dans l'horaire et « 11:59 p.m. »
  dans le délai des abonnés. Harmoniser, et dans quel sens ?

Côté banc : `scenario-rappels.mjs` et `scenario-deplacement.mjs` échouent
depuis début décembre 2026, à l'identique sur `main` (relevé le
1er décembre) : ils n'ont pas suivi la case « Avertir le client » (n° 44)
et le samedi ouvert le matin (n° 43). À remettre à jour avant de s'y fier.

Tranchée : **abonnés « arrivée 15 min avant »**, « on finit à 22 h 00
max » (10 novembre 2026). Le rangement tient avant la fermeture ; voir
CLAUDE.md, « Le temps passé hors séance ».

---

## 8. Historique récent

Toutes fusionnées dans `main` depuis la branche de travail. Dates de
fusion, au jour de Montréal.

| PR | Date | Objet |
|---|---|---|
| #52 | 6 déc. 2026 | Collecte et livraison : nouveau héros de l'accueil (« Nous ramassons, nous repassons, nous vous rapportons. »), carte et menu en premier ; pages `/collecte` (prix, zone, conditions) et formulaire `/collecte/reserver` (estimation en direct, livraison 24 h ou 3 jours avec lavage) ; onglet Collectes (statuts, bordereau, pièces reçues, photos de défauts, tournée du jour, réglages) ; factures et messages signés « L'équipe NIVEX » ; créneaux partagés avec les séances à domicile. Textes du site en « nous ». Conditions et politique à jour |
| #51 | 5 déc. 2026 | Codes partenaires : onglet Partenaires (fiches, barème, lien `/fr/reserver?code=…` avec code QR), champ « Code partenaire » facultatif dans les deux tunnels (aucun prix touché, un code inconnu ne bloque rien), client lié au premier partenaire, code corrigeable sur chaque rendez-vous et abonné ; primes (2ᵉ paiement d'un abonnement, séance d'un Forfait Cortège inscrit à la main, rien pour un essai) ; bilan mensuel PDF au partenaire, prénom et initiale seulement. Politique de confidentialité à jour |
| #50 | 2 déc. 2026 | Un seul horaire, premier arrivé, premier servi : marge de trajet des séances entreprises réglable dans l'onglet Entreprises (1 h par défaut). Annulation par Styve : « Avertir le client » cochée par défaut (domicile, abonné, entreprise), courriel et texto. Pièces repassées par catégorie sur chaque séance, encadré « Pièces repassées » sur la facture (sans effet sur le prix). Confirmation de paiement au client : montant reçu, moyen, date, facture acquittée jointe |
| #49 | 1er déc. 2026 | Factures depuis l'admin : PDF au style des factures de Styve (bande verte, Cormorant, total sur crème), numérotation NIV-AAAA-NNN à l'émission (NIV-2026-001 faite à la main, le site part de 002, jamais réutilisé, annulée gardée), trois sources (séance à domicile, cycle d'abonné, séances en atelier, à la séance ou à la semaine), « Séance terminée », envoi automatique à « oui », « Marquer comme payée » lié au paiement du cycle, onglet Factures (totaux, seuil de 30 000 $, CSV, taxes à activer plus tard). Politique de confidentialité : factures gardées six ans |
| #48 | 1er déc. 2026 | Séances NIVEX Pro en atelier, inscrites par Styve : onglet Entreprises (fiches des nettoyeurs, tarif convenu, séances, total des heures réelles par semaine) ; « Nouvelle séance entreprise » dans l'onglet Rendez-vous, une séance ou chaque semaine jusqu'à une date ; cartes à l'encre ; agenda en graphite ; la réservation en ligne fermée une heure avant et après ; « Avertir le client » et « Envoyer la confirmation » (un courriel au contact, copie cachée à contact@) ; rappel de la veille par courriel et texto. Rien de public ne change |
| #46 | 1er déc. 2026 | Deux photos de Styve remplacées sur l'accueil (FR et EN) : « L'histoire » prend `nivex-styve-materiel.jpg` (au lieu du portrait en tablier), le bloc « Ou parlez-nous directement » `nivex-styve-portrait.jpg` (au lieu de la chemise et de la ceinture beige) ; textes alternatifs de Styve ; mêmes cadres 4:5, recadrés sur le visage (`object-[55%_50%]`, `object-[50%_25%]`). Les anciennes (`nivex-portrait-principal.jpg`, `nivex-portrait-alt.jpg`) ont été retirées du dossier après sa validation (n° 47) ; l'image de partage n'en montrait aucune |
| #45 | 30 nov. 2026 | NIVEX Pro : `/fr/pro` et `/en/pro`, le pressage en atelier pour les nettoyeurs (texte de Styve, mot pour mot ; tarifs et disponibilités en cartes) ; formulaire « Demande NIVEX Pro » vers contact@, sans réservation ; « Pour les nettoyeurs » au pied de page seulement ; titres et descriptions dictés, au plan du site avec hreflang |
| #44 | 27 nov. 2026 | Avertir le client : une case sur chaque geste de l'admin qui écrit au client (décochée pour déplacer, annuler, mettre fin ; cochée pour poser des visites), un avis à l'artisan quand elle est décochée ; « Envoyer la confirmation au client », un seul courriel avec l'horaire final ; le dernier courriel au client sur chaque fiche (`courriels-2026-11`). Les réservations faites par les clients ne changent pas |
| #43 | 25 nov. 2026 | Le samedi passe à 7 h – 22 h à partir du samedi 5 décembre (changement d'horaire daté, `samedi-2026-12`) ; le samedi 28 novembre reste à 18 h – 22 h. Le site ne dit plus ce que contient une séance (« 1 h 50 de repassage », installation et rangement) : pages, tunnels, courriels, invitation d'agenda, fiche, llms. La racine `/` redirige en permanence (308) vers `/fr`, quelle que soit la langue : Bing la tenait pour un double de `/fr` |
| #42 | 24 nov. 2026 | Accueil : le héros passe à un ivoire uni (`linen-200`), sans cadre filet ni petit quadrillé ; l'en-tête de l'accueil ne montre plus NIVEX, les autres pages le gardent ; textes, couleurs et espacements inchangés |
| #41 | 14 nov. 2026 | Planche à repasser : question obligatoire au tunnel (Oui, Non, Je ne suis pas sûr) ; « À contacter » sur la fiche, dans l'avis par courriel et par texto ; « Pensez à préparer votre planche à repasser. » dans la confirmation et le rappel de la veille |
| #40 | 14 nov. 2026 | Le texto de deux heures avant est retiré : seul reste le rappel de la veille ; ceux déjà programmés sont annulés après la mise en ligne et chaque matin ; « Vous recevrez un rappel la veille de votre séance. » sur la page de réservation et dans les conditions ; politique de confidentialité à jour |
| #39 | 14 nov. 2026 | Onglet Connexion : essai du rappel de la veille (le vrai courriel et le vrai texto, séance fictive de demain, vers l'artisan seul) et décompte des textos de deux heures avant programmés |
| #38 | 13 nov. 2026 | Secteurs desservis : la liste de quartiers de Styve sur l'accueil, Tarifs, la foire aux questions, `/llms.txt` et la description de l'accueil ; Ville de Mont-Royal entre dans la grille, Griffintown y est nommé (`secteurs-2026-11`) |
| #37 | 11 nov. 2026 | Abonnés : plus de rappel de la veille ni de texto de deux heures avant par défaut ; interrupteur « Rappels de séance » sur la fiche ; textos déjà programmés retirés après la mise en ligne |
| #36 | 10 nov. 2026 | Abonnés « arrivée 15 min avant » : on finit à la fermeture au plus tard, rangement compris |
| #35 | 9 nov. 2026 | Le numéro du client sur le cellulaire de l'artisan ; les textos avec chaque client dans l'onglet Messages, envoi depuis le numéro de la maison |
| #34 | 9 nov. 2026 | Un texto à l'artisan après chaque appel répondu : le numéro du client, son nom, l'heure, la durée |
| #33 | 9 nov. 2026 | Réservation en ligne à 90 jours à l'avance ; aucun jour férié fermé, Fêtes comprises |
| #32 | 7 nov. 2026 | Déplacer une visite d'abonné : l'agenda suit sans doublon, le créneau se libère, la vraie raison d'un refus |
| #30, #31 | 6 nov. 2026 | Le numéro de la maison partout ; appels renvoyés, annonce de l'appelant, alerte d'appel manqué |
| #28, #29 | 4 et 6 nov. 2026 | Passation : l'indexation, les fiches, Twilio réglé |
| #27 | 2 nov. 2026 | Passation : banc d'essai local et ce document |
| #26 | 2 nov. 2026 | Vidéo de présentation : accueil, page `/presentation`, VideoObject, lectures comptées |
| #25 | 1er nov. 2026 | Horaire : samedi soir, une seule source, « et le samedi » ; note du tunnel d'abonnement réparée |
| #24 | 1er nov. 2026 | Cinq formules, l'Essentiel à 2 h, noms du 1er novembre |
| #23 | 27 oct. 2026 | Accueil plus léger : la FAQ et le bloc Contact ne reçoivent que ce qu'ils affichent |
| #20 à #22 | 26-27 oct. 2026 | Favicon ; Facebook, Instagram et LinkedIn ; fiche Google par son identifiant |
| #17 à #19 | 26 oct. 2026 | Domaine www et référencement ; rappel par courriel la veille ; balise Search Console |
| #14 à #16 | 23 oct. 2026 | Site plus court (trois offres) ; avant/après ; deux zones, Montréal sans frais |
| #12, #13 | 21-22 oct. 2026 | Lien court `/avis` ; prix 2026, installation dans la séance, capacité unique |
| #1 à #11 | 17-21 oct. 2026 | Abonnements, textos, zones et frais, page Montréal, mesure d'audience, analyse complète, remerciement et avis |

`git log --merges origin/main` donne le reste ; chaque PR décrit ce qu'elle
a changé et vérifié.

---

## 9. Ce que l'expérience a appris

- **Hôtes injoignables** depuis le conteneur (réglages réseau de
  l'environnement) : `search.google.com`, `validator.schema.org`,
  `www.google.com`, `www.bing.com`. `www.nivexrepassage.ca`, lui, se joint
  depuis le 13 novembre 2026 : Styve a accepté l'environnement « nivex »,
  qui l'autorise et installe les dépendances (`npm ci`) au démarrage d'une
  session. La mise en ligne se confirme par le workflow IndexNow (section
  3, étape 8) ; pour
  les validateurs, on éprouve en local selon les règles publiées, puis on
  donne le lien à Styve. L'indexation, c'est Styve qui la regarde, en
  captures : la recherche `site:nivexrepassage.ca`, puis l'inspection d'URL
  de la Search Console et de Bing Webmaster Tools, qui dit pourquoi une
  page manque.
- **Espaces insécables** : le site en met avant les unités et la
  ponctuation double. Dans le source, les écrire en échappements
  (`\u00a0`, `\u202f`) : un outil d'écriture les change en caractères
  invisibles, impossibles à relire. Dans les tests, comparer à travers
  `flat()` (`tests/booking.test.mjs`), qui les ramène à des espaces.
- **Dates de `PUBLIC_PAGES`** au jour de Montréal : un changement fait à
  22 h l'est déjà le lendemain en UTC.
- **Une table neuve** se crée dans un bloc `DO … EXCEPTION` (`CLAUDE.md`) ;
  sur une base entièrement vide, même les anciennes tables se disputent
  entre les trois processus de `next build`. La production n'est pas
  concernée ; le banc pose donc le schéma en un seul processus avant de
  construire (`tools/local/schema.mjs`).
- **Un fichier statique d'une extension nouvelle** doit entrer dans
  `PUBLIC_FILE` du middleware, sinon il part vers `/fr/…` et rend une page
  introuvable (vu avec `.mp4`).
- **Les versions d'essai gardent Google et Twilio** : jamais de vraie
  réservation dessus.
- **Un numéro masqué chez Twilio** s'écrit en chiffres de clavier :
  « +7378742833 » (RESTRICTED) passe pour un numéro d'ici si l'on retire le
  « + ». `toE164`, fait pour les formulaires, l'accepterait : les appels
  passent par `callerNumber`.
- **Un appel renvoyé qui échoue en 0 seconde** (ligne « Outgoing Dial »,
  « Failed », dans les journaux d'appels de Twilio), le client entendant
  « la communication n'a pas pu être établie » : les permissions
  géographiques Voice n'autorisaient pas « United States and Canada »
  (réglé le 6 novembre 2026). Les journaux d'appels et d'erreurs de la
  console Twilio disent où un appel s'arrête ; Styve les envoie en
  captures.
- **Une retouche Google qui échoue en silence** met l'agenda et la base en
  désaccord, et l'agenda bloque alors un créneau que la base a libéré (vu le
  7 novembre 2026 avec un déplacement de visite). Une écriture dans
  l'agenda se vérifie dans la réponse, prévoit un repli et dit son échec à
  l'artisan ; et l'agenda ne juge jamais les visites d'un abonnement dont la
  base sait l'heure. Le journal (`nivex_events`, `subscription_calendar_move`)
  garde la réponse de Google.
- **Un texte à trous montre ses accolades** si un remplacement est oublié :
  `{duration}` est resté visible dans le tunnel d'abonnement du 22 octobre
  au 2 novembre 2026. Un test garde maintenant cette note dans les deux
  tunnels ; tout nouveau texte à trous mérite le sien.
