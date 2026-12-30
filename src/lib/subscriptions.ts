import { randomUUID } from "node:crypto";
import { z } from "zod";
import { ensureSchema, sql, logEvent } from "./db";
import { bookingRef, token } from "./crypto";
import { applyHoursChange, getSettings, getSettingsStrict, type Settings } from "./settings";
import { PLANS, type Plan } from "./pricing";
import {
  computeSlots, horizonEnd, loadBusyRange, loadOccupations, onSlotGrid, slotProblem, slotVerdict,
  type Occupation, type SlotVerdict,
} from "./availability";
import { POSTAL_CODE_RE, bookable, evaluateZone } from "./travel";
import {
  createEvent, createRecurringEvent, deleteEvent, goneGoogleError, listInstances, moveEvent, ownerAccessToken, patchEvent,
  sendGmail, siteOrigin, withRetry, GoogleError, type EventMove,
} from "./google";
import {
  ownerVisitChanged, reviewRequest, seriesNotice, sessionReminder, subscriptionConfirmation, subscriptionEnded,
  ownerQuietChange, subscriptionOwnerNotification, subscriptionUpdate, visitChanged, visitReminder,
  type ScheduleChange, type SubscriptionEmailData, type VisitChange, type VisitEmailData,
} from "./email";
import {
  bookingEmailData, cleanOrigin, clientBehind, hydrate, noteClientEmail, occupiedBlock, type Booking,
  withdrawQueuedReminders, withdrawSoonText,
} from "./bookings";
import { ownerSmsNumber, sendSms, SMS, smsDay, smsTime, smsWhen } from "./sms";
import { rhythmPhrase } from "./email";
import {
  canSubscriberChange, cycleAmount, gridDate, subscriberFeeCents, gridDates, gridFrom, gridIndexAfter, quoteCycle,
  moveHorizonDays, paidCycleAmount, renewalFrom, seriesConflicts, seriesOfCycle, seriesSpanEnd, startOffset,
  viewSubscription, visitsToEndOfSeries,
  type Grid, type SeriesConflict, type SubscriptionView, type VisitNumber,
} from "./cycles";
import {
  contactEmail, EARLY_ARRIVAL_MINUTES, MAKEUP_SEARCH_STEPS, PHONE, proTravelOf, REQUEST_INBOX, SERIES_CYCLES, TERM_SERIES,
} from "./brand";
import { runProDaily } from "./pro-sessions";
import { linkFromCode } from "./partners";
import { hoursText } from "./pro-shared";
import { purgeCalendarCopies, purgeExpired } from "./retention";
import {
  addDaysToKey, dateKey, formatDateTime, formatMoney, formatTimeIn, fromWall, minutesToText, parseDateKey, parseHM, toWall,
} from "./time";

/**
 * Les abonnements : la série posée, puis tout ce qui la retouche.
 *
 * Les décisions — quelles dates, quel rang, quel montant — viennent de
 * cycles.ts. Ce module les applique à la base, à l'agenda et aux courriels,
 * dans cet ordre et avec la même hiérarchie que pour une séance : la base
 * porte la garantie et a toujours le dernier mot ; l'agenda et les courriels
 * suivent au mieux, et leur échec laisse une trace au journal plutôt que de
 * défaire ce qui est écrit.
 */

const DAY = 86_400_000;

/* ============================ Types ============================ */

export type Subscription = {
  id: string; ref: string; manageToken: string; locale: "fr" | "en";
  status: "active" | "ended";
  planKey: string; planName: string;
  perCycle: number; everyWeeks: number; minutesPerVisit: number;
  gridAnchor: string; gridHm: string;
  clientName: string; clientEmail: string; clientPhone: string;
  address: string; city: string; postalCode: string; notes: string | null;
  cycleCents: number; feePerVisitCents: number; travelZone: string | null; currency: string;
  /** Les minutes d'arrivée anticipée : 15 pour l'ancien déroulement, 0 aujourd'hui. Ses visites en héritent. */
  setupMinutes: number;
  /**
   * Les rappels de séance de ses visites : le rappel de la veille, par
   * courriel et par texto. Coupés par défaut (11 novembre 2026) ; l'artisan
   * les rallume pour qui les demande.
   */
  reminders: boolean;
  startCycle: number; startDone: number;
  paidCycles: Record<string, string>;
  /** Le montant encaissé de chaque cycle payé, noté au moment du paiement. */
  paidAmounts: Record<string, number>;
  pendingMakeups: number; noticeSeries: number;
  createdBy: "client" | "owner"; createdAt: Date; endedAt: Date | null;
  /* Zone C (30 décembre 2026) : pris en ligne dans une zone où l'on appelle
     avant de confirmer. Tant que `callConfirmedAt` est nul, le client n'a lu
     qu'« on vous appellera ». */
  callFirst: boolean; callConfirmedAt: Date | null;
};

/** Un abonnement qui attend l'appel de l'artisan. */
export function subAwaitingCall(sub: Pick<Subscription, "callFirst" | "callConfirmedAt" | "status">): boolean {
  return sub.callFirst && !sub.callConfirmedAt && sub.status === "active";
}

type Row = Record<string, unknown>;

function hydrateSub(r: Row): Subscription {
  return {
    id: r.id as string, ref: r.ref as string, manageToken: r.manage_token as string,
    locale: (r.locale as "fr" | "en") ?? "fr",
    status: r.status === "ended" ? "ended" : "active",
    planKey: r.plan_key as string, planName: r.plan_name as string,
    perCycle: Number(r.visits_per_cycle), everyWeeks: Number(r.every_weeks),
    minutesPerVisit: Number(r.minutes_per_visit),
    gridAnchor: r.grid_anchor as string, gridHm: r.grid_hm as string,
    clientName: r.client_name as string, clientEmail: r.client_email as string,
    clientPhone: r.client_phone as string, address: r.address as string,
    city: r.city as string, postalCode: r.postal_code as string, notes: (r.notes as string) ?? null,
    cycleCents: Number(r.cycle_cents), feePerVisitCents: Number(r.travel_fee_cents ?? 0),
    travelZone: (r.travel_zone as string) ?? null, currency: (r.currency as string) || "CAD",
    setupMinutes: r.setup_minutes == null ? EARLY_ARRIVAL_MINUTES : Number(r.setup_minutes),
    reminders: r.reminders === true,
    startCycle: Number(r.start_cycle ?? 1), startDone: Number(r.start_done ?? 0),
    paidCycles: (r.paid_cycles as Record<string, string>) ?? {},
    paidAmounts: (r.paid_amounts as Record<string, number>) ?? {},
    pendingMakeups: Number(r.pending_makeups ?? 0), noticeSeries: Number(r.notice_series ?? 0),
    createdBy: r.created_by === "owner" ? "owner" : "client",
    createdAt: new Date(r.created_at as string),
    endedAt: r.ended_at ? new Date(r.ended_at as string) : null,
    callFirst: r.call_first === true,
    callConfirmedAt: r.call_confirmed_at ? new Date(r.call_confirmed_at as string) : null,
  };
}

export class SubscriptionError extends Error {
  constructor(
    public code:
      | "paused" | "unknown_plan" | "out_of_area" | "conflicts" | "slot_taken" | "invalid_slot"
      | "too_late" | "not_found" | "done" | "ended" | "has_done" | "term_done" | "invalid" | "past"
      | "out_of_range",
    public conflicts: SeriesConflict[] = [],
    public alternatives: Date[] = [],
    /** La raison en clair, pour l'artisan seulement : elle peut nommer un autre client. */
    public detail?: string,
  ) {
    super(code);
    this.name = "SubscriptionError";
  }
}

/* ============================ Entrées ============================ */

const POSTAL = POSTAL_CODE_RE;

const Client = {
  locale: z.enum(["fr", "en"]).default("fr"),
  planKey: z.string().min(1).max(40),
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().toLowerCase().email().max(160),
  phone: z.string().trim().min(7).max(40),
  address: z.string().trim().min(4).max(200),
  city: z.string().trim().min(2).max(100),
  postalCode: z.string().trim().regex(POSTAL).max(10),
  notes: z.string().trim().max(1000).optional().or(z.literal("")),
};

/** Ce que le client envoie depuis le parcours d'abonnement. */
export const SubscriptionInput = z.object({
  ...Client,
  startsAt: z.string().datetime({ offset: true }),
  consent: z.literal(true),
  /* Le pot de miel est accepté rempli : c'est la route qui répond alors un
     faux succès. Le refuser ici rendait un 400 qui nommait le champ. */
  hp: z.string().max(200).optional(),
  /* La provenance, acceptée telle quelle puis nettoyée champ par champ :
     voir BookingInput. Elle ne doit jamais faire échouer un abonnement. */
  heardFrom: z.unknown().optional(),
  referredBy: z.unknown().optional(),
  attribution: z.unknown().optional(),
  /* Le code partenaire (5 décembre 2026), facultatif ; voir BookingInput. */
  partnerCode: z.unknown().optional(),
});
export type SubscriptionInputType = z.infer<typeof SubscriptionInput>;

/**
 * Ce que l'artisan entre à la main, pour un client qu'il sert déjà.
 *
 * La date et l'heure arrivent en heure murale de Montréal, pas en instant :
 * le navigateur de l'artisan n'a pas à savoir dans quel fuseau il se trouve.
 * Un abonné d'avant le site reprend au cycle et au rang où il en est.
 */
export const OwnerSubscriptionInput = z.object({
  ...Client,
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  time: z.string().regex(/^\d{2}:\d{2}$/),
  startCycle: z.number().int().min(1).max(SERIES_CYCLES * TERM_SERIES).default(1),
  startDone: z.number().int().min(0).max(3).default(0),
  paidCurrent: z.boolean().default(false),
  /* « Avertir le client » : cochée par défaut pour un abonnement que
     l'artisan entre. Décochée, ni courriel ni texto au client ; la fiche de
     l'artisan le dit. Absente (une page d'avant), le client est averti. */
  notify: z.boolean().default(true),
});
export type OwnerSubscriptionInputType = z.infer<typeof OwnerSubscriptionInput>;

export function findPlan(key: string): Plan | null {
  return PLANS.find((p) => p.key === key) ?? null;
}

/**
 * Le nom d'une formule, tiré de sa clé : celui du jour, partout où il se lit
 * (client, artisan, agenda, étiquette des visites). Le nom gardé en base ne
 * sert que si la clé n'existe plus — ce qui n'arrive pas : une clé ne quitte
 * jamais `PLANS`. Il fait foi même dans les minutes où la base est déjà
 * migrée et l'ancienne version encore servie.
 */
export function planName(sub: Pick<Subscription, "planKey" | "planName">, locale: "fr" | "en"): string {
  const p = findPlan(sub.planKey);
  return p ? (locale === "en" ? p.en.name : p.fr.name) : sub.planName;
}

function gridOf(sub: Subscription, tz: string): Grid {
  return { anchor: sub.gridAnchor, hm: sub.gridHm, everyWeeks: sub.everyWeeks, tz };
}

/**
 * Le jour et l'heure fixes de l'abonnement, lus sur sa grille. Une visite
 * déplacée ne change pas le rythme : le lire sur la première visite à venir
 * annonçait « le mercredi à 14 h » quand toutes les suivantes restaient le
 * mardi à 10 h.
 */
export function scheduleInstant(sub: Subscription, tz: string): Date {
  return gridDate(gridOf(sub, tz), 0);
}

/* ============================ Lecture ============================ */

export type SubscriptionFull = { sub: Subscription; visits: Booking[]; view: SubscriptionView };

function viewOf(sub: Subscription, visits: Booking[], now = new Date()): SubscriptionView {
  return viewSubscription({
    perCycle: sub.perCycle, everyWeeks: sub.everyWeeks,
    startCycle: sub.startCycle, startDone: sub.startDone,
    paidCycles: sub.paidCycles, pendingMakeups: sub.pendingMakeups,
    active: sub.status === "active",
    visits: visits.map((v) => ({
      id: v.id, startsAt: v.startsAt, cancelled: v.status === "cancelled",
      doneAt: v.doneAt, series: v.seriesNo ?? 1,
    })),
  }, now);
}

async function loadVisits(subId: string): Promise<Booking[]> {
  const rows = (await sql()`
    SELECT * FROM nivex_bookings WHERE subscription_id = ${subId} ORDER BY starts_at ASC`) as Row[];
  return rows.map(hydrate);
}

async function loadFull(sub: Subscription): Promise<SubscriptionFull> {
  const visits = await loadVisits(sub.id);
  return { sub, visits, view: viewOf(sub, visits) };
}

export async function findSubscription(id: string): Promise<SubscriptionFull | null> {
  await ensureSchema();
  const rows = (await sql()`SELECT * FROM nivex_subscriptions WHERE id = ${id} LIMIT 1`) as Row[];
  return rows[0] ? loadFull(hydrateSub(rows[0])) : null;
}

export async function findSubscriptionByToken(t: string): Promise<SubscriptionFull | null> {
  await ensureSchema();
  const rows = (await sql()`SELECT * FROM nivex_subscriptions WHERE manage_token = ${t} LIMIT 1`) as Row[];
  return rows[0] ? loadFull(hydrateSub(rows[0])) : null;
}

/** Les abonnements en cours d'abord, puis ceux qui ont pris fin récemment. */
export async function listSubscriptions(): Promise<SubscriptionFull[]> {
  await ensureSchema();
  const rows = (await sql()`
    SELECT * FROM nivex_subscriptions
    WHERE status = 'active' OR ended_at > now() - interval '90 days'
    ORDER BY (status = 'active') DESC, created_at DESC
    LIMIT 200`) as Row[];
  return Promise.all(rows.map((r) => loadFull(hydrateSub(r))));
}

/**
 * Les clients déjà servis, pour entrer un abonnement sans tout retaper — et
 * dans la langue de leur dernière réservation : c'est elle que parleront la
 * confirmation, les rappels et les textos des douze mois.
 */
export async function knownClients(): Promise<{
  name: string; email: string; phone: string; address: string; city: string; postalCode: string; locale: "fr" | "en";
}[]> {
  await ensureSchema();
  const rows = (await sql()`
    SELECT DISTINCT ON (lower(client_email))
      client_name, client_email, client_phone, address, city, postal_code, locale
    FROM nivex_bookings
    WHERE client_email NOT LIKE 'efface:%'
    ORDER BY lower(client_email), created_at DESC
    LIMIT 500`) as Row[];
  return rows.map((r) => ({
    name: r.client_name as string, email: r.client_email as string, phone: r.client_phone as string,
    address: r.address as string, city: r.city as string, postalCode: r.postal_code as string,
    locale: r.locale === "en" ? "en" : "fr",
  }));
}

/* ============================ Vérification ============================ */

export type SeriesPreview = {
  starts: Date[];
  conflicts: SeriesConflict[];
  alternatives: Date[];
  durationMinutes: number;
};

/**
 * Les dates d'une série, et celles qui ne tiennent pas.
 *
 * En cas de conflit, quelques autres créneaux des deux semaines suivantes
 * dont la série entière est libre : les plus proches de l'heure voulue
 * d'abord, au plus deux par jour, pour proposer un vrai choix plutôt que
 * quatre demi-heures d'un même matin.
 */
