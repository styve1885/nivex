import { z } from "zod";
import { ensureSchema, logEvent, sql } from "./db";
import { getSettings, type Settings } from "./settings";
import { deleteEvent, moveEvent, ownerAccessToken, sendGmail, withRetry } from "./google";
import { proSessionEmail, type ProChange, type ProEmailData, type ProEmailKind } from "./email";
import { sendSms, smsDay, smsTime, SMS } from "./sms";
import { contactEmail, EARLY_ARRIVAL_MINUTES, PHONE, PRO_RATES, proTravelOf, REQUEST_INBOX } from "./brand";
import { addDaysToKey, dateKey, fromWall, parseDateKey, parseHM, toWall } from "./time";
import { overlaps, pickupLegs, withSetup, type Interval } from "./availability";
import { hoursText, proBehind, type ProRateKind } from "./pro-shared";
import { cleanPieces, type Pieces } from "./invoice-shared";

/**
 * NIVEX Pro en atelier (1er décembre 2026) : les fiches des nettoyeurs et les
 * séances que l'artisan fait dans leurs ateliers, inscrites par lui depuis
 * l'onglet Entreprises de l'admin, comme une réservation à domicile.
 *
 * - Deux tables à part (`nivex_pro_clients`, `nivex_pro_sessions`) : rien de
 *   ce qui lit les rendez-vous à domicile ne les voit. Le moteur de créneaux
 *   les lit seul (`proRows`, lib/availability.ts), et ferme ces heures aux
 *   réservations en ligne, une heure de route comprise avant et après
 *   (`PRO_TRAVEL_MINUTES`).
 * - Une séance se place n'importe quel jour, à n'importe quelle heure : ni
 *   l'horaire d'ouverture ni la grille des créneaux ne la touchent. Elle est
 *   refusée si elle chevauche un rendez-vous à domicile ou une autre séance
 *   entreprise ; un rendez-vous à domicile à moins d'une heure de route
 *   l'arrête d'un avertissement, que l'artisan peut passer (`force`).
 * - « Répéter chaque semaine » pose une série : le même jour de la semaine,
 *   aux mêmes heures, jusqu'à la date choisie (un an au plus).
 * - Chaque séance a son événement dans l'agenda Google, en graphite, sans
 *   invité. Un agenda injoignable ne bloque rien : la séance est en base, elle
 *   bloque déjà les créneaux, et la tâche du matin remet l'agenda à jour.
 * - « Avertir le client » : un seul courriel au contact pour tout le geste,
 *   série comprise, en copie cachée à contact@nivexrepassage.ca et à la boîte
 *   de la maison. Chaque séance note le dernier courriel de son contact, d'où
 *   « le contact n'a pas l'horaire actuel » (`proBehind`).
 * - Le rappel de la veille, par courriel et par texto, part avec la tâche du
 *   matin quand la fiche le demande (case cochée par défaut).
 */

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const HM = /^([01]\d|2[0-3]):[0-5]\d$/;
/* La copie de chaque courriel au contact : l'adresse de la maison, que
   l'artisan a demandée, et la boîte où arrivent tous les avis du site — un
   courriel que Gmail s'envoie à lui-même par un renvoi peut ne jamais
   paraître dans la boîte de réception. */
const COPY = [contactEmail(), REQUEST_INBOX].join(", ");
const GRAPHITE = "8";
const MAX_SERIES = 53;
const MIN_MINUTES = 30;
const MAX_MINUTES = 16 * 60;

export class ProSessionError extends Error {
  constructor(public code: string, public details: string[] = []) { super(code); this.name = "ProSessionError"; }
}

/* ============================ Les fiches ============================ */

export type ProClient = {
  id: string;
  business: string;
  address: string;
  contactName: string;
  phone: string;
  email: string;
  rateKind: ProRateKind;
  rateCents: number;
  notes: string | null;
  locale: "fr" | "en";
  reminders: boolean;
  createdAt: Date;
};

export const ClientInput = z.object({
  business: z.string().trim().min(2).max(160),
  address: z.string().trim().min(5).max(300),
  contactName: z.string().trim().min(2).max(120),
  phone: z.string().trim().max(40).refine((v) => v.replace(/\D/g, "").length >= 10, "phone"),
  email: z.string().trim().toLowerCase().email().max(160),
  rateKind: z.enum(["ponctuel", "contrat", "autre"]),
  /* Lu seulement pour « Autre montant » : les deux autres suivent le texte de l'artisan. */
  rateCents: z.number().int().min(100).max(100_000).optional(),
  notes: z.string().trim().max(2000).optional().nullable(),
  locale: z.enum(["fr", "en"]).default("fr"),
  reminders: z.boolean().default(true),
});
export type ClientInputType = z.infer<typeof ClientInput>;

/** Le tarif d'une fiche : celui du texte de l'artisan, ou le montant convenu. */
export function rateFor(kind: ProRateKind, cents?: number): number {
  if (kind === "autre") {
    if (!cents) throw new ProSessionError("rate");
    return cents;
  }
  return PRO_RATES[kind];
}

type Row = Record<string, unknown>;
const date = (v: unknown) => (v ? new Date(v as string) : null);

function hydrateClient(r: Row): ProClient {
  return {
    id: String(r.id), business: String(r.business), address: String(r.address),
    contactName: String(r.contact_name), phone: String(r.phone), email: String(r.email),
    rateKind: (["ponctuel", "contrat", "autre"].includes(String(r.rate_kind)) ? r.rate_kind : "autre") as ProRateKind,
    rateCents: Number(r.rate_cents), notes: (r.notes as string) ?? null,
    locale: r.locale === "en" ? "en" : "fr", reminders: r.reminders !== false,
    createdAt: new Date(r.created_at as string),
  };
}

