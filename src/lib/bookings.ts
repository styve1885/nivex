import { z } from "zod";
import { ensureSchema, sql, logEvent } from "./db";
import { bookingRef, token } from "./crypto";
import { getSettingsStrict, type Settings } from "./settings";
import {
  bookingGroup, cleanGclid, clip, heardFromText, isHeardFrom, isStoredHeardFrom, referrerHost, refName,
  type SourceGroup, type StoredHeardFrom,
} from "./attribution";
import { estimateCents, loadBusy, slotIsFree } from "./availability";
import { POSTAL_CODE_RE, bookable, evaluateZone } from "./travel";
import { createEvent, deleteEvent, inviteToEvent, ownerAccessToken, sendGmail, siteOrigin, GoogleError } from "./google";
import { clientCancellation, clientConfirmation, ownerNotification, ownerQuietChange, type BookingEmailData } from "./email";
import { formatDateTime, minutesToText, formatMoney } from "./time";
import { canSubscriberChange } from "./cycles";
import { cancelScheduledSms, ownerSmsNumber, sendSms, SMS, smsDay, smsTime, smsWhen } from "./sms";
import { sessionLength, unitByKey } from "./pricing";
import { SESSION_KEY, UNIT_PREFIX, estimateRange, itemText, moneyRange, type BookedItem } from "./items";
import { isBoardAnswer, type BoardAnswer } from "./board";
import { linkFromCode } from "./partners";
import {
  contactEmail, CANCEL_WINDOW_HOURS, FIRST_FREE_MIN_MINUTES, PHONE, REQUEST_INBOX,
} from "./brand";

/* ============================ Schéma d'entrée ============================ */

const POSTAL = POSTAL_CODE_RE;

export const BookingInput = z.object({
  locale: z.enum(["fr", "en"]).default("fr"),
  /* La séance d'essai se réserve seule : sa durée et son prix viennent des
     réglages, jamais du navigateur. Les pièces à l'unité s'y ajoutent ; le
     navigateur n'en envoie que les clés et les quantités, relues contre la
     grille. L'ancien panier de prestations (`items`) n'est plus lu : une page
     restée ouverte qui l'enverrait encore réserve la séance, sans plus. */
  units: z.array(z.object({ key: z.string().min(1).max(40), qty: z.number().int().min(1).max(50) })).max(30).default([]),
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().toLowerCase().email().max(160),
  phone: z.string().trim().min(7).max(40),
  address: z.string().trim().min(4).max(200),
  city: z.string().trim().min(2).max(100),
  postalCode: z.string().trim().regex(POSTAL).max(10),
  notes: z.string().trim().max(1000).optional().or(z.literal("")),
  startsAt: z.string().datetime({ offset: true }),
  consent: z.literal(true),
  /* Pot de miel anti-robot. Accepté ici pour que la route réponde par un
     faux succès plutôt que par un refus qui nommerait le champ. */
  hp: z.string().max(200).optional(),

  /* « Comment nous avez-vous connus ? » — facultatif, et volontairement une
     liste fermée : une réponse libre finirait par contenir des choses qu'on
     n'a pas demandées. C'est `isHeardFrom` qui tranche plus bas ; ici on se
     contente d'accepter une chaîne, pour la raison dite juste après. */
  heardFrom: z.unknown().optional(),
  /* « Qui vous a recommandé ? » — gardé seulement avec la réponse
     « La recommandation d'un proche ». */
  referredBy: z.unknown().optional(),
  /* Le code partenaire (5 décembre 2026), facultatif : accepté tel quel et
     relu contre les partenaires actifs après la création. Un code inconnu ne
     refuse rien (lib/partners.ts). */
  partnerCode: z.unknown().optional(),

  /* « Avez-vous une planche à repasser en bon état ? » (14 novembre 2026).
     Obligatoire dans le tunnel ; ici tolérée absente ou mal formée, comme la
     provenance : une page restée ouverte pendant une mise en ligne l'envoie
     sans la réponse, et elle ne doit pas perdre sa séance pour autant. La
     réponse se relit dans `isBoardAnswer` ; le reste se note comme non
     renseigné. */
  board: z.unknown().optional(),

  /* Provenance relevée par le navigateur à la première visite. Elle arrive
     avec le formulaire et pas avant : tant que la personne n'a rien demandé,
     le serveur n'en sait rien.
     
     Aucune contrainte de forme ici, et c'est délibéré. Ces champs viennent du
     navigateur du visiteur : une étiquette de campagne à rallonge, un référent
     de huit cents caractères, un compteur abîmé par une extension. Un schéma
     strict répondrait 400 et la personne ne pourrait plus réserver — elle
     perdrait sa séance pour un renseignement de marketing. La provenance est
     un agrément : elle se nettoie dans `cleanOrigin`, champ par champ, et ce
     qui ne tient pas est jeté plutôt que refusé. */
  attribution: z.unknown().optional(),
});

export type BookingInputType = z.infer<typeof BookingInput>;

export type Booking = {
  id: string; ref: string; manageToken: string; locale: "fr" | "en"; status: string;
  clientName: string; clientEmail: string; clientPhone: string;
  address: string; city: string; postalCode: string; notes: string | null;
  /* La séance et ses pièces à l'unité, ou le panier d'un rendez-vous d'avant :
     voir items.ts. */
  items: BookedItem[];
  startsAt: Date; endsAt: Date; durationMinutes: number;
  /* Les minutes passées sur place hors du temps réservé, avant et après :
     0 aujourd'hui, 15 pour l'ancien déroulement (voir db.ts). */
  setupMinutes: number;
  estimateCents: number; currency: string; firstHourFree: boolean;
  /* Les frais de route, à part de l'estimation : voir travel.ts. */
  travelFeeCents: number; travelZone: string | null;
  googleEventId: string | null; emailSent: boolean;
  createdAt: Date; cancelledAt: Date | null;
  /* D'où vient ce client — vide pour les rendez-vous pris avant la mesure. */
  origin: BookingOrigin;
  /* Une visite d'abonnement : vide pour une séance ponctuelle. */
  subscriptionId: string | null; seriesNo: number | null; makeup: boolean;
  doneAt: Date | null; reminderSentAt: Date | null; googleSeriesId: string | null;
  /* L'événement Google n'a pas suivi la base : à remettre à l'heure. */
  calendarStaleAt: Date | null;
  /* La planche à repasser du client : sa réponse au tunnel. Nulle pour une
     visite d'abonné et pour les séances prises avant la question. */
  ironingBoard: BoardAnswer | null;
  /* Le texto de deux heures avant, retiré le 14 novembre 2026 : ces deux
     champs ne servent plus qu'à annuler chez Twilio ceux qui restent
     programmés (`withdrawSoonText`). */
  smsSoonAt: Date | null; smsSoonSid: string | null;
  /* Les rappels de séance (le rappel de la veille) d'une séance à la carte ;
     une visite d'abonné suit son abonnement (voir db.ts). */
  reminders: boolean;
  /* Le dernier courriel parti au client pour ce rendez-vous : quand, pourquoi,
     et l'heure de séance qu'il annonçait (nulle pour une annulation). Tout est
     nul quand rien n'est parti, ou avant la note (27 novembre 2026) :
     `legacy` y dit seulement qu'une confirmation est partie. */
  clientEmailedAt: Date | null;
  clientEmailKind: ClientEmailKind | "legacy" | null;
  clientEmailedFor: Date | null;
  /* Zone C (30 décembre 2026) : la séance s'est réservée dans une zone où
     l'on appelle avant de confirmer. Tant que `callConfirmedAt` est nul, le
     client n'a lu qu'« on vous appellera » ; « Client appelé, séance
     confirmée » le pose et envoie la confirmation. */
  callFirst: boolean;
  callConfirmedAt: Date | null;
};

