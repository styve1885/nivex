/**
 * Tests des revenus par client : le calcul des cycles d'abonné (un cycle
 * compté une seule fois, prolongé par une visite annulée, « à encaisser » à
 * sa première visite, encaissé à « Paiement reçu »), les mois d'abonnement
 * collecte, les corrections de l'artisan (montant, pourboire, Square, retiré),
 * les totaux, la provenance, l'export CSV, et ce qui ne sort pas de l'admin.
 * Exécution : npx tsx tests/revenue.test.mjs
 *
 * Ce qui n'est pas vérifiable ici : la lecture en base (lib/revenue.ts). Le
 * banc la rejoue sur PostgreSQL : tools/local/scenario-revenus.mjs.
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const { subscriptionCycleEntries, pickupPlanMonthEntries, summarizeRevenue, revenueCsv, monthsSpan } = await import("../src/lib/revenue-calc.ts");
const { applyAdjustment, netCents, squareFeeCents, monthlyHistory, monthOf, needsCompletion, dayIso } = await import("../src/lib/revenue-shared.ts");
const { fromWall, toWall } = await import("../src/lib/time.ts");

const TZ = "America/Toronto";
const at = (y, m, d, h = 10) => fromWall({ year: y, month: m, day: d, hour: h, minute: 0 }, TZ);
let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log(`  ✓ ${name}`); };

/** Le même jour de la semaine, n semaines plus tard, à la même heure de Montréal (heure d'hiver comprise). */
function plusWeeks(d, n) {
  const w = toWall(d, TZ);
  const u = new Date(Date.UTC(w.year, w.month - 1, w.day + 7 * n));
  return fromWall({ year: u.getUTCFullYear(), month: u.getUTCMonth() + 1, day: u.getUTCDate(), hour: w.hour, minute: w.minute }, TZ);
}

/** Des visites chaque semaine à partir d'une date. */
function weekly(first, n, opts = {}) {
  return Array.from({ length: n }, (_, i) => ({
    id: `v${i + 1}`,
    startsAt: plusWeeks(first, i),
    cancelled: (opts.cancelled ?? []).includes(i + 1),
    doneAt: (opts.done ?? []).includes(i + 1) ? new Date(plusWeeks(first, i).getTime() + 3 * 3600_000) : null,
  }));
}

const base = (over = {}) => ({
  subId: "11111111-1111-1111-1111-111111111111", clientKey: "e:test@example.com", clientName: "Cliente Test",
  planName: "VIP", perCycle: 4, startCycle: 1, startDone: 0, visits: [],
  amountOfCycle: () => 40000, paidCycles: {}, ...over,
});

console.log("Cycles d'abonné");

test("VIP : 4 visites par cycle, un montant par cycle, jamais deux fois", () => {
  const visits = weekly(at(2026, 10, 6), 8, { done: [1, 2, 3, 4, 5] });
  const out = subscriptionCycleEntries(base({ visits, paidCycles: { 1: at(2026, 10, 6).toISOString() } }), at(2026, 11, 4));
  assert.equal(out.length, 2);
  assert.deepEqual(out.map((e) => e.key), [
    "sub:11111111-1111-1111-1111-111111111111:1", "sub:11111111-1111-1111-1111-111111111111:2",
  ]);
  assert.equal(out[0].status, "paid");
  assert.equal(out[0].amountCents, 40000);
  assert.equal(out[0].label, "Abonnement VIP · cycle 1");
  /* Le cycle 2 a commencé (sa première visite, le 3 novembre, est faite) : à encaisser. */
  assert.equal(out[1].status, "due");
  assert.equal(out[1].date, at(2026, 11, 3).toISOString());
  assert.equal(out[1].payVia, "cycle");
});

test("Une visite annulée prolonge le cycle sans en créer un de plus", () => {
  /* 9 visites posées, la 3e annulée : 8 maintenues, donc toujours 2 cycles. */
  const visits = weekly(at(2026, 10, 6), 9, { cancelled: [3] });
  const out = subscriptionCycleEntries(base({ visits }), at(2026, 9, 1));
  assert.equal(out.length, 2);
  /* Le cycle 2 commence à la 6e visite posée (la 5e maintenue), une semaine plus tard. */
  assert.equal(out[1].date, at(2026, 11, 10).toISOString());
  assert.equal(out.every((e) => e.status === "planned"), true);
});

