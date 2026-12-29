import { z } from "zod";
import { ensureSchema, logEvent, sql } from "./db";
import { getSettings, getSettingsStrict, type Settings } from "./settings";
import { createEvent, deleteEvent, newEventId, ownerAccessToken, sendGmail } from "./google";
import { pickupPlanEmail, pickupPlanOwnerNotification, type PickupPlanEmailData, type PickupPlanEmailKind } from "./email";
import { ownerSmsNumber, sendSms, SMS } from "./sms";
import { contactEmail, REQUEST_INBOX } from "./brand";
import { loadBusy, overlaps } from "./availability";
import { addDaysToKey, dateKey, formatMoney } from "./time";
import { linkFromCode } from "./partners";
import { shortOrigin, type ShortOrigin } from "./attribution";
import { getPickupConfig, hydratePickup, legSlot, PickupError, type Pickup } from "./pickups";
import {
  DROPOFF_LABELS, DROPOFFS, hmText, isPickupWindow, passageDates, passagePieces, passageRanks, passagesPerCycle, pickupSlots,
  pickupZone, quotePlan, slotSpan, slotText, type Dropoff, type PickupConfig, type PickupPlan, type PickupSlot, type PickupZone,
  type PlanPrices,
} from "./pickup-shared";

/**
 * Les abonnements collecte (7 décembre 2026, demande de l'artisan).
 *
 * Le client choisit une formule, puis le jour et le créneau de son premier
 * passage ; les suivants tombent le même jour de la semaine, au même
 * créneau, chaque semaine (aux deux semaines pour Collecte 10). Chaque
 * passage est une commande de `nivex_pickups` reliée par `subscription_id` :
 * il tient son créneau dans l'horaire de l'artisan, paraît dans la tournée
 * du jour et reçoit son rappel de la veille comme une collecte.
 *
 * - À chaque passage, l'artisan rapporte les vêtements du passage précédent
 *   et prend les nouveaux : la livraison d'un passage est le passage actif
 *   suivant (`relinkDeliveries`). Le premier ne fait que ramasser.
 * - Les passages se posent `AHEAD_DAYS` jours à l'avance, puis la tâche du
 *   matin pose les suivants (`topUpPassages`) : l'abonnement court jusqu'à
 *   ce qu'il prenne fin.
 * - Un mois compte quatre semaines : 4 passages, ou 2 aux deux semaines. Un
 *   passage annulé ne compte pas, et le mois se prolonge d'autant
 *   (`passageRanks`). Le mois se règle à son premier passage.
 * - La formule et ses prix sont figés à la souscription (`plan`,
 *   `cycle_cents`) : un tarif changé ensuite ne réécrit pas un abonné.
 */

type Row = Record<string, unknown>;
type L = "fr" | "en";

/** Les passages posés d'avance : jusqu'à quatre semaines après le premier, puis après aujourd'hui. */
export const AHEAD_DAYS = 28;
/* Les passages dans l'agenda : « Disponible », en banane, comme les collectes. */
const BANANA = "5";

export type PlanSnapshot = PickupPlan & { prices: PlanPrices };

export type PickupSubscription = {
  id: string;
  ref: string;
  status: "active" | "ended";
  locale: L;
  plan: PlanSnapshot;
  clientName: string;
  clientEmail: string;
  clientPhone: string;
  address: string;
  postalCode: string;
  zone: PickupZone;
  dropoff: Dropoff;
  dropoffNote: string | null;
  pants: number;
  wash: boolean;
  hanger: boolean;
  perfume: boolean;
  starch: boolean;
  comment: string | null;
  partnerCode: string | null;
  weekday: number;
  windowStart: string;
  windowEnd: string;
  cycleCents: number;
  paidCycles: number[];
  endedAt: Date | null;
  createdAt: Date;
  /** D'où vient l'abonnement : source, campagne, clic Google Ads (`gclid`). */
  origin: ShortOrigin;
};

function hydrateSub(r: Row): PickupSubscription {
  const plan = (r.plan ?? {}) as PlanSnapshot;
  return {
    id: String(r.id), ref: String(r.ref), status: r.status === "ended" ? "ended" : "active",
    locale: r.locale === "en" ? "en" : "fr",
    plan: { ...plan, everyWeeks: Number(plan.everyWeeks) === 2 ? 2 : 1 },
    clientName: String(r.client_name), clientEmail: String(r.client_email), clientPhone: String(r.client_phone),
    address: String(r.address), postalCode: String(r.postal_code), zone: r.zone === "B" ? "B" : "A",
    dropoff: (DROPOFFS as readonly string[]).includes(String(r.dropoff)) ? (r.dropoff as Dropoff) : "door",
    dropoffNote: (r.dropoff_note as string) ?? null,
    pants: Number(r.pants ?? 0), wash: Boolean(r.wash), hanger: Boolean(r.hanger),
    perfume: Boolean(r.perfume), starch: Boolean(r.starch),
    comment: (r.comment as string) ?? null, partnerCode: (r.partner_code as string) ?? null,
    weekday: Number(r.weekday), windowStart: String(r.window_start), windowEnd: String(r.window_end),
    cycleCents: Number(r.cycle_cents ?? 0),
    paidCycles: Array.isArray(r.paid_cycles) ? (r.paid_cycles as unknown[]).map(Number).filter(Number.isFinite) : [],
    endedAt: r.ended_at ? new Date(r.ended_at as string) : null,
    createdAt: new Date(r.created_at as string),
    origin: {
      source: (r.utm_source as string) ?? null,
      campaign: (r.utm_campaign as string) ?? null,
      gclid: (r.gclid as string) ?? null,
    },
  };
}