/** Une séance (ou un abonnement) qui attend l'appel de l'artisan. */
export function awaitingCall(b: { callFirst: boolean; callConfirmedAt: Date | null; status: string }): boolean {
  return b.callFirst && !b.callConfirmedAt && b.status === "confirmed";
}

/** Le motif d'un courriel au client, tel que l'onglet Rendez-vous le nomme. */
export type ClientEmailKind = "confirmation" | "moved" | "cancelled" | "replacement" | "reminder" | "update" | "ended";

/**
 * La provenance telle qu'elle est relue en base.
 *
 * `heardFrom` est la réponse donnée à la main ; le reste a été relevé par le
 * navigateur. Les deux se complètent plus qu'ils ne se recoupent : une carte
 * remise en main propre ne laisse aucune trace technique, et une campagne
 * étiquetée ne dit pas pourquoi la personne a cliqué.
 */
export type BookingOrigin = {
  heardFrom: StoredHeardFrom | null;
  /** Le nom écrit sous « Qui vous a recommandé ? ». */
  referredBy: string | null;
  /** Le prénom du lien de recommandation suivi (?ref=). */
  referral: string | null;
  source: string | null;
  medium: string | null;
  campaign: string | null;
  referrer: string | null;
  landing: string | null;
  firstSeenAt: Date | null;
  visits: number | null;
  /** L'identifiant de clic de Google Ads : la réservation suit une annonce. */
  gclid: string | null;
};

type Row = Record<string, unknown>;

export function hydrate(r: Row): Booking {
  return {
    id: r.id as string, ref: r.ref as string, manageToken: r.manage_token as string,
    locale: (r.locale as "fr" | "en") ?? "fr", status: r.status as string,
    clientName: r.client_name as string, clientEmail: r.client_email as string, clientPhone: r.client_phone as string,
    address: r.address as string, city: r.city as string, postalCode: r.postal_code as string,
    notes: (r.notes as string) ?? null,
    items: (r.items as Booking["items"]) ?? [],
    startsAt: new Date(r.starts_at as string), endsAt: new Date(r.ends_at as string),
    durationMinutes: Number(r.duration_minutes), estimateCents: Number(r.estimate_cents),
    setupMinutes: r.setup_minutes == null ? 15 : Number(r.setup_minutes),
    currency: r.currency as string, firstHourFree: r.first_hour_free === true,
    travelFeeCents: Number(r.travel_fee_cents ?? 0),
    travelZone: (r.travel_zone as string) ?? null,
    googleEventId: (r.google_event_id as string) ?? null,
    emailSent: r.email_sent === true,
    createdAt: new Date(r.created_at as string),
    cancelledAt: r.cancelled_at ? new Date(r.cancelled_at as string) : null,
    origin: {
      heardFrom: isStoredHeardFrom(r.heard_from) ? r.heard_from : null,
      referredBy: (r.referred_by as string) ?? null,
      referral: (r.referral as string) ?? null,
      source: (r.utm_source as string) ?? null,
      medium: (r.utm_medium as string) ?? null,
      campaign: (r.utm_campaign as string) ?? null,
      referrer: (r.referrer as string) ?? null,
      landing: (r.landing_page as string) ?? null,
      firstSeenAt: r.first_seen_at ? new Date(r.first_seen_at as string) : null,
      visits: r.visit_count == null ? null : Number(r.visit_count),
      gclid: (r.gclid as string) ?? null,
    },
    subscriptionId: (r.subscription_id as string) ?? null,
    seriesNo: r.series_no == null ? null : Number(r.series_no),
    makeup: r.makeup === true,
    doneAt: r.done_at ? new Date(r.done_at as string) : null,
    reminderSentAt: r.reminder_sent_at ? new Date(r.reminder_sent_at as string) : null,
    reminders: r.reminders !== false,
    googleSeriesId: (r.google_series_id as string) ?? null,
    calendarStaleAt: r.calendar_stale_at ? new Date(r.calendar_stale_at as string) : null,
    ironingBoard: isBoardAnswer(r.ironing_board) ? r.ironing_board : null,
    smsSoonAt: r.sms_soon_at ? new Date(r.sms_soon_at as string) : null,
    smsSoonSid: (r.sms_soon_sid as string) ?? null,
    clientEmailedAt: r.client_emailed_at ? new Date(r.client_emailed_at as string) : null,
    clientEmailKind: (r.client_email_kind as Booking["clientEmailKind"]) ?? null,
    clientEmailedFor: r.client_emailed_for ? new Date(r.client_emailed_for as string) : null,
    callFirst: r.call_first === true,
    callConfirmedAt: r.call_confirmed_at ? new Date(r.call_confirmed_at as string) : null,
  };
}

/**
 * Note le courriel qui vient de partir au client : l'heure de l'envoi, son
 * motif, et pour chaque rendez-vous l'heure de séance qu'il annonçait (nulle
 * quand il annonçait une annulation). Au mieux : une note manquée ne doit pas
 * faire passer pour un échec un courriel parti.
 */
export async function noteClientEmail(rows: { id: string; for: Date | null }[], kind: ClientEmailKind): Promise<void> {
  if (rows.length === 0) return;
  const data = rows.map((r) => ({ id: r.id, for_at: r.for ? r.for.toISOString() : null }));
  try {
    await sql()`
      UPDATE nivex_bookings AS b
      SET client_emailed_at = now(), client_email_kind = ${kind}, client_emailed_for = r.for_at
      FROM jsonb_to_recordset(${JSON.stringify(data)}::jsonb) AS r(id uuid, for_at timestamptz)
      WHERE b.id = r.id`;
  } catch (e) {
    await logEvent("client_email_note_failed", { kind, error: String((e as Error)?.message ?? e).slice(0, 300) });
  }
}

/**
 * Le client n'a pas l'horaire actuel de ce rendez-vous à venir : son dernier
 * courriel annonçait une autre heure, ou rien du tout, ou il ignore encore une
 * annulation. Un rendez-vous passé, ou une visite effectuée, ne compte plus.
 */
export function clientBehind(b: Pick<Booking, "status" | "startsAt" | "doneAt" | "clientEmailedFor">, now = new Date()): boolean {
  if (b.startsAt.getTime() <= now.getTime() || b.doneAt) return false;
  if (b.status === "cancelled") return b.clientEmailedFor !== null;
  return b.clientEmailedFor === null || b.clientEmailedFor.getTime() !== b.startsAt.getTime();
}

export class BookingError extends Error {
  constructor(
    public code:
      | "not_connected" | "slot_taken" | "invalid_slot" | "paused"
      | "unknown_service" | "out_of_area",
    message?: string,
  ) {
    super(message ?? code);
    this.name = "BookingError";
  }
}

/* ============================ Création ============================ */