export async function previewSeries(opts: {
  planKey: string; first: Date; count?: number; checkLead: boolean;
}): Promise<SeriesPreview> {
  const plan = findPlan(opts.planKey);
  if (!plan) throw new SubscriptionError("unknown_plan");
  if (!Number.isFinite(opts.first.getTime())) throw new SubscriptionError("invalid");
  const settings = await getSettingsStrict();
  const tz = settings.timezone;

  /* Une date lointaine ferait charger des années d'agenda, une requête par
     tranche de deux mois, depuis une route ouverte à tous. Le client ne
     réserve pas au-delà de l'horizon réglé ; l'artisan, qui entre aussi des
     abonnés déjà en route, garde un an derrière et deux ans devant. Refusé
     avant tout chargement. Le client part aussi d'une heure de la grille,
     comme une séance : dix heures sept ne se réserve pas. */
  const t0 = opts.first.getTime(), now = Date.now();
  if (opts.checkLead) {
    if (t0 >= horizonEnd(settings) || !onSlotGrid(t0, settings)) throw new SubscriptionError("invalid");
  } else if (t0 < now - 366 * DAY || t0 > now + 2 * 366 * DAY) {
    throw new SubscriptionError("out_of_range");
  }
  const count = opts.count ?? plan.visits * SERIES_CYCLES;
  const minutes = plan.minutesPerVisit;
  const starts = gridDates(gridFrom(opts.first, plan.everyWeeks, tz), 0, count);

  const accessToken = await ownerAccessToken().catch(() => null);
  const busy = await loadBusyRange({
    accessToken, settings,
    timeMin: new Date(Math.min(Date.now(), starts[0].getTime()) - DAY),
    timeMax: new Date(seriesSpanEnd(starts, minutes).getTime() + 16 * DAY),
  });

  const conflicts = seriesConflicts(starts, minutes, busy, settings, { checkLead: opts.checkLead });
  const alternatives: Date[] = [];

  if (conflicts.length > 0) {
    const days = computeSlots({ fromKey: dateKey(opts.first, tz), days: 14, durationMinutes: minutes, settings, busy });
    const wanted = parseHM(gridFrom(opts.first, plan.everyWeeks, tz).hm);
    const candidates = days
      .flatMap((d) => d.slots.map((x) => ({ date: d.date, when: new Date(x.iso), gap: Math.abs(parseHM(x.time) - wanted) })))
      .filter((c) => c.when.getTime() !== opts.first.getTime())
      .sort((a, b) => a.gap - b.gap || a.when.getTime() - b.when.getTime());
    const perDay = new Map<string, number>();
    let tried = 0;
    for (const c of candidates) {
      if (alternatives.length >= 4 || tried > 200) break;
      if ((perDay.get(c.date) ?? 0) >= 2) continue;
      tried++;
      const series = gridDates(gridFrom(c.when, plan.everyWeeks, tz), 0, count);
      if (seriesConflicts(series, minutes, busy, settings, { checkLead: opts.checkLead }).length === 0) {
        alternatives.push(c.when);
        perDay.set(c.date, (perDay.get(c.date) ?? 0) + 1);
      }
    }
    alternatives.sort((a, b) => a.getTime() - b.getTime());
  }

  return { starts, conflicts, alternatives, durationMinutes: minutes };
}

/* ============================ Création ============================ */

/** L'abonnement d'un client, pris en ligne. */
export async function createSubscription(input: SubscriptionInputType, host?: string | null): Promise<SubscriptionFull> {
  const settings = await getSettingsStrict();
  if (settings.paused) throw new SubscriptionError("paused");
  const plan = findPlan(input.planKey);
  if (!plan) throw new SubscriptionError("unknown_plan");

  const first = new Date(input.startsAt);
  const preview = await previewSeries({ planKey: plan.key, first, checkLead: true });
  if (preview.conflicts.length > 0) {
    throw new SubscriptionError("conflicts", preview.conflicts, preview.alternatives);
  }

  const full = await insertSubscription({
    settings, plan, input, starts: preview.starts, series: 1,
    startCycle: 1, startDone: 0, paidCurrent: false, createdBy: "client",
    provenance: cleanOrigin(input), host, notify: true,
  });
  /* Le code partenaire, s'il y en a un (lib/partners.ts) : ne lève jamais. */
  if (input.partnerCode !== undefined) {
    await linkFromCode({ code: input.partnerCode, email: full.sub.clientEmail, name: full.sub.clientName, subscriptionId: full.sub.id });
  }
  return full;
}

/** L'abonnement qu'entre l'artisan, pour un client existant. */
export async function createOwnerSubscription(input: OwnerSubscriptionInputType, host?: string | null): Promise<SubscriptionFull> {
  const settings = await getSettingsStrict();
  const plan = findPlan(input.planKey);
  if (!plan) throw new SubscriptionError("unknown_plan");
  if (input.startDone >= plan.visits) throw new SubscriptionError("invalid");

  const first = ownerFirstVisit(input.date, input.time, settings.timezone);
  const count = visitsToEndOfSeries(plan.visits, input.startCycle, input.startDone);
  const preview = await previewSeries({ planKey: plan.key, first, count, checkLead: false });
  if (preview.conflicts.length > 0) {
    throw new SubscriptionError("conflicts", preview.conflicts, preview.alternatives);
  }

  return insertSubscription({
    settings, plan, input, starts: preview.starts, series: seriesOfCycle(input.startCycle),
    startCycle: input.startCycle, startDone: input.startDone, paidCurrent: input.paidCurrent,
    createdBy: "owner", provenance: null, host, notify: input.notify,
  });
}

/** Une heure murale de Montréal, saisie par l'artisan, en instant. */
export function ownerInstant(date: string, time: string, tz: string): Date {
  const m = parseHM(time);
  return fromWall({ ...parseDateKey(date), hour: Math.floor(m / 60), minute: m % 60 }, tz);
}

/**
 * La prochaine visite que l'artisan entre pour un abonnement, en instant.
 *
 * Jamais dans le passé. Le délai de prévenance ne s'applique pas à lui, et
 * c'était le seul garde-fou : une année mal saisie posait une série de
 * visites déjà échues, toutes « à confirmer », annoncées au client par texto.
 * Les visites déjà faites d'un abonné qui reprend se disent par le cycle et
 * le nombre de visites faites, pas par une date ancienne.
 */
export function ownerFirstVisit(date: string, time: string, tz: string, now = new Date()): Date {
  const first = ownerInstant(date, time, tz);
  if (first.getTime() <= now.getTime()) throw new SubscriptionError("past");
  return first;
}

async function insertSubscription(p: {
  settings: Settings; plan: Plan;
  input: z.infer<z.ZodObject<typeof Client>>;
  starts: Date[]; series: number;
  startCycle: number; startDone: number; paidCurrent: boolean;
  createdBy: "client" | "owner";
  provenance: ReturnType<typeof cleanOrigin> | null;
  host?: string | null;
  /* Le client reçoit-il sa confirmation (courriel et texto) ? Toujours quand
     il s'abonne lui-même ; au choix de l'artisan sinon. */
  notify: boolean;
}): Promise<SubscriptionFull> {
  const { settings, plan, input } = p;
  const tz = settings.timezone;

  /* La zone et ses frais, décidés ici et jamais repris du navigateur, sur la
     durée d'une visite. Les frais sont ceux de la zone pour cette durée, et
     figés avec le montant du cycle : le tarif tient douze mois. */
  const verdict = evaluateZone(input.postalCode, plan.minutesPerVisit, settings.zonePolicy);
  if (!bookable(verdict)) throw new SubscriptionError("out_of_area");
  const quote = quoteCycle(plan, settings, verdict.feeCents);
  /* Zone C : un abonnement pris en ligne attend l'appel de l'artisan ; celui
     que l'artisan pose lui-même a déjà parlé au client. */
  const callFirst = verdict.callFirst && p.createdBy === "client";

  const id = randomUUID();
  const grid = gridFrom(p.starts[0], plan.everyWeeks, tz);
  const label = `Abonnement ${plan.fr.name}`;
  const prov = p.provenance;
  const visits = p.starts.map((s, i) => ({
    ref: bookingRef(), manage_token: token(24),
    starts_at: s.toISOString(),
    ends_at: new Date(s.getTime() + plan.minutesPerVisit * 60_000).toISOString(),
    /* La provenance suit la première visite seulement : c'est elle que
       l'onglet Rendez-vous montre comme l'arrivée du client. */
    heard_from: i === 0 ? prov?.heardFrom ?? null : null,
    utm_source: i === 0 ? prov?.source ?? null : null,
    utm_medium: i === 0 ? prov?.medium ?? null : null,
    utm_campaign: i === 0 ? prov?.campaign ?? null : null,
    referrer: i === 0 ? prov?.referrer ?? null : null,
    landing_page: i === 0 ? prov?.landing ?? null : null,
    first_seen_at: i === 0 ? prov?.firstSeenAt ?? null : null,
    visit_count: i === 0 ? prov?.visits ?? null : null,
    referral: i === 0 ? prov?.referral ?? null : null,
    referred_by: i === 0 ? prov?.referredBy ?? null : null,
    gclid: i === 0 ? prov?.gclid ?? null : null,
  }));
  const paid = p.paidCurrent ? { [String(p.startCycle)]: new Date().toISOString() } : {};
  const paidAmounts = p.paidCurrent ? { [String(p.startCycle)]: quote.totalCents } : {};

  await ensureSchema();
  const q = sql();
  try {
    /* Tout ou rien : si une seule date se heurte à un rendez-vous pris
       entre-temps, la contrainte d'exclusion refuse, et aucune ligne de la
       série — ni l'abonnement — ne reste en base. */
    await q.transaction([
      q`INSERT INTO nivex_subscriptions (
          id, ref, manage_token, locale, status, plan_key, plan_name,
          visits_per_cycle, every_weeks, minutes_per_visit, grid_anchor, grid_hm,
          client_name, client_email, client_phone, address, city, postal_code, notes,
          cycle_cents, travel_fee_cents, travel_zone, currency, setup_minutes,
          start_cycle, start_done, paid_cycles, paid_amounts, created_by, call_first
        ) VALUES (
          ${id}, ${bookingRef().replace("NVX-", "ABO-")}, ${token(24)}, ${input.locale}, 'active', ${plan.key}, ${plan.fr.name},
          ${plan.visits}, ${plan.everyWeeks}, ${plan.minutesPerVisit}, ${grid.anchor}, ${grid.hm},
          ${input.name}, ${input.email}, ${input.phone}, ${input.address}, ${input.city},
          ${input.postalCode.toUpperCase()}, ${input.notes || null},
          ${quote.planCents}, ${quote.feePerVisitCents}, ${verdict.labelFr}, ${settings.currency}, 0,
          ${p.startCycle}, ${p.startDone}, ${JSON.stringify(paid)}::jsonb, ${JSON.stringify(paidAmounts)}::jsonb, ${p.createdBy}, ${callFirst}
        )`,
      q`INSERT INTO nivex_bookings (
          ref, manage_token, locale, status, client_name, client_email, client_phone,
          address, city, postal_code, notes, items, starts_at, ends_at,
          duration_minutes, setup_minutes, estimate_cents, currency, first_hour_free,
          travel_fee_cents, travel_zone, subscription_id, series_no,
          heard_from, utm_source, utm_medium, utm_campaign,
          referrer, landing_page, first_seen_at, visit_count, referral, referred_by, gclid
        )
        SELECT
          r.ref, r.manage_token, ${input.locale}, 'confirmed', ${input.name}, ${input.email}, ${input.phone},
          ${input.address}, ${input.city}, ${input.postalCode.toUpperCase()}, ${input.notes || null},
          ${JSON.stringify([{ key: plan.key, label, qty: 1 }])}::jsonb, r.starts_at, r.ends_at,
          ${plan.minutesPerVisit}, 0, 0, ${settings.currency}, false,
          0, ${verdict.labelFr}, ${id}::uuid, ${p.series},
          r.heard_from, r.utm_source, r.utm_medium, r.utm_campaign,
          r.referrer, r.landing_page, r.first_seen_at, r.visit_count, r.referral, r.referred_by, r.gclid
        FROM jsonb_to_recordset(${JSON.stringify(visits)}::jsonb) AS r(
          ref text, manage_token text, starts_at timestamptz, ends_at timestamptz,
          heard_from text, utm_source text, utm_medium text, utm_campaign text,
          referrer text, landing_page text, first_seen_at timestamptz, visit_count integer,
          referral text, referred_by text, gclid text
        )`,
    ]);
  } catch (e) {
    if (isOverlap(e)) throw new SubscriptionError("slot_taken");
    throw e;
  }

  const full = (await findSubscription(id))!;
  const origin = siteOrigin(p.host);
  const at = await ownerAccessToken().catch(() => null);

  if (at) {
    await calendarSeries(full, full.visits, at, settings, origin)
      .catch((e) => logEvent("subscription_calendar_failed", { ref: full.sub.ref, error: describe(e) }));
  } else {
    await logEvent("subscription_calendar_skipped", { ref: full.sub.ref, reason: "no_access_token" });
  }

  const emailSent = at
    ? await sendConfirmation(full, at, settings, origin, p.createdBy === "owner", undefined, { client: p.notify })
    : false;

  /* Les textos ne dépendent pas de Google : ils partent même si le compte
     est débranché. L'artisan n'est prévenu que de ce qu'il n'a pas fait. */
  const first = full.visits[0];
  if (first) {
    const l = full.sub.locale;
    await Promise.all([
      p.notify
        ? sendSms(full.sub.clientPhone, callFirst
            ? SMS.subscriptionReceived(l, planName(full.sub, l), smsWhen(first.startsAt, settings.timezone, l),
                `${origin}/${l}/abonnement/${full.sub.manageToken}`)
            : SMS.subscriptionConfirmed(l, planName(full.sub, l),
                smsWhen(first.startsAt, settings.timezone, l), rhythmPhrase(full.sub.everyWeeks, l),
                `${origin}/${l}/abonnement/${full.sub.manageToken}`), full.sub.ref)
        : Promise.resolve(false),
      p.createdBy === "client"
        ? sendSms(ownerSmsNumber(), SMS.owner.newSubscription(full.sub.clientName, planName(full.sub, "fr"),
            smsWhen(first.startsAt, settings.timezone, "fr"))
            + (callFirst ? SMS.owner.toCall(full.sub.travelZone || "Zone C", full.sub.clientPhone) : ""), full.sub.ref)
        : Promise.resolve(false),
    ]);
  }

  await logEvent("subscription_created", {
    ref: full.sub.ref, plan: plan.key, visits: p.starts.length, by: p.createdBy, email: emailSent, notify: p.notify,
  });
  return (await findSubscription(id))!;
}

function isOverlap(e: unknown): boolean {
  const msg = String((e as Error)?.message ?? e);
  return /duplicate key|unique|conflicting key value|exclusion constraint|23P01/i.test(msg);
}

function describe(e: unknown): string {
  if (e instanceof GoogleError) return `${e.op} — HTTP ${e.status} · ${e.body.slice(0, 300)}`;
  return String((e as Error)?.message ?? e).slice(0, 400);
}

/** Une visite qu'on n'a pas pu réclamer : marquée effectuée entre-temps, ou déjà annulée. */
async function isDone(id: string): Promise<boolean> {
  const rows = (await sql()`SELECT done_at FROM nivex_bookings WHERE id = ${id}`) as Row[];
  return Boolean(rows[0]?.done_at);
}

/* ============================ Agenda ============================ */

function summaryOf(sub: Subscription, n: VisitNumber | undefined): string {
  const rank = n ? ` ${n.index}/${sub.perCycle}` : "";
  return `NIVEX — ${sub.clientName} · ${planName(sub, "fr")}${rank}`;
}

/**
 * La description d'une visite dans l'agenda : de quoi partir sans ouvrir
 * le tableau de bord. L'événement commence à l'heure d'arrivée : le début de
 * la séance, ou un quart d'heure avant pour un abonné resté à l'ancien
 * déroulement, et la description le redit.
 */
function descriptionOf(sub: Subscription, v: Booking, n: VisitNumber | undefined, origin: string, tz: string): string {
  const amount = cycleAmount(sub.cycleCents, sub.feePerVisitCents, sub.perCycle);
  const arrival = new Date(v.startsAt.getTime() - v.setupMinutes * 60_000);
  const lines = [
    v.setupMinutes > 0
      ? `Arrivée : ${formatTimeIn(arrival, tz)} (${v.setupMinutes} min avant la séance, pour s'installer)`
      : `Arrivée : ${formatTimeIn(v.startsAt, tz)}, à l'heure du début`,
    `Séance : ${formatTimeIn(v.startsAt, tz)} – ${formatTimeIn(v.endsAt, tz)}`,
    "",
    `Formule : ${planName(sub, "fr")}`,
    n ? `Visite ${n.index}/${sub.perCycle} du cycle ${n.cycle}` : "Visite",
  ];
  if (n?.index === 1) {
    lines.push(`Paiement du cycle à cette visite : ${formatMoney(amount.totalCents, sub.currency, "fr")}`);
  }
  lines.push(
    "",
    `Client : ${sub.clientName}`,
    `Téléphone : ${sub.clientPhone}`,
    `Adresse : ${sub.address}, ${sub.city} ${sub.postalCode}`,
  );
  if (sub.notes) lines.push("", `Précisions : ${sub.notes}`);
  lines.push("", `Abonnement : ${sub.ref} · visite ${v.ref}`, `Tableau de bord : ${origin}/admin`);
  return lines.join("\n");
}

