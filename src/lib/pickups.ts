import { z } from "zod";
import { ensureSchema, logEvent, sql } from "./db";
import { getSettings, getSettingsStrict, type Settings } from "./settings";
import { createEvent, deleteEvent, newEventId, ownerAccessToken, patchEvent, sendGmail } from "./google";
import { pickupEmail, pickupOwnerNotification, type PickupEmailData, type PickupEmailKind } from "./email";
import { ownerSmsNumber, sendSms, SMS } from "./sms";
import { contactEmail, REQUEST_INBOX } from "./brand";
import { loadBusy, overlaps, type Interval } from "./availability";
import { dateKey, formatMoney, toWall } from "./time";
import { linkFromCode } from "./partners";
import { shortOrigin, type ShortOrigin } from "./attribution";
import type { InvoiceLine } from "./invoice-shared";
import {
  cleanCleaning, cleaningFromPickup, freezeCleaning, hasCleaning, pressingCounts, quoteCleaning,
  type Cleaning, type CleaningQuote,
} from "./cleaning-shared";
import {
  cleanCounts, cleanPickupConfig, deliveryFor, DROPOFF_LABELS, DROPOFFS, isPickupWindow, pickupConfigProblems, pickupSlots,
  pickupZone, quotePickup, slotSpan, slotText, type Dropoff, type PickupConfig, type PickupCounts, type PickupProduct,
  type PickupSlot, type PickupStatus, type PickupZone,
} from "./pickup-shared";

/**
 * La collecte et livraison (6 décembre 2026, demande de l'artisan) : les
 * commandes en base, leurs créneaux dans l'horaire, leurs messages, leur
 * facture. Les calculs purs vivent dans `lib/pickup-shared.ts`.
 *
 * - Le navigateur ne décide de rien : `createPickup` relit le créneau, la
 *   zone, les produits et les prix depuis les réglages en base.
 * - Une commande tient son créneau de collecte, puis son créneau de
 *   livraison, dans l'horaire de l'artisan (`pickupLegs`, lib/availability.ts) :
 *   une séance à domicile ne s'y réserve plus, et un créneau qu'une séance
 *   touche déjà n'est pas proposé.
 * - Les prix sont figés à la réservation (`prices`) : un tarif changé
 *   ensuite ne réécrit pas une commande en cours.
 * - Chaque message part au nom de la maison, signé « L'équipe NIVEX ».
 */

type Row = Record<string, unknown>;
type L = "fr" | "en";

/* Les tournées dans l'agenda Google : « Disponible », en banane (5), pour
   les voir sans rien bloquer chez Google ; c'est la base qui bloque. */
const BANANA = "5";
/** Les photos de défauts : 8 par commande, 900 Ko chacune au plus (réduites dans le navigateur). */
export const PHOTO_MAX = 8;
export const PHOTO_BYTES = 900_000;

export class PickupError extends Error {
  constructor(public code: string, public detail?: string) {
    super(code);
  }
}

/* ============================ Les réglages ============================ */

export async function getPickupConfig(): Promise<PickupConfig> {
  await ensureSchema();
  const rows = (await sql()`SELECT config FROM nivex_pickup_settings WHERE id = 1`) as Row[];
  return cleanPickupConfig(rows[0]?.config ?? null);
}

/** L'onglet Collectes enregistre ses réglages : relus champ par champ, refusés s'ils se contredisent. */
export async function savePickupConfig(raw: unknown): Promise<PickupConfig> {
  const config = cleanPickupConfig(raw);
  const problems = pickupConfigProblems(config);
  if (problems.length > 0) throw new PickupError("invalid_config", problems.join(" "));
  await ensureSchema();
  await sql()`
    INSERT INTO nivex_pickup_settings (id, config, updated_at) VALUES (1, ${JSON.stringify(config)}::jsonb, now())
    ON CONFLICT (id) DO UPDATE SET config = EXCLUDED.config, updated_at = now()`;
  await logEvent("pickup_settings_saved", { products: config.products.length });
  return config;
}

/* ============================ Une commande ============================ */

/** Ce que la réservation a figé : les produits et les options au prix du jour. */
export type PickupPrices = Pick<PickupConfig, "products" | "hangerCents" | "hangerMax" | "feeACents" | "feeBCents" | "freeFromCents">;

export type Pickup = {
  id: string;
  ref: string;
  status: PickupStatus;
  locale: L;
  clientName: string;
  clientEmail: string;
  clientPhone: string;
  address: string;
  postalCode: string;
  zone: PickupZone;
  dropoff: Dropoff;
  dropoffNote: string | null;
  wash: boolean;
  hanger: boolean;
  perfume: boolean;
  starch: boolean;
  comment: string | null;
  partnerCode: string | null;
  prices: PickupPrices;
  estimate: PickupCounts;
  estimateCents: number;
  pickupStart: Date;
  pickupEnd: Date;
  deliveryStart: Date;
  deliveryEnd: Date;
  slipNo: string | null;
  actual: PickupCounts | null;
  washCount: number | null;
  hangerCount: number | null;
  defects: string | null;
  totalCents: number | null;
  invoiceAuto: boolean;
  pickedAt: Date | null;
  readyAt: Date | null;
  deliveredAt: Date | null;
  paidAt: Date | null;
  paymentMethod: string | null;
  cancelledAt: Date | null;
  clientEmailedAt: Date | null;
  clientEmailKind: string | null;
  createdAt: Date;
  photos: number;
  /** Un passage d'abonnement collecte (lib/pickup-plans.ts), et son rang dans la série. */
  subscriptionId: string | null;
  seq: number | null;
  /** D'où vient la commande : source, campagne, clic Google Ads (`gclid`). */
  origin: ShortOrigin;
  /** Le nettoyage (29 décembre 2026) : articles, express, coût du nettoyeur ; nul sans nettoyage. */
  cleaning: Cleaning | null;
};

const date = (v: unknown) => (v ? new Date(v as string) : null);