export async function createBooking(input: BookingInputType, host?: string | null): Promise<Booking> {
  /* Lus strictement : une base muette lève une erreur ici, au lieu de
     laisser réserver une maison en pause, au tarif et dans les zones par
     défaut. */
  const settings = await getSettingsStrict();

  /* Seule la mise en pause ferme vraiment la porte : c'est une décision de
     l'artisan. Un compte Google injoignable, lui, ne doit pas empêcher un
     client de réserver — le rendez-vous s'inscrit en base, qui porte la
     garantie de non-chevauchement, et l'agenda comme les courriels suivent
     dès qu'ils le peuvent. Un incident chez Google ne ferme pas la maison. */
  if (settings.paused) throw new BookingError("paused");

  const accessToken = await ownerAccessToken().catch(() => null);

  /* On ne fait jamais confiance aux durées ni aux prix venus du navigateur :
     la séance dure la durée minimale réglée — c'est la seule qui se réserve
     en ligne —, et chaque pièce à l'unité reprend le prix de la grille. */
  const durationMinutes = sessionLength(settings);
  const units = bookedUnits(input.units, input.locale);

  const start = new Date(input.startsAt);
  const end = new Date(start.getTime() + durationMinutes * 60_000);

  /* Occupations connues : l'agenda quand il répond, la base sinon. */
  const busy = await loadBusy({
    accessToken, settings,
    timeMin: new Date(start.getTime() - 24 * 3600_000),
    timeMax: new Date(end.getTime() + 24 * 3600_000),
  }).catch(() => []);
  if (!slotIsFree(input.startsAt, durationMinutes, busy, settings)) throw new BookingError("invalid_slot");

  await ensureSchema();
  const firstHourFree =
    settings.firstHourFree
    && durationMinutes >= FIRST_FREE_MIN_MINUTES
    && (await isFirstBooking(input.email));
  /* Le prix de la première séance escompte la séance, jamais les pièces à
     l'unité ; le bas de leur fourchette entre dans l'estimation, le haut se
     lit des lignes. */
  const sessionCents = estimateCents(durationMinutes, settings, firstHourFree);
  const fullCents = estimateCents(durationMinutes, settings, false);
  const cents = sessionCents
    + units.reduce((sum, u) => sum + (u.cents ?? 0) * u.qty, 0);

  /* La zone, décidée ici et jamais reprise du navigateur — comme la durée et
     le prix. Le tunnel a déjà posé la même question en chemin, mais c'est cet
     appel-ci qui engage la maison : entre les deux, un réglage a pu changer.
     Et les frais se calculent sur la durée réservée, pas sur le temps
     facturé : un prix d'accueil ne raccourcit pas la route. */
  const verdict = evaluateZone(input.postalCode, durationMinutes, settings.zonePolicy);
  if (!bookable(verdict)) throw new BookingError("out_of_area");

  const labelled: BookedItem[] = [
    {
      key: SESSION_KEY, label: sessionLabel(durationMinutes, input.locale), qty: 1,
      /* Le prix plein, gardé pour la facture quand la première séance l'a escompté. */
      ...(firstHourFree && fullCents > sessionCents ? { fullCents } : {}),
    },
    ...units,
  ];

  const ref = bookingRef();
  const manageToken = token(24);
  const provenance = cleanOrigin(input);

  const insert = async (p: typeof provenance) => (await sql()`
      INSERT INTO nivex_bookings (
        ref, manage_token, locale, status, client_name, client_email, client_phone,
        address, city, postal_code, notes, items, starts_at, ends_at,
        duration_minutes, setup_minutes, estimate_cents, currency, first_hour_free,
        travel_fee_cents, travel_zone,
        heard_from, utm_source, utm_medium, utm_campaign,
        referrer, landing_page, first_seen_at, visit_count, referral, referred_by,
        ironing_board, gclid, call_first
      ) VALUES (
        ${ref}, ${manageToken}, ${input.locale}, 'confirmed', ${input.name}, ${input.email}, ${input.phone},
        ${input.address}, ${input.city}, ${input.postalCode.toUpperCase()}, ${input.notes || null},
        ${JSON.stringify(labelled)}::jsonb, ${start.toISOString()}, ${end.toISOString()},
        ${durationMinutes}, 0, ${cents}, ${settings.currency}, ${firstHourFree},
        ${verdict.feeCents}, ${verdict.labelFr},
        ${p.heardFrom}, ${p.source}, ${p.medium}, ${p.campaign},
        ${p.referrer}, ${p.landing}, ${p.firstSeenAt}, ${p.visits},
        ${p.referral}, ${p.referredBy},
        ${isBoardAnswer(input.board) ? input.board : null}, ${p.gclid}, ${verdict.callFirst}
      ) RETURNING *`) as Row[];

  let rows: Row[];
  try {
    try {
      rows = await insert(provenance);
    } catch (e) {
      /* Une valeur de provenance que Postgres refuse encore, malgré le
         nettoyage, ne coûte jamais la séance : elle s'écrit sans. La réponse
         à « Comment avez-vous connu NIVEX ? » reste, elle vient d'une liste. */
      if (!isDataError(e)) throw e;
      await logEvent("provenance_dropped", { ref });
      rows = await insert({ ...NO_ORIGIN, heardFrom: provenance.heardFrom });
    }
  } catch (e) {
    const msg = String((e as Error).message ?? e);
    // 23505 : index unique · 23P01 : contrainte d'exclusion (chevauchement)
    if (/duplicate key|unique|conflicting key value|exclusion constraint|23P01/i.test(msg)) {
      throw new BookingError("slot_taken");
    }
    throw e;
  }

  const booking = hydrate(rows[0]);
  /* Le code partenaire, s'il y en a un : le client lié au premier partenaire
     qui l'a recommandé. Ne lève jamais (lib/partners.ts). */
  if (input.partnerCode !== undefined) {
    await linkFromCode({ code: input.partnerCode, email: booking.clientEmail, name: booking.clientName, bookingId: booking.id });
  }
  const origin = siteOrigin(host);

  /* — Agenda Google : l'invitation part vers le client, sauf en zone C, où
     elle attend la confirmation de l'artisan (`confirmCall`) — */
  const pending = awaitingCall(booking);
  if (accessToken) try {
    const ev = await createEvent(accessToken, {
      calendarId: settings.calendarId,
      ...calendarEvent(booking, origin, settings.timezone),
      timeZone: settings.timezone,
      ...(pending ? {} : { attendeeEmail: booking.clientEmail, attendeeName: booking.clientName }),
    });
    await sql()`UPDATE nivex_bookings SET google_event_id = ${ev.id} WHERE id = ${booking.id}`;
    booking.googleEventId = ev.id;
  } catch (e) {
    // La réservation existe : on la garde, l'artisan sera prévenu par courriel.
    await logEvent("calendar_insert_failed", { ref, error: String((e as Error).message).slice(0, 500) });
  } else {
    await logEvent("calendar_skipped", { ref, reason: "no_access_token" });
  }

  /* — Courriels (au mieux : jamais bloquants) — */
  booking.emailSent = await sendBookingEmails(booking, settings, origin).catch(() => false);

  /* — Textos : la confirmation au client, l'alerte à l'artisan (au mieux) — */
  const tz = settings.timezone, l = booking.locale;
  await Promise.all([
    sendSms(booking.clientPhone, (pending ? SMS.bookingReceived : SMS.bookingConfirmed)(l, smsDay(booking.startsAt, tz, l),
      smsTime(booking.startsAt, tz, l), smsTime(booking.endsAt, tz, l)), ref),
    sendSms(ownerSmsNumber(), SMS.owner.newBooking(booking.clientName,
      smsWhen(booking.startsAt, tz, "fr"), booking.city, booking.ironingBoard)
      + (pending ? SMS.owner.toCall(booking.travelZone || "Zone C", booking.clientPhone) : ""), ref),
  ]);

  await logEvent("booking_created", {
    ref, startsAt: booking.startsAt.toISOString(), durationMinutes,
    calendar: Boolean(booking.googleEventId), email: booking.emailSent,
  });
  return booking;
}

/** « Séance de 2 heures », dans la langue du client : la ligne de la séance d'essai. */
export function sessionLabel(minutes: number, locale: "fr" | "en"): string {
  return locale === "en" ? `Session of ${minutesToText(minutes, "en")}` : `Séance de ${minutesToText(minutes, "fr")}`;
}

/**
 * Les pièces à l'unité demandées, relues contre la grille : libellé dans la
 * langue du client et prix figés à la réservation. Une clé inconnue est
 * laissée de côté, une clé répétée additionne ses quantités, et rien ne passe
 * cinquante pièces d'un même article.
 */