function locationOf(sub: Subscription): string {
  return `${sub.address}, ${sub.city}, QC ${sub.postalCode}`;
}

/** Quelques appels à la fois : Google limite le débit, et une série en compte une trentaine. */
async function eachLimit<T>(items: T[], n: number, fn: (x: T) => Promise<void>): Promise<void> {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) await fn(items[i++]);
  }));
}

/**
 * Pose une série dans l'agenda : un événement récurrent, puis chaque
 * occurrence retouchée pour porter son rang. Une occurrence sans visite —
 * une date sautée — est supprimée ; une visite sans occurrence — déplacée
 * avant d'être inscrite — reçoit son propre événement.
 */
async function calendarSeries(full: SubscriptionFull, rows: Booking[], at: string, s: Settings, origin: string): Promise<void> {
  const { sub, view } = full;
  const kept = rows.filter((v) => v.status !== "cancelled" && !v.googleEventId)
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  if (kept.length === 0) return;

  const grid = gridOf(sub, s.timezone);
  const firstIdx = gridIndexAfter(grid, new Date(kept[0].startsAt.getTime() - 1));
  const lastIdx = gridIndexAfter(grid, new Date(kept[kept.length - 1].startsAt.getTime() - 1));
  const firstGrid = gridDate(grid, firstIdx);
  const block = occupiedBlock({
    startsAt: firstGrid, endsAt: new Date(firstGrid.getTime() + sub.minutesPerVisit * 60_000), setupMinutes: sub.setupMinutes,
  });

  const ev = await createRecurringEvent(at, {
    calendarId: s.calendarId,
    summary: summaryOf(sub, undefined),
    description: descriptionOf(sub, kept[0], undefined, origin, s.timezone),
    location: locationOf(sub),
    start: block.start.toISOString(),
    end: block.end.toISOString(),
    timeZone: s.timezone,
    rrule: `RRULE:FREQ=WEEKLY;INTERVAL=${sub.everyWeeks};COUNT=${lastIdx - firstIdx + 1}`,
  });

  const instances = await listInstances(at, s.calendarId, ev.id);
  const byStart = new Map(kept.map((v) => [occupiedBlock(v).start.getTime(), v]));
  const matched = new Set<string>();

  await eachLimit(instances, 4, async (inst) => {
    const v = byStart.get(new Date(inst.originalStart).getTime());
    if (!v) {
      await deleteEvent(at, s.calendarId, inst.id).catch(() => {});
      return;
    }
    matched.add(v.id);
    await sql()`UPDATE nivex_bookings SET google_event_id = ${inst.id}, google_series_id = ${ev.id} WHERE id = ${v.id}`;
    v.googleEventId = inst.id;
    v.googleSeriesId = ev.id;
    await patchEvent(at, s.calendarId, inst.id, {
      summary: summaryOf(sub, view.numbers.get(v.id)),
      description: descriptionOf(sub, v, view.numbers.get(v.id), origin, s.timezone),
    }).catch((e) => logEvent("subscription_patch_failed", { ref: v.ref, error: describe(e) }));
  });

  await eachLimit(kept.filter((v) => !matched.has(v.id)), 3, (v) => calendarSingle(full, v, at, s, origin));
}

/** Une visite hors de la série récurrente — un remplacement, un déplacement d'avant l'inscription. */
async function calendarSingle(full: SubscriptionFull, v: Booking, at: string, s: Settings, origin: string): Promise<void> {
  const n = full.view.numbers.get(v.id);
  const block = occupiedBlock(v);
  try {
    const ev = await createEvent(at, {
      calendarId: s.calendarId,
      summary: summaryOf(full.sub, n),
      description: descriptionOf(full.sub, v, n, origin, s.timezone),
      location: locationOf(full.sub),
      start: block.start.toISOString(),
      end: block.end.toISOString(),
      timeZone: s.timezone,
    });
    await sql()`UPDATE nivex_bookings SET google_event_id = ${ev.id} WHERE id = ${v.id}`;
    v.googleEventId = ev.id;
  } catch (e) {
    await logEvent("subscription_calendar_failed", { ref: v.ref, error: describe(e) });
  }
}

/**
 * Met l'événement d'une visite à son heure, son rang et sa description.
 *
 * Retouché sur place, vérifié, sinon remplacé, jamais doublé : voir
 * `moveEvent`. La base suit. Un événement recréé hors de la série n'en porte
 * plus l'identifiant, pour que la fin ou la suppression de l'abonnement le
 * retire à part ; une visite dont l'ancien événement est parti sans que le
 * nouveau puisse naître redevient « hors agenda », et se rattrape.
 *
 * Un événement resté à l'ancienne heure marque la visite
 * (`calendar_stale_at`) : l'onglet le signale, et la tâche du matin réessaie.
 * La marque tombe dès que l'événement est à l'heure.
 */
async function placeVisitEvent(full: SubscriptionFull, v: Booking, at: string, s: Settings, origin: string): Promise<EventMove> {
  const n = full.view.numbers.get(v.id);
  const block = occupiedBlock(v);
  let r = await moveEvent(at, s.calendarId, v.googleEventId, {
    summary: summaryOf(full.sub, n),
    description: descriptionOf(full.sub, v, n, origin, s.timezone),
    location: locationOf(full.sub),
    start: block.start.toISOString(), end: block.end.toISOString(), timeZone: s.timezone,
  });

  /* La marque est un signal, pas une garantie : une base qui hoquette ici
     ne doit pas faire échouer un déplacement déjà écrit. */
  const mark = (stale: boolean) => (stale
    ? sql()`UPDATE nivex_bookings SET calendar_stale_at = now() WHERE id = ${v.id}`
    : sql()`UPDATE nivex_bookings SET calendar_stale_at = NULL WHERE id = ${v.id}`).catch(() => {});
  if (r.status === "moved") {
    if (v.calendarStaleAt) await mark(false);
    v.calendarStaleAt = null;
  } else if (r.status === "failed" && r.stale) {
    await mark(true);
  } else {
    const id = r.status === "failed" ? null : r.eventId;
    /* Sans événement du tout, la visite reste marquée : la tâche du matin
       le recréera. */
    const staleAt = r.status === "failed" ? new Date().toISOString() : null;
    try {
      /* Seulement si personne n'a remplacé l'événement entre-temps : deux
         gestes croisés sur la même visite créeraient sinon deux événements. */
      const kept = (await sql()`
        UPDATE nivex_bookings SET google_event_id = ${id}, google_series_id = NULL, calendar_stale_at = ${staleAt}
        WHERE id = ${v.id} AND google_event_id IS NOT DISTINCT FROM ${v.googleEventId}
        RETURNING id`) as Row[];
      if (kept.length === 0) {
        if (id) await deleteEvent(at, s.calendarId, id, { notify: false }).catch(() => {});
        await mark(true);
        r = { status: "failed", eventId: null, stale: true, error: "un autre geste a retouché cette visite en même temps" };
      } else {
        v.googleEventId = id;
        v.googleSeriesId = null;
        v.calendarStaleAt = staleAt ? new Date(staleAt) : null;
      }
    } catch (e) {
      /* La base n'a pas pu noter le nouvel événement : il serait orphelin. */
      if (id) await deleteEvent(at, s.calendarId, id, { notify: false }).catch(() => {});
      r = { status: "failed", eventId: null, stale: false, error: `base : ${describe(e)}` };
    }
  }
  if (r.status !== "moved") {
    await logEvent("subscription_calendar_move", {
      ref: v.ref, status: r.status,
      ...(r.status === "replaced" ? { reason: r.reason } : r.status === "failed" ? { error: r.error, stale: r.stale } : {}),
    }).catch(() => {});
  }
  return r;
}

/**
 * Remet à jour le rang de chaque visite à venir dans l'agenda.
 *
 * Une annulation fait reculer toutes les visites suivantes d'un rang : la
 * troisième devient la deuxième, et le « 3/4 » affiché doit suivre. Avec
 * `times`, l'heure aussi, visite par visite (`placeVisitEvent`). `skip` : la
 * visite qu'on vient de déplacer, déjà à jour.
 */
async function renumberCalendar(
  full: SubscriptionFull, at: string, s: Settings, origin: string, opts: { times?: boolean; skip?: string } = {},
): Promise<number> {
  const now = Date.now();
  const future = full.visits.filter((v) =>
    v.status !== "cancelled" && v.googleEventId && v.endsAt.getTime() > now && v.id !== opts.skip);
  /* Les retouches manquées ; un événement effacé à la main n'en est pas une. */
  let failed = 0;
  if (opts.times) {
    await eachLimit(future, 2, async (v) => {
      if ((await placeVisitEvent(full, v, at, s, origin)).status === "failed") failed++;
    });
    return failed;
  }
  await eachLimit(future, 4, async (v) => {
    const n = full.view.numbers.get(v.id);
    await withRetry(() => patchEvent(at, s.calendarId, v.googleEventId!, {
      summary: summaryOf(full.sub, n),
      description: descriptionOf(full.sub, v, n, origin, s.timezone),
    })).catch((e) => {
      if (!goneGoogleError(e)) failed++;
      return logEvent("subscription_patch_failed", { ref: v.ref, error: describe(e) });
    });
  });
  return failed;
}

/* ============================ Créneaux refusés ============================ */

/** Les identifiants Google d'un abonnement. Pour ses visites, la base fait foi, pas l'agenda. */
function homeOf(full: SubscriptionFull) {
  const ids = (xs: (string | null)[]) => [...new Set(xs.filter((x): x is string => Boolean(x)))];
  return {
    subscriptionId: full.sub.id,
    eventIds: ids(full.visits.map((v) => v.googleEventId)),
    seriesIds: ids(full.visits.map((v) => v.googleSeriesId)),
  };
}

/**
 * Ce qui occupe l'artisan autour d'une visite qu'on place ou qu'on déplace.
 *
 * La visite elle-même ne compte pas, ni aucun événement Google de son
 * abonnement : un événement resté à l'ancienne heure — Google qui n'avait
 * pas suivi un déplacement — bloquait jusqu'ici le créneau qu'il aurait dû
 * libérer. Les autres visites de l'abonnement comptent par leur ligne en
 * base, sans battement de route : même adresse.
 */
async function visitOccupations(
  full: SubscriptionFull, at: string | null, settings: Settings, timeMin: Date, timeMax: Date, excludeId?: string,
): Promise<Occupation[]> {
  return loadOccupations({ accessToken: at, settings, timeMin, timeMax, excludeId, home: homeOf(full) });
}

const WEEKDAYS_FR = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];

/** « 18 h », « 18 h 30 », pour des minutes depuis minuit. */
function hmFr(minutes: number): string {
  const h = Math.floor(minutes / 60), m = minutes % 60;
  return m ? `${h} h ${String(m).padStart(2, "0")}` : `${h} h`;
}

/** L'heure d'un instant, lue à l'heure de l'artisan. */
function hourFr(t: number, tz: string): string {
  const w = toWall(new Date(t), tz);
  return hmFr(w.hour * 60 + w.minute);
}

/** « ven. 13 nov. » */
function dayFr(t: number, tz: string): string {
  return new Intl.DateTimeFormat("fr-CA", { timeZone: tz, weekday: "short", day: "numeric", month: "short" }).format(new Date(t));
}

/**
 * La première visite à venir dont le rangement, avec `minutes` d'arrivée
 * anticipée, finirait après la fermeture du jour alors que la séance seule y
 * tient. Une visite déjà hors de l'horaire (l'horaire a changé depuis) ne
 * compte pas : la case n'y change rien.
 */
export function packsAfterClosing(visits: Booking[], minutes: number, s: Settings, now = new Date()): Booking | null {
  const problem = (v: Booking, setup: number) =>
    slotVerdict(v.startsAt.getTime(), v.durationMinutes, [], s, now, { checkLead: false, setupMinutes: setup }).problem;
  return visits
    .filter((v) => v.status === "confirmed" && !v.doneAt && v.startsAt.getTime() > now.getTime())
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())
    .find((v) => problem(v, minutes) === "closed" && problem(v, 0) !== "closed") ?? null;
}

/** Pourquoi la case « arrivée 15 min avant » ne se coche pas, et quelle visite avancer. */
export function packingRefusal(v: Pick<Booking, "startsAt" | "endsAt">, minutes: number, tz: string): string {
  const end = v.endsAt.getTime();
  return `La visite du ${dayFr(v.startsAt.getTime(), tz)} finit à ${hourFr(end, tz)} : avec l'arrivée ${minutes} min `
    + `avant, le rangement irait jusqu'à ${hourFr(end + minutes * 60_000, tz)}, après la fermeture. `
    + `Avancez-la d'abord de ${minutes} min.`;
}

/** Les rangs d'un abonnement, « 3/4 », par visite. */
function rankLabels(full: SubscriptionFull): Map<string, string> {
  return new Map([...full.view.numbers].map(([id, n]) => [id, `${n.index}/${full.sub.perCycle}`]));
}

/**
 * Pourquoi un créneau est refusé, en clair, pour l'artisan : hors de
 * l'horaire (et quel horaire), en conflit avec tel rendez-vous ou tel
 * événement de son agenda (et à quelle heure), ou trop près d'un autre pour
 * la route. Jamais montré au client : la phrase peut nommer un autre client.
 */
export function refusalText(v: SlotVerdict, c: {
  tz: string; bufferMinutes: number; durationMinutes: number; ranks?: Map<string, string>;
  /** La marge de trajet des séances entreprises, en minutes (1 h par défaut). */
  proTravelMinutes?: number;
}): string {
  switch (v.problem) {
    case null: return "";
    case "invalid": return "Date ou heure invalide.";
    case "lead": return "Trop proche : le délai de prévenance n'est pas respecté.";
    case "closed": {
      const day = WEEKDAYS_FR[v.weekday] ?? "";
      if (!v.open || !v.close) return `Hors de l'horaire : la maison est fermée le ${day}.`;
      const length = minutesToText(c.durationMinutes, "fr");
      const latest = parseHM(v.close) - c.durationMinutes - v.setup;
      const open = hmFr(parseHM(v.open)), close = hmFr(parseHM(v.close));
      /* Un abonné « arrivée 15 min avant » range après la séance : on finit
         à la fermeture au plus tard. */
      const packing = v.setup > 0 ? `, rangement de ${v.setup} min compris` : "";
      if (latest < parseHM(v.open)) {
        return `Hors de l'horaire : le ${day}, de ${open} à ${close}, une visite de ${length} ne tient pas${packing}.`;
      }
      return `Hors de l'horaire : le ${day}, une visite de ${length} se place entre ${open} et ${close}${packing}, `
        + `donc au plus tard à ${hmFr(latest)}.`;
    }
    case "busy": {
      const o = v.with;
      const who = o.who;
      let what: string;
      let start = o.start, end = o.end;
      if (who?.kind === "booking") {
        /* L'heure de la séance, pas celle de l'arrivée anticipée. */
        start = who.startsAt;
        end = who.endsAt;
        const rank = c.ranks?.get(who.id);
        what = o.sameHome
          ? `la visite${rank ? ` ${rank}` : ""} de ce même abonnement`
          : `${who.subscriptionId ? "la visite d'abonné" : "la séance"} de ${who.name} (${who.ref})`;
      } else if (who?.kind === "calendar") {
        what = who.summary ? `« ${who.summary} », dans votre agenda Google` : "un événement de votre agenda Google";
      } else if (who?.kind === "pro") {
        /* Une séance NIVEX Pro : l'heure de la séance, et la marge de trajet
           de part et d'autre (réglée dans l'onglet Entreprises). */
        const when = `${dayFr(who.startsAt, c.tz)}, ${hourFr(who.startsAt, c.tz)} – ${hourFr(who.endsAt, c.tz)}`;
        return v.overlap
          ? `Conflit avec la séance entreprise chez ${who.name}, ${when}.`
          : `Trop près de la séance entreprise chez ${who.name}, ${when} : il faut ${hoursText(proTravelOf(c.proTravelMinutes))} avant et après, pour la route.`;
      } else if (who?.kind === "pickup") {
        what = `la tournée de ${who.leg === "pickup" ? "collecte" : "livraison"} de ${who.name} (${who.ref})`;
      } else {
        what = "un autre rendez-vous";
      }
      /* Par jours de calendrier : le jour du changement d'heure dure 25 h. */
      const span = who?.kind === "calendar" && who.allDay
        ? (dateKey(new Date(start), c.tz) !== dateKey(new Date(end - 1), c.tz)
          ? `du ${dayFr(start, c.tz)} au ${dayFr(end - 1, c.tz)}`
          : `toute la journée du ${dayFr(start, c.tz)}`)
        : `${dayFr(start, c.tz)}, ${hourFr(start, c.tz)} – ${hourFr(end, c.tz)}`;
      /* Les deux séances se touchent sans se chevaucher : c'est l'arrivée
         anticipée qui les fait se gêner, et il faut le dire. */
      const why = v.arrival > 0 ? `${span}, en comptant l'arrivée ${v.arrival} min avant` : span;
      /* « sam. 14 nov. » finit déjà la phrase : pas de second point. */
      return v.overlap
        ? `Conflit avec ${what}, ${why}${why.endsWith(".") ? "" : "."}`
        : `Trop près de ${what}, ${why} : il faut ${c.bufferMinutes} min entre deux rendez-vous, pour la route.`;
    }
  }
}

