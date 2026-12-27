/**
 * Le calcul des revenus par client, en fonctions pures : les cycles d'un
 * abonné, les mois d'un abonnement collecte, les totaux, l'export CSV.
 * Les tests le prennent tel quel (tests/revenue.test.mjs) ; lib/revenue.ts
 * lui donne les lignes lues en base.
 */
import { numberVisits, startOffset, type VisitLite } from "./cycles";
import { csvRow } from "./invoice-shared";
import { passageRanks } from "./pickup-shared";
import {
  CATEGORY_LABELS, METHOD_LABELS_FR, SERVICE_LABELS, monthOf, netCents,
  type ClientRow, type Entry, type ProvenanceKey, type RevenueCategory, type RevenueTotals,
} from "./revenue-shared";

/* ============================ Abonnés ============================ */

export type CycleFacts = {
  subId: string;
  clientKey: string;
  clientName: string;
  planName: string;
  perCycle: number;
  startCycle: number;
  startDone: number;
  visits: VisitLite[];
  /** Le montant de chaque cycle : celui encaissé s'il a été noté, sinon le prix garanti de l'abonné, frais compris. */
  amountOfCycle: (cycle: number) => number;
  /** « Paiement reçu » de l'onglet Abonnés : la date, par cycle. */
  paidCycles: Record<string, string>;
};

/**
 * Un cycle d'abonné = une entrée, une seule fois. Le cycle se compte sur les
 * visites maintenues (`numberVisits`) : une visite annulée sort du compte, et
 * le cycle se prolonge jusqu'à la visite suivante, sans jamais créer un cycle
 * de plus. Son montant devient « à encaisser » à sa première visite (l'heure
 * venue, ou faite), « prévu » avant ; « Paiement reçu » le fait entrer dans
 * le total, à la date du paiement. Un cycle payé avant la première visite
 * enregistrée (un abonné repris en cours de route) garde son paiement.
 */
export function subscriptionCycleEntries(f: CycleFacts, now = new Date()): Entry[] {
  const numbers = numberVisits(f.visits, f.perCycle, startOffset(f.perCycle, f.startCycle, f.startDone));
  const byCycle = new Map<number, VisitLite[]>();
  for (const v of f.visits) {
    const n = numbers.get(v.id);
    if (!n) continue;
    byCycle.set(n.cycle, [...(byCycle.get(n.cycle) ?? []), v]);
  }
  const cycles = new Set<number>([...byCycle.keys()]);
  for (const k of Object.keys(f.paidCycles)) if (Number(k) >= 1) cycles.add(Number(k));

  return [...cycles].sort((a, b) => a - b).map((cycle) => {
    const list = (byCycle.get(cycle) ?? []).sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
    const first = list[0] ?? null;
    const paidAt = f.paidCycles[String(cycle)] ?? null;
    const started = list.some((v) => v.doneAt) || (first != null && first.startsAt.getTime() <= now.getTime());
    const date = first?.startsAt.toISOString() ?? paidAt ?? now.toISOString();
    const amount = f.amountOfCycle(cycle);
    return {
      key: `sub:${f.subId}:${cycle}`,
      clientKey: f.clientKey, clientName: f.clientName,
      service: "abonnement",
      label: `Abonnement ${f.planName} · cycle ${cycle}`,
      date,
      paidAt: paidAt ? new Date(paidAt).toISOString() : null,
      amountCents: amount, taxCents: 0, tipCents: 0, method: null,
      status: paidAt ? "paid" : started ? "due" : "planned",
      note: null, manual: false, adjusted: false, sourceAmountCents: amount,
      payVia: "cycle",
    } satisfies Entry;
  });
}

/* ============================ Abonnements collecte ============================ */

export type PlanMonthFacts = {
  subId: string;
  clientKey: string;
  clientName: string;
  planName: string;
  perCycle: number;
  cycleCents: number;
  passages: { startsAt: Date; status: string; pickedAt: Date | null }[];
  paidCycles: number[];
};