export function bookedUnits(input: { key: string; qty: number }[], locale: "fr" | "en"): BookedItem[] {
  const qty = new Map<string, number>();
  for (const u of input) {
    if (!unitByKey(u.key) || !(u.qty > 0)) continue;
    qty.set(u.key, Math.min(50, (qty.get(u.key) ?? 0) + Math.floor(u.qty)));
  }
  return [...qty].map(([key, n]) => {
    const unit = unitByKey(key)!;
    return {
      key: `${UNIT_PREFIX}${key}`, label: locale === "en" ? unit.en : unit.fr, qty: n,
      cents: unit.cents, ...(unit.toCents ? { toCents: unit.toCents } : {}),
    };
  });
}

/**
 * Le temps réellement occupé : la séance, plus les minutes passées sur place
 * hors du temps réservé (`setupMinutes`, zéro aujourd'hui). C'est ce bloc-là
 * qui ne doit jamais en croiser un autre : la contrainte d'exclusion le
 * garde, le moteur de créneaux le compte (`withSetup`), et les événements
 * d'une série d'abonnement, sans invité, le réservent tel quel — leur début
 * est donc l'heure d'arrivée. L'événement d'une séance ponctuelle porte les
 * heures réservées : voir `calendarEvent`.
 */
export function occupiedBlock(b: Pick<Booking, "startsAt" | "endsAt" | "setupMinutes">): { start: Date; end: Date } {
  return {
    start: new Date(b.startsAt.getTime() - b.setupMinutes * 60_000),
    end: new Date(b.endsAt.getTime() + b.setupMinutes * 60_000),
  };
}

/* ============================ Texto de deux heures avant (retiré) ============================ */

/*
 * Le « Je serai chez vous à … », programmé chez Twilio deux heures avant
 * l'arrivée, est retiré depuis le 14 novembre 2026 : décision de l'artisan,
 * les clients ne reçoivent plus que le rappel de la veille. Plus rien ne le
 * programme. Ce qui suit annule ceux qui restaient programmés : juste après
 * la mise en ligne, chaque matin, et au passage d'une séance annulée ou
 * déplacée. Les colonnes `sms_soon_at` et `sms_soon_sid` restent en base pour
 * cela.
 */

/**
 * Retire chez Twilio le texto de deux heures avant d'une séance, puis
 * libère la ligne. Dans cet ordre : un retrait qui échoue garde
 * l'identifiant, et le passage suivant réessaie. Vrai quand plus rien ne
 * partira.
 */
export async function withdrawSoonText(b: Pick<Booking, "id" | "ref">): Promise<boolean> {
  const rows = (await sql()`SELECT sms_soon_sid FROM nivex_bookings WHERE id = ${b.id}`) as Row[];
  const sid = rows[0]?.sms_soon_sid as string | null | undefined;
  if (!sid) return true;
  if (!(await cancelScheduledSms(sid, b.ref))) return false;
  await sql()`UPDATE nivex_bookings SET sms_soon_at = NULL, sms_soon_sid = NULL WHERE id = ${b.id} AND sms_soon_sid = ${sid}`;
  return true;
}

/**
 * Tous les textos de deux heures avant encore programmés chez Twilio, quelle
 * que soit la séance : retirés. Passe après chaque mise en ligne
 * (/api/cron/reminders, appelé par le workflow) et chaque matin, si bien
 * qu'aucun ne part plus. Rend ce qui a été retiré, ce qui a échoué et ce qui
 * reste programmé : des nombres, jamais un nom ni un numéro, puisque le
 * journal du workflow est public.
 */
export async function withdrawQueuedReminders(now = new Date()): Promise<{ withdrawn: number; failed: number; remaining: number }> {
  await ensureSchema();
  const queued = async () => (await sql()`
    SELECT id, ref FROM nivex_bookings
    WHERE sms_soon_sid IS NOT NULL AND sms_soon_at > ${now.toISOString()}
    ORDER BY sms_soon_at LIMIT 200`) as Row[];
  let withdrawn = 0;
  let failed = 0;
  for (const r of await queued()) {
    if (await withdrawSoonText({ id: r.id as string, ref: r.ref as string }).catch(() => false)) withdrawn++;
    else failed++;
  }
  const remaining = (await queued()).length;
  if (withdrawn || failed || remaining) await logEvent("reminders_withdrawn", { withdrawn, failed, remaining });
  return { withdrawn, failed, remaining };
}

/**
 * Les textos de deux heures avant encore programmés chez Twilio : leur
 * nombre et l'heure du prochain envoi. L'onglet Connexion le signale tant
 * qu'il en reste ; /api/cron/reminders en rend le nombre.
 */
export async function queuedSoonTexts(now = new Date()): Promise<{ count: number; next: Date | null }> {
  await ensureSchema();
  const rows = (await sql()`
    SELECT count(*)::int AS n, min(sms_soon_at) AS next FROM nivex_bookings
    WHERE sms_soon_sid IS NOT NULL AND sms_soon_at > ${now.toISOString()}`) as Row[];
  const next = rows[0]?.next;
  return { count: Number(rows[0]?.n ?? 0), next: next ? new Date(next as string) : null };
}

/**
 * Les rappels d'une séance à la carte, réglés par l'artisan sur le
 * rendez-vous : le rappel de la veille part, ou non, au passage de la tâche
 * du matin. Une visite d'abonné ne se règle pas ici, mais sur la fiche de
 * l'abonné : rend nul.
 */
export async function setBookingReminders(id: string, on: boolean): Promise<Booking | null> {
  const rows = (await sql()`
    UPDATE nivex_bookings SET reminders = ${on}
    WHERE id = ${id} AND subscription_id IS NULL RETURNING *`) as Row[];
  if (!rows[0]) return null;
  const b = hydrate(rows[0]);
  await logEvent("booking_reminders_set", { ref: b.ref, on });
  return b;
}

/** Rien n'a pu être vu sur le site avant 2020 : une date plus ancienne est une saleté. */
const FIRST_SEEN_FLOOR = Date.UTC(2020, 0, 1);

const NO_ORIGIN: ReturnType<typeof cleanOrigin> = {
  heardFrom: null, referredBy: null, referral: null, source: null, medium: null,
  campaign: null, referrer: null, landing: null, firstSeenAt: null, visits: null, gclid: null,
};

/** Une erreur de donnée de Postgres (classe 22) : valeur hors bornes, octet invalide, syntaxe. */
function isDataError(e: unknown): boolean {
  const code = (e as { code?: unknown })?.code;
  if (typeof code === "string" && /^22/.test(code)) return true;
  return /invalid byte sequence|out of range|invalid input syntax|unsupported Unicode escape/i.test(String((e as Error)?.message ?? e));
}

/**
 * La provenance, ramenée à ce qui est écrivable en base.
 *
 * Tout vient du navigateur du visiteur, donc rien n'est cru sur parole : les
 * longueurs sont bornées, la date est relue comme une vraie date, et la
 * source se replie sur le domaine du référent quand aucune campagne n'est
 * étiquetée. Une provenance absente n'est pas une erreur — un visiteur qui
 * refuse le stockage de son navigateur doit pouvoir réserver comme un autre.
 */