/* ============================ Courriels ============================ */

function emailBase(full: SubscriptionFull, s: Settings, origin: string, visits?: Date[]): SubscriptionEmailData {
  const { sub } = full;
  const amount = cycleAmount(sub.cycleCents, sub.feePerVisitCents, sub.perCycle);
  const upcoming = visits ?? full.visits
    .filter((v) => v.status !== "cancelled" && v.startsAt.getTime() > Date.now())
    .map((v) => v.startsAt);
  return {
    ref: sub.ref, locale: sub.locale,
    clientName: sub.clientName, clientEmail: sub.clientEmail, clientPhone: sub.clientPhone,
    address: sub.address, city: sub.city, postalCode: sub.postalCode, notes: sub.notes,
    planName: planName(sub, sub.locale),
    perCycle: sub.perCycle, everyWeeks: sub.everyWeeks, minutesPerVisit: sub.minutesPerVisit,
    setupMinutes: sub.setupMinutes,
    visits: upcoming,
    planCents: amount.planCents, travelCents: amount.travelCents, totalCents: amount.totalCents,
    feePerVisitCents: sub.feePerVisitCents, travelZone: sub.travelZone,
    currency: sub.currency, timezone: s.timezone,
    manageUrl: `${origin}/${sub.locale}/abonnement/${sub.manageToken}`,
    siteUrl: origin, businessPhone: PHONE, businessEmail: contactEmail(),
    callFirst: subAwaitingCall(sub),
  };
}

/**
 * « Client appelé, abonnement confirmé » (onglet Abonnés, 30 décembre
 * 2026) : un abonnement pris en zone C attend l'appel de l'artisan ; ce
 * geste le confirme et envoie au client sa confirmation d'abonnement,
 * courriel et texto. Une fois seulement : la note se pose avec le contrôle.
 */
export async function confirmSubscriptionCall(subId: string, host?: string | null): Promise<{ ok: boolean; already: boolean; emailSent: boolean; error: string | null }> {
  const rows = (await sql()`
    UPDATE nivex_subscriptions SET call_confirmed_at = now()
    WHERE id = ${subId} AND call_first AND call_confirmed_at IS NULL AND status = 'active'
    RETURNING id`) as Row[];
  if (!rows[0]) return { ok: true, already: true, emailSent: false, error: null };
  const full = await findSubscription(subId);
  if (!full) return { ok: false, already: false, emailSent: false, error: "Abonnement introuvable." };
  const settings = await getSettingsStrict();
  const origin = siteOrigin(host);
  const at = await ownerAccessToken().catch(() => null);
  const emailSent = at ? await sendConfirmation(full, at, settings, origin, false, undefined, { owner: false }) : false;
  const first = full.visits.find((v) => v.status === "confirmed" && v.startsAt.getTime() > Date.now());
  if (first) {
    const l = full.sub.locale;
    await sendSms(full.sub.clientPhone, SMS.subscriptionConfirmed(l, planName(full.sub, l),
      smsWhen(first.startsAt, settings.timezone, l), rhythmPhrase(full.sub.everyWeeks, l),
      `${origin}/${l}/abonnement/${full.sub.manageToken}`), full.sub.ref);
  }
  await logEvent("subscription_call_confirmed", { ref: full.sub.ref, email: emailSent });
  return {
    ok: true, already: false, emailSent,
    error: emailSent ? null : "L'abonnement est confirmé, mais le courriel n'est pas parti. Vérifiez la connexion Google, puis « Envoyer la confirmation au client ».",
  };
}

function visitData(full: SubscriptionFull, v: Booking, s: Settings, origin: string): VisitEmailData {
  const n = full.view.numbers.get(v.id) ?? { cycle: full.view.currentCycle, index: 1 };
  return {
    ...emailBase(full, s, origin),
    /* Une visite garde l'arrivée qu'on lui a annoncée, même si la case de
       l'abonné a changé depuis. */
    setupMinutes: v.setupMinutes,
    startsAt: v.startsAt, cycle: n.cycle, index: n.index,
    paymentDue: n.index === 1 && !full.sub.paidCycles[String(n.cycle)],
  };
}

async function send(
  at: string, s: Settings, to: { email: string; name?: string }, m: { subject: string; html: string; text: string },
  replyTo?: string, failure = "subscription_email_failed",
): Promise<boolean> {
  try {
    await sendGmail(at, {
      to: to.email, toName: to.name, subject: m.subject, html: m.html, text: m.text,
      fromName: s.businessName || "NIVEX", replyTo: replyTo ?? contactEmail(),
    });
    return true;
  } catch (e) {
    await logEvent(failure, { to: to.email === REQUEST_INBOX ? "owner" : "client", error: describe(e) });
    return false;
  }
}

/**
 * La confirmation au client et la fiche à l'artisan. Vrai si le client l'a
 * reçue. `client: false` (« Avertir le client » décochée) : la fiche seule,
 * qui le dit. `owner: false` : le client seul, pour le bouton « Envoyer la
 * confirmation au client ». Chaque visite annoncée note le courriel.
 */
async function sendConfirmation(
  full: SubscriptionFull, at: string, s: Settings, origin: string, byOwner: boolean, visits?: Date[],
  to: { client?: boolean; owner?: boolean } = {},
): Promise<boolean> {
  const client = to.client !== false, owner = to.owner !== false;
  const d = emailBase(full, s, origin, visits);
  if (d.visits.length === 0) return false;
  const [ok] = await Promise.all([
    client ? send(at, s, { email: full.sub.clientEmail, name: full.sub.clientName }, subscriptionConfirmation(d)) : Promise.resolve(false),
    owner
      ? send(at, s, { email: REQUEST_INBOX }, subscriptionOwnerNotification({ ...d, planName: planName(full.sub, "fr") }, byOwner, !client), full.sub.clientEmail)
      : Promise.resolve(false),
  ]);
  if (ok) {
    await sql()`UPDATE nivex_bookings SET email_sent = true WHERE subscription_id = ${full.sub.id}`.catch(() => {});
    const told = new Set(d.visits.map((x) => x.getTime()));
    await noteClientEmail(full.visits
      .filter((v) => v.status === "confirmed" && told.has(v.startsAt.getTime()))
      .map((v) => ({ id: v.id, for: v.startsAt })), "confirmation");
  }
  return ok;
}

/* ============================ Visites ============================ */

/**
 * Pose une visite de remplacement après la dernière, sur la grille.
 *
 * Le premier créneau libre parmi les `MAKEUP_SEARCH_STEPS` suivants. La
 * visite due a déjà été comptée « à replacer » par l'annulation ; elle se
 * décompte ici, dans la même instruction que le remplacement. Si aucun
 * créneau n'est libre, ou si quoi que ce soit échoue en chemin, elle reste
 * « à replacer », et l'artisan la voit en tête de l'onglet Abonnés.
 */
async function appendMakeup(full: SubscriptionFull, s: Settings, at: string | null): Promise<Booking | null> {
  const { sub } = full;
  const kept = full.visits.filter((v) => v.status !== "cancelled");
  if (kept.length === 0) return null;

  /* Après la toute dernière date de la série, annulées comprises : quand la
     visite annulée était la dernière, son créneau vient de se libérer, et
     le remplacement ne doit pas retomber dessus. Jamais dans le passé non
     plus, ni sous le délai de prévenance : une dernière visite manquée,
     annulée deux semaines plus tard, se remplacerait sinon à une date déjà
     passée, annoncée au client par texto. */
  const lastAt = new Date(Math.max(...full.visits.map((v) => v.startsAt.getTime())));
  const grid = gridOf(sub, s.timezone);
  const from = renewalFrom(grid, lastAt, new Date(Date.now() + s.leadHours * 3600_000));
  const candidates = gridDates(grid, from, MAKEUP_SEARCH_STEPS);
  const busy = await loadBusyRange({
    accessToken: at, settings: s,
    timeMin: new Date(candidates[0].getTime() - DAY),
    timeMax: seriesSpanEnd(candidates, sub.minutesPerVisit),
  });
  const series = Math.max(...kept.map((v) => v.seriesNo ?? 1));

  for (const when of candidates) {
    if (slotProblem(when.getTime(), sub.minutesPerVisit, busy, s, new Date(), { checkLead: false, setupMinutes: sub.setupMinutes })) continue;
    try {
      const rows = (await sql()`
        WITH ins AS (
          INSERT INTO nivex_bookings (
            ref, manage_token, locale, status, client_name, client_email, client_phone,
            address, city, postal_code, notes, items, starts_at, ends_at,
            duration_minutes, setup_minutes, estimate_cents, currency, first_hour_free,
            travel_fee_cents, travel_zone, subscription_id, series_no, makeup, email_sent
          ) VALUES (
            ${bookingRef()}, ${token(24)}, ${sub.locale}, 'confirmed', ${sub.clientName}, ${sub.clientEmail}, ${sub.clientPhone},
            ${sub.address}, ${sub.city}, ${sub.postalCode}, ${sub.notes},
            ${JSON.stringify([{ key: sub.planKey, label: `Abonnement ${planName(sub, "fr")}`, qty: 1 }])}::jsonb,
            ${when.toISOString()}, ${new Date(when.getTime() + sub.minutesPerVisit * 60_000).toISOString()},
            ${sub.minutesPerVisit}, ${sub.setupMinutes}, 0, ${sub.currency}, false,
            0, ${sub.travelZone}, ${sub.id}, ${series}, true, true
          ) RETURNING *
        ), placed AS (
          UPDATE nivex_subscriptions SET pending_makeups = greatest(0, pending_makeups - 1)
          WHERE id = ${sub.id} AND EXISTS (SELECT 1 FROM ins)
        )
        SELECT * FROM ins`) as Row[];
      return hydrate(rows[0]);
    } catch (e) {
      if (!isOverlap(e)) throw e;
    }
  }

  return null;
}

/**
 * Annule une visite, sans toucher au reste de la série.
 *
 * Elle sort du compte du cycle, une visite la remplace en fin de série, son
 * occurrence disparaît de l'agenda, et les rangs suivants se recalculent.
 */
export async function cancelVisit(
  b: Booking, by: "client" | "owner", host?: string | null, opts: { notify?: boolean } = {},
): Promise<{ replacement: Booking | null }> {
  /* Le client qui annule reçoit toujours son avis ; l'artisan choisit
     (« Avertir le client », décochée par défaut). */
  const notify = by === "client" || opts.notify !== false;
  /* L'heure annulée, telle que le client la connaît : une visite que
     l'artisan a déplacée sans l'avertir garde, pour lui, l'heure de son
     dernier courriel. Le client, lui, annule depuis sa page, qui montre
     l'heure actuelle. */
  const told = by === "owner" ? b.clientEmailedFor ?? b.startsAt : b.startsAt;
  if (b.status === "cancelled") return { replacement: null };
  if (b.doneAt) throw new SubscriptionError("done");
  const settings = await getSettingsStrict();
  const before = await findSubscription(b.subscriptionId!);
  if (!before) throw new SubscriptionError("not_found");
  if (by === "client" && !canSubscriberChange(b.startsAt, settings.timezone)) throw new SubscriptionError("too_late");

  /* La visite se réclame avant tout : de deux annulations simultanées — le
     client et l'artisan, deux onglets —, une seule passe, et une seule pose
     un remplacement et prévient le client. La visite due se compte « à
     replacer » dans la même instruction ; si la suite échoue, l'artisan la
     voit dans l'onglet Abonnés au lieu qu'elle se perde. */
  const claim = (await sql()`
    WITH c AS (
      UPDATE nivex_bookings SET status = 'cancelled', cancelled_at = now()
      WHERE id = ${b.id} AND status = 'confirmed' AND done_at IS NULL
      RETURNING subscription_id
    ), owed AS (
      UPDATE nivex_subscriptions SET pending_makeups = pending_makeups + 1
      WHERE id IN (SELECT subscription_id FROM c) AND status = 'active'
      RETURNING id
    )
    SELECT (SELECT count(*) FROM c)::int AS claimed, (SELECT count(*) FROM owed)::int AS owed`) as Row[];
  if (!Number(claim[0]?.claimed)) {
    if (await isDone(b.id)) throw new SubscriptionError("done");
    return { replacement: null };
  }
  await withdrawSoonText(b).catch(() => false);

  const at = await ownerAccessToken().catch(() => null);
  const afterCancel = await loadFull(before.sub);
  const replacement = Number(claim[0]?.owed)
    ? await appendMakeup(afterCancel, settings, at).catch(async (e) => {
        await logEvent("subscription_makeup_failed", { ref: b.ref, error: describe(e) });
        return null;
      })
    : null;
  const full = await loadFull(before.sub);
  const origin = siteOrigin(host);

  if (at) {
    if (b.googleEventId) {
      await deleteEvent(at, settings.calendarId, b.googleEventId)
        .catch((e) => logEvent("calendar_delete_failed", { ref: b.ref, error: describe(e) }));
    }
    const fresh = replacement ? full.visits.find((v) => v.id === replacement.id) : null;
    if (fresh) await calendarSingle(full, fresh, at, settings, origin);
    await renumberCalendar(full, at, settings, origin);

    const change: VisitChange = { kind: "cancelled", replacement: replacement?.startsAt ?? null };
    const d = visitData(before, { ...b, startsAt: told }, settings, origin);
    if (notify) {
      if (await send(at, settings, { email: b.clientEmail, name: b.clientName }, visitChanged(d, change))) {
        await noteClientEmail([{ id: b.id, for: null }], "cancelled");
        if (replacement) await noteClientEmail([{ id: replacement.id, for: replacement.startsAt }], "replacement");
      }
    }
    if (by === "client") {
      await send(at, settings, { email: REQUEST_INBOX }, ownerVisitChanged({ ...d, planName: planName(before.sub, "fr") }, change), b.clientEmail);
    } else if (!notify) {
      const when = (x: Date) => formatDateTime(x, settings.timezone, "fr");
      await send(at, settings, { email: REQUEST_INBOX }, ownerQuietChange({
        clientName: b.clientName, what: "visite annulée", siteUrl: origin, businessEmail: contactEmail(),
        lines: [
          `Visite de ${b.clientName} du ${when(b.startsAt)} annulée, sans avertir le client.`,
          replacement
            ? `Une visite de remplacement est posée en fin de série : ${when(replacement.startsAt)}.`
            : "Aucun créneau libre n'a été trouvé en fin de série : la visite est à replacer depuis l'onglet Abonnés.",
        ],
      }), b.clientEmail);
    }
  }

  /* Le client reçoit le texto, sauf si l'artisan a choisi de ne pas
     l'avertir ; l'artisan, quand le client a annulé. */
  const l = b.locale;
  if (notify) {
    await sendSms(b.clientPhone, SMS.visitCancelled(l, smsWhen(told, settings.timezone, l),
      replacement ? smsWhen(replacement.startsAt, settings.timezone, l) : null), b.ref);
  }
  if (by === "client") {
    await sendSms(ownerSmsNumber(), SMS.owner.cancelled(b.clientName, smsWhen(b.startsAt, settings.timezone, "fr")), b.ref);
  }

  await logEvent("subscription_visit_cancelled", {
    ref: b.ref, subscription: before.sub.ref, by, notify, replacement: replacement?.startsAt.toISOString() ?? null,
  });
  return { replacement };
}

