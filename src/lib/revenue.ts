/**
 * Les revenus par client, en base (27 décembre 2026, demande de l'artisan).
 *
 * Chaque montant se lit là où il vit, à chaque affichage :
 * - une séance à domicile : sa facture si elle en a une (sous-total, taxes,
 *   payée), sinon l'estimation de la réservation et les frais de zone ;
 *   payée par sa facture ou « payé sur place » à « Séance terminée » ;
 * - un abonné : un montant par cycle (`subscriptionCycleEntries`), payé par
 *   « Paiement reçu » ;
 * - une collecte : le montant recalculé sur les pièces reçues, payée avec la
 *   commande ; un abonnement collecte, un montant par mois ;
 * - une séance en atelier : les heures réelles (ou prévues) au tarif de la
 *   séance, payée par sa facture.
 *
 * Seul ce que l'artisan corrige ou ajoute s'écrit ici (`nivex_payments`),
 * et chaque geste se note dans `nivex_payment_log`. Rien de tout cela ne sort
 * de l'admin.
 */
import { z } from "zod";
import { ensureSchema, logEvent, sql } from "./db";
import { getSettings } from "./settings";
import { bookingGroup, groupOfSource, isStoredHeardFrom } from "./attribution";
import { planName as homePlanName } from "./subscriptions";
import { planName as pickupPlanName } from "./pickup-plans";
import { passagesPerCycle } from "./pickup-shared";
import { actualMinutes, amountCents, PRO_RATE_LABELS, type ProRateKind } from "./pro-shared";
import { listPartnerClients, listPartners } from "./partners";
import {
  pickupPlanMonthEntries, revenueCsv, subscriptionCycleEntries, summarizeRevenue, type ClientFacts,
} from "./revenue-calc";
import {
  applyAdjustment, isRevenueMethod, needsCompletion, money, REVENUE_METHODS, REVENUE_SERVICES,
  type Adjustment, type Entry, type PartnerRevenue, type ProvenanceKey, type RevenueCategory, type RevenueData,
  type RevenueMethod, type RevenueService,
} from "./revenue-shared";
import type { PaymentMethod } from "./invoice-shared";
import { cleanCleaning, hasCleaning, quoteCleaning } from "./cleaning-shared";

type Row = Record<string, unknown>;

export class RevenueError extends Error {
  constructor(public code: "not_found" | "invalid" | "source_paid") {
    super(code);
    this.name = "RevenueError";
  }
}

const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
const fromInvoiceMethod = (m: unknown): RevenueMethod | null =>
  m === "cash" || m === "interac" || m === "card" || m === "other" ? (m as PaymentMethod) : null;
const emailKey = (email: string) => `e:${email.trim().toLowerCase()}`;
/** TPS et TVQ du nettoyage d'une commande (29 décembre 2026), quand aucune facture ne les porte. */
const cleaningTax = (raw: unknown): number => {
  const c = raw ? cleanCleaning(raw) : null;
  if (!hasCleaning(c)) return 0;
  const q = quoteCleaning(c);
  return q.gstCents + q.qstCents;
};

function shortDate(d: Date, tz: string): string {
  return new Intl.DateTimeFormat("fr-CA", { timeZone: tz, day: "numeric", month: "short", year: "numeric" }).format(d);
}

function hydrateAdj(r: Row): Adjustment {
  return {
    id: String(r.id),
    sourceKey: (r.source_key as string) ?? null,
    amountCents: r.amount_cents == null ? null : Number(r.amount_cents),
    taxCents: r.tax_cents == null ? null : Number(r.tax_cents),
    tipCents: Number(r.tip_cents ?? 0),
    method: isRevenueMethod(r.method) ? r.method : null,
    status: r.status === "paid" || r.status === "cancelled" ? r.status : null,
    paidOn: r.paid_on ? (r.paid_on instanceof Date ? r.paid_on.toISOString().slice(0, 10) : String(r.paid_on).slice(0, 10)) : null,
    note: (r.note as string) ?? null,
  };
}

/* ============================ La lecture ============================ */

type ClientAcc = ClientFacts & { lastSeen: number; hasHomeSub: boolean; hasPlan: boolean; firstSourceAt: number };

/**
 * Tout l'onglet : les entrées de chaque client, les totaux, les partenaires.
 * Une lecture par table, sans boucle de requêtes.
 */