export function cleanOrigin(input: Pick<BookingInputType, "heardFrom" | "referredBy" | "attribution">): {
  heardFrom: string | null; referredBy: string | null; referral: string | null;
  source: string | null; medium: string | null;
  campaign: string | null; referrer: string | null; landing: string | null;
  firstSeenAt: string | null; visits: number | null; gclid: string | null;
} {
  /* Rien n'est garanti : ni que `attribution` soit un objet, ni qu'un de ses
     champs soit du bon type. `clip` renvoie null pour tout ce qui n'est pas
     une chaîne, ce qui suffit à traverser n'importe quelle saleté. */
  const a = (typeof input.attribution === "object" && input.attribution !== null
    ? input.attribution
    : {}) as Record<string, unknown>;

  const referrer = clip(a.referrer, 500);

  const rawVisits = Number(a.visits);
  const visits = Number.isFinite(rawVisits) && rawVisits > 0
    ? Math.min(Math.round(rawVisits), 10_000)
    : null;

  /* Une date venue du navigateur peut être n'importe quoi : une date du
     futur, ou l'an zéro, que Postgres refuse. Avant l'ouverture du site, ou
     après maintenant, on la laisse de côté plutôt que de l'écrire. */
  let firstSeenAt: string | null = null;
  const seen = clip(a.firstSeen, 60);
  if (seen) {
    const d = new Date(seen);
    if (!Number.isNaN(d.getTime()) && d.getTime() >= FIRST_SEEN_FLOOR && d.getTime() <= Date.now() + 60_000) {
      firstSeenAt = d.toISOString();
    }
  }

  const heardFrom = isHeardFrom(input.heardFrom) ? input.heardFrom : null;
  /* Un nom écrit à la main : sans retour à la ligne ni caractère de
     contrôle, et seulement sous la réponse à laquelle il appartient. */
  const referredBy = heardFrom === "recommandation"
    ? clip(typeof input.referredBy === "string" ? input.referredBy.replace(/\p{Cc}+/gu, " ") : null, 80)
    : null;

  return {
    heardFrom,
    referredBy,
    referral: refName(a.ref),
    source: clip(a.source, 120) ?? referrerHost(referrer),
    medium: clip(a.medium, 120),
    campaign: clip(a.campaign, 200),
    referrer,
    landing: clip(a.landing, 400),
    firstSeenAt,
    visits,
    gclid: cleanGclid(a.gclid),
  };
}

const EVENT_TEXT = {
  fr: {
    summary: (n: string) => `NIVEX — Repassage à domicile · ${n}`,
    session: "Séance",
    arrival: "Votre artisan arrive à l'heure du début.",
    early: (m: number) => `Votre repasseur arrive ${m} minutes avant le début de votre séance pour s'installer, sans frais : vos heures réservées sont entièrement consacrées au repassage.`,
    address: "Adresse", client: "Client", phone: "Téléphone", email: "Courriel",
    items: "Prestations", estimate: "Estimation", free: "prix de la première séance",
    travel: "Frais de déplacement", total: "Total estimé", notes: "Précisions",
    ref: "Référence", manage: "Gérer ma réservation",
    kv: (k: string, v: string) => `${k} : ${v}`,
  },
  en: {
    summary: (n: string) => `NIVEX — In-home ironing · ${n}`,
    session: "Session",
    arrival: "Your presser arrives at the start time.",
    early: (m: number) => `Your presser arrives ${m} minutes before your session begins to set up, at no charge: the hours you booked are given entirely to ironing.`,
    address: "Address", client: "Client", phone: "Phone", email: "Email",
    items: "Services", estimate: "Estimate", free: "first-session price",
    travel: "Travel fee", total: "Estimated total", notes: "Notes",
    ref: "Reference", manage: "Manage my booking",
    kv: (k: string, v: string) => `${k}: ${v}`,
  },
} as const;

/**
 * L'événement d'agenda d'une séance ponctuelle.
 *
 * Le client y est invité, et Google le lui envoie tel quel : il est donc
 * écrit dans sa langue, aux heures de sa confirmation, et ne garde rien de
 * ce qui ne regarde que l'artisan — ni la provenance, ni le lien vers
 * l'espace artisan, que la fiche de mission porte déjà. L'artisan, lui, le
 * lit dans son propre agenda : nom, téléphone, adresse, prestations et
 * montant y restent.
 *
 * L'événement porte les heures réservées, et l'artisan arrive au début, ce
 * que dit la description ; ce que contient la séance (installation,
 * rangement, temps de repassage) ne s'y dit plus depuis le 25 novembre 2026.
 * Un rendez-vous de l'ancien déroulement garde sa phrase d'arrivée
 * anticipée ; le temps qu'il occupe en plus reste protégé là où il se
 * décide, par le moteur de créneaux et la contrainte d'exclusion.
 */
export function calendarEvent(b: Booking, origin: string, tz: string): {
  summary: string; description: string; location: string; start: string; end: string;
} {
  const l = b.locale === "en" ? "en" : "fr";
  const t = EVENT_TEXT[l];
  const money = (cents: number) => formatMoney(cents, b.currency, l);
  const range = estimateRange(b.items, b.estimateCents);
  const lines: string[] = [
    t.kv(t.session, `${formatDateTime(b.startsAt, tz, l)} — ${minutesToText(b.durationMinutes, l)}.`),
    b.setupMinutes > 0 ? t.early(b.setupMinutes) : t.arrival,
    "",
    t.kv(t.address, `${b.address}, ${b.city}, QC ${b.postalCode}`),
    t.kv(t.client, b.clientName),
    t.kv(t.phone, b.clientPhone),
    t.kv(t.email, b.clientEmail),
    "",
    t.kv(t.items, ""),
    ...b.items.map((i) => `  • ${itemText(i, money)}`),
    t.kv(t.estimate, `${moneyRange(range.low, range.high, money)}${b.firstHourFree ? ` (${t.free})` : ""}`),
  ];
  if (b.travelFeeCents > 0) {
    lines.push(
      t.kv(`${t.travel}${b.travelZone ? ` (${b.travelZone})` : ""}`, money(b.travelFeeCents)),
      t.kv(t.total, moneyRange(range.low + b.travelFeeCents, range.high + b.travelFeeCents, money)),
    );
  }
  if (b.notes) lines.push("", t.kv(t.notes, b.notes));
  lines.push(
    "",
    t.kv(t.ref, b.ref),
    t.kv(t.manage, `${origin}/${b.locale}/reservation/${b.manageToken}`),
    `NIVEX · ${PHONE} · ${contactEmail()}`,
  );
  return {
    summary: t.summary(b.clientName),
    description: lines.map((x) => x.trimEnd()).join("\n"),
    location: `${b.address}, ${b.city}, QC ${b.postalCode}`,
    start: b.startsAt.toISOString(),
    end: b.endsAt.toISOString(),
  };
}

/** Ce que les courriels d'une séance ponctuelle disent d'elle : confirmation, rappel, annulation. */
export function bookingEmailData(b: Booking, s: Settings, origin: string): BookingEmailData {
  return {
    ref: b.ref, locale: b.locale, clientName: b.clientName, clientEmail: b.clientEmail,
    clientPhone: b.clientPhone, address: b.address, city: b.city, postalCode: b.postalCode,
    notes: b.notes, items: b.items,
    startsAt: b.startsAt, durationMinutes: b.durationMinutes, setupMinutes: b.setupMinutes, estimateCents: b.estimateCents,
    currency: b.currency, firstHourFree: b.firstHourFree, timezone: s.timezone,
    travelFeeCents: b.travelFeeCents, travelZone: b.travelZone,
    ironingBoard: b.subscriptionId ? null : b.ironingBoard,
    manageUrl: `${origin}/${b.locale}/reservation/${b.manageToken}`,
    siteUrl: origin, businessPhone: PHONE,
    businessEmail: contactEmail(),
    /* Le courriel ne parle de l'invitation que si elle est réellement partie. */
    invited: Boolean(b.googleEventId),
    callFirst: awaitingCall(b),
    /* Seule la notification de l'artisan s'en sert ; le gabarit du client
       ignore ce champ. */
    origin: {
      heardFromLabel: heardFromText(b.origin),
      source: b.origin.source,
      campaign: b.origin.campaign,
      firstSeenAt: b.origin.firstSeenAt,
      visits: b.origin.visits,
    },
  };
}

