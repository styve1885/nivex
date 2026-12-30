import { neon, type NeonQueryFunction } from "@neondatabase/serverless";
import { DEFAULT_ZONE_POLICY, addAreaSectors, describeChanges, mergeZonesAB, threeZones2026, threeZones2026Problems, type ZonePolicy } from "./travel";
import { DATACENTER_CITIES, PERSONAL_PATH } from "./attribution";
import { repricePickup2026 } from "./pickup-shared";

/**
 * Neon (Postgres) via HTTP. Une seule connexion logique par instance
 * serverless, et un bootstrap de schéma idempotent exécuté au plus une
 * fois par instance.
 */

function connectionString(): string | undefined {
  return (
    process.env.DATABASE_URL ||
    process.env.POSTGRES_URL ||
    process.env.DATABASE_URL_UNPOOLED ||
    process.env.POSTGRES_URL_NON_POOLING
  );
}

export function isDbConfigured(): boolean {
  return Boolean(connectionString());
}

let _sql: NeonQueryFunction<false, false> | null = null;

export function sql(): NeonQueryFunction<false, false> {
  if (_sql) return _sql;
  const url = connectionString();
  if (!url) throw new DbNotConfiguredError();
  _sql = neon(url);
  return _sql;
}

export class DbNotConfiguredError extends Error {
  constructor() {
    super("DATABASE_URL is not configured");
    this.name = "DbNotConfiguredError";
  }
}

let _schema: Promise<void> | null = null;

export function ensureSchema(): Promise<void> {
  if (!_schema) _schema = bootstrap().catch((e) => { _schema = null; throw e; });
  return _schema;
}

