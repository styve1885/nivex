@AGENTS.md

# La maison NIVEX

Repassage à domicile de prestige, à Longueuil et sur la Rive-Sud. Site en
production sur `www.nivexrepassage.ca` (le domaine sans www y redirige en
308, réglage de domaine chez Vercel), déployé depuis la branche `main` par
Vercel. Base Neon, compte Google de l'artisan branché pour l'agenda et les
courriels.

Ce qui suit est la charte réelle, relevée dans le code. Elle ne ressemble
pas forcément à ce qu'on imagine pour une marque de prestige — n'inventez
ni couleur ni police, même de bonne foi.

Une session qui reprend le site lit aussi `HANDOFF.md` : comment on
travaille avec Styve, les comptes et les services, la façon de livrer et de
confirmer une mise en ligne, le banc d'essai local (`tools/local/`), ce qui
reste en suspens.

## Couleurs et polices

Tout vient de `@theme` dans `src/app/globals.css`. Les classes Tailwind
existent déjà : `bg-linen-100`, `text-ink-800`, `border-gold-300`.

| Rôle | Jeton | Valeur |
|---|---|---|
| Fond de page | `linen-100` | `#FBF8F2` |
| Papier, cartes | `linen-50` | `#FEFDFB` |
| Or, graphiques et filets | `gold-500` | `#A7864B` |
| Or, texte (≥ 4,5:1) | `gold-600` | `#866836` |
| Encre, titres et corps | `ink-800` | `#1F1B16` |

L'encre est un **noir chaud**, jamais bleuté : aucun marine nulle part.

Titres : **Cormorant Garamond** (`font-display`). Texte : **Jost**
(`font-sans`). Les deux sont servies depuis le domaine, via
`src/lib/fonts.ts` — n'ajoutez pas de police Google à la volée.

Le site est en lumière seulement : `color-scheme: only light`. C'est la
seule formulation qui empêche Chrome d'inverser les couleurs tout seul ;
`light` ne suffit pas.

## Le ton

Calme, sobre, sans esbroufe. **Aucun émoji, aucun point d'exclamation.**
**La maison parle en « nous »** (6 décembre 2026, décision de l'artisan) :
jamais « je », « mon », « ma » dans un texte au client — pages, courriels,
textos (signés « L'équipe NIVEX », « The NIVEX team »), NIVEX Pro compris.
Seules restent dans la voix du client ce qu'il dit lui-même : une question de
la foire aux questions, une case qu'il coche (« Mes vêtements sont propres et
secs. »), un bouton (« Gérer ma réservation »), la transcription de la vidéo.
On n'écrit jamais « à la main » : « repassage professionnel ». Le test de la
collecte et son banc fouillent ces textes.
On vend une cadence tenue, pas de l'enthousiasme.

Tout est bilingue. Le français fait foi — `Dict = typeof fr` —, l'anglais
le suit. Une clé ajoutée d'un côté doit l'être de l'autre, sinon la
compilation échoue.

## Ce qui ne s'écrit jamais en dur

Les chiffres visibles par le client se déduisent des réglages, jamais
d'une constante dans un texte. La règle s'est payée plusieurs fois : une
page qui récite de mémoire finit par contredire le moteur.

- **Prix** : depuis `settings.hourlyRate`, via `src/lib/pricing.ts` — un
  cycle d'abonnement par `planCents`, la séance d'essai par
  `sessionLength` et `sessionPriceCents`. Seuls les prix à la pièce
  (`UNIT_PRICES`) sont des constantes : ils ne suivent pas le taux.
- **Capacité** (pièces par séance) : `capacityPieces(minutes)`, depuis
  `PIECES_PER_HOUR`, mis en phrases par `lib/capacity.ts`. C'est le **seul**
  chiffre de quantité affiché : aucune page ne cite plus de pièces à l'heure
  par prestation. Il s'accompagne toujours de « selon la taille, le type et
  la matière des vêtements » (`capacity.caveat`).
- **Horaire d'ouverture** : déduit de `settings.hours`, jours ouverts
  compris. Une seule phrase, `openingLine`, pour le bloc « Nous écrire » et
  `/llms.txt`, dont voici la forme : « 18 h – 22 h, du lundi au jeudi et le
  samedi ; 7 h – 22 h, vendredi et dimanche », « 6 pm – 10 pm, Monday to
  Thursday and Saturday… ». Le pied de page et `openingHoursSpecification`
  listent les mêmes jours, du lundi au dimanche (`openDays`). Une page
  rendue à la visite dont la base n'a pas répondu tait l'horaire
  (`adminHours`) plutôt que de citer celui du code. Le moteur de créneaux
  lit le même horaire : une séance tient entière entre l'ouverture et la
  fermeture du jour, rangement compris pour un rendez-vous à l'ancien
  déroulement (plus bas, « Le temps passé hors séance »).
- **Un changement d'horaire daté** (25 novembre 2026, décision de
  l'artisan : le samedi à 7 h – 22 h à partir du samedi 5 décembre 2026,
  les samedis d'avant à 18 h – 22 h). L'horaire de l'onglet (`hours`) est
  celui d'aujourd'hui ; la colonne `hours_change` (`lib/hours.ts`) donne,
  pour les seuls jours qu'il touche, les heures qui valent à partir de sa
  date. Le moteur lit le jour même de chaque créneau (`dayHours`, dans
  `onSlotGrid`, `computeSlots`, `slotVerdict` et l'essai du rappel) : qui
  réserve en avance voit déjà les samedis de décembre dès 7 h. Les pages
  annoncent le nouvel horaire tout de suite (`shownHours`, que rend
  `adminHours`), et la date tant qu'elle est à venir : « (le samedi à partir
  du 5 décembre) » au bout d'`openingLine`, « à partir du 5 décembre » sous
  le samedi du pied de page, et, dans la fiche, le samedi d'aujourd'hui
  jusqu'au 4 décembre (`validThrough`) puis le nouveau dès le 5
  (`validFrom`). Le jour venu, la tâche du matin le verse dans `hours` et
  vide la colonne (`applyHoursChange`), sauf si l'onglet a enregistré
  l'horaire entre-temps. L'onglet Réglages l'affiche sous l'horaire, sans le
  régler. La production y est passée par la migration unique
  `samedi-2026-12`, seulement si le samedi valait encore 18 h – 22 h. Une
  version qui ignore la colonne garde l'horaire d'aujourd'hui pour tous les
  jours : pendant une mise en ligne, aucun samedi d'avant ne s'ouvre le
  matin. La fiche Google de l'artisan, elle, se met à jour chez Google.
- **Délais** : `CANCEL_WINDOW_HOURS`, `FIRST_FREE_MIN_MINUTES`,
  `INSTALL_MINUTES`, `PACKUP_MINUTES`, `EARLY_ARRIVAL_MINUTES` dans
  `src/lib/brand.ts`.

Les prestations et les réglages vivent **en base**, et la base l'emporte
sur les valeurs par défaut du code. Changer `DEFAULT_SERVICES` ne suffit
donc pas en production : il faut aussi enregistrer depuis `/admin`.

L'artisan peut **ajouter des prestations** depuis Réglages (clé `p-…`) et les
retirer. Celles du code, elles, ne se retirent pas : `mergeServices` les
ramènerait au prochain chargement ; elles se désactivent.

## Quelques faits que le texte doit respecter

- Une séance dure **au minimum deux heures**. Il n'existe pas de séance
  d'une heure, et la vitrine ne doit pas en proposer. Les réglages ne
  descendent pas sous `MIN_SESSION_MINUTES`, ni à l'enregistrement ni à la
  lecture.
- L'artisan arrive **à l'heure du début**. L'installation et le rangement
  du matériel, cinq minutes chacun (`INSTALL_MINUTES`, `PACKUP_MINUTES`), se
  font **dans** la séance : 2 h réservées, 1 h 50 de repassage. La durée
  calculée ajoute ces dix minutes au temps de repassage du panier
  (`sessionMinutes`). Décidé le 22 octobre 2026 ; avant, l'artisan arrivait
  quinze minutes avant et le bloc était entièrement du repassage. Les
  rendez-vous pris avant gardent l'ancien déroulement (`setup_minutes`,
  plus bas). **Le site ne le dit plus** (décision de l'artisan, 25 novembre
  2026) : ni « 1 h 50 de repassage », ni « 5 minutes d'installation », ni
  « installation et rangement compris », nulle part — pages, tunnels,
  courriels, invitation d'agenda, fiche, `/llms-full.txt`. Le client lit
  seulement que l'artisan arrive à l'heure du début ; « séance de 2 heures »
  et « jusqu'à 18 pièces en 2 h » restent. Le calcul ne change pas, et
  l'onglet Rendez-vous montre toujours les trois temps à l'artisan. La phrase
  dort dans `lib/i18n/retired.ts` (`capacitySetup`), comme les anciens textes
  retirés qui la portent (la question « L'installation est-elle comprise ? »,
  « Temps tenu ») : ne pas les remettre tels quels. Un test fouille les
  dictionnaires, les courriels et l'invitation.
- Une séance traite **jusqu'à 18 pièces en 2 h, 27 en 3 h**, selon la
  taille, le type et la matière des vêtements. Aucune autre estimation de
  quantité ne s'écrit.
- **À domicile, vos vêtements ne quittent pas votre maison.** C'est la
  phrase de la séance à domicile depuis le 6 décembre 2026 : l'ancienne,
  « rien ne quitte votre domicile », ne s'écrit plus, puisque la maison fait
  aussi la collecte et livraison (plus bas, « La collecte et livraison »),
  où les vêtements partent à l'atelier.
- **Aucun jour férié n'est fermé** (décision de l'artisan, 9 novembre
  2026). Les Fêtes — 24, 25, 26 et 31 décembre, 1er janvier — et tous les
  jours fériés suivent l'horaire de la semaine, pour les séances comme pour
  les abonnements. Aucune fermeture automatique ne s'écrit dans le code ; un
  jour de congé se pose dans l'agenda Google de l'artisan (un événement
  « toute la journée » marqué occupé), qui bloque alors les créneaux. Un
  test tient les Fêtes ouvertes.
- **Le client prévoit la planche à repasser**, une prise et environ deux
  mètres carrés ; l'artisan apporte tout le reste (générateur de vapeur,
  fer, pattemouilles, cintres). Le tunnel demande s'il en a une en bon état,
  et la confirmation comme le rappel de la veille le rappellent (plus bas,
  « La planche à repasser »).
