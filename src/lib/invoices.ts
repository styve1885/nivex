import { z } from "zod";
import { ensureSchema, logEvent, sql } from "./db";
import { getSettings, type Settings } from "./settings";
import { ownerAccessToken, sendGmail } from "./google";
import { invoiceEmail, paymentReceiptEmail } from "./email";
import { contactEmail, REQUEST_INBOX } from "./brand";
import { findById, type Booking } from "./bookings";
import { amountOfCycle, findSubscription, planName, setPaid } from "./subscriptions";
import { findProClient, findProSession, listProSessions, type ProClient, type ProSession } from "./pro-sessions";
import { actualMinutes, weekOf } from "./pro-shared";
import { SESSION_KEY, isUnit } from "./items";
import { addDaysToKey, dateKey } from "./time";
import {
  invoiceMoney, invoiceNumber, invoiceTotals, isPaymentMethod, lineAmount, minutesText, csvRow, cleanPieces,
  GST_RATE, QST_RATE, KIND_LABELS, METHOD_LABELS, STATUS_LABELS,
  type InvoiceKind, type InvoiceLine, type InvoiceStatus, type PaymentMethod, type TaxSnapshot, type PieceEntry, type Pieces,
} from "./invoice-shared";

/**
 * Les factures (1er décembre 2026) : toutes les séances de la maison — à
 * domicile, cycles d'abonné, NIVEX Pro en atelier — facturées depuis l'admin.
 *
 * - Une seule série, NIV-AAAA-NNN, qui repart à 001 chaque année
 *   (`nivex_invoice_counters`). Le numéro se donne à l'émission, premier
 *   envoi ou premier téléchargement : un aperçu n'en consomme aucun. Il ne se
 *   réutilise jamais ; une facture émise ne se supprime pas, elle s'annule et
 *   garde son numéro. Seul un brouillon, qui n'a pas de numéro, s'efface.
 * - Un brouillon se modifie (lignes, montants, note) ; une facture émise ne se
 *   modifie plus : on l'annule et on en refait une, sous un nouveau numéro.
 * - Les lignes se remplissent depuis la source, au prix qu'elle porte : la
 *   réservation (prix figés à la réservation, heure offerte, frais), le cycle
 *   d'abonné (montant figé à la souscription), les séances en atelier (heures
 *   réelles au tarif de chaque séance). Le destinataire et les lignes sont
 *   recopiés dans la facture.
 * - « Envoyer la facture : oui / non » : à « oui », la facture part quand la
 *   séance est terminée (`autoForBooking`, `autoForVisit`, `autoForPro`) ; à
 *   « non », rien ne part, et la facture se fait quand même à la main.
 * - Un cycle d'abonné payé l'est dans les deux onglets : « Marquer comme
 *   payée » coche « Paiement reçu » dans Abonnés, et l'inverse
 *   (`syncCyclePaid`).
 */

/* La copie de chaque facture envoyée : la même que pour NIVEX Pro — l'adresse
   de la maison, et la boîte où arrivent les avis, puisqu'un courriel que
   Gmail s'envoie par un renvoi peut ne jamais paraître. */
const COPY = [contactEmail(), REQUEST_INBOX].join(", ");

/** Les numéros donnés hors du site : NIV-2026-001, faite à la main. */
const MANUAL_LAST: Record<number, number> = { 2026: 1 };

/** Échéance d'une facture d'entreprise : sept jours. */
const PRO_DUE_DAYS = 7;

export class InvoiceError extends Error {
  constructor(public code: string, public detail?: string) { super(code); this.name = "InvoiceError"; }
}

type Row = Record<string, unknown>;
type L = "fr" | "en";

/* ============================ Types ============================ */

export type BillTo = { name: string; address: string; contact: string; email: string; firstName: string };

export type InvoiceMeta = {
  /** À domicile, avant le 2 décembre 2026 : un seul nombre de pièces (les pièces vivent maintenant sur la séance). */
  pieces?: number | null;
  extraMinutes?: number | null;
  /** À domicile : payé sur place à la fin de la séance, appliqué à l'émission. */
  paidOnSite?: { method: PaymentMethod; at: string } | null;
  /** Ce que le courriel dit de la facture : « la séance du … ». */
  subject?: { fr: string; en: string };
};

export type Invoice = {
  id: string;
  kind: InvoiceKind;
  status: InvoiceStatus;
  number: string | null;
  year: number | null;
  locale: L;
  bookingId: string | null;
  subscriptionId: string | null;
  subCycle: number | null;
  proClientId: string | null;
  proSessionIds: string[];
  /** La collecte facturée (6 décembre 2026). */
  pickupId: string | null;
  billTo: BillTo;
  lines: InvoiceLine[];
  meta: InvoiceMeta;
  note: string | null;
  period: string | null;
  issueDate: string | null;
  dueDate: string | null;
  taxes: TaxSnapshot | null;
  subtotalCents: number;
  gstCents: number;
  qstCents: number;
  totalCents: number;
  sentAt: Date | null;
  sentTo: string | null;
  paidAt: Date | null;
  paymentMethod: PaymentMethod | null;
  /** La confirmation de paiement envoyée au client (2 décembre 2026). */
  receiptSentAt: Date | null;
  cancelledAt: Date | null;
  createdAt: Date;
};

const d = (v: unknown) => (v ? new Date(v as string) : null);
const day = (v: unknown) => (v ? (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10)) : null);

function hydrate(r: Row): Invoice {
  return {
    id: String(r.id), kind: r.kind as InvoiceKind, status: r.status as InvoiceStatus,
    number: (r.number as string) ?? null, year: r.year == null ? null : Number(r.year),
    locale: r.locale === "en" ? "en" : "fr",
    bookingId: (r.booking_id as string) ?? null, subscriptionId: (r.subscription_id as string) ?? null,
    subCycle: r.sub_cycle == null ? null : Number(r.sub_cycle),
    proClientId: (r.pro_client_id as string) ?? null,
    proSessionIds: ((r.pro_session_ids as string[]) ?? []).map(String),
    pickupId: (r.pickup_id as string) ?? null,
    billTo: r.bill_to as BillTo, lines: (r.lines as InvoiceLine[]) ?? [], meta: (r.meta as InvoiceMeta) ?? {},
    note: (r.note as string) ?? null, period: (r.period as string) ?? null,
    issueDate: day(r.issue_date), dueDate: day(r.due_date),
    taxes: (r.taxes as TaxSnapshot) ?? null,
    subtotalCents: Number(r.subtotal_cents), gstCents: Number(r.gst_cents), qstCents: Number(r.qst_cents),
    totalCents: Number(r.total_cents),
    sentAt: d(r.sent_at), sentTo: (r.sent_to as string) ?? null,
    paidAt: d(r.paid_at), paymentMethod: isPaymentMethod(r.payment_method) ? r.payment_method : null,
    receiptSentAt: d(r.receipt_sent_at),
    cancelledAt: d(r.cancelled_at), createdAt: new Date(r.created_at as string),
  };
}

export async function findInvoice(id: string): Promise<Invoice | null> {
  await ensureSchema();
  const rows = (await sql()`SELECT * FROM nivex_invoices WHERE id = ${id}`) as Row[];
  return rows[0] ? hydrate(rows[0]) : null;
}

export async function listInvoices(): Promise<Invoice[]> {
  await ensureSchema();
  const rows = (await sql()`SELECT * FROM nivex_invoices ORDER BY coalesce(issue_date, created_at::date) DESC, seq DESC NULLS FIRST, created_at DESC LIMIT 3000`) as Row[];
  return rows.map(hydrate);
}

/* ============================ Réglages ============================ */

export type InvoiceSettings = {
  taxesEnabled: boolean;
  gstNumber: string;
  qstNumber: string;
  /** Encaissé hors du site, par année (« 2026 » → cents) : pour le seuil de 30 000 $. */
  outsidePaid: Record<string, number>;
  /** « Envoyer la facture » d'un rendez-vous à domicile qui n'en dit rien. */
  homeAuto: boolean;
};