function hydrate(r: Row): Pickup {
  const prices = cleanPickupConfig(r.prices ?? {});
  return {
    id: String(r.id), ref: String(r.ref), status: r.status as PickupStatus, locale: r.locale === "en" ? "en" : "fr",
    clientName: String(r.client_name), clientEmail: String(r.client_email), clientPhone: String(r.client_phone),
    address: String(r.address), postalCode: String(r.postal_code), zone: r.zone === "B" ? "B" : "A",
    dropoff: (DROPOFFS as readonly string[]).includes(String(r.dropoff)) ? (r.dropoff as Dropoff) : "door",
    dropoffNote: (r.dropoff_note as string) ?? null,
    wash: Boolean(r.wash), hanger: Boolean(r.hanger), perfume: Boolean(r.perfume), starch: Boolean(r.starch),
    comment: (r.comment as string) ?? null, partnerCode: (r.partner_code as string) ?? null,
    prices: {
      products: prices.products, hangerCents: prices.hangerCents, hangerMax: prices.hangerMax,
      feeACents: prices.feeACents, feeBCents: prices.feeBCents, freeFromCents: prices.freeFromCents,
    },
    estimate: (r.estimate as PickupCounts) ?? {}, estimateCents: Number(r.estimate_cents ?? 0),
    pickupStart: new Date(r.pickup_start as string), pickupEnd: new Date(r.pickup_end as string),
    deliveryStart: new Date(r.delivery_start as string), deliveryEnd: new Date(r.delivery_end as string),
    slipNo: (r.slip_no as string) ?? null,
    actual: (r.actual as PickupCounts) ?? null,
    washCount: r.wash_count == null ? null : Number(r.wash_count),
    hangerCount: r.hanger_count == null ? null : Number(r.hanger_count),
    defects: (r.defects as string) ?? null,
    totalCents: r.total_cents == null ? null : Number(r.total_cents),
    invoiceAuto: r.invoice_auto !== false,
    pickedAt: date(r.picked_at), readyAt: date(r.ready_at), deliveredAt: date(r.delivered_at),
    paidAt: date(r.paid_at), paymentMethod: (r.payment_method as string) ?? null, cancelledAt: date(r.cancelled_at),
    clientEmailedAt: date(r.client_emailed_at), clientEmailKind: (r.client_email_kind as string) ?? null,
    createdAt: new Date(r.created_at as string),
    photos: Number(r.photos ?? 0),
    subscriptionId: r.subscription_id ? String(r.subscription_id) : null,
    seq: r.seq == null ? null : Number(r.seq),
    origin: {
      source: (r.utm_source as string) ?? null,
      campaign: (r.utm_campaign as string) ?? null,
      gclid: (r.gclid as string) ?? null,
    },
    cleaning: r.cleaning ? cleanCleaning(r.cleaning) : null,
  };
}

export { hydrate as hydratePickup };

export async function findPickup(id: string): Promise<Pickup | null> {
  await ensureSchema();
  const rows = (await sql()`
    SELECT p.*, (SELECT count(*) FROM nivex_pickup_photos f WHERE f.pickup_id = p.id)::int AS photos
    FROM nivex_pickups p WHERE p.id = ${id}`) as Row[];
  return rows[0] ? hydrate(rows[0]) : null;
}

/** Les commandes, des plus proches aux plus lointaines ; les anciennes livrées à la fin. */
export async function listPickups(): Promise<Pickup[]> {
  await ensureSchema();
  const rows = (await sql()`
    SELECT p.*, (SELECT count(*) FROM nivex_pickup_photos f WHERE f.pickup_id = p.id)::int AS photos
    FROM nivex_pickups p
    WHERE p.created_at > now() - interval '400 days'
    ORDER BY p.pickup_start DESC
    LIMIT 500`) as Row[];
  return rows.map(hydrate);
}

/** Le créneau d'une commande, relu à l'heure de l'artisan. */
export function legSlot(start: Date, end: Date, tz: string): PickupSlot {
  const hm = (d: Date) => { const w = toWall(d, tz); return `${String(w.hour).padStart(2, "0")}:${String(w.minute).padStart(2, "0")}`; };
  return { date: dateKey(start, tz), start: hm(start), end: hm(end) };
}

/**
 * Les pièces à repasser qui comptent : celles reçues, ou l'estimation tant
 * qu'elles ne sont pas inscrites. Une collecte réservée avec nettoyage
 * (29 décembre 2026) a vu ses pièces passer au nettoyage (`cleaningFromPickup`) :
 * son estimation de repassage ne garde que les pièces sans équivalent.
 */
export function countsOf(p: Pickup): PickupCounts {
  return pressingCounts(p);
}

/** Le nettoyage d'une commande, chiffré ; nul sans nettoyage. */
export function pickupCleaningQuote(p: Pick<Pickup, "cleaning">, locale: L = "fr"): CleaningQuote | null {
  return hasCleaning(p.cleaning) ? quoteCleaning(p.cleaning, locale) : null;
}

/** Le repassage d'une commande : sur les pièces reçues, ou l'estimation ; son nettoyage compte pour le seuil de gratuité. */
export function pickupQuote(p: Pickup, locale: L = p.locale) {
  return quotePickup(countsOf(p), p.prices.products, {
    wash: p.wash, hanger: p.hanger, zone: p.zone,
    washCount: p.actual ? p.washCount : null, hangerCount: p.actual ? p.hangerCount : null,
    extraCents: pickupCleaningQuote(p)?.subtotalCents ?? 0,
  }, p.prices, locale);
}

export type PickupTotals = {
  /** Repassage, options et frais, sans taxe. */
  pressingCents: number;
  cleaning: CleaningQuote | null;
  /** Avant taxes : repassage, frais et nettoyage. */
  subtotalCents: number;
  gstCents: number;
  qstCents: number;
  totalCents: number;
};

/** Le sous-total, la TPS et la TVQ (sur le nettoyage), et le total d'une commande. */
export function pickupTotals(p: Pickup, locale: L = p.locale): PickupTotals {
  const q = pickupQuote(p, locale);
  const c = pickupCleaningQuote(p, locale);
  const subtotalCents = q.totalCents + (c?.subtotalCents ?? 0);
  const gstCents = c?.gstCents ?? 0, qstCents = c?.qstCents ?? 0;
  return { pressingCents: q.totalCents, cleaning: c, subtotalCents, gstCents, qstCents, totalCents: subtotalCents + gstCents + qstCents };
}

/**
 * Les lignes de la facture : une par catégorie de pièces, une par option,
 * puis les frais de collecte et livraison, à la date de la livraison. La
 * première ligne porte le numéro du bordereau.
 */