/**
 * Un déplacement fait : la visite à sa nouvelle heure, ce qu'est devenu son
 * événement Google, et `offline` quand Google n'a pas pu être joint (rien
 * n'a été retouché ; la visite est marquée, et se rattrape).
 */
export type VisitMoved = { visit: Booking; calendar: EventMove | null; offline: boolean };

/**
 * Remet l'événement Google d'une visite à l'heure de la base, sans message à
 * personne : le bouton « Remettre à l'heure » de l'onglet Abonnés, le même
 * déplacement refait à la même heure, et la tâche du matin.
 */
export async function syncVisitCalendar(b: Booking, host?: string | null): Promise<VisitMoved> {
  const idle: VisitMoved = { visit: b, calendar: null, offline: false };
  if (!b.subscriptionId || b.status === "cancelled" || b.doneAt || b.endsAt.getTime() <= Date.now()) return idle;
  const settings = await getSettingsStrict();
  const [full, at] = await Promise.all([findSubscription(b.subscriptionId), ownerAccessToken().catch(() => null)]);
  const v = full?.visits.find((x) => x.id === b.id);
  if (!full || !v) return idle;
  if (!at) return { visit: v, calendar: null, offline: true };
  return { visit: v, calendar: await placeVisitEvent(full, v, at, settings, siteOrigin(host)), offline: false };
}

/**
 * Déplace une visite. Les autres ne bougent pas ; les rangs suivent l'ordre
 * des dates. L'événement Google de la visite suit seul, retouché sur place
 * puis vérifié, sinon remplacé : jamais de doublon, et l'ancien créneau se
 * libère (`placeVisitEvent`). Les autres événements ne reçoivent que leur
 * nouveau rang.
 *
 * L'artisan place où il veut, deux visites dans la même semaine comprises,
 * tant que le créneau est dans l'horaire et libre. Un refus dit pourquoi
 * (`detail`, pour lui seul).
 */
export async function moveVisit(
  b: Booking, to: Date, by: "client" | "owner", host?: string | null, opts: { notify?: boolean } = {},
): Promise<VisitMoved> {
  /* Le client qui déplace reçoit toujours son avis ; l'artisan choisit
     (« Avertir le client », décochée par défaut depuis le 27 novembre 2026 :
     dix déplacements valaient dix courriels et dix textos). */
  const notify = by === "client" || opts.notify !== false;
  if (b.status === "cancelled") throw new SubscriptionError("ended");
  if (b.doneAt) throw new SubscriptionError("done");
  if (!Number.isFinite(to.getTime())) throw new SubscriptionError("invalid_slot", [], [], "Date ou heure invalide.");
  const settings = await getSettingsStrict();
  const tz = settings.timezone;

  /* La même heure : rien ne bouge, et personne n'est prévenu d'un changement
     qui n'en est pas un. L'artisan s'en sert pour remettre l'agenda à l'heure
     de la visite, si Google n'avait pas suivi : seul l'événement est
     retouché, sans message à personne. */
  if (to.getTime() === b.startsAt.getTime()) {
    if (by === "client") return { visit: b, calendar: null, offline: false };
    return syncVisitCalendar(b, host);
  }
  if (by === "client" && !canSubscriberChange(b.startsAt, tz)) throw new SubscriptionError("too_late");

  /* Un abonnement terminé ne reprend pas vie par une visite restée en
     arrière. */
  const current = await findSubscription(b.subscriptionId!);
  if (!current) throw new SubscriptionError("not_found");
  if (current.sub.status !== "active") throw new SubscriptionError("ended");

  /* Le client ne choisit que ce que son calendrier lui propose : une heure de
     la grille, jusqu'à l'horizon élargi autour de sa visite. Sans ce
     contrôle, une requête faite à la main pouvait reporter une visite en
     2028 : elle devenait la dernière de la série, et la fin de série comme
     le renouvellement se calculaient de là. L'artisan, lui, place où il
     veut, mais jamais dans le passé : le client serait prévenu d'une visite
     qui ne peut plus avoir lieu. */
  if (by === "client") {
    const reach = moveHorizonDays(dateKey(new Date(), tz), dateKey(b.startsAt, tz), settings.horizonDays);
    if (to.getTime() >= horizonEnd({ ...settings, horizonDays: reach }) || !onSlotGrid(to.getTime(), settings)) {
      throw new SubscriptionError("invalid_slot");
    }
  } else if (to.getTime() <= Date.now()) {
    throw new SubscriptionError("past", [], [], "Cette date est déjà passée : une visite se déplace vers une date à venir.");
  }

  const at = await ownerAccessToken().catch(() => null);
  const busy = await visitOccupations(current, at, settings, new Date(to.getTime() - DAY), new Date(to.getTime() + 2 * DAY), b.id);
  const verdict = slotVerdict(to.getTime(), b.durationMinutes, busy, settings, new Date(), {
    checkLead: by === "client", setupMinutes: b.setupMinutes,
  });
  if (verdict.problem) {
    throw new SubscriptionError("invalid_slot", [], [], by === "owner"
      ? refusalText(verdict, {
          tz, bufferMinutes: settings.bufferMinutes, durationMinutes: b.durationMinutes, ranks: rankLabels(current),
          proTravelMinutes: settings.proTravelMinutes,
        })
      : undefined);
  }

  /* Une visite annulée ou marquée effectuée entre la lecture et l'écriture ne
     se déplace pas : sans ce contrôle, le client recevrait l'annonce d'un
     déplacement pour une visite qui n'a plus lieu. */
  const end = new Date(to.getTime() + b.durationMinutes * 60_000);
  let updated: Row[];
  try {
    updated = (await sql()`
      UPDATE nivex_bookings
      SET starts_at = ${to.toISOString()}, ends_at = ${end.toISOString()}, reminder_sent_at = NULL, sms_reminded_at = NULL
      WHERE id = ${b.id} AND status = 'confirmed' AND done_at IS NULL
      RETURNING id`) as Row[];
  } catch (e) {
    if (isOverlap(e)) throw new SubscriptionError("slot_taken");
    throw e;
  }
  if (updated.length === 0) throw new SubscriptionError((await isDone(b.id)) ? "done" : "ended");

  const full = (await findSubscription(b.subscriptionId!))!;
  const moved = full.visits.find((v) => v.id === b.id)!;
  const origin = siteOrigin(host);
  /* L'ancienne date, telle que le client la connaît : après des
     déplacements faits sans l'avertir, celle de son dernier courriel. Le
     client, lui, déplace depuis sa page, qui montre l'heure actuelle. */
  const told = by === "owner" ? b.clientEmailedFor ?? b.startsAt : b.startsAt;
  /* Une visite ramenée, avertissement coché, à l'heure que le client
     connaît déjà : rien ne change pour lui, rien ne part. */
  const tell = notify && to.getTime() !== told.getTime();
  /* Un texto de deux heures avant resté programmé à l'ancienne heure : il
     n'en part plus depuis le 14 novembre 2026, il est retiré. */
  await withdrawSoonText(b).catch(() => false);

  let calendar: EventMove | null = null;
  if (!at && moved.googleEventId) {
    /* Google injoignable : son événement est resté à l'ancienne heure. */
    await sql()`UPDATE nivex_bookings SET calendar_stale_at = now() WHERE id = ${moved.id}`.catch(() => {});
  }
  if (at) {
    calendar = await placeVisitEvent(full, moved, at, settings, origin);
    await renumberCalendar(full, at, settings, origin, { skip: moved.id });
    const change: VisitChange = { kind: "moved", from: told };
    const d = visitData(full, moved, settings, origin);
    if (tell) {
      if (await send(at, settings, { email: b.clientEmail, name: b.clientName }, visitChanged(d, change))) {
        await noteClientEmail([{ id: moved.id, for: moved.startsAt }], "moved");
      }
    }
    if (by === "client") {
      await send(at, settings, { email: REQUEST_INBOX }, ownerVisitChanged({ ...d, planName: planName(full.sub, "fr") }, change), b.clientEmail);
    } else if (!notify) {
      const when = (x: Date) => formatDateTime(x, tz, "fr");
      await send(at, settings, { email: REQUEST_INBOX }, ownerQuietChange({
        clientName: b.clientName, what: "visite déplacée", siteUrl: origin, businessEmail: contactEmail(),
        lines: [
          `Visite de ${b.clientName} déplacée, sans avertir le client.`,
          `Ancienne date : ${when(b.startsAt)}`,
          `Nouvelle date : ${when(to)}`,
          ...(b.clientEmailedFor && b.clientEmailedFor.getTime() !== b.startsAt.getTime()
            ? [`Le dernier courriel du client annonçait le ${when(b.clientEmailedFor)}.`]
            : !b.clientEmailedFor ? ["Aucun courriel n'est encore parti au client pour cette visite."] : []),
        ],
      }), b.clientEmail);
    }
  }

  if (tell) {
    await sendSms(b.clientPhone, SMS.visitMoved(b.locale, smsWhen(told, settings.timezone, b.locale),
      smsWhen(to, settings.timezone, b.locale)), b.ref);
  }
  if (by === "client") {
    await sendSms(ownerSmsNumber(), SMS.owner.moved(b.clientName, smsWhen(b.startsAt, settings.timezone, "fr"),
      smsWhen(to, settings.timezone, "fr")), b.ref);
  }

  await logEvent("subscription_visit_moved", {
    ref: b.ref, subscription: full.sub.ref, by, notify, from: b.startsAt.toISOString(), to: to.toISOString(),
    calendar: calendar?.status ?? (at ? null : "offline"),
  });
  return { visit: moved, calendar, offline: !at };
}

/**
 * « Visite effectuée » : c'est ce bouton, et lui seul, qui fait avancer le
 * compteur du cycle. Une visite à venir ne peut pas être cochée.
 */
export async function markDone(visitId: string, done: boolean): Promise<void> {
  await ensureSchema();
  if (done) {
    await sql()`
      UPDATE nivex_bookings SET done_at = now()
      WHERE id = ${visitId} AND subscription_id IS NOT NULL AND status = 'confirmed'
        AND starts_at <= now() + interval '2 hours'`;
  } else {
    await sql()`UPDATE nivex_bookings SET done_at = NULL WHERE id = ${visitId} AND subscription_id IS NOT NULL`;
  }
}

/**
 * Les frais de déplacement d'un abonné, réglés à la main par l'artisan.
 *
 * Un geste commercial — un voisin, un client fidèle — ou le retour aux frais
 * de sa zone. Le montant figé à la souscription est remplacé pour les cycles
 * à venir et le cycle en cours s'il n'est pas encore réglé ; les rangs de
 * l'agenda, qui citent le montant à encaisser, sont remis à jour.
 */
export async function setTravelFee(subId: string, fee: number | "zone", host?: string | null): Promise<number> {
  const settings = await getSettingsStrict();
  const full = await findSubscription(subId);
  if (!full) throw new SubscriptionError("not_found");

  let cents: number;
  let zone: string | null = null;
  if (fee === "zone") {
    /* Un code postal sorti de tout secteur actif — un secteur retiré, une
       zone redécoupée — n'a plus de frais de zone où revenir. Les mettre à
       zéro en annonçant « rétablis » ferait perdre les frais sans que
       l'artisan le voie ; il entre plutôt un montant. */
    const verdict = evaluateZone(full.sub.postalCode, full.sub.minutesPerVisit, settings.zonePolicy);
    if (!bookable(verdict)) throw new SubscriptionError("out_of_area");
    cents = subscriberFeeCents(verdict.feeCents);
    zone = verdict.labelFr;
  } else {
    cents = Math.max(0, Math.min(50_000, Math.round(fee)));
  }

  /* Le libellé suit la zone quand ce sont ses frais qui reviennent ; un
     montant entré à la main le laisse tel quel. */
  await sql()`
    UPDATE nivex_subscriptions SET travel_fee_cents = ${cents}, travel_zone = coalesce(${zone}, travel_zone)
    WHERE id = ${subId}`;
  const at = await ownerAccessToken().catch(() => null);
  if (at) {
    const after = (await findSubscription(subId))!;
    await renumberCalendar(after, at, settings, siteOrigin(host));
  }
  await logEvent("subscription_fee_set", { ref: full.sub.ref, from: full.sub.feePerVisitCents, to: cents });
  return cents;
}

/**
 * Le prix garanti d'un abonné : le montant d'un cycle, hors frais, réglé à la
 * main par l'artisan. Un abonné d'avant le changement de tarif garde ainsi le
 * sien jusqu'à la fin de ses douze mois. Les cycles déjà réglés gardent leur
 * montant (`paid_amounts`) ; les rangs de l'agenda, qui citent le montant à
 * encaisser, sont remis à jour.
 */
export async function setGuaranteedPrice(subId: string, cents: number, host?: string | null): Promise<number> {
  const settings = await getSettingsStrict();
  const full = await findSubscription(subId);
  if (!full) throw new SubscriptionError("not_found");
  const value = Math.max(0, Math.min(1_000_000, Math.round(cents)));
  await sql()`UPDATE nivex_subscriptions SET cycle_cents = ${value} WHERE id = ${subId}`;
  const at = await ownerAccessToken().catch(() => null);
  if (at) {
    const after = (await findSubscription(subId))!;
    await renumberCalendar(after, at, settings, siteOrigin(host));
  }
  await logEvent("subscription_price_set", { ref: full.sub.ref, from: full.sub.cycleCents, to: value });
  return value;
}

/**
 * La case « arrivée 15 min avant » d'un abonné.
 *
 * Cochée, il garde l'ancien déroulement : l'artisan arrive un quart d'heure
 * avant chaque visite et repart un quart d'heure après, et ce temps est
 * bloqué. Décochée, l'installation et le rangement se font dans la séance.
 * Ses visites à venir suivent dans la même transaction : si l'une est collée
 * à un autre rendez-vous, le quart d'heure de plus ne tient pas, et rien ne
 * change. L'agenda et ses rappels suivent l'heure d'arrivée. On finit à la
 * fermeture au plus tard : si le rangement d'une visite à venir la
 * dépassait, la case ne se coche pas, et l'artisan apprend laquelle avancer.
 */
export async function setEarlyArrival(subId: string, early: boolean, host?: string | null): Promise<number> {
  const settings = await getSettingsStrict();
  const full = await findSubscription(subId);
  if (!full) throw new SubscriptionError("not_found");
  const minutes = early ? EARLY_ARRIVAL_MINUTES : 0;
  if (full.sub.setupMinutes === minutes) return minutes;

  if (minutes > 0) {
    const late = packsAfterClosing(full.visits, minutes, settings);
    if (late) throw new SubscriptionError("invalid_slot", [], [], packingRefusal(late, minutes, settings.timezone));
  }

  const q = sql();
  try {
    await q.transaction([
      q`UPDATE nivex_subscriptions SET setup_minutes = ${minutes} WHERE id = ${subId}`,
      q`UPDATE nivex_bookings SET setup_minutes = ${minutes}
        WHERE subscription_id = ${subId} AND status = 'confirmed' AND done_at IS NULL AND starts_at > now()`,
    ]);
  } catch (e) {
    if (isOverlap(e)) throw new SubscriptionError("slot_taken");
    throw e;
  }

  const after = (await findSubscription(subId))!;
  const now = Date.now();
  /* Un texto de deux heures avant resté programmé annoncerait l'ancienne
     heure d'arrivée : retiré. */
  for (const v of after.visits.filter((x) => x.status === "confirmed" && x.startsAt.getTime() > now && x.smsSoonSid)) {
    await withdrawSoonText(v).catch(() => false);
  }
  const at = await ownerAccessToken().catch(() => null);
  if (at) {
    await renumberCalendar(after, at, settings, siteOrigin(host), { times: true });
  } else {
    /* Google injoignable : les heures d'arrivée de l'agenda sont à refaire. */
    await sql()`
      UPDATE nivex_bookings SET calendar_stale_at = now()
      WHERE subscription_id = ${subId} AND status = 'confirmed' AND done_at IS NULL
        AND starts_at > now() AND google_event_id IS NOT NULL`;
  }
  await logEvent("subscription_arrival_set", { ref: full.sub.ref, minutes });
  return minutes;
}