export async function getInvoiceSettings(): Promise<InvoiceSettings> {
  await ensureSchema();
  const r = ((await sql()`SELECT * FROM nivex_invoice_settings WHERE id = 1`) as Row[])[0] ?? {};
  return {
    taxesEnabled: r.taxes_enabled === true,
    gstNumber: (r.gst_number as string) ?? "",
    qstNumber: (r.qst_number as string) ?? "",
    outsidePaid: (r.outside_paid as Record<string, number>) ?? {},
    /* « oui » par défaut pour les rendez-vous à domicile (décision de
       l'artisan, 1er décembre 2026). */
    homeAuto: r.home_auto !== false,
  };
}

export const SettingsInput = z.object({
  taxesEnabled: z.boolean(),
  gstNumber: z.string().trim().max(40),
  qstNumber: z.string().trim().max(40),
  outsidePaidCents: z.number().int().min(0).max(100_000_000),
  homeAuto: z.boolean(),
});

/** Les taxes ne s'activent qu'avec les deux numéros d'inscription. */
export async function saveInvoiceSettings(raw: z.infer<typeof SettingsInput>, now = new Date()): Promise<InvoiceSettings> {
  const input = SettingsInput.parse(raw);
  if (input.taxesEnabled && (!input.gstNumber || !input.qstNumber)) throw new InvoiceError("tax_numbers");
  const tz = (await getSettings()).timezone;
  const year = dateKey(now, tz).slice(0, 4);
  await sql()`
    INSERT INTO nivex_invoice_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING`;
  await sql()`
    UPDATE nivex_invoice_settings SET
      taxes_enabled = ${input.taxesEnabled}, gst_number = ${input.gstNumber || null}, qst_number = ${input.qstNumber || null},
      outside_paid = outside_paid || jsonb_build_object(${year}::text, ${input.outsidePaidCents}::int),
      home_auto = ${input.homeAuto}, updated_at = now()
    WHERE id = 1`;
  await logEvent("invoice_settings_saved", { taxes: input.taxesEnabled });
  return getInvoiceSettings();
}

function taxSnapshot(s: InvoiceSettings): TaxSnapshot | null {
  return s.taxesEnabled && s.gstNumber && s.qstNumber
    ? { gst: { rate: GST_RATE, number: s.gstNumber }, qst: { rate: QST_RATE, number: s.qstNumber } }
    : null;
}

/* ============================ Numérotation ============================ */

/** Le plus petit prochain numéro permis : après le dernier donné, ici ou à la main. */
async function minNext(year: number): Promise<number> {
  const rows = (await sql()`SELECT coalesce(max(seq), 0) AS m FROM nivex_invoices WHERE year = ${year}`) as Row[];
  return Math.max(Number(rows[0]?.m ?? 0), MANUAL_LAST[year] ?? 0) + 1;
}

/** Le prochain numéro de l'année : celui du compteur, jamais sous un numéro déjà donné. */
export async function nextNumber(year: number): Promise<{ next: number; min: number }> {
  await ensureSchema();
  const rows = (await sql()`SELECT next FROM nivex_invoice_counters WHERE year = ${year}`) as Row[];
  const min = await minNext(year);
  return { next: Math.max(Number(rows[0]?.next ?? 1), min), min };
}

/** « Prochain numéro » : on peut sauter des numéros, jamais revenir en arrière. */
export async function setNextNumber(year: number, next: number): Promise<number> {
  await ensureSchema();
  if (!Number.isInteger(year) || year < 2026 || year > 2100) throw new InvoiceError("invalid");
  if (!Number.isInteger(next) || next < 1 || next > 999) throw new InvoiceError("invalid");
  const min = await minNext(year);
  if (next < min) throw new InvoiceError("number_used", invoiceNumber(year, min - 1));
  await sql()`
    INSERT INTO nivex_invoice_counters (year, next) VALUES (${year}, ${next})
    ON CONFLICT (year) DO UPDATE SET next = ${next}`;
  await logEvent("invoice_next_set", { year, next });
  return next;
}

/* ============================ Les mots de la facture ============================ */

const W = {
  fr: {
    pro: "Repassage et pressage en atelier",
    proSpan: (a: string, b: string) => `de ${a} à ${b}`,
    planned: "heures prévues, arrivée et départ non inscrits",
    free: "Première heure offerte (une seule fois, sur votre première réservation)",
    firstSession: "Prix de la première séance (une seule fois, sur votre première réservation)",
    extra: "Temps supplémentaire, décidé sur place",
    pieces: (n: number) => `${n} pièce${n > 1 ? "s" : ""} repassée${n > 1 ? "s" : ""}`,
    home: "Repassage à domicile",
    travel: "Frais de déplacement",
    plan: (name: string, n: number) => `Abonnement ${name} · cycle ${n}`,
    visits: (n: number, dates: string) => `${n} séance${n > 1 ? "s" : ""} : ${dates}`,
    visitNo: (k: number, n: number) => `visite ${k} sur ${n}`,
    week: (d: string) => `Semaine du ${d}`,
    subjectHome: (d: string) => `la séance du ${d}`,
    subjectPro: (list: string, many: boolean) => `${many ? "les séances" : "la séance"} ${list}`,
    subjectSub: (n: number, name: string) => `le cycle ${n} de votre abonnement ${name}`,
    and: "et",
  },
  en: {
    pro: "Pressing and ironing in the workshop",
    proSpan: (a: string, b: string) => `${a} to ${b}`,
    planned: "scheduled hours, arrival and departure not entered",
    free: "First hour free (once only, on your first booking)",
    firstSession: "First-session price (once only, on your first booking)",
    extra: "Additional time, agreed on site",
    pieces: (n: number) => `${n} piece${n > 1 ? "s" : ""} ironed`,
    home: "In-home ironing",
    travel: "Travel fee",
    plan: (name: string, n: number) => `${name} subscription · cycle ${n}`,
    visits: (n: number, dates: string) => `${n} session${n > 1 ? "s" : ""}: ${dates}`,
    visitNo: (k: number, n: number) => `visit ${k} of ${n}`,
    week: (d: string) => `Week of ${d}`,
    subjectHome: (d: string) => `the session of ${d}`,
    subjectPro: (list: string, many: boolean) => `${many ? "the sessions of" : "the session of"} ${list}`,
    subjectSub: (n: number, name: string) => `cycle ${n} of your ${name} subscription`,
    and: "and",
  },
} as const;

function fmtDate(d: Date, tz: string, l: L, o: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(l === "en" ? "en-CA" : "fr-CA", { timeZone: tz, ...o }).format(d);
}

/** « 18 h 15 » / « 6:15 p.m. ». */
function clock(d: Date, tz: string, l: L): string {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: tz, hour: "numeric", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(d).map((x) => [x.type, x.value]));
  const h = Number(p.hour), m = Number(p.minute);
  const mm = String(m).padStart(2, "0");
  if (l === "fr") return m ? `${h} h ${mm}` : `${h} h`;
  return `${h % 12 === 0 ? 12 : h % 12}:${mm} ${h < 12 ? "a.m." : "p.m."}`;
}

/** « 8, 15, 22 et 29 décembre 2026 » ; « 29 décembre 2026 et 5 janvier 2027 ». */
export function datesList(dates: Date[], tz: string, l: L): string {
  if (dates.length === 0) return "";
  const parts = dates.map((x) => ({
    day: fmtDate(x, tz, l, { day: "numeric" }),
    month: fmtDate(x, tz, l, { month: "long" }),
    year: fmtDate(x, tz, l, { year: "numeric" }),
  }));
  /* Le mois et l'année ne se disent qu'au dernier jour qui les partage. */
  const out = parts.map((p, i) => {
    const next = parts[i + 1];
    const sameMonth = next && next.month === p.month && next.year === p.year;
    const sameYear = next && next.year === p.year;
    if (l === "en") return sameMonth ? p.day : `${p.month} ${p.day}${sameYear ? "" : `, ${p.year}`}`;
    return sameMonth ? p.day : `${p.day} ${p.month}${sameYear ? "" : ` ${p.year}`}`;
  });
  if (l === "en") {
    /* « December 8, 15 and 22, 2026 » : en anglais, le mois vient d'abord. */
    const groups: string[] = [];
    let cur: typeof parts = [];
    parts.forEach((p, i) => {
      cur.push(p);
      const next = parts[i + 1];
      if (!next || next.month !== p.month || next.year !== p.year) {
        const days = cur.map((c) => c.day);
        groups.push(`${p.month} ${days.length > 1 ? `${days.slice(0, -1).join(", ")} and ${days.at(-1)}` : days[0]}${!next || next.year !== p.year ? `, ${p.year}` : ""}`);
        cur = [];
      }
    });
    return groups.length > 1 ? `${groups.slice(0, -1).join(", ")} and ${groups.at(-1)}` : groups[0];
  }
  return out.length > 1 ? `${out.slice(0, -1).join(", ")} ${W[l].and} ${out.at(-1)}` : out[0];
}

