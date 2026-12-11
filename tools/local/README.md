# Banc d'essai local

Faire tourner le site construit, contre une base PostgreSQL du conteneur,
pour voir une page, éprouver un tunnel ou l'espace artisan avant de pousser.
Rien de tout cela ne touche la production : la base est locale, les
secrets sont factices (`env.sh`).

Le site parle à Neon par HTTP (`@neondatabase/serverless`). Le relais
`neon-relay.mjs` imite ce protocole sur `https://localhost/sql` et rejoue
chaque requête sur le PostgreSQL du conteneur.

## Une fois par conteneur

```bash
bash tools/local/setup.sh
```

PostgreSQL 16, ffmpeg, Playwright et son Chromium sont déjà dans l'image.
Le script démarre PostgreSQL, crée le rôle et la base `nivex`, un
certificat pour `localhost` (dans `certs/`, ignoré par git) et installe le
pilote `pg` du relais.

## À chaque essai

```bash
node tools/local/neon-relay.mjs &        # le relais (port 443)
bash tools/local/build.sh                # schéma, ligne de réglages, puis next build
bash tools/local/start.sh &              # http://localhost:3000
```

`build.sh` pose d'abord le schéma en un seul processus
(`npx tsx tools/local/schema.mjs`) : sur une base vide, les trois processus
de `next build` créeraient les mêmes tables en même temps et la
construction échouerait. Le même script éprouve un changement de schéma :
deux passages de suite, sur une base vide puis sur la même, doivent finir
par « schéma posé » sans avertissement `[nivex]`.

Pour un outil qui lance des commandes en arrière-plan, lancer le relais et
`start.sh` chacun comme tâche de fond, avec un long délai.

- **Les partenaires, par le vrai code** :
  `bash -c 'source tools/local/env.sh && npx tsx tools/local/scenario-partenaires.mjs'`
  (relais lancé). Un partenaire TEST : codes reconnu et inconnu, client lié
  au premier partenaire, primes, Forfait Cortège, bilan PDF (dans `OUT`).
  Tout s'efface ; `KEEP=1` garde tout pour regarder l'onglet Partenaires.
- **La collecte, par le vrai code** :
  `bash -c 'source tools/local/env.sh && npx tsx tools/local/scenario-collectes.mjs'`
  (relais lancé). Une commande sans lavage et une avec lavage, de Réservée
  à Payée, factures relues (PDF dans `OUT`), hors zone, blocage avec les
  séances à domicile, tournée, textes en « nous ». Tout s'efface ; `KEEP=1`
  garde tout pour regarder l'onglet Collectes.
- **Un seul horaire, par le vrai code** :
  `bash -c 'source tools/local/env.sh && npx tsx tools/local/scenario-horaire.mjs'`
  (relais lancé). Un client à domicile, une séance entreprise refusée
  par-dessus, une autre qui ferme sa marge de trajet en ligne, les
  annulations avec « Avertir le client ». Tout s'efface.
- **Les factures, par le vrai code** :
  `FRESH=1 bash -c 'source tools/local/env.sh && npx tsx tools/local/scenario-factures.mjs'`
  (relais lancé). Un essai par type (entreprise, à domicile, abonné) avec
  test@example.com : la facture part à la fin de la séance, le scénario
  relit le courriel et le PDF joint, puis la marque payée ; les PDF reçus
  vont dans `OUT` (par défaut `/tmp/nivex-factures`). `FRESH=1` remet le
  compteur du banc à 002 (jamais en production) ; `KEEP=1` garde tout pour
  regarder l'onglet Factures.
- **Espace artisan** : `node tools/local/session.mjs > /tmp/s.txt`, puis le
  cookie `nivex_session` (domaine `localhost`) dans Playwright, ou
  `-H "cookie: nivex_session=…"` avec curl. La route PATCH
  `/api/admin/settings` enregistre des réglages comme l'onglet le ferait.
- **Captures** : `node tools/local/shots.cjs http://localhost:3000/fr /tmp/captures "#presentation"`
  (390 px et 1280 px).
- **Déplacer des visites d'abonné, par le vrai code** :
  `bash -c 'source tools/local/env.sh && npx tsx tools/local/scenario-deplacement.mjs'`
  (relais lancé, pas besoin de construire). Google et Twilio sont simulés
  (`tests/tools/fake-google.mjs`) : rien ne sort du conteneur. Le scénario
  pose un abonné VIP, déplace sa 3/4 au mardi puis sa 4/4 au vendredi
  libéré, éprouve chaque refus et les replis quand Google refuse, puis
  efface ce qu'il a écrit.