export async function loadRevenue(now = new Date()): Promise<RevenueData & { tz: string }> {
  await ensureSchema();
  const q = sql();
  const tz = (await getSettings()).timezone;
  const [bookings, subs, invoices, proClients, proSessions, pickups, plans, payments, partners, cleanVisits, links] = await Promise.all([
    q`SELECT id, client_name, client_email, status, starts_at, estimate_cents, travel_fee_cents, completed_at,
             subscription_id, done_at, heard_from, referral, utm_source, referrer, created_at
      FROM nivex_bookings ORDER BY starts_at` as Promise<Row[]>,
    q`SELECT * FROM nivex_subscriptions ORDER BY created_at` as Promise<Row[]>,
    q`SELECT id, booking_id, subscription_id, sub_cycle, pro_session_ids, pickup_id, status, paid_at, payment_method,
             subtotal_cents, gst_cents, qst_cents, meta
      FROM nivex_invoices WHERE status <> 'cancelled'` as Promise<Row[]>,
    q`SELECT id, business, email, rate_kind, rate_cents, created_at FROM nivex_pro_clients` as Promise<Row[]>,
    q`SELECT id, client_id, status, starts_at, ends_at, rate_cents, actual_start, actual_end
      FROM nivex_pro_sessions WHERE status <> 'cancelled' ORDER BY starts_at` as Promise<Row[]>,
    q`SELECT id, ref, status, client_name, client_email, subscription_id, pickup_start, estimate_cents, total_cents, cleaning,
             picked_at, delivered_at, paid_at, payment_method, utm_source, created_at
      FROM nivex_pickups ORDER BY pickup_start` as Promise<Row[]>,
    q`SELECT * FROM nivex_pickup_subscriptions ORDER BY created_at` as Promise<Row[]>,
    q`SELECT * FROM nivex_payments ORDER BY created_at` as Promise<Row[]>,
    listPartners(),
    q`SELECT id, client_name, client_phone, starts_at, cleaning, created_at
      FROM nivex_safety_visits WHERE cleaning IS NOT NULL AND cancelled_at IS NULL AND NOT is_test ORDER BY starts_at` as Promise<Row[]>,
    listPartnerClients(),
  ]);

  const partnerName = new Map(partners.map((p) => [p.id, p.name]));
  const linkOf = new Map(links.map((l) => [l.email, l]));
  const clients = new Map<string, ClientAcc>();
  const touch = (key: string, name: string, email: string | null, at: number): ClientAcc => {
    let c = clients.get(key);
    if (!c) {
      const link = email ? linkOf.get(email.toLowerCase()) : undefined;
      c = {
        key, name, email, category: "particulier", formula: "À la carte", provenance: "direct",
        partnerId: link?.partnerId ?? null, partnerName: link ? partnerName.get(link.partnerId) ?? null : null,
        sessions: [], lastSeen: at, hasHomeSub: false, hasPlan: false, firstSourceAt: Infinity,
      };
      clients.set(key, c);
    }
    if (at >= c.lastSeen && name) { c.name = name; c.lastSeen = at; }
    return c;
  };
  const source = (c: ClientAcc, at: number, group: ProvenanceKey) => {
    if (group !== "direct" && at < c.firstSourceAt) { c.provenance = group; c.firstSourceAt = at; }
  };

  /* Les factures, par source. */
  const invByBooking = new Map<string, Row>();
  const invByCycle = new Map<string, Row>();
  const invByPickup = new Map<string, Row>();
  const invByPro = new Map<string, Row>();
  for (const i of invoices) {
    if (i.booking_id) invByBooking.set(String(i.booking_id), i);
    if (i.subscription_id && i.sub_cycle) invByCycle.set(`${i.subscription_id}:${i.sub_cycle}`, i);
    if (i.pickup_id) invByPickup.set(String(i.pickup_id), i);
    for (const s of (i.pro_session_ids as string[] | null) ?? []) {
      const cur = invByPro.get(String(s));
      if (!cur || i.status === "paid") invByPro.set(String(s), i);
    }
  }

  const entries: Entry[] = [];
  const nowMs = now.getTime();

  /* — Séances à domicile, et les visites d'abonné pour le compte des séances — */
  const visitsBySub = new Map<string, Row[]>();
  for (const b of bookings) {
    const email = String(b.client_email);
    const startsAt = new Date(b.starts_at as string);
    const c = touch(emailKey(email), String(b.client_name), email, new Date(b.created_at as string).getTime());
    const heard = isStoredHeardFrom(b.heard_from) ? b.heard_from : null;
    source(c, new Date(b.created_at as string).getTime(), bookingGroup({
      heardFrom: heard, referral: (b.referral as string) ?? null,
      source: (b.utm_source as string) ?? null, referrer: (b.referrer as string) ?? null,
    }));
    if (b.subscription_id) {
      visitsBySub.set(String(b.subscription_id), [...(visitsBySub.get(String(b.subscription_id)) ?? []), b]);
      if (b.status !== "cancelled" && (b.done_at || startsAt.getTime() <= nowMs)) c.sessions.push(startsAt.toISOString());
      continue;
    }
    if (b.status === "cancelled") continue;
    const happened = Boolean(b.completed_at) || startsAt.getTime() <= nowMs;
    if (happened) c.sessions.push(startsAt.toISOString());
    const inv = invByBooking.get(String(b.id));
    const onSite = (inv?.meta as { paidOnSite?: { method: string; at: string } } | null)?.paidOnSite ?? null;
    const amount = inv ? Number(inv.subtotal_cents) : Number(b.estimate_cents ?? 0) + Number(b.travel_fee_cents ?? 0);
    const paidAt = inv?.status === "paid" ? iso(inv.paid_at) : onSite ? iso(onSite.at) : null;
    entries.push({
      key: `b:${b.id}`, clientKey: c.key, clientName: c.name, service: "seance",
      label: `Séance du ${shortDate(startsAt, tz)}`,
      date: startsAt.toISOString(), paidAt,
      amountCents: amount, taxCents: inv ? Number(inv.gst_cents ?? 0) + Number(inv.qst_cents ?? 0) : 0, tipCents: 0,
      method: inv?.status === "paid" ? fromInvoiceMethod(inv.payment_method) : onSite ? fromInvoiceMethod(onSite.method) : null,
      status: paidAt ? "paid" : happened ? "due" : "planned",
      note: null, manual: false, adjusted: false, sourceAmountCents: amount,
      payVia: paidAt ? "source" : "ledger",
    });
  }

  /* — Abonnés — */
  for (const s of subs) {
    const email = String(s.client_email);
    const c = touch(emailKey(email), String(s.client_name), email, new Date(s.created_at as string).getTime());
    c.hasHomeSub = true;
    const name = homePlanName({ planKey: String(s.plan_key), planName: String(s.plan_name) }, "fr");
    if (s.status !== "ended") c.formula = `Abonnement ${name}`;
    const perCycle = Math.max(1, Number(s.visits_per_cycle));
    const paidCycles = (s.paid_cycles as Record<string, string>) ?? {};
    const paidAmounts = (s.paid_amounts as Record<string, number>) ?? {};
    const full = Number(s.cycle_cents) + Number(s.travel_fee_cents ?? 0) * perCycle;
    const list = (visitsBySub.get(String(s.id)) ?? []).map((v) => ({
      id: String(v.id), startsAt: new Date(v.starts_at as string), cancelled: v.status === "cancelled",
      doneAt: v.done_at ? new Date(v.done_at as string) : null,
    }));
    const cycleEntries = subscriptionCycleEntries({
      subId: String(s.id), clientKey: c.key, clientName: c.name, planName: name, perCycle,
      startCycle: Number(s.start_cycle ?? 1), startDone: Number(s.start_done ?? 0), visits: list,
      amountOfCycle: (cycle) => {
        const p = paidCycles[String(cycle)] ? Number(paidAmounts[String(cycle)]) : NaN;
        return Number.isFinite(p) ? p : full;
      },
      paidCycles,
    }, now);
    for (const e of cycleEntries) {
      const inv = invByCycle.get(`${s.id}:${e.key.split(":")[2]}`);
      if (inv?.status === "paid") e.method = fromInvoiceMethod(inv.payment_method);
      /* Un abonné terminé : ses cycles à venir ne viendront pas. */
      if (s.status === "ended" && e.status === "planned") continue;
      entries.push(e);
    }
  }

  /* — Collectes et abonnements collecte — */
  const passagesByPlan = new Map<string, Row[]>();
  for (const p of pickups) {
    const email = String(p.client_email);
    const c = touch(emailKey(email), String(p.client_name), email, new Date(p.created_at as string).getTime());
    source(c, new Date(p.created_at as string).getTime(), groupOfSource((p.utm_source as string) ?? null));
    if (p.subscription_id) {
      passagesByPlan.set(String(p.subscription_id), [...(passagesByPlan.get(String(p.subscription_id)) ?? []), p]);
      if (p.status !== "cancelled" && p.picked_at) c.sessions.push(new Date(p.pickup_start as string).toISOString());
      continue;
    }
    if (p.status === "cancelled") continue;
    if (c.formula === "À la carte" && !c.hasHomeSub) c.formula = "Collecte à la pièce";
    const start = new Date(p.pickup_start as string);
    if (p.picked_at) c.sessions.push(start.toISOString());
    const inv = invByPickup.get(String(p.id));
    const amount = inv ? Number(inv.subtotal_cents) : Number(p.total_cents ?? p.estimate_cents ?? 0);
    const paidAt = iso(p.paid_at);
    entries.push({
      key: `pk:${p.id}`, clientKey: c.key, clientName: c.name, service: "collecte",
      label: `Collecte ${p.ref} du ${shortDate(start, tz)}`,
      date: start.toISOString(), paidAt,
      amountCents: amount, taxCents: inv ? Number(inv.gst_cents ?? 0) + Number(inv.qst_cents ?? 0) : cleaningTax(p.cleaning), tipCents: 0,
      method: paidAt ? fromInvoiceMethod(p.payment_method) : null,
      status: paidAt ? "paid" : p.delivered_at ? "due" : "planned",
      note: null, manual: false, adjusted: false, sourceAmountCents: amount,
      payVia: paidAt ? "source" : "ledger",
    });
  }
  for (const s of plans) {
    const email = String(s.client_email);
    const c = touch(emailKey(email), String(s.client_name), email, new Date(s.created_at as string).getTime());
    source(c, new Date(s.created_at as string).getTime(), groupOfSource((s.utm_source as string) ?? null));
    c.hasPlan = true;
    const plan = (s.plan ?? {}) as { fr?: string; en?: string; everyWeeks?: number };
    const name = pickupPlanName({ fr: plan.fr ?? String(s.plan_key), en: plan.en ?? String(s.plan_key) }, "fr");
    if (s.status !== "ended") c.formula = name;
    const months = pickupPlanMonthEntries({
      subId: String(s.id), clientKey: c.key, clientName: c.name, planName: name,
      perCycle: passagesPerCycle({ everyWeeks: Number(plan.everyWeeks) === 2 ? 2 : 1 }),
      cycleCents: Number(s.cycle_cents ?? 0),
      passages: (passagesByPlan.get(String(s.id)) ?? []).map((p) => ({
        startsAt: new Date(p.pickup_start as string), status: String(p.status), pickedAt: p.picked_at ? new Date(p.picked_at as string) : null,
      })),
      paidCycles: Array.isArray(s.paid_cycles) ? (s.paid_cycles as unknown[]).map(Number).filter(Number.isFinite) : [],
    }, now);
    for (const e of months) if (!(s.status === "ended" && e.status === "planned")) entries.push(e);
  }

  /* — Entreprises — */
  const proById = new Map<string, ClientAcc>();
  for (const p of proClients) {
    const kind = (["ponctuel", "contrat", "autre"].includes(String(p.rate_kind)) ? p.rate_kind : "autre") as ProRateKind;
    const c = touch(`pro:${p.id}`, String(p.business), (p.email as string) || null, new Date(p.created_at as string).getTime());
    c.category = "entreprise";
    c.formula = `${PRO_RATE_LABELS[kind]} · ${money(Number(p.rate_cents))}/h`;
    proById.set(String(p.id), c);
  }
  for (const s of proSessions) {
    const c = proById.get(String(s.client_id));
    if (!c) continue;
    const startsAt = new Date(s.starts_at as string);
    const planned = Math.round((new Date(s.ends_at as string).getTime() - startsAt.getTime()) / 60_000);
    const real = actualMinutes({
      actualStart: s.actual_start ? new Date(s.actual_start as string) : null,
      actualEnd: s.actual_end ? new Date(s.actual_end as string) : null,
    });
    const happened = startsAt.getTime() <= nowMs;
    if (happened) c.sessions.push(startsAt.toISOString());
    const amount = amountCents(real ?? planned, Number(s.rate_cents));
    const inv = invByPro.get(String(s.id));
    const paidAt = inv?.status === "paid" ? iso(inv.paid_at) : null;
    entries.push({
      key: `pro:${s.id}`, clientKey: c.key, clientName: c.name, service: "entreprise",
      label: `Séance en atelier du ${shortDate(startsAt, tz)}${real == null && happened ? " (heures prévues)" : ""}`,
      date: startsAt.toISOString(), paidAt,
      amountCents: amount, taxCents: 0, tipCents: 0,
      method: paidAt ? fromInvoiceMethod(inv!.payment_method) : null,
      status: paidAt ? "paid" : happened ? "due" : "planned",
      note: null, manual: false, adjusted: false, sourceAmountCents: amount,
      payVia: paidAt ? "source" : "ledger",
    });
  }

  /* — Le nettoyage des visites ajoutées à la main (29 décembre 2026) : un client
     sans courriel, retrouvé par son nom ; à encaisser une fois la visite passée. — */
  for (const v of cleanVisits) {
    const c0 = cleanCleaning(v.cleaning);
    if (!hasCleaning(c0)) continue;
    const name = String(v.client_name ?? "Client").trim() || "Client";
    const c = touch(`n:${name.toLowerCase()}`, name, null, new Date(v.created_at as string).getTime());
    const start = new Date(v.starts_at as string);
    if (start.getTime() <= now.getTime()) c.sessions.push(start.toISOString());
    const qv = quoteCleaning(c0);
    entries.push({
      key: `cl:${v.id}`, clientKey: c.key, clientName: c.name, service: "nettoyage",
      label: `Nettoyage du ${shortDate(start, tz)}`,
      date: start.toISOString(), paidAt: null,
      amountCents: qv.subtotalCents, taxCents: qv.gstCents + qv.qstCents, tipCents: 0, method: null,
      status: start.getTime() <= now.getTime() ? "due" : "planned",
      note: null, manual: false, adjusted: false, sourceAmountCents: qv.subtotalCents, payVia: "ledger",
    });
  }

  /* — Corrections et paiements ajoutés — */
  const adjustments = new Map<string, Adjustment>();
  for (const r of payments) {
    const a = hydrateAdj(r);
    if (a.sourceKey) { adjustments.set(a.sourceKey, a); continue; }
    const email = (r.client_email as string) || null;
    const key = (r.client_key as string) || (email ? emailKey(email) : `n:${String(r.client_name ?? "").trim().toLowerCase()}`);
    const c = touch(key, String(r.client_name ?? "Client"), email, new Date(r.created_at as string).getTime());
    if ((r.category === "entreprise" || r.category === "abonne") && c.category === "particulier") c.category = r.category as RevenueCategory;
    const service = (REVENUE_SERVICES as readonly string[]).includes(String(r.service)) ? (r.service as RevenueService) : "autre";
    const amount = Number(r.amount_cents ?? 0);
    const day = a.paidOn ?? new Date(r.created_at as string).toISOString().slice(0, 10);
    entries.push({
      key: `m:${a.id}`, clientKey: c.key, clientName: c.name, service,
      label: a.note || "Paiement ajouté",
      date: `${day}T17:00:00.000Z`, paidAt: a.status === "cancelled" ? null : `${day}T17:00:00.000Z`,
      amountCents: amount, taxCents: a.taxCents ?? 0, tipCents: a.tipCents, method: a.method,
      status: a.status === "cancelled" ? "cancelled" : "paid",
      note: a.note, manual: true, adjusted: false, sourceAmountCents: amount, payVia: "ledger",
    });
  }
  const final = entries.map((e) => (e.manual ? e : applyAdjustment(e, adjustments.get(e.key))));

  /* — Les clients — */
  const withEntries = new Set(final.map((e) => e.clientKey));
  const facts: ClientFacts[] = [...clients.values()].map((c) => {
    if (c.category !== "entreprise" && (c.hasHomeSub || c.hasPlan)) c.category = "abonne";
    if (c.partnerId) c.provenance = "partenaire";
    const { lastSeen: _l, hasHomeSub: _h, hasPlan: _p, firstSourceAt: _f, ...rest } = c;
    void _l; void _h; void _p; void _f;
    return rest;
  }).filter((c) => withEntries.has(c.key) || c.sessions.length > 0);
  const { totals, rows } = summarizeRevenue(final, facts, tz, now);

  /* — Les partenaires — */
  const byEmail = new Map(rows.filter((r) => r.email).map((r) => [r.email!.toLowerCase(), r]));
  const partnerRows: PartnerRevenue[] = partners.map((p) => {
    const mine = links.filter((l) => l.partnerId === p.id);
    const collected = mine.reduce((s, l) => s + (byEmail.get(l.email)?.totalCents ?? 0), 0);
    const due = mine.filter((l) => l.bonus.status === "due").reduce((s, l) => s + l.bonus.cents, 0);
    const paid = mine.filter((l) => l.bonus.status === "paid").reduce((s, l) => s + l.bonus.cents, 0);
    return { partnerId: p.id, name: p.name, clients: mine.length, collectedCents: collected, bonusDueCents: due, bonusPaidCents: paid, netCents: collected - due - paid };
  });

  const monthKey = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  const allDates = final.map((e) => e.date).sort();
  return {
    tz,
    today: monthKey,
    month: monthKey.slice(0, 7),
    year: monthKey.slice(0, 4),
    since: allDates[0] ?? null,
    totals,
    clients: rows.sort((a, b) => b.totalCents - a.totalCents),
    entries: final.sort((a, b) => b.date.localeCompare(a.date)),
    partners: partnerRows,
    partnerChoices: partners.filter((p) => p.active).map((p) => ({ id: p.id, name: p.name })),
  };
}