/** « du 8 décembre 2026 », « du 8 et du 15 décembre 2026 ». */
function frDuList(dates: Date[], tz: string): string {
  const s = datesList(dates, tz, "fr").split(/, | et /);
  return s.length > 1 ? `${s.slice(0, -1).map((x) => `du ${x}`).join(", ")} et du ${s.at(-1)}` : `du ${s[0]}`;
}

const first = (name: string) => name.trim().split(/\s+/)[0] ?? name;

/* ============================ Les lignes de chaque source ============================ */

type Draft = {
  kind: InvoiceKind;
  locale: L;
  bookingId?: string | null;
  subscriptionId?: string | null;
  subCycle?: number | null;
  proClientId?: string | null;
  proSessionIds?: string[];
  pickupId?: string | null;
  billTo: BillTo;
  lines: InvoiceLine[];
  meta: InvoiceMeta;
  period?: string | null;
};

/**
 * Une séance à domicile : la séance au prix de la réservation, l'heure offerte
 * si la réservation l'a eue, le temps de plus au même taux, les pièces à
 * l'unité au prix figé, puis les frais de déplacement.
 *
 * La réservation garde le bas de son estimation, heure offerte déduite de la
 * séance seulement ; on en retrouve le prix plein de la séance et son taux.
 */
export function homeLines(b: Booking, tz: string, meta: InvoiceMeta, fallbackRate: number, pieces: Pieces | null = null): InvoiceLine[] {
  const l = b.locale;
  const w = W[l];
  const date = dateKey(b.startsAt, tz);
  const units = b.items.filter((i) => isUnit(i) && typeof i.cents === "number");
  const unitsLow = units.reduce((s, i) => s + (i.cents ?? 0) * i.qty, 0);
  const sessionCents = Math.max(0, b.estimateCents - unitsLow);
  const D = b.durationMinutes;
  const session = b.items.find((i) => i.key === SESSION_KEY);
  /* Le prix plein : gardé sur la ligne de séance depuis le prix de la
     première séance (6 décembre 2026) ; avant, retrouvé de l'heure offerte. */
  const full = b.firstHourFree && typeof session?.fullCents === "number" ? Math.max(sessionCents, session.fullCents)
    : b.firstHourFree && D > 60 ? Math.round((sessionCents * D) / (D - 60)) : sessionCents;
  const rate = D > 0 && full > 0 ? Math.round((full * 60) / D) : fallbackRate;
  /* Un rendez-vous d'avant le 23 octobre 2026 porte l'ancien panier : ses
     lignes se lisent dans le détail, comme sur sa fiche. */
  const old = b.items.filter((i) => i.key !== SESSION_KEY && !isUnit(i)).map((i) => `${i.label} × ${i.qty}`);
  /* Le nombre unique d'avant le détail par catégorie, s'il y en a un. */
  const count = typeof meta.pieces === "number" && meta.pieces > 0 && !pieces ? w.pieces(meta.pieces) : null;
  const detail = [w.home, count, ...old].filter(Boolean).join(" · ");

  const out: InvoiceLine[] = [{
    date, label: session?.label ?? w.home, detail, qty: D, unit: "h", unitCents: rate, amountCents: full,
    pieces: pieces ? [{ date, pieces }] : null,
  }];
  if (b.firstHourFree && full > sessionCents) {
    out.push({ date: null, label: typeof session?.fullCents === "number" ? w.firstSession : w.free, detail: null, qty: null, unit: null, unitCents: null, amountCents: sessionCents - full });
  }
  if (meta.extraMinutes && meta.extraMinutes > 0) {
    out.push({
      date, label: w.extra, detail: null, qty: meta.extraMinutes, unit: "h", unitCents: rate,
      amountCents: lineAmount(meta.extraMinutes, "h", rate) ?? 0,
    });
  }
  for (const u of units) {
    out.push({ date: null, label: u.label, detail: null, qty: u.qty, unit: "u", unitCents: u.cents!, amountCents: u.cents! * u.qty });
  }
  if (b.travelFeeCents > 0) {
    out.push({
      /* La réservation garde le nom de sa zone tel qu'il était (« Zone B »). */
      date: null, label: w.travel, detail: b.travelZone || null,
      qty: null, unit: null, unitCents: null, amountCents: b.travelFeeCents,
    });
  }
  return out;
}

/** Une séance en atelier : l'horaire prévu, les heures réelles au tarif de la séance. */
export function proLine(s: ProSession, tz: string, l: L): InvoiceLine {
  const w = W[l];
  const done = actualMinutes(s);
  const planned = Math.round((s.endsAt.getTime() - s.startsAt.getTime()) / 60_000);
  const minutes = done ?? planned;
  const span = w.proSpan(clock(s.startsAt, tz, l), clock(s.endsAt, tz, l));
  return {
    date: dateKey(s.startsAt, tz), label: w.pro,
    detail: done === null ? `${span} · ${w.planned}` : span,
    qty: minutes, unit: "h", unitCents: s.rateCents,
    amountCents: lineAmount(minutes, "h", s.rateCents) ?? 0,
    pieces: s.pieces ? [{ date: dateKey(s.startsAt, tz), pieces: s.pieces }] : null,
  };
}

/** Les pièces inscrites sur des rendez-vous (séance à domicile, visites d'abonné). */
async function bookingPieces(ids: string[]): Promise<Map<string, Pieces>> {
  if (ids.length === 0) return new Map();
  const rows = (await sql()`SELECT id, pieces FROM nivex_bookings WHERE id = ANY(${ids}::uuid[]) AND pieces IS NOT NULL`) as Row[];
  return new Map(rows.map((r) => [String(r.id), cleanPieces(r.pieces)]).filter((x): x is [string, Pieces] => Boolean(x[1])));
}

async function homeDraft(bookingId: string, meta: InvoiceMeta): Promise<Draft> {
  const b = await findById(bookingId);
  if (!b) throw new InvoiceError("not_found");
  if (b.subscriptionId) throw new InvoiceError("subscription_visit");
  if (b.status === "cancelled") throw new InvoiceError("cancelled_source");
  const s = await getSettings();
  const tz = s.timezone;
  return {
    kind: "home", locale: b.locale, bookingId: b.id,
    billTo: {
      name: b.clientName, firstName: first(b.clientName), email: b.clientEmail,
      address: [b.address, `${b.city} ${b.postalCode}`.trim()].filter(Boolean).join("\n"),
      contact: [b.clientEmail, b.clientPhone].filter(Boolean).join(" · "),
    },
    lines: homeLines(b, tz, meta, s.hourlyRate, (await bookingPieces([b.id])).get(b.id) ?? null),
    meta: {
      ...meta,
      subject: {
        fr: W.fr.subjectHome(fmtDate(b.startsAt, tz, "fr", { weekday: "long", day: "numeric", month: "long", year: "numeric" })),
        en: W.en.subjectHome(fmtDate(b.startsAt, tz, "en", { weekday: "long", day: "numeric", month: "long", year: "numeric" })),
      },
    },
    period: null,
  };
}