export async function listProClients(): Promise<ProClient[]> {
  await ensureSchema();
  const rows = (await sql()`SELECT * FROM nivex_pro_clients ORDER BY lower(business)`) as Row[];
  return rows.map(hydrateClient);
}

export async function findProClient(id: string): Promise<ProClient | null> {
  await ensureSchema();
  const rows = (await sql()`SELECT * FROM nivex_pro_clients WHERE id = ${id}`) as Row[];
  return rows[0] ? hydrateClient(rows[0]) : null;
}

export async function saveProClient(input: ClientInputType, id?: string): Promise<ProClient> {
  await ensureSchema();
  const rate = rateFor(input.rateKind, input.rateCents);
  const notes = input.notes?.trim() || null;
  const rows = (id
    ? await sql()`
        UPDATE nivex_pro_clients SET
          business = ${input.business}, address = ${input.address}, contact_name = ${input.contactName},
          phone = ${input.phone}, email = ${input.email}, rate_kind = ${input.rateKind}, rate_cents = ${rate},
          notes = ${notes}, locale = ${input.locale}, reminders = ${input.reminders}, updated_at = now()
        WHERE id = ${id} RETURNING *`
    : await sql()`
        INSERT INTO nivex_pro_clients (business, address, contact_name, phone, email, rate_kind, rate_cents, notes, locale, reminders)
        VALUES (${input.business}, ${input.address}, ${input.contactName}, ${input.phone}, ${input.email},
          ${input.rateKind}, ${rate}, ${notes}, ${input.locale}, ${input.reminders})
        RETURNING *`) as Row[];
  if (!rows[0]) throw new ProSessionError("not_found");
  return hydrateClient(rows[0]);
}

/**
 * Supprime une fiche et ses séances. Refusé tant qu'une séance à venir est
 * confirmée : son annulation retire d'abord l'événement de l'agenda et, si
 * l'artisan le veut, prévient le contact.
 */
export async function deleteProClient(id: string): Promise<void> {
  await ensureSchema();
  const upcoming = (await sql()`
    SELECT 1 FROM nivex_pro_sessions
    WHERE client_id = ${id} AND status = 'confirmed' AND ends_at > now() LIMIT 1`) as Row[];
  if (upcoming.length > 0) throw new ProSessionError("has_upcoming");
  await sql()`DELETE FROM nivex_pro_clients WHERE id = ${id}`;
}

/* ============================ Les séances ============================ */

export type ProSession = {
  id: string;
  clientId: string;
  seriesId: string | null;
  status: "confirmed" | "cancelled";
  startsAt: Date;
  endsAt: Date;
  rateCents: number;
  notes: string | null;
  actualStart: Date | null;
  actualEnd: Date | null;
  googleEventId: string | null;
  calendarOk: boolean;
  clientEmailedAt: Date | null;
  clientEmailKind: string | null;
  clientEmailedFor: Date | null;
  clientEmailedEnd: Date | null;
  reminderSentAt: Date | null;
  smsRemindedAt: Date | null;
  /** Les pièces repassées, par catégorie, inscrites avec les heures réelles. */
  pieces: Pieces | null;
  createdAt: Date;
};

function hydrateSession(r: Row): ProSession {
  return {
    id: String(r.id), clientId: String(r.client_id), seriesId: (r.series_id as string) ?? null,
    status: r.status === "cancelled" ? "cancelled" : "confirmed",
    startsAt: new Date(r.starts_at as string), endsAt: new Date(r.ends_at as string),
    rateCents: Number(r.rate_cents), notes: (r.notes as string) ?? null,
    actualStart: date(r.actual_start), actualEnd: date(r.actual_end),
    googleEventId: (r.google_event_id as string) ?? null, calendarOk: r.calendar_ok === true,
    clientEmailedAt: date(r.client_emailed_at), clientEmailKind: (r.client_email_kind as string) ?? null,
    clientEmailedFor: date(r.client_emailed_for), clientEmailedEnd: date(r.client_emailed_end),
    reminderSentAt: date(r.reminder_sent_at), smsRemindedAt: date(r.sms_reminded_at),
    pieces: cleanPieces(r.pieces),
    createdAt: new Date(r.created_at as string),
  };
}

/** Toutes les séances, de la plus ancienne à la plus récente ; d'une seule entreprise si on la nomme. */
export async function listProSessions(clientId?: string): Promise<ProSession[]> {
  await ensureSchema();
  const rows = (clientId
    ? await sql()`SELECT * FROM nivex_pro_sessions WHERE client_id = ${clientId} ORDER BY starts_at`
    : await sql()`SELECT * FROM nivex_pro_sessions ORDER BY starts_at LIMIT 5000`) as Row[];
  return rows.map(hydrateSession);
}

export async function findProSession(id: string): Promise<ProSession | null> {
  await ensureSchema();
  const rows = (await sql()`SELECT * FROM nivex_pro_sessions WHERE id = ${id}`) as Row[];
  return rows[0] ? hydrateSession(rows[0]) : null;
}

/** Une heure murale d'un jour donné, à l'heure de la maison. */
function at(key: string, hm: string, tz: string): Date {
  const m = parseHM(hm);
  return fromWall({ ...parseDateKey(key), hour: Math.floor(m / 60), minute: m % 60 }, tz);
}

/**
 * Le début et la fin d'une séance, un jour donné. La fin tombe le même jour,
 * après le début : une séance de nuit, qui passerait minuit, n'est pas
 * prévue. Entre trente minutes et seize heures.
 */