export function pickupInvoiceLines(p: Pickup, tz: string): InvoiceLine[] {
  const q = pickupQuote(p);
  const c = pickupCleaningQuote(p, p.locale);
  const en = p.locale === "en";
  const day = dateKey(p.deliveryStart, tz);
  const slip = p.slipNo ? (en ? `Slip no. ${p.slipNo}` : `Bordereau n° ${p.slipNo}`) : null;
  const zoneDetail = `Zone ${p.zone}`;
  const lines: InvoiceLine[] = q.lines.filter((l) => l.kind !== "fee").map((l) => ({
    date: day, label: l.label, detail: null, qty: l.qty, unit: "u", unitCents: l.unitCents, amountCents: l.amountCents,
  }));
  /* Le nettoyage : une ligne par article, l'express en sus. Le nettoyeur n'est jamais nommé, son coût jamais écrit. */
  if (c) {
    const tag = en ? "Cleaning" : "Nettoyage";
    for (const l of c.lines) lines.push({ date: day, label: `${tag} · ${l.label}`, detail: null, qty: l.qty, unit: "u", unitCents: l.unitCents, amountCents: l.amountCents });
    if (c.expressCents > 0) {
      lines.push({ date: day, label: en ? "Express cleaning" : "Nettoyage express", detail: en ? "24 to 48 hours" : "24 à 48 h", qty: null, unit: null, unitCents: null, amountCents: c.expressCents });
    }
  }
  for (const l of q.lines.filter((x) => x.kind === "fee")) {
    lines.push({ date: day, label: l.label, detail: zoneDetail, qty: null, unit: null, unitCents: null, amountCents: l.amountCents });
  }
  if (slip && lines[0]) lines[0] = { ...lines[0], detail: slip };
  return lines;
}

/* ============================ Les créneaux proposés ============================ */

export type OfferedSlot = PickupSlot & { delivery: PickupSlot };

/**
 * Les créneaux de collecte encore libres, chacun avec sa livraison prévue
 * (avec ou sans lavage). Un créneau dont la collecte ou la livraison
 * croise une séance, une séance entreprise ou un événement de l'agenda
 * (battement de route compris) n'est pas proposé. Les autres commandes, elles,
 * ne le ferment pas : une tournée en prend autant qu'il en vient.
 */
export async function offeredSlots(wash: boolean, now = new Date()): Promise<OfferedSlot[]> {
  const [config, settings] = await Promise.all([getPickupConfig(), getSettings()]);
  return offeredSlotsWith(config, settings, wash, now);
}

export async function offeredSlotsWith(config: PickupConfig, settings: Settings, wash: boolean, now = new Date()): Promise<OfferedSlot[]> {
  const tz = settings.timezone;
  const candidates = pickupSlots(config, dateKey(now, tz), now.getTime(), tz)
    .map((s) => ({ ...s, delivery: deliveryFor(s, wash, config, tz) }))
    .filter((s): s is OfferedSlot => Boolean(s.delivery));
  if (candidates.length === 0) return [];
  const spans = candidates.flatMap((s) => [slotSpan(s, tz), slotSpan(s.delivery, tz)]);
  const pad = settings.bufferMinutes * 60_000;
  const at = settings.connected ? await ownerAccessToken().catch(() => null) : null;
  const busy = await loadBusy({
    accessToken: at, settings, withPickups: false,
    timeMin: new Date(Math.min(...spans.map((x) => x.start)) - pad),
    timeMax: new Date(Math.max(...spans.map((x) => x.end)) + pad),
  });
  const free = (i: Interval) => !busy.some((b) => overlaps(i, { start: b.start - pad, end: b.end + pad }));
  return candidates.filter((s) => free(slotSpan(s, tz)) && free(slotSpan(s.delivery, tz)));
}

/* ============================ Réserver ============================ */

const PHONE_RE = /^[+()\d\s.-]{7,24}$/;