async function cycleDraft(subId: string, cycle: number): Promise<Draft> {
  const full = await findSubscription(subId);
  if (!full) throw new InvoiceError("not_found");
  const { sub, visits, view } = full;
  const c = view.cycles.find((x) => x.cycle === cycle);
  if (!c) throw new InvoiceError("no_cycle");
  const s = await getSettings();
  const tz = s.timezone;
  const l = sub.locale;
  const w = W[l];
  const byId = new Map(visits.map((v) => [v.id, v]));
  const dates = c.visitIds.map((id) => byId.get(id)?.startsAt).filter((x): x is Date => Boolean(x))
    .sort((a, b) => a.getTime() - b.getTime());
  const amount = amountOfCycle(sub, cycle);
  const name = planName(sub, l);
  /* Les pièces de chaque visite du cycle déjà inscrites, à leur date. */
  const pieceMap = await bookingPieces(c.visitIds);
  const pieceEntries: PieceEntry[] = c.visitIds
    .map((id) => ({ v: byId.get(id), p: pieceMap.get(id) }))
    .filter((x) => x.v && x.p)
    .sort((a, b) => a.v!.startsAt.getTime() - b.v!.startsAt.getTime())
    .map((x) => ({ date: dateKey(x.v!.startsAt, tz), pieces: x.p! }));
  const lines: InvoiceLine[] = [{
    date: dates[0] ? dateKey(dates[0], tz) : null,
    label: w.plan(name, cycle),
    detail: dates.length ? w.visits(dates.length, datesList(dates, tz, l)) : null,
    qty: 1, unit: "u", unitCents: amount.planCents, amountCents: amount.planCents,
    pieces: pieceEntries.length ? pieceEntries : null,
  }];
  /* Les frais de déplacement, une ligne par visite du cycle, à sa date, à
     part de la formule (demande de l'artisan, 1er décembre 2026). Un cycle
     dont toutes les visites ne sont pas encore posées garde ses lignes, sans
     date. Le dernier cent d'un partage inégal va à la dernière ligne. */
  if (amount.travelCents > 0) {
    const per = Math.floor(amount.travelCents / sub.perCycle);
    for (let k = 0; k < sub.perCycle; k++) {
      const cents = k === sub.perCycle - 1 ? amount.travelCents - per * (sub.perCycle - 1) : per;
      lines.push({
        date: dates[k] ? dateKey(dates[k], tz) : null, label: w.travel,
        detail: [sub.travelZone, w.visitNo(k + 1, sub.perCycle)].filter(Boolean).join(" · "),
        qty: null, unit: null, unitCents: null, amountCents: cents,
      });
    }
  }
  return {
    kind: "subscription", locale: l, subscriptionId: sub.id, subCycle: cycle,
    billTo: {
      name: sub.clientName, firstName: first(sub.clientName), email: sub.clientEmail,
      address: [sub.address, `${sub.city} ${sub.postalCode}`.trim()].filter(Boolean).join("\n"),
      contact: [sub.clientEmail, sub.clientPhone].filter(Boolean).join(" · "),
    },
    lines, period: null,
    meta: { subject: { fr: W.fr.subjectSub(cycle, planName(sub, "fr")), en: W.en.subjectSub(cycle, planName(sub, "en")) } },
  };
}

function proBillTo(c: ProClient): BillTo {
  return {
    name: c.business, firstName: first(c.contactName), email: c.email, address: c.address,
    contact: [c.contactName, c.phone, c.email].filter(Boolean).join(" · "),
  };
}

async function proDraft(sessionIds: string[]): Promise<Draft> {
  const sessions = (await Promise.all(sessionIds.map((id) => findProSession(id))))
    .filter((s): s is ProSession => Boolean(s))
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  if (sessions.length === 0 || sessions.length !== new Set(sessionIds).size) throw new InvoiceError("not_found");
  if (sessions.some((s) => s.status !== "confirmed")) throw new InvoiceError("cancelled_source");
  if (new Set(sessions.map((s) => s.clientId)).size !== 1) throw new InvoiceError("mixed_clients");
  const c = await findProClient(sessions[0].clientId);
  if (!c) throw new InvoiceError("not_found");
  const tz = (await getSettings()).timezone;
  const l = c.locale;
  const dates = sessions.map((s) => s.startsAt);
  const weeks = new Set(sessions.map((s) => weekOf(s.startsAt, tz)));
  const monday = [...weeks][0];
  const period = sessions.length > 1 && weeks.size === 1
    ? W[l].week(fmtDate(new Date(`${monday}T12:00:00Z`), "UTC", l, { day: "numeric", month: "long", year: "numeric" }))
    : null;
  return {
    kind: "pro", locale: l, proClientId: c.id, proSessionIds: sessions.map((s) => s.id),
    billTo: proBillTo(c),
    lines: sessions.map((s) => proLine(s, tz, l)),
    period,
    meta: {
      subject: {
        fr: W.fr.subjectPro(frDuList(dates, tz), sessions.length > 1),
        en: W.en.subjectPro(datesList(dates, tz, "en"), sessions.length > 1),
      },
    },
  };
}

/**
 * Une collecte : une ligne par catégorie de pièces, une par option, puis les
 * frais de collecte et livraison sous le seuil de gratuité ; sur les pièces
 * réellement reçues, ou l'estimation tant qu'elles ne sont pas inscrites.
 * Payée à la livraison. Le module de la collecte se charge à la demande :
 * il importe lui-même les factures.
 */
async function pickupDraft(pickupId: string): Promise<Draft> {
  const { findPickup, pickupInvoiceLines } = await import("./pickups");
  const p = await findPickup(pickupId);
  if (!p) throw new InvoiceError("not_found");
  if (p.status === "cancelled") throw new InvoiceError("cancelled_source");
  const tz = (await getSettings()).timezone;
  const when = (l: L) => fmtDate(p.pickupStart, tz, l, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  return {
    kind: "pickup", locale: p.locale, pickupId: p.id,
    billTo: {
      name: p.clientName, firstName: first(p.clientName), email: p.clientEmail,
      address: [p.address, p.postalCode].filter(Boolean).join("\n"),
      contact: [p.clientEmail, p.clientPhone].filter(Boolean).join(" · "),
    },
    lines: pickupInvoiceLines(p, tz),
    meta: { subject: { fr: `votre collecte du ${when("fr")}`, en: `your pickup of ${when("en")}` } },
    period: null,
  };
}

/* ============================ Créer, modifier ============================ */

export type Source =
  | { kind: "home"; bookingId: string }
  | { kind: "subscription"; subscriptionId: string; cycle: number }
  | { kind: "pro"; sessionIds: string[] }
  | { kind: "pickup"; pickupId: string };

export const SourceInput = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("home"), bookingId: z.string().uuid() }),
  z.object({ kind: z.literal("subscription"), subscriptionId: z.string().uuid(), cycle: z.number().int().min(1).max(100) }),
  z.object({ kind: z.literal("pro"), sessionIds: z.array(z.string().uuid()).min(1).max(60) }),
  z.object({ kind: z.literal("pickup"), pickupId: z.string().uuid() }),
]);

/** La facture en cours (non annulée) d'une source, s'il y en a une. */
export async function invoiceForSource(src: Source): Promise<Invoice | null> {
  await ensureSchema();
  const rows = (src.kind === "pickup"
    ? await sql()`SELECT * FROM nivex_invoices WHERE pickup_id = ${src.pickupId} AND status <> 'cancelled' LIMIT 1`
    : src.kind === "home"
    ? await sql()`SELECT * FROM nivex_invoices WHERE booking_id = ${src.bookingId} AND status <> 'cancelled' LIMIT 1`
    : src.kind === "subscription"
      ? await sql()`SELECT * FROM nivex_invoices WHERE subscription_id = ${src.subscriptionId} AND sub_cycle = ${src.cycle} AND status <> 'cancelled' LIMIT 1`
      : await sql()`SELECT * FROM nivex_invoices WHERE status <> 'cancelled' AND pro_session_ids && ${src.sessionIds}::uuid[] LIMIT 1`) as Row[];
  return rows[0] ? hydrate(rows[0]) : null;
}