export async function findPickupSubscription(id: string): Promise<PickupSubscription | null> {
  await ensureSchema();
  const rows = (await sql()`SELECT * FROM nivex_pickup_subscriptions WHERE id = ${id}`) as Row[];
  return rows[0] ? hydrateSub(rows[0]) : null;
}

async function passagesOf(subId: string): Promise<Pickup[]> {
  const rows = (await sql()`
    SELECT p.*, (SELECT count(*) FROM nivex_pickup_photos f WHERE f.pickup_id = p.id)::int AS photos
    FROM nivex_pickups p WHERE p.subscription_id = ${subId} ORDER BY p.seq`) as Row[];
  return rows.map(hydratePickup);
}

/* ============================ Les mots ============================ */

const WEEKDAYS: Record<L, string[]> = {
  fr: ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"],
  en: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
};

/** « chaque lundi, entre 17 h 30 et 21 h 30 », « un lundi sur deux, … ». */
export function rhythmText(s: Pick<PickupSubscription, "weekday" | "windowStart" | "windowEnd"> & { plan: Pick<PickupPlan, "everyWeeks"> }, locale: L): string {
  const day = WEEKDAYS[locale][s.weekday] ?? "";
  const span = locale === "en"
    ? `between ${hmText(s.windowStart, locale)} and ${hmText(s.windowEnd, locale)}`
    : `entre ${hmText(s.windowStart, locale)} et ${hmText(s.windowEnd, locale)}`;
  const every = locale === "en"
    ? (s.plan.everyWeeks === 2 ? `every other ${day}` : `every ${day}`)
    : (s.plan.everyWeeks === 2 ? `un ${day} sur deux` : `chaque ${day}`);
  return `${every}, ${span}`;
}

/** « Avec lavage · Plié sur carton · 2 pantalons par passage · Parfum ». */
export function optionsText(s: Pick<PickupSubscription, "pants" | "wash" | "hanger" | "perfume" | "starch">, locale: L): string {
  const en = locale === "en";
  return [
    s.wash ? (en ? "With washing" : "Avec lavage") : (en ? "Without washing" : "Sans lavage"),
    s.hanger ? (en ? "On hanger, under cover" : "Sur cintre, sous housse") : (en ? "Folded on card" : "Plié sur carton"),
    ...(s.pants > 0 ? [en ? `${s.pants} trousers per pickup` : `${s.pants} pantalon${s.pants > 1 ? "s" : ""} par passage`] : []),
    ...(s.perfume ? [en ? "Fragrance" : "Parfum"] : []),
    ...(s.starch ? [en ? "Light collar starch" : "Col légèrement amidonné"] : []),
  ].join(" · ");
}

export function planName(plan: Pick<PickupPlan, "fr" | "en">, locale: L): string {
  return locale === "en" ? plan.en : plan.fr;
}

function subQuote(s: PickupSubscription, locale: L = s.locale) {
  return quotePlan(s.plan, { pants: s.pants, wash: s.wash, hanger: s.hanger }, s.zone, s.plan.prices, locale);
}

function emailData(s: PickupSubscription, passage: PickupSlot, currency: string, extra: Partial<PickupPlanEmailData> = {}): PickupPlanEmailData {
  const q = subQuote(s);
  const money = (c: number) => formatMoney(c, currency, s.locale);
  return {
    locale: s.locale, name: s.clientName, ref: s.ref, plan: planName(s.plan, s.locale),
    rhythm: rhythmText(s, s.locale), passageText: slotText(passage, s.locale), firstPassage: false,
    address: [s.address, s.postalCode].join(", "),
    dropoff: DROPOFF_LABELS[s.locale][s.dropoff] + (s.dropoffNote ? ` (${s.dropoffNote})` : ""),
    options: optionsText(s, s.locale),
    lines: q.lines.map((l) => ({ label: l.label, qty: l.qty, amount: money(l.amountCents) })),
    total: money(s.cycleCents),
    ...extra,
  };
}

/* ============================ Les créneaux ============================ */

/** Le créneau de la semaine d'un abonné, au jour `key`. */
function slotOn(s: Pick<PickupSubscription, "windowStart" | "windowEnd">, key: string): PickupSlot {
  return { date: key, start: s.windowStart, end: s.windowEnd };
}

/** Combien de passages se posent d'un coup : ceux des quatre premières semaines. */
export function initialPassages(everyWeeks: number): number {
  return Math.floor(AHEAD_DAYS / (7 * everyWeeks)) + 1;
}

/**
 * Les premiers passages proposés pour une formule : les créneaux de collecte
 * des réglages dont tous les passages des quatre premières semaines sont
 * libres (séances, séances entreprises, événements de l'agenda, battement
 * compris). Les collectes, elles, ne ferment rien.
 */
export async function planSlots(plan: Pick<PickupPlan, "everyWeeks">, now = new Date()): Promise<PickupSlot[]> {
  const [config, settings] = await Promise.all([getPickupConfig(), getSettings()]);
  return planSlotsWith(config, settings, plan, now);
}