export const PickupInput = z.object({
  locale: z.enum(["fr", "en"]).default("fr"),
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().toLowerCase().email().max(160),
  phone: z.string().trim().regex(PHONE_RE),
  address: z.string().trim().min(5).max(200),
  postalCode: z.string().trim().min(3).max(10),
  dropoff: z.enum(DROPOFFS),
  dropoffNote: z.string().trim().max(200).optional().default(""),
  counts: z.record(z.string(), z.number().int().min(0).max(500)),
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
export type PickupInputType = z.infer<typeof PickupInput>;

function ref(): string {
  const alphabet = "ACDEFGHJKLMNPQRSTUVWXY3479";
  const buf = crypto.getRandomValues(new Uint8Array(6));
  return `CLV-${[...buf].map((b) => alphabet[b % alphabet.length]).join("")}`;
}

/** Les données d'un courriel, depuis la commande. */
export function emailData(p: Pickup, tz: string, currency: string, extra: Partial<PickupEmailData> = {}): PickupEmailData {
  const q = pickupQuote(p);
  const money = (c: number) => formatMoney(c, currency, p.locale);
  return {
    locale: p.locale, name: p.clientName, ref: p.ref,
    pickupText: slotText(legSlot(p.pickupStart, p.pickupEnd, tz), p.locale),
    deliveryText: slotText(legSlot(p.deliveryStart, p.deliveryEnd, tz), p.locale),
    address: [p.address, p.postalCode].join(", "),
    dropoff: DROPOFF_LABELS[p.locale][p.dropoff] + (p.dropoffNote ? ` (${p.dropoffNote})` : ""),
    wash: p.wash, hanger: p.hanger, perfume: p.perfume, starch: p.starch,
    lines: emailLines(p, q, money),
    total: money(pickupTotals(p).totalCents),
    ...extra,
  };
}

/** Les lignes d'un courriel au client : le repassage, le nettoyage, les frais, puis TPS et TVQ s'il y a du nettoyage. */
function emailLines(p: Pickup, q: ReturnType<typeof pickupQuote>, money: (c: number) => string) {
  const en = p.locale === "en";
  const t = pickupTotals(p);
  const out = q.lines.filter((l) => l.kind !== "fee").map((l) => ({ label: l.label, qty: l.qty, amount: money(l.amountCents) }));
  if (t.cleaning) {
    for (const l of t.cleaning.lines) out.push({ label: `${en ? "Cleaning" : "Nettoyage"} · ${l.label}`, qty: l.qty, amount: money(l.amountCents) });
    if (t.cleaning.expressCents > 0) out.push({ label: en ? "Express cleaning" : "Nettoyage express", qty: 1, amount: money(t.cleaning.expressCents) });
  }
  for (const l of q.lines.filter((x) => x.kind === "fee")) out.push({ label: l.label, qty: l.qty, amount: money(l.amountCents) });
  if (t.cleaning) {
    out.push({ label: en ? "GST (5%)" : "TPS (5 %)", qty: 1, amount: money(t.gstCents) });
    out.push({ label: en ? "QST (9.975%)" : "TVQ (9,975 %)", qty: 1, amount: money(t.qstCents) });
  }
  return out;
}

const NOTED: Record<PickupEmailKind, string> = {
  confirmed: "confirmation", reminder: "reminder", ready: "ready", delivery_moved: "update", cancelled: "cancelled",
};

/** Le courriel et le texto d'un message au client. Jamais d'exception ; le courriel parti se note. */
export async function notifyClient(p: Pickup, kind: PickupEmailKind, settings: Settings, extra: Partial<PickupEmailData> = {}): Promise<{ email: boolean; sms: boolean }> {
  const tz = settings.timezone;
  const d = emailData(p, tz, settings.currency || "CAD", extra);
  let email = false;
  const at = settings.connected ? await ownerAccessToken().catch(() => null) : null;
  if (at) {
    const m = pickupEmail(d, kind);
    try {
      await sendGmail(at, {
        to: p.clientEmail, toName: p.clientName, subject: m.subject, html: m.html, text: m.text,
        fromName: settings.businessName || "NIVEX", replyTo: contactEmail(),
      });
      email = true;
      await sql()`
        UPDATE nivex_pickups SET client_emailed_at = now(), client_email_kind = ${NOTED[kind]},
          client_emailed_for = ${kind === "cancelled" ? null : p.deliveryStart.toISOString()}
        WHERE id = ${p.id}`;
    } catch (e) {
      await logEvent("pickup_email_failed", { kind, error: String((e as Error)?.message ?? e).slice(0, 300) });
    }
  }
  const body = kind === "confirmed" ? SMS.pickupConfirmed(p.locale, d.pickupText)
    : kind === "reminder" ? SMS.pickupReminder(p.locale, d.pickupText.replace(/^.*?(entre|between)/, "$1"), Boolean(extra.today))
      : kind === "ready" ? SMS.pickupReady(p.locale, d.deliveryText)
        : kind === "delivery_moved" ? SMS.pickupDeliveryMoved(p.locale, d.deliveryText)
          : SMS.pickupCancelled(p.locale, d.pickupText);
  const sms = await sendSms(p.clientPhone, body, p.ref);
  await logEvent("pickup_notified", { ref: p.ref, kind, email, sms });
  return { email, sms };
}

/** L'avis de l'artisan : un courriel à la maison, un texto au cellulaire. */
async function notifyOwner(p: Pickup, settings: Settings): Promise<void> {
  const tz = settings.timezone;
  const d = emailData({ ...p, locale: "fr" }, tz, settings.currency || "CAD");
  const pieces = Object.values(p.estimate).reduce((s, n) => s + n, 0);
  const at = settings.connected ? await ownerAccessToken().catch(() => null) : null;
  if (at) {
    const m = pickupOwnerNotification({
      ...d, phone: p.clientPhone, email: p.clientEmail, comment: p.comment, partnerCode: p.partnerCode, pieces,
    });
    await sendGmail(at, {
      to: REQUEST_INBOX, subject: m.subject, html: m.html, text: m.text,
      fromName: settings.businessName || "NIVEX", replyTo: p.clientEmail,
    }).catch((e) => logEvent("pickup_email_failed", { kind: "owner", error: String((e as Error)?.message ?? e).slice(0, 300) }));
  }
  const own = ownerSmsNumber();
  if (own) {
    await sendSms(own, SMS.owner.newPickup(p.clientName, d.pickupText, p.postalCode, pieces, p.wash), p.ref);
  }
}

/** Les deux tournées dans l'agenda Google, « Disponible » : affichées, la base bloque. */
async function placeEvents(p: Pickup, settings: Settings): Promise<void> {
  const at = settings.connected ? await ownerAccessToken().catch(() => null) : null;
  if (!at) return;
  const pieces = Object.values(p.actual ?? p.estimate).reduce((s, n) => s + n, 0);
  const desc = [
    `${p.clientName} · ${p.clientPhone}`, `${DROPOFF_LABELS.fr[p.dropoff]}${p.dropoffNote ? ` (${p.dropoffNote})` : ""}`,
    `Environ ${pieces} pièce${pieces > 1 ? "s" : ""}${p.wash ? ", avec nettoyage" : ""}`, `Référence ${p.ref}`,
  ].join("\n");
  const location = `${p.address}, ${p.postalCode}`;
  const make = async (leg: "pickup" | "delivery", start: Date, end: Date) => {
    const id = newEventId();
    try {
      await createEvent(at, {
        id, calendarId: settings.calendarId, timeZone: settings.timezone, colorId: BANANA, transparent: true,
        summary: `${leg === "pickup" ? "Collecte" : "Livraison"} · ${p.clientName}`,
        description: desc, location, start: start.toISOString(), end: end.toISOString(),
      });
      return id;
    } catch (e) {
      await logEvent("pickup_calendar_failed", { ref: p.ref, leg, error: String((e as Error)?.message ?? e).slice(0, 200) });
      return null;
    }
  };
  const [a, b] = [await make("pickup", p.pickupStart, p.pickupEnd), await make("delivery", p.deliveryStart, p.deliveryEnd)];
  await sql()`UPDATE nivex_pickups SET google_pickup_event = ${a}, google_delivery_event = ${b} WHERE id = ${p.id}`;
}

/**
 * Une collecte réservée sur le site. Tout se relit ici : la pause, la zone,
 * le créneau (réglé, à venir, encore libre), les produits et les prix. Le
 * code partenaire se lit après coup et ne change aucun prix.
 */
export async function createPickup(input: PickupInputType, now = new Date()): Promise<Pickup> {
  const settings = await getSettingsStrict();
  if (settings.paused) throw new PickupError("paused");
  const config = await getPickupConfig();
  const tz = settings.timezone;

  const zone = pickupZone(input.postalCode, config);
  if (!zone) throw new PickupError("out_of_area");
  if (!input.wash && !input.cleanDry) throw new PickupError("clean_dry");

  const products = config.products.filter((p) => p.active);
  const counts = cleanCounts(input.counts, products);
  const pieces = Object.values(counts).reduce((s, n) => s + n, 0);
  if (pieces === 0) throw new PickupError("no_pieces");

  if (!isPickupWindow(input.slot, config.pickupWindows)) throw new PickupError("invalid_slot");
  const offered = await offeredSlotsWith(config, settings, input.wash, now);
  const slot = offered.find((s) => s.date === input.slot.date && s.start === input.slot.start && s.end === input.slot.end);
  if (!slot) throw new PickupError("slot_taken");

  /* Le lavage à 2,50 $ la pièce n'existe plus (29 décembre 2026) : avec
     nettoyage, chaque pièce prend son prix de la grille de nettoyage
     (`cleaningFromPickup`), et une pièce sans équivalent reste au prix du
     repassage. Les prix figés de la commande n'ont plus de supplément. */
  const frozen = input.wash ? products.map((x) => ({ ...x, washCents: 0 })) : products;
  const prices: PickupPrices = {
    products: frozen, hangerCents: config.hangerCents, hangerMax: config.hangerMax,
    feeACents: config.feeACents, feeBCents: config.feeBCents, freeFromCents: config.freeFromCents,
  };
  const split = input.wash ? cleaningFromPickup(counts) : null;
  const cleaning = split && hasCleaning(split.cleaning) ? split.cleaning : null;
  const cleaningCents = cleaning ? quoteCleaning(cleaning).subtotalCents : 0;
  const pressing = split ? split.unmatched : counts;
  const quote = quotePickup(pressing, frozen, { wash: false, hanger: input.hanger, zone, extraCents: cleaningCents }, prices, input.locale);
  const pick = slotSpan(slot, tz), deliv = slotSpan(slot.delivery, tz);
  const postal = input.postalCode.toUpperCase().replace(/\s+/g, "").replace(/^(.{3})(.+)$/, "$1 $2");
  const origin = shortOrigin(input.attribution);

  await ensureSchema();
  const rows = (await sql()`
    INSERT INTO nivex_pickups (ref, locale, client_name, client_email, client_phone, address, postal_code, zone,
      dropoff, dropoff_note, wash, hanger, perfume, starch, comment, prices, estimate, estimate_cents,
      pickup_start, pickup_end, delivery_start, delivery_end, utm_source, utm_campaign, gclid, cleaning)
    VALUES (${ref()}, ${input.locale}, ${input.name}, ${input.email}, ${input.phone}, ${input.address}, ${postal}, ${zone},
      ${input.dropoff}, ${input.dropoffNote || null}, ${input.wash}, ${input.hanger}, ${input.perfume}, ${input.starch},
      ${input.comment || null}, ${JSON.stringify(prices)}::jsonb, ${JSON.stringify(counts)}::jsonb, ${quote.totalCents + cleaningCents},
      ${new Date(pick.start).toISOString()}, ${new Date(pick.end).toISOString()},
      ${new Date(deliv.start).toISOString()}, ${new Date(deliv.end).toISOString()},
      ${origin.source}, ${origin.campaign}, ${origin.gclid}, ${cleaning ? JSON.stringify(cleaning) : null}::jsonb)
    RETURNING *`) as Row[];
  let p = hydrate(rows[0]);
  await logEvent("pickup_created", { ref: p.ref, zone, pieces, wash: p.wash });

  if (input.partnerCode) {
    const link = await linkFromCode({ code: input.partnerCode, email: p.clientEmail, name: p.clientName, pickupId: p.id });
    if (link.code) p = { ...p, partnerCode: link.code };
  }
  /* L'agenda et les messages suivent ; aucun ne fait échouer la commande. */
  await placeEvents(p, settings).catch(() => {});
  await notifyClient(p, "confirmed", settings).catch(() => {});
  await notifyOwner(p, settings).catch(() => {});
  return p;
}

/* ============================ Les gestes de l'artisan ============================ */

const STATUS_STAMP: Partial<Record<PickupStatus, string>> = {
  picked: "picked_at", ready: "ready_at", delivered: "delivered_at", paid: "paid_at",
};

export const DetailsInput = z.object({
  id: z.string().uuid(),
  slipNo: z.string().trim().max(40).nullable().optional(),
  actual: z.record(z.string(), z.number().int().min(0).max(1000)).nullable().optional(),
  washCount: z.number().int().min(0).max(5000).nullable().optional(),
  hangerCount: z.number().int().min(0).max(5000).nullable().optional(),
  defects: z.string().trim().max(3000).nullable().optional(),
  dropoff: z.enum(DROPOFFS).optional(),
  dropoffNote: z.string().trim().max(200).nullable().optional(),
  comment: z.string().trim().max(1000).nullable().optional(),
  wash: z.boolean().optional(),
  hanger: z.boolean().optional(),
  perfume: z.boolean().optional(),
  starch: z.boolean().optional(),
  invoiceAuto: z.boolean().optional(),
  /** Le nettoyage : des quantités par article, l'express et le coût du nettoyeur (jamais montré au client). */
  cleaning: z.object({
    counts: z.record(z.string(), z.number().int().min(0).max(500)),
    express: z.boolean().optional(),
    costCents: z.number().int().min(0).max(10_000_000).nullable().optional(),
  }).nullable().optional(),
});

/**
 * Le bordereau, les pièces reçues, les défauts, les options : ce que
 * l'artisan inscrit en recevant les vêtements. Le montant se recalcule, et
 * un brouillon de facture reprend ses lignes.
 */
export async function savePickupDetails(raw: z.input<typeof DetailsInput>): Promise<Pickup> {
  const i = DetailsInput.parse(raw);
  const p = await findPickup(i.id);
  if (!p) throw new PickupError("not_found");
  const actual = i.actual === undefined ? p.actual
    : i.actual === null ? null : cleanCounts(i.actual, p.prices.products, 1000);
  const next: Pickup = {
    ...p,
    slipNo: i.slipNo === undefined ? p.slipNo : i.slipNo || null,
    actual,
    washCount: i.washCount === undefined ? p.washCount : i.washCount,
    hangerCount: i.hangerCount === undefined ? p.hangerCount : i.hangerCount,
    defects: i.defects === undefined ? p.defects : i.defects || null,
    dropoff: i.dropoff ?? p.dropoff,
    dropoffNote: i.dropoffNote === undefined ? p.dropoffNote : i.dropoffNote || null,
    comment: i.comment === undefined ? p.comment : i.comment || null,
    wash: i.wash ?? p.wash, hanger: i.hanger ?? p.hanger, perfume: i.perfume ?? p.perfume, starch: i.starch ?? p.starch,
    invoiceAuto: i.invoiceAuto ?? p.invoiceAuto,
    cleaning: i.cleaning === undefined ? p.cleaning : i.cleaning === null ? null : freezeCleaning(i.cleaning, p.cleaning),
  };
  if (next.cleaning && next.cleaning.lines.length === 0 && next.cleaning.costCents == null) next.cleaning = null;
  /* Le montant gardé est avant taxes : repassage, frais et nettoyage. */
  const total = next.actual || hasCleaning(next.cleaning) ? pickupTotals(next).subtotalCents : null;
  await sql()`
    UPDATE nivex_pickups SET slip_no = ${next.slipNo}, actual = ${next.actual ? JSON.stringify(next.actual) : null}::jsonb,
      wash_count = ${next.washCount}, hanger_count = ${next.hangerCount}, defects = ${next.defects},
      dropoff = ${next.dropoff}, dropoff_note = ${next.dropoffNote}, comment = ${next.comment},
      wash = ${next.wash}, hanger = ${next.hanger}, perfume = ${next.perfume}, starch = ${next.starch},
      invoice_auto = ${next.invoiceAuto}, total_cents = ${total},
      cleaning = ${next.cleaning ? JSON.stringify(next.cleaning) : null}::jsonb, updated_at = now()
    WHERE id = ${p.id}`;
  const { refreshDraftFor } = await import("./invoices");
  await refreshDraftFor({ kind: "pickup", pickupId: p.id }).catch(() => {});
  return (await findPickup(p.id))!;
}

export const StatusInput = z.object({
  id: z.string().uuid(),
  status: z.enum(["booked", "picked", "processing", "ready", "delivered", "paid"]),
  notify: z.boolean().optional(),
  method: z.enum(["cash", "interac", "card", "other"]).optional(),
  receipt: z.boolean().optional(),
});

export type StatusResult = { pickup: Pickup; notified?: { email: boolean; sms: boolean }; invoice?: { sent: boolean; number: string | null; error?: string } };

/**
 * Le statut suivant d'une commande. « Prête » prévient le client (case
 * cochée par défaut) ; « Livrée » envoie la facture quand la commande le
 * demande ; « Payée » marque la facture payée, Interac ou comptant.
 */
export async function setPickupStatus(raw: z.input<typeof StatusInput>): Promise<StatusResult> {
  const i = StatusInput.parse(raw);
  const p = await findPickup(i.id);
  if (!p) throw new PickupError("not_found");
  if (p.status === "cancelled") throw new PickupError("cancelled");
  /* Un passage d'abonné se règle au mois, dans l'onglet Abonnés : jamais de facture à la pièce. */
  if (p.subscriptionId && i.status === "paid") throw new PickupError("subscription");
  const stamp = STATUS_STAMP[i.status];
  if (stamp === "picked_at") await sql()`UPDATE nivex_pickups SET status = ${i.status}, picked_at = coalesce(picked_at, now()), updated_at = now() WHERE id = ${p.id}`;
  else if (stamp === "ready_at") await sql()`UPDATE nivex_pickups SET status = ${i.status}, ready_at = coalesce(ready_at, now()), updated_at = now() WHERE id = ${p.id}`;
  else if (stamp === "delivered_at") await sql()`UPDATE nivex_pickups SET status = ${i.status}, delivered_at = coalesce(delivered_at, now()), updated_at = now() WHERE id = ${p.id}`;
  else if (stamp !== "paid_at") await sql()`UPDATE nivex_pickups SET status = ${i.status}, updated_at = now() WHERE id = ${p.id}`;
  await logEvent("pickup_status", { ref: p.ref, status: i.status });

  const settings = await getSettings();
  const out: StatusResult = { pickup: (await findPickup(p.id))! };
  if (i.status === "ready" && i.notify !== false) {
    out.notified = await notifyClient(out.pickup, "ready", settings);
  }
  const inv = await import("./invoices");
  if (i.status === "delivered" && out.pickup.invoiceAuto && !out.pickup.subscriptionId) {
    try {
      const draft = await inv.draftFor({ kind: "pickup", pickupId: p.id });
      if (draft.status === "draft") await inv.refillDraft(draft.id);
      const r = await inv.sendInvoice(draft.id);
      out.invoice = { sent: r.ok, number: r.invoice.number, error: r.error };
    } catch (e) {
      out.invoice = { sent: false, number: null, error: String((e as Error)?.message ?? e) };
    }
  }
  if (i.status === "paid") {
    let invoice = await inv.invoiceForSource({ kind: "pickup", pickupId: p.id });
    if (!invoice) invoice = await inv.draftFor({ kind: "pickup", pickupId: p.id });
    if (invoice.status === "draft") {
      await inv.refillDraft(invoice.id);
      invoice = await inv.issueInvoice(invoice.id);
    }
    invoice = await inv.markPaid(invoice.id, i.method ?? null);
    if (i.receipt) await inv.sendPaymentReceipt(invoice.id).catch(() => null);
    out.invoice = { sent: invoice.sentAt != null, number: invoice.number };
    out.pickup = (await findPickup(p.id))!;
  }
  return out;
}

export const DeliveryInput = z.object({
  id: z.string().uuid(),
  slot: z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), start: z.string().regex(/^\d{2}:\d{2}$/), end: z.string().regex(/^\d{2}:\d{2}$/) }),
  notify: z.boolean().optional(),
});