/**
 * « Voir la facture » : la facture en cours de la source, ou un brouillon neuf
 * rempli depuis elle. Une séance en atelier déjà sur une autre facture ne se
 * facture pas deux fois.
 */
export async function draftFor(src: Source, meta: InvoiceMeta = {}): Promise<Invoice> {
  const existing = await invoiceForSource(src);
  if (existing) {
    if (src.kind === "pro" && (existing.proSessionIds.length !== src.sessionIds.length
      || src.sessionIds.some((id) => !existing.proSessionIds.includes(id)))) {
      throw new InvoiceError("already_invoiced", existing.number ?? "brouillon");
    }
    return existing;
  }
  const draft = src.kind === "pickup" ? await pickupDraft(src.pickupId)
    : src.kind === "home" ? await homeDraft(src.bookingId, meta)
    : src.kind === "subscription" ? await cycleDraft(src.subscriptionId, src.cycle)
      : await proDraft(src.sessionIds);
  return insertDraft(draft);
}

async function insertDraft(dr: Draft): Promise<Invoice> {
  const t = invoiceTotals(dr.lines, null);
  try {
    const rows = (await sql()`
      INSERT INTO nivex_invoices (kind, locale, booking_id, subscription_id, sub_cycle, pro_client_id, pro_session_ids,
        pickup_id, bill_to, lines, meta, period, subtotal_cents, total_cents)
      SELECT ${dr.kind}, ${dr.locale}, ${dr.bookingId ?? null}, ${dr.subscriptionId ?? null}, ${dr.subCycle ?? null},
        ${dr.proClientId ?? null}, ${dr.proSessionIds ?? []}::uuid[], ${dr.pickupId ?? null},
        ${JSON.stringify(dr.billTo)}::jsonb, ${JSON.stringify(dr.lines)}::jsonb, ${JSON.stringify(dr.meta)}::jsonb,
        ${dr.period ?? null}, ${t.subtotal}, ${t.total}
      WHERE NOT EXISTS (
        SELECT 1 FROM nivex_invoices WHERE status <> 'cancelled' AND cardinality(${dr.proSessionIds ?? []}::uuid[]) > 0
          AND pro_session_ids && ${dr.proSessionIds ?? []}::uuid[])
      RETURNING *`) as Row[];
    if (!rows[0]) throw new InvoiceError("already_invoiced");
    return hydrate(rows[0]);
  } catch (e) {
    /* Deux clics ensemble sur la même séance : l'index unique tient, on rend l'autre. */
    if ((e as { code?: string })?.code === "23505") {
      const again = dr.pickupId ? await invoiceForSource({ kind: "pickup", pickupId: dr.pickupId })
        : dr.bookingId ? await invoiceForSource({ kind: "home", bookingId: dr.bookingId })
        : dr.subscriptionId ? await invoiceForSource({ kind: "subscription", subscriptionId: dr.subscriptionId, cycle: dr.subCycle! })
          : null;
      if (again) return again;
    }
    throw e;
  }
}

const LineInput = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  label: z.string().trim().min(1).max(200),
  detail: z.string().trim().max(400).nullable(),
  qty: z.number().min(0).max(100_000).nullable(),
  unit: z.enum(["h", "u"]).nullable(),
  unitCents: z.number().int().min(-10_000_000).max(10_000_000).nullable(),
  amountCents: z.number().int().min(-10_000_000).max(10_000_000),
  /* Les pièces se nettoient à l'enregistrement : une entrée vide disparaît. */
  pieces: z.array(z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(), pieces: z.unknown() })).max(60).nullable().optional()
    .transform((list) => {
      const out = (list ?? []).map((e) => ({ date: e.date, pieces: cleanPieces(e.pieces) }))
        .filter((e): e is PieceEntry => Boolean(e.pieces));
      return out.length ? out : null;
    }),
});

export const DraftUpdate = z.object({
  id: z.string().uuid(),
  lines: z.array(LineInput).min(1).max(80),
  note: z.string().trim().max(1500).nullable(),
  period: z.string().trim().max(120).nullable(),
  billTo: z.object({
    name: z.string().trim().min(1).max(160),
    address: z.string().trim().max(400),
    contact: z.string().trim().max(300),
    email: z.string().trim().toLowerCase().email().max(160),
  }),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
});

/** Un brouillon modifié par l'artisan : lignes, montants, note, destinataire. */
export async function updateDraft(raw: z.infer<typeof DraftUpdate>): Promise<Invoice> {
  const input = DraftUpdate.parse(raw);
  const inv = await findInvoice(input.id);
  if (!inv) throw new InvoiceError("not_found");
  if (inv.status !== "draft") throw new InvoiceError("not_draft");
  const t = invoiceTotals(input.lines, null);
  const billTo: BillTo = { ...input.billTo, firstName: inv.billTo.firstName };
  if (input.billTo.name !== inv.billTo.name && inv.kind !== "pro") billTo.firstName = first(input.billTo.name);
  const rows = (await sql()`
    UPDATE nivex_invoices SET lines = ${JSON.stringify(input.lines)}::jsonb, note = ${input.note || null},
      period = ${input.period || null}, bill_to = ${JSON.stringify(billTo)}::jsonb, due_date = ${input.dueDate},
      subtotal_cents = ${t.subtotal}, total_cents = ${t.total}, updated_at = now()
    WHERE id = ${inv.id} AND status = 'draft' RETURNING *`) as Row[];
  if (!rows[0]) throw new InvoiceError("not_draft");
  return hydrate(rows[0]);
}

/** « Remplir à nouveau » : les lignes reprises de la source, au prix qu'elle porte aujourd'hui. */
export async function refillDraft(id: string): Promise<Invoice> {
  const inv = await findInvoice(id);
  if (!inv) throw new InvoiceError("not_found");
  if (inv.status !== "draft") throw new InvoiceError("not_draft");
  const dr = inv.kind === "pickup" ? await pickupDraft(inv.pickupId!)
    : inv.kind === "home" ? await homeDraft(inv.bookingId!, inv.meta)
    : inv.kind === "subscription" ? await cycleDraft(inv.subscriptionId!, inv.subCycle!)
      : await proDraft(inv.proSessionIds);
  const t = invoiceTotals(dr.lines, null);
  const rows = (await sql()`
    UPDATE nivex_invoices SET lines = ${JSON.stringify(dr.lines)}::jsonb, bill_to = ${JSON.stringify(dr.billTo)}::jsonb,
      meta = ${JSON.stringify({ ...inv.meta, ...dr.meta })}::jsonb, period = ${dr.period ?? null},
      subtotal_cents = ${t.subtotal}, total_cents = ${t.total}, updated_at = now()
    WHERE id = ${id} AND status = 'draft' RETURNING *`) as Row[];
  return hydrate(rows[0]);
}

/* ============================ Émettre ============================ */

/** L'échéance d'une facture émise ce jour-là. */
async function dueFor(inv: Invoice, issue: string, tz: string): Promise<string> {
  if (inv.kind === "pro") return addDaysToKey(issue, PRO_DUE_DAYS);
  if (inv.kind === "pickup") {
    /* Payée à la livraison. */
    const deliveryDay = inv.lines.find((l) => l.date)?.date;
    return deliveryDay && deliveryDay > issue ? deliveryDay : issue;
  }
  if (inv.kind === "subscription") {
    /* Payable à la première séance du cycle. */
    const firstDate = inv.lines.find((l) => l.date)?.date;
    return firstDate && firstDate > issue ? firstDate : issue;
  }
  /* Payée sur place, le jour de la séance. */
  const b = inv.bookingId ? await findById(inv.bookingId).catch(() => null) : null;
  const sessionDay = b ? dateKey(b.startsAt, tz) : issue;
  return sessionDay > issue ? sessionDay : issue;
}

/**
 * L'émission : le numéro, la date du jour, l'échéance, les taxes du moment.
 * Le numéro et le compteur changent dans la même instruction, et seulement si
 * la facture est encore un brouillon : un second clic ne consomme rien.
 */