export async function planSlotsWith(config: PickupConfig, settings: Settings, plan: Pick<PickupPlan, "everyWeeks">, now = new Date()): Promise<PickupSlot[]> {
  const tz = settings.timezone;
  const n = initialPassages(plan.everyWeeks);
  const candidates = pickupSlots(config, dateKey(now, tz), now.getTime(), tz);
  if (candidates.length === 0) return [];
  const series = (s: PickupSlot) => passageDates(s.date, plan.everyWeeks, n).map((d) => slotSpan({ ...s, date: d }, tz));
  const spans = candidates.flatMap(series);
  const pad = settings.bufferMinutes * 60_000;
  const at = settings.connected ? await ownerAccessToken().catch(() => null) : null;
  const busy = await loadBusy({
    accessToken: at, settings, withPickups: false,
    timeMin: new Date(Math.min(...spans.map((x) => x.start)) - pad),
    timeMax: new Date(Math.max(...spans.map((x) => x.end)) + pad),
  });
  const free = (i: { start: number; end: number }) => !busy.some((b) => overlaps(i, { start: b.start - pad, end: b.end + pad }));
  return candidates.filter((s) => series(s).every(free));
}

/* ============================ Souscrire ============================ */

const PHONE_RE = /^[+()\d\s.-]{7,24}$/;

export const PlanInput = z.object({
  locale: z.enum(["fr", "en"]).default("fr"),
  plan: z.string().trim().min(2).max(40),
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().toLowerCase().email().max(160),
  phone: z.string().trim().regex(PHONE_RE),
  address: z.string().trim().min(5).max(200),
  postalCode: z.string().trim().min(3).max(10),
  dropoff: z.enum(DROPOFFS),
  dropoffNote: z.string().trim().max(200).optional().default(""),
  pants: z.number().int().min(0).max(50).default(0),
  wash: z.boolean(),
  hanger: z.boolean(),
  perfume: z.boolean().default(false),
  starch: z.boolean().default(false),
  cleanDry: z.boolean().default(false),
  accept: z.literal(true),
  partnerCode: z.string().trim().max(40).optional().default(""),
  comment: z.string().trim().max(1000).optional().default(""),
  slot: z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), start: z.string(), end: z.string() }),
  hp: z.string().max(200).optional().default(""),
  /* La provenance retenue par le navigateur, nettoyée par `shortOrigin`. */
  attribution: z.unknown().optional(),
});
export type PlanInputType = z.infer<typeof PlanInput>;

function newRef(): string {
  const alphabet = "ACDEFGHJKLMNPQRSTUVWXY3479";
  const buf = crypto.getRandomValues(new Uint8Array(6));
  return `CLA-${[...buf].map((b) => alphabet[b % alphabet.length]).join("")}`;
}

/** Les pièces d'un passage, aux clés des produits de la collecte. */
function passageCounts(s: PickupSubscription): Record<string, number> {
  const x = passagePieces(s.plan, s.pants);
  const out: Record<string, number> = {};
  if (x.shirts > 0) out.chemise = x.shirts;
  if (x.pants > 0) out.pantalon = x.pants;
  if (x.sheets > 0) out["parure-double"] = x.sheets;
  return out;
}

/** Un passage de plus, au rang `seq`. Rien si ce rang existe déjà (deux tâches du matin ensemble). */
async function insertPassage(s: PickupSubscription, seq: number, slot: PickupSlot, tz: string): Promise<Pickup | null> {
  const span = slotSpan(slot, tz);
  const rows = (await sql()`
    INSERT INTO nivex_pickups (ref, locale, client_name, client_email, client_phone, address, postal_code, zone,
      dropoff, dropoff_note, wash, hanger, perfume, starch, comment, partner_code, estimate, estimate_cents, invoice_auto,
      pickup_start, pickup_end, delivery_start, delivery_end, subscription_id, seq)
    VALUES (${`${s.ref}-${seq}`}, ${s.locale}, ${s.clientName}, ${s.clientEmail}, ${s.clientPhone}, ${s.address}, ${s.postalCode}, ${s.zone},
      ${s.dropoff}, ${s.dropoffNote}, ${s.wash}, ${s.hanger}, ${s.perfume}, ${s.starch}, ${s.comment}, ${s.partnerCode},
      ${JSON.stringify(passageCounts(s))}::jsonb, 0, false,
      ${new Date(span.start).toISOString()}, ${new Date(span.end).toISOString()},
      ${new Date(span.start).toISOString()}, ${new Date(span.end).toISOString()}, ${s.id}, ${seq})
    ON CONFLICT (subscription_id, seq) WHERE subscription_id IS NOT NULL DO NOTHING
    RETURNING *, 0 AS photos`) as Row[];
  return rows[0] ? hydratePickup(rows[0]) : null;
}

/**
 * La livraison de chaque passage : le passage actif suivant. Le dernier
 * livre au créneau d'après, posé ou non. Un passage déjà livré ne bouge pas.
 */