/** L'artisan déplace la livraison. « Avertir le client » décochée par défaut, comme un déplacement de séance. */
export async function moveDelivery(raw: z.input<typeof DeliveryInput>): Promise<StatusResult> {
  const i = DeliveryInput.parse(raw);
  const p = await findPickup(i.id);
  if (!p) throw new PickupError("not_found");
  if (p.status === "cancelled") throw new PickupError("cancelled");
  const settings = await getSettings();
  const tz = settings.timezone;
  const span = slotSpan(i.slot, tz);
  if (!(span.end > span.start)) throw new PickupError("invalid_slot");
  const previous = slotText(legSlot(p.deliveryStart, p.deliveryEnd, tz), p.locale);
  await sql()`
    UPDATE nivex_pickups SET delivery_start = ${new Date(span.start).toISOString()}, delivery_end = ${new Date(span.end).toISOString()},
      updated_at = now() WHERE id = ${p.id}`;
  const next = (await findPickup(p.id))!;
  const at = settings.connected && p.status !== "delivered" ? await ownerAccessToken().catch(() => null) : null;
  const ev = (await sql()`SELECT google_delivery_event FROM nivex_pickups WHERE id = ${p.id}`) as Row[];
  if (at && ev[0]?.google_delivery_event) {
    await patchEvent(at, settings.calendarId, String(ev[0].google_delivery_event), {
      start: next.deliveryStart.toISOString(), end: next.deliveryEnd.toISOString(), timeZone: tz,
    }).catch(() => {});
  }
  await logEvent("pickup_delivery_moved", { ref: p.ref, notify: Boolean(i.notify) });
  const out: StatusResult = { pickup: next };
  if (i.notify) out.notified = await notifyClient(next, "delivery_moved", settings, { previousDeliveryText: previous });
  else await quietNotice(next, "Livraison déplacée", settings);
  return out;
}