export function sessionTimes(key: string, start: string, end: string, tz: string): { startsAt: Date; endsAt: Date } {
  if (!DATE.test(key) || !HM.test(start) || !HM.test(end)) throw new ProSessionError("invalid");
  const startsAt = at(key, start, tz), endsAt = at(key, end, tz);
  const minutes = (endsAt.getTime() - startsAt.getTime()) / 60_000;
  if (!(minutes >= MIN_MINUTES)) throw new ProSessionError("too_short");
  if (minutes > MAX_MINUTES) throw new ProSessionError("too_long");
  return { startsAt, endsAt };
}

/** Les dates d'une série : le premier jour, puis chaque semaine jusqu'au dernier, compris. */
export function weeklyKeys(first: string, until?: string | null): string[] {
  if (!DATE.test(first)) throw new ProSessionError("invalid");
  if (!until) return [first];
  if (!DATE.test(until)) throw new ProSessionError("invalid");
  if (until < first) throw new ProSessionError("until_before");
  const keys: string[] = [];
  for (let k = first; k <= until; k = addDaysToKey(k, 7)) {
    keys.push(k);
    if (keys.length > MAX_SERIES) throw new ProSessionError("too_many");
  }
  return keys;
}

/* ============================ Les conflits ============================ */

/** « mar. 8 déc., 18 h 15 – 22 h 15 », pour l'artisan. */
function adminSpan(a: Date | number, b: Date | number, tz: string): string {
  const day = new Intl.DateTimeFormat("fr-CA", { timeZone: tz, weekday: "short", day: "numeric", month: "short" }).format(a);
  const hm = (d: Date | number) => {
    const w = toWall(new Date(d), tz);
    return w.minute ? `${w.hour} h ${String(w.minute).padStart(2, "0")}` : `${w.hour} h`;
  };
  return `${day}, ${hm(a)} – ${hm(b)}`;
}

/**
 * Ce qui gêne des séances qu'on place : `conflicts` les refuse (un rendez-vous
 * à domicile ou une autre séance entreprise qui les chevauche), `warnings`
 * demande l'accord de l'artisan (un rendez-vous à domicile à moins d'une heure
 * de route). `exclude` : les séances qu'on déplace, qui ne se gênent pas
 * elles-mêmes. Les séances passées ne se vérifient pas : on les inscrit
 * après coup, pour le suivi des heures.
 */
export async function proConflicts(
  slots: Interval[], tz: string, exclude: string[] = [], now = new Date(), travelMinutes?: number,
): Promise<{ conflicts: string[]; warnings: string[] }> {
  const future = slots.filter((s) => s.end > now.getTime());
  if (future.length === 0) return { conflicts: [], warnings: [] };
  const travel = proTravelOf(travelMinutes);
  const margin = travel * 60_000;
  const from = new Date(Math.min(...future.map((s) => s.start)) - margin - EARLY_ARRIVAL_MINUTES * 60_000).toISOString();
  const to = new Date(Math.max(...future.map((s) => s.end)) + margin + EARLY_ARRIVAL_MINUTES * 60_000).toISOString();
  const none = exclude.length > 0 ? exclude : ["00000000-0000-0000-0000-000000000000"];

  const [home, pro, legs] = await Promise.all([
    sql()`
      SELECT ref, client_name, subscription_id, starts_at, ends_at, setup_minutes FROM nivex_bookings
      WHERE status IN ('confirmed','pending') AND ends_at > ${from} AND starts_at < ${to}` as Promise<Row[]>,
    sql()`
      SELECT s.id, s.starts_at, s.ends_at, c.business FROM nivex_pro_sessions s
      JOIN nivex_pro_clients c ON c.id = s.client_id
      WHERE s.status = 'confirmed' AND s.ends_at > ${from} AND s.starts_at < ${to}
        AND s.id <> ALL(${none}::uuid[])` as Promise<Row[]>,
    pickupLegs(new Date(from), new Date(to)),
  ]);

  const conflicts: string[] = [], warnings: string[] = [];
  for (const slot of future) {
    const mine = adminSpan(slot.start, slot.end, tz);
    for (const r of pro) {
      const o = { start: Date.parse(r.starts_at as string), end: Date.parse(r.ends_at as string) };
      if (overlaps(slot, o)) conflicts.push(`${mine} : chevauche la séance entreprise chez ${r.business}, ${adminSpan(o.start, o.end, tz)}.`);
    }
    /* Une tournée de collecte réservée : l'artisan peut passer outre. */
    for (const l of legs) {
      if (overlaps(slot, l)) {
        warnings.push(`${mine} : chevauche la tournée de ${l.leg === "pickup" ? "collecte" : "livraison"} de ${l.name} (${l.ref}), ${adminSpan(l.start, l.end, tz)}.`);
      }
    }
    for (const r of home) {
      const own = { start: Date.parse(r.starts_at as string), end: Date.parse(r.ends_at as string) };
      const o = withSetup(own, Number(r.setup_minutes ?? EARLY_ARRIVAL_MINUTES) || 0);
      const what = `${r.subscription_id ? "la visite d'abonné" : "la séance"} de ${r.client_name} (${r.ref}), ${adminSpan(own.start, own.end, tz)}`;
      if (overlaps(slot, o)) conflicts.push(`${mine} : chevauche ${what}.`);
      else if (overlaps({ start: slot.start - margin, end: slot.end + margin }, o)) {
        warnings.push(`${mine} : moins ${travel === 60 ? "d'une heure" : `de ${hoursText(travel)}`} de route avec ${what}.`);
      }
    }
  }
  return { conflicts, warnings };
}