/**
 * Un mois d'abonnement collecte = une entrée. Un passage annulé ne compte
 * pas (`passageRanks`), le mois se prolonge. « Paiement reçu » ne garde pas
 * de date : le mois payé se lit encaissé à son premier passage.
 */
export function pickupPlanMonthEntries(f: PlanMonthFacts, now = new Date()): Entry[] {
  const sorted = [...f.passages].sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  const ranks = passageRanks(sorted.map((p) => p.status), f.perCycle);
  const months = new Map<number, { first: Date; started: boolean }>();
  sorted.forEach((p, i) => {
    const r = ranks[i];
    if (!r) return;
    const cur = months.get(r.cycle);
    const started = Boolean(p.pickedAt) || p.startsAt.getTime() <= now.getTime();
    if (!cur) months.set(r.cycle, { first: p.startsAt, started });
    else cur.started ||= started;
  });
  for (const c of f.paidCycles) if (!months.has(c) && c >= 1) months.set(c, { first: now, started: true });
  return [...months.entries()].sort((a, b) => a[0] - b[0]).map(([cycle, m]) => {
    const paid = f.paidCycles.includes(cycle);
    return {
      key: `pps:${f.subId}:${cycle}`,
      clientKey: f.clientKey, clientName: f.clientName,
      service: "abonnement-collecte",
      label: `${f.planName} · mois ${cycle}`,
      date: m.first.toISOString(),
      paidAt: paid ? m.first.toISOString() : null,
      amountCents: f.cycleCents, taxCents: 0, tipCents: 0, method: null,
      status: paid ? "paid" : m.started ? "due" : "planned",
      note: null, manual: false, adjusted: false, sourceAmountCents: f.cycleCents,
      payVia: "plan-month",
    } satisfies Entry;
  });
}

/* ============================ Les totaux ============================ */

export type ClientFacts = {
  key: string;
  name: string;
  email: string | null;
  category: RevenueCategory;
  formula: string;
  provenance: ProvenanceKey;
  partnerId: string | null;
  partnerName: string | null;
  /** Les séances qui ont eu lieu (ISO) : visites, séances, collectes ramassées. */
  sessions: string[];
};

/** Le nombre de mois civils de `from` à `to`, les deux compris. */
export function monthsSpan(from: string, to: string): number {
  const [fy, fm] = from.split("-").map(Number);
  const [ty, tm] = to.split("-").map(Number);
  return Math.max(1, (ty - fy) * 12 + (tm - fm) + 1);
}

/**
 * Les totaux de l'onglet et une ligne par client. Le total, c'est l'encaissé
 * seulement (`paid`) ; « À venir », le prévu et l'à encaisser ; une entrée
 * retirée ne compte nulle part ; le pourboire, toujours à part.
 */