export const CancelInput = z.object({ id: z.string().uuid(), notify: z.boolean().optional() });

/** L'artisan annule une commande. « Avertir le client » cochée par défaut : courriel et texto. */
export async function cancelPickup(raw: z.input<typeof CancelInput>): Promise<StatusResult> {
  const i = CancelInput.parse(raw);
  const p = await findPickup(i.id);
  if (!p) throw new PickupError("not_found");
  if (p.status === "cancelled") return { pickup: p };
  if (p.subscriptionId) {
    /* Un passage d'abonné : le mois se prolonge, la livraison suit (lib/pickup-plans.ts). */
    const r = await (await import("./pickup-plans")).cancelPassage({ id: p.id, notify: i.notify });
    return { pickup: (await findPickup(p.id))!, notified: r.notified };
  }
  await sql()`UPDATE nivex_pickups SET status = 'cancelled', cancelled_at = now(), updated_at = now() WHERE id = ${p.id}`;
  const settings = await getSettings();
  await removeEvents(p.id, settings);
  const next = (await findPickup(p.id))!;
  await logEvent("pickup_cancelled", { ref: p.ref, notify: i.notify !== false });
  const out: StatusResult = { pickup: next };
  if (i.notify !== false) out.notified = await notifyClient(next, "cancelled", settings);
  else await quietNotice(next, "Collecte annulée", settings);
  return out;
}