/* ============================ L'agenda ============================ */

function eventFor(s: ProSession, c: ProClient, tz: string) {
  const rate = `${(s.rateCents / 100).toLocaleString("fr-CA", { minimumFractionDigits: s.rateCents % 100 ? 2 : 0 })} $ de l'heure`;
  return {
    summary: `NIVEX Pro · ${c.business}`,
    location: c.address,
    description: [
      "Séance NIVEX Pro en atelier, inscrite depuis l'onglet Entreprises.",
      `Contact : ${c.contactName}, ${c.phone}, ${c.email}`,
      `Tarif : ${rate}`,
      ...(s.notes ? [`Notes : ${s.notes}`] : []),
    ].join("\n"),
    start: s.startsAt.toISOString(),
    end: s.endsAt.toISOString(),
    timeZone: tz,
    colorId: GRAPHITE,
  };
}

/**
 * Met l'agenda à l'image de la séance : l'événement à son heure pour une
 * séance confirmée (créé s'il manque, retouché sinon, jamais doublé :
 * `moveEvent`), aucun pour une séance annulée. `calendar_ok` dit si
 * l'agenda a suivi ; faux, la tâche du matin réessaie.
 */
export async function syncProCalendar(s: ProSession, c: ProClient, at: string | null, settings: Settings): Promise<boolean> {
  if (!at) {
    await sql()`UPDATE nivex_pro_sessions SET calendar_ok = false WHERE id = ${s.id}`;
    return false;
  }
  if (s.status === "cancelled") {
    if (!s.googleEventId) {
      await sql()`UPDATE nivex_pro_sessions SET calendar_ok = true WHERE id = ${s.id}`;
      return true;
    }
    try {
      await withRetry(() => deleteEvent(at, settings.calendarId, s.googleEventId!, { notify: false }));
      await sql()`UPDATE nivex_pro_sessions SET google_event_id = NULL, calendar_ok = true WHERE id = ${s.id} AND google_event_id = ${s.googleEventId}`;
      return true;
    } catch (e) {
      await sql()`UPDATE nivex_pro_sessions SET calendar_ok = false WHERE id = ${s.id}`;
      await logEvent("pro_calendar_failed", { error: String((e as Error)?.message ?? e).slice(0, 300) });
      return false;
    }
  }
  const r = await moveEvent(at, settings.calendarId, s.googleEventId, eventFor(s, c, settings.timezone));
  if (r.status === "failed") {
    await sql()`UPDATE nivex_pro_sessions SET calendar_ok = false WHERE id = ${s.id}`;
    await logEvent("pro_calendar_failed", { error: r.error });
    return false;
  }
  await sql()`UPDATE nivex_pro_sessions SET google_event_id = ${r.eventId}, calendar_ok = true WHERE id = ${s.id}`;
  return true;
}

/* ============================ Les courriels ============================ */

/**
 * Ce qui a changé, pour le contact, dans ces séances à venir depuis son
 * dernier courriel : une séance qu'il ignore (ajoutée), d'autres heures
 * (déplacée), une annulation qu'il ignore.
 */
export function proChanges(sessions: ProSession[], now = new Date()): ProChange[] {
  const out: ProChange[] = [];
  for (const s of sessions) {
    if (s.startsAt.getTime() <= now.getTime() || !proBehind(s, now)) continue;
    const known = s.clientEmailedAt && s.clientEmailKind !== "cancelled" && s.clientEmailedFor;
    if (s.status === "cancelled") {
      out.push({ kind: "cancelled", from: s.clientEmailedFor ?? s.startsAt, fromEnd: s.clientEmailedEnd ?? s.endsAt });
    } else if (known) {
      out.push({ kind: "moved", from: s.clientEmailedFor!, fromEnd: s.clientEmailedEnd ?? s.endsAt, to: s.startsAt, toEnd: s.endsAt });
    } else {
      out.push({ kind: "added", to: s.startsAt, toEnd: s.endsAt });
    }
  }
  return out;
}

/**
 * Le courriel qui convient à ces séances : une confirmation quand le contact
 * n'en a jamais rien reçu (ou que rien n'a changé : on la renvoie), l'horaire
 * mis à jour quand il en connaît une version plus ancienne, l'annulation
 * quand il ne reste plus aucune séance à annoncer. `null` : rien à dire.
 */
export function proEmailKind(sessions: ProSession[], now = new Date()): ProEmailKind | null {
  const future = sessions.filter((s) => s.startsAt.getTime() > now.getTime());
  const current = future.filter((s) => s.status === "confirmed");
  const changes = proChanges(future, now);
  if (current.length === 0) return changes.some((c) => c.kind === "cancelled") ? "cancelled" : null;
  if (!future.some((s) => s.clientEmailedAt)) return "confirmed";
  return changes.length > 0 ? "updated" : "confirmed";
}

const NOTED: Record<ProEmailKind, string> = { confirmed: "confirmation", updated: "update", cancelled: "cancelled", reminder: "reminder" };

/** Note sur chaque séance ce que son contact vient de recevoir. */
async function noteEmailed(sessions: ProSession[], kind: ProEmailKind): Promise<void> {
  const stamp = new Date().toISOString();
  for (const s of sessions) {
    if (s.status === "cancelled") {
      await sql()`
        UPDATE nivex_pro_sessions SET client_emailed_at = ${stamp}, client_email_kind = 'cancelled',
          client_emailed_for = NULL, client_emailed_end = NULL
        WHERE id = ${s.id}`;
    } else {
      await sql()`
        UPDATE nivex_pro_sessions SET client_emailed_at = ${stamp}, client_email_kind = ${NOTED[kind]},
          client_emailed_for = ${s.startsAt.toISOString()}, client_emailed_end = ${s.endsAt.toISOString()}
        WHERE id = ${s.id}`;
    }
  }
}

