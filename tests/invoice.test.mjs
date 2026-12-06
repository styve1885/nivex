/**
 * Les factures (1er décembre 2026) : numéro, totaux et taxes, lignes de
 * chaque source (séance à domicile, séance en atelier), dates en clair,
 * courriel d'envoi, PDF, totaux de l'année et seuil de 30 000 $, export CSV.
 * La numérotation en base se rejoue sur le banc (tools/local/scenario-factures.mjs).
 *
 * Exécution : npx tsx tests/invoice.test.mjs
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const shared = await import("../src/lib/invoice-shared.ts");
const { invoiceNumber, invoiceTotals, lineAmount, csvRow, minutesText, invoiceMoney, SMALL_SUPPLIER_WARN_CENTS } = shared;
const { homeLines, proLine, datesList, summarize, filterInvoices, invoicesCsv } = await import("../src/lib/invoices.ts");
const { invoiceEmail, paymentReceiptEmail } = await import("../src/lib/email.ts");
const { renderInvoicePdf, phoneDashed } = await import("../src/lib/invoice-pdf.ts");
const { fromWall } = await import("../src/lib/time.ts");

const TZ = "America/Toronto";
let n = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const at = (key, h, m = 0) => fromWall({ ...Object.fromEntries(key.split("-").map((x, i) => [["year", "month", "day"][i], Number(x)])), hour: h, minute: m }, TZ);
const EMOJI = /\p{Extended_Pictographic}/u;

/* ———————————————————————— Numéro et totaux ———————————————————————— */

test("le numéro : NIV-AAAA-NNN, trois chiffres", () => {
  assert.equal(invoiceNumber(2026, 2), "NIV-2026-002");
  assert.equal(invoiceNumber(2027, 1), "NIV-2027-001");
  assert.equal(invoiceNumber(2026, 123), "NIV-2026-123");
});

test("sans taxes, le total est le sous-total", () => {
  const t = invoiceTotals([{ amountCents: 11000 }, { amountCents: -5500 }, { amountCents: 1500 }], null);
  assert.deepEqual(t, { subtotal: 7000, gst: 0, qst: 0, total: 7000 });
});

test("avec taxes : TPS 5 %, TVQ 9,975 %, arrondies au cent", () => {
  const taxes = { gst: { rate: 5000, number: "1" }, qst: { rate: 9975, number: "2" } };
  const t = invoiceTotals([{ amountCents: 46000 }], taxes);
  assert.equal(t.gst, 2300);
  assert.equal(t.qst, 4589);       // 460 × 9,975 % = 45,885 → 45,89
  assert.equal(t.total, 52889);
});

test("le montant d'une ligne : heures en minutes, ou pièces", () => {
  assert.equal(lineAmount(255, "h", 3500), 14875);      // 4 h 15 à 35 $
  assert.equal(lineAmount(3, "u", 400), 1200);
  assert.equal(lineAmount(null, null, null), null);
  assert.equal(minutesText(255), "4 h 15");
  assert.equal(minutesText(120), "2 h");
});

test("les montants d'une facture gardent les cents", () => {
  assert.equal(invoiceMoney(11000).replace(/\s/g, " "), "110,00 $");
  assert.equal(invoiceMoney(11000, "en"), "$110.00");
});

/* ———————————————————————— Lignes d'une séance à domicile ———————————————————————— */

const booking = (o = {}) => ({
  id: "b1", ref: "NX-1", locale: "fr", status: "confirmed", clientName: "Marie Tremblay",
  clientEmail: "test@example.com", clientPhone: "514 555-0123", address: "45, avenue Exemple", city: "Saint-Lambert",
  postalCode: "J4P 2H9", items: [{ key: "session", label: "Séance de 2 heures", qty: 1 }],
  startsAt: at("2026-12-08", 18), endsAt: at("2026-12-08", 20), durationMinutes: 120,
  estimateCents: 5500, firstHourFree: true, travelFeeCents: 0, travelZone: "Zone A", subscriptionId: null, ...o,
});

test("première réservation : la séance au prix plein, puis l'heure offerte en déduction", () => {
  const l = homeLines(booking(), TZ, {}, 5500);
  assert.equal(l[0].label, "Séance de 2 heures");
  assert.equal(l[0].amountCents, 11000);
  assert.equal(l[0].unitCents, 5500);
  assert.equal(l[0].qty, 120);
  assert.equal(l[1].label, "Première heure offerte (une seule fois, sur votre première réservation)");
  assert.equal(l[1].amountCents, -5500);
  assert.equal(invoiceTotals(l, null).total, 5500);
});

