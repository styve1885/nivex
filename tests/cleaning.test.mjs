/**
 * Le nettoyage (29 décembre 2026) : la grille et ses prix, l'express, la TPS
 * et la TVQ arrondies au cent, le prix figé à la première saisie, le passage
 * d'une collecte au nettoyage (une parure = 2 draps + 2 taies), la livraison
 * en jours ouvrables, le montant d'une commande (le nettoyage seul est taxé,
 * il compte pour le seuil de gratuité), les textes des deux langues (prix
 * avant taxes, « + taxes », conditions), et ce qui ne sort jamais : le coût
 * du nettoyeur, le nom du nettoyeur partenaire, et tout montant dans le suivi
 * de sécurité.
 *
 * Exécution : npx tsx tests/cleaning.test.mjs
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";

const N = await import("../src/lib/cleaning-shared.ts");
const S = await import("../src/lib/pickup-shared.ts");
const { cleaningFr, cleaningEn } = await import("../src/lib/i18n/cleaning.ts");
const { pickupTotals, pickupInvoiceLines, emailData } = await import("../src/lib/pickups.ts");
const { pickupEmail } = await import("../src/lib/email.ts");
const { getPickupText } = await import("../src/lib/i18n/pickup.ts");
const { PLANS } = await import("../src/lib/pricing.ts");

const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const C = S.DEFAULT_PICKUP_CONFIG;
const TZ = "America/Toronto";

/* La grille donnée par l'artisan, mot pour mot, en cents. */
const GRID = {
  Hauts: [["Chemise", 695], ["Polo", 795], ["T-shirt", 795], ["Camisole", 795], ["Chandail", 1295], ["Blouse", 1295]],
  "Vestons et complets": [["Veston", 1595], ["Complet 2 pièces", 2495], ["Complet 3 pièces", 2995]],
  Bas: [["Pantalon", 1195], ["Jupe", 1195], ["Short", 1095]],
  Robes: [["Robe simple", 2195], ["Robe chic", 3495], ["Combinaison", 2495]],
  Manteaux: [["Veste", 4195], ["Manteau long", 4595], ["Manteau d'hiver", 6295]],
  Accessoires: [["Cravate", 1095], ["Foulard", 1095]],
  Maison: [["Drap", 1295], ["Taie d'oreiller", 595], ["Douillette", 5495], ["Nappe", 1695], ["Rideau", 2295]],
  Extras: [["Tache tenace", 500], ["Blanchissage", 500], ["Lavage à la main", 500], ["Déodorisant", 500], ["Imperméabilisation", 1000]],
};

test("la grille : huit familles, les prix de l'artisan, l'anglais à côté", () => {
  assert.deepEqual(N.CLEANING_GROUPS.map((g) => g.fr), Object.keys(GRID));
  for (const g of N.CLEANING_GROUPS) {
    assert.deepEqual(g.items.map((x) => [x.fr, x.cents]), GRID[g.fr], g.fr);
    for (const x of g.items) assert.ok(x.en && x.en !== "", x.key);
  }
  assert.equal(new Set(N.CLEANING_ITEMS.map((x) => x.key)).size, N.CLEANING_ITEMS.length, "une clé par pièce");
});

test("l'express ajoute 20 % aux articles et aux extras ; TPS 5 %, TVQ 9,975 %, chacune arrondie au cent", () => {
  const c = N.freezeCleaning({ counts: { chemise: 3, veston: 1, "x-tache": 1 } }, null);
  const q = N.quoteCleaning(c);
  assert.equal(q.itemsCents, 3 * 695 + 1595 + 500);
  assert.equal(q.pieces, 4, "un extra n'est pas une pièce");
  assert.equal(q.expressCents, 0);
  assert.equal(q.gstCents, Math.round(q.subtotalCents * 0.05));
  assert.equal(q.qstCents, Math.round(q.subtotalCents * 0.09975));
  assert.equal(q.totalCents, q.subtotalCents + q.gstCents + q.qstCents);
  const x = N.quoteCleaning({ ...c, express: true });
  assert.equal(x.expressCents, Math.round(q.itemsCents * 0.2));
  assert.equal(x.subtotalCents, q.itemsCents + x.expressCents);
  /* Une chemise seule : 6,95 $ + 0,35 $ + 0,69 $ = 7,99 $. */
  const one = N.quoteCleaning(N.freezeCleaning({ counts: { chemise: 1 } }, null));
  assert.deepEqual([one.subtotalCents, one.gstCents, one.qstCents, one.totalCents], [695, 35, 69, 799]);
});