/**
 * « Paiement reçu » pour un cycle, ou son retrait en cas d'erreur de saisie.
 *
 * Le montant encaissé se note avec la date : des frais changés ensuite
 * valent pour les cycles suivants, et ne réécrivent ni la fiche d'un cycle
 * déjà reçu, ni les revenus du mois.
 */
/**
 * Les rappels de séance d'un abonné : celui de la veille, par courriel et par
 * texto. Coupés par défaut depuis le 11 novembre 2026, ses abonnés les
 * trouvant répétitifs ; l'artisan les rallume pour qui les demande. Le
 * rappel part, ou non, au passage suivant de la tâche du matin. Aucun
 * message au client : c'est lui qui l'a demandé.
 */
export async function setSubscriptionReminders(subId: string, on: boolean): Promise<boolean> {
  const rows = (await sql()`UPDATE nivex_subscriptions SET reminders = ${on} WHERE id = ${subId} RETURNING ref`) as Row[];
  if (rows.length === 0) throw new SubscriptionError("not_found");
  await logEvent("subscription_reminders_set", { ref: rows[0].ref as string, on });
  return on;
}

export async function setPaid(subId: string, cycle: number, paid: boolean): Promise<void> {
  await ensureSchema();
  const key = String(Math.max(1, Math.floor(cycle)));
  if (paid) {
    await sql()`
      UPDATE nivex_subscriptions
      SET paid_cycles = paid_cycles || jsonb_build_object(${key}::text, ${new Date().toISOString()}::text),
          paid_amounts = paid_amounts || jsonb_build_object(${key}::text, cycle_cents + travel_fee_cents * visits_per_cycle)
      WHERE id = ${subId}`;
  } else {
    await sql()`
      UPDATE nivex_subscriptions SET paid_cycles = paid_cycles - ${key}::text, paid_amounts = paid_amounts - ${key}::text
      WHERE id = ${subId}`;
  }
}

/**
 * Une visite replacée à la main : l'alerte « à replacer » diminue d'autant.
 * « Avertir le client », cochée par défaut, lui envoie la date par texto.
 */
export async function placeMakeup(subId: string, date: string, time: string, host?: string | null, notify = true): Promise<Booking> {
  const settings = await getSettingsStrict();
  const full = await findSubscription(subId);
  if (!full) throw new SubscriptionError("not_found");
  const when = ownerInstant(date, time, settings.timezone);
  /* Une année mal tapée poserait une visite passée, annoncée au client par
     texto. */
  if (!(when.getTime() > Date.now())) throw new SubscriptionError("past", [], [], "Cette date est déjà passée.");
  const at = await ownerAccessToken().catch(() => null);
  const busy = await visitOccupations(full, at, settings, new Date(when.getTime() - DAY), new Date(when.getTime() + 2 * DAY));
  const verdict = slotVerdict(when.getTime(), full.sub.minutesPerVisit, busy, settings, new Date(), {
    checkLead: false, setupMinutes: full.sub.setupMinutes,
  });
  if (verdict.problem) {
    throw new SubscriptionError("invalid_slot", [], [], refusalText(verdict, {
      tz: settings.timezone, bufferMinutes: settings.bufferMinutes, durationMinutes: full.sub.minutesPerVisit, ranks: rankLabels(full),
      proTravelMinutes: settings.proTravelMinutes,
    }));
  }
  const series = Math.max(1, ...full.visits.map((v) => v.seriesNo ?? 1));
  let row: Row;
  try {
    row = ((await sql()`
      INSERT INTO nivex_bookings (
        ref, manage_token, locale, status, client_name, client_email, client_phone,
        address, city, postal_code, notes, items, starts_at, ends_at,
        duration_minutes, setup_minutes, estimate_cents, currency, first_hour_free,
        travel_fee_cents, travel_zone, subscription_id, series_no, makeup, email_sent
      ) VALUES (
        ${bookingRef()}, ${token(24)}, ${full.sub.locale}, 'confirmed', ${full.sub.clientName}, ${full.sub.clientEmail}, ${full.sub.clientPhone},
        ${full.sub.address}, ${full.sub.city}, ${full.sub.postalCode}, ${full.sub.notes},
        ${JSON.stringify([{ key: full.sub.planKey, label: `Abonnement ${planName(full.sub, "fr")}`, qty: 1 }])}::jsonb,
        ${when.toISOString()}, ${new Date(when.getTime() + full.sub.minutesPerVisit * 60_000).toISOString()},
        ${full.sub.minutesPerVisit}, ${full.sub.setupMinutes}, 0, ${full.sub.currency}, false,
        0, ${full.sub.travelZone}, ${full.sub.id}, ${series}, true, true
      ) RETURNING *`) as Row[])[0];
  } catch (e) {
    if (isOverlap(e)) throw new SubscriptionError("slot_taken");
    throw e;
  }
  await sql()`UPDATE nivex_subscriptions SET pending_makeups = greatest(0, pending_makeups - 1) WHERE id = ${subId}`;
  const after = (await findSubscription(subId))!;
  const v = hydrate(row);
  if (at) {
    const origin = siteOrigin(host);
    await calendarSingle(after, after.visits.find((x) => x.id === v.id)!, at, settings, origin);
    await renumberCalendar(after, at, settings, origin);
    if (!notify) {
      await send(at, settings, { email: REQUEST_INBOX }, ownerQuietChange({
        clientName: full.sub.clientName, what: "visite replacée", siteUrl: origin, businessEmail: contactEmail(),
        lines: [`Visite de remplacement de ${full.sub.clientName} posée le ${formatDateTime(v.startsAt, settings.timezone, "fr")}, sans avertir le client.`],
      }), full.sub.clientEmail);
    }
  }
  /* L'annulation a dit au client qu'on l'appellerait pour replacer sa visite :
     la date convenue lui arrive par écrit, Google branché ou non, sauf si
     l'artisan a décoché « Avertir le client ». */
  const l = full.sub.locale;
  if (notify) await sendSms(full.sub.clientPhone, SMS.visitPlaced(l, smsWhen(v.startsAt, settings.timezone, l)), v.ref);
  await logEvent("subscription_makeup_placed", { ref: v.ref, subscription: full.sub.ref, notify });
  return v;
}

/* ============================ Séries ============================ */

/**
 * Pose la série suivante — la seconde moitié des douze mois — au même
 * tarif, à la suite de la dernière visite et au même rythme.
 *
 * En cas de conflit, l'artisan voit les dates. Il peut les sauter : la
 * série se prolonge alors d'autant de dates, pour garder ses six cycles.
 */
export async function renewSeries(subId: string, opts: { skipConflicts: boolean; notify?: boolean }, host?: string | null): Promise<SubscriptionFull> {
  /* « Avertir le client », cochée par défaut : la confirmation de la série et
     son texto. Décochée, la fiche de l'artisan seule. */
  const notify = opts.notify !== false;
  const settings = await getSettingsStrict();
  const full = await findSubscription(subId);
  if (!full) throw new SubscriptionError("not_found");
  if (full.sub.status !== "active") throw new SubscriptionError("ended");
  if (full.view.latestSeries >= TERM_SERIES) throw new SubscriptionError("term_done");

  const { sub } = full;
  const grid = gridOf(sub, settings.timezone);
  /* À la suite de la dernière visite, mais jamais dans le passé : une série
     posée après la fin de la précédente reprend à la prochaine date utile.
     Annulées comprises, comme pour un remplacement : une dernière date
     annulée, restée sans remplaçante, ne rouvre pas la série sur le jour
     même où le client s'était désisté. */
  const lastAt = full.visits.length > 0 ? new Date(Math.max(...full.visits.map((v) => v.startsAt.getTime()))) : null;
  const from = renewalFrom(grid, lastAt, new Date(Date.now() + settings.leadHours * 3600_000));
  const count = sub.perCycle * SERIES_CYCLES;
  const window = gridDates(grid, from, count + (opts.skipConflicts ? count : 0));

  const at = await ownerAccessToken().catch(() => null);
  const busy = await loadBusyRange({
    accessToken: at, settings,
    timeMin: new Date(window[0].getTime() - DAY), timeMax: seriesSpanEnd(window, sub.minutesPerVisit),
  });
  const conflicts = seriesConflicts(window.slice(0, count), sub.minutesPerVisit, busy, settings, {
    checkLead: false, setupMinutes: sub.setupMinutes,
  });
  if (conflicts.length > 0 && !opts.skipConflicts) throw new SubscriptionError("conflicts", conflicts);

  const taken = new Set(seriesConflicts(window, sub.minutesPerVisit, busy, settings, {
    checkLead: false, setupMinutes: sub.setupMinutes,
  }).map((c) => c.startsAt.getTime()));
  const starts = window.filter((d) => !taken.has(d.getTime())).slice(0, count);
  if (starts.length < count) throw new SubscriptionError("conflicts", conflicts);

  const series = full.view.latestSeries + 1;
  const rows = starts.map((s) => ({
    ref: bookingRef(), manage_token: token(24),
    starts_at: s.toISOString(),
    ends_at: new Date(s.getTime() + sub.minutesPerVisit * 60_000).toISOString(),
  }));
  try {
    await sql()`
      INSERT INTO nivex_bookings (
        ref, manage_token, locale, status, client_name, client_email, client_phone,
        address, city, postal_code, notes, items, starts_at, ends_at,
        duration_minutes, setup_minutes, estimate_cents, currency, first_hour_free,
        travel_fee_cents, travel_zone, subscription_id, series_no
      )
      SELECT
        r.ref, r.manage_token, ${sub.locale}, 'confirmed', ${sub.clientName}, ${sub.clientEmail}, ${sub.clientPhone},
        ${sub.address}, ${sub.city}, ${sub.postalCode}, ${sub.notes},
        ${JSON.stringify([{ key: sub.planKey, label: `Abonnement ${planName(sub, "fr")}`, qty: 1 }])}::jsonb, r.starts_at, r.ends_at,
        ${sub.minutesPerVisit}, ${sub.setupMinutes}, 0, ${sub.currency}, false,
        0, ${sub.travelZone}, ${sub.id}::uuid, ${series}
      FROM jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) AS r(
        ref text, manage_token text, starts_at timestamptz, ends_at timestamptz
      )`;
  } catch (e) {
    if (isOverlap(e)) throw new SubscriptionError("slot_taken");
    throw e;
  }

  const after = (await findSubscription(subId))!;
  const origin = siteOrigin(host);
  if (at) {
    const fresh = after.visits.filter((v) => v.seriesNo === series);
    await calendarSeries(after, fresh, at, settings, origin)
      .catch((e) => logEvent("subscription_calendar_failed", { ref: sub.ref, error: describe(e) }));
    await sendConfirmation(after, at, settings, origin, true, starts, { client: notify });
  }
  /* Le texto double la confirmation, et part sans Google. */
  const l = sub.locale;
  if (notify) {
    await sendSms(sub.clientPhone, SMS.seriesRenewed(l, smsWhen(starts[0], settings.timezone, l),
      rhythmPhrase(sub.everyWeeks, l), `${origin}/${l}/abonnement/${sub.manageToken}`), sub.ref);
  }
  await logEvent("subscription_renewed", { ref: sub.ref, series, visits: starts.length, skipped: taken.size, notify });
  return (await findSubscription(subId))!;
}

/**
 * Met fin à un abonnement : les visites à venir sont annulées — sans
 * remplacement, puisque rien ne reste à compléter — et retirées de l'agenda.
 * Celles qui ont eu lieu restent dans l'historique.
 */
export async function endSubscription(subId: string, host?: string | null, notify = true): Promise<{ removed: number }> {
  const settings = await getSettingsStrict();
  const full = await findSubscription(subId);
  if (!full) throw new SubscriptionError("not_found");

  /* Tout ou rien : un abonnement terminé dont les visites resteraient
     confirmées continuerait d'occuper l'agenda, sans plus recevoir de rappel. */
  const q = sql();
  const [, rows] = await q.transaction([
    q`UPDATE nivex_subscriptions SET status = 'ended', ended_at = coalesce(ended_at, now()) WHERE id = ${subId}`,
    q`UPDATE nivex_bookings SET status = 'cancelled', cancelled_at = now()
      WHERE subscription_id = ${subId} AND status = 'confirmed' AND done_at IS NULL AND starts_at > now()
      RETURNING *`,
  ]);
  const removed = (rows as Row[]).map(hydrate).sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  for (const v of removed.filter((x) => x.smsSoonSid)) await withdrawSoonText(v).catch(() => false);

  const at = await ownerAccessToken().catch(() => null);
  if (at) {
    await eachLimit(removed.filter((v) => v.googleEventId), 4, async (v) => {
      await deleteEvent(at, settings.calendarId, v.googleEventId!)
        .catch((e) => logEvent("calendar_delete_failed", { ref: v.ref, error: describe(e) }));
    });
    if (removed.length > 0) {
      const origin = siteOrigin(host);
      if (notify) {
        if (await send(at, settings, { email: full.sub.clientEmail, name: full.sub.clientName },
          subscriptionEnded(emailBase(full, settings, origin), removed.map((v) => v.startsAt)))) {
          await noteClientEmail(removed.map((v) => ({ id: v.id, for: null })), "ended");
        }
      } else {
        await send(at, settings, { email: REQUEST_INBOX }, ownerQuietChange({
          clientName: full.sub.clientName, what: "abonnement terminé", siteUrl: origin, businessEmail: contactEmail(),
          lines: [`Abonnement de ${full.sub.clientName} terminé, sans avertir le client : ${removed.length} visite${removed.length > 1 ? "s" : ""} à venir retirée${removed.length > 1 ? "s" : ""} de l'agenda.`],
        }), full.sub.clientEmail);
      }
    }
  }
  /* Le client apprend par texto que ses visites sont retirées, même quand
     le compte Google est débranché et que le courriel ne part pas, sauf si
     l'artisan a décoché « Avertir le client ». */
  if (removed.length > 0 && notify) {
    await sendSms(full.sub.clientPhone, SMS.subscriptionEnded(full.sub.locale, removed.length), full.sub.ref);
  }
  await logEvent("subscription_ended", { ref: full.sub.ref, removed: removed.length, notify });
  return { removed: removed.length };
}

/**
 * Supprime un abonnement pour de bon — un essai, une erreur de saisie.
 *
 * Refusé dès qu'une visite a été effectuée : l'historique d'un vrai client
 * ne s'efface pas, il prend fin. Les séries disparaissent de l'agenda d'un
 * coup, puis les visites et l'abonnement de la base.
 */
export async function deleteSubscription(subId: string): Promise<void> {
  const settings = await getSettingsStrict();
  const full = await findSubscription(subId);
  if (!full) throw new SubscriptionError("not_found");
  if (full.visits.some((v) => v.doneAt)) throw new SubscriptionError("has_done");
  for (const v of full.visits.filter((x) => x.smsSoonSid)) await withdrawSoonText(v).catch(() => false);

  const at = await ownerAccessToken().catch(() => null);
  if (at) {
    const masters = [...new Set(full.visits.map((v) => v.googleSeriesId).filter((x): x is string => Boolean(x)))];
    const singles = full.visits.filter((v) => !v.googleSeriesId && v.googleEventId).map((v) => v.googleEventId!);
    await eachLimit([...masters, ...singles], 4, async (id) => {
      await deleteEvent(at, settings.calendarId, id)
        .catch((e) => logEvent("calendar_delete_failed", { ref: full.sub.ref, error: describe(e) }));
    });
  }
  await sql().transaction([
    sql()`DELETE FROM nivex_bookings WHERE subscription_id = ${subId}`,
    sql()`DELETE FROM nivex_subscriptions WHERE id = ${subId}`,
  ]);
  await logEvent("subscription_deleted", { ref: full.sub.ref, visits: full.visits.length });
}