function emailData(c: ProClient, sessions: ProSession[], s: Settings, now: Date): ProEmailData {
  const future = sessions.filter((x) => x.startsAt.getTime() > now.getTime());
  return {
    locale: c.locale, business: c.business, contactName: c.contactName, address: c.address,
    currency: s.currency || "CAD", timezone: s.timezone,
    sessions: future.filter((x) => x.status === "confirmed")
      .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())
      .map((x) => ({ startsAt: x.startsAt, endsAt: x.endsAt, rateCents: x.rateCents })),
    changes: proChanges(future, now).sort((a, b) =>
      ("to" in a ? a.to : a.from).getTime() - ("to" in b ? b.to : b.from).getTime()),
    rateCents: c.rateCents,
    businessPhone: PHONE,
    businessEmail: contactEmail(),
  };
}

/**
 * Le courriel de ces séances au contact, un seul pour toutes, en copie
 * cachée à la maison. Vrai s'il est parti. Seules les séances à venir
 * comptent : une séance inscrite après coup ne s'annonce pas.
 */
export async function sendProSchedule(
  c: ProClient, sessions: ProSession[], at: string | null, settings: Settings, now = new Date(),
): Promise<{ ok: boolean; error?: string; kind?: ProEmailKind }> {
  const kind = proEmailKind(sessions, now);
  if (!kind) return { ok: false, error: "nothing" };
  if (!at) return { ok: false, error: "google" };
  const m = proSessionEmail(emailData(c, sessions, settings, now), kind);
  try {
    await sendGmail(at, {
      to: c.email, toName: c.contactName, subject: m.subject, html: m.html, text: m.text,
      fromName: settings.businessName || "NIVEX", replyTo: contactEmail(), bcc: COPY,
    });
  } catch (e) {
    await logEvent("pro_email_failed", { error: String((e as Error)?.message ?? e).slice(0, 300) });
    return { ok: false, error: "send" };
  }
  await noteEmailed(sessions.filter((s) => s.startsAt.getTime() > now.getTime()), kind);
  await logEvent("pro_email_sent", { kind, sessions: sessions.length });
  return { ok: true, kind };
}

/* ============================ Les gestes de l'artisan ============================ */

export const SessionInput = z.object({
  clientId: z.string().uuid(),
  date: z.string().regex(DATE),
  start: z.string().regex(HM),
  end: z.string().regex(HM),
  rateCents: z.number().int().min(100).max(100_000),
  notes: z.string().trim().max(2000).optional().nullable(),
  /* « Répéter chaque semaine » : la dernière date de la série, comprise. */
  repeatUntil: z.string().regex(DATE).optional().nullable(),
  notify: z.boolean().default(true),
  /* Passer outre l'avertissement d'un rendez-vous à moins d'une heure de route. */
  force: z.boolean().default(false),
});

export type ProResult = {
  ok: boolean;
  error?: string;
  conflicts?: string[];
  warnings?: string[];
  ids?: string[];
  emailed?: boolean | null;
  emailError?: string;
  calendarFailed?: number;
};

async function context() {
  const settings = await getSettings();
  const at = settings.connected ? await ownerAccessToken().catch(() => null) : null;
  return { settings, at };
}

/** Vérifie, puis lève l'erreur que la route rend telle quelle. */
async function guard(slots: Interval[], tz: string, exclude: string[], force: boolean, travelMinutes?: number): Promise<string[]> {
  const { conflicts, warnings } = await proConflicts(slots, tz, exclude, new Date(), travelMinutes);
  if (conflicts.length > 0) throw new ProSessionError("conflict", conflicts);
  if (warnings.length > 0 && !force) throw new ProSessionError("warning", warnings);
  return warnings;
}

/* Une contrainte d'exclusion refuse deux séances entreprises qui se
   chevauchent : une course perdue contre un autre onglet. */
function overlapError(e: unknown): boolean {
  const m = String((e as Error)?.message ?? e);
  return (e as { code?: string })?.code === "23P01" || /no_overlap|exclusion/i.test(m);
}

/**
 * « Nouvelle séance entreprise » : une séance, ou une série chaque semaine
 * jusqu'à la date choisie. Tout ou rien en base ; puis l'agenda, puis, case
 * « Avertir le client » cochée, un seul courriel qui liste toutes les dates.
 */