test("Le cycle devient « à encaisser » à sa première séance, pas avant", () => {
  const visits = weekly(at(2026, 12, 1), 4);
  const before = subscriptionCycleEntries(base({ visits }), at(2026, 11, 30));
  assert.equal(before[0].status, "planned");
  const after = subscriptionCycleEntries(base({ visits }), at(2026, 12, 1, 12));
  assert.equal(after[0].status, "due");
  /* Faite plus tôt que prévu (déplacée, cochée) : à encaisser aussi. */
  const early = subscriptionCycleEntries(base({ visits: weekly(at(2026, 12, 1), 4, { done: [1] }) }), at(2026, 11, 20));
  assert.equal(early[0].status, "due");
});

test("« Paiement reçu » fait entrer le cycle au total, à la date du paiement", () => {
  const visits = weekly(at(2026, 10, 6), 4, { done: [1, 2, 3, 4] });
  const paidOn = at(2026, 10, 8).toISOString();
  const [e] = subscriptionCycleEntries(base({ visits, paidCycles: { 1: paidOn } }), at(2026, 12, 1));
  assert.equal(e.status, "paid");
  assert.equal(e.paidAt, paidOn);
  const { totals } = summarizeRevenue([e], [client()], TZ, at(2026, 12, 1));
  assert.equal(totals.allCents, 40000);
  assert.equal(totals.upcomingCents, 0);
});

test("Le prix de l'abonné : garanti, ou celui encaissé", () => {
  const visits = weekly(at(2026, 10, 6), 8);
  const amounts = { 1: 38000 };
  const out = subscriptionCycleEntries(base({
    visits, paidCycles: { 1: at(2026, 10, 6).toISOString() },
    amountOfCycle: (c) => amounts[c] ?? 42000,
  }), at(2026, 9, 1));
  assert.deepEqual(out.map((e) => e.amountCents), [38000, 42000]);
});

test("Essentiel, Premium : un cycle par visite ; Premium Plus : deux", () => {
  const ess = subscriptionCycleEntries(base({ planName: "Essentiel", perCycle: 1, amountOfCycle: () => 10000, visits: weekly(at(2026, 10, 6), 3) }), at(2026, 9, 1));
  assert.equal(ess.length, 3);
  assert.equal(ess.reduce((s, e) => s + e.amountCents, 0), 30000);
  const plus = subscriptionCycleEntries(base({ planName: "Premium Plus", perCycle: 2, amountOfCycle: () => 20000, visits: weekly(at(2026, 10, 6), 4, { cancelled: [2] }) }), at(2026, 9, 1));
  assert.equal(plus.length, 2);
  assert.equal(plus[1].label, "Abonnement Premium Plus · cycle 2");
});

test("Un abonné repris en cours de route : le compte part du cycle de départ", () => {
  /* Repris au cycle 3, une visite déjà faite : 3 visites ferment le cycle 3. */
  const visits = weekly(at(2026, 10, 6), 4);
  const out = subscriptionCycleEntries(base({ startCycle: 3, startDone: 1, visits, paidCycles: { 1: at(2026, 9, 1).toISOString(), 2: at(2026, 9, 29).toISOString() } }), at(2026, 9, 30));
  assert.deepEqual(out.map((e) => e.key.split(":")[2]), ["1", "2", "3", "4"]);
  assert.deepEqual(out.map((e) => e.status), ["paid", "paid", "planned", "planned"]);
  assert.equal(out[3].date, at(2026, 10, 27).toISOString());
});

console.log("Abonnements collecte");

test("Un mois par quatre semaines ; un passage annulé prolonge le mois", () => {
  const passages = Array.from({ length: 6 }, (_, i) => ({
    startsAt: plusWeeks(at(2026, 12, 7), i), status: i === 1 ? "cancelled" : "booked", pickedAt: null,
  }));
  const out = pickupPlanMonthEntries({
    subId: "22222222-2222-2222-2222-222222222222", clientKey: "e:test@example.com", clientName: "Test",
    planName: "Collecte 20", perCycle: 4, cycleCents: 10000, passages, paidCycles: [1],
  }, at(2026, 12, 8));
  assert.equal(out.length, 2);
  assert.equal(out[0].status, "paid");
  assert.equal(out[1].status, "planned");
  /* 5 passages maintenus : le mois 2 commence au 6e passage posé. */
  assert.equal(out[1].date, plusWeeks(at(2026, 12, 7), 5).toISOString());
});