export async function relinkDeliveries(s: PickupSubscription, tz: string): Promise<void> {
  const list = (await passagesOf(s.id)).filter((p) => p.status !== "cancelled");
  const step = 7 * s.plan.everyWeeks;
  for (let i = 0; i < list.length; i++) {
    const p = list[i];
    if (p.status === "delivered" || p.status === "paid") continue;
    const next = list[i + 1];
    const slot = next ? legSlot(next.pickupStart, next.pickupEnd, tz)
      : slotOn(s, addDaysToKey(dateKey(p.pickupStart, tz), step));
    const span = slotSpan(slot, tz);
    if (span.start === p.deliveryStart.getTime() && span.end === p.deliveryEnd.getTime()) continue;
    await sql()`
      UPDATE nivex_pickups SET delivery_start = ${new Date(span.start).toISOString()}, delivery_end = ${new Date(span.end).toISOString()},
        updated_at = now() WHERE id = ${p.id}`;
  }
}

/** Le passage dans l'agenda Google, « Disponible » : affiché, la base bloque. */
async function placePassageEvent(s: PickupSubscription, p: Pickup, settings: Settings, at: string | null): Promise<void> {
  if (!at) return;
  const id = newEventId();
  const x = passagePieces(s.plan, s.pants);
  const desc = [
    `${s.clientName} · ${s.clientPhone}`,
    `${planName(s.plan, "fr")} · passage ${p.seq ?? ""}`,
    `${DROPOFF_LABELS.fr[s.dropoff]}${s.dropoffNote ? ` (${s.dropoffNote})` : ""}`,
    `${x.shirts} chemise${x.shirts > 1 ? "s" : ""}${x.pants ? `, ${x.pants} pantalon${x.pants > 1 ? "s" : ""}` : ""}${x.sheets ? `, ${x.sheets} parure${x.sheets > 1 ? "s" : ""}` : ""}${s.wash ? ", avec lavage" : ""}`,
    (p.seq ?? 1) > 1 ? "Rapporter les vêtements du passage précédent." : "Premier passage : ramasser seulement.",
    `Référence ${p.ref}`,
  ].join("\n");
  try {
    await createEvent(at, {
      id, calendarId: settings.calendarId, timeZone: settings.timezone, colorId: BANANA, transparent: true,
      summary: `Passage · ${s.clientName} · ${planName(s.plan, "fr")}`,
      description: desc, location: `${s.address}, ${s.postalCode}`,
      start: p.pickupStart.toISOString(), end: p.pickupEnd.toISOString(),
    });
    await sql()`UPDATE nivex_pickups SET google_pickup_event = ${id} WHERE id = ${p.id}`;
  } catch (e) {
    await logEvent("pickup_calendar_failed", { ref: p.ref, leg: "passage", error: String((e as Error)?.message ?? e).slice(0, 200) });
  }
}

async function removePassageEvents(ids: string[], settings: Settings): Promise<void> {
  if (ids.length === 0) return;
  const rows = (await sql()`
    SELECT id, google_pickup_event, google_delivery_event FROM nivex_pickups WHERE id = ANY(${ids}::uuid[])`) as Row[];
  const at = settings.connected ? await ownerAccessToken().catch(() => null) : null;
  if (!at) return;
  for (const r of rows) {
    for (const ev of [r.google_pickup_event, r.google_delivery_event]) {
      if (ev) await deleteEvent(at, settings.calendarId, String(ev), { notify: false }).catch(() => {});
    }
    await sql()`UPDATE nivex_pickups SET google_pickup_event = NULL, google_delivery_event = NULL WHERE id = ${r.id as string}`;
  }
}

/**
 * Un abonnement collecte pris sur le site. Tout se relit ici : la pause, la
 * formule, la zone, le créneau (réglé, à venir, libre pour chaque passage des
 * quatre premières semaines), les prix. Le code partenaire se lit après coup
 * et ne change aucun prix.
 */