/** Les séances passées sans paiement, ou sans montant : la liste « À compléter ». */
export function toComplete(entries: Entry[], now = new Date()): Entry[] {
  return entries.filter((e) => needsCompletion(e, now)).sort((a, b) => a.date.localeCompare(b.date));
}

export async function revenueMonthCsv(month: string, now = new Date()): Promise<string> {
  const data = await loadRevenue(now);
  const clients = new Map(data.clients.map((c) => [c.key, { name: c.name, category: c.category }]));
  return revenueCsv(data.entries, clients, month, data.tz);
}

/* ============================ Les gestes ============================ */

const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const Cents = z.number().int().min(0).max(10_000_000);
const Method = z.enum(REVENUE_METHODS);
const Note = z.string().trim().max(300).nullable().optional();
const EntryKey = z.string().regex(/^(b|pk|pro|cl):[0-9a-f-]{36}$|^(sub|pps):[0-9a-f-]{36}:\d{1,3}$/);

export const AdjustInput = z.object({
  key: EntryKey,
  amountCents: Cents.nullable(),
  taxCents: Cents.nullable(),
  tipCents: Cents,
  method: Method.nullable(),
  paidOn: Day.nullable(),
  note: Note,
});

export const PaidInput = z.object({
  key: EntryKey,
  paid: z.boolean(),
  paidOn: Day.nullable().optional(),
  method: Method.nullable().optional(),
});

