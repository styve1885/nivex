import { createHash } from "node:crypto";
import { ensureSchema, sql } from "./db";
import { deleteEvent, ownerAccessToken } from "./google";
import { getSettingsStrict } from "./settings";
import { purgeOldVisits } from "./visits";

/**
 * Les durées de conservation que promet la politique de confidentialité,
 * tenues par la tâche quotidienne.
 *
 * Le journal technique s'efface après douze mois, un message du formulaire
 * après deux ans. Un rendez-vous ne s'efface pas : trois ans après la séance
 * — après la dernière visite, pour un abonnement —, il est anonymisé. Restent
 * la date, la durée, les prestations, les montants et la zone, pour la
 * comptabilité, et la famille de la provenance pour le bilan par source.
 * Partent le nom, le téléphone, l'adresse, les précisions et ce qui
 * retraçait la visite sur le site.
 *
 * Du courriel ne reste qu'une empreinte. Elle ne se relit pas, mais elle
 * tient la première heure offerte à une fois par client : effacer la ligne,
 * ou le courriel tout entier, la rendrait de nouveau offerte.
 *
 * Chaque étape est idempotente : une ligne déjà traitée ne répond plus aux
 * conditions, et un second passage le même jour ne trouve rien.
 */

export const EVENTS_RETENTION_MONTHS = 12;
export const MESSAGES_RETENTION_YEARS = 2;
export const BOOKINGS_RETENTION_YEARS = 3;
/**
 * Une facture se garde six ans après la fin de l'année où elle a été émise :
 * c'est ce qu'exigent Revenu Québec et l'Agence du revenu du Canada. Elle
 * garde le nom, l'adresse et les coordonnées qu'elle porte ; l'anonymisation
 * d'un rendez-vous ne la touche pas. Un brouillon, qui n'a pas de numéro,
 * suit la règle des rendez-vous : trois ans.
 */
export const INVOICES_RETENTION_YEARS = 6;
/**
 * Les photos de défauts d'une collecte (6 décembre 2026) : 90 jours après la
 * livraison, ou l'annulation, le temps d'une réclamation. La commande, elle,
 * suit la règle des rendez-vous : anonymisée trois ans après la livraison.
 */
export const PICKUP_PHOTOS_RETENTION_DAYS = 90;

/** Le début d'un courriel anonymisé. Aucune adresse réelle ne commence ainsi. */
const ERASED = "efface:";
const ERASED_NAME = "Client effacé";

/**
 * L'empreinte qui remplace un courriel anonymisé.
 *
 * Salée par le secret de session : qui n'a que la base ne peut pas vérifier
 * qu'une adresse y figure. Changer `SESSION_SECRET` rend les anciennes
 * empreintes muettes ; la première heure redeviendrait offerte à ces
 * clients-là, rien de plus.
 */
export function erasedEmail(email: string): string {
  const salt = process.env.SESSION_SECRET || process.env.ENCRYPTION_KEY || "nivex";
  return ERASED + createHash("sha256").update(`${salt}:${email.trim().toLowerCase()}`, "utf8").digest("hex");
}

type Row = Record<string, unknown>;

/** Ce que la purge a fait, pour le journal. */
export type Purged = {
  events: number; messages: number; visits: number; subscriptions: number; bookings: number; invoices: number; partnerClients: number;
  pickups: number; pickupPhotos: number; pickupSubscriptions: number;
};