export async function createPickupSubscription(input: PlanInputType, now = new Date()): Promise<{ subscription: PickupSubscription; passages: Pickup[] }> {
  const settings = await getSettingsStrict();
  if (settings.paused) throw new PickupError("paused");
  const config = await getPickupConfig();
  const tz = settings.timezone;

  const plan = config.plans.find((p) => p.key === input.plan && p.active);
  if (!plan) throw new PickupError("invalid_plan");
  const zone = pickupZone(input.postalCode, config);
  if (!zone) throw new PickupError("out_of_area");
  if (!input.wash && !input.cleanDry) throw new PickupError("clean_dry");
  /* Le lavage des abonnements collecte n'est plus offert (29 décembre 2026) :
     le nettoyage suit sa grille, à part. Une page restée ouverte qui l'envoie
     encore souscrit sans lavage, au prix affiché sans lui ; les abonnés
     d'avant gardent le leur, figé dans leur ligne. */
  const wash = false;
  const pants = Math.min(input.pants, plan.shirts);

  if (!isPickupWindow(input.slot, config.pickupWindows)) throw new PickupError("invalid_slot");
  const offered = await planSlotsWith(config, settings, plan, now);
  const slot = offered.find((s) => s.date === input.slot.date && s.start === input.slot.start && s.end === input.slot.end);
  if (!slot) throw new PickupError("slot_taken");

  const prices: PlanPrices = {
    hangerCents: config.hangerCents, hangerMax: config.hangerMax,
    planFeeACents: config.planFeeACents, planFeeBCents: config.planFeeBCents, planPantsCents: config.planPantsCents,
    planWashCents: config.planWashCents, planSheetWashCents: config.planSheetWashCents,
  };
  const snapshot: PlanSnapshot = { ...plan, prices };
  const q = quotePlan(plan, { pants, wash, hanger: input.hanger }, zone, prices, input.locale);
  const postal = input.postalCode.toUpperCase().replace(/\s+/g, "").replace(/^(.{3})(.+)$/, "$1 $2");
  const weekday = new Date(`${slot.date}T12:00:00Z`).getUTCDay();
  const origin = shortOrigin(input.attribution);

  await ensureSchema();
  const rows = (await sql()`
    INSERT INTO nivex_pickup_subscriptions (ref, locale, plan_key, plan, client_name, client_email, client_phone, address,
      postal_code, zone, dropoff, dropoff_note, pants, wash, hanger, perfume, starch, comment, weekday, window_start, window_end, cycle_cents,
      utm_source, utm_campaign, gclid)
    VALUES (${newRef()}, ${input.locale}, ${plan.key}, ${JSON.stringify(snapshot)}::jsonb, ${input.name}, ${input.email}, ${input.phone},
      ${input.address}, ${postal}, ${zone}, ${input.dropoff}, ${input.dropoffNote || null}, ${pants}, ${wash}, ${input.hanger},
      ${input.perfume}, ${input.starch}, ${input.comment || null}, ${weekday}, ${slot.start}, ${slot.end}, ${q.cycleCents},
      ${origin.source}, ${origin.campaign}, ${origin.gclid})
    RETURNING *`) as Row[];
  let sub = hydrateSub(rows[0]);

  const passages: Pickup[] = [];
  const dates = passageDates(slot.date, plan.everyWeeks, initialPassages(plan.everyWeeks));
  for (let i = 0; i < dates.length; i++) {
    const p = await insertPassage(sub, i + 1, slotOn(sub, dates[i]), tz);
    if (p) passages.push(p);
  }
  await relinkDeliveries(sub, tz);
  await logEvent("pickup_plan_created", { ref: sub.ref, plan: plan.key, zone, passages: passages.length });

  if (input.partnerCode) {
    const link = await linkFromCode({ code: input.partnerCode, email: sub.clientEmail, name: sub.clientName, pickupId: passages[0]?.id ?? null });
    if (link.code) {
      await sql()`UPDATE nivex_pickup_subscriptions SET partner_code = ${link.code} WHERE id = ${sub.id}`;
      await sql()`UPDATE nivex_pickups SET partner_code = ${link.code} WHERE subscription_id = ${sub.id}`;
      sub = { ...sub, partnerCode: link.code };
    }
  }

  /* L'agenda et les messages suivent ; aucun ne fait échouer l'abonnement. */
  const at = settings.connected ? await ownerAccessToken().catch(() => null) : null;
  for (const p of passages) await placePassageEvent(sub, p, settings, at).catch(() => {});
  await notifySubscription(sub, "confirmed", slot, settings).catch(() => {});
  await notifyOwnerNew(sub, slot, passages, settings).catch(() => {});
  return { subscription: sub, passages: await passagesOf(sub.id) };
}

/** Le courriel et le texto d'un message à l'abonné. Jamais d'exception. */
export async function notifySubscription(
  s: PickupSubscription, kind: PickupPlanEmailKind, passage: PickupSlot, settings: Settings, extra: Partial<PickupPlanEmailData> = {},
): Promise<{ email: boolean; sms: boolean }> {
  const d = emailData(s, passage, settings.currency || "CAD", extra);
  let email = false;
  const at = settings.connected ? await ownerAccessToken().catch(() => null) : null;
  if (at) {
    const m = pickupPlanEmail(d, kind);
    try {
      await sendGmail(at, {
        to: s.clientEmail, toName: s.clientName, subject: m.subject, html: m.html, text: m.text,
        fromName: settings.businessName || "NIVEX", replyTo: contactEmail(),
      });
      email = true;
    } catch (e) {
      await logEvent("pickup_email_failed", { kind: `plan_${kind}`, error: String((e as Error)?.message ?? e).slice(0, 300) });
    }
  }
  const name = planName(s.plan, s.locale);
  const span = d.passageText.replace(/^.*?(entre|between)/, "$1");
  const body = kind === "confirmed" ? SMS.pickupPlanConfirmed(s.locale, name, d.passageText)
    : kind === "reminder" ? SMS.pickupPlanReminder(s.locale, span, Boolean(extra.today), d.firstPassage)
      : kind === "cancelled" ? SMS.pickupPlanCancelled(s.locale, d.passageText)
        : SMS.pickupPlanEnded(s.locale, name);
  const sms = await sendSms(s.clientPhone, body, s.ref);
  await logEvent("pickup_plan_notified", { ref: s.ref, kind, email, sms });
  return { email, sms };
}

async function notifyOwnerNew(s: PickupSubscription, first: PickupSlot, passages: Pickup[], settings: Settings): Promise<void> {
  const tz = settings.timezone;
  const fr: PickupSubscription = { ...s, locale: "fr" };
  const d = emailData(fr, first, settings.currency || "CAD");
  const at = settings.connected ? await ownerAccessToken().catch(() => null) : null;
  if (at) {
    const m = pickupPlanOwnerNotification({
      ...d, locale: s.locale, phone: s.clientPhone, email: s.clientEmail, comment: s.comment, partnerCode: s.partnerCode,
      passages: passages.map((p) => slotText(legSlot(p.pickupStart, p.pickupEnd, tz), "fr").replace(/, entre.*$/, "")),
    });
    await sendGmail(at, {
      to: REQUEST_INBOX, subject: m.subject, html: m.html, text: m.text,
      fromName: settings.businessName || "NIVEX", replyTo: s.clientEmail,
    }).catch((e) => logEvent("pickup_email_failed", { kind: "plan_owner", error: String((e as Error)?.message ?? e).slice(0, 300) }));
  }
  const own = ownerSmsNumber();
  if (own) await sendSms(own, SMS.owner.newPickupPlan(s.clientName, planName(s.plan, "fr"), d.passageText, s.postalCode), s.ref);
}