- **La première séance est à 50 $** (6 décembre 2026, décision de
  l'artisan : elle remplace la première heure offerte). Une séance de deux
  heures ou plus, une fois par client (empreinte du courriel), jamais sur les
  abonnements ; les pièces à l'unité et les frais de zone s'ajoutent comme
  d'habitude, et les séances suivantes reprennent le prix plein. Le montant
  vit dans les réglages (`firstSessionCents`, colonne `first_session_cents`,
  5 000 par défaut, `FIRST_SESSION_CENTS`), réglable dans l'onglet Réglages
  sous la case de l'offre (`firstHourFree`, nom gardé, qui veut dire
  désormais « l'offre de la première séance est active »). Les textes le
  disent par `{first}` (`fillFirst`, `firstSessionPriceCents`,
  lib/pricing.ts) ; `estimateCents` rend min(prix plein, montant réglé).
- **Le site vend quatre choses** (depuis le 6 décembre 2026) : la collecte
  et livraison, puis, à domicile, les abonnements (cinq depuis le 1er
  novembre 2026), la séance d'essai de deux heures et les pièces à
  l'unité. Une heure de plus se décide sur place, au taux horaire. Les
  anciennes séances de trois et quatre heures, les forfaits et les ajouts
  ne paraissent plus nulle part. S'y ajoute, en second rang, le nettoyage
  à la pièce (29 décembre 2026, plus bas, « Le nettoyage ») : ni le menu ni
  l'accueil n'y mènent.

## Comment le site est fait

Next.js 16 (App Router), Tailwind v4, Postgres chez Neon par HTTP, le tout
sur Vercel. Pas de framework de composants, pas d'ORM : les requêtes sont
écrites à la main, et c'est voulu.

Deux langues sous `src/app/[locale]/` — `fr` et `en`, le français par
défaut. Tout texte visible passe par `src/lib/i18n/`.

**Deux racines, pas de layout au sommet** : `app/[locale]/layout.tsx` pour la
vitrine, `app/admin/layout.tsx` pour l'espace artisan. `<html lang>` se déduit
du segment de langue. Les pages publiques (accueil, Tarifs, Montréal,
conditions, confidentialité) sont préparées à la construction et se
régénèrent toutes les cinq minutes (`revalidate = 300`) ; les routes qui
enregistrent les réglages et les zones appellent `revalidatePath` pour que
le changement paraisse tout de suite. **Un `headers()` ou un `cookies()`
dans l'arbre de `[locale]`, ou dans un composant serveur qu'il rend, remet
tout le site en rendu dynamique** — c'était le cas jusqu'au 19 octobre 2026.
Un `useSearchParams` dans une page préparée doit vivre sous `<Suspense>`.
Conséquence à connaître : `next build` lit les réglages et pose le schéma
(`bootstrap()`) au moment de la construction, contre la base de
l'environnement construit.

Ces pages lisent les réglages par `getSettingsStrict`, jamais par la lecture
tolérante : une régénération qui échoue laisse servir la dernière page
réussie, alors qu'une lecture tolérante y figerait les tarifs et l'horaire
du code. Une base injoignable pendant `next build` fait donc échouer la
construction, et la production reste telle quelle. La lecture se fait une
fois par rendu (`cache` de React) : la racine et la page partagent la même
ligne, ou la même panne.

**Un composant client de la vitrine ne reçoit que ce qu'il affiche.** Tout
ce qu'on lui passe s'écrit dans la page, puis dans son préchargement : sur
l'accueil, le dictionnaire entier pesait 47 Ko, le quart du HTML, jusqu'au
27 octobre 2026. La foire aux questions reçoit ses réponses déjà remplies,
le bloc Contact l'horaire et le texte de zone déjà écrits, et chacun un
objet neuf avec les seules parties du dictionnaire qu'il lit, comme l'en-tête
(`Pick<Dict, …>` : le type seul n'empêche pas de passer `t` entier). Seuls
les tunnels et les pages personnelles (gestion d'une réservation ou d'un
abonnement, retrait de la mesure) reçoivent encore le dictionnaire entier.

Une adresse inconnue sous `/fr` ou `/en` tombe sur `[locale]/[...missing]`,
qui rend la page 404 de la maison, traduite (son HTML serveur est la coquille
d'erreur de Next ; le texte paraît avec le JavaScript, le statut est bien
404). Toute autre « langue » — `/foo.png`, `/api` — est refusée par
`dynamicParams = false` dans la racine, sans rendu ni cache. En local,
`next start` inscrit alors une `NoFallbackError` interne au journal pour
chacune : c'est ce 404 attendu, pas une panne.

### Les modules qui décident

| Fichier | Ce qu'il tranche |
|---|---|
| `lib/settings.ts` | Les réglages, lus en base, avec les valeurs par défaut du code |
| `lib/availability.ts` | Les créneaux libres, la durée et le prix d'une séance ; qui occupe un créneau, et pourquoi il est refusé (`slotVerdict`) |
| `lib/bookings.ts` | La création d'un rendez-vous — c'est **lui** qui engage la maison |
| `lib/travel.ts` | Les secteurs et les zones, les frais de déplacement, le texte de la zone desservie, les conflits de préfixes |
| `lib/areas.ts` | Les quartiers que la maison met en avant (la liste de l'artisan), chacun tenu par ses codes postaux : il ne paraît que si la réservation les accepte tous |
| `lib/pricing.ts` | La grille publiée : blocs, forfaits, abonnements |
| `lib/cycles.ts` | Le calendrier d'un abonnement, en fonctions pures : dates, rang des visites, montant d'un cycle, délai de la veille |
| `lib/subscriptions.ts` | Les abonnements en base, dans l'agenda et par courriel ; la tâche quotidienne |
| `lib/attribution.ts` | D'où vient un client, la question qu'on lui pose, les familles de sources, les robots |
| `lib/visits.ts` | Le journal anonyme des pages vues |
| `lib/google-ads.ts` | Google Ads : le script du `<head>` (consentement refusé d'abord), le choix de la bannière, la conversion « Book appointment » une fois par réservation |
| `lib/google.ts` | OAuth, agenda et Gmail, en `fetch` pur ; un événement déplacé sans jamais le doubler (`moveEvent`) |
| `lib/sms.ts` | Les textos par Twilio, et leurs messages |
| `lib/phone.ts` | Les numéros (E.164, canadiens, lisibles) et la longueur d'un texto en tranches, sans dépendance : l'onglet Messages les importe dans le navigateur |
| `lib/conversations.ts` | Les textos échangés avec chaque client, lus chez Twilio à la demande ; l'envoi depuis l'onglet Messages ; les photos jointes |
| `lib/voice.ts` | Les appels au numéro de la maison : sonnerie du cellulaire, message d'absence, texto après chaque appel, manqué ou répondu |
| `lib/seo.ts` | Ce que lisent les moteurs et les assistants : en-tête de chaque page (titre, description, canonique, hreflang), fiche LocalBusiness, site, FAQ structurée |
| `lib/i18n/seo.ts` | Le titre et la description de chaque page, dans les deux langues, hors des dictionnaires |
| `lib/pages.ts` | Les pages publiques et la date de leur dernière modification : plan du site et IndexNow |
| `lib/indexnow.ts` | Ce qui est signalé à IndexNow (Bing et les autres), et quand |
| `lib/freshness.ts` | Le jour où le contenu public tiré des réglages a changé : plan du site et IndexNow |
| `lib/brand.ts` | Les constantes de la maison, sans aucune dépendance (dont le courriel public `CONTACT_EMAIL`) |
| `lib/services.ts` | Les prestations par défaut et leurs types, sans dépendance : l'admin les importe sans tirer le pilote de base dans le navigateur |
| `lib/retention.ts` | Les durées de conservation promises par la politique, tenues par la tâche quotidienne |
| `lib/board.ts` | La planche à repasser : les trois réponses du tunnel, et lesquelles sont « À contacter » (`boardNeedsContact`), sans dépendance |
| `lib/items.ts` | Les lignes d'une réservation (séance, pièces à l'unité, ancien panier) et l'estimation en fourchette, sans dépendance |
| `lib/llms.ts` | Les fichiers `/llms.txt` (court) et `/llms-full.txt` (détaillé), écrits depuis les réglages et les dictionnaires |
| `lib/pro-sessions.ts` | Les séances NIVEX Pro en atelier : fiches des entreprises, séances et séries, conflits, agenda, courriels au contact, rappel de la veille |
| `lib/pro-shared.ts` | Ce que l'onglet Entreprises partage avec le serveur, sans dépendance : contact non averti (`proBehind`), heures réelles, total par semaine (`weeklyTotals`) |
| `lib/invoices.ts` | Les factures : lignes de chaque source, numérotation, émission, envoi, paiement, envoi automatique à la fin d'une séance, totaux de l'année, export CSV |
| `lib/invoice-shared.ts` | Ce que l'admin partage avec le serveur pour les factures, sans dépendance : totaux et taxes, numéro, libellés des statuts |
| `lib/invoice-pdf.ts` | Le PDF d'une facture (pdf-lib), polices embarquées depuis `lib/invoice-fonts.ts` |
| `lib/partners.ts` | Les partenaires : fiches et codes, lien client ↔ partenaire, primes, bilan mensuel |
| `lib/partners-shared.ts` | Ce que le tunnel et l'admin partagent pour les partenaires, sans dépendance : code, barème, prime d'un client (`bonusOf`), prénom et initiale |
| `lib/partner-pdf.ts` | Le bilan mensuel d'un partenaire, en PDF, au style des factures |
| `lib/pickup-shared.ts` | La collecte, sans dépendance : produits et prix par défaut, zones, créneaux, date de livraison (`deliveryFor`), montant (`quotePickup`), statuts |
| `lib/pickups.ts` | La collecte en base : réglages, commandes, créneaux libres, gestes de l'artisan, photos, messages, facture, rappel de la veille |
| `lib/pickup-plans.ts` | Les abonnements collecte : souscription, passages posés quatre semaines d'avance, livraison au passage suivant, annulation, fin, paiement du mois, rappel |
| `lib/i18n/pickup.ts` | Les textes de `/collecte` et de son formulaire, hors des dictionnaires |
| `lib/cleaning-shared.ts` | Le nettoyage, sans dépendance : la grille, l'express, TPS et TVQ (`quoteCleaning`), le prix figé (`freezeCleaning`), le passage d'une collecte à la grille (`cleaningFromPickup`, `pressingCounts`) |
| `lib/cleaning.ts` | Le nettoyage des visites ajoutées à la main : liste et enregistrement |
| `lib/i18n/cleaning.ts` | Les textes de `/nettoyage` (`/en/cleaning`), hors des dictionnaires |
| `lib/safety-shared.ts` | Le suivi de sécurité, sans dépendance : statut d'une visite, heures des alertes, règle du code, nom d'un appareil |
| `lib/safety.ts` | Le suivi en base : toutes les visites lues de leurs tables, gestes, visites ajoutées, code, appareils, journal, courriels, la vérification (`tick`) |
| `lib/suivi-session.ts` | La session de la page `/suivi` (10 minutes, prolongée à l'activité) |
| `lib/device.ts` | Le témoin d'appareil, l'avis d'un nouvel appareil et le journal des accès |
| `lib/revenue-shared.ts` | Les revenus par client, sans dépendance : entrées, statuts, corrections (`applyAdjustment`), net Square, historique mois par mois, « à compléter » |
| `lib/revenue-calc.ts` | Le calcul en fonctions pures : cycles d'un abonné (`subscriptionCycleEntries`), mois d'un abonnement collecte, totaux, export CSV |
| `lib/revenue.ts` | Les revenus lus dans leurs tables, les corrections et paiements ajoutés (`nivex_payments`), leur journal |

Les tables : `nivex_settings` (une seule ligne), `nivex_bookings`,
`nivex_subscriptions`, `nivex_messages`, `nivex_visits`, `nivex_video_plays`,
`nivex_events`, `nivex_zone_history`, `nivex_migrations`, `nivex_indexnow`,
`nivex_public_content`, `nivex_pro_clients`, `nivex_pro_sessions`, `nivex_invoices`,
`nivex_invoice_counters`, `nivex_invoice_settings`, `nivex_partners`,
`nivex_partner_clients`, `nivex_pickups`, `nivex_pickup_photos`,
`nivex_pickup_settings`, `nivex_pickup_subscriptions`, `nivex_contacts`, `nivex_staff`,
`nivex_safety`, `nivex_safety_visits`, `nivex_safety_marks`, `nivex_devices`,
`nivex_safety_access`, `nivex_payments`, `nivex_payment_log`. Le schéma se pose tout
seul au démarrage, dans `bootstrap()` de `lib/db.ts`, et doit rester
**idempotent** : il s'exécute à chaque instance froide. **Une table neuve se
crée dans un bloc `DO … EXCEPTION WHEN unique_violation / duplicate_table`**,
son index aussi : les trois processus de `next build` posent le schéma
ensemble, et le second à créer la table butait sur le catalogue — la
construction s'arrêtait (vu le 2 novembre 2026 avec `nivex_video_plays`).

Une migration de données qui ne doit passer qu'**une fois** s'inscrit dans
`nivex_migrations` : le nom s'insère et la mise à jour se fait dans la même
instruction (CTE `INSERT … ON CONFLICT DO NOTHING RETURNING`), si bien
qu'une seconde instance froide ne la rejoue jamais, même si l'artisan a
remis l'ancienne valeur entre-temps. `tarif-2026-55` a porté le taux de
50 $ à 55 $, seulement s'il valait encore 50 $. `zones-2026-ab` a ramené
la grille à deux zones (plus bas, « Zones et frais de déplacement »).
`horizon-2026-90` a porté la réservation en ligne à 90 jours à l'avance.
`secteurs-2026-11` a fait entrer Ville de Mont-Royal et Griffintown dans la
grille (plus bas, « Les secteurs desservis »). `samedi-2026-12` a posé le
changement d'horaire du samedi (plus haut, « Un changement d'horaire
daté »). `courriels-2026-11` a noté, sans date, l'horaire que les clients
connaissaient déjà (plus bas, « Avertir le client »). Les noms des formules, eux, ne passent pas par cette table : ils
convergent à chaque démarrage (`formules-2026-11`, plus bas, « Les
abonnements »).

### La vitrine, et ce qui en a été retiré

L'accueil suit l'ordre du 23 octobre 2026, deux fois plus court qu'avant :
héros, la vidéo de présentation (depuis le 2 novembre 2026, plus bas),
déroulement, prestations (cinq cartes d'une phrase, puis les photos
de la galerie sans légende), avant/après (la chemise blanche et le pantalon
de complet), les secteurs desservis (depuis le 13 novembre 2026, plus bas),
tarifs (les cinq abonnements, en cinq cartes qui se rangent
sur une, deux, trois ou cinq colonnes, et la séance d'essai en une ligne), l'histoire en version courte, sept
questions, puis Nous écrire et le bandeau de la première séance. Le menu suit
les sections de la page, « Tarifs » compris (`#tarifs`) ; la grille complète
reste à un clic, et au pied de chaque page.

**Le héros** (24 novembre 2026, demande de l'artisan) : un ivoire uni,
`linen-200`, la teinte de la charte la plus proche de l'ancien fond tel que
l'œil le voyait ; ni cadre filet, ni trame de tissage, ni halos. Sur
l'accueil, l'en-tête ne montre pas NIVEX, ni la signature qui le suit à
partir de la tablette, même la page défilée : le logo du héros porte déjà
le nom. Le lien garde sa place, invisible, si bien que la navigation, la
langue, « Réserver » et le menu ne bougent pas. Les autres pages le
gardent.

**La vidéo de présentation** (2 novembre 2026). Styve présente la maison en
une minute, en français, sous-titres incrustés. Le fichier,
`public/videos/nivex-presentation.mp4` (H.264 et AAC, 1920 × 1080, l'index en
tête pour la lecture en continu), n'est **jamais recompressé** ; son aperçu
est `public/images/nivex-presentation-apercu.jpg`. La durée, la date de mise
en ligne et les chemins vivent dans `lib/video.ts` ; la transcription, mot
pour mot, et sa traduction anglaise, dans `lib/i18n/video.ts`, hors des
dictionnaires. Le lecteur est celui du navigateur (`controls`,
`playsInline`, `preload="none"`, jamais de lecture automatique) : rien de la
vidéo ne part avant l'appui sur lecture. Sur l'accueil, l'aperçu ne se
demande qu'à l'approche de la section, à la largeur qu'il faut (WebP de
19 à 79 Ko par l'optimiseur de Next, `getImageProps`) ; sur la page
`/presentation`, dont il est le premier écran, il est écrit dans la page. La
section suit le héros (`#presentation`, avec sa transcription repliable en
`<details>`), et un lien discret du héros y descend. La page
`/fr/presentation` (`/en/presentation`) a la vidéo pour sujet, ce que Google
exige pour la montrer dans ses résultats : au plan du site avec sa vidéo
(`video: true` dans `PUBLIC_PAGES`), dans `/llms.txt`, pas dans le menu. Le
middleware laisse passer `.mp4` : sans cela, la vidéo partait vers
`/fr/videos/…`, une page introuvable. Le Chromium du conteneur n'a pas les
codecs H.264 et AAC : on éprouve le lecteur en servant une copie WebM à la
même adresse, et le fichier réel avec `ffmpeg` (décodage complet, niveau
sonore).

La page Tarifs tient dans cet ordre : abonnements, séance d'essai, pièces à
l'unité, frais de déplacement par zone (avec la liste des quartiers et la
vérification du code postal, puis le tableau de toutes les zones et de leurs
secteurs, puis, pour chaque zone payante, le coût d'un cycle de chaque
abonnement : « VIP : 400 $ + 60 $ de déplacement, soit 4 visites ×
15 $ », `cycleTravel`), prix de la première séance, cinq conditions au plus.

**NIVEX Pro** (30 novembre 2026, demande de l'artisan) : `/fr/pro` et
`/en/pro`, le pressage en atelier pour les nettoyeurs. Un autre service,
pour une autre clientèle : seul le pied de page y mène (« Pour les
nettoyeurs », « For dry cleaners »), jamais le menu, et l'accueil reste aux
clients à domicile. Le texte est celui de l'artisan, mot pour mot
(`lib/i18n/pro.ts`, hors des dictionnaires) ; un test le compare au texte
qu'il a donné. Ses tarifs sont les siens (13 décembre 2026 : première séance
à 25 $ de l'heure, une fois par nouvel atelier, `PRO_FIRST_RATE` ; ponctuel
à 30 $, quatre heures au moins ; contrat à 28 $, dès dix heures confirmées
par semaine ; au lieu de 35 $ et 32 $), écrits dans ce texte : ils ne
suivent pas le taux des réglages, et rien de la page ne touche aux prix de
la maison. Les tarifs et les disponibilités (les soirs de 18 h à 22 h, le
vendredi et le dimanche toute la journée, en semaine de jour dès janvier
2027) se lisent en deux cartes, puis « Notre cadence » : pièces à l'heure
par équipement et coût par pièce à chaque tarif, calculé depuis les tarifs
(`perPieceCents`), jamais écrit à la main. Ce sont les seuls chiffres de
quantité hors de la capacité des séances à domicile, et ils ne valent que
pour cette page. Le formulaire du bas (`ProForm`, `/api/pro`, `lib/pro.ts`)
ne crée aucune réservation : il envoie un courriel « Demande NIVEX Pro »
(`proRequestNotification`) à `contact@nivexrepassage.ca`, en copie cachée à
`REQUEST_INBOX`, réponse au demandeur, sans accusé de réception ; la page
répond « Merci, je vous rappelle dans les 24 heures. ». La demande se garde
aussi parmi les messages (onglet Messages, même objet), avec les limites et
la durée de conservation du formulaire de contact. Son titre et sa
description, dictés par l'artisan, échappent aux règles des autres pages
(plus bas, « Moteurs de recherche et assistants »).

**Rien de retiré n'est effacé : c'est masqué, pour pouvoir le remettre.**
- Les séances, les forfaits, les ajouts, le contenu d'une séance et la
  comparaison avec le repassage de ménage : drapeaux de `PUBLISHED`
  (`lib/pricing.ts`), rendus par `RetiredSections` quand on les rallume.
- Le ruban (`Marquee`), le protocole (`Protocol`) et la galerie en section
  (`Gallery`) : composants gardés, simplement plus rendus par
  `app/[locale]/page.tsx`.
- Ce que contient une séance (« Chaque séance inclut l'installation et le
  rangement… 1 h 50 de repassage ») : `capacitySetup`, dans
  `lib/i18n/retired.ts`, depuis le 25 novembre 2026. Seules la section
  retirée « Ce que contient une séance » et l'ancienne question de
  l'installation la liraient (`setupSentence`).
- Le décor du héros (dégradé de lin, deux halos d'or, trame de tissage et
  cadre filet double) : `HeroBackdrop`, gardé dans
  `components/home/Hero.tsx`, plus rendu depuis le 24 novembre 2026.
- Leurs textes, et tous les autres textes retirés (les trois questions, les
  six anciennes cartes, les chapitres de l'histoire, les paires avant/après
  du pantalon de velours, du t-shirt et de la veste doublée, les anciennes
  offres), vivent dans `lib/i18n/retired.ts`, **jamais dans
  les dictionnaires** : un dictionnaire part en entier vers les composants
  clients qui le reçoivent tel quel (les tunnels, les pages personnelles),
  et ce qui y dort se lit dans la source HTML — là où un assistant le
  trouverait. Un test y veille.
- Le pantalon de velours paraissait aussi sur la photo du bandeau et sur
  l'image de partage : `bandeau-chemises-16x9.jpg` et
  `app/opengraph-image.jpg` sont recadrés sur les pièces blanches, la photo
  d'origine reste dans `public/images/avant-apres/`.

### L'espace artisan

`/admin`, derrière une session Google. Treize onglets : Sécurité (plus bas,
« Le suivi de sécurité »), Rendez-vous,
Collectes, Abonnés, Entreprises, Factures, Revenus par client, Partenaires, Messages, Visites, Réglages, Zones et frais, Connexion. Presque
tout ce qui est commercial s'y règle — tarifs, horaire, prestations,
secteurs, zones et frais. L'onglet Messages porte en haut les textos
échangés avec les clients (plus bas, « Les textos »), puis les messages du
formulaire de contact.

**Avertir le client** (27 novembre 2026, demande de l'artisan : dix
déplacements d'une visite valaient au client dix courriels et dix textos).
Chaque geste de l'artisan qui écrit au client porte une case « Avertir le
client » :
- **cochée par défaut** pour ce qui pose des visites : nouvel abonnement,
  série suivante, visite replacée ; et, depuis le 2 décembre 2026 (décision
  de l'artisan), pour **toute annulation** : une séance à domicile, une
  visite d'abonné, une séance entreprise (une seule ou toute la série). Le
  client reçoit le courriel d'annulation et un texto ;
- **décochée par défaut** pour ce qui les change sans les retirer : déplacer
  une visite ou une séance, mettre fin à un abonnement.

Décochée, le client ne reçoit **ni courriel ni texto** ; l'artisan reçoit un
avis à `REQUEST_INBOX` (`ownerQuietChange`, « Client non averti — … »), ou
sa fiche d'abonnement le dit. Cochée, rien ne change : les mêmes messages
qu'avant. La case ne vaut que pour l'artisan : un client qui réserve,
s'abonne, déplace ou annule lui-même reçoit toujours ses messages, et une
requête sans la case (une page restée ouverte d'avant) avertit le client,
comme avant. Une visite ramenée, case cochée, à l'heure que le client
connaît déjà ne lui envoie rien.

Quand l'artisan a fini, **« Envoyer la confirmation au client »** (sur
chaque fiche de l'onglet Rendez-vous, et sur chaque abonné) envoie un seul
courriel, sans texto, avec l'horaire tel qu'il est : une séance reçoit sa
confirmation (ou son avis d'annulation) ; un abonné, l'horaire à jour
(`subscriptionUpdate`) — ce qui a changé depuis son dernier courriel
(déplacée, l'ancienne heure barrée ; annulée ; ajoutée), puis ses six
prochaines visites avec l'heure. Un abonné qui n'a encore rien reçu reçoit
sa confirmation d'abonnement ; un abonnement terminé, l'avis de fin. Un
déplacement annoncé plus tard part de l'heure que le client connaît, pas
de celle d'avant le dernier clic.

**Le dernier courriel au client** se note sur chaque rendez-vous
(`client_emailed_at`, `client_email_kind`, `client_emailed_for` : quand,
pourquoi, et l'heure de séance annoncée, nulle pour une annulation ;
`noteClientEmail`) : confirmations, déplacements, annulations,
remplacements, rappels de la veille, horaire à jour, fin d'abonnement. Le
remerciement d'après la séance ne compte pas : il ne dit pas d'horaire.
`clientBehind` en déduit qu'un client n'a pas l'horaire actuel d'un
rendez-vous à venir (une autre heure, rien reçu, ou une annulation qu'il
ignore) : « client non averti » sur la visite, « Le client n'a pas
l'horaire actuel » sur la fiche, le nombre de changements sur l'abonné.
Les rendez-vous d'avant la note ont reçu, une fois (`courriels-2026-11`),
l'horaire de leur confirmation sans date (`legacy`) ; un rendez-vous resté
muet (Google débranché) n'a rien, et le bloc « Muet » le rattrape.

**Les séances NIVEX Pro en atelier** (1er décembre 2026, demande de
l'artisan). L'artisan inscrit lui-même les séances qu'il fait chez les
nettoyeurs (`lib/pro-sessions.ts`, `/api/admin/pro`). Rien de public : ni
page, ni tunnel, ni texte des dictionnaires.
- **Onglet Entreprises** (`BusinessPanel`) : une fiche par commerce — nom,
  adresse de l'atelier, contact, téléphone, courriel, tarif convenu
  (ponctuel ou contrat, `PRO_RATES`, ceux du texte de l'artisan dans
  `lib/i18n/pro.ts`, un test les compare ; ou un autre montant), notes,
  langue des courriels, rappel de la veille. La fiche liste ses séances et le
  **total par semaine** (lundi à dimanche) des heures réelles et de leur
  montant, chaque séance à son tarif, sans taxe ; une séance commencée sans
  arrivée ni départ inscrits est « à inscrire » et n'entre pas dans le
  montant (`weeklyTotals`). Une fiche se supprime avec ses séances, une fois
  ses séances à venir annulées.
- **« Nouvelle séance entreprise »**, dans l'onglet Rendez-vous ou sur la
  fiche : entreprise, date, début, fin (le même jour, de 30 minutes à
  16 heures), tarif prérempli et modifiable, notes, « Répéter chaque
  semaine » jusqu'à une date (53 semaines au plus, `series_id`). Ni l'horaire
  d'ouverture ni la grille ne s'y appliquent. Refusée si elle chevauche un
  rendez-vous à domicile ou une autre séance entreprise (contrainte
  d'exclusion `nivex_pro_sessions_no_overlap` entre séances entreprises) ;
  un rendez-vous à domicile à moins d'une heure de route l'arrête d'un
  avertissement, que l'artisan passe (« Inscrire quand même », `force`).
  Modifier ou annuler : cette séance, ou toute la série (ses séances à
  venir, qui gardent leurs jours).
- **L'horaire** : dans l'onglet Rendez-vous, les séances entreprises se
  rangent avec les séances à domicile, à leur heure, en carte à l'encre
  (bande à gauche, étiquette « Entreprise » en noir chaud) : la charte n'a
  pas d'autre couleur. Dans l'agenda Google, un événement par séance, en
  graphite (`colorId` 8), sans invité ; il suit chaque geste sans jamais se
  doubler (`moveEvent`), et une séance que l'agenda n'a pas suivie
  (`calendar_ok` faux) se remet à jour par la tâche du matin ou « Remettre
  dans l'agenda ».
- **Le blocage** : `loadBusy` et `loadOccupations` (lib/availability.ts)
  lisent les séances entreprises confirmées et les élargissent de la
  **marge de trajet** (`proBlock`, `settings.proTravelMinutes`, colonne
  `pro_travel_minutes`, 1 h par défaut, `PRO_TRAVEL_MINUTES`) : une séance de
  18 h 15 à 22 h 15 ferme la réservation en ligne de 17 h 15 à 23 h 15,
  tunnel, écriture d'une séance et visites d'abonné comprises. La marge se
  règle dans l'onglet Entreprises (0 à 4 h, par quarts d'heure,
  `setProTravel`, 2 décembre 2026) et vaut aussitôt, pour toutes les
  séances ; ni l'onglet Réglages ni `publicSettings` n'y touchent. Le
  battement ordinaire (`bufferMinutes`) s'y ajoute ensuite : `proBlock`
  n'élargit que de ce qui manque pour atteindre la marge. C'est le seul
  point où les séances entreprises touchent aux réservations à domicile.
  **Premier arrivé, premier servi** : une séance entreprise qui chevauche un
  rendez-vous à domicile est refusée (il faut d'abord annuler ou déplacer
  l'autre) ; dans la marge sans chevauchement, l'admin avertit et l'artisan
  peut passer (« Inscrire quand même », décision du 2 décembre 2026).
- **Avertir le client** : cochée pour une nouvelle séance et pour une
  annulation (2 décembre 2026 : courriel et texto `SMS.proCancelled`,
  numéros canadiens seulement), décochée pour une modification. Cochée, un
  seul courriel au contact pour
  tout le geste, série comprise (`proSessionEmail` : date, heures, adresse
  de l'atelier, tarif horaire), en copie cachée à
  `contact@nivexrepassage.ca` et à `REQUEST_INBOX`. Jamais de texto à la
  confirmation. Chaque séance note le dernier courriel du contact
  (`client_emailed_*`, avec la fin annoncée), d'où « Non averti » sur la
  carte (`proBehind`) ; « Envoyer la confirmation » (cette séance, ou toute
  la série) envoie l'horaire tel qu'il est : confirmation, horaire mis à
  jour (l'ancienne heure barrée) ou annulation (`proEmailKind`).
- **Le rappel de la veille**, par courriel et par texto (`SMS.proReminder`,
  numéros canadiens seulement), part avec la tâche du matin quand la fiche
  le demande (`runProDaily`), réservé en base avant l'envoi.
- **Les heures réelles** : l'arrivée et le départ, sur chaque séance ; un
  départ avant l'arrivée passe au lendemain.
- Ces fiches sont des dossiers d'affaires entrés par l'artisan, pas des
  données collectées par le site : la politique de confidentialité ne les
  décrit pas, et la tâche du matin ne les efface pas.

**Les factures** (1er décembre 2026, demande de l'artisan). Toutes les
séances se facturent depuis l'admin, en PDF envoyé par courriel
(`lib/invoices.ts`, `/api/admin/invoices`).
- **Le PDF** (`lib/invoice-pdf.ts`, pdf-lib) reprend les factures que
  l'artisan faisait à la main : bande verte, « NIVEX » en Cormorant vert
  `#264A38`, tableau à en-tête vert, total sur fond crème `#F5F1E8` sous un
  filet or `#BBA46D`, texte en Jost `#28201A`. **Ces couleurs sont les siennes
  et ne valent que pour ce document** : l'admin et le site gardent la charte.
  Les polices sont embarquées en base64 (`lib/invoice-fonts.ts`, refait par
  `node tools/invoice-fonts.mjs`, licence OFL), réduites aux signes latins ;
  un signe absent perd son accent. Blocs « De » (NIVEX, `FOUNDER`, téléphone
  en `450-367-6231`, `CONTACT_EMAIL`, le domaine) et « Facturé à », « Petit
  fournisseur, non inscrit aux fichiers de la TPS et de la TVQ. » sous le
  total, « Merci de votre confiance. », pied de page. En anglais pour un
  client anglophone.
- **La numérotation** : une seule série, `NIV-AAAA-NNN`, qui repart à 001
  chaque année (`nivex_invoice_counters`). NIV-2026-001 a été faite à la
  main : le compteur de 2026 part de 002 (`MANUAL_LAST`). Le numéro se donne
  à l'**émission** (premier envoi ou premier téléchargement), dans la même
  instruction que le compteur, et seulement si la facture est encore un
  brouillon : un aperçu ne consomme rien, un second clic non plus.
  `(year, seq)` est unique ; « Prochain numéro » (onglet Factures) peut
  sauter des numéros, jamais revenir sur un numéro donné. Une facture émise
  ne se modifie plus et ne se supprime jamais : on l'annule (elle garde son
  numéro, statut « Annulée ») et on en refait une. Seul un brouillon, sans
  numéro, s'efface.
- **Les statuts** : Brouillon, Émise (téléchargée, pas envoyée par le
  site), Envoyée (date), Payée (date et mode : comptant, Interac, carte,
  autre), Annulée.
- **Les lignes, depuis la source**, recopiées dans la facture avec le
  destinataire (une réservation anonymisée ne réécrit pas une facture) :
  - à domicile : la séance au prix plein, puis la remise de la première
    séance : « Prix de la première séance (une seule fois, sur votre
    première réservation) », depuis le prix plein que la réservation garde
    sur sa ligne `session` (`fullCents`) ; une réservation d'avant le
    6 décembre 2026 garde l'ancienne ligne « Première heure offerte… »
    (prix plein retrouvé de `estimate_cents`, si `first_hour_free`) ; le temps de plus décidé sur place au
    même taux, les pièces à l'unité, les frais de la zone ; le nombre de
    pièces repassées dans le détail. Paiement sur place ;
  - abonné : une facture par **cycle** (4 visites pour VIP et Prestige, 2
    pour Premium Plus, 1 pour Essentiel et Premium), « Abonnement VIP ·
    cycle 3 » au montant du cycle (`amountOfCycle`), les dates de ses
    visites, puis les frais de déplacement **une ligne par visite**, à sa
    date (« Frais de déplacement », « Zone B · visite 1 sur 4 », 15,00 $),
    jamais fondus dans la formule (demande de l'artisan). Échéance : la
    première visite du cycle ;
  - entreprise : une ligne par séance, l'horaire prévu, les heures réelles
    (ou prévues, dit la ligne, tant qu'elles ne sont pas inscrites) au tarif
    de la séance. Échéance : sept jours ; virement Interac. « Facturer la
    semaine » (tableau des heures de la fiche) regroupe les séances
    commencées et pas encore facturées ; une séance n'est jamais sur deux
    factures en cours.
- **« Voir la facture »** sur chaque séance, cycle ou semaine : la facture
  en cours, ou un brouillon rempli. L'éditeur montre l'aperçu PDF et laisse
  modifier, tant que c'est un brouillon, le destinataire, les lignes, les
  montants, l'échéance et une note. « Envoyer la facture » (le PDF joint,
  copie cachée à `contact@` et à `REQUEST_INBOX`, objet « Facture NIVEX
  NIV-… », le texte de l'artisan mot pour mot : `invoiceEmail`),
  « Télécharger le PDF », « Marquer comme payée ».
- **« Envoyer la facture : oui / non »** : sur la fiche d'une entreprise
  (avec « une facture par séance » ou « par semaine ») et sur un abonné, à
  « non » par défaut ; sur chaque rendez-vous à domicile, à « oui » par
  défaut (décision de l'artisan, 1er décembre 2026 : `home_auto`, réglable
  dans l'onglet Factures ; chaque rendez-vous garde son propre choix). À « oui »,
  la facture part quand la séance est **terminée** : à domicile, le nouveau
  bouton « Séance terminée » (pièces, temps de plus, paiement reçu sur
  place ; `completed_at`) ; abonné, « Visite effectuée » sur la première
  visite du cycle ; entreprise, les heures réelles inscrites (à la semaine :
  quand toutes les séances de la semaine les ont). À « non », rien ne part.
  Ces colonnes (`completed_at`, `invoice_auto`) ne servent qu'à la
  facturation : la réservation ne les lit pas.
- **Les pièces repassées** (2 décembre 2026, demande de l'artisan), par
  catégorie : Chemises, Pantalons, Robes, Vestes, Draps, Nappes, Autres
  (avec un texte, « 3 polos, 1 jupe »). Toutes facultatives, le total se
  calcule (`cleanPieces`, `piecesText`, lib/invoice-shared.ts). Elles
  s'inscrivent sur la séance : « Séance terminée » à domicile
  (`nivex_bookings.pieces`), « Visite effectuée » pour un abonné (même
  colonne, `setVisitPieces`), avec les heures réelles pour une entreprise
  (`nivex_pro_sessions.pieces`). La ligne de la séance les porte
  (`InvoiceLine.pieces`, une entrée par séance, ou par visite pour un cycle),
  et le PDF les montre dans un encadré « Pièces repassées » sous la ligne
  (« Chemises 12 · Pantalons 4 · Draps 2 · Total : 18 pièces ») ; une
  facture de plusieurs séances ajoute le total de toutes. Une catégorie vide
  n'apparaît pas. Une information seulement : le prix n'en dépend jamais.
  L'éditeur les modifie tant que la facture est un brouillon, et un
  brouillon reprend ses lignes quand la séance reçoit ses heures ou ses
  pièces (`refreshDraftFor`). La facture d'un cycle part à sa première
  visite : elle ne porte que les pièces déjà inscrites. L'ancien nombre
  unique (`meta.pieces`) se lit encore dans le détail de la ligne.
- **La confirmation de paiement** (2 décembre 2026) : « Marquer comme
  payée » porte une case, cochée, « Envoyer la confirmation de paiement au
  client » ; et une facture payée, un bouton qui l'envoie ou la renvoie
  (`sendPaymentReceipt`, `paymentReceiptEmail`). Un courriel : montant reçu,
  moyen de paiement, date de réception, numéro, la facture acquittée jointe,
  copie cachée à la maison ; `receipt_sent_at` le note. La facture reste
  payée si le courriel échoue.
- **Un cycle payé l'est dans les deux onglets** : « Marquer comme payée »
  coche « Paiement reçu » dans Abonnés (`setPaid`), et l'inverse
  (`syncCyclePaid`, dans la route des abonnés).
- **Les taxes** : désactivées (petit fournisseur). L'onglet Factures les
  active avec les deux numéros d'inscription ; TPS 5 %, TVQ 9,975 %, chacune
  arrondie au cent, figées à l'émission (`taxes`) : une facture émise ne
  change pas.
- **L'onglet Factures** : encaissé de l'année et des douze derniers mois
  (factures payées, plus « Encaissé hors du site » de l'année, saisi à la
  main : NIV-2026-001 et ce qui précède), facturé sur douze mois, à
  encaisser ; un avertissement dès 25 000 $ sur le plus élevé de l'encaissé
  et du facturé, une alerte à 30 000 $ (le seuil du petit fournisseur compte
  les ventes de quatre trimestres) ; la liste, ses filtres (type, statut,
  mois), l'export CSV (point-virgule, virgule décimale, aucune formule).
- **Conservation** : six ans après la fin de l'année d'émission (Revenu
  Québec et l'ARC), puis effacée par la tâche du matin
  (`INVOICES_RETENTION_YEARS`) ; un brouillon, trois ans. La politique de
  confidentialité le dit (1er décembre 2026).

**Les partenaires** (5 décembre 2026, demande de l'artisan). Des
partenaires (une boutique, Diamo Uomo, code DIAMO) recommandent des clients
sous un code ; chaque client recommandé vaut une prime, une seule fois
(`lib/partners.ts`, `/api/admin/partners`).
- **Onglet Partenaires** (`PartnersPanel`) : une fiche par partenaire — nom,
  code (lettres, chiffres, tirets, unique sans tenir compte des majuscules,
  `normalizeCode`), contact, téléphone, courriel, actif oui/non (inactif, le
  code n'est plus reconnu), barème modifiable (Forfait Cortège 50 $,
  Essentiel, Premium ou Premium Plus 100 $, VIP 200 $, Prestige 300 $ par
  défaut). Le **lien partenaire** (`/fr/reserver?code=DIAMO`, et `/en/`), un
  bouton « Copier » et son code QR en PNG (`/api/admin/partners/qr`, paquet
  `qrcode`). Un partenaire qui a des clients ne se supprime pas : il se
  désactive.
- **Le champ « Code partenaire » / « Partner code »**, facultatif, dans les
  deux tunnels (séance et abonnement, `PartnerCodeField`), prérempli par le
  lien (gardé pour la visite dans `sessionStorage`, de `/reserver` à
  `/abonnement`). Il se vérifie à la saisie (`/api/partner-code`, qui ne dit
  que oui ou non, jamais le nom) : « Ce code n'est pas reconnu. » sans rien
  bloquer. Le serveur le relit après la création (`linkFromCode`, qui ne lève
  jamais) : **aucun prix ne change**, le prix de la première séance suit sa
  règle. Le code valide se note sur la ligne (`partner_code`).
- **Un client** (son courriel, `nivex_partner_clients`, unique) **reste lié
  au premier partenaire** qui l'a recommandé. La ligne « Code partenaire » de
  chaque rendez-vous (onglet Rendez-vous) et de chaque abonné (onglet Abonnés)
  le montre, et l'artisan l'ajoute ou le corrige (`setClientPartner`, refusé
  une fois la prime versée) ; « Ajouter un client recommandé » pour un client
  venu par téléphone ou un Forfait Cortège.
- **La prime** (`bonusOf`), une seule fois par client : un abonnement la rend
  due à son **deuxième cycle payé** (`paid_cycles`, « Paiement reçu » ou
  facture payée) ; un **Forfait Cortège**, que l'artisan inscrit sur la fiche
  du client (date) et ne se vend pas sur le site, quand sa séance est marquée
  faite ; une **séance d'essai** n'en vaut pas, et le client reste lié (s'il
  s'abonne, la prime de l'abonnement). Statuts : Sans prime, En attente
  (« 1 paiement sur 2 »), À verser, Versée (date ; montant et service figés).
- **Le bilan mensuel** d'un partenaire, en PDF (`/api/admin/partners/report`,
  `partner-pdf.ts`), **remis au partenaire** : clients recommandés du mois,
  primes à verser, primes versées du mois. De chaque client, **le prénom et
  l'initiale du nom seulement** (`firstNameInitial`), jamais l'adresse, le
  courriel ni le téléphone ; la politique de confidentialité le dit (« Code
  partenaire — … », 5 décembre 2026).
- **Conservation** : le lien suit le sort des rendez-vous du client ; quand
  aucun ne porte plus son courriel en clair et qu'il a plus de trois ans, il
  perd le nom et le courriel, et garde le partenaire, le service et la prime
  (`purgeExpired`).

**Les revenus par client** (27 décembre 2026, demande de l'artisan). Onglet
« Revenus par client » (`RevenuePanel`, `/api/admin/revenue`) : ce que chaque
client a rapporté depuis le début. **Rien ne paraît hors de l'admin** : ni
vitrine, ni courriel, ni page de suivi (un test fouille ces fichiers).
- **Les montants se lisent dans leurs tables**, à chaque affichage
  (`loadRevenue`) : une séance à domicile, sa facture ou, sans facture,
  l'estimation et les frais ; un abonné, **un montant par cycle**
  (`subscriptionCycleEntries` : 4 visites pour VIP et Prestige, 2 pour
  Premium Plus, 1 pour Essentiel et Premium ; une visite annulée prolonge le
  cycle sans en compter un de plus), « à encaisser » dès sa première visite,
  encaissé à « Paiement reçu » ; une collecte, son montant recalculé, payée
  avec la commande ; un abonnement collecte, un montant par mois ; une séance
  en atelier, les heures réelles (ou prévues) au tarif de la séance, payée
  par sa facture.
- **Le total ne compte que l'encaissé.** « À venir » : le prévu et l'à
  encaisser. Le pourboire est à part. Montants avant taxes, taxes de la
  facture quand elles existent. « Net » : Square moins 1,5 %
  (`SQUARE_FEE_BPS`, le chiffre de l'artisan). **Le site ne parle pas à
  Square** : c'est un mode de paiement qu'il choisit.
- **Ce que l'artisan corrige ou ajoute** s'écrit dans `nivex_payments` :
  montant (60 $ au lieu de 55 $), taxes, pourboire, mode, date, note
  (`source_key` : `b:`, `sub:<id>:<cycle>`, `pk:`, `pps:<id>:<mois>`,
  `pro:`), « Payé » noté ici, « Retirer » (offert, jamais payé) ; et
  « Ajouter un paiement » (`source_key` nul). « Payé » sur un cycle passe
  par « Paiement reçu » (`setPaid`, la facture suit), sur un mois de collecte
  par le sien ; une entrée payée par sa facture ou sa commande se décoche
  dans son onglet. Chaque geste va au journal (`nivex_payment_log`, avant et
  après).
- **Provenance** : partenaire d'abord, puis la première réservation
  (`bookingGroup`) ou la collecte (`groupOfSource`). « Apporté par » sur la
  fiche passe par `setClientPartner`. Les partenaires : clients apportés,
  encaissé, primes à verser et versées, net.
- « À compléter » : séances passées sans paiement noté, ou sans montant.
  L'export du mois en CSV (point-virgule, virgule décimale, jamais de
  formule).
- **Conservation** : six ans après la fin de l'année, comme une facture
  (`purgeExpired`) ; la politique le dit (27 décembre 2026).

### Les adresses courriel

Le site affiche partout `contact@nivexrepassage.ca` (`CONTACT_EMAIL`) : pied
de page, Contact, documents légaux, fiche LocalBusiness, adresse de réponse
des courriels aux clients. Cette adresse ne reçoit rien elle-même : ImprovMX
la renvoie vers le Gmail de l'artisan (enregistrements MX et SPF dans la zone
DNS d'OVH, où le domaine est acheté). Les courriels partent toujours du compte
Google branché ; les avis internes vont à `REQUEST_INBOX`.

L'accusé de réception du formulaire de contact est un **texte fixe** — ni le
nom ni le message de l'expéditeur — et il est plafonné à `ACK_DAILY_CAP` par
jour : sans cela, le formulaire servait à envoyer n'importe quel texte,
depuis le Gmail de l'artisan, à n'importe quelle adresse. Le nom d'un
destinataire passe par `displayName`, qui l'encode : une virgule ou des
chevrons ne peuvent plus ajouter d'adresse. Un message se supprime depuis
l'onglet Messages, sur demande de son auteur.

## La collecte et livraison

Décidée le 6 décembre 2026 (demande de l'artisan) : NIVEX ramasse les
vêtements, les repasse (nettoyage en option, depuis le 29 décembre 2026 ; avant, un lavage) et les rapporte, pliés sur carton
ou sur cintre. Le service le plus mis en avant du site : le héros de
l'accueil (« Nous ramassons, nous repassons, nous vous rapportons. »,
« Réserver une collecte », puis « Nous repassons aussi chez vous »), la
première carte des prestations, le premier lien du menu. L'ancien héros dort
dans `lib/i18n/retired.ts` (`heroHome`).

- **Pages** : `/fr/collecte` et `/en/collecte` (étapes, prix, zone avec la
  vérification du code postal, ce qui est pris et refusé, conditions
  `#conditions`), au plan du site ; `/collecte/reserver`, le formulaire, en
  rendu à la visite, hors du plan du site comme les autres tunnels. Titres
  dictés : « Collecte et livraison de repassage à Montréal et sur la
  Rive-Sud | NIVEX » ; la description reprend le sous-titre. Un `Service`
  schema.org sur `/collecte`, une offre dans la fiche LocalBusiness, une
  section dans `/llms.txt`.
- **Les réglages** (`nivex_pickup_settings`, onglet Collectes, Réglages) :
  produits (prix, supplément de lavage, linge plat jamais sur cintre, actif ;
  l'artisan en ajoute ; depuis le 7 décembre 2026, chemise 4 $ et lavage
  2,50 $ la pièce, la parure de draps à 3 $, migration unique
  `collecte-prix-2026-12`, seulement là où valaient encore 5 $ et 1,50 $), cintre sous housse (1 $, 10 pièces au plus), frais
  zone A 8 $, zone B 20 $, **offerts dès 100 $** de commande, aucune taxe,
  zones par débuts de code postal (le plus long l'emporte : la Rive-Sud et le
  centre de l'île en A, le reste de l'île en B, Laval dehors ; c'est une
  autre grille que celle des séances), créneaux de collecte et de livraison
  par jour (vendredi et dimanche toute la journée, en trois plages ; les
  autres jours 17 h 30 – 21 h 30), délais. Rien de ces nombres ne s'écrit
  dans un texte : `delayFill` remplit « 24 heures » et « 3 à 4 jours
  ouvrables » (`cleaningDelayText`). Le supplément de lavage des produits
  ne sert plus aux nouvelles commandes (figé à 0) : le nettoyage suit la
  grille.
  L'adresse de l'artisan ne s'écrit nulle part.
- **La livraison** se déduit de la collecte (`deliveryFor`) : sans
  nettoyage, le premier créneau au moins 24 heures après le début de la
  collecte ; avec nettoyage, le premier créneau du quatrième jour ouvrable
  (`addBusinessDays`, samedi et dimanche sautés, aucun jour férié). Le client choisit la
  collecte, la livraison s'affiche.
- **Le formulaire** : pièces approximatives par catégorie, lavage, plié ou
  cintre, parfum, col amidonné, « Mes vêtements sont propres et secs. »
  (exigé sans lavage), adresse et lieu de dépôt, créneau, coordonnées, code
  partenaire, commentaire, conditions. L'estimation se lit en direct ; le
  serveur recalcule tout (`createPickup`). Hors zone : « Cette adresse est
  hors de notre zone pour l'instant. Écrivez-nous ou appelez-nous au
  450-367-6231. »
- **Un seul horaire** : une commande tient son créneau de collecte tant
  qu'elle n'est pas ramassée, et son créneau de livraison tant qu'elle n'est
  pas livrée (`pickupLegs`, lu par `loadBusy`) ; une séance à domicile ne s'y
  pose pas, et une séance, une séance entreprise ou un événement de l'agenda
  retire le créneau de collecte qui le croise (battement compris). Les
  commandes entre elles ne se ferment pas : une tournée en prend autant qu'il
  en vient. Premier arrivé, premier servi.
- **L'onglet Collectes** : Commandes (statuts Réservée, Ramassée, En
  traitement, Prête, Livrée, Payée ; bordereau, pièces reçues, lavées et sur
  cintre, options, défauts en texte et en photos, lieu de dépôt ; le montant
  se recalcule sur les pièces reçues), Tournée du jour (au téléphone :
  adresse vers Google Maps, appel, texto, Ramassée ou Livrée d'un geste),
  Réglages. Une commande payée ou annulée se lit sans se modifier.
- **Les messages**, signés « L'équipe NIVEX » : confirmation (courriel et
  texto) et avis à l'artisan ; rappel de la veille (tâche du matin) ;
  « Prête », case « Avertir le client » cochée ; livraison déplacée, case
  décochée ; annulation, case cochée. « Livrée » envoie la facture quand la
  commande le demande (oui par défaut) ; « Payée » la marque payée, Interac
  ou comptant, avec la confirmation de paiement.
- **La facture** passe par le même système (`pickupDraft`, source
  `pickup`) : une ligne par produit, le lavage, le cintre, les frais, le
  numéro de bordereau ; échéance à la livraison.
- **Conservation** : les photos de défauts sont effacées 90 jours après la
  livraison ; la commande est anonymisée trois ans après, comme un
  rendez-vous. Les conditions et la politique de confidentialité le disent
  (6 décembre 2026).

**Les abonnements collecte** (7 décembre 2026, demande de l'artisan,
`lib/pickup-plans.ts`). Quatre formules, dans les réglages de la collecte
(`plans`, onglet Collectes, Réglages ; une config enregistrée sans elles
prend celles du code) : Collecte 10 (5 chemises toutes les deux semaines,
50 $ par mois), Collecte 20 (5 chaque semaine, 100 $), Collecte 40 (10
chaque semaine, 175 $), Collecte Maison (10 chemises et 1 parure chaque
semaine, 260 $). Un mois compte **quatre semaines** (`PLAN_CYCLE_WEEKS`) ;
un passage annulé ne compte pas et le mois se prolonge (`passageRanks`).
Frais : compris en zone A, 10 $ par passage en zone B (`planFeeBCents`).
Options : pantalon au lieu d'une chemise +2 $, cintre 1 $ la pièce. Le
lavage (2,50 $ la pièce) n'est plus offert aux nouveaux abonnés depuis le
29 décembre 2026 (le serveur le force à faux) ; ceux d'avant le gardent,
figé dans leur ligne, et leurs courriels disent encore « Avec lavage ». Le montant du mois (`quotePlan`) et les
prix sont figés à la souscription (`plan` jsonb). Le mois se règle au
premier passage ; « Paiement reçu » par mois (`paid_cycles`).
- **Le tunnel** : `/fr/collecte/abonnement` (`?formule=collecte-40`), en
  rendu à la visite, hors du plan du site. Formule, options, adresse,
  créneau du premier passage (`/api/pickups/plans/slots` : chaque passage
  des quatre premières semaines doit être libre), coordonnées, code
  partenaire. `/api/pickups/plans` : pot de miel, 2 par courriel et par
  jour, un abonnement actif par téléphone, 6 par jour pour le site. Les
  formules paraissent sur `/collecte` (`#abonnements-collecte`) et sous le
  tunnel `/abonnement` (`PickupPlanCards`).
- **Les passages** sont des commandes de `nivex_pickups` (`subscription_id`,
  `seq`, montant 0, sans facture automatique), au même jour et au même
  créneau. Posés quatre semaines d'avance (`AHEAD_DAYS`), complétés par la
  tâche du matin (`runPickupPlansDaily`) ; un index unique
  (`subscription_id`, `seq`) empêche un double passage. Chaque passage
  rapporte les vêtements du précédent : sa livraison est le passage actif
  suivant (`relinkDeliveries`), et le premier ne fait que ramasser. Ils
  bloquent l'horaire comme une collecte ; un passage posé par la tâche sur
  un autre rendez-vous avertit l'artisan. Un événement « Passage · … » à
  l'agenda, « Disponible ».
- **Les messages**, signés « L'équipe NIVEX » : confirmation (courriel et
  texto) et avis à l'artisan, rappel de la veille (le paiement au premier
  passage d'un mois non réglé), passage annulé (« Avertir le client »
  cochée), fin d'abonnement (décochée, `quietNotice` à l'artisan).
- **L'admin** : sous les abonnés à domicile (onglet Abonnés,
  `PickupPlansSection`, `/api/admin/pickup-plans`) : formule, jour, mois en
  cours, passages, « Paiement reçu », Annuler un passage, Mettre fin. Les
  passages ne paraissent pas dans les commandes de l'onglet Collectes, mais
  dans la tournée du jour.
- **Conservation** : un abonnement terminé est anonymisé trois ans après son
  dernier passage (`purgeExpired`) ; la politique et les conditions le
  disent.

## Le nettoyage

Décidé le 29 décembre 2026 (demande de l'artisan) : un service secondaire,
le nettoyage à la pièce, confié à un nettoyeur partenaire **qui n'est nommé
nulle part** sur le site. Le repassage garde la première place : ni le menu
ni l'accueil n'y mènent, seulement le pied de page (« Nettoyage »,
« Cleaning »), Tarifs et la collecte (`CleaningLink`).

- **La page** : `/fr/nettoyage` et `/en/cleaning` (deux chemins pour une
  page : `enPath` dans `PUBLIC_PAGES`, `localePath`, `swapLocalePath` pour le
  lien de langue, `pageMeta` reçoit `{fr, en}` ; `next.config.ts` renvoie en
  308 `/en/nettoyage` et `/fr/cleaning`). En tête de la grille, « Prix avant
  taxes (TPS et TVQ en sus) », et « + taxes » à côté de chaque prix ; puis
  cinq conditions : délai (3 à 4 jours ouvrables, express en 24 à 48 h à
  +20 %), les abonnés Premium Plus, VIP et Prestige (`CLEANING_PLAN_KEYS`,
  noms lus par clé) dont les vêtements partent pendant une séance et
  reviennent à la suivante sans frais, sinon la collecte à ses tarifs (lus
  dans l'onglet Collectes, plus taxes), chemises prétraitées, reprise
  gratuite sous 5 jours. Un `Service` schema.org, une section dans
  `/llms.txt` (délai et taxes) et la grille dans `/llms-full.txt`.
- **La grille** est une constante (`CLEANING_GROUPS`, huit familles,
  lib/cleaning-shared.ts), pas un réglage : la changer, c'est changer le
  code et avancer la date de la page. Chaque ligne d'une commande garde son
  prix (`freezeCleaning`).
- **Les taxes** : TPS 5 % et TVQ 9,975 %, chacune arrondie au cent, **sur le
  nettoyage seulement**. Le repassage et les frais restent sans taxe ; le
  sous-total du nettoyage compte pour la gratuité de la collecte
  (`extraCents` de `quotePickup`). Les factures, elles, suivent leurs
  propres réglages de taxes (onglet Factures).
- **La collecte « Avec nettoyage »** remplace l'ancien lavage : les pièces
  qui ont leur équivalent dans la grille y passent (`PICKUP_TO_CLEANING` ; une
  parure, deux draps et deux taies), les autres restent au repassage. Plus
  de colonne « Lavage » sur `/collecte` : un seul prix, celui de la grille.
- **L'admin** : sur chaque commande, une section « Nettoyage »
  (`CleaningEditor`) : quantités par famille, express, et « Coût
  nettoyeur », jamais montré au client (ni courriel, ni facture, ni texto,
  ni page) ; le montant donne sous-total, TPS, TVQ, total, puis coût et
  marge. Collectes → « Nettoyage des visites » (`ManualCleaning`) fait de
  même pour les visites ajoutées à la main (`nivex_safety_visits.cleaning`),
  que le suivi de sécurité ne lit jamais. Colonnes `cleaning` (jsonb) sur
  `nivex_pickups` et `nivex_safety_visits`. Les revenus comptent ce
  nettoyage (service « Nettoyage », clé `cl:<id>`), taxes à part.

## Le suivi de sécurité

Décidé le 11 décembre 2026 (demande de l'artisan) : il va chez des inconnus,
et son père doit savoir où il est, quand, et être prévenu s'il ne donne pas
de nouvelles. Rien de ce que voient les clients ne change, sauf une phrase de
la politique de confidentialité (« Pour la sécurité de notre personnel,
l'adresse et l'heure de chaque visite sont communiquées à une
personne-ressource désignée, uniquement à cette fin. »).

- **Toutes les visites**, lues dans leurs tables à chaque affichage, rien de
  recopié (`loadVisits`) : séances à domicile et visites d'abonné
  (`b:<id>`), collectes et passages d'abonnement collecte (`pk:<id>`),
  livraisons (`pd:<id>`, la fenêtre de livraison ; pas pour un passage, qui
  livre en ramassant), séances NIVEX Pro (`pro:<id>`) et visites ajoutées à
  la main dans l'admin (`m:<id>`, `nivex_safety_visits` : prospect,
  boutique, nettoyeur, autre). La fin prévue d'une collecte est la fin de sa
  fenêtre. Les gestes vivent à part (`nivex_safety_marks`, par clé) ;
  « Visite effectuée », « Séance terminée », « Ramassée », « Livrée » et le
  départ réel d'une séance entreprise valent « Terminé ». Chaque visite porte
  qui la fait (`nivex_staff`, Styve seul pour l'instant), pour les embauches.
- **Onglet Sécurité** et `/admin/securite` (la même chose seule, à mettre en
  favori au téléphone, la session admin dure 180 jours) : les visites du
  jour avec « J'arrive », « Prolonger de 30 min », « Terminé » ;
  « Ajouter une visite » ; les sept prochains jours ; « Tester l'alerte » ;
  le code de la page de suivi ; l'expéditeur des courriels ; les appareils
  et « Déconnecter tous les appareils » ; le journal des accès.
- **La page `/suivi`**, une troisième racine (`app/suivi`), hors des
  langues, `noindex`, sans mesure ni tag, refusée par robots.txt. Lecture
  seule : aujourd'hui, à venir (60 jours), historique (180 jours). Le code
  (10 caractères au moins) se crée et se change dans l'onglet, l'ancien
  exigé ; seule son empreinte bcrypt (coût 12) est gardée. Cinq codes faux
  ferment la page 15 minutes, pour tout le monde. Sans activité pendant 10
  minutes, elle se reverrouille (témoin `nivex_suivi` de 10 minutes, reposé
  seulement à l'activité). Chaque ouverture et chaque code faux vont au
  journal (`nivex_safety_access` : date, appareil, jamais l'adresse IP).
- **Les courriels**, à `SAFETY_INBOX` (`nivexrepassage@gmail.com`, fixé dans
  `lib/brand.ts`, aucun réglage) et à elle seule, jamais de texto, jamais le
  code ; envoyés par le compte Google branché (`sendGmail`), sous le nom
  « NIVEX Sécurité » : programme du jour à 7 h s'il y a des visites ; « Visite
  ajoutée aujourd'hui » pour une visite du jour posée après ; « ALERTE NIVEX –
  séance non validée » une heure après la fin prévue (prolongations
  comprises) sans « Terminé », une seconde fois une heure plus tard, pas
  davantage ; « Fin d'alerte – séance validée à … » ; un nouvel appareil sur
  l'admin ou la page de suivi. Chaque envoi est réservé en base avant de
  partir. Une visite finie avant la mise en service (`started_at`) n'alerte
  jamais. Compte Google débranché : l'onglet le dit en tête.
- **La vérification** (`tick`, une fois par 50 secondes au plus) : le
  workflow GitHub `.github/workflows/safety.yml` toutes les 5 minutes
  (`/api/cron/safety`, `CRON_SECRET`, le secret du dépôt déjà posé pour
  IndexNow ; GitHub peut retarder de quelques minutes et suspend un cron
  après 60 jours sans activité du dépôt), le cron Vercel une fois par jour en
  filet, et chaque ouverture de l'onglet ou de la page.
- **« Tester l'alerte »** pose une fausse visite (« Client fictif (essai) »,
  adresse fictive) dont l'alerte « [ESSAI] » part cinq minutes plus tard ;
  la fausse visite s'efface dès l'envoi. L'onglet relance la vérification
  toutes les 20 secondes pendant l'essai.
- **« Code oublié »** (16 décembre 2026), sous le formulaire du code : la
  même connexion Google que pour entrer dans l'admin (`/api/auth/google?pour=code-suivi`,
  qui fait choisir le compte), puis, au retour, une preuve signée de dix
  minutes, à usage unique, pour ce seul compte (`setReauth`, `readReauth`) :
  une session de 180 jours ne suffit pas. Le nouveau code (10 caractères,
  tapé deux fois) se pose sans l'ancien (`resetCode`) : l'ancien cesse, les
  pages de suivi se referment, le verrou retombe, le journal note
  « Code oublié : nouveau code », et « Code de la page de suivi changé à … »
  part à `SAFETY_INBOX`, sans le code.
- **« Déconnecter tous les appareils »** avance `admin_version` et
  `suivi_version` : chaque session porte sa version (`sv`), et une version
  dépassée ne s'ouvre plus. Changer le code referme aussi les pages de suivi.
- **Conservation** : journal des accès douze mois, visites ajoutées et gestes
  trois ans (`purgeExpired`).
- Les sauvegardes de la base sont celles de Neon (« Restore window » dans la
  console) : rien n'en part vers GitHub, le dépôt est public.

## Le tunnel de réservation

Quatre étapes : formule, adresse, créneau, confirmation. La première ne
propose que la séance d'essai et les cinq abonnements ; un abonnement
passe la main à `/abonnement?formule=…`. La séance dure la durée minimale
réglée (`sessionLength`), sans panier : le client ne choisit jamais une
durée. Les pièces à l'unité s'y ajoutent en option, à leur prix de grille,
sans l'allonger.

**Le navigateur ne décide de rien.** Il calcule une estimation pour
l'afficher, mais `createBooking` recalcule tout — durée, prix, pièces
(`bookedUnits`, qui relit chaque clé contre la grille), zone, frais — à
partir des réglages en base. Un panier trafiqué ne donne pas un prix
trafiqué.

Une réservation garde ses lignes dans `items` : `session`, puis
`unit:<clé>` avec le prix figé. `estimate_cents` garde le bas de la
fourchette (prix de la première séance appliqué à la séance seulement) ; le haut se
déduit des pièces au prix variable (`estimateRange`). Les rendez-vous d'avant
gardent les lignes de l'ancien panier (« Chemises × 13 ») et s'affichent
comme avant. Les prestations de Réglages ne servent plus au tunnel ; elles
restent, avec leurs durées, pour pouvoir les remettre.

**La planche à repasser** (14 novembre 2026, demande de l'artisan). À
l'étape des coordonnées, sous l'adresse : « Avez-vous une planche à repasser
en bon état ? » — Oui, Non, Je ne suis pas sûr —, avec l'aide de l'artisan
dessous, mot pour mot (`booking.step2.board`). La réponse est obligatoire :
l'étape ne passe pas sans elle. « Non » et « Je ne suis pas sûr » laissent
réserver ; un mot dit que Styve contactera le client avant la séance.
L'écran « Confirmer » rappelle la réponse. Elle se garde dans
`ironing_board` (`yes`, `no`, `unsure`), nulle pour une visite d'abonné et
pour les séances d'avant ; le serveur la lit sans jamais refuser une séance
pour elle (`isBoardAnswer`) : une page restée ouverte pendant une mise en
ligne l'envoie sans réponse, notée non renseignée. Pour Non et Pas sûr,
« À contacter » (`boardNeedsContact`) paraît sur la fiche de l'onglet
Rendez-vous et sur la liste repliée, dans le courriel d'avis de l'artisan
(une ligne en évidence, et l'objet finit par « · À contacter ») et dans son
texto (« Planche : non, à contacter. », « Planche : ne sait pas, à
contacter. »). Le client, lui, ne voit jamais sa réponse reprise : sa
confirmation (courriel et texto) et son rappel de la veille (courriel et
texto) portent « Pensez à préparer votre planche à repasser. » (« Please
have your ironing board ready. »), qui remplace, dans le texto de
confirmation, « Vous n'avez que la planche à prévoir ». Les abonnements ne
changent pas : ni la question, ni la ligne dans leurs messages.

Les gardes posées là, et pourquoi :

- La zone est **vérifiée à la création**, pas seulement affichée. Elle ne
  l'a pas toujours été : `inServiceArea` a passé des mois importée,
  ré-exportée, et jamais appelée. Une adresse de Gatineau s'inscrivait
  dans l'agenda comme une autre.
- Une contrainte d'exclusion Postgres interdit deux séances qui se
  chevauchent, temps hors séance compris. Elle passe par la fonction
  `IMMUTABLE` `nivex_occupied(starts_at, ends_at, setup_minutes)` : une
  contrainte d'exclusion indexe son expression, et un index refuse tout ce
  qui ne l'est pas.
- Seule la **mise en pause** ferme vraiment les réservations. Un compte
  Google injoignable ne doit pas fermer la maison : le rendez-vous
  s'écrit en base, l'agenda et les courriels suivent dès qu'ils peuvent.
  En pause, les pages `/reserver` et `/abonnement` montrent un avis et le
  téléphone au lieu du tunnel.
- **Le temps passé hors séance se lit rendez-vous par rendez-vous**
  (`setup_minutes`) : 0 pour toute réservation nouvelle, 15
  (`EARLY_ARRIVAL_MINUTES`) pour les rendez-vous d'avant le 22 octobre 2026
  et pour les abonnés à « arrivée 15 min avant ». Ces minutes s'ajoutent
  avant et après la ligne, dans le calcul des créneaux comme à l'écriture,
  et l'événement d'agenda commence à l'heure d'arrivée. La colonne vaut 15
  par défaut : une ancienne version encore servie pendant un déploiement
  n'écrit que des rendez-vous à l'ancien régime, jamais trop serrés.
  L'invitation et le courriel disent que l'artisan arrive à l'heure du
  début (`setupLine`) ou, à l'ancien régime, l'arrivée anticipée. L'onglet
  Rendez-vous montre les trois temps (`sessionPhases`) et le repassage
  effectif. **On finit à la fermeture au plus tard** (décision de
  l'artisan, 10 novembre 2026 : « on finit à 22 h 00 max ») : le rangement
  d'un rendez-vous à l'ancien régime tient avant la fermeture du jour
  (`slotVerdict`, `computeSlots`, `seriesConflicts`), si bien qu'une visite
  de 2 h d'un tel abonné commence au plus tard à 19 h 45 un soir qui ferme à
  22 h. L'arrivée, elle, peut précéder l'ouverture, comme avant le
  22 octobre 2026. Les visites déjà posées ne bougent pas ; un refus le dit
  à l'artisan (« rangement de 15 min compris, donc au plus tard à
  19 h 45 »).
- **L'horizon et la grille sont tenus par le serveur**, pas seulement par
  le navigateur : pas de réservation au-delà de `horizonDays` (« Réservable
  jusqu'à … jours à l'avance », dans Réglages). **90 jours depuis le
  9 novembre 2026** (migration unique `horizon-2026-90`, qui ne relève
  qu'un horizon plus court) : à 45 jours, une cliente ne trouvait plus rien
  à partir du 25 décembre. Une série d'abonnement, elle, court sans horizon :
  seule sa première visite, prise en ligne, doit y tenir.
- **La facturation suit le pas des créneaux** (`slotStep`, 30 min par
  défaut) : au-delà du minimum, la durée et le prix s'arrondissent à cette
  tranche, et les conditions le disent (`{step}`). Décidé par l'artisan le
  19 octobre 2026 ; ne pas revenir à « chaque heure entamée ».
- **Limites, sans adresse IP** : 3 réservations par courriel et par heure,
  3 séances à venir par numéro de téléphone, 12 nouvelles séances par heure
  pour tout le site. Au-delà, le client est invité à appeler. Les réglages
  sensibles (connexion Google, écriture des réglages, création d'un
  rendez-vous) se lisent par `getSettingsStrict` : une base muette les
  refuse au lieu de les croire aux valeurs du code.
- **Le pot de miel** des formulaires s'appelle `nivex_hp`. Ne lui donnez
  jamais un nom que le remplissage automatique des navigateurs connaît
  (`company`, `website`…) : un vrai client le remplirait sans le voir. Il est aussi en **lecture seule** (`readOnly`) : le 6 décembre 2026, Edge
  l'a rempli dans le formulaire de collecte, une vraie balise `<form>`, et
  l'artisan lui-même recevait « Trop de demandes » ; le remplissage
  automatique de Chromium saute les champs en lecture seule. Un
  champ rempli reçoit le refus « appelez-nous », jamais une fausse
  confirmation, et s'inscrit au journal (`honeypot`, sans aucune donnée).

## Les abonnements

Un « mois » d'abonnement n'est pas un mois civil : c'est un **cycle de
visites effectuées** — 4 (VIP, Prestige), 2 (Premium Plus) ou 1
(Essentiel, Premium). Le client choisit une seule fois la formule, puis la date et
l'heure de la première visite ; les suivantes tombent le même jour, à la même
heure, au rythme de la formule (`everyWeeks` dans `PLANS`).

**Cinq formules depuis le 1er novembre 2026**, à 55 $ l'heure : Essentiel
(1 × 2 h toutes les quatre semaines, 100 $), Premium (1 × 3 h, 150 $),
Premium Plus (2 × 2 h aux deux semaines, 200 $), VIP (4 × 2 h chaque
semaine, 400 $), Prestige (4 × 3 h chaque semaine, 600 $) — les montants
sortent toujours de `planCents`. **La clé d'une formule est un identifiant,
jamais un nom, et ne sert qu'à une formule.** Ce jour-là, les quatre
formules d'avant ont changé de nom sans changer de clé : `essentiel` est
Premium, `confort` Premium Plus, `executif` VIP, `grande-famille` Prestige ;
le nouvel Essentiel a la clé neuve `essentiel-2h`. Les liens du site
portent un mot d'adresse tiré du nom (`slug` : `premium`, `premium-plus`,
`vip`, `prestige`, `essentiel-2h`), et une ancienne clé y est encore
comprise (`planFromParam`) : un ancien lien `?formule=essentiel` ouvre
donc toujours la formule de 3 h, et le mot « essentiel » ne paraît plus
que pour la nouvelle. Un test tient
le rythme et la durée de chaque ancienne clé. Partout, le nom d'une formule se
lit par sa clé (`planName`, lib/subscriptions.ts), côté client comme côté
artisan ; le nom gardé en base (`plan_name`) n'est qu'un secours. La
base suit tout de même : à chaque démarrage, `bootstrap()` ramène le nom
gardé et l'étiquette « Abonnement … » des visites au nom de la clé
(`formules-2026-11`), sans toucher au prix ni au rythme des abonnés, figés
dans leur ligne. Ce n'est pas une migration unique, et c'est voulu : ce nom
ne s'édite jamais à la main, si bien qu'une ligne écrite par l'ancienne
version pendant un déploiement se rattrape au démarrage suivant. Ses
conditions ne peuvent lever aucune erreur, quelle que soit la forme
d'`items`, et un test compare ses noms à la grille. La tâche quotidienne a
renommé une fois les visites à venir dans l'agenda
(`formules-2026-11-agenda`, inscrite seulement quand aucune retouche n'a
échoué), sans message à personne ; les visites passées gardent l'ancien
nom.

- **Une série = six cycles, douze mois = deux séries.** La première est posée
  d'un coup, toutes ses dates vérifiées avant la confirmation. La seconde est
  posée par l'artisan depuis l'onglet Abonnés, après le courriel qu'il reçoit
  `SERIES_NOTICE_DAYS` jours avant la dernière visite de la première.
- **Chaque visite est une ligne de `nivex_bookings`**, reliée par
  `subscription_id`. La contrainte d'exclusion la protège comme une séance.
  Rien de ce qui se calcule n'est stocké : rang, cycle en cours, fin des
  douze mois sortent de `viewSubscription`.
- **Le compteur avance par le bouton « visite effectuée »** (`done_at`), pas
  par l'heure. Une visite annulée ne compte pas : le cycle se prolonge, les
  rangs suivants se recalculent, et une visite de remplacement est posée sur
  la grille après la toute dernière date de la série.
- **Le montant d'un cycle** : les heures du cycle au taux horaire moins
  `SUBSCRIBER_HOURLY_DISCOUNT_CENTS` (5 $), arrondi à 5 $ (`planCents`). Le
  prix barré « au lieu de » est le même temps à la carte. Aucun pourcentage
  de remise ne s'écrit.
- **Le montant d'un cycle et les frais sont figés à la souscription** (tarif
  garanti douze mois). L'artisan peut corriger le montant d'un abonné
  (« Prix garanti », `setGuaranteedPrice`) et cocher « Arrivée 15 min
  avant » (`setEarlyArrival`) : ses visites à venir reprennent l'ancien
  déroulement, agenda décalé, ou rien ne
  change si une séance déjà posée y touche (`slot_taken`), ou si le
  rangement d'une visite à venir finirait après la fermeture
  (`packsAfterClosing` : la phrase nomme la visite à avancer). Les frais : ceux
  de la zone pour la durée d'une visite, comme pour une séance, multipliés
  par les visites du cycle — en zone B, 15 $ par visite de 2 h (Essentiel,
  Premium Plus, VIP), 10 $ par visite de 3 h (Premium, Prestige). Jusqu'au
  23 octobre 2026, un abonné payait 5 $ de moins par visite ; ceux d'avant
  gardent leurs frais figés. Le tout se paie à la première visite du cycle.
  Une visite d'abonné vaut `estimate_cents = 0` ; jamais de prix de première séance
  offerte. L'artisan peut changer à la main les frais par visite d'un abonné
  (0 $, un autre montant, ou retour aux frais de sa zone) depuis l'onglet
  Abonnés : `setTravelFee`.
- **Délai : 23 h 59 la veille** (`changeDeadline`), lu en heure de Montréal.
  Les séances ponctuelles gardent `CANCEL_WINDOW_HOURS`, s'annulent en ligne
  et se déplacent par téléphone.
- **Limites** : un client déplace ou annule au plus
  `CLIENT_CHANGES_PER_VISIT` fois une visite et
  `CLIENT_CHANGES_PER_SUBSCRIPTION` fois par jour en tout. Le changement se
  réserve avant de se faire (`claimClientChange`) : des requêtes lancées
  d'un coup ne passent pas toutes. En ligne, un seul abonnement en cours (une
  visite encore à venir) par téléphone et par adresse, et
  `ONLINE_SUBSCRIPTIONS_PER_DAY` par jour pour tout le site. L'artisan n'a
  pas de limite. Pour déplacer, la page de l'abonné lit ses créneaux sur
  `/api/subscriptions/[token]/slots`, qui lève l'horizon pour une visite
  existante ; `moveVisit` revérifie cet horizon et la grille pour le client,
  et refuse une date passée à l'artisan. Un remplacement automatique ne
  tombe jamais avant le délai de prévenance.
- **Un cycle réglé garde son montant** (`paid_amounts`) : changer les frais
  d'un abonné ne réécrit pas ce qu'il a déjà payé.
- **Agenda** : un événement récurrent par série (RRULE), sans invité ; chaque
  occurrence est retouchée pour porter son rang (« 3/4 »). Une visite annulée
  supprime son occurrence ; un remplacement est un événement simple.
- **Déplacer une visite** (refait le 7 novembre 2026). Seul l'événement de
  la visite bouge, et il est vérifié : retouché sur place (une occurrence
  devient une exception et garde son identifiant), l'heure relue dans la
  réponse de Google ; si Google refuse, supprimé puis recréé à la bonne
  heure, hors de la série (`google_series_id` vidé) ; si même la
  suppression échoue, rien n'est créé et l'onglet le dit (`moveEvent`,
  `placeVisitEvent`). Un événement que Google rend « supprimé » compte comme
  parti. La création porte un identifiant choisi par nous (`newEventId`) :
  reprise après une réponse perdue, elle reçoit 409 au lieu de doubler ; la
  base ne note le nouvel événement que si personne ne l'a remplacé
  entre-temps. Jamais de doublon, et l'ancien créneau se libère. Les autres
  événements ne reçoivent que leur rang. Avant, l'heure partait dans un lot
  de retouches sans contrôle : un refus de Google laissait l'événement à
  l'ancienne heure, et le créneau restait bloqué. **Une visite que l'agenda
  n'a pas suivie** (Google qui refuse, ou injoignable au moment du geste,
  client compris) est marquée (`calendar_stale_at`) : l'onglet Abonnés
  affiche « agenda à l'ancienne heure » et un bouton « Remettre à l'heure »
  (« Remettre dans l'agenda » pour une visite hors agenda), la tâche du matin
  réessaie, et la marque tombe dès que l'événement est à l'heure. **Le même
  déplacement, à la même heure**, fait la même chose sans prévenir
  personne : c'est le rattrapage d'une visite déplacée avant le marqueur. Le contrôle d'un déplacement
  (et d'un remplacement placé à la main, et du sélecteur de l'abonné) lit
  l'agenda événement par événement (`loadOccupations`, `listEvents`), pas
  par disponibilité : aucun événement Google de l'abonnement ne compte, la
  base fait foi pour ses visites, et ses autres visites comptent sans
  battement de route (même adresse) ; deux visites la même semaine, ou
  collées, passent. Un refus dit sa raison à l'artisan (`refusalText` :
  l'horaire du jour, le rendez-vous ou l'événement en conflit et son heure,
  le battement de route) ; le client ne reçoit que `invalid_slot`, la phrase
  pouvant nommer un autre client.
- **Tâche quotidienne** (`/api/cron/daily`, `vercel.json`, `CRON_SECRET`) :
  rappel de la veille, par courriel et par texto, aux séances ponctuelles et
  aux abonnés qui ont demandé leurs rappels (plus bas, « Les rappels de
  séance »), qui annonce le paiement à la première visite d'un
  cycle et donne l'heure d'arrivée, annulation des textos de deux heures
  avant restés programmés (plus bas, « Le texto de deux heures avant est
  retiré »), courriel de fin de série à l'artisan, remise à l'heure dans
  l'agenda des visites marquées (`calendar_stale_at`), et, le jour venu, le
  changement d'horaire daté versé dans l'horaire de l'onglet
  (`applyHoursChange`). Chaque envoi est réservé
  en base avant de partir : un second passage, ou le bouton de l'onglet
  Abonnés pendant la tâche, ne renvoie rien. La même tâche tient les durées
  de conservation (`purgeExpired`, `lib/retention.ts`) : journal technique
  effacé à douze mois, messages à deux ans, rendez-vous et abonnements
  anonymisés trois ans après la dernière séance, journal des visites à
  douze mois. Du courriel ne reste qu'une empreinte salée, qui tient la
  prix de la première séance à une fois par client. L'événement d'agenda d'un
  rendez-vous anonymisé s'efface ensuite (`purgeCalendarCopies`), sans avis
  à personne ; sans Google, il attend le passage suivant. Les copies dans la
  boîte de courriel, elles, se suppriment à la main (la politique le dit).
- **Remerciement et avis Google** : la même tâche envoie `reviewRequest`, une
  fois par client (`review_asked_at`), le lendemain d'une séance terminée ou
  d'une visite d'abonné cochée, seulement si le lien d'avis de la fiche Google
  est collé dans Réglages (`reviewUrl`). Fenêtre de trois jours : un lien collé
  ne relance pas les anciens clients. L'invitation reste neutre (« quel qu'il
  soit ») : Google interdit de ne solliciter que les clients contents, et
  n'admet aucune contrepartie.

## Les textos

Par Twilio, en `fetch` pur (`lib/sms.ts`). Le client à la séance reçoit la
confirmation et le rappel de la veille ;
l'abonné, la confirmation de son abonnement, puis un message seulement quand
une visite est déplacée ou annulée (et à la série suivante, à la fin de
l'abonnement) — sauf quand l'artisan décoche « Avertir le client » (plus
haut, « L'espace artisan »). L'artisan reçoit chaque nouvelle réservation et ce que le
client annule ou déplace lui-même, sur `SMS_OWNER_TO`, son cellulaire, et
nulle part ailleurs (`ownerSmsNumber`).

**Les rappels de séance** (11 novembre 2026, les abonnés les trouvaient
répétitifs) : le rappel de la veille, par courriel et par texto. Il part
selon `reminders` : celle de l'abonnement pour une visite d'abonné (fausse
par défaut), celle de la ligne pour une séance à la carte (vraie par
défaut) — jamais la ligne d'une visite, qui suit son abonnement. L'artisan
les règle sur la fiche : « Rappels de séance » dans l'onglet Abonnés
(`setSubscriptionReminders`) et sur le rendez-vous dans l'onglet
Rendez-vous (`setBookingReminders`). La condition est dans la requête de la
tâche du matin : aucun chemin ne la contourne. Le rappel de la veille
annonçait aussi le paiement à la première visite d'un cycle : un abonné
sans rappels ne l'a plus. Rien ne change pour les avis de l'artisan.

**Le texto de deux heures avant est retiré** (14 novembre 2026, décision de
l'artisan : les clients ne reçoivent plus que le rappel de la veille). Le
« Je serai chez vous à … », programmé chez Twilio deux heures avant
l'arrivée, ne se programme plus nulle part ; il n'a jamais eu d'équivalent
par courriel. Ceux qui restaient programmés sont annulés chez Twilio, quelle
que soit la séance (`withdrawQueuedReminders` : retrait d'abord, ligne
libérée ensuite, si bien qu'un échec se reprend) : juste après chaque mise
en ligne par le second travail du workflow IndexNow (`reminders`, qui
appelle `/api/cron/reminders` avec `CRON_SECRET` ; son journal, public, ne
montre que des nombres : `withdrawn`, `failed`, `remaining`, et `queued`,
ceux qui restent programmés), chaque matin, et au passage d'une séance
annulée ou déplacée (`withdrawSoonText`). Les colonnes `sms_soon_at` et
`sms_soon_sid` restent en base pour cela. Les conditions et la politique de
confidentialité ne le promettent plus ; l'écran « C'est confirmé » de la
réservation dit « Vous recevrez un rappel la veille de votre séance. »,
phrase de l'artisan que les conditions reprennent, et la note commune aux
deux tunnels ne parle plus de rappels, puisqu'un abonné n'en reçoit pas
par défaut. Le courriel et le texto de confirmation n'en parlaient pas.

**L'essai du rappel de la veille** (14 novembre 2026) : un bouton de
l'onglet Connexion envoie le courriel et le texto qu'un client à la carte
reçoit la veille, mêmes modèles et même chemin que la tâche du matin, pour
une séance fictive de demain à l'heure d'ouverture, à une adresse d'exemple
(`trialReminder`, `sendReminderTrial`, `lib/reminder-trial.ts`). Ils ne
partent que vers l'artisan : la boîte de la maison (`REQUEST_INBOX`) et son
cellulaire (`SMS_OWNER_TO`). Rien ne s'écrit en base ; le journal ne note
que le sort de chaque canal (`reminder_trial`). Le même onglet dit combien de
textos de deux heures avant sont programmés chez Twilio, et quand part le
prochain (`queuedSoonTexts`) ; depuis leur retrait, il ne signale que ceux
qui resteraient programmés.

**Le numéro de la maison** (`PHONE`, +1 450 367 6231) est celui de Twilio
depuis le 6 novembre 2026 : il paraît partout, pages, courriels, textos,
fiche lue par Google, `/llms.txt`. Le cellulaire de l'artisan ne s'écrit
nulle part dans le code, seulement dans `SMS_OWNER_TO` chez Vercel ; il ne
sert plus de repli, puisque Twilio ne peut pas s'écrire à lui-même, et une
variable absente, ou égale au numéro de la maison, se lit comme absente.
L'onglet Connexion le dit (« Votre cellulaire, qui finit par … »). Seule la
vidéo de présentation cite encore l'ancien numéro, le cellulaire : sa
transcription est mot pour mot, et elle le reste.

Un texto **double** le courriel, il ne le remplace pas : il ne fait jamais
échouer une réservation, et un compte Google débranché ne l'empêche pas de
partir. Le rappel par texto se note dans `sms_reminded_at`, à part du
courriel (`reminder_sent_at`). Une séance ponctuelle reçoit les deux depuis
le 26 octobre 2026 : le courriel de rappel (`sessionReminder` : rendez-vous,
adresse, montant, ce qu'il faut prévoir, lien de gestion) arrive même quand
les textos ne passent pas.

Les deux textos de séance du client suivent les modèles de l'artisan,
signés `SMS_SIGNATURE` : la confirmation (jour, date, début et fin,
« Pensez à préparer votre planche à repasser. », depuis le 14 novembre
2026) et le rappel de la veille (« demain …, j'arrive à … », la même ligne
pour une séance à la carte, pas pour la visite d'un abonné). L'heure dite est toujours l'**arrivée** : le début de la
séance, ou un quart d'heure plus tôt à l'ancien régime. Le site ne
programme plus aucun texto depuis le 14 novembre 2026. Le service de
messagerie Twilio « NIVEX » (6 novembre 2026 : le numéro pour seul
expéditeur, et « Defer to sender's webhook » pour les messages entrants, si
bien que les réponses des clients suivent le réglage du numéro) ne servait
qu'à programmer le texto de deux heures avant (`ScheduleType=fixed`) ;
`TWILIO_MESSAGING_SERVICE_SID` ne sert plus, et peut rester posée sans
effet. Annuler un texto programmé ne demande que son identifiant
(`cancelScheduledSms`).

**Seuls les numéros canadiens reçoivent des textos** (`isCanadianNumber`) :
un autre numéro est sauté et noté `sms_skipped`, sans jamais refuser la
réservation. C'est la parade aux textos vers des destinations surtaxées ;
chez Twilio, les permissions géographiques limitées au Canada la doublent.
La confirmation dit comment arrêter (« Répondez STOP ») ; un client qui
écrit « ARRÊT » reçoit l'indication de répondre STOP, seul mot que Twilio
honore. Pas de tiret cadratin dans les textos : il fait passer le message
en Unicode, payé deux tranches. Les textos de l'artisan sont ramenés à
l'alphabet des textos (`toGsm7` : « août » devient « aout ») ; ceux du
client gardent leur orthographe.

Les **réponses des clients** arrivent sur `/api/sms/incoming` (réglage « A
message comes in » du numéro chez Twilio). La signature `X-Twilio-Signature`
est vérifiée, le nom du client retrouvé par son numéro, et une instruction
TwiML fait suivre le message au cellulaire de l'artisan. Rien n'est
conservé : ni le texte, ni le numéro. Une réponse que l'artisan tape sur son
cellulaire au texto relayé arrive au numéro de la maison et s'arrête là :
on ne devine pas à quel client elle s'adresse.

**Écrire à un client** (depuis le 9 novembre 2026) : l'onglet Messages,
section Textos (`TextsSection`, `/api/admin/sms`, `lib/conversations.ts`).
L'artisan choisit un client (l'annuaire tiré des rendez-vous et des
abonnements, `clientDirectory`) ou tape un numéro, lit la conversation et
écrit ; le texto part du numéro de la maison, signé « Styve » s'il le veut
(case retenue dans le navigateur). **Rien n'est gardé sur le site** : les
conversations se lisent chez Twilio à l'affichage (`Messages.json` filtré
par `To`, puis par `From`), textos automatiques compris, et les photos
jointes passent par `/api/admin/sms/media`, qui suit le renvoi de Twilio
sans la clé et n'affiche en ligne que les images ordinaires (un SVG se
télécharge). Les avis de l'artisan n'y figurent jamais. La liste montre les
deux derniers mois (`RECENT_DAYS`), « à répondre » quand le client a écrit
le dernier ; un client qui a répondu STOP ne peut plus recevoir (Twilio
refuse, code 21610), et la zone d'écriture se ferme. Mêmes gardes qu'ailleurs :
numéros canadiens seulement, `ADMIN_TEXT_MAX` (600) caractères,
`ADMIN_TEXTS_PER_HOUR` (60) envois dans l'heure, et le journal n'en note
que le nombre de tranches (`sms_admin_sent`), jamais le numéro ni le texte.
Le compteur de la zone d'écriture compte comme Twilio (`smsSegments`) : un
ê, un ô ou un ç fait passer tout le texte en Unicode, 70 signes par texto.

**N'importe quel numéro, et un nom** (7 décembre 2026) : « Nouveau message »
écrit à tout numéro canadien (le +1 s'ajoute), client ou non ; la
conversation rejoint la liste, et l'artisan y note un nom (`nivex_contacts`,
`setContactName`), qui sert aussi aux alertes d'appel (`nameOf`). Les
réponses arrivent dans la même conversation, lues chez Twilio. Avant chaque
envoi, le site relit ses réponses : un STOP sans START depuis
(`hasOptedOut`) bloque l'envoi.

**« Appeler »** (7 décembre 2026), sur chaque conversation et à côté de
« Nouveau message » (`/api/admin/call`, `startCall`) : Twilio fait d'abord
sonner le cellulaire de l'artisan (`SMS_OWNER_TO`) sous le numéro de la
maison ; une voix annonce la personne (`/api/voice/outbound/<onze
chiffres>`), une touche la fait appeler, sous le 450-367-6231
(`…/connect`, signature Twilio exigée). Numéros canadiens seulement,
`ADMIN_CALLS_PER_HOUR` (30) dans l'heure ; le journal ne note que le départ.
L'historique des appels (date, sens, durée) se lit chez Twilio
(`Calls.json`) dans la conversation : le site n'en garde rien.

Les **appels** au numéro de la maison arrivent sur `/api/voice/incoming`
(réglage « A call comes in » du numéro, méthode principale, signature
vérifiée), qui fait sonner le cellulaire de l'artisan, `RING_SECONDS` (25)
au plus (`lib/voice.ts`). **Le cellulaire affiche le numéro du client**
(depuis le 9 novembre 2026) : le `<Dial>` ne pose pas de `callerId`, et
Twilio garde celui de l'appelant (`ringFor`). Un numéro masqué sonne sous le
numéro de la maison. Si l'appel sous le numéro du client échoue d'emblée
(`DialCallStatus` « failed » : un opérateur a pu refuser un numéro qui
n'est pas celui de Twilio), `/api/voice/missed?via=client` refait sonner une
fois sous celui de la maison et le journal le note
(`call_passthrough_failed`) ; « occupé » ne relance jamais, c'est aussi
l'artisan qui refuse l'appel. **Quand le cellulaire
décroche, une voix annonce l'appelant** (`/api/voice/screen/<onze chiffres>`
ou `…/masque`) : numéro chiffre par chiffre, nom s'il est déjà client, puis
une touche attendue (`/api/voice/accept`). Une touche relie les deux ; rien,
et on raccroche du côté du cellulaire. C'est le seul moyen de reconnaître
une boîte vocale : pour Twilio, elle décroche comme une personne, et le
6 novembre 2026, le premier essai finissait dans la boîte vocale de
l'artisan, sans alerte. L'appel non relié (`DialBridged` à « false »), sans
réponse, refusé ou échoué passe à `/api/voice/missed` : l'appelant entend un
court message d'absence, en français puis en anglais, sans boîte vocale, et
l'artisan reçoit un texto « appel manqué de … » avec le numéro, le nom s'il
est déjà client, et l'heure. **Un appel relié vaut aussi un texto**, une
fois raccroché (`answeredCallAlert`, depuis le 9 novembre 2026) : « NIVEX :
appel de … (514 …), à 10 h 57, 6 min ». Ce texto est né quand le téléphone
n'affichait que le numéro de la maison (« Nivex Clients ») ; l'artisan a
choisi de le garder : il donne le nom du client quand on le connaît, et
marque les appels NIVEX, que l'affichage ne distingue plus de ses appels
personnels. Rien pour un numéro masqué.
Un numéro masqué arrive en chiffres de clavier (« +7378742833 »,
RESTRICTED, ressemble à un numéro d'ici) : `callerNumber` n'accepte qu'un
« +1 » suivi de dix chiffres. Au-delà de `MISSED_ALERTS_PER_HOUR` (20)
textos d'une même sorte dans l'heure (appels manqués, appels répondus), les
suivants ne partent pas. Le journal note le sort
de l'appel, jamais le numéro, et le site n'en garde rien (la politique le
dit). Sans `SMS_OWNER_TO`, la route répond 503 et Twilio passe à la méthode
de secours du numéro : le TwiML Bin « NIVEX - transfert »
(`<Dial answerOnBridge="true" timeout="30" callerId="+14503676231">` vers le
cellulaire), qui sonne comme avant, sans alerte.

Le renvoi demande, dans les permissions géographiques Voice, « United
States and Canada » : sans elles, jusqu'au 6 novembre 2026, l'appel vers le
cellulaire échouait en 0 seconde, et le client entendait « la communication
n'a pas pu être établie ». Seul le cellulaire est appelé : cette permission
n'ouvre rien aux appels surtaxés. Pas d'adresse d'urgence sur le numéro :
il n'appelle jamais le 911.

## Zones et frais de déplacement

Deux étages, dans `lib/travel.ts`. Des **secteurs** (Saint-Lambert, Verdun,
Candiac… une vingtaine, ceux du profil Google), chacun reconnu aux trois premiers
caractères du code postal, rattachés à des **zones** qui portent les deux
tarifs et leur propre seuil.

**Trois zones depuis le 30 décembre 2026, et plus aucun refus** (décision de
l'artisan : une cliente de Montréal-Nord n'avait pas pu réserver). Seul un
code postal mal écrit bloque une séance ou un abonnement (`isPostalCode`,
au serveur comme au vérificateur, qui dit « Ce code postal n'est pas
valide. »). Une zone peut porter un **repli** (`Zone.fallback`) : `"H"`
prend tout code de l'île (H) qu'aucun secteur ne nomme, `"*"` tout autre
code canadien. `zoneFor` lit d'abord les secteurs, puis le repli H, puis
le repli `*`. Aujourd'hui :
- **Zone A**, sans frais : les secteurs d'avant (Rive-Sud proche, centre de
  Montréal), plus Hochelaga-Maisonneuve, Rosemont–La Petite-Patrie,
  Villeray et Parc-Extension, Centre-Sud, Côte-des-Neiges, Petite-Bourgogne
  et Pointe-Saint-Charles, Saint-Henri, les tours du centre-ville ;
- **Zone B**, 15 $ sous 3 h, 10 $ dès 3 h : Saint-Jean-sur-Richelieu,
  Sainte-Julie, Laval (H7), Saint-Basile-le-Grand, Belœil et McMasterville,
  Mont-Saint-Hilaire, Saint-Constant, Delson, Sainte-Catherine, Châteauguay,
  et, par son repli H, tout le reste de l'île (Montréal-Nord compris) ;
- **Zone C**, 25 $ et 20 $, réglables dans l'onglet : sans secteur, le repli
  `*`, partout ailleurs au Canada. Elle porte `callFirst`.

**La zone C, client à appeler.** La séance ou l'abonnement s'écrit, le
créneau est retenu (agenda compris, sans invité), mais le client ne lit
jamais qu'il est confirmé : avant de réserver, puis dans son courriel et
son texto, « Votre adresse est plus éloignée. Nous vous appellerons pour
confirmer la séance et les détails du déplacement. » (`CALL_FIRST`,
`lib/brand.ts`). La ligne porte `call_first` ; tant que `call_confirmed_at`
est nul (`awaitingCall`, `subAwaitingCall`), l'avis de l'artisan dit « Zone
C, client à appeler » avec le numéro (courriel et texto), l'onglet
Rendez-vous ou Abonnés montre l'encadré et le bouton « Client appelé,
séance confirmée » (`confirmCall`, `confirmSubscriptionCall` : une mise à
jour atomique, puis la confirmation habituelle, courriel et texto, et
l'invitation à l'événement, `inviteToEvent`) ; un second clic n'envoie
rien. Le rappel de la veille attend l'appel. S'il refuse, l'artisan annule
comme d'habitude, et le créneau se libère.

**La phrase de la zone desservie** : « Partout à Montréal et sur la
Rive-Sud. Plus loin, réservez en ligne et nous vous appelons. »
(`zoneText.everywhere`), dès qu'une zone porte le repli `*` ; sans elle,
les secteurs se nomment comme avant. Tarifs montre les trois zones en
version courte (`summaryFr`, `summaryEn` ; les secteurs repliés dessous),
leurs frais et le vérificateur. La liste « Copier pour Google » s'arrête à
20 lignes : Montréal et Laval en tête quand le repli H existe, puis les
secteurs dans l'ordre de l'onglet ; les arrondissements de Longueuil
portent `google: false`, et ce qui dépasse se dit sous la liste
(aujourd'hui McMasterville). Un quartier de la liste de l'artisan ne paraît
que si chacun de ses codes est **nommé** par un secteur actif
(`namedSector`, pas le repli) : la description de l'accueil garde ainsi sa
garde. « Aucuns frais de déplacement à Montréal » ne paraît plus
(`montrealTravelFree` est faux), ni aucun message « hors zone » des séances
et abonnements : ils dorment dans `lib/i18n/retired.ts`. La collecte garde
ses propres zones et ses frais, et le court `/llms.txt` ne liste plus les
secteurs (il dépassait 6 Ko).

La production y passe par la migration unique `zones-2026-12-abc`
(`threeZones2026`, dans `bootstrap()`), qui part de la grille enregistrée :
noms, tarifs et ordre gardés, Sainte-Julie passée de A à B, chaque secteur
neuf ajouté seulement si ni son nom ni sa clé n'existent (Montréal-Nord
ajouté à la main n'est pas doublé), un préfixe déjà pris jamais repris,
zone C ajoutée (clé `c`, ou `c2`… si prise), le tout noté dans
`nivex_zone_history`. Si la grille porte un conflit qu'on ne tranche pas à
la place de l'artisan (`threeZones2026Problems`), la migration ne s'inscrit
pas : elle note `zones_abc_blocked` au journal et réessaie au démarrage
suivant. `mergeZonesAB` ne touche plus une grille qui porte un repli.

**Deux zones du 23 octobre au 30 décembre 2026.** La zone A, sans frais, réunit
l'ancienne A et l'ancienne B : la Rive-Sud proche, Chambly, Candiac, La
Prairie et tous les quartiers de Montréal. La zone B est l'ancienne C :
Saint-Jean-sur-Richelieu, à 15 $ sous trois heures et 10 $ à partir de trois
heures. Il n'y avait plus de zone C. La production y est passée par la
migration unique `zones-2026-ab` (`mergeZonesAB`, dans `bootstrap()`), qui
ne transforme la grille que si elle porte encore les zones a, b et c, et
seulement si personne ne l'a enregistrée entre la lecture et l'écriture ;
elle note chaque secteur déplacé dans `nivex_zone_history`. Les
réservations et les abonnements déjà pris gardent les frais et le nom de
zone qu'ils portent.

- Tout se règle dans l'onglet « Zones et frais », et s'écrit dans
  `travel_policy` (forme `version: 2`) par `saveZonePolicy`, **seulement
  là** : l'onglet Réglages n'y touche plus, pour qu'il ne ramène jamais une
  grille lue avant qu'on la modifie. Chaque changement s'inscrit dans
  `nivex_zone_history`.
- **Un préfixe, une zone.** Deux secteurs de la même zone peuvent partager
  un préfixe (J5R, La Prairie et Candiac) ; deux zones, jamais.
  `policyProblems` le refuse, à la saisie comme au serveur, en nommant les
  deux secteurs. On ne tranche pas à la place de l'artisan.
- Le texte de la zone desservie (bloc « Nous écrire », tunnel, pied de
  page, conditions, données structurées), le tableau des frais et la liste
  « Copier pour Google » s'écrivent depuis les secteurs actifs. Aucune
  phrase de zone ne s'écrit à la main. La liste de quartiers de l'artisan
  (section de l'accueil, Tarifs, foire aux questions) en est la vitrine,
  tenue par les mêmes secteurs (plus bas, « Les secteurs desservis »).
- **La Rive-Sud d'abord, Montréal ensuite.** Un secteur dont tous les
  préfixes commencent par H (sauf H7, Laval) est un quartier de Montréal
  (`isMontrealSector`), quelle que soit sa zone. Partout où les secteurs
  sont nommés — texte de zone, `areaServed`,
  liste pour Google —, les autres viennent en premier, dans l'ordre de
  l'onglet, puis ceux de l'île. Saint-Lambert ouvre la liste : c'est le
  secteur que la maison met en avant, et l'ordre se tient depuis l'onglet.
- La page `/montreal` liste les quartiers de l'île et leurs frais
  (`montrealFees`), avec la durée minimale et le tarif de la page Tarifs.
  Rien n'y est écrit à la main. Tant qu'aucun quartier de l'île ne paie de
  déplacement (`montrealTravelFree`), « Aucuns frais de déplacement à
  Montréal » paraît en tête de la page, dans ses conditions, dans sa
  question sur les frais et dans `/llms.txt` ; la phrase s'efface
  d'elle-même si l'onglet remet un quartier dans une zone payante (c'est le
  cas depuis le 30 décembre 2026 : le reste de l'île est en zone B). La
  réponse sur les zones de l'accueil, qui la portait (`{check}`), a cédé
  sa place le 13 novembre 2026 à « Venez-vous dans mon quartier ? ».
- L'ancienne colonne `service_area` n'est plus lue du tout. Elle reste en
  base, sans effet.
- La bascule vers les secteurs est écrite une fois par `bootstrap()` : toute
  grille qui n'est pas à la forme 2 est remplacée, et une grille déjà
  migrée n'est jamais touchée. `saveConnection` suit la même règle.

**Les secteurs desservis** (13 novembre 2026). L'artisan a donné sa liste
de quartiers, dans cet ordre et avec ces mots : à Montréal, centre-ville,
Vieux-Montréal, Griffintown, L'Île-des-Sœurs, Westmount, Outremont, Ville de
Mont-Royal et Verdun ; sur la Rive-Sud, Saint-Lambert, Brossard et Longueuil
(dont le Vieux-Longueuil). Elle vit dans `lib/areas.ts` (`AREAS`), en
français et en anglais, chaque quartier avec ses codes (les vingt-neuf de
l'artisan). Montréal y vient d'abord, comme il l'a écrite : l'exception à
« la Rive-Sud d'abord », qui gouverne toujours les listes de secteurs.
Ce n'est pas la grille : la réservation dessert davantage (Chambly,
Candiac, Saint-Jean-sur-Richelieu…), et rien n'en est retiré. C'est une
vitrine tenue par la grille : un quartier ne paraît que si la réservation
accepte chacun de ses codes (`servedAreas`), si bien qu'un secteur
désactivé dans l'onglet l'efface de lui-même. Elle paraît :
- sur l'accueil, juste avant les tarifs (`#secteurs`, `components/home/Areas.tsx`) :
  depuis le 30 décembre 2026, la phrase « Partout à Montréal et sur la
  Rive-Sud… » et un lien vers les frais de chaque zone (la liste des noms
  y revient si la zone C disparaît) ;
- sur Tarifs, en tête du bloc des frais de déplacement, à la place de la
  phrase de tous les secteurs, que le tableau des zones donne juste
  dessous ;
- dans la foire aux questions : « Venez-vous dans mon quartier ? », la
  liste en une phrase et la même invitation (`{areas}`, `{missing}`). La
  question qu'elle remplace, « Quelles zones desservez-vous ? », dort dans
  `lib/i18n/retired.ts` avec ses deux fins de phrase ;
- dans `/llms.txt` et `/llms-full.txt`, avant la phrase de tous les
  secteurs ;
- dans la description de l'accueil (plus bas, « Moteurs de recherche et
  assistants »).

La production refusait H3P et H3R (relevé le 13 novembre 2026 sur
`/api/zone`). La migration unique `secteurs-2026-11` (`addAreaSectors`,
dans `bootstrap()`) y a ajouté deux secteurs, en zone A, à la suite :
Ville de Mont-Royal (H3P, H3R) et Griffintown (H3C, que le centre-ville
garde aussi), pour que chaque quartier de la liste soit aussi un lieu de
`areaServed`. Même garde que `zones-2026-ab` : grille relue, rien de
retiré, chaque ajout noté dans `nivex_zone_history`. La grille par défaut
les porte au même rang.

Deux règles tiennent ensemble dans une seule décision — les frais vivent
dans **leur propre colonne**, jamais fondus dans l'estimation :

- Le prix de la première séance (autrefois la première heure offerte)
  escompte des heures de travail. Il n'a aucune prise sur la route, ni pour
  l'effacer ni pour la réduire.
- Les frais se calculent sur la **durée réservée**, jamais sur le temps
  facturé. Sans cela, une remise ferait repasser une séance de
  trois heures du côté du tarif plein.

Le seuil du tarif réduit est **atteint, non dépassé** : trois heures tout
rond paient déjà le tarif réduit.

## Moteurs de recherche et assistants

**Le domaine canonique est `https://www.nivexrepassage.ca`** (`SITE_URL`,
`lib/brand.ts`), depuis le 25 octobre 2026. En production, `siteOrigin()` le
rend quoi que dise `NEXT_PUBLIC_SITE_URL` : liens canoniques, hreflang, plan
du site, robots.txt, données structurées, IndexNow, liens des courriels et
adresse de retour de Google en dépendent. Le domaine sans www redirige en
308 chez Vercel, avant le code : un réglage tiers resté sur l'ancien domaine
ne joint plus le site. L'URI de retour OAuth
(`https://www.nivexrepassage.ca/api/auth/google/callback`, console Google
Cloud) et le webhook « A message comes in » de Twilio
(`https://www.nivexrepassage.ca/api/sms/incoming` ; Twilio ne suit pas un
308) doivent porter le www. Le marqueur de retrait (`nivex.optout`) et la
session de l'espace artisan sont liés au domaine exact : après la bascule,
l'artisan rouvre `/admin` sur le www dans chaque navigateur, et son lien
« ne pas compter » dans ceux de Facebook et d'Instagram.

**La racine `/` redirige en permanence (308) vers `/fr`**, quelle que soit la
langue du navigateur (middleware, 25 novembre 2026). En 307 et selon la
langue, Bing la tenait pour une page à part, double de `/fr` : même titre,
même description. Une redirection permanente ne varie pas d'un visiteur à
l'autre ; un navigateur anglais arrive donc sur `/fr`, et le lien de langue
est en haut de chaque page. Le domaine sans www y arrive en deux sauts
permanents : le 308 de Vercel vers le www, puis celui du middleware. Les
autres adresses sans langue (`/tarifs`…) gardent leur redirection
temporaire selon la langue, et les liens courts des imprimés restent
temporaires. Le `WebSite` garde son `url` à la racine du domaine : c'est ce
que Google demande pour le nom du site. Le plan du site ne la liste pas.

**L'en-tête de chaque page** se déclare dans la page, jamais dans la racine :
la fusion des métadonnées de Next est superficielle, et un `alternates` posé
dans la racine passait aux pages qui n'en déclaraient pas. Une page publique
appelle `pageMeta` (titre complet, description, canonique, hreflang `fr-CA`,
`en-CA` et `x-default` vers le français, carte de partage) ; une page
personnelle ou de retrait, `privateMeta` (`noindex`, ni canonique ni
hreflang) ; une page introuvable, `notFoundMeta`. Les titres et les
descriptions vivent dans `lib/i18n/seo.ts`, hors des dictionnaires : chaque
titre commence par « NIVEX Repassage » (« NIVEX In-Home Ironing ») et
n'appartient qu'à sa page ; chaque description tient en 150 à 160
caractères et nomme le repassage à domicile, Montréal et la Rive-Sud. Les
montants s'y remplissent depuis les réglages (`pageDescription`). Un test
tient ces trois règles, à 50, 55 et 60 $ de l'heure. NIVEX Pro (`pro`) n'en
suit aucune : son titre et sa description sont ceux de l'artisan (« Presseur
en renfort pour nettoyeurs à Montréal | NIVEX Pro »), ses tarifs compris. Une seule exception,
celle de l'accueil, dictée mot pour mot par l'artisan le 13 novembre 2026 :
« Repassage à domicile à Montréal (Westmount, Outremont, L'Île-des-Sœurs,
centre-ville) et sur la Rive-Sud (Saint-Lambert, Brossard, Longueuil). »,
142 caractères, sans prix. Elle nomme sept quartiers de sa liste
(`DESCRIPTION_AREAS`) : si la réservation en refuse un, l'ancienne
description, sans quartier et avec le prix d'entrée, reprend sa place
(`fallback`). La fiche LocalBusiness et `/llms.txt` la reprennent.

**La fiche de la maison** (`localBusinessJsonLd`) est posée par la racine
`app/[locale]/layout.tsx`, la même sur toutes les pages, avec le même `@id`
(`…/#nivex`). Un `DryCleaningOrLaundry`, le sous-type de LocalBusiness le
plus proche : nom « NIVEX Repassage à domicile », nom court « NIVEX »,
téléphone, `CONTACT_EMAIL`, fondateur (`FOUNDER`), logo, image, fourchette
de prix (du plus bas montant affiché, l'Essentiel à 100 $, au plus haut
cycle), horaire, secteurs dans
`areaServed` (Rive-Sud, puis Montréal, un quartier de l'île portant Montréal
comme localité), `sameAs` depuis `SOCIAL_PROFILES` (les pages Facebook et
Instagram de la maison, à leur adresse propre : ni lien de partage ni
paramètre de suivi).
Le LinkedIn de l'artisan est un profil de personne : il va sur le fondateur
(`FOUNDER_PROFILES`), jamais sur la maison. `hasMap` donne la fiche Google
par son identifiant permanent (`GOOGLE_MAPS_URL`, `?cid=…`) : jamais un
lien de partage, ni les coordonnées d'une adresse Google Maps, qui
situeraient le domicile. Google exige une adresse : elle s'arrête à la ville (Longueuil),
sans rue, puisque l'artisan se déplace. Le catalogue (`hasOfferCatalog`)
porte les cinq abonnements et la séance d'essai, puis les pièces à
l'unité ; `makesOffer`, l'heure de plus, les cinq prestations et les frais
de chaque zone (zéro en zone A, un prix chiffré par durée en zone B).
**Chaque offre porte un `Service`, jamais un `Product`** : un produit ferait
chercher à Google des avis, un stock et une livraison. Une fourchette donne
aussi son prix plancher (`price`), que Google exige. Les blocs passent par
`jsonLdHtml`, qui échappe les chevrons.

L'accueil ajoute le `WebSite` (le nom que Google peut afficher à la place du
domaine), et l'accueil comme la page Montréal leur `FAQPage`, avec les
questions qu'elles affichent, une par page. L'accueil et la page
`/presentation` portent le `VideoObject` de la présentation
(`presentationVideoJsonLd`, même `@id`) : nom, description d'une phrase
(capacité et précision comprises), aperçu et fichier en adresses absolues
sur le www, date avec le fuseau de Montréal, durée ISO, langue entendue
`fr-CA`, transcription de la page (la traduction sur les pages anglaises).
Le plan du site déclare la même vidéo pour la page `/presentation`. Google n'affiche plus de
résultat enrichi de FAQ depuis 2026, mais le balisage reste valide et lu par
les assistants.

**Le plan du site** liste les pages de `lib/pages.ts`, dans les deux
langues, avec leur date. **Modifier une page dans le code, c'est avancer sa
date** dans `PUBLIC_PAGES` (contenu, titre, description ou données
structurées ; pas une virgule) : le plan du site l'écrit dans `<lastmod>` et
IndexNow la compare à ce qu'il a envoyé. Ce que l'artisan change depuis
`/admin` se date tout seul (`lib/freshness.ts`) : l'empreinte des réglages
qui paraissent sur les pages (`publicSettings` : prix, durée, pas, préavis,
horizon, offre, horaire, secteurs actifs et frais de leurs zones) est gardée
dans `nivex_public_content`, avec le jour où elle a changé, et chaque page
prend la plus récente des deux dates (`pageDate`). Un réglage sans effet
visible ne la fait pas avancer, et un texte du code non plus : c'est le rôle
de `PUBLIC_PAGES`. Un réglage qui deviendrait visible (une section retirée
qu'on rallume) s'ajoute à `publicSettings`. Les
routes des réglages et des zones l'inscrivent avant et après
l'enregistrement, revalident `/sitemap.xml` (qui se régénère comme les
pages) et préviennent IndexNow après la réponse. Une date qui bouge sans raison fait perdre la confiance
de Google ; on ne la calcule jamais par `git log` (le clone de Vercel n'a
que dix commits). Les tunnels `/reserver` et `/abonnement` n'y sont pas : ils
ne servent qu'à réserver. robots.txt ne les bloque pas (seuls les liens à
jeton, `/fr/abonnement/` avec la barre finale, le sont), et il ne faut pas
les y ajouter. Toute page publique ajoutée va dans `PUBLIC_PAGES`.

**IndexNow** prévient Bing (donc ChatGPT et Copilot), Yandex, Naver et
Seznam ; Google n'y participe pas. La clé est `INDEXNOW_KEY`, publiée dans
`public/<clé>.txt`. Seules partent les pages dont la date a avancé depuis le
dernier envoi réussi (`nivex_indexnow`), et seulement si le fichier de clé
est servi tel quel sur le www. Trois déclencheurs, après la mise en ligne,
jamais pendant `next build` (qui s'exécute avant que le déploiement reçoive
le domaine) : le workflow GitHub `.github/workflows/indexnow.yml`, sur
l'événement de Vercel qui suit un déploiement de production, appelle `POST
/api/indexnow` avec `CRON_SECRET` (secret du dépôt) et le commit déployé —
la route répond 409 tant que le domaine sert la version précédente ;
l'enregistrement des réglages ou des zones ; et, en filet, la tâche
quotidienne. Chaque envoi relit d'abord l'empreinte des réglages visibles,
si bien qu'un changement fait hors de l'admin (une migration) compte aussi.

`/llms.txt` (`lib/llms.ts`) résume la maison pour les assistants, en
français puis en anglais : le service, les zones et leurs frais, les cinq
abonnements et la séance d'essai avec leurs prix, le contact, l'horaire et
les pages principales, dont la présentation en vidéo. `/llms-full.txt` en donne le détail : pièces à l'unité, coût
d'un cycle en zone payante, conditions, les sept questions et leurs
réponses. Rien n'y est écrit à la main, et ils se régénèrent comme les
pages.

La balise de validation de Google Search Console sort de
`GOOGLE_SITE_VERIFICATION` (`lib/brand.ts`, la valeur `content=` seule), sur
toutes les pages de la vitrine : la racine `/` redirige vers `/fr` (308),
et Google lit la page d'arrivée.

**L'icône** est le fer doré de `app/icon.png`, que reprennent
`app/apple-icon.png` et `app/favicon.ico` (16, 32, 48 et 256 px, réduits de
la même image). Google l'affiche à côté du nom dans ses résultats, et il
retient le `.ico`, que Next déclare le premier. Ce fichier est resté le
triangle de Vercel du gabarit de départ jusqu'au 27 octobre 2026 ; un test
l'empêche de revenir. Une icône changée se refait dans les trois fichiers.

`robots.txt` nomme Googlebot, Bingbot, OAI-SearchBot, PerplexityBot et
Claude-SearchBot. Un robot qui trouve son nom ignore le groupe `*` : chaque
groupe répète donc les mêmes interdits (espace artisan, API, liens
personnels de réservation et d'abonnement).

## Mesure d'audience, et la Loi 25

La frontière à tenir, et elle court dans tout le code :

- Le **journal des visites** est anonyme. Date, page, source, type
  d'appareil, ville approximative. Aucune adresse IP n'entre en base —
  l'en-tête de l'hébergeur est lu puis jeté. Aucun identifiant ne relie
  deux lignes : deux visites du même navigateur y sont deux inconnus.
  Oubli automatique à douze mois. Les **lectures de la vidéo** de
  présentation y entrent aussi (`nivex_video_plays`, `recordPlay`) : le
  premier appui sur lecture d'une page affichée, avec la page, le type
  d'appareil et le motif d'un robot, rien d'autre ; mêmes exclusions, même
  oubli, et l'onglet Visites les compte, sans les robots.
- La **provenance** finit attachée à une réservation, donc à une
  personne. Elle reste donc dans le `localStorage` du visiteur et n'en
  sort qu'au moment où il réserve.

L'artisan ne compte jamais, quel que soit l'appareil :

- `/api/visit` écarte toute visite qui porte sa session (`getSession`) ;
- chaque navigateur où il ouvre `/admin` reçoit le marqueur de retrait
  (`nivex.optout`), que lisent le journal **et** `beforeSend`, la mesure de
  l'hébergeur ;
- les navigateurs où il ne se connecte jamais (ceux de Facebook et
  d'Instagram en tête) s'ouvrent une fois sur son lien personnel
  `/fr/ne-pas-compter?cle=…`, affiché dans l'onglet Visites. La clé se
  déduit de `SESSION_SECRET` (`optOutKey`) ; sans elle, la page est un 404.
  Elle n'est jamais comptée (`isPrivatePath`), ni indexée, et `robots.txt`
  l'écarte.

**Google Ads** (10 décembre 2026, demande de l'artisan). Le compte
`AW-18571050575`, la conversion « Book appointment »
(`AW-18571050575/dxcZCNOizbwdEM_8rpdF`), dans `lib/google-ads.ts`. Aucun
conteneur Tag Manager : le site n'en chargeait aucun (relevé en production le
10 décembre), et n'en ajoutez pas un qui enverrait aussi à Google Ads — les
conversions compteraient deux fois.
- **Le tag** : un script en tête de la racine de la vitrine
  (`headScript`, `app/[locale]/layout.tsx`), jamais dans l'espace artisan. Il
  pose le mode de consentement **refusé** pour `ad_storage`, `ad_user_data`,
  `ad_personalization` et `analytics_storage`, masque l'identifiant de clic
  (`ads_data_redaction`), reprend le choix gardé (`nivex.consent`), configure
  le compte, puis ajoute gtag.js au `<head>` : rien ne part avant l'état du
  consentement. Il s'arrête avant tout sur une page privée (`PRIVATE_PATH`,
  le jeton d'un lien personnel ne part pas chez Google) et sur l'appareil
  retiré du décompte (`nivex.optout`) : `gtag` n'y existe pas. La page reste
  préparée à la construction (aucun `headers()`).
- **La bannière** (`ConsentBanner`, `t.consent`) : Accepter ou Refuser, de
  même poids, en bas de l'écran, tant qu'aucun choix n'est gardé ; « Témoins »
  (« Cookies ») au pied de page la rouvre (`ConsentLink`). Accepter passe les
  quatre signaux à `granted`. Elle ne paraît que là où le tag est chargé.
- **La conversion** (`reportConversion`) part dans les quatre tunnels
  (séance, abonnement, collecte, abonnement collecte), seulement après une
  réponse `ok` du serveur et hors mode démonstration, avec le numéro de la
  réservation pour `transaction_id`, en CAD, sans taxe : séance et pièces plus
  frais de déplacement (`estimateCents + travelFeeCents`), premier cycle de
  l'abonnement frais compris (`cycleTotalCents`, `amountOf`), estimation de la
  collecte, premier mois de l'abonnement collecte (`cycleCents`) ; 1 si le
  montant manque. Le numéro se garde dans le navigateur
  (`nivex.conversions`) : un rechargement ne la renvoie pas, et Google écarte
  de lui-même un second `transaction_id`.
- **Le gclid** : retenu avec la provenance de la première visite
  (`cleanGclid`, le premier reçu, même après une première visite venue
  d'ailleurs), jamais envoyé au journal des visites. Il part avec la
  réservation : `nivex_bookings.gclid` (la première visite d'un abonnement),
  et, pour la collecte et ses abonnements, `utm_source`, `utm_campaign` et
  `gclid` (`shortOrigin`). L'admin marque « Google Ads » ces réservations
  (Rendez-vous, Collectes, abonnés collecte). L'anonymisation l'efface.
- La politique de confidentialité le décrit (« Témoins publicitaires de
  Google », Google Ads parmi les fournisseurs, le gclid dans la provenance) ;
  elle ne dit plus que le site ne dépose aucun témoin publicitaire.

Les **familles de sources** (`groupOfSource`) rangent la colonne `source`,
étiquette `utm_source` ou domaine référent : Facebook, Instagram, LinkedIn,
IA, Google, Porte-à-porte, Recommandation, Direct pour tout le reste. Un
lien `?ref=prénom` l'emporte sur tout (`refName` le met au propre). La
provenance de l'arrivée vaut pour toute la session (`nivex.arrival`, dans
`sessionStorage`) : la deuxième page a perdu son `?utm_source=`. Une
réservation se range d'abord au lien de recommandation, puis à la réponse
« Comment avez-vous connu NIVEX ? », puis au navigateur (`bookingGroup`).

Les **liens courts** des imprimés — `/carte`, `/depliant`, `/lettre` —
sont des redirections temporaires de `next.config.ts` vers `/fr` avec
`utm_source=porte-a-porte`. Les codes QR imprimés pointent dessus : ne les
renommez jamais.

`/avis`, celui de la carte de remerciement laissée en fin de séance, est une
route (`app/avis/route.ts`) : il renvoie vers le lien d'avis collé dans
Réglages, ou vers l'accueil s'il n'y en a pas. Si Google change son lien, on
colle le nouveau, et les cartes distribuées suivent. Le middleware le laisse
passer tel quel ; sans cette exception, il devenait `/fr/avis`, une page
introuvable. Même règle : ne le renommez jamais.

Les **robots** restent en base, marqués dans `robot`, et l'onglet les écarte
par défaut. `robotReason` lit l'agent, `navigator.webdriver` et le fuseau
de l'horloge, puis les oublie ; le centre de données se reconnaît aux
colonnes gardées (américain, direct, ordinateur, ville de
`DATACENTER_CITIES`). `bootstrap()` marque aussi les anciennes visites qui
répondent à cette dernière règle.

Les **liens personnels** (`/fr/reservation/<jeton>`, `/fr/abonnement/<jeton>`)
ne se comptent pas non plus (`isPrivatePath`) : leur jeton ouvre la
réservation, et il n'a rien à faire dans le journal ni chez l'hébergeur.
`bootstrap()` efface ceux qu'un journal plus ancien aurait gardés.

**Rien de ce qui touche à la provenance ne doit pouvoir faire échouer une
réservation.** Un référent à rallonge, un compteur abîmé par une
extension : tout est accepté puis nettoyé champ par champ. Perdre une
séance pour un renseignement de marketing serait absurde.

La politique de confidentialité (`i18n/*.ts`, clé `legal.privacy`) décrit
tout cela. **Elle et le code doivent rester d'accord** : si vous changez
ce qui est collecté ou la durée de conservation, changez-la aussi, et la
date dans `LEGAL_UPDATED`.

## Quatre pièges qui ont déjà coûté cher

1. **`saveConnection` préserve les colonnes jsonb par `COALESCE`.** Une
   valeur enregistrée ne bouge plus d'elle-même. Changer une valeur par
   défaut dans le code ne change donc **rien** en production. Selon ce
   qu'on ajoute, il faut une fusion à la lecture (`mergeServices`) ou une
   relecture stricte (`readZonePolicy`, qui n'accepte que la forme 2).
2. **Le serveur vit en UTC.** Un dimanche soir à Montréal y est déjà
   lundi. Tout jour de semaine se lit avec `timeZone: "America/Toronto"`.
3. **Le mode démonstration** (`NIVEX_DEMO=1`) a un double verrou : la
   variable **et** `VERCEL_ENV !== "production"`. Gardez ce verrou sur
   toute variable d'essai que vous ajouteriez.
4. **Les déploiements d'essai de Vercel ont longtemps écrit dans la base
   de production.** Une branche poussée était construite avec la même
   `DATABASE_URL`, et son `bootstrap()` s'exécutait contre la vraie base,
   avant toute fusion. Le 17 octobre 2026, la bascule des zones s'est ainsi
   faite depuis la première version de la branche, et la correction poussée
   ensuite n'a rien changé, puisqu'une grille migrée n'est plus touchée.
   Depuis le 18 octobre, l'intégration Neon de Vercel crée une branche de
   base par déploiement d'essai (« Create Database Branch For Deployment » :
   Preview coché, Production décoché). Chaque version d'essai travaille sur
   une copie prise au déploiement ; la production ne reçoit que ce qui est
   fusionné. La copie garde la connexion Google et les clés Twilio : une
   réservation faite en essai peut encore écrire dans l'agenda, envoyer un
   courriel ou un texto. Une migration de données doit toujours être juste
   dès la fusion, ou se rattraper depuis `/admin`.

## Variables d'environnement

`DATABASE_URL`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`,
`ENCRYPTION_KEY` (32 octets, chiffre le jeton Google en AES-256-GCM),
`SESSION_SECRET`, `NEXT_PUBLIC_SITE_URL` (ignorée en production, qui prend
toujours `SITE_URL`), `CRON_SECRET` (ouvre la tâche quotidienne et
`/api/indexnow` ; la même valeur, en secret du dépôt GitHub, sert au
workflow IndexNow), `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`,
`TWILIO_FROM` (les textos), `SMS_OWNER_TO` (le cellulaire de l'artisan :
sans elle, ni avis, ni réponses relayées, ni alertes d'appel). Facultatives :
`ADMIN_SETUP_CODE`, `NIVEX_DEMO`. `TWILIO_MESSAGING_SERVICE_SID` ne sert plus
depuis le retrait du texto de deux heures avant (14 novembre 2026). Le
modèle complet est dans `.env.example`.

## Avant de pousser

`npm test` puis `npm run build` — dans le conteneur, contre une base
locale : `bash tools/local/build.sh` (mode d'emploi dans
`tools/local/README.md`). `npx eslint src` sort **deux erreurs
anciennes** (deux règles React sur des composants d'avant : `SiteHeader` et
la page de gestion d'une réservation) : comptez-les avant et après votre
travail, et n'en ajoutez pas une troisième. Un `<a>` vers `/api/auth/google`
est voulu (le détour OAuth quitte l'application) : il porte un
`eslint-disable-next-line` commenté. Ne lisez pas sa sortie avec `| tail -1` — la
dernière ligne est vide, et on croit le lint propre alors qu'il ne l'est
pas.

Treize fichiers de tests, en `tsx` sans cadre : `cleaning` (la grille, l'express, TPS et TVQ, le prix figé, le passage d'une collecte, les jours ouvrables, une commande taxée, la facture et le courriel sans coût du nettoyeur, les textes, les liens, rien dans le suivi), `revenue` (cycles d'abonné, mois de collecte, corrections, totaux, provenance, CSV, rien hors de l'admin), `availability` (créneaux,
chevauchements, temps hors séance, le changement d'horaire daté du samedi), `booking` (courriels et rappel de la veille, son essai, durées,
trois temps, séance d'essai, pièces à l'unité, foire aux questions, la
planche à repasser),
`sms` (modèles, la planche à repasser, numéros canadiens, alphabet, appels et alerte d'appel
manqué, numéro du client sur le cellulaire et nouvel essai, longueur d'un
texto, conversations lues chez Twilio, envoi depuis l'onglet, photos
jointes), `provenance` (zone
desservie, journal, provenance, familles de sources, robots, bilan,
lectures de la vidéo, Google Ads : script du head joué sur un faux
navigateur, conversion unique, gclid, bannière et politique),
`travel` (secteurs, zones, frais,
conflits de préfixes, historique, les trois zones et leur migration, le repli de l'île et du Canada, le code mal écrit, la liste pour Google à 20 lignes, Montréal, les quartiers de l'artisan et
leur migration, l'horaire daté dans la ligne, la fiche et llms.txt, titres et descriptions de chaque
page, hreflang, fiche LocalBusiness, llms.txt, robots, plan du site, origine
www, IndexNow, la vidéo : fichier en lecture continue, VideoObject, page de
présentation, middleware), `subscription`
(les cinq formules, leurs clés et leurs mots d'adresse, le nom lu par la
clé, les noms de la migration, grille des dates, rang des visites, montants,
délai de la veille, le client non averti et l'horaire à jour, l'avis de
l'artisan, déplacement d'une visite sur un agenda simulé —
`tests/tools/fake-google.mjs` — et la raison d'un refus), `pro` (les
séances NIVEX Pro : série chaque semaine, heures d'une séance, tarifs,
créneaux à domicile fermés une heure avant et après, refus nommé, contact
non averti, total par semaine, courriels et texto de rappel, la marge de
trajet réglée, le texto d'annulation), `invoice` (les
factures : numéro, totaux et taxes, lignes d'une séance à domicile et en
atelier, dates en clair, courriel, PDF relu par `pdftotext`, totaux de
l'année, filtres, CSV, les pièces repassées et leur encadré, la
confirmation de paiement), `partner` (le code, le prénom et l'initiale, le
barème par clé de formule, la prime d'un client, le lien partenaire, le
bilan PDF sans nom complet ni coordonnées, la politique), `safety` (le
suivi de sécurité : statuts, heures des alertes, essai, code, appareils,
courriels sans code). Plus un
contrôle de contraste en Python, qui doit rester à 27/27.

Ce que les tests ne couvrent pas, et qu'il faut éprouver autrement :

- **Un déplacement de visite, par le vrai code.** `moveVisit` écrit en base :
  le banc le rejoue sur PostgreSQL, Google simulé, aucun appel sortant
  (`tools/local/scenario-deplacement.mjs`, relais lancé).
- **Avertir le client, par le vrai code** : une fausse abonnée dont la
  première visite est déplacée trois fois case décochée (rien ne lui part),
  puis « Envoyer la confirmation au client » (un seul courriel, l'heure
  finale) ; l'annulation sans avertir et son remplacement, une page d'avant
  la case, un déplacement fait par l'abonnée, une séance réservée sur le
  site puis annulée sans avertir (`tools/local/scenario-avertir.mjs`, relais
  lancé). Le même essai se joue dans Chromium sur `next start`, Google et
  Twilio simulés dans le processus du serveur (`NODE_OPTIONS="--import tsx
  --import …"`, un module qui installe `tests/tools/fake-google.mjs`).
- **Les rappels de séance, par le vrai code** : un faux client à la séance
  et une fausse abonnée, Google et Twilio simulés ; qui reçoit quoi à la
  réservation, à l'abonnement, à la tâche du matin, au déplacement et à
  l'annulation, sans aucun texto programmé ; le retrait de ceux que
  l'ancienne version avait laissés ; l'essai du rappel de l'onglet Connexion
  (`tools/local/scenario-rappels.mjs`, relais lancé).
- **La planche à repasser, par le vrai code** : trois faux clients, un par
  réponse, et une page restée ouverte sans réponse ; la réponse en base,
  l'avis de l'artisan (« À contacter »), la confirmation et le rappel du
  client (`tools/local/scenario-planche.mjs`, relais lancé). Le tunnel
  lui-même se joue dans Chromium sur `next start`, une fois par réponse et
  par langue, jusqu'à « C'est confirmé » : la base est locale, aucune
  réservation n'est réelle.
- **Les séances NIVEX Pro, par le vrai code** : une entreprise test
  (test@example.com), une série de deux mardis de 18 h 15 à 22 h 15 ; le
  courriel au contact et sa copie cachée, l'agenda, les créneaux à domicile
  par `/api/schedule` avant et après, une réservation forcée refusée, un
  déplacement sans avertir puis « Envoyer la confirmation », le rappel de la
  veille, les heures réelles, l'annulation de la série
  (`tools/local/scenario-entreprises.mjs`, relais lancé). `KEEP=1` garde
  l'entreprise et ses séances pour regarder l'admin sur `next start` ;
  `CLEAN=1` les efface.
- **Les factures, par le vrai code** : un essai par type avec
  test@example.com, « Envoyer la facture : oui » : une séance en atelier
  dont on inscrit les heures, une séance à domicile marquée terminée
  (première réservation, zone B, pièces à l'unité, temps de plus), la
  première visite d'un abonné VIP marquée effectuée. Chaque fois le courriel,
  sa copie cachée et le PDF joint, relu (numéro, lignes, total), puis
  « Marquer comme payée » ; ensuite la numérotation (brouillon effacé,
  annulée qui garde son numéro, second clic) et les totaux
  (`tools/local/scenario-factures.mjs`, relais lancé, PDF reçus dans
  `OUT`). Les pièces par catégorie sur les trois, et la confirmation de
  paiement. À la fin, les factures d'essai s'effacent et le compteur revient
  à sa valeur d'avant ; `FRESH=1` le remet d'abord à 002 ; `KEEP=1` garde
  tout.
- **Un seul horaire, par le vrai code** : un vendredi, un client réserve de
  10 h à 12 h ; une séance entreprise par-dessus est refusée, une autre dans
  la marge avertit, une de 15 h à 17 h s'inscrit et ferme 14 h – 18 h en
  ligne ; une marge de 1 h 30 ferme 18 h ; un client qui force 17 h 30 est
  refusé ; les deux annulations, « Avertir le client » cochée, envoient
  courriel et texto et libèrent le créneau
  (`tools/local/scenario-horaire.mjs`, relais lancé ; tout s'efface, la
  marge revient à sa valeur).
- **Les partenaires, par le vrai code** : un partenaire TEST ; la
  vérification publique du code, une séance réservée avec « test », une avec
  un code inconnu (elle passe, sans lien), un second code pour le même client
  (le premier reste), la correction par l'artisan, un partenaire désactivé,
  un abonné VIP recommandé (en attente, à verser au 2ᵉ paiement, versée), un
  Forfait Cortège, le bilan PDF du mois (prénom et initiale seulement)
  (`tools/local/scenario-partenaires.mjs`, relais lancé ; tout s'efface,
  `KEEP=1` garde tout).
- **La collecte, par le vrai code** : une commande sans lavage un lundi soir
  (livrée le lendemain soir) et une avec lavage un vendredi matin (livrée le
  lundi), chacune de Réservée à Payée, bordereau, pièces reçues, photo de
  défaut, facture envoyée à la livraison et PDF relu ; un code hors zone,
  « propres et secs » exigé, le blocage dans les deux sens avec les séances à
  domicile, la tournée du lundi, une annulation, et les textes reçus en
  « nous » (`tools/local/scenario-collectes.mjs`, relais lancé, PDF dans
  `OUT` ; tout s'efface, compteur de factures compris, `KEEP=1` garde tout).
- **L'abonnement collecte, par le vrai code** : une abonnée test, Collecte 20
  en zone B avec options ; cinq passages, livraisons chaînées, agenda,
  messages ; une séance à domicile refusée sur un passage ; un passage
  annulé (le mois se prolonge), la tâche du matin qui pose le suivant, le
  rappel avec le paiement, « Paiement reçu », la fin sans avertir
  (`tools/local/scenario-abonnement-collecte.mjs`, relais lancé ; tout
  s'efface, `KEEP=1` garde tout).
- **Le suivi de sécurité, par le vrai code** : une séance à domicile, une
  collecte et une visite ajoutée, fictives ; le programme de 7 h, « Visite
  ajoutée aujourd'hui », les gestes, l'alerte, la seconde, la fin d'alerte,
  « Tester l'alerte » (la fausse visite s'efface), le code et son verrou, un
  nouvel appareil, « Déconnecter tous les appareils » ; chaque courriel à
  `SAFETY_INBOX` seulement (`tools/local/scenario-suivi.mjs`, relais lancé ;
  tout s'efface, `KEEP=1` garde tout).

- **Les revenus par client, par le vrai code** : des clients fictifs depuis
  septembre, un abonné VIP à neuf visites dont une annulée, une entreprise,
  une collecte, un partenaire, un paiement ajouté puis modifié, annulé et
  rétabli, le journal, l'export (`tools/local/scenario-revenus.mjs`, relais
  lancé ; tout s'efface, `KEEP=1` garde tout pour regarder l'onglet).

- **Le nettoyage, par le vrai code** : une collecte « Avec nettoyage »
  (chemises et parure à la grille, livrée 4 jours ouvrables après, TPS et
  TVQ dans la confirmation), un veston et l'express ajoutés avec le coût du
  nettoyeur, la facture de la livraison, puis le nettoyage d'une visite
  ajoutée dans les revenus et absent du suivi
  (`tools/local/scenario-nettoyage.mjs`, relais lancé ; tout s'efface,
  `KEEP=1` garde tout pour regarder l'onglet Collectes).

- **Les trois zones, par le vrai code** : les codes d'essai de l'artisan
  au vérificateur (J4K et H2S sans frais, H1G et H7N à 15 $ et 10 $, J6A et
  G1R à 25 $ et 20 $ avec l'appel, un code mal écrit refusé), une séance en
  zone B et une en zone C (reçue, jamais dite confirmée, sans invitation ni
  rappel avant l'appel, puis « Client appelé, séance confirmée », une seule
  fois), un abonnement en zone B et un en zone C
  (`tools/local/scenario-trois-zones.mjs`, relais lancé ; tout s'efface).

- **Le schéma.** `bootstrap()` ne s'exécute qu'en production. Passez-le
  sur un vrai PostgreSQL, **deux fois** pour l'idempotence : le banc le
  fait par le vrai code (`npx tsx tools/local/schema.mjs`, relais lancé),
  sur une base vide puis sur la même. Une contrainte mal écrite a déjà fait tomber le
  site : elle levait une erreur hors de la liste `EXCEPTION`, et les
  réglages se lisaient comme un compte Google absent.
- **Le rendu.** Chromium est là, sous
  `/opt/pw-browsers/chromium-1194/chrome-linux/chrome`, avec
  `playwright-core`. Lancez `next start` (`tools/local/start.sh`) et
  regardez vraiment la page, au téléphone comme à l'écran
  (`tools/local/shots.cjs`). Un piège : après un enregistrement depuis
  `/admin` (réglages ou zones), `next start` sert l'accueil en 404 et les
  autres pages en 500 jusqu'au redémarrage. C'est son cache de fichiers :
  la revalidation lui fait oublier les pages préparées, et `dynamicParams =
  false` les refuse alors. Vercel n'est pas touché : il lance Next en mode
  minimal, où cette branche ne s'exécute pas. Redémarrez le serveur local
  après un tel enregistrement ; n'en concluez pas que la production tombe.

La production se déploie depuis `main` : **demandez avant de fusionner.**