/**
 * Remet l'agenda d'accord avec la base, et renvoie la confirmation.
 *
 * Pour les visites à venir : une occurrence retouchée à l'heure et au rang
 * de la base, un événement créé là où il en manque, une occurrence retirée
 * là où la visite est annulée.
 */
export async function resendSubscription(subId: string, host?: string | null): Promise<{
  emailSent: boolean; calendarAdded: boolean; error: string | null;
}> {
  const settings = await getSettingsStrict();
  const full = await findSubscription(subId);
  if (!full) return { emailSent: false, calendarAdded: false, error: "Abonnement introuvable." };

  let at: string | null = null;
  try {
    at = await ownerAccessToken();
  } catch (e) {
    return { emailSent: false, calendarAdded: false, error: describe(e) };
  }
  if (!at) return { emailSent: false, calendarAdded: false, error: "Aucun compte Google branché." };

  const origin = siteOrigin(host);
  const now = Date.now();
  const future = full.visits.filter((v) => v.endsAt.getTime() > now);

  await eachLimit(future.filter((v) => v.status === "cancelled" && v.googleEventId), 4, async (v) => {
    await deleteEvent(at!, settings.calendarId, v.googleEventId!).catch(() => {});
    await sql()`UPDATE nivex_bookings SET google_event_id = NULL WHERE id = ${v.id}`;
  });

  const missing = future.filter((v) => v.status !== "cancelled" && !v.googleEventId);
  const neverSynced = !full.visits.some((v) => v.googleSeriesId);
  if (neverSynced && missing.length > 1) {
    await calendarSeries(full, missing, at, settings, origin)
      .catch((e) => logEvent("subscription_calendar_failed", { ref: full.sub.ref, error: describe(e) }));
  } else {
    await eachLimit(missing, 3, (v) => calendarSingle(full, v, at!, settings, origin));
  }
  await renumberCalendar(await loadFull(full.sub), at, settings, origin, { times: true });

  const after = await loadFull(full.sub);
  const calendarAdded = after.visits.filter((v) => v.status !== "cancelled" && v.endsAt.getTime() > now).every((v) => v.googleEventId);
  const emailSent = after.sub.status === "active" ? await sendConfirmation(after, at, settings, origin, false) : false;
  await logEvent("subscription_resent", { ref: full.sub.ref, emailSent, calendarAdded });
  return {
    emailSent, calendarAdded,
    error: emailSent ? null : "Le courriel n'est toujours pas parti. Vérifiez la connexion Google.",
  };
}

/**
 * « Envoyer la confirmation au client », pour un abonné (27 novembre 2026) :
 * un seul courriel, avec l'horaire tel qu'il est maintenant. L'artisan
 * déplace ou annule sans avertir, autant de fois qu'il faut, puis envoie
 * l'horaire final d'un clic.
 *
 * Le courriel dit ce qui a changé depuis le dernier que le client a reçu
 * (déplacée, annulée, ajoutée : `clientBehind`), puis ses prochaines
 * visites. Un abonné qui n'a encore rien reçu reçoit sa confirmation
 * d'abonnement ; un abonnement terminé, l'avis de fin. Courriel seulement :
 * ni texto, ni fiche à l'artisan, et l'agenda ne bouge pas.
 */
export async function sendSubscriptionUpdate(
  subId: string, host?: string | null, now = new Date(),
): Promise<{ ok: boolean; error: string | null }> {
  const settings = await getSettingsStrict();
  const full = await findSubscription(subId);
  if (!full) return { ok: false, error: "Abonnement introuvable." };
  let at: string | null = null;
  try {
    at = await ownerAccessToken();
  } catch (e) {
    return { ok: false, error: describe(e) };
  }
  if (!at) return { ok: false, error: "Aucun compte Google branché." };

  const origin = siteOrigin(host);
  const client = { email: full.sub.clientEmail, name: full.sub.clientName };
  const failed = { ok: false, error: "Le courriel n'est pas parti. Vérifiez la connexion Google." };
  const behind = full.visits.filter((v) => clientBehind(v, now));

  /* Terminé : l'avis de fin, pour les visites que le client croit encore
     prévues, à l'heure qu'il connaît. */
  if (full.sub.status !== "active") {
    const removed = behind.filter((v) => v.status === "cancelled");
    if (removed.length === 0) return { ok: false, error: "L'abonnement est terminé, et le client n'attend plus aucune visite." };
    const known = removed.map((v) => v.clientEmailedFor!).sort((a, b) => a.getTime() - b.getTime());
    if (!(await send(at, settings, client, subscriptionEnded(emailBase(full, settings, origin), known)))) return failed;
    await noteClientEmail(removed.map((v) => ({ id: v.id, for: null })), "ended");
    await logEvent("subscription_update_sent", { ref: full.sub.ref, kind: "ended", visits: removed.length });
    return { ok: true, error: null };
  }

  const upcoming = full.visits
    .filter((v) => v.status === "confirmed" && !v.doneAt && v.startsAt.getTime() > now.getTime())
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());

  /* Rien encore reçu, même pas sa confirmation (« Avertir le client »
     décochée à l'entrée de l'abonnement) : c'est elle qui part. */
  if (!full.visits.some((v) => v.clientEmailKind)) {
    if (upcoming.length === 0) return { ok: false, error: "Aucune visite à venir à annoncer." };
    const ok = await sendConfirmation(full, at, settings, origin, true, upcoming.map((v) => v.startsAt), { owner: false });
    if (!ok) return failed;
    await logEvent("subscription_update_sent", { ref: full.sub.ref, kind: "confirmation", visits: upcoming.length });
    return { ok: true, error: null };
  }

  const changes: ScheduleChange[] = behind
    .map((v): ScheduleChange => v.status === "cancelled"
      ? { kind: "cancelled", from: v.clientEmailedFor! }
      : v.clientEmailedFor
        ? { kind: "moved", from: v.clientEmailedFor, to: v.startsAt }
        : { kind: "added", to: v.startsAt })
    .sort((a, b) => ("to" in a ? a.to : a.from).getTime() - ("to" in b ? b.to : b.from).getTime());
  const d = emailBase(full, settings, origin, upcoming.map((v) => v.startsAt));
  if (!(await send(at, settings, client, subscriptionUpdate(d, changes)))) return failed;

  await noteClientEmail([
    ...upcoming.map((v) => ({ id: v.id, for: v.startsAt })),
    ...behind.filter((v) => v.status === "cancelled").map((v) => ({ id: v.id, for: null })),
  ], "update");
  await logEvent("subscription_update_sent", { ref: full.sub.ref, kind: "update", changes: changes.length, visits: upcoming.length });
  return { ok: true, error: null };
}

/* ============================ Tâche quotidienne ============================ */

/**
 * Ce que la maison fait seule, une fois par jour.
 *
 *  — Le rappel de la veille. Pour une visite d'abonné : un courriel et un
 *    texto. Pour une séance ponctuelle : un texto. Une visite d'aujourd'hui
 *    qui n'a rien reçu — déplacée après le passage d'hier — reçoit le sien le
 *    matin même.
 *  — Le courriel de l'artisan, une semaine avant la dernière visite d'une
 *    série : la suite est-elle confirmée, ou quelque chose change-t-il ?
 *  — Les durées de conservation : le journal, les messages et les
 *    rendez-vous trop anciens (retention.ts).
 *
 * Courriels et textos se notent chacun dans leur colonne, avant l'envoi : un
 * second passage — le même jour, ou pendant que le premier tourne encore — ne
 * renvoie rien, et l'un qui échoue n'empêche pas l'autre. Un compte Google
 * débranché coupe les courriels, pas les textos.
 */
export async function runDaily(host?: string | null, now = new Date()): Promise<{
  reminders: number; smsReminders: number; notices: number; thanks: number; google: boolean;
  calendarFixed: number; withdrawn: number; hoursApplied: boolean;
  proReminders: number; proSmsReminders: number; proCalendarFixed: number;
  pickupReminders: number; pickupSmsReminders: number;
}> {
  await ensureSchema();
  const settings = await getSettings();
  const at = await ownerAccessToken().catch(() => null);
  if (!at) await logEvent("daily_emails_skipped", { reason: "no_access_token" });
  const tz = settings.timezone;
  const origin = siteOrigin(host);
  const today = dateKey(now, tz);
  const tomorrow = addDaysToKey(today, 1);

  /* — L'horaire — un changement daté dont le jour est venu rejoint l'horaire
     de l'onglet Réglages (lib/hours.ts). Le moteur et les pages le lisaient
     déjà : rien n'attendait ce passage. Une panne ne retient pas le reste. */
  const hoursApplied = await applyHoursChange(today).catch((e) => {
    console.error("[nivex] changement d'horaire non versé :", e);
    return false;
  });

  const cache = new Map<string, SubscriptionFull | null>();
  const subOf = async (id: string) => {
    if (!cache.has(id)) cache.set(id, await findSubscription(id));
    return cache.get(id)!;
  };

  /* — Rappels — par courriel et par texto, aux séances ponctuelles, et aux
     visites des abonnés qui les ont demandés : depuis le 11 novembre 2026,
     un abonné n'en reçoit plus par défaut (« Rappels de séance »). */
  const due = ((await sql()`
    SELECT * FROM nivex_bookings
    WHERE status = 'confirmed'
      AND (reminder_sent_at IS NULL OR sms_reminded_at IS NULL)
      /* Zone C : pas de rappel tant que l'artisan n'a pas confirmé la séance
         au téléphone ; il dirait « à demain » à une demande pas encore
         acceptée (30 décembre 2026). */
      AND NOT (call_first AND call_confirmed_at IS NULL)
      AND (subscription_id IS NULL OR NOT EXISTS (
        SELECT 1 FROM nivex_subscriptions s
        WHERE s.id = nivex_bookings.subscription_id AND s.call_first AND s.call_confirmed_at IS NULL))
      AND starts_at > ${new Date(now.getTime() + 3600_000).toISOString()}
      AND starts_at < ${new Date(now.getTime() + 2 * DAY).toISOString()}
    ORDER BY starts_at`) as Row[]);

  let reminders = 0;
  let smsReminders = 0;
  for (const r of due) {
    const v = hydrate(r);
    const key = dateKey(v.startsAt, tz);
    if (key !== today && key !== tomorrow) continue;
    const isToday = key === today;

    let payment: string | null = null;
    if (!v.subscriptionId && !v.reminders) continue;
    if (v.subscriptionId) {
      const full = await subOf(v.subscriptionId);
      if (!full || full.sub.status !== "active" || !full.sub.reminders) continue;
      const d = visitData(full, v, settings, origin);
      if (d.paymentDue) payment = formatMoney(d.totalCents, d.currency, v.locale);
      if (at && !v.reminderSentAt) {
        const stamp = await claimReminder(v, "email");
        if (stamp) {
          if (await send(at, settings, { email: v.clientEmail, name: v.clientName }, visitReminder(d, isToday))) {
            reminders++;
            await noteClientEmail([{ id: v.id, for: v.startsAt }], "reminder");
          } else await releaseReminder(v.id, "email", stamp);
        }
      }
    } else if (at && !v.reminderSentAt) {
      /* Une séance ponctuelle reçoit aussi son rappel par courriel, depuis le
         26 octobre 2026 : il arrive même quand les textos ne passent pas. */
      const stamp = await claimReminder(v, "email");
      if (stamp) {
        const m = sessionReminder(bookingEmailData(v, settings, origin), isToday);
        if (await send(at, settings, { email: v.clientEmail, name: v.clientName }, m, undefined, "booking_email_failed")) {
          reminders++;
          await noteClientEmail([{ id: v.id, for: v.startsAt }], "reminder");
        } else await releaseReminder(v.id, "email", stamp);
      }
    }

    if (!r.sms_reminded_at) {
      const stamp = await claimReminder(v, "sms");
      if (stamp) {
        /* L'heure dite est celle où l'artisan sonne : le début de la séance,
           ou un quart d'heure avant pour l'ancien déroulement. */
        const arrival = new Date(v.startsAt.getTime() - v.setupMinutes * 60_000);
        /* La ligne de la planche, pour une séance à la carte seulement : le
           texto d'un abonné reste celui d'avant. */
        const body = SMS.reminder(v.locale, smsDay(v.startsAt, tz, v.locale), smsTime(arrival, tz, v.locale), isToday, payment,
          !v.subscriptionId);
        if (await sendSms(v.clientPhone, body, v.ref)) smsReminders++;
        else await releaseReminder(v.id, "sms", stamp);
      }
    }
  }

  /* — NIVEX Pro — le rappel de la veille des séances en atelier, et leur
     agenda remis à jour (lib/pro-sessions.ts). Une panne ne retient pas le
     reste. */
  const pro = await runProDaily(now, at, settings).catch(async (e) => {
    await logEvent("pro_daily_failed", { error: describe(e) });
    return { proReminders: 0, proSmsReminders: 0, proCalendarFixed: 0 };
  });

  /* — Collecte et livraison — le rappel de la veille d'une collecte
     (lib/pickups.ts). Chargé à la demande : le module importe celui-ci. */
  const pickups = await import("./pickups").then((m) => m.runPickupDaily(now, settings)).catch(async (e) => {
    await logEvent("pickup_daily_failed", { error: describe(e) });
    return { pickupReminders: 0, pickupSmsReminders: 0, pickupPassagesAdded: 0 };
  });

  /* — Texto de deux heures avant — retiré le 14 novembre 2026 : plus rien
     ne le programme, et ceux qui restaient programmés chez Twilio sont
     annulés, ici en filet, comme après chaque mise en ligne. */
  const { withdrawn } = await withdrawQueuedReminders(now)
    .catch(async (e) => {
      await logEvent("reminders_withdraw_failed", { error: describe(e) });
      return { withdrawn: 0 };
    });

  /* — Remerciements — un par client, le lendemain de sa première séance, ou
     de la première visite d'abonné marquée effectuée. Seulement si l'artisan
     a collé dans Réglages le lien d'avis de sa fiche Google. */
  let thanks = 0;
  if (at && settings.reviewUrl) {
    const exclude = [settings.ownerEmail, REQUEST_INBOX].filter((x): x is string => Boolean(x));
    const seen = new Set<string>();
    for (const v of await dueReviewRequests(now, exclude)) {
      const key = v.clientEmail.trim().toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      const stamp = await claimReview(v);
      if (!stamp) continue;
      const m = reviewRequest({
        locale: v.locale, clientName: v.clientName, reviewUrl: settings.reviewUrl, businessEmail: contactEmail(),
      });
      if (await send(at, settings, { email: v.clientEmail, name: v.clientName }, m)) {
        thanks++;
        await logEvent("review_requested", { ref: v.ref });
      } else {
        await releaseReview(v.id, stamp);
      }
    }
  }

  /* — Fin de série — */
  let notices = 0;
  const active = at ? (await sql()`SELECT * FROM nivex_subscriptions WHERE status = 'active'`) as Row[] : [];
  for (const r of active) {
    const full = await subOf(r.id as string);
    if (!full) continue;
    const { view, sub } = full;
    const alert = view.alerts.find((a) => a.kind === "series_ending");
    if (!alert || alert.kind !== "series_ending" || sub.noticeSeries >= alert.series) continue;
    /* Réclamé avant l'envoi, comme les rappels ; rendu si l'envoi échoue. */
    const claimed = (await sql()`
      UPDATE nivex_subscriptions SET notice_series = ${alert.series}
      WHERE id = ${sub.id} AND notice_series < ${alert.series} RETURNING id`) as Row[];
    if (claimed.length === 0) continue;
    const ok = await send(at!, settings, { email: REQUEST_INBOX },
      seriesNotice({ ...emailBase(full, settings, origin), planName: planName(sub, "fr") }, {
        series: alert.series, lastAt: alert.lastAt, termEnds: alert.series >= TERM_SERIES,
      }), sub.clientEmail);
    if (ok) notices++;
    else {
      await sql()`
        UPDATE nivex_subscriptions SET notice_series = ${sub.noticeSeries}
        WHERE id = ${sub.id} AND notice_series = ${alert.series}`.catch(() => {});
    }
  }

  /* — Conservation — les durées promises par la politique de confidentialité.
     Une purge qui échoue n'empêche ni les rappels ni les avis : elle
     reprendra au passage suivant. */
  const purged = await purgeExpired().catch(async (e) => {
    await logEvent("retention_failed", { error: describe(e) });
    return null;
  });
  /* Puis leurs copies dans l'agenda, au mieux : sans Google, elles attendent. */
  const calendarCopies = await purgeCalendarCopies().catch(async (e) => {
    await logEvent("retention_calendar_failed", { error: describe(e) });
    return null;
  });

  /* — Agenda — une fois, après le 1er novembre 2026 : les visites à venir
     prennent dans leur titre et leur description le nom nouveau de leur
     formule (lib/pricing.ts). La même retouche que pour un changement de
     rang, sans message à personne (`sendUpdates=none`). Le passage ne
     s'inscrit que s'il n'a rien manqué ; sinon le suivant reprend. En
     dernier : une retouche lente ne retarde ni les rappels ni la
     conservation. */
  if (at) {
    const renamed = (await sql()`SELECT 1 FROM nivex_migrations WHERE name = 'formules-2026-11-agenda'`) as Row[];
    if (renamed.length === 0) {
      const subs = (await sql()`SELECT id FROM nivex_subscriptions WHERE status = 'active'`) as Row[];
      let failed = 0;
      for (const r of subs) {
        const full = await subOf(r.id as string);
        if (full) failed += await renumberCalendar(full, at, settings, origin);
      }
      if (failed === 0) {
        await sql()`INSERT INTO nivex_migrations (name) VALUES ('formules-2026-11-agenda') ON CONFLICT (name) DO NOTHING`;
      }
      await logEvent("plan_names_calendar", { subscriptions: subs.length, failed });
    }
  }

  /* — Agenda en retard — les visites dont l'événement Google n'a pas suivi
     un geste (Google qui refusait, ou injoignable sur le moment) se remettent
     à l'heure de la base, sans message à personne. Une qui échoue encore
     reste marquée, et l'onglet Abonnés le montre. */
  let calendarFixed = 0;
  if (at) {
    const late = (await sql()`
      SELECT id, subscription_id FROM nivex_bookings
      WHERE calendar_stale_at IS NOT NULL AND status = 'confirmed' AND done_at IS NULL
        AND subscription_id IS NOT NULL AND ends_at > ${now.toISOString()}
      ORDER BY starts_at LIMIT 40`.catch(() => [])) as Row[];
    for (const r of late) {
      const full = await subOf(r.subscription_id as string);
      const v = full?.visits.find((x) => x.id === r.id);
      if (!full || !v || full.sub.status !== "active") continue;
      if ((await placeVisitEvent(full, v, at, settings, origin)).status !== "failed") calendarFixed++;
    }
  }

  await logEvent("daily_done", { reminders, smsReminders, withdrawn, notices, thanks, calendarFixed, day: today, purged, calendarCopies, ...pro, ...pickups });
  return { reminders, smsReminders, notices, thanks, google: Boolean(at), calendarFixed, withdrawn, hoursApplied, ...pro, ...pickups };
}