export const PaymentInput = z.object({
  clientKey: z.string().max(200).nullable(),
  clientName: z.string().trim().min(1).max(160),
  clientEmail: z.string().trim().toLowerCase().email().max(200).nullable().optional(),
  category: z.enum(["particulier", "abonne", "entreprise"]),
  service: z.enum(REVENUE_SERVICES),
  amountCents: Cents,
  taxCents: Cents.nullable().optional(),
  tipCents: Cents.default(0),
  method: Method,
  paidOn: Day,
  note: Note,
});

async function writeLog(paymentId: string | null, key: string, action: string, before: unknown, after: unknown) {
  await sql()`
    INSERT INTO nivex_payment_log (payment_id, entry_key, action, before, after)
    VALUES (${paymentId}, ${key}, ${action}, ${before == null ? null : JSON.stringify(before)}::jsonb,
            ${after == null ? null : JSON.stringify(after)}::jsonb)`;
}

const snap = (r: Row | undefined) => r ? {
  amountCents: r.amount_cents ?? null, taxCents: r.tax_cents ?? null, tipCents: r.tip_cents ?? 0, method: r.method ?? null,
  status: r.status ?? null, paidOn: r.paid_on ? String(r.paid_on instanceof Date ? r.paid_on.toISOString() : r.paid_on).slice(0, 10) : null,
  note: r.note ?? null, clientName: r.client_name ?? null, service: r.service ?? null,
} : null;