export async function purgeExpired(): Promise<Purged> {
  await ensureSchema();
  const q = sql();
  const count = (rows: unknown) => Number((rows as Row[])[0]?.n ?? 0);

  const events = count(await q`
    WITH d AS (
      DELETE FROM nivex_events WHERE created_at < now() - make_interval(months => ${EVENTS_RETENTION_MONTHS}) RETURNING 1
    ) SELECT count(*)::int AS n FROM d`);

  const messages = count(await q`
    WITH d AS (
      DELETE FROM nivex_messages WHERE created_at < now() - make_interval(years => ${MESSAGES_RETENTION_YEARS}) RETURNING 1
    ) SELECT count(*)::int AS n FROM d`);

  /* Les noms notés dans l'onglet Messages pour des numéros qui ne sont pas
     clients : deux ans sans y toucher, comme les messages. */
  await q`DELETE FROM nivex_contacts WHERE updated_at < now() - make_interval(years => ${MESSAGES_RETENTION_YEARS})`;

  /* Le suivi de sécurité : le journal des accès à douze mois, comme le
     journal technique ; les visites ajoutées à la main et les gestes notés
     sur chaque visite, trois ans après la visite, comme un rendez-vous. */
  await q`DELETE FROM nivex_safety_access WHERE at < now() - make_interval(months => ${EVENTS_RETENTION_MONTHS})`;
  await q`DELETE FROM nivex_safety_visits WHERE ends_at < now() - make_interval(years => ${BOOKINGS_RETENTION_YEARS})`;
  await q`DELETE FROM nivex_safety_marks WHERE updated_at < now() - make_interval(years => ${BOOKINGS_RETENTION_YEARS})`;

  /* Le journal des visites s'efface aussi au passage d'une visite sur
     cinquante ; ici, il tient ses douze mois même quand personne ne vient. */
  const visits = await purgeOldVisits();

  /* Les abonnements d'abord : trois ans après la dernière visite posée, qu'ils
     aient été clos ou qu'on ait oublié de le faire. Un abonnement qui a
     encore une visite à venir ne répond jamais à la condition. */
  const subs = (await q`
    SELECT s.id, s.client_email FROM nivex_subscriptions s
    WHERE s.client_email NOT LIKE ${`${ERASED}%`}
      AND coalesce((SELECT max(b.starts_at) FROM nivex_bookings b WHERE b.subscription_id = s.id), s.created_at)
          < now() - make_interval(years => ${BOOKINGS_RETENTION_YEARS})
    LIMIT 200`) as Row[];
  if (subs.length > 0) {
    const list = subs.map((r) => ({ id: r.id as string, erased: erasedEmail(String(r.client_email)) }));
    await q`
      UPDATE nivex_subscriptions x SET
        status = 'ended',
        ended_at = coalesce(x.ended_at, (SELECT max(b.starts_at) FROM nivex_bookings b WHERE b.subscription_id = x.id), now()),
        client_name = ${ERASED_NAME}, client_email = r.erased, client_phone = '',
        address = '', city = '', postal_code = '', notes = NULL
      FROM jsonb_to_recordset(${JSON.stringify(list)}::jsonb) AS r(id uuid, erased text)
      WHERE x.id = r.id`;
  }

  /* Puis les rendez-vous : les séances ponctuelles de plus de trois ans, et
     les visites des abonnements anonymisés, y compris ceux d'un passage
     précédent qui n'aurait pas tout pris. De la provenance restent l'étiquette
     de campagne, la réponse à « Comment avez-vous connu NIVEX ? », le prénom
     du lien de recommandation et le domaine du site d'où venait le client :
     de quoi tenir le bilan par source, rien qui le désigne. */
  const rows = (await q`
    SELECT id, client_email FROM nivex_bookings
    WHERE client_email NOT LIKE ${`${ERASED}%`}
      AND ((subscription_id IS NULL AND starts_at < now() - make_interval(years => ${BOOKINGS_RETENTION_YEARS}))
        OR subscription_id IN (SELECT id FROM nivex_subscriptions WHERE client_email LIKE ${`${ERASED}%`}))
    LIMIT 2000`) as Row[];
  if (rows.length > 0) {
    const list = rows.map((r) => ({ id: r.id as string, erased: erasedEmail(String(r.client_email)) }));
    await q`
      UPDATE nivex_bookings x SET
        client_name = ${ERASED_NAME}, client_email = r.erased, client_phone = '',
        address = '', city = '', postal_code = '', notes = NULL,
        referrer = substring(x.referrer from '^[A-Za-z][A-Za-z0-9+.-]*://[^/?#]+'),
        landing_page = NULL, first_seen_at = NULL, visit_count = NULL, referred_by = NULL,
        gclid = NULL
      FROM jsonb_to_recordset(${JSON.stringify(list)}::jsonb) AS r(id uuid, erased text)
      WHERE x.id = r.id`;
  }

  /* Les collectes : les photos de défauts à 90 jours, la commande anonymisée
     à trois ans, comme un rendez-vous. Restent les dates, la zone, les pièces
     et les montants. */
  const pickupPhotos = count(await q`
    WITH d AS (
      DELETE FROM nivex_pickup_photos f USING nivex_pickups p
      WHERE f.pickup_id = p.id
        AND coalesce(p.delivered_at, p.cancelled_at) < now() - make_interval(days => ${PICKUP_PHOTOS_RETENTION_DAYS})
      RETURNING 1
    ) SELECT count(*)::int AS n FROM d`.catch(() => [{ n: 0 }]));
  const pickupRows = (await q`
    SELECT id, client_email FROM nivex_pickups
    WHERE client_email NOT LIKE ${`${ERASED}%`}
      AND greatest(delivery_end, pickup_end) < now() - make_interval(years => ${BOOKINGS_RETENTION_YEARS})
    LIMIT 2000`.catch(() => [])) as Row[];
  if (pickupRows.length > 0) {
    const list = pickupRows.map((r) => ({ id: r.id as string, erased: erasedEmail(String(r.client_email)) }));
    await q`
      UPDATE nivex_pickups x SET
        client_name = ${ERASED_NAME}, client_email = r.erased, client_phone = '',
        address = '', dropoff_note = NULL, comment = NULL, defects = NULL, gclid = NULL
      FROM jsonb_to_recordset(${JSON.stringify(list)}::jsonb) AS r(id uuid, erased text)
      WHERE x.id = r.id`;
  }

  /* Un abonnement collecte (7 décembre 2026) : comme ses passages, trois ans
     après le dernier, ou après sa fin s'il n'en a eu aucun. */
  const pickupSubs = (await q`
    SELECT s.id, s.client_email FROM nivex_pickup_subscriptions s
    WHERE s.client_email NOT LIKE ${`${ERASED}%`} AND s.status = 'ended'
      AND coalesce((SELECT max(greatest(p.delivery_end, p.pickup_end)) FROM nivex_pickups p WHERE p.subscription_id = s.id), s.ended_at)
        < now() - make_interval(years => ${BOOKINGS_RETENTION_YEARS})
    LIMIT 2000`.catch(() => [])) as Row[];
  if (pickupSubs.length > 0) {
    const list = pickupSubs.map((r) => ({ id: r.id as string, erased: erasedEmail(String(r.client_email)) }));
    await q`
      UPDATE nivex_pickup_subscriptions x SET
        client_name = ${ERASED_NAME}, client_email = r.erased, client_phone = '',
        address = '', dropoff_note = NULL, comment = NULL, gclid = NULL
      FROM jsonb_to_recordset(${JSON.stringify(list)}::jsonb) AS r(id uuid, erased text)
      WHERE x.id = r.id`;
  }

  /* Les factures : une facture de 2026 se garde jusqu'au 31 décembre 2032. */
  const invoices = count(await q`
    WITH d AS (
      DELETE FROM nivex_invoices
      WHERE (seq IS NOT NULL AND issue_date < make_date(
              extract(year FROM now() AT TIME ZONE 'America/Toronto')::int - ${INVOICES_RETENTION_YEARS}, 1, 1))
         OR (seq IS NULL AND status = 'draft' AND created_at < now() - make_interval(years => ${BOOKINGS_RETENTION_YEARS}))
      RETURNING 1
    ) SELECT count(*)::int AS n FROM d`.catch(() => [{ n: 0 }]));

  /* Le registre des revenus (corrections, paiements ajoutés à la main, et
     leur journal) : six ans après la fin de l'année, comme une facture. */
  await q`
    DELETE FROM nivex_payments
    WHERE coalesce(paid_on, updated_at::date) < make_date(
      extract(year FROM now() AT TIME ZONE 'America/Toronto')::int - ${INVOICES_RETENTION_YEARS}, 1, 1)`.catch(() => null);
  await q`
    DELETE FROM nivex_payment_log
    WHERE at < make_date(extract(year FROM now() AT TIME ZONE 'America/Toronto')::int - ${INVOICES_RETENTION_YEARS}, 1, 1)`.catch(() => null);

  /* Le lien avec un partenaire suit le sort des rendez-vous du client : quand
     plus aucun rendez-vous ni abonnement ne porte son courriel en clair (tous
     anonymisés), et le lien a plus de trois ans, il perd le nom et le
     courriel ; restent le partenaire, le service et la prime. */
  const links = (await q`
    SELECT l.id, l.client_email FROM nivex_partner_clients l
    WHERE l.client_email NOT LIKE ${`${ERASED}%`}
      AND l.created_at < now() - make_interval(years => ${BOOKINGS_RETENTION_YEARS})
      AND NOT EXISTS (SELECT 1 FROM nivex_bookings b WHERE lower(b.client_email) = lower(l.client_email))
      AND NOT EXISTS (SELECT 1 FROM nivex_subscriptions s WHERE lower(s.client_email) = lower(l.client_email))
      AND NOT EXISTS (SELECT 1 FROM nivex_pickups c WHERE lower(c.client_email) = lower(l.client_email))
    LIMIT 2000`.catch(() => [])) as Row[];
  if (links.length > 0) {
    const list = links.map((r) => ({ id: r.id as string, erased: erasedEmail(String(r.client_email)) }));
    await q`
      UPDATE nivex_partner_clients x SET client_name = ${ERASED_NAME}, client_email = r.erased || ':' || x.id::text
      FROM jsonb_to_recordset(${JSON.stringify(list)}::jsonb) AS r(id uuid, erased text)
      WHERE x.id = r.id`;
  }

  return {
    events, messages, visits, subscriptions: subs.length, bookings: rows.length, invoices, partnerClients: links.length,
    pickups: pickupRows.length, pickupPhotos, pickupSubscriptions: pickupSubs.length,
  };
}