/** Renvoie vrai quand la confirmation du client est effectivement partie. */
async function sendBookingEmails(b: Booking, s: Settings, origin: string): Promise<boolean> {
  /* Un courriel qui ne part pas doit laisser une trace lisible : sans le
     motif, on ne sait pas s'il faut reconnecter un compte ou corriger une
     adresse. Le journal le garde, /api/health le résume. */
  let at: string | null = null;
  try {
    at = await ownerAccessToken();
  } catch (e) {
    const detail = e instanceof GoogleError
      ? `${e.op} — HTTP ${e.status} · ${e.body.slice(0, 300)}`
      : String((e as Error).message).slice(0, 300);
    await logEvent("email_skipped", { ref: b.ref, reason: "token_refused", detail });
    return false;
  }
  if (!at) {
    await logEvent("email_skipped", { ref: b.ref, reason: "no_refresh_token" });
    return false;
  }
  const d = bookingEmailData(b, s, origin);
  const fromName = s.businessName || "NIVEX";

  const client = clientConfirmation(d);
  const owner = ownerNotification(d);

  /* Deux destinataires, deux envois distincts : la boîte de la maison doit
     recevoir sa fiche de mission même si l'adresse du client rebondit. */
  const [toClient, toOwner] = await Promise.allSettled([
    sendGmail(at, { to: b.clientEmail, toName: b.clientName, subject: client.subject, html: client.html, text: client.text, fromName, replyTo: contactEmail() }),
    sendGmail(at, { to: REQUEST_INBOX, subject: owner.subject, html: owner.html, text: owner.text, fromName, replyTo: b.clientEmail }),
  ]);

  if (toOwner.status === "rejected") {
    await logEvent("owner_email_failed", { ref: b.ref, error: String(toOwner.reason).slice(0, 400) });
  }

  const ok = toClient.status === "fulfilled";
  if (ok) {
    await sql()`UPDATE nivex_bookings SET email_sent = true WHERE id = ${b.id}`.catch(() => {});
    await noteClientEmail([{ id: b.id, for: b.startsAt }], "confirmation");
  } else await logEvent("email_failed", { ref: b.ref, error: String((toClient as PromiseRejectedResult).reason).slice(0, 400) });
  return ok;
}

/**
 * Rattrapage d'un rendez-vous resté muet.
 *
 * Quand le lien avec Google se rompt, la réservation s'écrit quand même
 * mais ni l'agenda ni les courriels ne suivent. Une fois le compte
 * rebranché, ceci répare l'un et l'autre — sans jamais recréer un
 * événement qui existe déjà.
 */
export async function resendBooking(b: Booking, host?: string | null): Promise<{
  emailSent: boolean; calendarAdded: boolean; error: string | null;
}> {
  /* Une visite d'abonnement appartient à une série : la rattraper seule
     créerait un second événement à côté de son occurrence. On rattrape la
     série entière. */
  if (b.subscriptionId) {
    const { resendSubscription } = await import("./subscriptions");
    return resendSubscription(b.subscriptionId, host);
  }
  const settings = await getSettingsStrict();
  const origin = siteOrigin(host);

  let at: string | null = null;
  try {
    at = await ownerAccessToken();
  } catch (e) {
    return { emailSent: false, calendarAdded: false, error: describeGoogle(e) };
  }
  if (!at) return { emailSent: false, calendarAdded: false, error: "Aucun compte Google branché." };

  let calendarAdded = Boolean(b.googleEventId);
  if (!b.googleEventId && b.status !== "cancelled") {
    try {
      const ev = await createEvent(at, {
        calendarId: settings.calendarId,
        ...calendarEvent(b, origin, settings.timezone),
        timeZone: settings.timezone,
        ...(awaitingCall(b) ? {} : { attendeeEmail: b.clientEmail, attendeeName: b.clientName }),
      });
      await sql()`UPDATE nivex_bookings SET google_event_id = ${ev.id} WHERE id = ${b.id}`;
      b.googleEventId = ev.id;
      calendarAdded = true;
    } catch (e) {
      await logEvent("calendar_backfill_failed", { ref: b.ref, error: describeGoogle(e).slice(0, 400) });
    }
  }

  /* Le courriel ne repart que s'il n'est jamais parti : réparer l'agenda ne
     doit pas valoir au client une seconde confirmation, ni à la maison une
     seconde fiche de mission. L'invitation, elle, part avec l'événement. */
  const emailSent = b.emailSent || await sendBookingEmails(b, settings, origin).catch(() => false);
  await logEvent("booking_resent", { ref: b.ref, emailSent, calendarAdded });

  return {
    emailSent, calendarAdded,
    error: !emailSent
      ? "Le courriel n'est toujours pas parti. Vérifiez la connexion Google."
      : !calendarAdded && b.status !== "cancelled"
        ? "L'inscription à l'agenda a de nouveau échoué."
        : null,
  };
}

function describeGoogle(e: unknown): string {
  if (e instanceof GoogleError) return `${e.op} — HTTP ${e.status} · ${e.body.slice(0, 300)}`;
  return String((e as Error)?.message ?? e).slice(0, 300);
}

async function isFirstBooking(email: string): Promise<boolean> {
  /* Un rendez-vous de plus de trois ans est anonymisé (retention.ts) : de son
     courriel ne reste qu'une empreinte, qui suffit à n'offrir l'heure qu'une fois. */
  const { erasedEmail } = await import("./retention");
  const rows = (await sql()`
    SELECT 1 FROM nivex_bookings
    WHERE lower(client_email) IN (${email.toLowerCase()}, ${erasedEmail(email)}) AND status <> 'cancelled'
    LIMIT 1`) as Row[];
  return rows.length === 0;
}

/* ============================ Lecture ============================ */

export async function findById(id: string): Promise<Booking | null> {
  await ensureSchema();
  const rows = (await sql()`SELECT * FROM nivex_bookings WHERE id = ${id} LIMIT 1`) as Row[];
  return rows[0] ? hydrate(rows[0]) : null;
}

export async function findByManageToken(t: string): Promise<Booking | null> {
  await ensureSchema();
  const rows = (await sql()`SELECT * FROM nivex_bookings WHERE manage_token = ${t} LIMIT 1`) as Row[];
  return rows[0] ? hydrate(rows[0]) : null;
}

export async function listBookings(opts: { scope?: "upcoming" | "past" | "all"; limit?: number } = {}): Promise<Booking[]> {
  await ensureSchema();
  const limit = Math.min(opts.limit ?? 200, 500);
  const now = new Date().toISOString();
  let rows: Row[];
  if (opts.scope === "past") {
    rows = (await sql()`SELECT * FROM nivex_bookings WHERE starts_at < ${now} ORDER BY starts_at DESC LIMIT ${limit}`) as Row[];
  } else if (opts.scope === "all") {
    rows = (await sql()`SELECT * FROM nivex_bookings ORDER BY starts_at DESC LIMIT ${limit}`) as Row[];
  } else {
    /* Une série d'abonnement pose six mois de visites d'un coup : quatre
       abonnés suffiraient à remplir la liste. Elle montre donc les trois
       prochaines semaines de chacun ; l'onglet Abonnés montre le reste. */
    rows = (await sql()`
      SELECT * FROM nivex_bookings
      WHERE starts_at >= ${now}
        AND (subscription_id IS NULL OR starts_at < now() + interval '21 days')
      ORDER BY starts_at ASC LIMIT ${limit}`) as Row[];
  }
  return rows.map(hydrate);
}