async function adjustmentRow(key: string): Promise<Row | undefined> {
  return ((await sql()`SELECT * FROM nivex_payments WHERE source_key = ${key}`) as Row[])[0];
}

/** Corriger une entrée : montant, taxes, pourboire, mode, date du paiement, note. */
export async function saveAdjustment(raw: z.input<typeof AdjustInput>): Promise<void> {
  const i = AdjustInput.parse(raw);
  await ensureSchema();
  const before = await adjustmentRow(i.key);
  const rows = (await sql()`
    INSERT INTO nivex_payments (source_key, amount_cents, tax_cents, tip_cents, method, paid_on, note)
    VALUES (${i.key}, ${i.amountCents}, ${i.taxCents}, ${i.tipCents}, ${i.method}, ${i.paidOn}::date, ${i.note ?? null})
    ON CONFLICT (source_key) WHERE source_key IS NOT NULL DO UPDATE SET
      amount_cents = EXCLUDED.amount_cents, tax_cents = EXCLUDED.tax_cents, tip_cents = EXCLUDED.tip_cents,
      method = EXCLUDED.method, paid_on = EXCLUDED.paid_on, note = EXCLUDED.note, updated_at = now()
    RETURNING *`) as Row[];
  await writeLog(String(rows[0].id), i.key, before ? "update" : "create", snap(before), snap(rows[0]));
  await logEvent("revenue_adjusted", { kind: i.key.split(":")[0] });
}