console.log("Corrections de l'artisan");

const entry = (over = {}) => ({
  key: "b:33333333-3333-3333-3333-333333333333", clientKey: "e:test@example.com", clientName: "Test", service: "seance",
  label: "Séance du 4 oct. 2026", date: at(2026, 10, 4).toISOString(), paidAt: null, amountCents: 5500, taxCents: 0, tipCents: 0,
  method: null, status: "due", note: null, manual: false, adjusted: false, sourceAmountCents: 5500, payVia: "ledger", ...over,
});
const adj = (over = {}) => ({ id: "a", sourceKey: entry().key, amountCents: null, taxCents: null, tipCents: 0, method: null, status: null, paidOn: null, note: null, ...over });

test("Le montant se corrige (60 $ au lieu de 55 $), le pourboire reste à part", () => {
  const e = applyAdjustment(entry(), adj({ amountCents: 6000, tipCents: 1000, method: "square", status: "paid", paidOn: "2026-10-04" }));
  assert.equal(e.amountCents, 6000);
  assert.equal(e.sourceAmountCents, 5500);
  assert.equal(e.status, "paid");
  assert.equal(e.paidAt, dayIso("2026-10-04"));
  assert.equal(monthOf(e.paidAt, TZ), "2026-10");
  const { totals, rows } = summarizeRevenue([e], [client()], TZ, at(2026, 10, 20));
  assert.equal(totals.allCents, 6000);
  assert.equal(totals.tipsCents, 1000);
  assert.equal(rows[0].tipsCents, 1000);
  assert.equal(totals.netCents, 6000 - 90);
});

test("Square : 1,5 % de frais ; les autres modes, rien", () => {
  assert.equal(squareFeeCents(10000), 150);
  assert.equal(netCents(10000, "square"), 9850);
  assert.equal(netCents(10000, "interac"), 10000);
  assert.equal(netCents(10000, null), 10000);
});

test("Retirée, une séance ne compte ni au total ni à venir", () => {
  const e = applyAdjustment(entry(), adj({ status: "cancelled" }));
  assert.equal(e.status, "cancelled");
  const { totals } = summarizeRevenue([e], [client()], TZ);
  assert.equal(totals.allCents, 0);
  assert.equal(totals.upcomingCents, 0);
  assert.equal(needsCompletion(e), false);
});

test("À compléter : passée et pas payée, ou sans montant", () => {
  assert.equal(needsCompletion(entry()), true);
  assert.equal(needsCompletion(entry({ status: "planned", date: at(2027, 1, 4).toISOString() })), false);
  assert.equal(needsCompletion(entry({ status: "paid", paidAt: at(2026, 10, 4).toISOString(), amountCents: 0 }), at(2026, 12, 1)), true);
  assert.equal(needsCompletion(entry({ status: "paid", paidAt: at(2026, 10, 4).toISOString() })), false);
});

console.log("Totaux");

function client(over = {}) {
  return {
    key: "e:test@example.com", name: "Cliente Test", email: "test@example.com", category: "abonne", formula: "Abonnement VIP",
    provenance: "porte-a-porte", partnerId: null, partnerName: null, sessions: [at(2026, 10, 4).toISOString()], ...over,
  };
}