test("le prix d'une pièce se fige à la première saisie ; le coût du nettoyeur suit à part", () => {
  const old = { lines: [{ key: "chemise", qty: 2, cents: 600 }], express: false, costCents: null };
  const c = N.freezeCleaning({ counts: { chemise: 5, polo: 1 }, costCents: 2500 }, old);
  assert.deepEqual(c.lines.find((l) => l.key === "chemise"), { key: "chemise", qty: 5, cents: 600 }, "l'ancien prix reste");
  assert.equal(c.lines.find((l) => l.key === "polo").cents, 795);
  assert.equal(c.costCents, 2500);
  assert.equal(N.cleaningMargin(c), N.quoteCleaning(c).subtotalCents - 2500);
  assert.equal(N.hasCleaning(N.freezeCleaning({ counts: {} }, null)), false);
  assert.deepEqual(N.cleanCleaning("n'importe quoi"), N.EMPTY_CLEANING);
  assert.equal(N.cleanCleaning({ lines: [{ key: "inconnu", qty: 3, cents: 100 }, { key: "polo", qty: -2, cents: 795 }] }).lines.length, 0);
});

test("une collecte avec nettoyage : chemises, polos, pantalons et nappes à la grille ; une parure, 2 draps et 2 taies", () => {
  const { cleaning, unmatched } = N.cleaningFromPickup({ chemise: 4, "parure-double": 1, inconnu: 2 });
  assert.deepEqual(Object.fromEntries(cleaning.lines.map((l) => [l.key, l.qty])), { chemise: 4, drap: 2, taie: 2 });
  assert.deepEqual(unmatched, { inconnu: 2 }, "une pièce sans équivalent reste au prix du repassage");
  for (const p of C.products) {
    if (/^(chemise|polo|pantalon|nappe|parure)/.test(p.key)) assert.ok(N.PICKUP_TO_CLEANING[p.key], `${p.key} a son équivalent`);
  }
});

test("la livraison avec nettoyage : 4 jours ouvrables, samedi et dimanche sautés", () => {
  assert.equal(S.addBusinessDays("2026-12-28", 4), "2027-01-01", "lundi → vendredi, le jour de l'An compris : aucun jour férié n'est fermé");
  assert.equal(S.addBusinessDays("2027-01-01", 4), "2027-01-07", "vendredi → jeudi");
  assert.equal(S.addBusinessDays("2027-01-02", 1), "2027-01-04", "samedi → lundi");
  assert.equal(N.cleaningDelayText("fr"), "3 à 4\u00a0jours ouvrables");
  assert.equal(N.cleaningDelayText("en"), "3 to 4 business days");
});

/* Une commande fictive, telle que `hydrate` la rend. */
const order = (o = {}) => ({
  id: "00000000-0000-4000-8000-000000000001", ref: "NC-TEST", status: "booked", locale: "fr",
  clientName: "Cliente Essai", clientEmail: "test@example.com", clientPhone: "514 555-0123",
  address: "1 rue de l'Exemple", postalCode: "J4K 1A1", zone: "A", dropoff: "door", dropoffNote: null,
  wash: false, hanger: false, perfume: true, starch: false, comment: null, partnerCode: null,
  prices: { products: C.products, hangerCents: C.hangerCents, hangerMax: C.hangerMax, feeACents: C.feeACents, feeBCents: C.feeBCents, freeFromCents: C.freeFromCents },
  estimate: { chemise: 5 }, estimateCents: 0,
  pickupStart: new Date("2027-01-04T22:30:00Z"), pickupEnd: new Date("2027-01-05T02:30:00Z"),
  deliveryStart: new Date("2027-01-08T14:00:00Z"), deliveryEnd: new Date("2027-01-08T18:00:00Z"),
  slipNo: null, actual: null, washCount: null, hangerCount: null, defects: null, totalCents: null, invoiceAuto: true,
  pickedAt: null, readyAt: null, deliveredAt: null, paidAt: null, paymentMethod: null, cancelledAt: null,
  clientEmailedAt: null, clientEmailKind: null, createdAt: new Date(), photos: 0, subscriptionId: null, seq: null,
  origin: { source: null, campaign: null, gclid: null }, cleaning: null, ...o,
});