test("première séance à 50 $ (depuis le 6 décembre 2026) : le prix plein, puis la remise", () => {
  const l = homeLines(booking({
    estimateCents: 5000 + 1200,
    items: [{ key: "session", label: "Séance de 2 heures", qty: 1, fullCents: 11000 },
            { key: "unit:nappe", label: "Nappe de réception", qty: 1, cents: 1200 }],
  }), TZ, {}, 5500);
  assert.equal(l[0].amountCents, 11000);
  assert.equal(l[0].unitCents, 5500);
  assert.equal(l[1].label, "Prix de la première séance (une seule fois, sur votre première réservation)");
  assert.equal(l[1].amountCents, -6000);
  assert.equal(l[2].amountCents, 1200, "les pièces à l'unité gardent leur prix");
  assert.equal(invoiceTotals(l, null).total, 6200);
});

test("une réservation suivante : pas d'heure offerte", () => {
  const l = homeLines(booking({ firstHourFree: false, estimateCents: 11000 }), TZ, {}, 5500);
  assert.equal(l.length, 1);
  assert.equal(l[0].amountCents, 11000);
});

test("pièces repassées, temps de plus, pièces à l'unité et frais de zone", () => {
  const b = booking({
    firstHourFree: false, estimateCents: 11000 + 2400, travelFeeCents: 1500, travelZone: "Zone B",
    items: [{ key: "session", label: "Séance de 2 heures", qty: 1 }, { key: "unit:nappe", label: "Nappe de réception", qty: 2, cents: 1200, toCents: 1800 }],
  });
  const l = homeLines(b, TZ, { pieces: 16, extraMinutes: 30 }, 5500);
  assert.match(l[0].detail, /16 pièces repassées/);
  const extra = l.find((x) => x.label.startsWith("Temps supplémentaire"));
  assert.equal(extra.amountCents, 2750);
  const unit = l.find((x) => x.label === "Nappe de réception");
  assert.equal(unit.amountCents, 2400);
  const travel = l.find((x) => x.label === "Frais de déplacement");
  assert.equal(travel.amountCents, 1500);
  assert.equal(travel.detail, "Zone B");
  assert.equal(invoiceTotals(l, null).total, 11000 + 2750 + 2400 + 1500);
});

test("une séance en anglais se facture en anglais", () => {
  const l = homeLines(booking({ locale: "en", items: [{ key: "session", label: "2-hour session", qty: 1 }] }), TZ, {}, 5500);
  assert.equal(l[1].label, "First hour free (once only, on your first booking)");
});

/* ———————————————————————— Séance en atelier ———————————————————————— */

const pro = (o = {}) => ({
  id: "p1", clientId: "c1", status: "confirmed", startsAt: at("2026-12-08", 18, 15), endsAt: at("2026-12-08", 22, 15),
  rateCents: 3500, actualStart: at("2026-12-08", 18, 15), actualEnd: at("2026-12-08", 22, 30), ...o,
});

test("une séance en atelier : l'horaire prévu, les heures réelles au tarif de la séance", () => {
  const l = proLine(pro(), TZ, "fr");
  assert.equal(l.label, "Repassage et pressage en atelier");
  assert.equal(l.detail, "de 18 h 15 à 22 h 15");
  assert.equal(l.qty, 255);
  assert.equal(l.amountCents, 14875);
  assert.equal(l.date, "2026-12-08");
});

test("sans arrivée ni départ, les heures prévues, et la ligne le dit", () => {
  const l = proLine(pro({ actualStart: null, actualEnd: null }), TZ, "fr");
  assert.equal(l.qty, 240);
  assert.match(l.detail, /heures prévues/);
});

/* ———————————————————————— Dates, courriel ———————————————————————— */

test("les dates d'un cycle en clair, en français et en anglais", () => {
  const d = ["2026-12-08", "2026-12-15", "2026-12-22", "2026-12-29"].map((k) => at(k, 18));
  assert.equal(datesList(d, TZ, "fr"), "8, 15, 22 et 29 décembre 2026");
  assert.equal(datesList(d, TZ, "en"), "December 8, 15, 22 and 29, 2026");
  const across = [at("2026-12-29", 18), at("2027-01-05", 18)];
  assert.equal(datesList(across, TZ, "fr"), "29 décembre 2026 et 5 janvier 2027");
  assert.equal(datesList(across, TZ, "en"), "December 29, 2026 and January 5, 2027");
});