/** « Retirer » une entrée (offerte, jamais payée) ou la remettre. */
export async function setEntryCancelled(key: string, cancelled: boolean): Promise<void> {
  EntryKey.parse(key);
  await ensureSchema();
  const before = await adjustmentRow(key);
  const rows = (await sql()`
    INSERT INTO nivex_payments (source_key, status) VALUES (${key}, ${cancelled ? "cancelled" : null})
    ON CONFLICT (source_key) WHERE source_key IS NOT NULL DO UPDATE SET
      status = CASE WHEN ${cancelled} THEN 'cancelled'
                    WHEN nivex_payments.status = 'cancelled' THEN NULL ELSE nivex_payments.status END,
      updated_at = now()
    RETURNING *`) as Row[];
  await writeLog(String(rows[0].id), key, cancelled ? "cancel" : "restore", snap(before), snap(rows[0]));
}

/**
 * « Payé » coché ou décoché. Un cycle d'abonné passe par « Paiement reçu »
 * (l'onglet Abonnés et sa facture le voient aussitôt), un mois d'abonnement
 * collecte par le sien ; une séance, une collecte ou une séance en atelier
 * sans paiement connu se note ici. Une entrée payée par sa facture ou sa
 * commande se décoche dans l'onglet Factures ou Collectes.
 */