/**
 * Les séances à remercier : une séance ponctuelle terminée depuis au moins
 * deux heures, ou une visite d'abonné marquée effectuée, dans les trois
 * derniers jours. Jamais un client déjà remercié, quelle que soit la ligne
 * qui porte la date. La fenêtre de trois jours tient aussi la mise en
 * service : un lien collé dans Réglages ne relance pas tous les anciens
 * clients d'un coup. Une visite annulée ne compte pas.
 */
export async function dueReviewRequests(now: Date, exclude: string[] = []): Promise<Booking[]> {
  await ensureSchema();
  const since = new Date(now.getTime() - 3 * DAY).toISOString();
  const settled = new Date(now.getTime() - 2 * 3600_000).toISOString();
  const rows = (await sql()`
    SELECT b.* FROM nivex_bookings b
    WHERE b.status = 'confirmed' AND b.review_asked_at IS NULL
      AND b.client_email NOT LIKE 'efface:%'
      AND lower(b.client_email) <> ALL(${exclude.map((x) => x.toLowerCase())}::text[])
      AND ((b.subscription_id IS NULL AND b.ends_at < ${settled} AND b.ends_at > ${since})
        OR (b.subscription_id IS NOT NULL AND b.done_at IS NOT NULL AND b.done_at > ${since}))
      AND NOT EXISTS (
        SELECT 1 FROM nivex_bookings o
        WHERE lower(o.client_email) = lower(b.client_email) AND o.review_asked_at IS NOT NULL)
    ORDER BY b.ends_at
    LIMIT 40`) as Row[];
  return rows.map(hydrate);
}

/**
 * Réserve le remerciement avant de l'envoyer, comme un rappel : deux passages
 * qui se chevauchent n'en envoient qu'un. La condition « jamais remercié » se
 * relit au moment de poser la date.
 */
async function claimReview(v: Booking): Promise<string | null> {
  const stamp = new Date().toISOString();
  const rows = (await sql()`
    UPDATE nivex_bookings b SET review_asked_at = ${stamp}
    WHERE b.id = ${v.id} AND b.review_asked_at IS NULL AND b.status = 'confirmed'
      AND NOT EXISTS (
        SELECT 1 FROM nivex_bookings o
        WHERE lower(o.client_email) = lower(b.client_email) AND o.review_asked_at IS NOT NULL)
    RETURNING b.id`) as Row[];
  return rows.length > 0 ? stamp : null;
}

async function releaseReview(id: string, stamp: string): Promise<void> {
  await sql()`UPDATE nivex_bookings SET review_asked_at = NULL WHERE id = ${id} AND review_asked_at = ${stamp}`.catch(() => {});
}

/**
 * Réclame un rappel avant de l'envoyer. Deux passages qui se chevauchent — la
 * tâche de Vercel livrée deux fois, ou le bouton de l'artisan pendant qu'elle
 * tourne — lisent les mêmes colonnes vides : seul celui qui pose l'heure en
 * premier envoie. L'heure posée est rendue, pour qu'un envoi raté rende la
 * main au passage suivant ; un arrêt brutal entre les deux perd au plus ce
 * rappel-là, ce qui vaut mieux qu'un rappel en double.
 *
 * La visite doit encore être confirmée, à l'heure lue : déplacée ou annulée
 * pendant que la tâche envoyait les rappels d'avant, elle recevrait sinon
 * l'heure périmée, et le rappel juste ne partirait jamais.
 */
async function claimReminder(v: Booking, kind: "email" | "sms"): Promise<string | null> {
  const stamp = new Date().toISOString();
  const at = v.startsAt.toISOString();
  const rows = (kind === "email"
    ? await sql()`
        UPDATE nivex_bookings SET reminder_sent_at = ${stamp}
        WHERE id = ${v.id} AND reminder_sent_at IS NULL AND status = 'confirmed' AND starts_at = ${at}
        RETURNING id`
    : await sql()`
        UPDATE nivex_bookings SET sms_reminded_at = ${stamp}
        WHERE id = ${v.id} AND sms_reminded_at IS NULL AND status = 'confirmed' AND starts_at = ${at}
        RETURNING id`) as Row[];
  return rows.length > 0 ? stamp : null;
}

async function releaseReminder(id: string, kind: "email" | "sms", stamp: string): Promise<void> {
  await (kind === "email"
    ? sql()`UPDATE nivex_bookings SET reminder_sent_at = NULL WHERE id = ${id} AND reminder_sent_at = ${stamp}`
    : sql()`UPDATE nivex_bookings SET sms_reminded_at = NULL WHERE id = ${id} AND sms_reminded_at = ${stamp}`
  ).catch(() => {});
}

/* ============================ Pour l'affichage ============================ */

/** Le montant d'un cycle de cet abonnement, figé à la souscription. */
export function amountOf(sub: Subscription) {
  return cycleAmount(sub.cycleCents, sub.feePerVisitCents, sub.perCycle);
}

/**
 * Le montant d'un cycle donné : celui qui a été encaissé, quand le paiement
 * a été noté avec son montant ; sinon celui qui se paiera. Un cycle payé
 * avant qu'on note les montants se lit au montant du jour, comme avant.
 */
export function amountOfCycle(sub: Subscription, cycle: number) {
  const paid = sub.paidCycles[String(cycle)] ? Number(sub.paidAmounts[String(cycle)]) : NaN;
  return Number.isFinite(paid) ? paidCycleAmount(sub.cycleCents, paid) : amountOf(sub);
}

export function offsetOf(sub: Subscription): number {
  return startOffset(sub.perCycle, sub.startCycle, sub.startDone);
}

/* ============================ Déplacer, côté client ============================ */

/**
 * Les heures où un client peut déplacer une visite, pour le sélecteur de sa
 * page.
 *
 * L'horaire et le délai de prévenance de la maison, la durée de la visite
 * telle qu'elle est en base — jamais celle du navigateur —, et ce qui occupe
 * l'artisan, comme au déplacement (`visitOccupations`) : ni la visite
 * elle-même, ni un événement Google de son abonnement. L'horizon va jusqu'à
 * deux semaines après elle : une visite de mars doit pouvoir glisser d'un
 * jour, même si la grille publique des séances s'arrête bien avant. Le
 * serveur revérifie tout au moment du déplacement.
 */
export async function visitMoveSlots(full: SubscriptionFull, visit: Booking, opts: { from?: string | null; days?: number }) {
  const settings = await getSettings();
  const tz = settings.timezone;
  const today = dateKey(new Date(), tz);
  let from = opts.from && /^\d{4}-\d{2}-\d{2}$/.test(opts.from) ? opts.from : today;
  if (from < today) from = today;
  const days = Math.min(Math.max(Math.round(Number(opts.days)) || 14, 1), 31);
  const horizonDays = moveHorizonDays(today, dateKey(visit.startsAt, tz), settings.horizonDays);

  const at = await ownerAccessToken().catch(() => null);
  const busy = await visitOccupations(full, at, settings,
    fromWall({ ...parseDateKey(from), hour: 0, minute: 0 }, tz),
    fromWall({ ...parseDateKey(addDaysToKey(from, days)), hour: 0, minute: 0 }, tz), visit.id);

  return {
    timezone: tz, duration: visit.durationMinutes, horizonDays, leadHours: settings.leadHours, today,
    days: computeSlots({
      fromKey: from, days, durationMinutes: visit.durationMinutes, settings: { ...settings, horizonDays }, busy,
      setupMinutes: visit.setupMinutes,
    }),
  };
}

/* ============================ Garde-fous ============================ */

/**
 * Ce qu'un client peut changer lui-même en vingt-quatre heures.
 *
 * Chaque déplacement ou annulation part en courriels et en textos, au client
 * comme à l'artisan, et retouche l'agenda ; le jeton d'un abonnement suffit
 * pour le faire. Sans limite, une boucle entre deux créneaux enverrait des
 * textos sans fin. Au-delà, le client est invité à appeler. Les gestes de
 * l'artisan ne se comptent pas.
 */
export const CLIENT_CHANGES_PER_VISIT = 3;
export const CLIENT_CHANGES_PER_SUBSCRIPTION = 8;

export type ChangeClaim = { allowed: boolean; id: string | null };

/**
 * Le changement se réserve avant de se faire : la réservation s'inscrit
 * d'abord, puis se compte avec les autres, la sienne comprise. De vingt
 * requêtes lancées d'un coup, chacune voit au moins celles inscrites avant
 * elle, et seules les premières passent. Compter les changements une fois
 * faits laissait passer tout le lot. Une réservation refusée, ou dont le
 * changement échoue ensuite, est rendue (`releaseClientChange`).
 */
export async function claimClientChange(full: SubscriptionFull, visit: Booking): Promise<ChangeClaim> {
  let id: string | null = null;
  try {
    await ensureSchema();
    const ins = (await sql()`
      INSERT INTO nivex_events (kind, detail)
      VALUES ('subscription_change_claim', ${JSON.stringify({ ref: visit.ref, subscription: full.sub.ref })}::jsonb)
      RETURNING id`) as Row[];
    id = String(ins[0].id);
    const rows = (await sql()`
      SELECT count(*)::int AS total, count(*) FILTER (WHERE detail->>'ref' = ${visit.ref})::int AS visit
      FROM nivex_events
      WHERE kind = 'subscription_change_claim'
        AND created_at > now() - interval '1 day'
        AND detail->>'subscription' = ${full.sub.ref}`) as Row[];
    if (Number(rows[0]?.visit ?? 0) <= CLIENT_CHANGES_PER_VISIT
      && Number(rows[0]?.total ?? 0) <= CLIENT_CHANGES_PER_SUBSCRIPTION) {
      return { allowed: true, id };
    }
    await releaseClientChange(id);
    return { allowed: false, id: null };
  } catch {
    /* Un compteur muet ne doit pas retirer la main au client. */
    return { allowed: true, id };
  }
}

export async function releaseClientChange(id: string | null): Promise<void> {
  if (!id) return;
  await sql()`DELETE FROM nivex_events WHERE id = ${id} AND kind = 'subscription_change_claim'`.catch(() => {});
}

/**
 * Un abonnement pris en ligne pose six mois de visites d'un coup, et rien ne
 * vérifie l'adresse ni le téléphone. Trois limites, qui ne gardent aucune
 * adresse IP : un seul abonnement en cours par téléphone, un seul par
 * adresse, et quelques-uns par jour en tout. Au-delà, le client est invité à
 * appeler ; l'artisan, lui, en pose autant qu'il le veut.
 */
export const ONLINE_SUBSCRIPTIONS_PER_DAY = 4;

/** Les dix derniers chiffres d'un numéro, l'indicatif 1 retiré : « 514 555-0123 » et « +1 (514) 5550123 » se rejoignent. */
export function phoneKey(phone: string): string | null {
  const d = phone.replace(/\D/g, "");
  const ten = d.length === 11 && d.startsWith("1") ? d.slice(1) : d;
  return ten.length >= 7 ? ten.slice(-10) : null;
}

/** Une adresse ramenée à ses lettres et chiffres, sans accents ni ponctuation, avec son code postal. */
export function addressKey(address: string, postalCode: string): string {
  const flat = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
  return `${flat(address)}|${flat(postalCode)}`;
}

export type OnlineSubscriptionFact = { phone: string; address: string; postalCode: string; active: boolean; recent: boolean };

/** Vrai quand l'abonnement demandé dépasse une des trois limites. */
export function onlineSubscriptionRefused(
  existing: OnlineSubscriptionFact[], input: { phone: string; address: string; postalCode: string },
): boolean {
  if (existing.filter((s) => s.recent).length >= ONLINE_SUBSCRIPTIONS_PER_DAY) return true;
  const phone = phoneKey(input.phone);
  const place = addressKey(input.address, input.postalCode);
  return existing.some((s) => s.active
    && ((phone !== null && phoneKey(s.phone) === phone) || addressKey(s.address, s.postalCode) === place));
}

export async function onlineSubscriptionAllowed(input: { phone: string; address: string; postalCode: string }): Promise<boolean> {
  try {
    await ensureSchema();
    /* « En cours » veut dire une visite encore à venir. Rien ne met fin d'office
       à un abonnement dont les douze mois sont passés : sans ce contrôle, le
       même client, ou le prochain occupant de l'adresse, restait refusé
       jusqu'à ce que l'artisan y mette fin à la main. */
    const rows = (await sql()`
      SELECT s.client_phone, s.address, s.postal_code, s.created_at,
        (s.status = 'active' AND EXISTS (
          SELECT 1 FROM nivex_bookings b
          WHERE b.subscription_id = s.id AND b.status = 'confirmed' AND b.ends_at > now()
        )) AS live
      FROM nivex_subscriptions s
      WHERE s.created_by = 'client' AND (s.status = 'active' OR s.created_at > now() - interval '1 day')`) as Row[];
    const dayAgo = Date.now() - DAY;
    return !onlineSubscriptionRefused(rows.map((r) => ({
      phone: String(r.client_phone ?? ""), address: String(r.address ?? ""), postalCode: String(r.postal_code ?? ""),
      active: r.live === true, recent: new Date(r.created_at as string).getTime() > dayAgo,
    })), input);
  } catch {
    /* createSubscription échouera proprement si la base ne répond pas. */
    return true;
  }
}