/** Client non averti : un mot à la maison, comme pour les autres gestes. */
async function quietNotice(s: PickupSubscription, what: string, detail: string, settings: Settings): Promise<void> {
  const at = settings.connected ? await ownerAccessToken().catch(() => null) : null;
  if (!at) return;
  const text = [`${what} sans avertir le client.`, "", `Client : ${s.clientName} (${s.ref})`, `Formule : ${planName(s.plan, "fr")}`, detail].join("\n");
  await sendGmail(at, {
    to: REQUEST_INBOX, subject: `Client non averti — ${what.toLowerCase()} · ${s.clientName}`,
    html: `<pre style="font-family:Helvetica,Arial,sans-serif;font-size:14px;white-space:pre-wrap;">${text.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!)}</pre>`,
    text, fromName: settings.businessName || "NIVEX",
  }).catch(() => {});
}

/* ============================ La suite des passages ============================ */

/**
 * Pose les passages qui manquent jusqu'à `AHEAD_DAYS` jours d'ici, au même
 * jour et au même créneau. Un passage qui tombe sur une séance déjà posée
 * se pose quand même (l'abonné l'attend) : l'artisan reçoit un mot pour
 * trancher.
 */
export async function topUpPassages(s: PickupSubscription, settings: Settings, now = new Date()): Promise<number> {
  if (s.status !== "active") return 0;
  const tz = settings.timezone;
  const list = await passagesOf(s.id);
  const last = list[list.length - 1];
  if (!last) return 0;
  const limit = addDaysToKey(dateKey(now, tz), AHEAD_DAYS);
  const step = 7 * s.plan.everyWeeks;
  let key = dateKey(last.pickupStart, tz);
  let seq = last.seq ?? list.length;
  const made: Pickup[] = [];
  for (let guard = 0; guard < 60; guard++) {
    key = addDaysToKey(key, step);
    if (key > limit) break;
    seq++;
    const p = await insertPassage(s, seq, slotOn(s, key), tz);
    if (p) made.push(p);
  }
  if (made.length === 0) return 0;
  await relinkDeliveries(s, tz);
  const at = settings.connected ? await ownerAccessToken().catch(() => null) : null;
  for (const p of made) await placePassageEvent(s, p, settings, at).catch(() => {});

  /* Un passage sur une séance déjà posée : l'artisan en est averti. */
  const pad = settings.bufferMinutes * 60_000;
  const busy = await loadBusy({
    accessToken: at, settings, withPickups: false,
    timeMin: new Date(Math.min(...made.map((p) => p.pickupStart.getTime())) - pad),
    timeMax: new Date(Math.max(...made.map((p) => p.pickupEnd.getTime())) + pad),
  }).catch(() => []);
  const clashes = made.filter((p) => busy.some((b) => overlaps({ start: p.pickupStart.getTime(), end: p.pickupEnd.getTime() }, { start: b.start - pad, end: b.end + pad })));
  if (clashes.length > 0) {
    await logEvent("pickup_plan_conflict", { ref: s.ref, count: clashes.length });
    await quietNotice(s, "Passage posé sur un autre rendez-vous",
      `Passage${clashes.length > 1 ? "s" : ""} : ${clashes.map((p) => slotText(legSlot(p.pickupStart, p.pickupEnd, tz), "fr")).join(" ; ")}\nÀ déplacer ou à annuler depuis l'onglet Abonnés.`,
      settings).catch(() => {});
  }
  return made.length;
}

/* ============================ Les gestes de l'artisan ============================ */

export const PassageCancelInput = z.object({ id: z.string().uuid(), notify: z.boolean().optional() });

/**
 * Un passage annulé (« Avertir le client » cochée par défaut, comme toute
 * annulation). Il ne compte plus dans le mois, qui se prolonge ; les
 * vêtements du passage précédent sont rapportés au passage suivant.
 */