test("une commande : le repassage sans taxe, le nettoyage taxé, et il compte pour le seuil de gratuité", () => {
  const plain = pickupTotals(order());
  assert.equal(plain.gstCents + plain.qstCents, 0, "sans nettoyage, aucune taxe");
  assert.equal(plain.totalCents, 5 * 400 + C.feeACents);
  /* 5 chemises réservées avec nettoyage : elles passent à la grille. */
  const split = N.cleaningFromPickup({ chemise: 5 });
  const p = order({ wash: true, cleaning: split.cleaning });
  const t = pickupTotals(p);
  assert.equal(t.cleaning.subtotalCents, 5 * 695);
  assert.equal(t.pressingCents, C.feeACents, "les chemises ne se comptent pas deux fois");
  assert.equal(t.gstCents, Math.round(5 * 695 * 0.05));
  assert.equal(t.totalCents, t.subtotalCents + t.gstCents + t.qstCents);
  const big = pickupTotals(order({ estimate: { chemise: 10 }, cleaning: N.freezeCleaning({ counts: { "manteau-hiver": 1, douillette: 1 } }, null) }));
  assert.equal(big.pressingCents, 10 * 400, "4 000 + 11 790 dépassent 100 $ : la collecte est offerte");
});

test("la facture et le courriel d'une commande : une ligne par article, TPS et TVQ, jamais le coût du nettoyeur", () => {
  const cleaning = N.freezeCleaning({ counts: { chemise: 2, veston: 1 }, express: true, costCents: 1234 }, null);
  const p = order({ cleaning });
  const lines = pickupInvoiceLines(p, TZ);
  assert.ok(lines.some((l) => l.label === "Nettoyage · Chemise" && l.qty === 2 && l.unitCents === 695));
  assert.ok(lines.some((l) => l.label === "Nettoyage express"));
  const mail = pickupEmail(emailData(p, TZ, "CAD"), "confirmed");
  const all = `${mail.subject}\n${mail.html}\n${mail.text}`;
  for (const bit of ["Nettoyage · Veston", "TPS (5\u00a0%)", "TVQ (9,975\u00a0%)"]) {
    assert.ok(all.includes(bit) || all.includes(bit.replace(/\u00a0/g, " ")), bit);
  }
  assert.doesNotMatch(all, /12,34|Coût nettoyeur|costCents/, "le coût du nettoyeur ne part jamais au client");
  const en = pickupEmail(emailData(order({ locale: "en", cleaning }), TZ, "CAD"), "confirmed");
  assert.match(en.text, /Cleaning · Suit jacket/);
  assert.match(en.text, /GST \(5%\)/);
});

test("la page : « Prix avant taxes (TPS et TVQ en sus) » en tête, « + taxes » à chaque prix, les cinq conditions", () => {
  assert.equal(cleaningFr.taxNote, "Prix avant taxes (TPS et TVQ en sus)");
  assert.equal(cleaningEn.taxNote, "Prices before taxes (GST and QST extra)");
  assert.equal(cleaningFr.plusTax, "+ taxes");
  assert.equal(cleaningEn.plusTax, "+ taxes");
  const page = readFileSync("src/components/cleaning/CleaningPage.tsx", "utf8");
  assert.match(page, /t\.taxNote/);
  assert.match(page, /t\.plusTax/);
  assert.match(cleaningFr.delay, /\{days\}.*\{express\}.*\{percent\}/);
  assert.match(cleaningFr.pickup, /\{feeA\}.*\{feeB\}.*\{free\}/, "les frais viennent de l'onglet Collectes");
  assert.match(cleaningFr.redo, /\{days\}/);
  const plans = N.CLEANING_PLAN_KEYS.map((k) => PLANS.find((p) => p.key === k).fr.name);
  assert.deepEqual(plans, ["Premium Plus", "VIP", "Prestige"]);
  for (const k of Object.keys(cleaningFr)) assert.ok(k in cleaningEn, `l'anglais suit : ${k}`);
});