/**
 * Les copies dans l'agenda de l'artisan. L'événement d'une séance porte le
 * nom, l'adresse, le téléphone et les précisions du client : il s'efface
 * quand la ligne est anonymisée, sans avis à personne. Pour un abonnement,
 * c'est l'événement récurrent de la série qui part, ses occurrences avec lui.
 *
 * Sans Google branché, ou si l'appel échoue, l'identifiant reste en base et
 * la tâche réessaie le lendemain. L'agenda se lit en mode strict : un agenda
 * par défaut répondrait « introuvable », que Google compte comme un succès,
 * et l'identifiant s'effacerait avec l'événement toujours en place.
 */
export async function purgeCalendarCopies(): Promise<number> {
  const at = await ownerAccessToken().catch(() => null);
  if (!at) return 0;
  const { calendarId } = await getSettingsStrict();
  const q = sql();
  /* Les tournées d'une collecte anonymisée. */
  let removed = 0;
  const legs = (await q`
    SELECT id, google_pickup_event, google_delivery_event FROM nivex_pickups
    WHERE client_email LIKE ${`${ERASED}%`} AND (google_pickup_event IS NOT NULL OR google_delivery_event IS NOT NULL)
    LIMIT 200`.catch(() => [])) as Row[];
  for (const r of legs) {
    try {
      for (const ev of [r.google_pickup_event, r.google_delivery_event]) {
        if (ev) await deleteEvent(at, calendarId, String(ev), { notify: false });
      }
      await q`UPDATE nivex_pickups SET google_pickup_event = NULL, google_delivery_event = NULL WHERE id = ${r.id as string}`;
      removed++;
    } catch {
      /* Le lendemain. */
    }
  }

  const rows = (await q`
    SELECT id, google_event_id, google_series_id FROM nivex_bookings
    WHERE client_email LIKE ${`${ERASED}%`}
      AND (google_event_id IS NOT NULL OR google_series_id IS NOT NULL)
    LIMIT 200`) as Row[];
  if (rows.length === 0) return removed;

  const master = (r: Row) => (r.google_series_id ? String(r.google_series_id) : null);
  const targets = [...new Set(rows.map((r) => master(r) ?? String(r.google_event_id)))];
  const gone = new Set<string>();
  for (const id of targets) {
    try {
      await deleteEvent(at, calendarId, id, { notify: false });
      gone.add(id);
    } catch {
      /* Le lendemain. */
    }
  }

  const cleared = rows.filter((r) => gone.has(master(r) ?? String(r.google_event_id))).map((r) => r.id as string);
  if (cleared.length > 0) {
    await q`UPDATE nivex_bookings SET google_event_id = NULL, google_series_id = NULL WHERE id = ANY(${cleared}::uuid[])`;
  }
  return gone.size + removed;
}