export async function cancelPassage(raw: z.input<typeof PassageCancelInput>, now = new Date()): Promise<{ passage: Pickup; notified?: { email: boolean; sms: boolean } }> {
  const i = PassageCancelInput.parse(raw);
  await ensureSchema();
  const rows = (await sql()`SELECT p.*, 0 AS photos FROM nivex_pickups p WHERE id = ${i.id}`) as Row[];
  if (!rows[0]) throw new PickupError("not_found");
  const p = hydratePickup(rows[0]);
  if (!p.subscriptionId) throw new PickupError("not_found");
  if (p.status === "cancelled") return { passage: p };
  if (p.status !== "booked") throw new PickupError("already_picked");
  const s = await findPickupSubscription(p.subscriptionId);
  if (!s) throw new PickupError("not_found");
  const settings = await getSettings();
  const tz = settings.timezone;
  await sql()`UPDATE nivex_pickups SET status = 'cancelled', cancelled_at = now(), updated_at = now() WHERE id = ${p.id}`;
  await removePassageEvents([p.id], settings);
  await relinkDeliveries(s, tz);
  await topUpPassages(s, settings, now).catch(() => 0);
  await logEvent("pickup_plan_passage_cancelled", { ref: p.ref, notify: i.notify !== false });
  const slot = legSlot(p.pickupStart, p.pickupEnd, tz);
  const passage = hydratePickup(((await sql()`SELECT p.*, 0 AS photos FROM nivex_pickups p WHERE id = ${p.id}`) as Row[])[0]);
  if (i.notify === false) {
    await quietNotice(s, "Passage annulé", `Passage : ${slotText(slot, "fr")}`, settings);
    return { passage };
  }
  return { passage, notified: await notifySubscription(s, "cancelled", slot, settings) };
}

export const PlanEndInput = z.object({ id: z.string().uuid(), notify: z.boolean().optional() });

/**
 * L'abonnement prend fin (« Avertir le client » décochée par défaut, comme
 * pour un abonnement à domicile) : les passages à venir encore réservés
 * s'annulent ; les vêtements déjà ramassés sont rapportés au créneau prévu.
 */
export async function endPickupSubscription(raw: z.input<typeof PlanEndInput>, now = new Date()): Promise<{ subscription: PickupSubscription; cancelled: number; notified?: { email: boolean; sms: boolean } }> {
  const i = PlanEndInput.parse(raw);
  const s = await findPickupSubscription(i.id);
  if (!s) throw new PickupError("not_found");
  if (s.status === "ended") return { subscription: s, cancelled: 0 };
  const settings = await getSettings();
  await sql()`UPDATE nivex_pickup_subscriptions SET status = 'ended', ended_at = now(), updated_at = now() WHERE id = ${s.id}`;
  const gone = (await sql()`
    UPDATE nivex_pickups SET status = 'cancelled', cancelled_at = now(), updated_at = now()
    WHERE subscription_id = ${s.id} AND status = 'booked' AND pickup_start > ${now.toISOString()}
    RETURNING id`) as Row[];
  await removePassageEvents(gone.map((r) => String(r.id)), settings);
  const ended = (await findPickupSubscription(s.id))!;
  await relinkDeliveries(ended, settings.timezone);
  await logEvent("pickup_plan_ended", { ref: s.ref, cancelled: gone.length, notify: Boolean(i.notify) });
  const first = await passagesOf(s.id);
  const anchor = first[0] ? legSlot(first[0].pickupStart, first[0].pickupEnd, settings.timezone) : slotOn(s, dateKey(now, settings.timezone));
  if (i.notify) return { subscription: ended, cancelled: gone.length, notified: await notifySubscription(ended, "ended", anchor, settings) };
  await quietNotice(ended, "Abonnement collecte terminé", `${gone.length} passage${gone.length > 1 ? "s" : ""} à venir annulé${gone.length > 1 ? "s" : ""}.`, settings);
  return { subscription: ended, cancelled: gone.length };
}

export const PlanPaidInput = z.object({ id: z.string().uuid(), cycle: z.number().int().min(1).max(500), paid: z.boolean() });

/** « Paiement reçu » pour un mois : il se règle à son premier passage. */
export async function setPlanCyclePaid(raw: z.input<typeof PlanPaidInput>): Promise<PickupSubscription> {
  const i = PlanPaidInput.parse(raw);
  await ensureSchema();
  if (i.paid) {
    await sql()`UPDATE nivex_pickup_subscriptions SET paid_cycles = array_append(paid_cycles, ${i.cycle}::int), updated_at = now()
      WHERE id = ${i.id} AND NOT (${i.cycle}::int = ANY(paid_cycles))`;
  } else {
    await sql()`UPDATE nivex_pickup_subscriptions SET paid_cycles = array_remove(paid_cycles, ${i.cycle}::int), updated_at = now() WHERE id = ${i.id}`;
  }
  const s = await findPickupSubscription(i.id);
  if (!s) throw new PickupError("not_found");
  return s;
}

/* ============================ L'onglet Abonnés ============================ */

export type PassageView = {
  id: string; ref: string; seq: number; status: string; start: string; end: string;
  cycle: number | null; pos: number | null; first: boolean; pickedAt: string | null; deliveredAt: string | null;
};

export type PickupSubscriptionView = {
  id: string; ref: string; status: "active" | "ended"; locale: L;
  planKey: string; planName: string; rhythm: string; perCycle: number;
  clientName: string; clientEmail: string; clientPhone: string; address: string; postalCode: string; zone: PickupZone;
  dropoff: string; options: string; comment: string | null; partnerCode: string | null;
  /** Source et campagne de la première visite ; `googleAds` : arrivé par une annonce. */
  source: string | null; googleAds: boolean;
  cycleCents: number; lines: { label: string; qty: number; amountCents: number }[];
  paidCycles: number[]; currentCycle: number; done: number; endedAt: string | null; createdAt: string;
  passages: PassageView[];
};