test("le courriel : l'objet et le texte de l'artisan, sans émoji ni point d'exclamation", () => {
  const m = invoiceEmail({ locale: "fr", number: "NIV-2026-002", firstName: "Julie", about: "la séance du mardi 8 décembre 2026" });
  assert.equal(m.subject, "Facture NIVEX NIV-2026-002");
  assert.equal(m.text, "Bonjour Julie,\n\nVous trouverez ci-joint votre facture pour la séance du mardi 8 décembre 2026.\n\nMerci de votre confiance.\n\nL'équipe NIVEX");
  for (const s of [m.subject, m.text, m.html.replace(/<[^>]*>/g, "")]) {
    assert.ok(!s.includes("!"), "pas de point d'exclamation");
    assert.ok(!EMOJI.test(s), "pas d'émoji");
  }
  const en = invoiceEmail({ locale: "en", number: "NIV-2026-003", firstName: "John", about: "cycle 3 of your VIP subscription" });
  assert.equal(en.subject, "NIVEX Invoice NIV-2026-003");
  assert.match(en.text, /Please find attached your invoice for cycle 3 of your VIP subscription\./);
});

/* ———————————————————————— Le PDF ———————————————————————— */

const invoice = (o = {}) => ({
  id: "i1", kind: "pro", status: "sent", number: "NIV-2026-002", year: 2026, locale: "fr",
  bookingId: null, subscriptionId: null, subCycle: null, proClientId: "c1", proSessionIds: ["p1"],
  billTo: { name: "Nettoyeur Test", address: "123, rue Exemple\nMontréal QC H2X 1Y4", contact: "Julie Exemple · 514 555-0123", email: "test@example.com", firstName: "Julie" },
  lines: [proLine(pro(), TZ, "fr")], meta: {}, note: null, period: null,
  issueDate: "2026-12-09", dueDate: "2026-12-16", taxes: null,
  subtotalCents: 14875, gstCents: 0, qstCents: 0, totalCents: 14875,
  sentAt: new Date(), sentTo: "test@example.com", paidAt: null, paymentMethod: null, cancelledAt: null, createdAt: new Date(),
  ...o,
});

const dir = mkdtempSync(join(tmpdir(), "nivex-facture-"));
const textOf = async (inv, taxes = null) => {
  const pdf = await renderInvoicePdf(inv, TZ, taxes);
  assert.equal(Buffer.from(pdf.slice(0, 5)).toString(), "%PDF-");
  const f = join(dir, `${n}-${Math.random().toString(36).slice(2)}.pdf`);
  writeFileSync(f, pdf);
  return execFileSync("pdftotext", ["-layout", f, "-"], { encoding: "utf8" }).replace(/[  ]/g, " ");
};

test("le PDF d'une entreprise : en-tête, blocs De et Facturé à, mentions, paiement Interac", async () => {
  const t = await textOf(invoice());
  for (const s of ["NIVEX", "Repassage à domicile", "Montréal · Rive-Sud", "FACTURE", "NIV-2026-002", "9 décembre 2026", "16 décembre 2026",
    "Styve Ketchandji Ngaleu", phoneDashed(), "contact@nivexrepassage.ca", "nivexrepassage.ca",
    "Nettoyeur Test", "Repassage et pressage en atelier", "de 18 h 15 à 22 h 15", "4 h 15", "35,00 $/h", "148,75 $",
    "Petit fournisseur, non inscrit aux fichiers de la TPS et de la TVQ.",
    "Virement Interac à contact@nivexrepassage.ca, en indiquant le numéro de facture.", "Merci de votre confiance."]) {
    assert.ok(t.includes(s), `le PDF dit « ${s} »`);
  }
  assert.equal(phoneDashed(), "450-367-6231");
});

test("un brouillon n'a pas de numéro et le dit ; les taxes du moment s'ajoutent", async () => {
  const t = await textOf(invoice({ status: "draft", number: null, issueDate: null, dueDate: null }),
    { gst: { rate: 5000, number: "123456789 RT0001" }, qst: { rate: 9975, number: "1234567890 TQ0001" } });
  assert.ok(t.includes("Brouillon"));
  assert.ok(!t.includes("NIV-"));
  assert.ok(t.includes("TPS (5 %)") && t.includes("TVQ (9,975 %)"));
  assert.ok(t.includes("TPS : 123456789 RT0001"));
  assert.ok(!t.includes("Petit fournisseur"));
});