test("Total, mois, année, à venir, catégories, provenance, partenaire", () => {
  const now = at(2026, 12, 15);
  const entries = [
    entry({ status: "paid", paidAt: at(2026, 10, 4).toISOString() }),
    entry({ key: "b:2", status: "paid", paidAt: at(2026, 12, 2).toISOString(), amountCents: 8000 }),
    entry({ key: "b:3", status: "planned", date: at(2027, 1, 4).toISOString(), amountCents: 11000 }),
    entry({ key: "pro:1", clientKey: "pro:x", status: "paid", paidAt: at(2026, 12, 3).toISOString(), amountCents: 12000, service: "entreprise" }),
    entry({ key: "b:4", clientKey: "e:autre@example.com", status: "paid", paidAt: at(2026, 11, 3).toISOString(), amountCents: 5000 }),
  ];
  const clients = [
    client(),
    client({ key: "pro:x", name: "Nettoyeur Test", email: null, category: "entreprise", provenance: "direct", sessions: [at(2026, 12, 3).toISOString()] }),
    client({ key: "e:autre@example.com", name: "Autre", email: "autre@example.com", category: "particulier", provenance: "partenaire", partnerId: "p1", partnerName: "Boutique Test", sessions: [at(2026, 11, 3).toISOString()] }),
  ];
  const { totals, rows } = summarizeRevenue(entries, clients, TZ, now);
  assert.equal(totals.allCents, 5500 + 8000 + 12000 + 5000);
  assert.equal(totals.monthCents, 8000 + 12000);
  assert.equal(totals.yearCents, totals.allCents);
  assert.equal(totals.upcomingCents, 11000);
  assert.deepEqual(totals.byCategory, { particulier: 5000, abonne: 13500, entreprise: 12000 });
  assert.equal(totals.partnerCents, 5000);
  assert.deepEqual(totals.byProvenance.map((p) => p.key), ["porte-a-porte", "direct", "partenaire"]);
  const me = rows.find((r) => r.key === "e:test@example.com");
  assert.equal(me.totalCents, 13500);
  assert.equal(me.upcomingCents, 11000);
  assert.equal(me.sessions, 1);
  /* Depuis octobre : 3 mois, octobre compris. */
  assert.equal(monthsSpan("2026-10", "2026-12"), 3);
  assert.equal(me.avgPerMonthCents, 4500);
});

test("L'historique d'un client, mois par mois", () => {
  const h = monthlyHistory([
    entry({ status: "paid", paidAt: at(2026, 10, 4).toISOString(), tipCents: 500 }),
    entry({ status: "paid", paidAt: at(2026, 10, 18).toISOString() }),
    entry({ status: "paid", paidAt: at(2026, 12, 2).toISOString(), amountCents: 8000 }),
    entry({ status: "due" }),
  ], TZ);
  assert.deepEqual(h, [
    { month: "2026-12", cents: 8000, tipsCents: 0, count: 1 },
    { month: "2026-10", cents: 11000, tipsCents: 500, count: 2 },
  ]);
});

console.log("Export");

test("CSV du mois : point-virgule, virgule décimale, jamais de formule", () => {
  const entries = [
    entry({ status: "paid", paidAt: at(2026, 10, 4).toISOString(), method: "square", tipCents: 500, note: "=HYPERLINK(1)" }),
    entry({ key: "b:2", status: "paid", paidAt: at(2026, 11, 4).toISOString() }),
  ];
  const csv = revenueCsv(entries, new Map([["e:test@example.com", { name: "Cliente Test", category: "abonne" }]]), "2026-10", TZ);
  const lines = csv.replace(/^\uFEFF/, "").trim().split("\r\n");
  assert.equal(lines[0], "Date;Client;Catégorie;Service;Détail;Montant;Taxes;Pourboire;Mode de paiement;Net;Note");
  assert.equal(lines.length, 2);
  assert.equal(lines[1], "2026-10-04;Cliente Test;Abonnés;Séance à domicile;Séance du 4 oct. 2026;55,00;0,00;5,00;Square;54,17;'=HYPERLINK(1)");
});

console.log("Confidentialité");

function files(dir) {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : [p];
  });
}

test("Aucun montant de revenus hors de l'admin : ni vitrine, ni suivi, ni courriels", () => {
  const outside = [
    ...files("src/app/[locale]"), ...files("src/app/suivi"), ...files("src/components/safety"),
    "src/lib/email.ts", "src/lib/llms.ts", "src/lib/sms.ts", "src/lib/safety.ts", "src/lib/seo.ts",
  ].filter((f) => /\.(ts|tsx)$/.test(f));
  for (const f of outside) assert.doesNotMatch(readFileSync(f, "utf8"), /revenue/i, f);
  const route = readFileSync("src/app/api/admin/revenue/route.ts", "utf8");
  assert.equal((route.match(/requireOwner\(\)/g) ?? []).length, 2);
  assert.match(route, /no-store/);
});

console.log(`\n${passed} tests passés`);