export function summarizeRevenue(entries: Entry[], clients: ClientFacts[], tz: string, now = new Date()): { totals: RevenueTotals; rows: ClientRow[] } {
  const month = monthOf(now.toISOString(), tz);
  const year = month.slice(0, 4);
  const byClient = new Map<string, Entry[]>();
  for (const e of entries) byClient.set(e.clientKey, [...(byClient.get(e.clientKey) ?? []), e]);

  const rows: ClientRow[] = clients.map((c) => {
    const list = byClient.get(c.key) ?? [];
    const paid = list.filter((e) => e.status === "paid" && e.paidAt);
    const sum = (xs: Entry[]) => xs.reduce((s, e) => s + e.amountCents, 0);
    const sessions = [...c.sessions].sort();
    const firstAt = sessions[0] ?? paid.map((e) => e.paidAt!).sort()[0] ?? null;
    const lastAt = sessions[sessions.length - 1] ?? paid.map((e) => e.paidAt!).sort().at(-1) ?? null;
    const total = sum(paid);
    return {
      key: c.key, name: c.name, email: c.email, category: c.category, formula: c.formula,
      provenance: c.provenance, partnerId: c.partnerId, partnerName: c.partnerName,
      totalCents: total,
      monthCents: sum(paid.filter((e) => monthOf(e.paidAt!, tz) === month)),
      yearCents: sum(paid.filter((e) => monthOf(e.paidAt!, tz).startsWith(year))),
      tipsCents: paid.reduce((s, e) => s + e.tipCents, 0),
      upcomingCents: sum(list.filter((e) => e.status === "due" || e.status === "planned")),
      sessions: sessions.length,
      firstAt, lastAt,
      avgPerMonthCents: firstAt ? Math.round(total / monthsSpan(monthOf(firstAt, tz), month)) : 0,
    };
  });

  const paid = entries.filter((e) => e.status === "paid" && e.paidAt);
  const sum = (xs: Entry[]) => xs.reduce((s, e) => s + e.amountCents, 0);
  const catOf = new Map(clients.map((c) => [c.key, c]));
  const byCategory: Record<RevenueCategory, number> = { particulier: 0, abonne: 0, entreprise: 0 };
  let partnerCents = 0;
  const prov = new Map<ProvenanceKey, { cents: number; clients: Set<string> }>();
  for (const e of paid) {
    const c = catOf.get(e.clientKey);
    byCategory[c?.category ?? "particulier"] += e.amountCents;
    if (c?.partnerId) partnerCents += e.amountCents;
    const k = c?.provenance ?? "direct";
    const cur = prov.get(k) ?? { cents: 0, clients: new Set<string>() };
    cur.cents += e.amountCents;
    cur.clients.add(e.clientKey);
    prov.set(k, cur);
  }
  return {
    rows,
    totals: {
      allCents: sum(paid),
      monthCents: sum(paid.filter((e) => monthOf(e.paidAt!, tz) === month)),
      yearCents: sum(paid.filter((e) => monthOf(e.paidAt!, tz).startsWith(year))),
      tipsCents: paid.reduce((s, e) => s + e.tipCents, 0),
      upcomingCents: sum(entries.filter((e) => e.status === "due" || e.status === "planned")),
      dueCents: sum(entries.filter((e) => e.status === "due")),
      netCents: paid.reduce((s, e) => s + netCents(e.amountCents, e.method), 0),
      byCategory, partnerCents,
      byProvenance: [...prov.entries()].map(([key, v]) => ({ key, cents: v.cents, clients: v.clients.size }))
        .sort((a, b) => b.cents - a.cents),
    },
  };
}

/* ============================ L'export ============================ */

/**
 * L'export d'un mois (AAAA-MM) : chaque paiement encaissé ce mois-là.
 * Point-virgule et virgule décimale, comme les factures ; jamais de formule.
 */
export function revenueCsv(entries: Entry[], clients: Map<string, { name: string; category: RevenueCategory }>, month: string, tz: string): string {
  const cents = (c: number) => (c / 100).toFixed(2).replace(".", ",");
  const day = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
  const head = ["Date", "Client", "Catégorie", "Service", "Détail", "Montant", "Taxes", "Pourboire", "Mode de paiement", "Net", "Note"];
  const rows = entries
    .filter((e) => e.status === "paid" && e.paidAt && monthOf(e.paidAt, tz) === month)
    .sort((a, b) => a.paidAt!.localeCompare(b.paidAt!))
    .map((e) => {
      const c = clients.get(e.clientKey);
      return csvRow([
        day(e.paidAt!), c?.name ?? e.clientName, CATEGORY_LABELS[c?.category ?? "particulier"], SERVICE_LABELS[e.service], e.label,
        cents(e.amountCents), cents(e.taxCents), cents(e.tipCents), e.method ? METHOD_LABELS_FR[e.method] : null,
        cents(netCents(e.amountCents, e.method)), e.note,
      ]);
    });
  return `﻿${[csvRow(head), ...rows].join("\r\n")}\r\n`;
}