export async function createProSessions(raw: z.infer<typeof SessionInput>): Promise<ProResult> {
  const input = SessionInput.parse(raw);
  const { settings, at } = await context();
  const tz = settings.timezone;
  const client = await findProClient(input.clientId);
  if (!client) throw new ProSessionError("not_found");

  const keys = weeklyKeys(input.date, input.repeatUntil);
  const times = keys.map((k) => sessionTimes(k, input.start, input.end, tz));
  const warnings = await guard(times.map((t) => ({ start: t.startsAt.getTime(), end: t.endsAt.getTime() })), tz, [], input.force, settings.proTravelMinutes);

  const series = keys.length > 1 ? globalThis.crypto.randomUUID() : null;
  const notes = input.notes?.trim() || null;
  const q = sql();
  let rows: Row[];
  try {
    const results = await q.transaction(times.map((t) => q`
      INSERT INTO nivex_pro_sessions (client_id, series_id, starts_at, ends_at, rate_cents, notes)
      VALUES (${client.id}, ${series}, ${t.startsAt.toISOString()}, ${t.endsAt.toISOString()}, ${input.rateCents}, ${notes})
      RETURNING *`));
    rows = (results as Row[][]).map((r) => r[0]);
  } catch (e) {
    if (overlapError(e)) throw new ProSessionError("conflict", ["Une autre séance entreprise occupe déjà une de ces heures. Rechargez la page."]);
    throw e;
  }
  const sessions = rows.map(hydrateSession);
  await logEvent("pro_sessions_created", { count: sessions.length, series: Boolean(series) });

  let calendarFailed = 0;
  for (const s of sessions) if (!(await syncProCalendar(s, client, at, settings))) calendarFailed++;

  let emailed: boolean | null = null, emailError: string | undefined;
  if (input.notify && sessions.some((s) => s.startsAt.getTime() > Date.now())) {
    const fresh = await Promise.all(sessions.map((s) => findProSession(s.id)));
    const r = await sendProSchedule(client, fresh.filter((x): x is ProSession => Boolean(x)), at, settings);
    emailed = r.ok;
    emailError = r.error;
  }
  return { ok: true, ids: sessions.map((s) => s.id), emailed, emailError, calendarFailed, warnings };
}

/** Les séances qu'un geste touche : celle-ci, ou les séances à venir de sa série. */
async function scopeOf(s: ProSession, scope: "one" | "series", status: "confirmed" | "any" = "confirmed"): Promise<ProSession[]> {
  if (scope === "one" || !s.seriesId) return [s];
  const rows = (await sql()`
    SELECT * FROM nivex_pro_sessions
    WHERE series_id = ${s.seriesId} AND starts_at > now()
    ORDER BY starts_at`) as Row[];
  const list = rows.map(hydrateSession);
  return status === "any" ? list : list.filter((x) => x.status === "confirmed");
}

export const UpdateInput = z.object({
  id: z.string().uuid(),
  scope: z.enum(["one", "series"]).default("one"),
  /* La date ne change que pour une seule séance : une série garde ses jours. */
  date: z.string().regex(DATE).optional(),
  start: z.string().regex(HM),
  end: z.string().regex(HM),
  rateCents: z.number().int().min(100).max(100_000),
  notes: z.string().trim().max(2000).optional().nullable(),
  /* Décochée par défaut pour une modification. */
  notify: z.boolean().default(false),
  force: z.boolean().default(false),
});

/**
 * Modifier une séance, ou toute la série (ses séances à venir) : les heures,
 * le tarif, les notes ; la date pour une seule séance. Les heures passent
 * par les mêmes contrôles qu'à la création.
 */
export async function updateProSessions(raw: z.infer<typeof UpdateInput>): Promise<ProResult> {
  const input = UpdateInput.parse(raw);
  const { settings, at } = await context();
  const tz = settings.timezone;
  const session = await findProSession(input.id);
  if (!session) throw new ProSessionError("not_found");
  if (session.status === "cancelled") throw new ProSessionError("cancelled");
  const client = await findProClient(session.clientId);
  if (!client) throw new ProSessionError("not_found");

  const targets = await scopeOf(session, input.scope);
  if (targets.length === 0) throw new ProSessionError("nothing");
  const planned = targets.map((s) => {
    const key = input.scope === "one" && input.date ? input.date : dateKey(s.startsAt, tz);
    return { s, ...sessionTimes(key, input.start, input.end, tz) };
  });
  const warnings = await guard(
    planned.map((p) => ({ start: p.startsAt.getTime(), end: p.endsAt.getTime() })), tz, targets.map((t) => t.id), input.force,
    settings.proTravelMinutes,
  );

  const notes = input.notes?.trim() || null;
  const q = sql();
  try {
    await q.transaction(planned.map((p) => q`
      UPDATE nivex_pro_sessions SET starts_at = ${p.startsAt.toISOString()}, ends_at = ${p.endsAt.toISOString()},
        rate_cents = ${input.rateCents}, notes = ${notes}, updated_at = now(),
        reminder_sent_at = CASE WHEN starts_at = ${p.startsAt.toISOString()} THEN reminder_sent_at END,
        sms_reminded_at  = CASE WHEN starts_at = ${p.startsAt.toISOString()} THEN sms_reminded_at END
      WHERE id = ${p.s.id} AND status = 'confirmed'`));
  } catch (e) {
    if (overlapError(e)) throw new ProSessionError("conflict", ["Une autre séance entreprise occupe déjà une de ces heures. Rechargez la page."]);
    throw e;
  }
  await logEvent("pro_sessions_updated", { count: planned.length, scope: input.scope });

  const fresh = (await Promise.all(targets.map((t) => findProSession(t.id)))).filter((x): x is ProSession => Boolean(x));
  let calendarFailed = 0;
  for (const s of fresh) if (!(await syncProCalendar(s, client, at, settings))) calendarFailed++;

  let emailed: boolean | null = null, emailError: string | undefined;
  if (input.notify) {
    const r = await sendProSchedule(client, fresh, at, settings);
    /* Rien à dire : le contact avait déjà ces heures. */
    emailed = r.ok || r.error === "nothing" ? r.ok : false;
    emailError = r.error === "nothing" ? undefined : r.error;
  }
  return { ok: true, ids: fresh.map((s) => s.id), emailed, emailError, calendarFailed, warnings };
}

export const CancelInput = z.object({
  id: z.string().uuid(),
  scope: z.enum(["one", "series"]).default("one"),
  notify: z.boolean().default(false),
});