export async function setEntryPaid(raw: z.input<typeof PaidInput>, now = new Date()): Promise<void> {
  const i = PaidInput.parse(raw);
  await ensureSchema();
  const [kind, id, cycle] = i.key.split(":");
  const before = await adjustmentRow(i.key);
  if (kind === "sub") {
    const { setPaid } = await import("./subscriptions");
    const { syncCyclePaid } = await import("./invoices");
    await setPaid(id, Number(cycle), i.paid);
    await syncCyclePaid(id, Number(cycle), i.paid);
    if (i.paid && i.paidOn) {
      await sql()`UPDATE nivex_subscriptions
        SET paid_cycles = paid_cycles || jsonb_build_object(${cycle}::text, ${`${i.paidOn}T17:00:00.000Z`}::text)
        WHERE id = ${id}`;
    }
  } else if (kind === "pps") {
    const { setPlanCyclePaid } = await import("./pickup-plans");
    await setPlanCyclePaid({ id, cycle: Number(cycle), paid: i.paid });
  } else if (!i.paid) {
    const e = (await loadRevenue(now)).entries.find((x) => x.key === i.key);
    if (!e) throw new RevenueError("not_found");
    if (e.status === "paid" && e.payVia === "source" && before?.status !== "paid") throw new RevenueError("source_paid");
  }
  const status = kind === "sub" || kind === "pps" ? (before?.status === "cancelled" ? null : before?.status ?? null) : (i.paid ? "paid" : null);
  const rows = (await sql()`
    INSERT INTO nivex_payments (source_key, status, paid_on, method)
    VALUES (${i.key}, ${status}, ${i.paid && kind !== "sub" && kind !== "pps" ? i.paidOn ?? null : null}::date, ${i.method ?? null})
    ON CONFLICT (source_key) WHERE source_key IS NOT NULL DO UPDATE SET
      status = EXCLUDED.status,
      paid_on = CASE WHEN ${i.paid} THEN coalesce(EXCLUDED.paid_on, nivex_payments.paid_on) ELSE NULL END,
      method = coalesce(EXCLUDED.method, nivex_payments.method),
      updated_at = now()
    RETURNING *`) as Row[];
  await writeLog(String(rows[0].id), i.key, i.paid ? "paid" : "unpaid", snap(before), snap(rows[0]));
  await logEvent("revenue_paid", { kind, paid: i.paid });
}