export async function issueInvoice(id: string, now = new Date()): Promise<Invoice> {
  await ensureSchema();
  const inv = await findInvoice(id);
  if (!inv) throw new InvoiceError("not_found");
  if (inv.status !== "draft") return inv;
  const tz = (await getSettings()).timezone;
  const issue = dateKey(now, tz);
  const year = Number(issue.slice(0, 4));
  const taxes = taxSnapshot(await getInvoiceSettings());
  const t = invoiceTotals(inv.lines, taxes);
  const due = inv.dueDate ?? await dueFor(inv, issue, tz);
  const min = await minNext(year);
  const rows = (await sql()`
    WITH target AS (
      SELECT id FROM nivex_invoices WHERE id = ${id} AND status = 'draft' AND seq IS NULL FOR UPDATE
    ), c AS (
      INSERT INTO nivex_invoice_counters (year, next)
      SELECT ${year}, ${min + 1} FROM target
      ON CONFLICT (year) DO UPDATE SET next = greatest(nivex_invoice_counters.next, ${min}) + 1
      RETURNING next - 1 AS seq
    )
    UPDATE nivex_invoices i SET
      status = 'issued', year = ${year}, seq = c.seq,
      number = 'NIV-' || ${year}::text || '-' || lpad(c.seq::text, 3, '0'),
      issue_date = ${issue}::date, due_date = ${due}::date, taxes = ${taxes ? JSON.stringify(taxes) : null}::jsonb,
      subtotal_cents = ${t.subtotal}, gst_cents = ${t.gst}, qst_cents = ${t.qst}, total_cents = ${t.total},
      updated_at = now()
    FROM c WHERE i.id = ${id}
    RETURNING i.*`) as Row[];
  if (!rows[0]) return (await findInvoice(id))!;
  let out = hydrate(rows[0]);
  await logEvent("invoice_issued", { number: out.number, kind: out.kind, total: out.totalCents });
  /* Payée sur place à la fin de la séance : la facture le dit dès son émission. */
  if (out.meta.paidOnSite) {
    out = await markPaid(out.id, out.meta.paidOnSite.method, new Date(out.meta.paidOnSite.at));
  }
  return out;
}

/* ============================ Envoyer ============================ */

export type SendResult = { ok: boolean; error?: string; invoice: Invoice };

/** « Envoyer la facture » : émise au besoin, le PDF en pièce jointe, copie à la maison. */
export async function sendInvoice(id: string, now = new Date()): Promise<SendResult> {
  let inv = await findInvoice(id);
  if (!inv) throw new InvoiceError("not_found");
  if (inv.status === "cancelled") throw new InvoiceError("cancelled");
  const at = await ownerAccessToken().catch(() => null);
  if (!at) return { ok: false, error: "google", invoice: inv };
  inv = await issueInvoice(id, now);
  const settings = await getSettings();
  const { renderInvoicePdf } = await import("./invoice-pdf");
  const pdf = await renderInvoicePdf(inv, settings.timezone);
  const m = invoiceEmail({
    locale: inv.locale, number: inv.number!, firstName: inv.billTo.firstName,
    about: inv.meta.subject?.[inv.locale] ?? "",
  });
  try {
    await sendGmail(at, {
      to: inv.billTo.email, toName: inv.billTo.name, subject: m.subject, html: m.html, text: m.text,
      fromName: settings.businessName || "NIVEX", replyTo: contactEmail(), bcc: COPY,
      attachments: [{ filename: `${inv.number}.pdf`, contentType: "application/pdf", data: pdf }],
    });
  } catch (e) {
    await logEvent("invoice_email_failed", { number: inv.number, error: String((e as Error)?.message ?? e).slice(0, 300) });
    return { ok: false, error: "send", invoice: inv };
  }
  const rows = (await sql()`
    UPDATE nivex_invoices SET sent_at = now(), sent_to = ${inv.billTo.email},
      status = CASE WHEN status = 'issued' THEN 'sent' ELSE status END, updated_at = now()
    WHERE id = ${inv.id} RETURNING *`) as Row[];
  await logEvent("invoice_sent", { number: inv.number, kind: inv.kind });
  return { ok: true, invoice: hydrate(rows[0]) };
}

/** Le PDF d'une facture, tel qu'il est : un brouillon le dit, sans numéro. */
export async function invoicePdf(id: string): Promise<{ invoice: Invoice; pdf: Uint8Array }> {
  const inv = await findInvoice(id);
  if (!inv) throw new InvoiceError("not_found");
  const { renderInvoicePdf } = await import("./invoice-pdf");
  const taxes = inv.status === "draft" ? taxSnapshot(await getInvoiceSettings()) : null;
  return { invoice: inv, pdf: await renderInvoicePdf(inv, (await getSettings()).timezone, taxes) };
}

/* ============================ Payée, annulée ============================ */

export async function markPaid(id: string, method: PaymentMethod | null, at = new Date()): Promise<Invoice> {
  const inv = await findInvoice(id);
  if (!inv) throw new InvoiceError("not_found");
  if (inv.status === "draft") throw new InvoiceError("not_issued");
  if (inv.status === "cancelled") throw new InvoiceError("cancelled");
  const rows = (await sql()`
    UPDATE nivex_invoices SET status = 'paid', paid_at = ${at.toISOString()}, payment_method = ${method}, updated_at = now()
    WHERE id = ${id} RETURNING *`) as Row[];
  const out = hydrate(rows[0]);
  if (out.subscriptionId && out.subCycle) await setPaid(out.subscriptionId, out.subCycle, true).catch(() => {});
  if (out.pickupId) {
    await sql()`UPDATE nivex_pickups SET status = 'paid', paid_at = coalesce(paid_at, ${at.toISOString()}),
      payment_method = ${method}, updated_at = now() WHERE id = ${out.pickupId} AND status <> 'cancelled'`.catch(() => {});
  }
  await logEvent("invoice_paid", { number: out.number, method });
  return out;
}

export async function markUnpaid(id: string): Promise<Invoice> {
  const inv = await findInvoice(id);
  if (!inv) throw new InvoiceError("not_found");
  if (inv.status !== "paid") return inv;
  const rows = (await sql()`
    UPDATE nivex_invoices SET status = CASE WHEN sent_at IS NULL THEN 'issued' ELSE 'sent' END,
      paid_at = NULL, payment_method = NULL, updated_at = now()
    WHERE id = ${id} RETURNING *`) as Row[];
  const out = hydrate(rows[0]);
  if (out.subscriptionId && out.subCycle) await setPaid(out.subscriptionId, out.subCycle, false).catch(() => {});
  await logEvent("invoice_unpaid", { number: out.number });
  return out;
}

/**
 * La confirmation de paiement au client (2 décembre 2026) : le montant reçu,
 * le moyen et la date de réception, la facture acquittée jointe, copie à la
 * maison. Seulement pour une facture payée ; elle se renvoie au besoin.
 */
export async function sendPaymentReceipt(id: string): Promise<SendResult> {
  const inv = await findInvoice(id);
  if (!inv) throw new InvoiceError("not_found");
  if (inv.status !== "paid" || !inv.paidAt) throw new InvoiceError("not_paid");
  const at = await ownerAccessToken().catch(() => null);
  if (!at) return { ok: false, error: "google", invoice: inv };
  const settings = await getSettings();
  const tz = settings.timezone;
  const l = inv.locale;
  const { renderInvoicePdf } = await import("./invoice-pdf");
  const pdf = await renderInvoicePdf(inv, tz);
  const m = paymentReceiptEmail({
    locale: l, number: inv.number!, firstName: inv.billTo.firstName,
    amount: invoiceMoney(inv.totalCents, l),
    method: inv.paymentMethod ? METHOD_LABELS[inv.paymentMethod][l] : null,
    date: fmtDate(inv.paidAt, tz, l, { day: "numeric", month: "long", year: "numeric" }).replace(/^1 (?=\D)/, l === "fr" ? "1er " : "1 "),
  });
  try {
    await sendGmail(at, {
      to: inv.billTo.email, toName: inv.billTo.name, subject: m.subject, html: m.html, text: m.text,
      fromName: settings.businessName || "NIVEX", replyTo: contactEmail(), bcc: COPY,
      attachments: [{ filename: `${inv.number}.pdf`, contentType: "application/pdf", data: pdf }],
    });
  } catch (e) {
    await logEvent("invoice_receipt_failed", { number: inv.number, error: String((e as Error)?.message ?? e).slice(0, 300) });
    return { ok: false, error: "send", invoice: inv };
  }
  const rows = (await sql()`UPDATE nivex_invoices SET receipt_sent_at = now(), updated_at = now() WHERE id = ${id} RETURNING *`) as Row[];
  await logEvent("invoice_receipt_sent", { number: inv.number });
  return { ok: true, invoice: hydrate(rows[0]) };
}