/** Annuler une séance, ou toute la série (ses séances à venir). L'agenda suit. */
export async function cancelProSessions(raw: z.infer<typeof CancelInput>): Promise<ProResult> {
  const input = CancelInput.parse(raw);
  const { settings, at } = await context();
  const session = await findProSession(input.id);
  if (!session) throw new ProSessionError("not_found");
  const client = await findProClient(session.clientId);
  if (!client) throw new ProSessionError("not_found");

  const targets = session.status === "cancelled" && input.scope === "one" ? [] : await scopeOf(session, input.scope);
  const ids = targets.map((t) => t.id);
  if (ids.length > 0) {
    await sql()`
      UPDATE nivex_pro_sessions SET status = 'cancelled', cancelled_at = now(), updated_at = now()
      WHERE id = ANY(${ids}::uuid[]) AND status = 'confirmed'`;
  }
  await logEvent("pro_sessions_cancelled", { count: ids.length, scope: input.scope });

  const fresh = (await Promise.all(ids.map((id) => findProSession(id)))).filter((x): x is ProSession => Boolean(x));
  let calendarFailed = 0;
  for (const s of fresh) if (!(await syncProCalendar(s, client, at, settings))) calendarFailed++;

  let emailed: boolean | null = null, emailError: string | undefined;
  if (input.notify && fresh.length > 0) {
    const r = await sendProSchedule(client, fresh, at, settings);
    emailed = r.ok || r.error === "nothing" ? r.ok : false;
    emailError = r.error === "nothing" ? undefined : r.error;
    /* Le texto double le courriel (2 décembre 2026) : seulement les séances
       encore à venir, et seulement vers un numéro canadien (sendSms). */
    const upcoming = fresh.filter((s) => s.startsAt.getTime() > Date.now()).sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
    if (upcoming.length > 0) {
      const tz = settings.timezone, l = client.locale;
      const first = upcoming[0], last = upcoming[upcoming.length - 1];
      const span = l === "en"
        ? `${smsTime(first.startsAt, tz, l)} to ${smsTime(first.endsAt, tz, l)}`
        : `de ${smsTime(first.startsAt, tz, l)} à ${smsTime(first.endsAt, tz, l)}`;
      await sendSms(client.phone, SMS.proCancelled(l, upcoming.length, smsDay(first.startsAt, tz, l), smsDay(last.startsAt, tz, l),
        span, client.business), "pro").catch(() => false);
    }
  }
  return { ok: true, ids, emailed, emailError, calendarFailed };
}

/**
 * « Envoyer la confirmation » : un seul courriel au contact, l'horaire tel
 * qu'il est, pour cette séance ou pour toute la série — annulations que le
 * contact ignore comprises.
 */
export async function confirmProSessions(id: string, scope: "one" | "series"): Promise<ProResult> {
  const { settings, at } = await context();
  const session = await findProSession(id);
  if (!session) throw new ProSessionError("not_found");
  const client = await findProClient(session.clientId);
  if (!client) throw new ProSessionError("not_found");
  const targets = await scopeOf(session, scope, "any");
  const r = await sendProSchedule(client, targets, at, settings);
  return { ok: r.ok, error: r.error, emailed: r.ok };
}

/** « Remettre dans l'agenda » : l'événement de cette séance, à son heure. */
export async function resyncProSession(id: string): Promise<ProResult> {
  const { settings, at } = await context();
  const session = await findProSession(id);
  if (!session) throw new ProSessionError("not_found");
  const client = await findProClient(session.clientId);
  if (!client) throw new ProSessionError("not_found");
  const ok = await syncProCalendar(session, client, at, settings);
  return { ok, error: ok ? undefined : at ? "calendar" : "google" };
}

export const ActualInput = z.object({
  id: z.string().uuid(),
  arrival: z.string().regex(HM).nullable(),
  departure: z.string().regex(HM).nullable(),
  /** Les pièces repassées par catégorie ; absent, celles déjà inscrites restent. */
  pieces: z.unknown().optional(),
});

/**
 * Les heures réellement faites : l'arrivée et le départ, le jour de la
 * séance. Un départ avant l'arrivée passe au lendemain (une soirée qui finit
 * après minuit). Les deux vides effacent la saisie.
 */
export async function setProActual(raw: z.infer<typeof ActualInput>): Promise<ProSession> {
  const input = ActualInput.parse(raw);
  const settings = await getSettings();
  const tz = settings.timezone;
  const session = await findProSession(input.id);
  if (!session) throw new ProSessionError("not_found");
  const key = dateKey(session.startsAt, tz);
  const start = input.arrival ? at(key, input.arrival, tz) : null;
  let end = input.departure ? at(key, input.departure, tz) : null;
  if (start && end && end.getTime() <= start.getTime()) end = at(addDaysToKey(key, 1), input.departure!, tz);
  if (start && end && end.getTime() - start.getTime() > MAX_MINUTES * 60_000) throw new ProSessionError("too_long");
  const pieces = input.pieces === undefined ? session.pieces : cleanPieces(input.pieces);
  const rows = (await sql()`
    UPDATE nivex_pro_sessions SET actual_start = ${start?.toISOString() ?? null}, actual_end = ${end?.toISOString() ?? null},
      pieces = ${pieces ? JSON.stringify(pieces) : null}::jsonb, updated_at = now()
    WHERE id = ${session.id} RETURNING *`) as Row[];
  return hydrateSession(rows[0]);
}