/** « Envoyer la confirmation au client » : le message qui correspond à l'état de la commande, courriel seulement. */
export async function resendToClient(id: string): Promise<{ email: boolean }> {
  const p = await findPickup(id);
  if (!p) throw new PickupError("not_found");
  if (p.subscriptionId) return { email: false };
  const settings = await getSettings();
  const kind: PickupEmailKind = p.status === "cancelled" ? "cancelled" : p.status === "ready" ? "ready" : "confirmed";
  const at = settings.connected ? await ownerAccessToken().catch(() => null) : null;
  if (!at) return { email: false };
  const m = pickupEmail(emailData(p, settings.timezone, settings.currency || "CAD"), kind);
  try {
    await sendGmail(at, {
      to: p.clientEmail, toName: p.clientName, subject: m.subject, html: m.html, text: m.text,
      fromName: settings.businessName || "NIVEX", replyTo: contactEmail(),
    });
  } catch {
    return { email: false };
  }
  await sql()`UPDATE nivex_pickups SET client_emailed_at = now(), client_email_kind = ${NOTED[kind]},
    client_emailed_for = ${kind === "cancelled" ? null : p.deliveryStart.toISOString()} WHERE id = ${p.id}`;
  return { email: true };
}

/** Client non averti : un mot à la maison, comme pour les autres gestes. */
async function quietNotice(p: Pickup, what: string, settings: Settings): Promise<void> {
  const at = settings.connected ? await ownerAccessToken().catch(() => null) : null;
  if (!at) return;
  const tz = settings.timezone;
  const text = [
    `${what} sans avertir le client.`, "",
    `Client : ${p.clientName} (${p.ref})`,
    `Collecte : ${slotText(legSlot(p.pickupStart, p.pickupEnd, tz), "fr")}`,
    ...(p.status === "cancelled" ? [] : [`Livraison : ${slotText(legSlot(p.deliveryStart, p.deliveryEnd, tz), "fr")}`]),
    "", "« Envoyer la confirmation au client », sur la commande, lui envoie l'état actuel.",
  ].join("\n");
  await sendGmail(at, {
    to: REQUEST_INBOX, subject: `Client non averti — ${what.toLowerCase()} · ${p.clientName}`,
    html: `<pre style="font-family:Helvetica,Arial,sans-serif;font-size:14px;white-space:pre-wrap;">${text.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!)}</pre>`,
    text, fromName: settings.businessName || "NIVEX",
  }).catch(() => {});
}

async function removeEvents(id: string, settings: Settings): Promise<void> {
  const rows = (await sql()`SELECT google_pickup_event, google_delivery_event FROM nivex_pickups WHERE id = ${id}`) as Row[];
  const at = settings.connected ? await ownerAccessToken().catch(() => null) : null;
  if (!at || !rows[0]) return;
  for (const ev of [rows[0].google_pickup_event, rows[0].google_delivery_event]) {
    if (ev) await deleteEvent(at, settings.calendarId, String(ev), { notify: false }).catch(() => {});
  }
  await sql()`UPDATE nivex_pickups SET google_pickup_event = NULL, google_delivery_event = NULL WHERE id = ${id}`;
}

/* ============================ Les photos de défauts ============================ */

const IMAGE = /^image\/(jpeg|png|webp)$/;

export async function addPhoto(pickupId: string, mime: string, data: Uint8Array): Promise<string> {
  if (!IMAGE.test(mime)) throw new PickupError("bad_photo");
  if (data.byteLength === 0 || data.byteLength > PHOTO_BYTES) throw new PickupError("photo_too_big");
  await ensureSchema();
  const n = (await sql()`SELECT count(*)::int AS n FROM nivex_pickup_photos WHERE pickup_id = ${pickupId}`) as Row[];
  if (Number(n[0]?.n ?? 0) >= PHOTO_MAX) throw new PickupError("too_many_photos");
  const rows = (await sql()`
    INSERT INTO nivex_pickup_photos (pickup_id, mime, data)
    SELECT id, ${mime}, decode(${Buffer.from(data).toString("base64")}, 'base64') FROM nivex_pickups WHERE id = ${pickupId}
    RETURNING id`) as Row[];
  if (!rows[0]) throw new PickupError("not_found");
  return String(rows[0].id);
}

export async function listPhotos(pickupId: string): Promise<{ id: string; createdAt: Date }[]> {
  await ensureSchema();
  const rows = (await sql()`SELECT id, created_at FROM nivex_pickup_photos WHERE pickup_id = ${pickupId} ORDER BY created_at`) as Row[];
  return rows.map((r) => ({ id: String(r.id), createdAt: new Date(r.created_at as string) }));
}