/**
 * « Paiement reçu » coché ou décoché dans l'onglet Abonnés : la facture
 * émise du cycle suit, sans repasser par `setPaid`.
 */
export async function syncCyclePaid(subId: string, cycle: number, paid: boolean): Promise<void> {
  await ensureSchema();
  if (paid) {
    await sql()`
      UPDATE nivex_invoices SET status = 'paid', paid_at = now(), updated_at = now()
      WHERE subscription_id = ${subId} AND sub_cycle = ${cycle} AND status IN ('issued', 'sent')`;
  } else {
    await sql()`
      UPDATE nivex_invoices SET status = CASE WHEN sent_at IS NULL THEN 'issued' ELSE 'sent' END,
        paid_at = NULL, payment_method = NULL, updated_at = now()
      WHERE subscription_id = ${subId} AND sub_cycle = ${cycle} AND status = 'paid'`;
  }
}

/**
 * Annuler : une facture émise garde son numéro et passe à « Annulée » ; un
 * brouillon, qui n'en a pas, s'efface. Une facture payée se remet d'abord en
 * « non payée ».
 */
export async function cancelInvoice(id: string): Promise<{ deleted: boolean; invoice: Invoice | null }> {
  const inv = await findInvoice(id);
  if (!inv) throw new InvoiceError("not_found");
  if (inv.status === "paid") throw new InvoiceError("paid");
  if (inv.status === "draft") {
    await sql()`DELETE FROM nivex_invoices WHERE id = ${id} AND status = 'draft' AND seq IS NULL`;
    return { deleted: true, invoice: null };
  }
  const rows = (await sql()`
    UPDATE nivex_invoices SET status = 'cancelled', cancelled_at = now(), updated_at = now()
    WHERE id = ${id} AND status <> 'paid' RETURNING *`) as Row[];
  await logEvent("invoice_cancelled", { number: inv.number });
  return { deleted: false, invoice: rows[0] ? hydrate(rows[0]) : inv };
}

/* ============================ Terminée : l'envoi automatique ============================ */

export const CompleteInput = z.object({
  bookingId: z.string().uuid(),
  /** Les pièces repassées par catégorie ; vides, rien n'est inscrit. */
  pieces: z.unknown().optional(),
  extraMinutes: z.number().int().min(0).max(600).nullable(),
  method: z.enum(["cash", "interac", "card", "other"]).nullable(),
  /** « Envoyer la facture » de ce rendez-vous, telle que l'artisan l'a laissée. */
  auto: z.boolean(),
});

export type AutoResult = { invoice: Invoice | null; sent: boolean; error?: string };

/**
 * « Séance terminée », à domicile : la séance se note terminée, sa facture se
 * remplit (pièces, temps de plus, paiement sur place). À « oui », elle part ;
 * à « non », elle reste en brouillon, et payée sur place, elle le dira à son
 * émission.
 */
export async function completeBooking(raw: z.infer<typeof CompleteInput>, now = new Date()): Promise<AutoResult> {
  const input = CompleteInput.parse(raw);
  await ensureSchema();
  const b = await findById(input.bookingId);
  if (!b) throw new InvoiceError("not_found");
  if (b.subscriptionId) throw new InvoiceError("subscription_visit");
  if (b.status === "cancelled") throw new InvoiceError("cancelled_source");
  if (b.startsAt.getTime() > now.getTime() + 2 * 3600_000) throw new InvoiceError("not_started");
  const pieces = cleanPieces(input.pieces);
  await sql()`
    UPDATE nivex_bookings SET completed_at = coalesce(completed_at, now()), invoice_auto = ${input.auto},
      pieces = ${pieces ? JSON.stringify(pieces) : null}::jsonb
    WHERE id = ${b.id}`;
  const meta: InvoiceMeta = {
    extraMinutes: input.extraMinutes,
    paidOnSite: input.method ? { method: input.method, at: now.toISOString() } : null,
  };
  let inv = await invoiceForSource({ kind: "home", bookingId: b.id });
  if (inv && inv.status === "draft") {
    /* Le brouillon reprend les pièces et le temps de plus : ses lignes se refont. */
    await sql()`UPDATE nivex_invoices SET meta = meta || ${JSON.stringify(meta)}::jsonb WHERE id = ${inv.id}`;
    inv = await refillDraft(inv.id);
  } else if (!inv) {
    inv = await draftFor({ kind: "home", bookingId: b.id }, meta);
  } else if (input.method && inv.status !== "paid") {
    inv = await markPaid(inv.id, input.method, now);
  }
  await logEvent("booking_completed", { ref: b.ref, auto: input.auto });
  if (!input.auto) return { invoice: inv, sent: false };
  if (inv.sentAt) return { invoice: inv, sent: false };
  const r = await sendInvoice(inv.id, now);
  return { invoice: r.invoice, sent: r.ok, error: r.error };
}

/**
 * Les pièces d'une visite d'abonné, inscrites avec « Visite effectuée »
 * (2 décembre 2026). Vides, celles déjà inscrites s'effacent.
 */
export async function setVisitPieces(visitId: string, raw: unknown): Promise<void> {
  await ensureSchema();
  const pieces = cleanPieces(raw);
  await sql()`
    UPDATE nivex_bookings SET pieces = ${pieces ? JSON.stringify(pieces) : null}::jsonb
    WHERE id = ${visitId} AND subscription_id IS NOT NULL`;
}

/**
 * Une séance vient d'être terminée (heures, pièces) : le brouillon qui la
 * porte, s'il y en a un, reprend ses lignes. Une facture émise ne bouge pas.
 */
export async function refreshDraftFor(
  src: { kind: "pro"; sessionId: string } | { kind: "visit"; visitId: string } | { kind: "pickup"; pickupId: string },
): Promise<void> {
  let inv: Invoice | null = null;
  if (src.kind === "pickup") {
    inv = await invoiceForSource(src);
  } else if (src.kind === "pro") {
    inv = await invoiceForSource({ kind: "pro", sessionIds: [src.sessionId] });
  } else {
    const rows = (await sql()`SELECT subscription_id FROM nivex_bookings WHERE id = ${src.visitId}`) as Row[];
    const subId = rows[0]?.subscription_id as string | undefined;
    const full = subId ? await findSubscription(subId) : null;
    const n = full?.view.numbers.get(src.visitId);
    if (full && n) inv = await invoiceForSource({ kind: "subscription", subscriptionId: full.sub.id, cycle: n.cycle });
  }
  if (inv && inv.status === "draft") await refillDraft(inv.id);
}

/** Annuler « Séance terminée » : la facture, elle, reste ce qu'elle est. */
export async function uncompleteBooking(bookingId: string): Promise<void> {
  await ensureSchema();
  await sql()`UPDATE nivex_bookings SET completed_at = NULL WHERE id = ${bookingId}`;
}

export async function setBookingInvoiceAuto(bookingId: string, on: boolean): Promise<void> {
  await ensureSchema();
  await sql()`UPDATE nivex_bookings SET invoice_auto = ${on} WHERE id = ${bookingId} AND subscription_id IS NULL`;
}

export async function setSubscriptionInvoiceAuto(subId: string, on: boolean): Promise<void> {
  await ensureSchema();
  await sql()`UPDATE nivex_subscriptions SET invoice_auto = ${on} WHERE id = ${subId}`;
}