test("les textes du nettoyage : en « nous », sans chiffre écrit, sans « ! » ni « à la main »", () => {
  for (const t of [cleaningFr, cleaningEn]) {
    for (const v of Object.values(t)) {
      assert.doesNotMatch(v, /!|\bje\b|\bmon\b|\bma\b|\bmes\b|à la main|by hand/i, v);
      assert.doesNotMatch(v, /\d/, `aucun chiffre en dur : ${v}`);
    }
  }
});

test("la collecte n'a plus qu'un prix pour une chemise nettoyée : plus de colonne « Lavage », un lien vers la grille", () => {
  const page = readFileSync("src/app/[locale]/collecte/page.tsx", "utf8");
  assert.doesNotMatch(page, /withWash|washOption|washCents/);
  assert.match(page, /CleaningLink/);
  for (const l of ["fr", "en"]) {
    const p = getPickupText(l);
    assert.doesNotMatch(JSON.stringify(p), /lavage|washing/i, `${l} : le lavage est devenu le nettoyage`);
    assert.doesNotMatch(p.plans.options, /\{wash\}|\{sheetWash\}/);
  }
  const form = readFileSync("src/components/pickup/PickupPlanForm.tsx", "utf8");
  assert.doesNotMatch(form, /setWash|washPlanHelp/, "plus de lavage dans les nouveaux abonnements collecte");
  assert.match(readFileSync("src/lib/pickup-plans.ts", "utf8"), /const wash = false;/, "le serveur aussi");
});

test("liens : le pied de page, Tarifs et la collecte ; ni le menu, ni l'accueil", () => {
  assert.match(readFileSync("src/components/SiteFooter.tsx", "utf8"), /t\.footer\.cleaning/);
  assert.match(readFileSync("src/app/[locale]/tarifs/page.tsx", "utf8"), /<CleaningLink/);
  assert.match(readFileSync("src/app/[locale]/collecte/page.tsx", "utf8"), /<CleaningLink/);
  assert.doesNotMatch(readFileSync("src/components/SiteHeader.tsx", "utf8"), /nettoyage|cleaning/i);
  const home = readFileSync("src/app/[locale]/page.tsx", "utf8");
  assert.doesNotMatch(home, /Cleaning|nettoyage/);
});

/* Les fichiers d'un dossier, récursivement. */
const walk = (dir) => readdirSync(dir).flatMap((f) => {
  const p = `${dir}/${f}`;
  return statSync(p).isDirectory() ? walk(p) : [p];
});

test("le coût du nettoyeur reste dans l'admin : ni page, ni courriel, ni texto, ni llms.txt", () => {
  const client = [...walk("src/app/[locale]"), ...walk("src/components/cleaning"), ...walk("src/components/pickup"),
    "src/lib/i18n/cleaning.ts", "src/lib/i18n/pickup.ts", "src/lib/email.ts", "src/lib/sms.ts", "src/lib/llms.ts", "src/lib/seo.ts",
    "src/lib/i18n/fr.ts", "src/lib/i18n/en.ts"];
  for (const f of client) {
    const s = readFileSync(f, "utf8");
    assert.doesNotMatch(s, /costCents|Coût nettoyeur|cleaningMargin/, `${f} : le coût du nettoyeur reste dans l'admin`);
  }
});

test("le suivi de sécurité ne lit jamais le nettoyage ni un montant", () => {
  for (const f of ["src/lib/safety.ts", "src/lib/safety-shared.ts", ...walk("src/app/suivi"), ...walk("src/components/safety")]) {
    assert.doesNotMatch(readFileSync(f, "utf8"), /cleaning|nettoyage/i, f);
  }
});

let failed = 0;
for (const [name, fn] of tests) {
  try { await fn(); console.log(`  ✓ ${name}`); }
  catch (e) { failed++; console.log(`✗ ${name}\n  ${e.message.split("\n").join("\n  ")}`); }
}
if (failed) { console.log(`\n${failed} test(s) du nettoyage en échec.`); process.exit(1); }
console.log(`\n${tests.length} tests du nettoyage réussis.`);