/** Retirer une correction : l'entrée reprend ce que dit sa source. */
export async function resetAdjustment(key: string): Promise<void> {
  EntryKey.parse(key);
  await ensureSchema();
  const before = await adjustmentRow(key);
  if (!before) return;
  await sql()`DELETE FROM nivex_payments WHERE id = ${before.id as string}`;
  await writeLog(String(before.id), key, "reset", snap(before), null);
}

/** « Ajouter un paiement » : ce que le site ne sait pas (Square, Interac, comptant). */
export async function addPayment(raw: z.input<typeof PaymentInput>): Promise<string> {
  const i = PaymentInput.parse(raw);
  await ensureSchema();
  const clientKey = i.clientKey || (i.clientEmail ? emailKey(i.clientEmail) : `n:${i.clientName.toLowerCase()}`);
  const rows = (await sql()`
    INSERT INTO nivex_payments (client_key, client_name, client_email, category, service, amount_cents, tax_cents, tip_cents, method, status, paid_on, note)
    VALUES (${clientKey}, ${i.clientName}, ${i.clientEmail ?? null}, ${i.category}, ${i.service}, ${i.amountCents},
            ${i.taxCents ?? null}, ${i.tipCents}, ${i.method}, 'paid', ${i.paidOn}::date, ${i.note ?? null})
    RETURNING *`) as Row[];
  const id = String(rows[0].id);
  await writeLog(id, `m:${id}`, "create", null, snap(rows[0]));
  await logEvent("revenue_payment_added", { service: i.service });
  return id;
}

/** Modifier un paiement ajouté. */
export async function updatePayment(id: string, raw: z.input<typeof PaymentInput>): Promise<void> {
  const i = PaymentInput.parse(raw);
  await ensureSchema();
  const before = ((await sql()`SELECT * FROM nivex_payments WHERE id = ${id} AND source_key IS NULL`) as Row[])[0];
  if (!before) throw new RevenueError("not_found");
  const rows = (await sql()`
    UPDATE nivex_payments SET client_name = ${i.clientName}, client_email = ${i.clientEmail ?? null},
      category = CASE WHEN ${i.clientKey}::text IS NULL THEN ${i.category} ELSE category END,
      service = ${i.service}, amount_cents = ${i.amountCents}, tax_cents = ${i.taxCents ?? null}, tip_cents = ${i.tipCents},
      method = ${i.method}, paid_on = ${i.paidOn}::date, note = ${i.note ?? null}, updated_at = now()
    WHERE id = ${id} RETURNING *`) as Row[];
  await writeLog(id, `m:${id}`, "update", snap(before), snap(rows[0]));
}

/** Annuler un paiement ajouté (il reste au journal), ou le rétablir. */
export async function cancelPayment(id: string, cancelled: boolean): Promise<void> {
  await ensureSchema();
  const before = ((await sql()`SELECT * FROM nivex_payments WHERE id = ${id} AND source_key IS NULL`) as Row[])[0];
  if (!before) throw new RevenueError("not_found");
  const rows = (await sql()`
    UPDATE nivex_payments SET status = ${cancelled ? "cancelled" : "paid"}, updated_at = now() WHERE id = ${id} RETURNING *`) as Row[];
  await writeLog(id, `m:${id}`, cancelled ? "cancel" : "restore", snap(before), snap(rows[0]));
}

export type LogLine = { at: string; action: string; before: unknown; after: unknown };

/** Le journal d'une entrée, du plus récent au plus ancien. */
export async function paymentLog(key: string): Promise<LogLine[]> {
  await ensureSchema();
  const rows = (await sql()`
    SELECT at, action, before, after FROM nivex_payment_log WHERE entry_key = ${key} ORDER BY at DESC, id DESC LIMIT 100`) as Row[];
  return rows.map((r) => ({ at: new Date(r.at as string).toISOString(), action: String(r.action), before: r.before ?? null, after: r.after ?? null }));
}

/** Le journal de tout l'onglet : les cinquante derniers gestes. */
export async function recentLog(): Promise<(LogLine & { key: string })[]> {
  await ensureSchema();
  const rows = (await sql()`
    SELECT at, entry_key, action, before, after FROM nivex_payment_log ORDER BY at DESC, id DESC LIMIT 50`) as Row[];
  return rows.map((r) => ({ key: String(r.entry_key), at: new Date(r.at as string).toISOString(), action: String(r.action), before: r.before ?? null, after: r.after ?? null }));
}