export async function setProInvoicePrefs(clientId: string, auto: boolean, grouping: "session" | "week"): Promise<void> {
  await ensureSchema();
  await sql()`UPDATE nivex_pro_clients SET invoice_auto = ${auto}, invoice_grouping = ${grouping} WHERE id = ${clientId}`;
}

/**
 * « Visite effectuée » d'un abonné : à « oui », la facture du cycle part à sa
 * première visite, puisque c'est là qu'il paie. Une facture déjà envoyée ne
 * repart pas.
 */
export async function autoForVisit(visitId: string, now = new Date()): Promise<AutoResult | null> {
  await ensureSchema();
  const rows = (await sql()`
    SELECT b.subscription_id, s.invoice_auto FROM nivex_bookings b JOIN nivex_subscriptions s ON s.id = b.subscription_id
    WHERE b.id = ${visitId} AND b.done_at IS NOT NULL`) as Row[];
  if (!rows[0] || rows[0].invoice_auto !== true) return null;
  const full = await findSubscription(String(rows[0].subscription_id));
  const n = full?.view.numbers.get(visitId);
  if (!full || !n || n.index !== 1) return null;
  const src: Source = { kind: "subscription", subscriptionId: full.sub.id, cycle: n.cycle };
  const inv = (await invoiceForSource(src)) ?? await draftFor(src);
  if (inv.sentAt || inv.status === "cancelled") return { invoice: inv, sent: false };
  const r = await sendInvoice(inv.id, now);
  return { invoice: r.invoice, sent: r.ok, error: r.error };
}

/**
 * Les heures réelles d'une séance en atelier inscrites : la séance est
 * terminée. À « oui », sa facture part ; regroupée à la semaine, elle part
 * quand toutes les séances de la semaine ont leurs heures, avec celles qui
 * ne sont pas encore facturées.
 */
export async function autoForPro(sessionId: string, now = new Date()): Promise<AutoResult | null> {
  await ensureSchema();
  const s = await findProSession(sessionId);
  if (!s || s.status !== "confirmed" || actualMinutes(s) === null) return null;
  const prefs = ((await sql()`SELECT invoice_auto, invoice_grouping FROM nivex_pro_clients WHERE id = ${s.clientId}`) as Row[])[0];
  if (!prefs || prefs.invoice_auto !== true) return null;
  let ids = [s.id];
  if (prefs.invoice_grouping === "week") {
    const tz = (await getSettings()).timezone;
    const week = weekOf(s.startsAt, tz);
    const inWeek = (await listProSessions(s.clientId))
      .filter((x) => x.status === "confirmed" && weekOf(x.startsAt, tz) === week);
    if (inWeek.some((x) => actualMinutes(x) === null)) return null;
    const taken = new Set((await invoicedProSessions()).keys());
    ids = inWeek.filter((x) => !taken.has(x.id)).map((x) => x.id);
    if (ids.length === 0) return null;
  } else if (await invoiceForSource({ kind: "pro", sessionIds: ids })) {
    return null;
  }
  const inv = await draftFor({ kind: "pro", sessionIds: ids });
  const r = await sendInvoice(inv.id, now);
  return { invoice: r.invoice, sent: r.ok, error: r.error };
}

/** Les séances en atelier déjà sur une facture en cours, et laquelle. */
export async function invoicedProSessions(): Promise<Map<string, string>> {
  await ensureSchema();
  const rows = (await sql()`
    SELECT id, unnest(pro_session_ids) AS sid FROM nivex_invoices WHERE status <> 'cancelled'`) as Row[];
  return new Map(rows.map((r) => [String(r.sid), String(r.id)]));
}

/** « Facturer la semaine » : les séances commencées de la semaine, pas encore facturées. */
export async function draftForProWeek(clientId: string, week: string, now = new Date()): Promise<Invoice> {
  const tz = (await getSettings()).timezone;
  const taken = await invoicedProSessions();
  const ids = (await listProSessions(clientId))
    .filter((x) => x.status === "confirmed" && weekOf(x.startsAt, tz) === week
      && x.startsAt.getTime() <= now.getTime() && !taken.has(x.id))
    .map((x) => x.id);
  if (ids.length === 0) throw new InvoiceError("nothing_to_invoice");
  return draftFor({ kind: "pro", sessionIds: ids });
}

/* ============================ Totaux et export ============================ */

export type InvoiceSummary = {
  year: number;
  /** Factures payées dans l'année civile, et ce qui a été encaissé hors du site. */
  paidYearCents: number;
  outsideCents: number;
  /** Payées dans les douze derniers mois (hors du site compris, pour l'année en cours). */
  paid12Cents: number;
  /** Facturé (émis, non annulé) dans les douze derniers mois. */
  billed12Cents: number;
  unpaidCents: number;
  unpaidCount: number;
};

export function summarize(list: Invoice[], settings: InvoiceSettings, tz: string, now = new Date()): InvoiceSummary {
  const today = dateKey(now, tz);
  const year = Number(today.slice(0, 4));
  const yearAgo = `${year - 1}${today.slice(4)}`;
  const outside = Number(settings.outsidePaid[String(year)] ?? 0);
  let paidYear = 0, paid12 = 0, billed12 = 0, unpaid = 0, unpaidCount = 0;
  for (const i of list) {
    if (i.status === "paid" && i.paidAt) {
      const k = dateKey(i.paidAt, tz);
      if (k.startsWith(String(year))) paidYear += i.totalCents;
      if (k > yearAgo) paid12 += i.totalCents;
    }
    if ((i.status === "issued" || i.status === "sent" || i.status === "paid") && i.issueDate && i.issueDate > yearAgo) {
      billed12 += i.totalCents;
    }
    if (i.status === "issued" || i.status === "sent") { unpaid += i.totalCents; unpaidCount++; }
  }
  return {
    year, paidYearCents: paidYear + outside, outsideCents: outside, paid12Cents: paid12 + outside,
    billed12Cents: billed12 + outside, unpaidCents: unpaid, unpaidCount,
  };
}

export type InvoiceFilter = { kind?: string | null; status?: string | null; month?: string | null };

/** Le mois d'une facture : celui de son émission, ou de sa création pour un brouillon. */
export function invoiceMonth(i: Invoice, tz: string): string {
  return (i.issueDate ?? dateKey(i.createdAt, tz)).slice(0, 7);
}

export function filterInvoices(list: Invoice[], f: InvoiceFilter, tz: string): Invoice[] {
  return list.filter((i) => (!f.kind || i.kind === f.kind) && (!f.status || i.status === f.status)
    && (!f.month || invoiceMonth(i, tz) === f.month));
}

/** L'export CSV : séparateur point-virgule et virgule décimale, comme l'attend un tableur en français. */
export function invoicesCsv(list: Invoice[], tz: string): string {
  const cents = (c: number) => (c / 100).toFixed(2).replace(".", ",");
  const head = ["Numéro", "Statut", "Type", "Émise le", "Échéance", "Client", "Courriel", "Sous-total", "TPS", "TVQ", "Total",
    "Envoyée le", "Payée le", "Mode de paiement", "Mois"];
  const rows = list.map((i) => csvRow([
    i.number ?? "", STATUS_LABELS[i.status], KIND_LABELS[i.kind], i.issueDate, i.dueDate, i.billTo.name, i.billTo.email,
    cents(i.subtotalCents), cents(i.gstCents), cents(i.qstCents), cents(i.totalCents),
    i.sentAt ? dateKey(i.sentAt, tz) : null, i.paidAt ? dateKey(i.paidAt, tz) : null,
    i.paymentMethod ? METHOD_LABELS[i.paymentMethod].fr : null, invoiceMonth(i, tz),
  ]));
  /* Le BOM fait lire les accents à Excel. */
  return `﻿${[csvRow(head), ...rows].join("\r\n")}\r\n`;
}

/** Pour l'aperçu de l'admin : les quantités en clair. */
export function qtyText(l: InvoiceLine, loc: L = "fr"): string {
  if (l.qty === null) return "";
  return l.unit === "h" ? minutesText(l.qty) : new Intl.NumberFormat(loc === "en" ? "en-CA" : "fr-CA").format(l.qty);
}

export type { Settings };