export async function readPhoto(id: string): Promise<{ mime: string; data: Uint8Array } | null> {
  await ensureSchema();
  const rows = (await sql()`SELECT mime, encode(data, 'base64') AS b64 FROM nivex_pickup_photos WHERE id = ${id}`) as Row[];
  if (!rows[0]) return null;
  return { mime: String(rows[0].mime), data: Uint8Array.from(Buffer.from(String(rows[0].b64), "base64")) };
}

export async function deletePhoto(id: string): Promise<void> {
  await ensureSchema();
  await sql()`DELETE FROM nivex_pickup_photos WHERE id = ${id}`;
}

/* ============================ La tâche du matin ============================ */

/**
 * Le rappel de la veille d'une collecte, par courriel et par texto, réservé
 * en base avant l'envoi : un second passage ne renvoie rien.
 */
export async function runPickupDaily(now: Date, settings: Settings): Promise<{ pickupReminders: number; pickupSmsReminders: number; pickupPassagesAdded: number }> {
  await ensureSchema();
  const tz = settings.timezone;
  const tomorrow = dateKey(new Date(now.getTime() + 86_400_000), tz);
  let pickupReminders = 0, pickupSmsReminders = 0;
  const rows = (await sql()`
    SELECT p.*, 0 AS photos FROM nivex_pickups p
    WHERE status = 'booked' AND (reminder_sent_at IS NULL OR sms_reminded_at IS NULL)
      AND pickup_start > ${now.toISOString()}
      AND pickup_start < ${new Date(now.getTime() + 2 * 86_400_000).toISOString()}`) as Row[];
  const at = settings.connected ? await ownerAccessToken().catch(() => null) : null;
  const plans = await import("./pickup-plans");
  for (const r of rows) {
    const p = hydrate(r);
    if (dateKey(p.pickupStart, tz) !== tomorrow) continue;
    if (p.subscriptionId) {
      /* Un passage d'abonné : son propre texte, et le paiement au premier passage du mois. */
      if (at && !r.reminder_sent_at) {
        const claimed = (await sql()`UPDATE nivex_pickups SET reminder_sent_at = now() WHERE id = ${p.id} AND reminder_sent_at IS NULL RETURNING id`) as Row[];
        if (claimed[0]) {
          if (await plans.passageReminder(p, settings, "email").catch(() => false)) pickupReminders++;
          else await sql()`UPDATE nivex_pickups SET reminder_sent_at = NULL WHERE id = ${p.id}`;
        }
      }
      if (!r.sms_reminded_at) {
        const claimed = (await sql()`UPDATE nivex_pickups SET sms_reminded_at = now() WHERE id = ${p.id} AND sms_reminded_at IS NULL RETURNING id`) as Row[];
        if (claimed[0]) {
          if (await plans.passageReminder(p, settings, "sms").catch(() => false)) pickupSmsReminders++;
          else await sql()`UPDATE nivex_pickups SET sms_reminded_at = NULL WHERE id = ${p.id}`;
        }
      }
      continue;
    }
    const d = emailData(p, tz, settings.currency || "CAD", { today: false });
    if (at && !r.reminder_sent_at) {
      const claimed = (await sql()`UPDATE nivex_pickups SET reminder_sent_at = now() WHERE id = ${p.id} AND reminder_sent_at IS NULL RETURNING id`) as Row[];
      if (claimed[0]) {
        const m = pickupEmail(d, "reminder");
        try {
          await sendGmail(at, {
            to: p.clientEmail, toName: p.clientName, subject: m.subject, html: m.html, text: m.text,
            fromName: settings.businessName || "NIVEX", replyTo: contactEmail(),
          });
          pickupReminders++;
        } catch {
          await sql()`UPDATE nivex_pickups SET reminder_sent_at = NULL WHERE id = ${p.id}`;
        }
      }
    }
    if (!r.sms_reminded_at) {
      const claimed = (await sql()`UPDATE nivex_pickups SET sms_reminded_at = now() WHERE id = ${p.id} AND sms_reminded_at IS NULL RETURNING id`) as Row[];
      if (claimed[0]) {
        const span = d.pickupText.replace(/^.*?(entre|between)/, "$1");
        if (await sendSms(p.clientPhone, SMS.pickupReminder(p.locale, span, false), p.ref)) pickupSmsReminders++;
        else await sql()`UPDATE nivex_pickups SET sms_reminded_at = NULL WHERE id = ${p.id}`;
      }
    }
  }
  const { passagesAdded } = await plans.runPickupPlansDaily(now, settings).catch((e) => {
    console.error("[nivex] passages d'abonnés non posés :", e);
    return { passagesAdded: 0 };
  });
  return { pickupReminders, pickupSmsReminders, pickupPassagesAdded: passagesAdded };
}

/* ============================ La tournée du jour ============================ */

export type RoundStop = {
  pickupId: string; ref: string; leg: "pickup" | "delivery"; start: Date; end: Date;
  name: string; phone: string; address: string; postalCode: string; dropoff: Dropoff; dropoffNote: string | null;
  pieces: number; wash: boolean; status: PickupStatus; totalCents: number;
};

/** Les collectes et les livraisons d'un jour, par heure. */
export function roundOf(list: Pickup[], key: string, tz: string): RoundStop[] {
  const out: RoundStop[] = [];
  for (const p of list) {
    if (p.status === "cancelled") continue;
    const base = {
      pickupId: p.id, ref: p.ref, name: p.clientName, phone: p.clientPhone, address: p.address, postalCode: p.postalCode,
      dropoff: p.dropoff, dropoffNote: p.dropoffNote, wash: p.wash, status: p.status,
      pieces: Object.values(p.actual ?? p.estimate).reduce((s, n) => s + n, 0), totalCents: p.subscriptionId ? 0 : pickupTotals(p).totalCents,
    };
    if (dateKey(p.pickupStart, tz) === key) out.push({ ...base, leg: "pickup", start: p.pickupStart, end: p.pickupEnd });
    if (dateKey(p.deliveryStart, tz) === key) out.push({ ...base, leg: "delivery", start: p.deliveryStart, end: p.deliveryEnd });
  }
  return out.sort((a, b) => a.start.getTime() - b.start.getTime() || a.leg.localeCompare(b.leg));
}

export type { PickupProduct };