async function bootstrap() {
  const q = sql();

  await q`
    CREATE TABLE IF NOT EXISTS nivex_settings (
      id              integer PRIMARY KEY DEFAULT 1,
      owner_email     text,
      owner_name      text,
      owner_picture   text,
      refresh_token   text,
      calendar_id     text        NOT NULL DEFAULT 'primary',
      timezone        text        NOT NULL DEFAULT 'America/Toronto',
      business_name   text        NOT NULL DEFAULT 'NIVEX',
      hourly_rate     integer     NOT NULL DEFAULT 5500,   -- suit DEFAULT_HOURLY_RATE (settings.ts)
      currency        text        NOT NULL DEFAULT 'CAD',
      min_minutes     integer     NOT NULL DEFAULT 120,
      buffer_minutes  integer     NOT NULL DEFAULT 30,
      lead_hours      integer     NOT NULL DEFAULT 24,
      horizon_days    integer     NOT NULL DEFAULT 90,
      slot_step       integer     NOT NULL DEFAULT 30,
      first_hour_free boolean     NOT NULL DEFAULT true,
      paused          boolean     NOT NULL DEFAULT false,
      hours           jsonb,
      service_area    jsonb,
      travel_policy   jsonb,
      services        jsonb,
      connected_at    timestamptz,
      updated_at      timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT nivex_settings_singleton CHECK (id = 1)
    )`;

  await q`
    CREATE TABLE IF NOT EXISTS nivex_bookings (
      id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      ref              text UNIQUE NOT NULL,
      manage_token     text UNIQUE NOT NULL,
      locale           text        NOT NULL DEFAULT 'fr',
      status           text        NOT NULL DEFAULT 'confirmed',
      client_name      text        NOT NULL,
      client_email     text        NOT NULL,
      client_phone     text        NOT NULL,
      address          text        NOT NULL,
      city             text        NOT NULL,
      postal_code      text        NOT NULL,
      notes            text,
      items            jsonb       NOT NULL DEFAULT '[]'::jsonb,
      starts_at        timestamptz NOT NULL,
      ends_at          timestamptz NOT NULL,
      duration_minutes integer     NOT NULL,
      estimate_cents   integer     NOT NULL DEFAULT 0,
      currency         text        NOT NULL DEFAULT 'CAD',
      first_hour_free  boolean     NOT NULL DEFAULT false,
      google_event_id  text,
      email_sent       boolean     NOT NULL DEFAULT false,
      created_at       timestamptz NOT NULL DEFAULT now(),
      cancelled_at     timestamptz
    )`;

  await q`CREATE INDEX IF NOT EXISTS nivex_bookings_starts_idx ON nivex_bookings (starts_at DESC)`;
  await q`CREATE INDEX IF NOT EXISTS nivex_bookings_email_idx  ON nivex_bookings (lower(client_email))`;

  /*
   * Garde-fou anti double-réservation.
   *
   * L'index unique empêche deux rendez-vous à la même heure pile. Il ne
   * suffit pas : 10 h–13 h et 11 h–12 h ont des heures de début
   * différentes mais se chevauchent. La contrainte d'exclusion ci-dessous
   * ferme la course pour de bon — deux requêtes concurrentes ne peuvent
   * plus insérer des plages qui se recoupent.
   */
  await q`
    CREATE UNIQUE INDEX IF NOT EXISTS nivex_bookings_active_slot_idx
    ON nivex_bookings (starts_at)
    WHERE status IN ('confirmed', 'pending')`;

  await q`
    DO $$ BEGIN
      ALTER TABLE nivex_bookings
        ADD CONSTRAINT nivex_bookings_no_overlap
        EXCLUDE USING gist (tstzrange(starts_at, ends_at) WITH &&)
        WHERE (status IN ('confirmed', 'pending'));
    EXCEPTION
      WHEN duplicate_object THEN NULL;
      WHEN duplicate_table  THEN NULL;
    END $$`;

  /*
   * Le temps réellement occupé par une séance, ligne par ligne.
   *
   * `setup_minutes` dit combien de minutes l'artisan passe sur place hors du
   * temps réservé, avant et après la séance. Zéro depuis le 22 octobre 2026 :
   * l'installation et le rangement sont compris dans la séance, et le créneau
   * bloqué est la séance elle-même. Quinze pour les rendez-vous pris avant,
   * et pour les abonnés dont la case « arrivée 15 min avant » est cochée :
   * deux séances qui se touchent pile — 13 h–15 h puis 15 h–17 h — se
   * chevaucheraient dans la vraie vie, l'artisan rangeant chez l'un pendant
   * qu'il devrait s'installer chez l'autre.
   *
   * La valeur par défaut reste quinze : une ligne écrite sans la préciser —
   * par l'ancienne version, le temps d'un déploiement — garde le déroulement
   * qu'on lui a promis. Le code d'aujourd'hui l'écrit toujours.
   */
  await q`ALTER TABLE nivex_bookings ADD COLUMN IF NOT EXISTS setup_minutes integer NOT NULL DEFAULT 15`;

  /*
   * La garde porte sur ce temps occupé. Elle passe par une fonction déclarée
   * IMMUTABLE parce qu'une contrainte d'exclusion indexe son expression, et
   * qu'un index refuse tout ce qui ne l'est pas. Or `timestamptz - interval`
   * est seulement STABLE aux yeux de Postgres : l'intervalle pourrait
   * contenir des mois ou des jours, dont la durée dépend du fuseau. Ici il ne
   * contient que des minutes, qui durent la même chose partout — la
   * déclaration est donc exacte, et non un passe-droit.
   *
   * Tout ceci est un confort, pas une fondation : la ligne de défense qui
   * compte reste la contrainte simple posée plus haut. Un échec ici ne doit
   * donc jamais empêcher le site de démarrer.
   */
  try {
    await q`
      CREATE OR REPLACE FUNCTION nivex_occupied(starts_at timestamptz, ends_at timestamptz, setup_minutes integer)
      RETURNS tstzrange
      LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $fn$
        SELECT tstzrange(
          starts_at - make_interval(mins => setup_minutes),
          ends_at   + make_interval(mins => setup_minutes)
        )
      $fn$`;

    /* Seule la garde déjà posée se tait. Tout autre refus — des rendez-vous
       déjà trop serrés, en tête — remonte jusqu'au `catch` ci-dessous et s'y
       consigne : avalé dans la base, il laissait la garde absente sans que
       rien ne le dise, et retentée en vain à chaque démarrage. */
    await q`
      DO $$ BEGIN
        ALTER TABLE nivex_bookings
          ADD CONSTRAINT nivex_bookings_no_overlap_occupied
          EXCLUDE USING gist (nivex_occupied(starts_at, ends_at, setup_minutes) WITH &&)
          WHERE (status IN ('confirmed', 'pending'));
      EXCEPTION
        WHEN duplicate_object THEN NULL;
        WHEN duplicate_table  THEN NULL;
      END $$`;

    /* L'ancienne garde comptait un quart d'heure autour de toute séance. Elle
       ne tombe qu'une fois la nouvelle en place : si celle-ci échoue, le
       `catch` saute ces lignes et l'ancienne reste. */
    await q`ALTER TABLE nivex_bookings DROP CONSTRAINT IF EXISTS nivex_bookings_no_overlap_setup`;
    await q`DROP FUNCTION IF EXISTS nivex_occupied(timestamptz, timestamptz)`;
  } catch (e) {
    /* Une base sans droit de créer des fonctions, une version de Postgres
       récalcitrante, des rendez-vous déjà trop serrés : aucune de ces
       raisons ne justifie de fermer la maison. */
    console.warn("[nivex] garde anti-chevauchement élargie non posée :", (e as Error).message);
  }

  /* Messages du formulaire de contact. Conservés même si l'envoi du
     courriel échoue : rien ne doit se perdre. */
  await q`
    CREATE TABLE IF NOT EXISTS nivex_messages (
      id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      locale     text        NOT NULL DEFAULT 'fr',
      name       text        NOT NULL,
      email      text,
      phone      text,
      subject    text,
      body       text        NOT NULL,
      email_sent boolean     NOT NULL DEFAULT false,
      read_at    timestamptz,
      created_at timestamptz NOT NULL DEFAULT now()
    )`;

  /* Le courriel n'est plus obligatoire : une demande de créneau peut
     n'arriver qu'avec un nom et un numéro de téléphone. Migration en place
     pour les bases créées avant cette règle. */
  await q`ALTER TABLE nivex_messages ALTER COLUMN email DROP NOT NULL`;

  await q`CREATE INDEX IF NOT EXISTS nivex_messages_created_idx ON nivex_messages (created_at DESC)`;

  /* Journal d'audit léger — utile pour comprendre après coup. */
  await q`
    CREATE TABLE IF NOT EXISTS nivex_events (
      id         bigserial PRIMARY KEY,
      kind       text        NOT NULL,
      detail     jsonb,
      created_at timestamptz NOT NULL DEFAULT now()
    )`;

  /*
   * Provenance d'une réservation.
   *
   * Ces colonnes arrivent après coup : la table existe déjà en production,
   * et les rendez-vous déjà pris n'ont évidemment pas de provenance. Elles
   * sont donc toutes facultatives, et un ancien rendez-vous se lit comme
   * « provenance inconnue » plutôt que de faire échouer la lecture.
   */
  await q`ALTER TABLE nivex_bookings ADD COLUMN IF NOT EXISTS heard_from     text`;
  await q`ALTER TABLE nivex_bookings ADD COLUMN IF NOT EXISTS utm_source     text`;
  await q`ALTER TABLE nivex_bookings ADD COLUMN IF NOT EXISTS utm_medium     text`;
  await q`ALTER TABLE nivex_bookings ADD COLUMN IF NOT EXISTS utm_campaign   text`;
  await q`ALTER TABLE nivex_bookings ADD COLUMN IF NOT EXISTS referrer       text`;
  await q`ALTER TABLE nivex_bookings ADD COLUMN IF NOT EXISTS landing_page   text`;
  await q`ALTER TABLE nivex_bookings ADD COLUMN IF NOT EXISTS first_seen_at  timestamptz`;
  await q`ALTER TABLE nivex_bookings ADD COLUMN IF NOT EXISTS visit_count    integer`;
  /* Le prénom du lien de recommandation suivi, et le nom que la personne
     écrit elle-même sous « Qui vous a recommandé ? ». */
  await q`ALTER TABLE nivex_bookings ADD COLUMN IF NOT EXISTS referral       text`;
  await q`ALTER TABLE nivex_bookings ADD COLUMN IF NOT EXISTS referred_by    text`;
  /* L'identifiant de clic de Google Ads (`?gclid=`), de la première visite
     qui en portait un (10 décembre 2026). Effacé à l'anonymisation. */
  await q`ALTER TABLE nivex_bookings ADD COLUMN IF NOT EXISTS gclid          text`;

  /* Frais de déplacement.
   *
   * Dans leur propre colonne, et non fondus dans l'estimation : ils ne sont
   * pas du temps de repassage, l'offre « première heure offerte » n'a donc
   * aucune prise sur eux, et le client comme l'artisan doivent pouvoir lire
   * la ligne séparément. Le libellé de la zone est recopié avec eux — un
   * tarif qui change plus tard ne doit pas réécrire l'histoire d'une
   * réservation déjà prise. */
  await q`ALTER TABLE nivex_bookings ADD COLUMN IF NOT EXISTS travel_fee_cents integer NOT NULL DEFAULT 0`;
  await q`ALTER TABLE nivex_bookings ADD COLUMN IF NOT EXISTS travel_zone      text`;

  /* La grille des zones et des frais, réglée depuis /admin.
   *
   * La colonne garde son nom d'origine : elle a porté successivement des
   * zones à frais, une politique de temps de trajet, trois cercles de
   * préfixes, et aujourd'hui des secteurs rattachés à des zones. La renommer
   * obligerait à migrer pour un gain cosmétique, et `readZonePolicy` exige
   * déjà la forme qu'elle doit avoir. */
  await q`ALTER TABLE nivex_settings ADD COLUMN IF NOT EXISTS travel_policy jsonb`;

  /* L'historique de l'onglet « Zones et frais » : une ligne par changement. */
  await q`
    CREATE TABLE IF NOT EXISTS nivex_zone_history (
      id         bigserial PRIMARY KEY,
      summary    text        NOT NULL,
      author     text,
      created_at timestamptz NOT NULL DEFAULT now()
    )`;

  /*
   * La bascule vers les secteurs, écrite une seule fois.
   *
   * Toute grille enregistrée sous une forme antérieure — les trois cercles,
   * ou rien — est remplacée par la grille par défaut, et la bascule se note
   * dans l'historique. Une grille déjà à la forme 2 n'est jamais touchée :
   * la condition ne la retient pas, et un second passage ne fait rien. C'est
   * ce qui rend l'instruction idempotente, et ce qui garantit qu'une valeur
   * réglée depuis /admin ne sera pas écrasée au démarrage suivant.
   */
  await q`
    WITH migre AS (
      UPDATE nivex_settings
      SET travel_policy = ${JSON.stringify(DEFAULT_ZONE_POLICY)}::jsonb, updated_at = now()
      WHERE id = 1 AND (travel_policy IS NULL OR travel_policy->>'version' IS DISTINCT FROM '2')
      RETURNING 1
    )
    INSERT INTO nivex_zone_history (summary, author)
    SELECT ${MIGRATION_NOTE}, 'migration' FROM migre`;

  /*
   * Journal anonyme des visites.
   *
   * Ce qu'on ne trouvera pas dans cette table : aucune adresse IP, aucun
   * identifiant de visiteur, aucune empreinte d'appareil, aucune clé qui
   * permettrait de recoller deux lignes entre elles. La ville est celle que
   * l'hébergeur déduit du réseau, à la ville près — elle sert à savoir si le
   * quartier répond, pas à retrouver quelqu'un.
   *
   * Une ligne par page vue, sans clé primaire parlante : `bigserial` donne
   * l'ordre d'arrivée, et c'est tout ce dont l'onglet Visites a besoin.
   */
  await q`
    CREATE TABLE IF NOT EXISTS nivex_visits (
      id         bigserial PRIMARY KEY,
      path       text        NOT NULL,
      source     text        NOT NULL DEFAULT 'direct',
      referrer   text,
      device     text        NOT NULL DEFAULT 'ordinateur',
      city       text,
      region     text,
      country    text,
      locale     text,
      created_at timestamptz NOT NULL DEFAULT now()
    )`;

  await q`CREATE INDEX IF NOT EXISTS nivex_visits_created_idx ON nivex_visits (created_at DESC)`;
  await q`CREATE INDEX IF NOT EXISTS nivex_visits_source_idx  ON nivex_visits (source)`;

  /* Le reste de l'étiquette de campagne, le prénom d'un lien de
     recommandation, et le motif qui fait d'une visite celle d'un robot. Les
     visites d'avant n'ont rien de tout cela : elles se lisent sans campagne,
     sans recommandation, et humaines. */
  await q`ALTER TABLE nivex_visits ADD COLUMN IF NOT EXISTS medium   text`;
  await q`ALTER TABLE nivex_visits ADD COLUMN IF NOT EXISTS campaign text`;
  await q`ALTER TABLE nivex_visits ADD COLUMN IF NOT EXISTS referral text`;
  await q`ALTER TABLE nivex_visits ADD COLUMN IF NOT EXISTS robot    text`;

  /* Les lectures de la vidéo de présentation : une ligne par premier appui sur
     lecture dans une page affichée. La page, le type d'appareil, et le motif
     d'un robot, rien d'autre — ni provenance, ni ville, ni identifiant. Elles
     suivent le journal des visites : mêmes exclusions, même oubli à douze
     mois (`purgeOldVisits`).

     Une table neuve, donc la garde de la table d'IndexNow : les processus de
     la construction posent le schéma ensemble, et le second à créer la table
     ou son index bute sur le catalogue (unique_violation) ou sur la relation
     déjà là (duplicate_table). Sans bloc, la construction s'arrêtait. */
  await q`
    DO $$ BEGIN
      CREATE TABLE IF NOT EXISTS nivex_video_plays (
        id         bigserial PRIMARY KEY,
        path       text        NOT NULL,
        device     text        NOT NULL DEFAULT 'ordinateur',
        robot      text,
        created_at timestamptz NOT NULL DEFAULT now()
      );
    EXCEPTION
      WHEN unique_violation THEN NULL;
      WHEN duplicate_table  THEN NULL;
    END $$`;
  await q`
    DO $$ BEGIN
      CREATE INDEX IF NOT EXISTS nivex_video_plays_created_idx ON nivex_video_plays (created_at DESC);
    EXCEPTION
      WHEN unique_violation THEN NULL;
      WHEN duplicate_table  THEN NULL;
    END $$`;

  /* Les visites venues d'un centre de données avant que le journal ne sache
     les reconnaître. La règle est celle de `isDatacenterVisit`, que les
     nouvelles visites suivent dès leur écriture ; une ligne déjà marquée
     n'est plus retenue, et un second passage ne change rien. Un échec ne
     ferme pas la maison : ce n'est qu'un marquage. */
  try {
    await q`
      UPDATE nivex_visits SET robot = 'centre'
      WHERE robot IS NULL AND upper(country) = 'US' AND source = 'direct'
        AND referral IS NULL AND device = 'ordinateur'
        AND lower(city) = ANY(${[...DATACENTER_CITIES]}::text[])`;
  } catch (e) {
    console.warn("[nivex] visites de centres de données non marquées :", (e as Error).message);
  }

  /* Les liens personnels de réservation et d'abonnement se comptaient avant
     que le journal ne les écarte (`isPrivatePath`), et leur adresse porte le
     jeton du rendez-vous. Ces lignes s'effacent ; il n'en entre plus, et un
     second passage ne trouve rien. Un échec ne ferme pas la maison. */
  try {
    await q`DELETE FROM nivex_visits WHERE path ~ ${PERSONAL_PATH}::text`;
    /* Le même jeton a pu entrer par le référent : du 15 au 18 octobre 2026, la
       mesure envoyait le référent brut, et une page du site ouverte depuis un
       lien personnel le gardait. Seul le référent s'efface, la visite reste. */
    await q`
      UPDATE nivex_visits SET referrer = NULL
      WHERE referrer ~ ${`^https?://[^/]+${PERSONAL_PATH.slice(1)}`}::text`;
  } catch (e) {
    console.warn("[nivex] liens personnels non effacés du journal :", (e as Error).message);
  }

  /*
   * Abonnements.
   *
   * Un abonnement ne porte que ce qui ne se déduit pas : la formule telle
   * qu'elle était à la souscription, le montant du cycle et les frais par
   * visite figés ce jour-là — le tarif est garanti douze mois, une hausse du
   * taux horaire ne doit pas les toucher —, la grille des dates et les
   * paiements reçus. Le cycle en cours, le rang d'une visite, la fin des
   * douze mois se recalculent à partir des visites (cycles.ts).
   *
   * Chaque visite reste une ligne de nivex_bookings : la contrainte de
   * non-chevauchement la protège comme n'importe quel rendez-vous, et le
   * moteur de créneaux la voit sans rien savoir des abonnements.
   */
  await q`
    CREATE TABLE IF NOT EXISTS nivex_subscriptions (
      id                uuid PRIMARY KEY,
      ref               text UNIQUE NOT NULL,
      manage_token      text UNIQUE NOT NULL,
      locale            text        NOT NULL DEFAULT 'fr',
      status            text        NOT NULL DEFAULT 'active',
      plan_key          text        NOT NULL,
      plan_name         text        NOT NULL,
      visits_per_cycle  integer     NOT NULL,
      every_weeks       integer     NOT NULL,
      minutes_per_visit integer     NOT NULL,
      grid_anchor       text        NOT NULL,
      grid_hm           text        NOT NULL,
      client_name       text        NOT NULL,
      client_email      text        NOT NULL,
      client_phone      text        NOT NULL,
      address           text        NOT NULL,
      city              text        NOT NULL,
      postal_code       text        NOT NULL,
      notes             text,
      cycle_cents       integer     NOT NULL,
      travel_fee_cents  integer     NOT NULL DEFAULT 0,
      travel_zone       text,
      currency          text        NOT NULL DEFAULT 'CAD',
      start_cycle       integer     NOT NULL DEFAULT 1,
      start_done        integer     NOT NULL DEFAULT 0,
      paid_cycles       jsonb       NOT NULL DEFAULT '{}'::jsonb,
      pending_makeups   integer     NOT NULL DEFAULT 0,
      notice_series     integer     NOT NULL DEFAULT 0,
      created_by        text        NOT NULL DEFAULT 'client',
      created_at        timestamptz NOT NULL DEFAULT now(),
      ended_at          timestamptz
    )`;

  await q`CREATE INDEX IF NOT EXISTS nivex_subscriptions_email_idx ON nivex_subscriptions (lower(client_email))`;

  /* Le montant encaissé de chaque cycle, noté avec le paiement : des frais
     changés ensuite ne réécrivent pas un cycle déjà reçu. Les cycles payés
     avant n'en ont pas, et se lisent au montant du jour. */
  await q`ALTER TABLE nivex_subscriptions ADD COLUMN IF NOT EXISTS paid_amounts jsonb NOT NULL DEFAULT '{}'::jsonb`;

  /* Le lien entre une visite et son abonnement. Facultatif : une séance
   * ponctuelle n'en a pas, et toutes celles d'avant n'en avaient pas.
   * `done_at` est posé par le bouton « visite effectuée » — c'est lui qui
   * fait avancer le compteur du cycle, pas l'heure qui passe. */
  await q`ALTER TABLE nivex_bookings ADD COLUMN IF NOT EXISTS subscription_id  uuid`;
  await q`ALTER TABLE nivex_bookings ADD COLUMN IF NOT EXISTS series_no        integer`;
  await q`ALTER TABLE nivex_bookings ADD COLUMN IF NOT EXISTS makeup           boolean NOT NULL DEFAULT false`;
  await q`ALTER TABLE nivex_bookings ADD COLUMN IF NOT EXISTS done_at          timestamptz`;
  await q`ALTER TABLE nivex_bookings ADD COLUMN IF NOT EXISTS reminder_sent_at timestamptz`;
  await q`ALTER TABLE nivex_bookings ADD COLUMN IF NOT EXISTS google_series_id text`;
  /* Une visite dont l'événement Google n'a pas suivi la base : Google qui
     refuse, ou injoignable au moment du geste. L'onglet Abonnés la signale,
     son bouton ou la tâche du matin la remettent à l'heure, et la marque
     tombe (7 novembre 2026). */
  await q`ALTER TABLE nivex_bookings ADD COLUMN IF NOT EXISTS calendar_stale_at timestamptz`;

  /* Le rappel par texto, noté à part du courriel : l'un peut partir sans
     l'autre, et une séance ponctuelle ne reçoit que le texto. */
  await q`ALTER TABLE nivex_bookings ADD COLUMN IF NOT EXISTS sms_reminded_at  timestamptz`;
  await q`CREATE INDEX IF NOT EXISTS nivex_bookings_subscription_idx ON nivex_bookings (subscription_id) WHERE subscription_id IS NOT NULL`;

  /* Le remerciement après la séance : le lien d'avis de la fiche Google,
     collé dans Réglages, et l'heure où la demande est partie. Une seule par
     client : la date posée sur une de ses lignes suffit à ne plus le
     relancer. */
  await q`ALTER TABLE nivex_settings ADD COLUMN IF NOT EXISTS review_url      text`;
  await q`ALTER TABLE nivex_bookings ADD COLUMN IF NOT EXISTS review_asked_at timestamptz`;

  /* Un changement d'horaire daté : les heures qui valent, pour les jours
     qu'il touche, à partir de sa date (lib/hours.ts). Nul le plus souvent ;
     la tâche du matin le verse dans `hours` le jour venu, et l'efface. */
  await q`ALTER TABLE nivex_settings ADD COLUMN IF NOT EXISTS hours_change jsonb`;

  /* L'arrivée d'un abonné : quinze minutes avant pour ceux d'avant le
     22 octobre 2026 (voir `setup_minutes` plus haut), zéro pour les autres.
     Ses visites à venir en héritent. */
  await q`ALTER TABLE nivex_subscriptions ADD COLUMN IF NOT EXISTS setup_minutes integer NOT NULL DEFAULT 15`;

  /* Les rappels de séance : celui de la veille, par courriel et par texto
     (le texto de deux heures avant, qui en faisait partie, est retiré depuis
     le 14 novembre 2026). Décision de l'artisan, 11 novembre 2026 : ses
     abonnés les trouvaient répétitifs. Coupés par défaut pour un
     abonné, gardés pour une séance à la carte ; l'artisan les règle sur la
     fiche (« Rappels de séance »). Une visite d'abonné suit son abonnement,
     jamais sa propre ligne : la colonne des rendez-vous ne vaut que pour les
     séances à la carte. */
  await q`ALTER TABLE nivex_subscriptions ADD COLUMN IF NOT EXISTS reminders boolean NOT NULL DEFAULT false`;
  await q`ALTER TABLE nivex_bookings ADD COLUMN IF NOT EXISTS reminders boolean NOT NULL DEFAULT true`;

  /* Le texto « je serai chez vous », programmé chez Twilio deux heures avant
     l'arrivée jusqu'au 14 novembre 2026 : l'heure prévue et l'identifiant du
     message. Plus rien ne le programme ; les colonnes servent à annuler ceux
     qui restaient (`withdrawQueuedReminders`). */
  await q`ALTER TABLE nivex_bookings ADD COLUMN IF NOT EXISTS sms_soon_at  timestamptz`;
  await q`ALTER TABLE nivex_bookings ADD COLUMN IF NOT EXISTS sms_soon_sid text`;

  /* « Avez-vous une planche à repasser en bon état ? », posée au tunnel de
     réservation depuis le 14 novembre 2026 : yes, no ou unsure. Nulle pour
     les visites d'abonné et les séances d'avant. */
  await q`ALTER TABLE nivex_bookings ADD COLUMN IF NOT EXISTS ironing_board text`;

  /* Le dernier courriel parti au client pour ce rendez-vous (27 novembre
     2026) : quand, pourquoi (confirmation, déplacement, annulation, rappel,
     horaire à jour, fin d'abonnement), et l'heure de séance qu'il annonçait,
     nulle pour une annulation. L'onglet Rendez-vous le montre, et dit quand
     le client n'a pas l'horaire actuel : l'artisan déplace sans avertir,
     puis envoie l'horaire final d'un seul courriel. */
  await q`ALTER TABLE nivex_bookings ADD COLUMN IF NOT EXISTS client_emailed_at  timestamptz`;
  await q`ALTER TABLE nivex_bookings ADD COLUMN IF NOT EXISTS client_email_kind  text`;
  await q`ALTER TABLE nivex_bookings ADD COLUMN IF NOT EXISTS client_emailed_for timestamptz`;

  /*
   * Les migrations de données qui ne s'écrivent qu'une fois.
   *
   * Un réglage enregistré l'emporte sur le code, et `bootstrap()` repasse à
   * chaque instance froide : une mise à jour écrite ici sans garde
   * ramènerait sa valeur chaque fois que l'artisan la change. Le nom inscrit
   * dans cette table la rend unique, et l'écriture se fait dans la même
   * instruction que l'inscription.
   */
  await q`
    CREATE TABLE IF NOT EXISTS nivex_migrations (
      name       text PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    )`;

  /* Les pages déjà signalées à IndexNow, avec la date envoyée : la suivante
     ne renvoie que ce qui a changé (lib/indexnow.ts). Rien de personnel.

     `IF NOT EXISTS` ne protège pas d'une création simultanée : la première
     construction qui pose la table le fait depuis plusieurs ouvriers à la
     fois, et le perdant reçoit une violation d'unicité sur le catalogue
     (pg_type), ce qui faisait échouer la construction. Le bloc l'absorbe :
     la table existe alors, posée par l'autre. */
  await q`
    DO $$ BEGIN
      CREATE TABLE IF NOT EXISTS nivex_indexnow (
        url          text PRIMARY KEY,
        updated      text        NOT NULL,
        submitted_at timestamptz NOT NULL DEFAULT now()
      );
    EXCEPTION
      WHEN unique_violation THEN NULL;
      WHEN duplicate_table  THEN NULL;
    END $$`;

  /* L'empreinte du contenu public tiré des réglages, et le jour où elle a
     changé (lib/freshness.ts) : une seule ligne. Même garde que la table
     d'IndexNow contre les constructions simultanées. */
  await q`
    DO $$ BEGIN
      CREATE TABLE IF NOT EXISTS nivex_public_content (
        id          int         PRIMARY KEY DEFAULT 1 CHECK (id = 1),
        fingerprint text        NOT NULL,
        changed_on  text        NOT NULL DEFAULT '',
        checked_at  timestamptz NOT NULL DEFAULT now()
      );
    EXCEPTION
      WHEN unique_violation THEN NULL;
      WHEN duplicate_table  THEN NULL;
    END $$`;

  /*
   * NIVEX Pro en atelier (1er décembre 2026) : les fiches des nettoyeurs et
   * les séances que l'artisan y fait, inscrites par lui depuis l'onglet
   * Entreprises (lib/pro-sessions.ts). Deux tables à part, hors de
   * `nivex_bookings` : rien de ce qui lit les rendez-vous à domicile (liste,
   * bilan, rappels, remerciements, conservation) ne les voit. Seul le moteur
   * de créneaux les lit, pour fermer ces heures aux réservations en ligne,
   * marge de route comprise (lib/availability.ts).
   *
   * Même garde que les autres tables neuves contre les constructions
   * simultanées. Deux séances entreprises confirmées ne se chevauchent
   * jamais : la contrainte d'exclusion le tient, comme pour les séances à
   * domicile.
   */
  await q`
    DO $$ BEGIN
      CREATE TABLE IF NOT EXISTS nivex_pro_clients (
        id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        business     text        NOT NULL,
        address      text        NOT NULL,
        contact_name text        NOT NULL,
        phone        text        NOT NULL,
        email        text        NOT NULL,
        rate_kind    text        NOT NULL DEFAULT 'ponctuel',
        rate_cents   integer     NOT NULL,
        notes        text,
        locale       text        NOT NULL DEFAULT 'fr',
        reminders    boolean     NOT NULL DEFAULT true,
        created_at   timestamptz NOT NULL DEFAULT now(),
        updated_at   timestamptz NOT NULL DEFAULT now()
      );
    EXCEPTION
      WHEN unique_violation THEN NULL;
      WHEN duplicate_table  THEN NULL;
    END $$`;
  await q`
    DO $$ BEGIN
      CREATE TABLE IF NOT EXISTS nivex_pro_sessions (
        id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        client_id          uuid        NOT NULL REFERENCES nivex_pro_clients(id) ON DELETE CASCADE,
        series_id          uuid,
        status             text        NOT NULL DEFAULT 'confirmed',
        starts_at          timestamptz NOT NULL,
        ends_at            timestamptz NOT NULL,
        rate_cents         integer     NOT NULL,
        notes              text,
        actual_start       timestamptz,
        actual_end         timestamptz,
        google_event_id    text,
        calendar_ok        boolean     NOT NULL DEFAULT false,
        client_emailed_at  timestamptz,
        client_email_kind  text,
        client_emailed_for timestamptz,
        client_emailed_end timestamptz,
        reminder_sent_at   timestamptz,
        sms_reminded_at    timestamptz,
        cancelled_at       timestamptz,
        created_at         timestamptz NOT NULL DEFAULT now(),
        updated_at         timestamptz NOT NULL DEFAULT now(),
        CHECK (ends_at > starts_at)
      );
    EXCEPTION
      WHEN unique_violation THEN NULL;
      WHEN duplicate_table  THEN NULL;
    END $$`;
  await q`
    DO $$ BEGIN
      CREATE INDEX IF NOT EXISTS nivex_pro_sessions_starts_idx ON nivex_pro_sessions (starts_at);
    EXCEPTION
      WHEN unique_violation THEN NULL;
      WHEN duplicate_table  THEN NULL;
    END $$`;
  await q`
    DO $$ BEGIN
      CREATE INDEX IF NOT EXISTS nivex_pro_sessions_client_idx ON nivex_pro_sessions (client_id, starts_at);
    EXCEPTION
      WHEN unique_violation THEN NULL;
      WHEN duplicate_table  THEN NULL;
    END $$`;
  await q`
    DO $$ BEGIN
      ALTER TABLE nivex_pro_sessions
        ADD CONSTRAINT nivex_pro_sessions_no_overlap
        EXCLUDE USING gist (tstzrange(starts_at, ends_at) WITH &&)
        WHERE (status = 'confirmed');
    EXCEPTION
      WHEN duplicate_object THEN NULL;
      WHEN duplicate_table  THEN NULL;
      WHEN unique_violation THEN NULL;
    END $$`;

  /*
   * Les factures (1er décembre 2026, lib/invoices.ts). Une seule série,
   * NIV-AAAA-NNN, qui repart à 001 chaque année ; le numéro se donne à
   * l'émission (premier envoi ou premier téléchargement), jamais à
   * l'aperçu, et ne se réutilise jamais : (year, seq) est unique, et une
   * facture émise ne se supprime pas — annulée, elle garde son numéro. Le
   * destinataire et les lignes sont recopiés dans la facture : une
   * réservation anonymisée trois ans après ne réécrit pas une facture que la
   * loi fiscale fait garder six ans.
   */
  await q`
    DO $$ BEGIN
      CREATE TABLE IF NOT EXISTS nivex_invoices (
        id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        kind            text        NOT NULL,
        status          text        NOT NULL DEFAULT 'draft',
        year            integer,
        seq             integer,
        number          text UNIQUE,
        locale          text        NOT NULL DEFAULT 'fr',
        booking_id      uuid,
        subscription_id uuid,
        sub_cycle       integer,
        pro_client_id   uuid,
        pro_session_ids uuid[]      NOT NULL DEFAULT '{}',
        bill_to         jsonb       NOT NULL DEFAULT '{}'::jsonb,
        lines           jsonb       NOT NULL DEFAULT '[]'::jsonb,
        meta            jsonb       NOT NULL DEFAULT '{}'::jsonb,
        note            text,
        period          text,
        issue_date      date,
        due_date        date,
        taxes           jsonb,
        subtotal_cents  integer     NOT NULL DEFAULT 0,
        gst_cents       integer     NOT NULL DEFAULT 0,
        qst_cents       integer     NOT NULL DEFAULT 0,
        total_cents     integer     NOT NULL DEFAULT 0,
        sent_at         timestamptz,
        sent_to         text,
        paid_at         timestamptz,
        payment_method  text,
        cancelled_at    timestamptz,
        created_at      timestamptz NOT NULL DEFAULT now(),
        updated_at      timestamptz NOT NULL DEFAULT now(),
        UNIQUE (year, seq)
      );
    EXCEPTION
      WHEN unique_violation THEN NULL;
      WHEN duplicate_table  THEN NULL;
    END $$`;
  /* Une séance, un cycle d'abonné : une seule facture en cours à la fois.
     Une facture annulée libère sa source, pour la refaire. */
  await q`
    DO $$ BEGIN
      CREATE UNIQUE INDEX IF NOT EXISTS nivex_invoices_booking_uq ON nivex_invoices (booking_id)
        WHERE booking_id IS NOT NULL AND status <> 'cancelled';
    EXCEPTION
      WHEN unique_violation THEN NULL;
      WHEN duplicate_table  THEN NULL;
    END $$`;
  await q`
    DO $$ BEGIN
      CREATE UNIQUE INDEX IF NOT EXISTS nivex_invoices_cycle_uq ON nivex_invoices (subscription_id, sub_cycle)
        WHERE subscription_id IS NOT NULL AND status <> 'cancelled';
    EXCEPTION
      WHEN unique_violation THEN NULL;
      WHEN duplicate_table  THEN NULL;
    END $$`;
  await q`
    DO $$ BEGIN
      CREATE INDEX IF NOT EXISTS nivex_invoices_created_idx ON nivex_invoices (created_at DESC);
    EXCEPTION
      WHEN unique_violation THEN NULL;
      WHEN duplicate_table  THEN NULL;
    END $$`;
  /* Le compteur de chaque année : `next` est le prochain numéro à donner. */
  await q`
    DO $$ BEGIN
      CREATE TABLE IF NOT EXISTS nivex_invoice_counters (
        year integer PRIMARY KEY,
        next integer NOT NULL CHECK (next >= 1)
      );
    EXCEPTION
      WHEN unique_violation THEN NULL;
      WHEN duplicate_table  THEN NULL;
    END $$`;
  /* NIV-2026-001 a été faite à la main : la série du site part de 002. */
  await q`INSERT INTO nivex_invoice_counters (year, next) VALUES (2026, 2) ON CONFLICT (year) DO NOTHING`;
  /* Les réglages de facturation, une seule ligne : les taxes (désactivées
     tant que l'artisan est petit fournisseur) et ce qui a été encaissé hors
     du site, par année, pour le seuil de 30 000 $. */
  await q`
    DO $$ BEGIN
      CREATE TABLE IF NOT EXISTS nivex_invoice_settings (
        id            integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
        taxes_enabled boolean     NOT NULL DEFAULT false,
        gst_number    text,
        qst_number    text,
        outside_paid  jsonb       NOT NULL DEFAULT '{}'::jsonb,
        home_auto     boolean     NOT NULL DEFAULT true,
        updated_at    timestamptz NOT NULL DEFAULT now()
      );
    EXCEPTION
      WHEN unique_violation THEN NULL;
      WHEN duplicate_table  THEN NULL;
    END $$`;
  await q`INSERT INTO nivex_invoice_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING`;
  /* « Envoyer la facture : oui / non », par fiche et par rendez-vous, et la
     séance à domicile marquée terminée par l'artisan. Ces colonnes ne
     servent qu'à la facturation : la réservation ne les lit pas. */
  await q`ALTER TABLE nivex_bookings ADD COLUMN IF NOT EXISTS completed_at timestamptz`;
  /* La marge de trajet avant et après chaque séance NIVEX Pro, réglée dans
     l'onglet Entreprises (2 décembre 2026) : une heure, comme avant. */
  await q`ALTER TABLE nivex_settings ADD COLUMN IF NOT EXISTS pro_travel_minutes integer NOT NULL DEFAULT 60`;
  /* Le prix de la première séance d'un nouveau client (6 décembre 2026,
     décision de l'artisan : 50 $), à la place de la première heure offerte. */
  await q`ALTER TABLE nivex_settings ADD COLUMN IF NOT EXISTS first_session_cents integer NOT NULL DEFAULT 5000`;
  /* Les pièces repassées, par catégorie, inscrites quand la séance est
     terminée (2 décembre 2026) : une information pour la facture, sans effet
     sur le prix. */
  await q`ALTER TABLE nivex_bookings ADD COLUMN IF NOT EXISTS pieces jsonb`;
  await q`ALTER TABLE nivex_pro_sessions ADD COLUMN IF NOT EXISTS pieces jsonb`;
  /* La confirmation de paiement envoyée au client. */
  await q`ALTER TABLE nivex_invoices ADD COLUMN IF NOT EXISTS receipt_sent_at timestamptz`;

  /*
   * Les partenaires (5 décembre 2026, lib/partners.ts) : un code par
   * partenaire, unique sans tenir compte des majuscules, et son barème de
   * primes. Un client (son courriel) reste lié au premier partenaire qui l'a
   * recommandé ; sa prime se note sur ce lien, une seule fois. Un partenaire
   * qui a des clients ne s'efface pas : il se désactive.
   */
  await q`
    DO $$ BEGIN
      CREATE TABLE IF NOT EXISTS nivex_partners (
        id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        name         text        NOT NULL,
        code         text        NOT NULL,
        contact_name text,
        phone        text,
        email        text,
        active       boolean     NOT NULL DEFAULT true,
        rates        jsonb       NOT NULL DEFAULT '{}'::jsonb,
        created_at   timestamptz NOT NULL DEFAULT now(),
        updated_at   timestamptz NOT NULL DEFAULT now()
      );
    EXCEPTION
      WHEN unique_violation THEN NULL;
      WHEN duplicate_table  THEN NULL;
    END $$`;
  await q`
    DO $$ BEGIN
      CREATE UNIQUE INDEX IF NOT EXISTS nivex_partners_code_uq ON nivex_partners (upper(code));
    EXCEPTION
      WHEN unique_violation THEN NULL;
      WHEN duplicate_table  THEN NULL;
    END $$`;
  await q`
    DO $$ BEGIN
      CREATE TABLE IF NOT EXISTS nivex_partner_clients (
        id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        client_email    text        NOT NULL,
        client_name     text        NOT NULL,
        partner_id      uuid        NOT NULL REFERENCES nivex_partners(id) ON DELETE RESTRICT,
        source          text        NOT NULL DEFAULT 'booking',
        booking_id      uuid,
        subscription_id uuid,
        cortege_date    date,
        cortege_done_at timestamptz,
        bonus_paid_at   timestamptz,
        bonus_cents     integer,
        bonus_service   text,
        created_at      timestamptz NOT NULL DEFAULT now(),
        updated_at      timestamptz NOT NULL DEFAULT now()
      );
    EXCEPTION
      WHEN unique_violation THEN NULL;
      WHEN duplicate_table  THEN NULL;
    END $$`;
  await q`
    DO $$ BEGIN
      CREATE UNIQUE INDEX IF NOT EXISTS nivex_partner_clients_email_uq ON nivex_partner_clients (lower(client_email));
    EXCEPTION
      WHEN unique_violation THEN NULL;
      WHEN duplicate_table  THEN NULL;
    END $$`;
  /* Le code partenaire saisi au tunnel, gardé sur la réservation qui l'a porté. */
  await q`ALTER TABLE nivex_bookings ADD COLUMN IF NOT EXISTS partner_code text`;
  await q`ALTER TABLE nivex_subscriptions ADD COLUMN IF NOT EXISTS partner_code text`;
  await q`ALTER TABLE nivex_bookings ADD COLUMN IF NOT EXISTS invoice_auto boolean`;
  await q`ALTER TABLE nivex_subscriptions ADD COLUMN IF NOT EXISTS invoice_auto boolean NOT NULL DEFAULT false`;
  await q`ALTER TABLE nivex_pro_clients ADD COLUMN IF NOT EXISTS invoice_auto boolean NOT NULL DEFAULT false`;
  await q`ALTER TABLE nivex_pro_clients ADD COLUMN IF NOT EXISTS invoice_grouping text NOT NULL DEFAULT 'session'`;

  /*
   * La collecte et livraison (6 décembre 2026, lib/pickups.ts) : une
   * commande par ligne, ses deux créneaux (collecte, livraison prévue), les
   * prix figés à la réservation (`prices`), l'estimation du client et les
   * pièces réellement reçues. Les réglages (produits, zones, créneaux) ont
   * leur propre ligne ; les photos de défauts, leur table, effacées avec la
   * commande ou 90 jours après la livraison.
   */
  await q`
    DO $$ BEGIN
      CREATE TABLE IF NOT EXISTS nivex_pickups (
        id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        ref              text        NOT NULL,
        status           text        NOT NULL DEFAULT 'booked',
        locale           text        NOT NULL DEFAULT 'fr',
        client_name      text        NOT NULL,
        client_email     text        NOT NULL,
        client_phone     text        NOT NULL,
        address          text        NOT NULL,
        postal_code      text        NOT NULL,
        zone             text        NOT NULL,
        dropoff          text        NOT NULL DEFAULT 'door',
        dropoff_note     text,
        wash             boolean     NOT NULL DEFAULT false,
        hanger           boolean     NOT NULL DEFAULT false,
        perfume          boolean     NOT NULL DEFAULT false,
        starch           boolean     NOT NULL DEFAULT false,
        comment          text,
        partner_code     text,
        prices           jsonb       NOT NULL DEFAULT '{}'::jsonb,
        estimate         jsonb       NOT NULL DEFAULT '{}'::jsonb,
        estimate_cents   integer     NOT NULL DEFAULT 0,
        pickup_start     timestamptz NOT NULL,
        pickup_end       timestamptz NOT NULL,
        delivery_start   timestamptz NOT NULL,
        delivery_end     timestamptz NOT NULL,
        slip_no          text,
        actual           jsonb,
        wash_count       integer,
        hanger_count     integer,
        defects          text,
        total_cents      integer,
        invoice_auto     boolean     NOT NULL DEFAULT true,
        picked_at        timestamptz,
        ready_at         timestamptz,
        delivered_at     timestamptz,
        paid_at          timestamptz,
        payment_method   text,
        cancelled_at     timestamptz,
        reminder_sent_at timestamptz,
        sms_reminded_at  timestamptz,
        client_emailed_at timestamptz,
        client_email_kind text,
        client_emailed_for timestamptz,
        google_pickup_event   text,
        google_delivery_event text,
        created_at       timestamptz NOT NULL DEFAULT now(),
        updated_at       timestamptz NOT NULL DEFAULT now()
      );
    EXCEPTION
      WHEN unique_violation THEN NULL;
      WHEN duplicate_table  THEN NULL;
    END $$`;
  await q`
    DO $$ BEGIN
      CREATE INDEX IF NOT EXISTS nivex_pickups_pickup_idx ON nivex_pickups (pickup_start);
    EXCEPTION
      WHEN unique_violation THEN NULL;
      WHEN duplicate_table  THEN NULL;
    END $$`;
  await q`
    DO $$ BEGIN
      CREATE INDEX IF NOT EXISTS nivex_pickups_delivery_idx ON nivex_pickups (delivery_start);
    EXCEPTION
      WHEN unique_violation THEN NULL;
      WHEN duplicate_table  THEN NULL;
    END $$`;
  await q`
    DO $$ BEGIN
      CREATE TABLE IF NOT EXISTS nivex_pickup_photos (
        id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        pickup_id  uuid        NOT NULL REFERENCES nivex_pickups(id) ON DELETE CASCADE,
        mime       text        NOT NULL,
        data       bytea       NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      );
    EXCEPTION
      WHEN unique_violation THEN NULL;
      WHEN duplicate_table  THEN NULL;
    END $$`;
  await q`
    DO $$ BEGIN
      CREATE INDEX IF NOT EXISTS nivex_pickup_photos_pickup_idx ON nivex_pickup_photos (pickup_id);
    EXCEPTION
      WHEN unique_violation THEN NULL;
      WHEN duplicate_table  THEN NULL;
    END $$`;
  await q`
    DO $$ BEGIN
      CREATE TABLE IF NOT EXISTS nivex_pickup_settings (
        id         integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
        config     jsonb,
        updated_at timestamptz NOT NULL DEFAULT now()
      );
    EXCEPTION
      WHEN unique_violation THEN NULL;
      WHEN duplicate_table  THEN NULL;
    END $$`;
  await q`INSERT INTO nivex_pickup_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING`;
  /* Le nom que l'artisan note pour un numéro qui n'est pas client (onglet
     Messages, 7 décembre 2026). Seulement le numéro et le nom : les textos et
     les appels se lisent chez Twilio. */
  await q`
    DO $$ BEGIN
      CREATE TABLE IF NOT EXISTS nivex_contacts (
        number     text PRIMARY KEY,
        name       text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      );
    EXCEPTION
      WHEN unique_violation THEN NULL;
      WHEN duplicate_table  THEN NULL;
    END $$`;
  /* Les abonnements collecte (7 décembre 2026, lib/pickup-plans.ts) : une
     ligne par abonné, la formule et ses prix figés à la souscription ; chaque
     passage est une commande de `nivex_pickups`, reliée par `subscription_id`. */
  await q`
    DO $$ BEGIN
      CREATE TABLE IF NOT EXISTS nivex_pickup_subscriptions (
        id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        ref            text        NOT NULL,
        status         text        NOT NULL DEFAULT 'active',
        locale         text        NOT NULL DEFAULT 'fr',
        plan_key       text        NOT NULL,
        plan           jsonb       NOT NULL,
        client_name    text        NOT NULL,
        client_email   text        NOT NULL,
        client_phone   text        NOT NULL,
        address        text        NOT NULL,
        postal_code    text        NOT NULL,
        zone           text        NOT NULL,
        dropoff        text        NOT NULL DEFAULT 'door',
        dropoff_note   text,
        pants          integer     NOT NULL DEFAULT 0,
        wash           boolean     NOT NULL DEFAULT false,
        hanger         boolean     NOT NULL DEFAULT false,
        perfume        boolean     NOT NULL DEFAULT false,
        starch         boolean     NOT NULL DEFAULT false,
        comment        text,
        partner_code   text,
        weekday        integer     NOT NULL,
        window_start   text        NOT NULL,
        window_end     text        NOT NULL,
        cycle_cents    integer     NOT NULL,
        paid_cycles    integer[]   NOT NULL DEFAULT '{}',
        ended_at       timestamptz,
        created_at     timestamptz NOT NULL DEFAULT now(),
        updated_at     timestamptz NOT NULL DEFAULT now()
      );
    EXCEPTION
      WHEN unique_violation THEN NULL;
      WHEN duplicate_table  THEN NULL;
    END $$`;
  await q`ALTER TABLE nivex_pickups ADD COLUMN IF NOT EXISTS subscription_id uuid`;
  await q`ALTER TABLE nivex_pickups ADD COLUMN IF NOT EXISTS seq integer`;
  await q`
    DO $$ BEGIN
      CREATE UNIQUE INDEX IF NOT EXISTS nivex_pickups_passage_uq ON nivex_pickups (subscription_id, seq)
        WHERE subscription_id IS NOT NULL;
    EXCEPTION
      WHEN unique_violation THEN NULL;
      WHEN duplicate_table  THEN NULL;
    END $$`;
  /* La provenance d'une collecte et d'un abonnement collecte (10 décembre
     2026) : la campagne de la première visite, et l'identifiant de clic de
     Google Ads (`gclid`), pour savoir quelles commandes viennent d'une
     annonce. Facultatives : les commandes d'avant n'en ont pas. */
  await q`ALTER TABLE nivex_pickups ADD COLUMN IF NOT EXISTS utm_source text`;
  await q`ALTER TABLE nivex_pickups ADD COLUMN IF NOT EXISTS utm_campaign text`;
  await q`ALTER TABLE nivex_pickups ADD COLUMN IF NOT EXISTS gclid text`;
  await q`ALTER TABLE nivex_pickup_subscriptions ADD COLUMN IF NOT EXISTS utm_source text`;
  await q`ALTER TABLE nivex_pickup_subscriptions ADD COLUMN IF NOT EXISTS utm_campaign text`;
  await q`ALTER TABLE nivex_pickup_subscriptions ADD COLUMN IF NOT EXISTS gclid text`;
  /* La facture d'une collecte : une seule en cours par commande. */
  await q`ALTER TABLE nivex_invoices ADD COLUMN IF NOT EXISTS pickup_id uuid`;
  await q`
    DO $$ BEGIN
      CREATE UNIQUE INDEX IF NOT EXISTS nivex_invoices_pickup_uq ON nivex_invoices (pickup_id)
        WHERE pickup_id IS NOT NULL AND status <> 'cancelled';
    EXCEPTION
      WHEN unique_violation THEN NULL;
      WHEN duplicate_table  THEN NULL;
    END $$`;

  /* Le taux horaire passe de 50 $ à 55 $ le 22 octobre 2026. Seulement s'il
     valait encore 50 $ : un autre taux est un choix de l'artisan. */
  await q`
    WITH done AS (
      INSERT INTO nivex_migrations (name) VALUES ('tarif-2026-55')
      ON CONFLICT (name) DO NOTHING
      RETURNING name
    )
    UPDATE nivex_settings SET hourly_rate = 5500, updated_at = now()
    WHERE id = 1 AND hourly_rate = 5000 AND EXISTS (SELECT 1 FROM done)`;

  /* La réservation en ligne passe de 45 à 90 jours à l'avance le 9 novembre
     2026 : une cliente ne trouvait plus rien à partir du 25 décembre, au-delà
     des 45 jours. Seulement si l'horizon était plus court : un horizon plus
     long est un choix de l'artisan. */
  await q`
    WITH done AS (
      INSERT INTO nivex_migrations (name) VALUES ('horizon-2026-90')
      ON CONFLICT (name) DO NOTHING
      RETURNING name
    )
    UPDATE nivex_settings SET horizon_days = 90, updated_at = now()
    WHERE id = 1 AND horizon_days < 90 AND EXISTS (SELECT 1 FROM done)`;

  /* Le samedi passe à 7 h – 22 h à partir du samedi 5 décembre 2026
     (décision de l'artisan, 25 novembre 2026) ; les samedis d'avant restent
     à 18 h – 22 h. Un changement daté, que le moteur lit jour par jour
     (lib/hours.ts) : l'horaire d'aujourd'hui ne bouge pas, si bien qu'une
     version qui ignore la colonne n'ouvre aucun samedi d'avant le matin.
     Seulement si le samedi valait encore 18 h – 22 h : un autre horaire est
     un choix de l'artisan. */
  await q`
    WITH done AS (
      INSERT INTO nivex_migrations (name) VALUES ('samedi-2026-12')
      ON CONFLICT (name) DO NOTHING
      RETURNING name
    )
    UPDATE nivex_settings
    SET hours_change = '{"from": "2026-12-05", "days": [{"day": 6, "enabled": true, "open": "07:00", "close": "22:00"}]}'::jsonb,
        updated_at = now()
    WHERE id = 1 AND hours_change IS NULL
      AND hours @> '[{"day": 6, "enabled": true, "open": "18:00", "close": "22:00"}]'::jsonb
      AND EXISTS (SELECT 1 FROM done)`;

  /* Le dernier courriel au client se note depuis le 27 novembre 2026. Avant,
     chaque geste lui écrivait aussitôt : un rendez-vous dont la confirmation
     est partie (`email_sent`) a donc l'horaire que le client connaît, ou son
     annulation. La date de ce courriel, elle, n'a pas été gardée. Un
     rendez-vous resté muet (Google débranché) reste sans note : le client
     n'a rien reçu. */
  await q`
    WITH done AS (
      INSERT INTO nivex_migrations (name) VALUES ('courriels-2026-11')
      ON CONFLICT (name) DO NOTHING
      RETURNING name
    )
    UPDATE nivex_bookings
    SET client_email_kind = 'legacy',
        client_emailed_for = CASE WHEN status = 'confirmed' THEN starts_at END
    WHERE email_sent AND client_email_kind IS NULL AND EXISTS (SELECT 1 FROM done)`;

  /* Le 23 octobre 2026, deux zones au lieu de trois : la zone A absorbe la
     zone B, sans frais ; la zone C devient la zone B, à 15 $ et 10 $
     (`mergeZonesAB`). Les réservations et les abonnements gardent les frais
     qu'ils portent. La grille ne change que si elle est encore celle qu'on
     vient de lire : un enregistrement depuis /admin au même instant
     l'emporte, et la migration repasse au démarrage suivant. Une grille
     sans zone C n'a rien à transformer : la migration s'inscrit seule. */
  const zonesDone = (await q`SELECT 1 FROM nivex_migrations WHERE name = 'zones-2026-ab'`).length > 0;
  if (!zonesDone) {
    const row = (await q`SELECT travel_policy FROM nivex_settings WHERE id = 1`)[0] as { travel_policy?: unknown } | undefined;
    const before = row?.travel_policy;
    const after = mergeZonesAB(before);
    if (!after) {
      await q`INSERT INTO nivex_migrations (name) VALUES ('zones-2026-ab') ON CONFLICT (name) DO NOTHING`;
    } else {
      const changes = [ZONES_NOTE, ...describeChanges(before as ZonePolicy, after)];
      await q`
        WITH upd AS (
          UPDATE nivex_settings SET travel_policy = ${JSON.stringify(after)}::jsonb, updated_at = now()
          WHERE id = 1 AND travel_policy = ${JSON.stringify(before)}::jsonb
            AND NOT EXISTS (SELECT 1 FROM nivex_migrations WHERE name = 'zones-2026-ab')
          RETURNING 1
        ), done AS (
          INSERT INTO nivex_migrations (name) SELECT 'zones-2026-ab' FROM upd
          ON CONFLICT (name) DO NOTHING
          RETURNING name
        )
        INSERT INTO nivex_zone_history (summary, author)
        SELECT value, 'migration'
        FROM jsonb_array_elements_text(${JSON.stringify(changes)}::jsonb) WITH ORDINALITY
        WHERE EXISTS (SELECT 1 FROM done)
        ORDER BY ordinality`;
    }
  }

  /* Le 7 décembre 2026, les prix de la collecte : la chemise à 4 $, le
     lavage à 2,50 $ par pièce (`repricePickup2026`). Seulement là où les
     réglages enregistrés valent encore l'ancien prix, et seulement s'ils sont
     encore ceux qu'on vient de lire. Sans réglage enregistré, les défauts du
     code portent déjà les nouveaux prix : la migration s'inscrit seule. */
  const pickupPriceDone = (await q`SELECT 1 FROM nivex_migrations WHERE name = 'collecte-prix-2026-12'`).length > 0;
  if (!pickupPriceDone) {
    const row = (await q`SELECT config FROM nivex_pickup_settings WHERE id = 1`)[0] as { config?: unknown } | undefined;
    const before = row?.config ?? null;
    const after = repricePickup2026(before);
    if (!after) {
      await q`INSERT INTO nivex_migrations (name) VALUES ('collecte-prix-2026-12') ON CONFLICT (name) DO NOTHING`;
    } else {
      await q`
        WITH upd AS (
          UPDATE nivex_pickup_settings SET config = ${JSON.stringify(after)}::jsonb, updated_at = now()
          WHERE id = 1 AND config = ${JSON.stringify(before)}::jsonb
            AND NOT EXISTS (SELECT 1 FROM nivex_migrations WHERE name = 'collecte-prix-2026-12')
          RETURNING 1
        )
        INSERT INTO nivex_migrations (name) SELECT 'collecte-prix-2026-12' FROM upd
        ON CONFLICT (name) DO NOTHING`;
    }
  }

  /* Le 13 novembre 2026, la liste de quartiers de l'artisan (lib/areas.ts) :
     Ville de Mont-Royal entre dans la grille (H3P, H3R), que la réservation
     refusait, et Griffintown y est nommé (H3C, que le centre-ville couvrait
     déjà), tous deux sans frais, dans la zone des quartiers de l'île
     (`addAreaSectors`). Rien n'est retiré. Même garde que la migration des
     zones : la grille ne change que si elle est encore celle qu'on vient de
     lire, et l'historique de l'onglet « Zones et frais » note chaque ajout.
     Une grille qui porte déjà ces secteurs n'a rien à recevoir : la
     migration s'inscrit seule. */
  const areasDone = (await q`SELECT 1 FROM nivex_migrations WHERE name = 'secteurs-2026-11'`).length > 0;
  if (!areasDone) {
    const row = (await q`SELECT travel_policy FROM nivex_settings WHERE id = 1`)[0] as { travel_policy?: unknown } | undefined;
    const before = row?.travel_policy;
    const after = addAreaSectors(before);
    if (!after) {
      await q`INSERT INTO nivex_migrations (name) VALUES ('secteurs-2026-11') ON CONFLICT (name) DO NOTHING`;
    } else {
      const changes = [AREAS_NOTE, ...describeChanges(before as ZonePolicy, after)];
      await q`
        WITH upd AS (
          UPDATE nivex_settings SET travel_policy = ${JSON.stringify(after)}::jsonb, updated_at = now()
          WHERE id = 1 AND travel_policy = ${JSON.stringify(before)}::jsonb
            AND NOT EXISTS (SELECT 1 FROM nivex_migrations WHERE name = 'secteurs-2026-11')
          RETURNING 1
        ), done AS (
          INSERT INTO nivex_migrations (name) SELECT 'secteurs-2026-11' FROM upd
          ON CONFLICT (name) DO NOTHING
          RETURNING name
        )
        INSERT INTO nivex_zone_history (summary, author)
        SELECT value, 'migration'
        FROM jsonb_array_elements_text(${JSON.stringify(changes)}::jsonb) WITH ORDINALITY
        WHERE EXISTS (SELECT 1 FROM done)
        ORDER BY ordinality`;
    }
  }

  /* Le 30 décembre 2026, trois zones et plus aucun refus (`threeZones2026`) :
     la zone A reçoit les quartiers de l'île nommés par l'artisan, la zone B
     garde ses frais, reçoit la Rive-Sud plus éloignée et Montréal-Nord, et
     couvre tout autre code en H ; une zone C couvre tout autre code postal
     canadien, à 25 $ et 20 $, le client appelé avant la confirmation. La
     grille enregistrée est le point de départ ; même garde que les
     migrations des zones d'avant. Les réservations et les abonnements
     gardent les frais qu'ils portent. */
  const abcDone = (await q`SELECT 1 FROM nivex_migrations WHERE name = 'zones-2026-12-abc'`).length > 0;
  if (!abcDone) {
    const row = (await q`SELECT travel_policy FROM nivex_settings WHERE id = 1`)[0] as { travel_policy?: unknown } | undefined;
    const before = row?.travel_policy;
    const after = threeZones2026(before);
    const blocked = threeZones2026Problems(before);
    if (blocked.length) {
      /* La grille de l'artisan poserait un conflit : rien ne change, rien ne
         s'inscrit, et le journal le dit ; la migration repasse ensuite. */
      await q`INSERT INTO nivex_events (kind, detail)
        VALUES ('zones_abc_blocked', ${JSON.stringify({ problems: blocked.slice(0, 5) })}::jsonb)`.catch(() => {});
    } else if (!after) {
      await q`INSERT INTO nivex_migrations (name) VALUES ('zones-2026-12-abc') ON CONFLICT (name) DO NOTHING`;
    } else {
      const changes = [ABC_NOTE, ...describeChanges(before as ZonePolicy, after)];
      await q`
        WITH upd AS (
          UPDATE nivex_settings SET travel_policy = ${JSON.stringify(after)}::jsonb, updated_at = now()
          WHERE id = 1 AND travel_policy = ${JSON.stringify(before)}::jsonb
            AND NOT EXISTS (SELECT 1 FROM nivex_migrations WHERE name = 'zones-2026-12-abc')
          RETURNING 1
        ), done AS (
          INSERT INTO nivex_migrations (name) SELECT 'zones-2026-12-abc' FROM upd
          ON CONFLICT (name) DO NOTHING
          RETURNING name
        )
        INSERT INTO nivex_zone_history (summary, author)
        SELECT value, 'migration'
        FROM jsonb_array_elements_text(${JSON.stringify(changes)}::jsonb) WITH ORDINALITY
        WHERE EXISTS (SELECT 1 FROM done)
        ORDER BY ordinality`;
    }
  }

  /* Le client à appeler (30 décembre 2026) : une séance ou un abonnement
     pris dans une zone qui le demande (zone C) s'enregistre et retient son
     créneau ; le client lit qu'on l'appellera, et l'artisan confirme depuis
     l'admin. Faux pour tout ce qui existait. */
  await q`ALTER TABLE nivex_bookings ADD COLUMN IF NOT EXISTS call_first boolean NOT NULL DEFAULT false`;
  await q`ALTER TABLE nivex_bookings ADD COLUMN IF NOT EXISTS call_confirmed_at timestamptz`;
  await q`ALTER TABLE nivex_subscriptions ADD COLUMN IF NOT EXISTS call_first boolean NOT NULL DEFAULT false`;
  await q`ALTER TABLE nivex_subscriptions ADD COLUMN IF NOT EXISTS call_confirmed_at timestamptz`;

  /* Le suivi de sécurité (11 décembre 2026, lib/safety.ts) : la personne
     qui fait chaque visite (`nivex_staff`, l'artisan seul pour l'instant),
     les visites ajoutées à la main, les gestes posés sur chaque visite
     (« J'arrive », « Prolonger », « Terminé », alertes envoyées), le réglage
     de la page /suivi (empreinte bcrypt du code, verrou, versions des
     sessions, programme du jour), les appareils connus et le journal des
     accès. Les visites du site ne sont pas copiées : elles se lisent dans
     leurs tables, et les gestes s'y rattachent par une clé (`b:<id>`…). */
  await q`
    DO $$ BEGIN
      CREATE TABLE IF NOT EXISTS nivex_staff (
        id         text PRIMARY KEY,
        name       text NOT NULL,
        active     boolean NOT NULL DEFAULT true,
        created_at timestamptz NOT NULL DEFAULT now()
      );
    EXCEPTION
      WHEN unique_violation THEN NULL;
      WHEN duplicate_table  THEN NULL;
    END $$`;
  await q`INSERT INTO nivex_staff (id, name) VALUES ('owner', 'Styve') ON CONFLICT (id) DO NOTHING`;
  await q`
    DO $$ BEGIN
      CREATE TABLE IF NOT EXISTS nivex_safety_visits (
        id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        kind         text        NOT NULL,
        starts_at    timestamptz NOT NULL,
        ends_at      timestamptz NOT NULL,
        address      text        NOT NULL,
        client_name  text        NOT NULL,
        client_phone text        NOT NULL,
        note         text,
        staff_id     text        NOT NULL DEFAULT 'owner',
        is_test      boolean     NOT NULL DEFAULT false,
        cancelled_at timestamptz,
        created_at   timestamptz NOT NULL DEFAULT now()
      );
    EXCEPTION
      WHEN unique_violation THEN NULL;
      WHEN duplicate_table  THEN NULL;
    END $$`;
  await q`
    DO $$ BEGIN
      CREATE TABLE IF NOT EXISTS nivex_safety_marks (
        key              text PRIMARY KEY,
        staff_id         text        NOT NULL DEFAULT 'owner',
        arrived_at       timestamptz,
        extended_minutes integer     NOT NULL DEFAULT 0,
        done_at          timestamptz,
        alert1_at        timestamptz,
        alert2_at        timestamptz,
        end_alert_at     timestamptz,
        announced_at     timestamptz,
        updated_at       timestamptz NOT NULL DEFAULT now()
      );
    EXCEPTION
      WHEN unique_violation THEN NULL;
      WHEN duplicate_table  THEN NULL;
    END $$`;
  await q`
    DO $$ BEGIN
      CREATE TABLE IF NOT EXISTS nivex_safety (
        id             integer PRIMARY KEY DEFAULT 1,
        code_hash      text,
        code_set_at    timestamptz,
        failed_count   integer     NOT NULL DEFAULT 0,
        locked_until   timestamptz,
        admin_version  integer     NOT NULL DEFAULT 1,
        suivi_version  integer     NOT NULL DEFAULT 1,
        programme_on   date,
        last_tick_at   timestamptz,
        started_at     timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT nivex_safety_singleton CHECK (id = 1)
      );
    EXCEPTION
      WHEN unique_violation THEN NULL;
      WHEN duplicate_table  THEN NULL;
    END $$`;
  await q`INSERT INTO nivex_safety (id) VALUES (1) ON CONFLICT (id) DO NOTHING`;
  await q`
    DO $$ BEGIN
      CREATE TABLE IF NOT EXISTS nivex_devices (
        id         text        NOT NULL,
        area       text        NOT NULL,
        label      text        NOT NULL,
        first_seen timestamptz NOT NULL DEFAULT now(),
        last_seen  timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (id, area)
      );
    EXCEPTION
      WHEN unique_violation THEN NULL;
      WHEN duplicate_table  THEN NULL;
    END $$`;
  await q`
    DO $$ BEGIN
      CREATE TABLE IF NOT EXISTS nivex_safety_access (
        id      bigserial PRIMARY KEY,
        at      timestamptz NOT NULL DEFAULT now(),
        area    text        NOT NULL,
        outcome text        NOT NULL,
        device  text        NOT NULL
      );
    EXCEPTION
      WHEN unique_violation THEN NULL;
      WHEN duplicate_table  THEN NULL;
    END $$`;

  /* Les revenus par client (27 décembre 2026, lib/revenue.ts). Les montants
     se lisent dans leurs tables ; celle-ci ne garde que ce que l'artisan
     corrige (`source_key` : le montant d'une séance, un pourboire, Square, un
     paiement noté ici) et ce qu'il ajoute à la main (`source_key` nul).
     Chaque geste se note dans le journal. Six ans, comme une facture. */
  await q`
    DO $$ BEGIN
      CREATE TABLE IF NOT EXISTS nivex_payments (
        id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        source_key   text,
        client_key   text,
        client_name  text,
        client_email text,
        category     text,
        service      text,
        amount_cents integer,
        tax_cents    integer,
        tip_cents    integer     NOT NULL DEFAULT 0,
        method       text,
        status       text,
        paid_on      date,
        note         text,
        created_at   timestamptz NOT NULL DEFAULT now(),
        updated_at   timestamptz NOT NULL DEFAULT now()
      );
    EXCEPTION
      WHEN unique_violation THEN NULL;
      WHEN duplicate_table  THEN NULL;
    END $$`;
  await q`
    DO $$ BEGIN
      CREATE UNIQUE INDEX IF NOT EXISTS nivex_payments_source_uq ON nivex_payments (source_key) WHERE source_key IS NOT NULL;
    EXCEPTION
      WHEN unique_violation THEN NULL;
      WHEN duplicate_table  THEN NULL;
    END $$`;
  await q`
    DO $$ BEGIN
      CREATE TABLE IF NOT EXISTS nivex_payment_log (
        id         bigserial PRIMARY KEY,
        at         timestamptz NOT NULL DEFAULT now(),
        payment_id uuid,
        entry_key  text        NOT NULL,
        action     text        NOT NULL,
        before     jsonb,
        after      jsonb
      );
    EXCEPTION
      WHEN unique_violation THEN NULL;
      WHEN duplicate_table  THEN NULL;
    END $$`;
  await q`
    DO $$ BEGIN
      CREATE INDEX IF NOT EXISTS nivex_payment_log_key_idx ON nivex_payment_log (entry_key, at DESC);
    EXCEPTION
      WHEN unique_violation THEN NULL;
      WHEN duplicate_table  THEN NULL;
    END $$`;

  /* Le nettoyage (29 décembre 2026, lib/cleaning-shared.ts) : les articles,
     l'express et le coût du nettoyeur d'une commande de collecte ou d'une
     visite ajoutée à la main. Nul : pas de nettoyage. La page de suivi ne
     lit jamais cette colonne. */
  await q`ALTER TABLE nivex_pickups ADD COLUMN IF NOT EXISTS cleaning jsonb`;
  await q`ALTER TABLE nivex_safety_visits ADD COLUMN IF NOT EXISTS cleaning jsonb`;

  /* Le 1er novembre 2026 (`formules-2026-11`), les formules changent de nom
     sans changer de clé (lib/pricing.ts) : un abonné garde sa formule, son
     prix et son rythme, figés dans sa ligne, et prend le nom nouveau. Son
     nom gardé en base et l'étiquette de ses visites (« Abonnement Exécutif »,
     onglet Rendez-vous) suivent.

     Ce n'est pas une migration unique : le nom gardé ne s'édite jamais à la
     main et une clé ne sert jamais deux formules, si bien qu'il peut
     converger à chaque démarrage. Une ligne écrite par l'ancienne version
     pendant le déploiement — la construction pose ce schéma avant que la
     nouvelle soit servie — prend donc son nom au démarrage suivant. Rien
     n'est touché quand tout est déjà juste. La clé neuve du nouvel
     Essentiel, `essentiel-2h`, n'y figure pas. Les conditions ne peuvent
     pas lever d'erreur, quelle que soit la forme d'une colonne `items` :
     une erreur ici fermerait le site à chaque démarrage. Un test compare
     ces noms à la grille. */
  await q`
    WITH names (plan_key, plan_name) AS (
      VALUES ('essentiel', 'Premium'), ('confort', 'Premium Plus'), ('executif', 'VIP'), ('grande-famille', 'Prestige')
    ), subs AS (
      UPDATE nivex_subscriptions s SET plan_name = n.plan_name
      FROM names n
      WHERE s.plan_key = n.plan_key AND s.plan_name IS DISTINCT FROM n.plan_name
      RETURNING s.id
    )
    UPDATE nivex_bookings b
    SET items = (
      SELECT jsonb_agg(CASE WHEN jsonb_typeof(x.e) = 'object' AND x.e->>'key' = n.plan_key
                            THEN jsonb_set(x.e, '{label}', to_jsonb('Abonnement ' || n.plan_name))
                            ELSE x.e END ORDER BY x.ord)
      FROM jsonb_array_elements(b.items) WITH ORDINALITY AS x(e, ord)
    )
    FROM nivex_subscriptions s, names n
    WHERE b.subscription_id = s.id AND s.plan_key = n.plan_key
      AND b.items @> jsonb_build_array(jsonb_build_object('key', n.plan_key))
      AND NOT b.items @> jsonb_build_array(jsonb_build_object('key', n.plan_key, 'label', 'Abonnement ' || n.plan_name))`;
}