/**
 * Les chiffres du tableau de bord.
 *
 * Le mois est celui de Montréal, et il est borné des deux côtés : le
 * serveur vit en UTC, et une séance du 31 au soir y tombait déjà le mois
 * suivant — sans borne haute, « ce mois-ci » comptait en plus tous les mois
 * à venir, six mois de visites d'abonnés compris. Les bornes se calculent à
 * l'heure murale puis se reconvertissent : ajouter un mois à un instant le
 * ferait en UTC. « À venir » suit la règle de la liste voisine (trois
 * semaines de visites d'abonnés), et un client n'est « servi » qu'une fois
 * sa séance passée.
 */
export async function stats(tz = "America/Toronto") {
  await ensureSchema();
  const now = new Date().toISOString();
  const rows = (await sql()`
    WITH m AS (
      SELECT date_trunc('month', now() AT TIME ZONE ${tz}) AT TIME ZONE ${tz}                     AS m0,
             (date_trunc('month', now() AT TIME ZONE ${tz}) + interval '1 month') AT TIME ZONE ${tz} AS m1
    )
    SELECT
      count(*) FILTER (WHERE status = 'confirmed' AND starts_at >= ${now}
        AND (subscription_id IS NULL OR starts_at < now() + interval '21 days'))                   AS upcoming,
      count(*) FILTER (WHERE status = 'confirmed' AND starts_at >= m.m0 AND starts_at < m.m1)      AS this_month,
      count(*) FILTER (WHERE status = 'cancelled')                                                 AS cancelled,
      count(*)                                                                                     AS total,
      /* Les frais de route comptent : c'est de l'argent encaissé. Une visite
         d'abonné en porte zéro, ses frais sont dans le cycle payé. */
      coalesce(sum(estimate_cents + travel_fee_cents) FILTER (
        WHERE status <> 'cancelled' AND starts_at >= m.m0 AND starts_at < m.m1), 0)               AS month_cents,
      count(DISTINCT lower(client_email)) FILTER (
        WHERE status <> 'cancelled' AND starts_at < ${now})                                        AS clients
    FROM nivex_bookings, m`) as Row[];
  const r = rows[0] ?? {};

  /* Une visite d'abonnement vaut zéro en base : le cycle se paie d'un coup,
     à sa première visite. Les revenus du mois comptent donc les cycles
     encaissés ce mois-ci, à la date où l'artisan a noté le paiement, au
     montant noté ce jour-là : des frais changés depuis ne réécrivent pas un
     cycle déjà réglé. Un paiement d'avant `paid_amounts` se lit au montant
     courant, faute de mieux. */
  const paid = (await sql()`
    WITH m AS (
      SELECT date_trunc('month', now() AT TIME ZONE ${tz}) AT TIME ZONE ${tz}                     AS m0,
             (date_trunc('month', now() AT TIME ZONE ${tz}) + interval '1 month') AT TIME ZONE ${tz} AS m1
    )
    SELECT coalesce(sum(coalesce((s.paid_amounts->>p.key)::int,
                                 s.cycle_cents + s.travel_fee_cents * s.visits_per_cycle)), 0) AS cents
    FROM nivex_subscriptions s, jsonb_each_text(s.paid_cycles) p, m
    WHERE p.value::timestamptz >= m.m0 AND p.value::timestamptz < m.m1`.catch(() => [{ cents: 0 }])) as Row[];

  return {
    upcoming: Number(r.upcoming ?? 0), thisMonth: Number(r.this_month ?? 0),
    cancelled: Number(r.cancelled ?? 0), total: Number(r.total ?? 0),
    monthCents: Number(r.month_cents ?? 0) + Number(paid[0]?.cents ?? 0), clients: Number(r.clients ?? 0),
  };
}

/**
 * D'où viennent les clients : une ligne par séance ponctuelle prise en ligne,
 * séances annulées exclues, et une par abonnement pris en ligne. La
 * provenance d'un abonnement est écrite sur la visite posée la première ;
 * on cherche donc la visite qui la porte, et non la plus proche par la
 * date — une première visite déplacée après la deuxième faisait passer
 * l'abonnement en « Direct ». Les abonnés entrés à la main par l'artisan ne
 * sont pas des arrivées du site.
 */
export async function bookingSources(): Promise<{ createdAt: Date; group: SourceGroup }[]> {
  await ensureSchema();
  const rows = (await sql()`
    SELECT b.created_at, b.heard_from, b.referral, b.utm_source, b.referrer
    FROM nivex_bookings b
    WHERE b.subscription_id IS NULL AND b.status <> 'cancelled'
    UNION ALL
    SELECT s.created_at, f.heard_from, f.referral, f.utm_source, f.referrer
    FROM nivex_subscriptions s
    LEFT JOIN LATERAL (
      SELECT x.heard_from, x.referral, x.utm_source, x.referrer
      FROM nivex_bookings x
      WHERE x.subscription_id = s.id
      ORDER BY (x.heard_from IS NULL AND x.referral IS NULL AND x.utm_source IS NULL AND x.referrer IS NULL),
               x.series_no, x.starts_at
      LIMIT 1
    ) f ON true
    WHERE s.created_by = 'client'`) as Row[];
  return rows.map((r) => ({
    createdAt: new Date(r.created_at as string),
    group: bookingGroup({
      heardFrom: isStoredHeardFrom(r.heard_from) ? r.heard_from : null,
      referral: (r.referral as string) ?? null,
      source: (r.utm_source as string) ?? null,
      referrer: (r.referrer as string) ?? null,
    }),
  }));
}

/* ============================ Annulation ============================ */

/**
 * Annule une séance. Le client qui annule lui-même reçoit toujours son avis.
 * L'artisan choisit (« Avertir le client », décochée par défaut depuis le
 * 27 novembre 2026) : sans elle, ni courriel ni texto au client, et un avis à
 * la boîte de la maison ; l'avis d'annulation part plus tard, d'un clic
 * (`sendClientConfirmation`).
 */
export async function cancelBooking(b: Booking, by: "client" | "owner", opts: { notify?: boolean } = {}): Promise<void> {
  const notify = by === "client" || opts.notify !== false;
  /* Une visite d'abonnement ne s'annule pas comme une séance : elle sort du
     compte du cycle, une visite la remplace en fin de série, et l'agenda
     perd une occurrence plutôt qu'un événement. */
  if (b.subscriptionId) {
    const { cancelVisit } = await import("./subscriptions");
    await cancelVisit(b, by, null, { notify });
    return;
  }
  const settings = await getSettingsStrict();
  await ensureSchema();
  /* Une seule annulation par séance : deux clics, ou le client et l'artisan
     à la même seconde, ne doivent pas envoyer deux fois chaque avis. Seul
     celui dont la mise à jour prend la ligne va plus loin. */
  const claimed = (await sql()`
    UPDATE nivex_bookings SET status = 'cancelled', cancelled_at = now()
    WHERE id = ${b.id} AND status <> 'cancelled'
    RETURNING id`) as Row[];
  if (claimed.length === 0) return;
  await withdrawSoonText(b).catch(() => false);

  const at = await ownerAccessToken().catch(() => null);
  const origin = siteOrigin();

  /* Au mieux, quelle que soit l'erreur : l'annulation est déjà écrite, et
     une coupure réseau vers Google ne doit priver personne de l'avis qui
     suit — ni le client de sa confirmation, ni l'artisan de son texto. */
  if (at && b.googleEventId) {
    await deleteEvent(at, settings.calendarId, b.googleEventId)
      .catch((e) => logEvent("calendar_delete_failed", { ref: b.ref, error: describeGoogle(e) }));
  }

  if (at) {
    const d = bookingEmailData(b, settings, origin);
    const fromName = settings.businessName || "NIVEX";
    const cc = clientCancellation(d);
    const on = by === "client" ? ownerNotification(d, true) : notify ? null : ownerQuietChange({
      clientName: b.clientName, what: "séance annulée", siteUrl: origin, businessEmail: d.businessEmail,
      lines: [`Séance de ${b.clientName} du ${formatDateTime(b.startsAt, settings.timezone, "fr")} annulée, sans avertir le client.`],
    });
    await Promise.allSettled([
      // Le client, sauf si l'artisan a décoché « Avertir le client ».
      notify
        ? sendGmail(at, {
            to: b.clientEmail, toName: b.clientName, subject: cc.subject,
            html: cc.html, text: cc.text, fromName, replyTo: contactEmail(),
          }).then(() => noteClientEmail([{ id: b.id, for: null }], "cancelled"))
        : Promise.resolve(null),
      // L'artisan, quand l'annulation vient du client, ou qu'il l'a faite sans
      // avertir le client — à la boîte de la maison, comme tous les avis
      // internes.
      on
        ? sendGmail(at, { to: REQUEST_INBOX, subject: on.subject, html: on.html, text: on.text, fromName, replyTo: b.clientEmail })
        : Promise.resolve(null),
    ]);
  }

  /* Celui qui n'a pas annulé l'apprend aussi par texto, sauf un client que
     l'artisan a choisi de ne pas avertir. */
  if (by === "owner") {
    if (notify) await sendSms(b.clientPhone, SMS.bookingCancelled(b.locale, smsWhen(b.startsAt, settings.timezone, b.locale)), b.ref);
  } else {
    await sendSms(ownerSmsNumber(), SMS.owner.cancelled(b.clientName, smsWhen(b.startsAt, settings.timezone, "fr")), b.ref);
  }

  await logEvent("booking_cancelled", { ref: b.ref, by, notify });
}