/**
 * La marge de trajet avant et après chaque séance entreprise (onglet
 * Entreprises) : de 0 à 4 h, par quarts d'heure. Elle ferme la réservation
 * en ligne autour de chaque séance, et l'admin avertit quand un rendez-vous
 * à domicile y tombe. Elle vaut aussitôt, pour toutes les séances.
 */
export async function setProTravel(minutes: number): Promise<number> {
  if (!Number.isInteger(minutes) || minutes < 0 || minutes > 240 || minutes % 15 !== 0) throw new ProSessionError("travel");
  await ensureSchema();
  await sql()`UPDATE nivex_settings SET pro_travel_minutes = ${minutes}, updated_at = now() WHERE id = 1`;
  await logEvent("pro_travel_set", { minutes });
  return minutes;
}

/* ============================ La tâche du matin ============================ */

/**
 * Le rappel de la veille des séances NIVEX Pro, par courriel et par texto,
 * quand la fiche le demande ; puis l'agenda remis à jour pour les séances
 * qu'il n'a pas suivies. Chaque envoi est réservé en base avant de partir,
 * comme les rappels à domicile : un second passage ne renvoie rien.
 */
export async function runProDaily(now: Date, at: string | null, settings: Settings): Promise<{
  proReminders: number; proSmsReminders: number; proCalendarFixed: number;
}> {
  await ensureSchema();
  const tz = settings.timezone;
  const today = dateKey(now, tz);
  const tomorrow = addDaysToKey(today, 1);
  let proReminders = 0, proSmsReminders = 0, proCalendarFixed = 0;

  const due = (await sql()`
    SELECT s.* FROM nivex_pro_sessions s JOIN nivex_pro_clients c ON c.id = s.client_id
    WHERE s.status = 'confirmed' AND c.reminders = true
      AND (s.reminder_sent_at IS NULL OR s.sms_reminded_at IS NULL)
      AND s.starts_at > ${new Date(now.getTime() + 3600_000).toISOString()}
      AND s.starts_at < ${new Date(now.getTime() + 2 * 86_400_000).toISOString()}
    ORDER BY s.starts_at`) as Row[];
  const clients = new Map<string, ProClient | null>();
  for (const r of due) {
    const s = hydrateSession(r);
    const key = dateKey(s.startsAt, tz);
    if (key !== today && key !== tomorrow) continue;
    const isToday = key === today;
    if (!clients.has(s.clientId)) clients.set(s.clientId, await findProClient(s.clientId));
    const c = clients.get(s.clientId);
    if (!c) continue;

    if (at && !s.reminderSentAt) {
      const stamp = await claim(s, "email");
      if (stamp) {
        const d = emailData(c, [s], settings, now);
        d.changes = [];
        const m = proSessionEmail(d, "reminder", isToday);
        try {
          await sendGmail(at, {
            to: c.email, toName: c.contactName, subject: m.subject, html: m.html, text: m.text,
            fromName: settings.businessName || "NIVEX", replyTo: contactEmail(),
          });
          proReminders++;
          await noteEmailed([s], "reminder");
        } catch (e) {
          await logEvent("pro_email_failed", { kind: "reminder", error: String((e as Error)?.message ?? e).slice(0, 300) });
          await release(s.id, "email", stamp);
        }
      }
    }
    if (!s.smsRemindedAt) {
      const stamp = await claim(s, "sms");
      if (stamp) {
        const body = SMS.proReminder(c.locale, smsDay(s.startsAt, tz, c.locale), smsTime(s.startsAt, tz, c.locale),
          smsTime(s.endsAt, tz, c.locale), c.business, isToday);
        if (await sendSms(c.phone, body, "pro")) proSmsReminders++;
        else await release(s.id, "sms", stamp);
      }
    }
  }

  if (at) {
    const late = (await sql()`
      SELECT * FROM nivex_pro_sessions
      WHERE calendar_ok = false AND ends_at > ${now.toISOString()}
        AND (status = 'confirmed' OR google_event_id IS NOT NULL)
      ORDER BY starts_at LIMIT 40`) as Row[];
    for (const r of late) {
      const s = hydrateSession(r);
      if (!clients.has(s.clientId)) clients.set(s.clientId, await findProClient(s.clientId));
      const c = clients.get(s.clientId);
      if (c && (await syncProCalendar(s, c, at, settings))) proCalendarFixed++;
    }
  }
  return { proReminders, proSmsReminders, proCalendarFixed };
}

async function claim(s: ProSession, kind: "email" | "sms"): Promise<string | null> {
  const stamp = new Date().toISOString();
  const starts = s.startsAt.toISOString();
  const rows = (kind === "email"
    ? await sql()`
        UPDATE nivex_pro_sessions SET reminder_sent_at = ${stamp}
        WHERE id = ${s.id} AND reminder_sent_at IS NULL AND status = 'confirmed' AND starts_at = ${starts} RETURNING id`
    : await sql()`
        UPDATE nivex_pro_sessions SET sms_reminded_at = ${stamp}
        WHERE id = ${s.id} AND sms_reminded_at IS NULL AND status = 'confirmed' AND starts_at = ${starts} RETURNING id`) as Row[];
  return rows.length > 0 ? stamp : null;
}

async function release(id: string, kind: "email" | "sms", stamp: string): Promise<void> {
  await (kind === "email"
    ? sql()`UPDATE nivex_pro_sessions SET reminder_sent_at = NULL WHERE id = ${id} AND reminder_sent_at = ${stamp}`
    : sql()`UPDATE nivex_pro_sessions SET sms_reminded_at = NULL WHERE id = ${id} AND sms_reminded_at = ${stamp}`
  ).catch(() => {});
}