- **Les rappels de séance, par le vrai code** :
  `bash -c 'source tools/local/env.sh && npx tsx tools/local/scenario-rappels.mjs'`
  (relais lancé). Un faux client à la séance et une fausse abonnée VIP ;
  Google et Twilio simulés, rien ne sort. Le scénario vérifie qui reçoit
  quoi (confirmations, rappel de la veille, déplacement, annulation, avis
  de l'artisan) et qu'aucun texto ne se programme plus, retire les textos
  de deux heures avant laissés par l'ancienne version, rallume puis coupe
  les rappels, envoie l'essai du rappel de l'onglet Connexion, et termine
  par la liste de ce que chacun a reçu. Il efface ce qu'il a écrit.
- **La planche à repasser, par le vrai code** :
  `bash -c 'source tools/local/env.sh && npx tsx tools/local/scenario-planche.mjs'`
  (relais lancé). Trois faux clients réservent, un par réponse (Oui, Non,
  Je ne suis pas sûr), puis une page restée ouverte sans réponse ; le
  scénario vérifie la réponse en base, l'avis de l'artisan (« À contacter »
  pour Non et Pas sûr), la confirmation et le rappel de la veille du
  client, avec la ligne de la planche. Il efface ce qu'il a écrit. La
  grille horaire de la base locale passe à 7 h – 22 h tous les jours.
- **Avertir le client, par le vrai code** :
  `bash -c 'source tools/local/env.sh && npx tsx tools/local/scenario-avertir.mjs'`
  (relais lancé). Une fausse abonnée (client.essai@example.com) : sa
  première visite est déplacée trois fois case décochée, sans qu'aucun
  courriel ni texto lui parte, puis « Envoyer la confirmation au client »
  lui envoie un seul courriel avec l'heure finale, qu'il affiche. Suivent
  l'annulation sans avertir et son remplacement, une page d'avant la case,
  un déplacement fait par l'abonnée et une séance annulée sans avertir. Il
  efface ce qu'il a écrit.
- **Le suivi de sécurité, par le vrai code** :
  `bash -c 'source tools/local/env.sh && npx tsx tools/local/scenario-suivi.mjs'`
  (relais lancé). Une séance à domicile, une collecte et une visite ajoutée,
  fictives (514 555-0123) : programme de 7 h, visite ajoutée, « J'arrive »,
  « Prolonger », l'alerte et la seconde, la fin d'alerte, « Tester
  l'alerte » (la fausse visite s'efface), le code (bcrypt, verrou après 5
  codes faux), un nouvel appareil, « Déconnecter tous les appareils ».
  Chaque courriel va à `SAFETY_INBOX` et à elle seule. Il efface ce qu'il a
  écrit ; `KEEP=1` garde tout (le code d'essai est alors
  `nouveau-code-2026`).
- **Les séances NIVEX Pro, par le vrai code** :
  `bash -c 'source tools/local/env.sh && npx tsx tools/local/scenario-entreprises.mjs'`
  (relais lancé). Une entreprise test (test@example.com) et une série de
  deux mardis de 18 h 15 à 22 h 15 : le courriel au contact (gardé en HTML
  dans `OUT`, `/tmp/nivex-entreprises` par défaut), l'agenda, les créneaux
  à domicile avant et après par `/api/schedule`, une réservation forcée
  refusée, un déplacement sans avertir puis « Envoyer la confirmation », le
  rappel de la veille, les heures réelles, l'annulation. Il pose l'horaire
  de la production dans la base locale et efface ce qu'il a écrit ;
  `KEEP=1` garde l'entreprise et ses deux séances pour l'admin sur
  `next start`, `CLEAN=1` les efface ensuite.
- **Une autre base** : `NIVEX_DB=essai` pour `setup.sh`, le relais, `build.sh` et `start.sh`.

## Ce qui surprend

- **`next build` échoue sur les polices** (« next/font/google queries have
  exactly one entry », ou « Cannot read properties of null (reading '1') »
  dans le chargeur Google) : un téléchargement raté est resté en cache.
  Effacer `.next`, puis relancer `build.sh` (vu le 9 novembre 2026).

- **Après un enregistrement depuis `/admin`**, `next start` sert l'accueil
  en 404 et le reste en 500 : redémarrer `start.sh`. Vercel n'a pas ce
  défaut.
- **Les pages préparées se régénèrent toutes les cinq minutes.** Un réglage
  changé directement en base paraît sur les pages rendues à la visite
  (`/fr/reserver`) tout de suite, sur les autres après cinq minutes et deux
  visites, ou après une nouvelle construction.
- **Le Chromium du conteneur ne lit ni H.264 ni AAC.** Pour éprouver le
  lecteur de la vidéo, servir une copie WebM à la même adresse :
  `ffmpeg -i public/videos/nivex-presentation.mp4 -t 20 -c:v libvpx-vp9 -b:v 600k -c:a libopus /tmp/essai.webm`,
  puis `context.route(/nivex-presentation\.mp4/, r => r.fulfill({ contentType: "video/webm", body }))`.
  Le fichier réel se vérifie avec `ffprobe` et `ffmpeg -v error -i … -f null -`.
- **Le bouton lecture du lecteur natif** est dessiné par le navigateur, hors
  de la page : viser son emplacement (en bas à gauche) ou la touche Espace
  sur l'élément `video`.
- **Playwright se déclare « HeadlessChrome »** : ses visites et ses lectures
  s'inscrivent marquées robot, donc hors des comptes de l'onglet Visites.
- **La production n'est pas joignable** depuis le conteneur (réglages réseau
  de la session) : on la confirme par le journal du workflow IndexNow
  (voir HANDOFF.md).