test("une facture payée le dit, avec la date et le mode", async () => {
  const t = await textOf(invoice({ kind: "home", status: "paid", paidAt: at("2026-12-08", 21), paymentMethod: "interac" }));
  assert.ok(t.includes("Payée le 8 décembre 2026, par Interac."));
});

test("en anglais, et un nom hors des polices ne casse rien", async () => {
  const t = await textOf(invoice({ locale: "en", billTo: { ...invoice().billTo, name: "Łukasz Nguyễn" } }));
  assert.ok(t.includes("INVOICE") && t.includes("Billed to".toUpperCase()));
  assert.ok(t.includes("Small supplier, not registered for the GST and the QST."));
  assert.ok(t.includes("Łukasz"));
});

test("cinquante lignes tiennent sur plusieurs pages, numérotées", async () => {
  const lines = Array.from({ length: 50 }, () => proLine(pro(), TZ, "fr"));
  const t = await textOf(invoice({ lines, totalCents: 50 * 14875 }));
  assert.ok(t.includes("Page 1 de"));
});

/* ———————————————————————— Totaux et export ———————————————————————— */

const listed = (o) => ({ ...invoice(), ...o });

test("encaissé de l'année et des douze mois, hors du site compris ; facturé à part", () => {
  const now = at("2026-12-15", 12);
  const list = [
    listed({ id: "a", status: "paid", paidAt: at("2026-12-10", 12), issueDate: "2026-12-09", totalCents: 100_000 }),
    listed({ id: "b", status: "sent", issueDate: "2026-12-12", totalCents: 50_000 }),
    listed({ id: "c", status: "cancelled", issueDate: "2026-12-12", totalCents: 99_999 }),
    listed({ id: "d", status: "draft", number: null, issueDate: null, totalCents: 77_777 }),
    listed({ id: "e", status: "paid", paidAt: at("2025-11-01", 12), issueDate: "2025-11-01", totalCents: 30_000 }),
  ];
  const s = summarize(list, { outsidePaid: { 2026: 200_000 } }, TZ, now);
  assert.equal(s.paidYearCents, 300_000);
  assert.equal(s.outsideCents, 200_000);
  assert.equal(s.paid12Cents, 300_000);       // la facture de novembre 2025 a plus de douze mois
  assert.equal(s.billed12Cents, 350_000);     // payée + envoyée + hors du site ; ni annulée ni brouillon
  assert.equal(s.unpaidCents, 50_000);
  assert.equal(s.unpaidCount, 1);
  assert.ok(SMALL_SUPPLIER_WARN_CENTS === 2_500_000);
});

test("les filtres : type, statut, mois d'émission", () => {
  const list = [
    listed({ id: "a", kind: "pro", status: "paid", issueDate: "2026-12-09" }),
    listed({ id: "b", kind: "home", status: "sent", issueDate: "2026-11-20" }),
  ];
  assert.deepEqual(filterInvoices(list, { kind: "home" }, TZ).map((i) => i.id), ["b"]);
  assert.deepEqual(filterInvoices(list, { status: "paid" }, TZ).map((i) => i.id), ["a"]);
  assert.deepEqual(filterInvoices(list, { month: "2026-11" }, TZ).map((i) => i.id), ["b"]);
});