/* La première ligne de l'historique de la migration des zones. */
const ZONES_NOTE = "Deux zones au lieu de trois : la zone A réunit les anciennes zones A et B, sans frais ; "
  + "l'ancienne zone C devient la zone B, à 15 $ sous 3 h et 10 $ à partir de 3 h.";

/* La première ligne de l'historique de la migration des quartiers. */
const ABC_NOTE = "Trois zones : tout code postal canadien bien écrit peut réserver. Zone B pour tout autre code en H (île de Montréal et Laval), zone C pour le reste du Canada, client appelé avant la confirmation.";
const AREAS_NOTE = "Liste de quartiers du site : Ville de Mont-Royal entre dans la grille, et Griffintown y est nommé.";

/* La note de la bascule, écrite depuis la grille qu'elle pose. */
const MIGRATION_NOTE = (() => {
  const $ = (c: number) => `${c / 100} $`;
  const zones = DEFAULT_ZONE_POLICY.zones.map((z) =>
    `${z.nameFr} (${z.shortFeeCents === z.longFeeCents ? $(z.shortFeeCents) : `${$(z.shortFeeCents)} / ${$(z.longFeeCents)}`})`);
  return `Grille remplacée par les ${DEFAULT_ZONE_POLICY.sectors.length} secteurs du profil Google : ${zones.join(", ")}.`;
})();

export async function logEvent(kind: string, detail?: unknown) {
  try {
    await ensureSchema();
    await sql()`INSERT INTO nivex_events (kind, detail) VALUES (${kind}, ${JSON.stringify(detail ?? null)}::jsonb)`;
  } catch {
    /* le journal ne doit jamais faire échouer une requête */
  }
}