export function viewSubscription(s: PickupSubscription, passages: Pickup[], now = new Date()): PickupSubscriptionView {
  const perCycle = passagesPerCycle(s.plan);
  const ranks = passageRanks(passages.map((p) => p.status), perCycle);
  const nextOpen = passages.findIndex((p, i) => ranks[i] && p.pickupStart.getTime() >= now.getTime() - 6 * 3600_000 && p.status === "booked");
  const current = nextOpen >= 0 ? ranks[nextOpen]!.cycle : Math.max(1, ...ranks.map((r) => r?.cycle ?? 1));
  return {
    id: s.id, ref: s.ref, status: s.status, locale: s.locale,
    planKey: s.plan.key, planName: planName(s.plan, "fr"), rhythm: rhythmText(s, "fr"), perCycle,
    clientName: s.clientName, clientEmail: s.clientEmail, clientPhone: s.clientPhone, address: s.address, postalCode: s.postalCode, zone: s.zone,
    dropoff: DROPOFF_LABELS.fr[s.dropoff] + (s.dropoffNote ? ` (${s.dropoffNote})` : ""), options: optionsText(s, "fr"),
    comment: s.comment, partnerCode: s.partnerCode,
    source: [s.origin.source, s.origin.campaign].filter(Boolean).join(" · ") || null, googleAds: Boolean(s.origin.gclid),
    cycleCents: s.cycleCents, lines: subQuote(s, "fr").lines.map((l) => ({ label: l.label, qty: l.qty, amountCents: l.amountCents })),
    paidCycles: s.paidCycles, currentCycle: current,
    done: passages.filter((p) => p.pickedAt && p.status !== "cancelled").length,
    endedAt: s.endedAt?.toISOString() ?? null, createdAt: s.createdAt.toISOString(),
    passages: passages.map((p, i) => ({
      id: p.id, ref: p.ref, seq: p.seq ?? i + 1, status: p.status,
      start: p.pickupStart.toISOString(), end: p.pickupEnd.toISOString(),
      cycle: ranks[i]?.cycle ?? null, pos: ranks[i]?.pos ?? null, first: ranks[i]?.pos === 1,
      pickedAt: p.pickedAt?.toISOString() ?? null, deliveredAt: p.deliveredAt?.toISOString() ?? null,
    })),
  };
}

export async function listPickupSubscriptions(now = new Date()): Promise<PickupSubscriptionView[]> {
  await ensureSchema();
  const subs = ((await sql()`
    SELECT * FROM nivex_pickup_subscriptions
    WHERE status = 'active' OR ended_at > now() - interval '120 days'
    ORDER BY status, created_at DESC LIMIT 200`) as Row[]).map(hydrateSub);
  if (subs.length === 0) return [];
  const rows = (await sql()`
    SELECT p.*, 0 AS photos FROM nivex_pickups p WHERE p.subscription_id = ANY(${subs.map((s) => s.id)}::uuid[]) ORDER BY p.seq`) as Row[];
  const by = new Map<string, Pickup[]>();
  for (const r of rows) {
    const p = hydratePickup(r);
    by.set(p.subscriptionId!, [...(by.get(p.subscriptionId!) ?? []), p]);
  }
  return subs.map((s) => viewSubscription(s, by.get(s.id) ?? [], now));
}

/* ============================ La tâche du matin ============================ */

/** Le rappel de la veille d'un passage : le texte de l'abonné, avec le paiement au premier passage du mois. */
export async function passageReminder(p: Pickup, settings: Settings, channel: "email" | "sms"): Promise<boolean> {
  if (!p.subscriptionId) return false;
  const s = await findPickupSubscription(p.subscriptionId);
  if (!s || s.status !== "active") return false;
  const tz = settings.timezone;
  const list = await passagesOf(s.id);
  const ranks = passageRanks(list.map((x) => x.status), passagesPerCycle(s.plan));
  const i = list.findIndex((x) => x.id === p.id);
  const r = i >= 0 ? ranks[i] : null;
  const firstPassage = list.findIndex((x) => x.status !== "cancelled") === i;
  const payNow = Boolean(r && r.pos === 1 && !s.paidCycles.includes(r.cycle));
  const slot = legSlot(p.pickupStart, p.pickupEnd, tz);
  if (channel === "sms") {
    const span = slotText(slot, s.locale).replace(/^.*?(entre|between)/, "$1");
    return sendSms(s.clientPhone, SMS.pickupPlanReminder(s.locale, span, false, firstPassage), p.ref);
  }
  const at = settings.connected ? await ownerAccessToken().catch(() => null) : null;
  if (!at) return false;
  const m = pickupPlanEmail(emailData(s, slot, settings.currency || "CAD", { today: false, firstPassage, payNow }), "reminder");
  await sendGmail(at, {
    to: s.clientEmail, toName: s.clientName, subject: m.subject, html: m.html, text: m.text,
    fromName: settings.businessName || "NIVEX", replyTo: contactEmail(),
  });
  return true;
}

/** Chaque matin : les passages des abonnements actifs posés jusqu'à quatre semaines d'ici. */
export async function runPickupPlansDaily(now: Date, settings: Settings): Promise<{ passagesAdded: number }> {
  await ensureSchema();
  const subs = ((await sql()`SELECT * FROM nivex_pickup_subscriptions WHERE status = 'active'`) as Row[]).map(hydrateSub);
  let passagesAdded = 0;
  for (const s of subs) passagesAdded += await topUpPassages(s, settings, now).catch(() => 0);
  return { passagesAdded };
}