test("le CSV : séparateur point-virgule, virgule décimale, jamais une formule", () => {
  const csv = invoicesCsv([listed({ billTo: { ...invoice().billTo, name: "=HYPERLINK(\"x\")" }, totalCents: -5500 })], TZ);
  assert.ok(csv.startsWith("﻿Numéro;Statut;Type"));
  assert.match(csv, /'=HYPERLINK/);
  assert.match(csv, /;-55,00;/);
  assert.equal(csvRow(["a;b", 'c"d', null, 3]), '"a;b";"c""d";;3');
});

/* ———————————————————————— Les pièces repassées ———————————————————————— */

const { cleanPieces, piecesText, piecesTotal, invoicePiecesTotal } = shared;

test("les pièces : catégories remplies seulement, total, « Autres » précisé", () => {
  const p = cleanPieces({ shirts: "12", pants: 4, dresses: 0, sheets: 2, jackets: "", other: 3, otherText: "  2 polos,  1 jupe " });
  assert.deepEqual(p, { shirts: 12, pants: 4, sheets: 2, other: 3, otherText: "2 polos, 1 jupe" });
  assert.equal(piecesTotal(p), 21);
  assert.equal(piecesText(p), "Chemises 12 · Pantalons 4 · Draps 2 · Autres 3 (2 polos, 1 jupe) · Total : 21 pièces");
  assert.equal(piecesText({ shirts: 1 }, "en"), "Shirts 1 · Total: 1 piece");
  assert.equal(cleanPieces({ shirts: 0, pants: -2 }), null, "rien de rempli : rien");
  assert.equal(cleanPieces({ shirts: 5000 }).shirts, 999);
});

test("les pièces n'entrent pas dans le prix", () => {
  const l = homeLines(booking(), TZ, {}, 5500, { shirts: 12, pants: 4, sheets: 2 });
  assert.deepEqual(l[0].pieces, [{ date: "2026-12-08", pieces: { shirts: 12, pants: 4, sheets: 2 } }]);
  assert.equal(invoiceTotals(l, null).total, 5500);
  assert.equal(invoicePiecesTotal(l), 18);
});

test("le PDF : l'encadré sous la séance, puis le total de toutes les séances", async () => {
  const a = { ...proLine(pro(), TZ, "fr"), pieces: [{ date: "2026-12-08", pieces: { shirts: 12, pants: 4, sheets: 2 } }] };
  const b = { ...proLine(pro({ startsAt: at("2026-12-10", 18, 15), endsAt: at("2026-12-10", 22, 15) }), TZ, "fr"),
    pieces: [{ date: "2026-12-10", pieces: { shirts: 20, other: 4, otherText: "3 polos, 1 jupe" } }] };
  const t = (await textOf(invoice({ lines: [a, b], totalCents: a.amountCents + b.amountCents }))).replace(/\s+/g, " ");
  assert.ok(t.includes("PIÈCES REPASSÉES"));
  assert.ok(t.includes("Chemises 12 · Pantalons 4 · Draps 2 · Total : 18 pièces"));
  assert.ok(t.includes("Chemises 20 · Autres 4 (3 polos, 1 jupe) · Total : 24 pièces"));
  assert.ok(t.includes("Pièces repassées, toutes séances · Total : 42 pièces"));
});

test("le PDF d'un cycle : une ligne par visite, puis le total", async () => {
  const line = { date: "2026-11-24", label: "Abonnement VIP · cycle 1", detail: null, qty: 1, unit: "u", unitCents: 40000, amountCents: 40000,
    pieces: [{ date: "2026-11-24", pieces: { shirts: 10, dresses: 2 } }, { date: "2026-12-01", pieces: { shirts: 8, tablecloths: 1 } }] };
  const t = (await textOf(invoice({ kind: "subscription", lines: [line], totalCents: 40000 }))).replace(/\s+/g, " ");
  assert.ok(t.includes("24 nov. 2026 : Chemises 10 · Robes 2 · 12 pièces"));
  assert.ok(t.includes("1 déc. 2026 : Chemises 8 · Nappes 1 · 9 pièces"));
  assert.ok(t.includes("Total : 21 pièces"));
});

/* ———————————————————————— La confirmation de paiement ———————————————————————— */

test("la confirmation de paiement : montant, moyen, date de réception, sans émoji ni point d'exclamation", () => {
  const m = paymentReceiptEmail({ locale: "fr", number: "NIV-2026-003", firstName: "Julie", amount: "55,00 $", method: "Interac", date: "8 décembre 2026" });
  assert.equal(m.subject, "Paiement reçu · Facture NIVEX NIV-2026-003");
  for (const s of ["Bonjour Julie,", "Nous avons bien reçu votre paiement pour la facture NIV-2026-003.", "Montant reçu : 55,00 $",
    "Moyen de paiement : Interac", "Date de réception : 8 décembre 2026", "Merci de votre confiance.", "L'équipe NIVEX"]) {
    assert.ok(m.text.includes(s), s);
  }
  for (const s of [m.subject, m.text, m.html.replace(/<[^>]*>/g, "")]) {
    assert.ok(!s.includes("!"));
    assert.ok(!EMOJI.test(s));
  }
  const en = paymentReceiptEmail({ locale: "en", number: "NIV-2026-004", firstName: "John", amount: "$460.00", method: null, date: "December 1, 2026" });
  assert.equal(en.subject, "Payment received · NIVEX Invoice NIV-2026-004");
  assert.ok(en.text.includes("Amount received: $460.00") && !en.text.includes("Payment method"));
});

for (const [name, fn] of tests) {
  await fn();
  n++;
  console.log(`  ✓ ${name}`);
}
rmSync(dir, { recursive: true, force: true });
console.log(`\n${n} tests de factures réussis.`);