/**
 * « Envoyer la confirmation au client » (onglets Rendez-vous et Abonnés) : un
 * seul courriel, avec l'horaire tel qu'il est maintenant, sans texto. Une
 * séance reçoit sa confirmation, ou son avis d'annulation ; une visite
 * d'abonné, l'horaire à jour de son abonnement (`sendSubscriptionUpdate`).
 * Rien d'autre ne bouge : ni l'agenda, ni la fiche de l'artisan.
 */
export async function sendClientConfirmation(b: Booking, host?: string | null): Promise<{ ok: boolean; error: string | null }> {
  if (b.subscriptionId) {
    const { sendSubscriptionUpdate } = await import("./subscriptions");
    return sendSubscriptionUpdate(b.subscriptionId, host);
  }
  const settings = await getSettingsStrict();
  let at: string | null = null;
  try {
    at = await ownerAccessToken();
  } catch (e) {
    return { ok: false, error: describeGoogle(e) };
  }
  if (!at) return { ok: false, error: "Aucun compte Google branché." };

  const cancelled = b.status === "cancelled";
  const d = bookingEmailData(b, settings, siteOrigin(host));
  const m = cancelled ? clientCancellation(d) : clientConfirmation(d);
  try {
    await sendGmail(at, {
      to: b.clientEmail, toName: b.clientName, subject: m.subject, html: m.html, text: m.text,
      fromName: settings.businessName || "NIVEX", replyTo: contactEmail(),
    });
  } catch (e) {
    await logEvent("email_failed", { ref: b.ref, error: describeGoogle(e).slice(0, 400) });
    return { ok: false, error: "Le courriel n'est pas parti. Vérifiez la connexion Google." };
  }
  if (!cancelled) await sql()`UPDATE nivex_bookings SET email_sent = true WHERE id = ${b.id}`.catch(() => {});
  await noteClientEmail([{ id: b.id, for: cancelled ? null : b.startsAt }], cancelled ? "cancelled" : "confirmation");
  await logEvent("client_confirmation_sent", { ref: b.ref, cancelled });
  return { ok: true, error: null };
}

/**
 * « Client appelé, séance confirmée » (onglet Rendez-vous, 30 décembre
 * 2026) : une séance prise en zone C attend l'appel de l'artisan ; une fois
 * le client joint, ce geste pose la confirmation et l'envoie, comme à une
 * séance ordinaire — courriel, texto, invitation à l'agenda. Le geste ne
 * vaut qu'une fois : la note se pose dans la même instruction que le
 * contrôle, si bien qu'un second clic n'envoie rien. Si l'artisan refuse la
 * séance, il l'annule comme d'habitude. Une visite d'abonné se confirme avec
 * son abonnement.
 */
export async function confirmCall(b: Booking, host?: string | null): Promise<{ ok: boolean; already: boolean; emailSent: boolean; error: string | null }> {
  if (b.subscriptionId) {
    const { confirmSubscriptionCall } = await import("./subscriptions");
    return confirmSubscriptionCall(b.subscriptionId, host);
  }
  const rows = (await sql()`
    UPDATE nivex_bookings SET call_confirmed_at = now()
    WHERE id = ${b.id} AND call_first AND call_confirmed_at IS NULL AND status = 'confirmed'
    RETURNING *`) as Row[];
  if (!rows[0]) return { ok: true, already: true, emailSent: false, error: null };
  const booking = hydrate(rows[0]);
  const settings = await getSettingsStrict();
  const origin = siteOrigin(host);
  const tz = settings.timezone, l = booking.locale;

  let at: string | null = null;
  try { at = await ownerAccessToken(); } catch { at = null; }
  let emailSent = false;
  let error: string | null = null;
  if (at) {
    if (booking.googleEventId) {
      await inviteToEvent(at, settings.calendarId, booking.googleEventId, booking.clientEmail, booking.clientName)
        .catch((e) => logEvent("calendar_invite_failed", { ref: booking.ref, error: describeGoogle(e).slice(0, 400) }));
    }
    const m = clientConfirmation(bookingEmailData(booking, settings, origin));
    try {
      await sendGmail(at, {
        to: booking.clientEmail, toName: booking.clientName, subject: m.subject, html: m.html, text: m.text,
        fromName: settings.businessName || "NIVEX", replyTo: contactEmail(),
      });
      emailSent = true;
      await sql()`UPDATE nivex_bookings SET email_sent = true WHERE id = ${booking.id}`.catch(() => {});
      await noteClientEmail([{ id: booking.id, for: booking.startsAt }], "confirmation");
    } catch (e) {
      await logEvent("email_failed", { ref: booking.ref, error: describeGoogle(e).slice(0, 400) });
      error = "La séance est confirmée, mais le courriel n'est pas parti. Vérifiez la connexion Google, puis « Envoyer la confirmation au client ».";
    }
  } else {
    error = "La séance est confirmée, mais aucun compte Google n'est branché : le courriel n'est pas parti.";
  }
  await sendSms(booking.clientPhone, SMS.bookingConfirmed(l, smsDay(booking.startsAt, tz, l),
    smsTime(booking.startsAt, tz, l), smsTime(booking.endsAt, tz, l)), booking.ref);
  await logEvent("booking_call_confirmed", { ref: booking.ref, email: emailSent });
  return { ok: true, already: false, emailSent, error };
}

/**
 * Le client peut-il encore annuler lui-même ?
 *
 * Deux règles : une séance ponctuelle jusqu'à `CANCEL_WINDOW_HOURS` avant,
 * une visite d'abonnement jusqu'à 23 h 59 la veille, à l'heure de Montréal.
 */
export function canSelfCancel(b: Booking, tz = "America/Toronto"): boolean {
  if (b.status !== "confirmed") return false;
  if (b.subscriptionId) return !b.doneAt && canSubscriberChange(b.startsAt, tz);
  return b.startsAt.getTime() - Date.now() > CANCEL_WINDOW_HOURS * 3600_000;
}

export { formatDateTime };
