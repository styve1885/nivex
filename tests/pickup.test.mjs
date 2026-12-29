/**
 * La collecte et livraison (6 décembre 2026) : le montant (pièces, lavage,
 * cintre, frais, gratuité dès 100 $), les zones (le début le plus long
 * l'emporte, Laval et l'Ontario dehors), les créneaux (vendredi et dimanche
 * toute la journée, les autres soirs), la livraison (24 heures sans lavage,
 * 3 jours avec), la lecture prudente des réglages, et les textes : en
 * « nous », signés « L'équipe NIVEX », jamais « à la main ».
 * La base se rejoue sur le banc (tools/local/scenario-collectes.mjs).
 *
 * Exécution : npx tsx tests/pickup.test.mjs
 */
import assert from "node:assert/strict";

const S = await import("../src/lib/pickup-shared.ts");
const { getPickupText } = await import("../src/lib/i18n/pickup.ts");
const { SMS } = await import("../src/lib/sms.ts");
const { pickupEmail, pickupPlanEmail } = await import("../src/lib/email.ts");
const { fr } = await import("../src/lib/i18n/fr.ts");
const { en } = await import("../src/lib/i18n/en.ts");

const C = S.DEFAULT_PICKUP_CONFIG;
const TZ = "America/Toronto";
const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const quote = (counts, o = {}) => S.quotePickup(counts, C.products, { wash: false, hanger: false, zone: "A", ...o }, C);

test("le montant : chaque pièce à son prix, les frais de la zone sous 100 $", () => {
  const q = quote({ chemise: 10, pantalon: 2 });
  assert.equal(q.subtotalCents, 10 * 400 + 2 * 600);
  assert.equal(q.feeCents, 800);
  assert.equal(q.totalCents, 5200 + 800);
  assert.equal(quote({ chemise: 10, pantalon: 2 }, { zone: "B" }).feeCents, 2000);
});

test("la collecte et la livraison sont offertes dès 100 $ de commande", () => {
  assert.equal(quote({ chemise: 25 }).feeCents, 0);
  assert.equal(quote({ chemise: 25 }, { zone: "B" }).totalCents, 10000);
  assert.equal(quote({ chemise: 24 }).feeCents, 800);
});

test("le lavage s'ajoute par pièce, sans limite ; l'artisan peut en inscrire moins", () => {
  const q = quote({ chemise: 10, "parure-queen": 1 }, { wash: true });
  assert.equal(q.washCount, 11);
  assert.equal(q.lines.find((l) => l.kind === "wash").amountCents, 10 * 250 + 300);
  const big = quote({ chemise: 300 }, { wash: true });
  assert.equal(big.washCount, 300);
  const fewer = quote({ chemise: 10 }, { wash: true, washCount: 4 });
  assert.equal(fewer.washCount, 4);
  assert.equal(fewer.lines.find((l) => l.kind === "wash").amountCents, 1000);
});

test("les prix du 7 décembre 2026 : chemise à 4 $, lavage à 2,50 $, parure à 3 $", () => {
  const p = Object.fromEntries(C.products.map((x) => [x.key, x]));
  assert.equal(p.chemise.priceCents, 400);
  assert.equal(p.chemise.washCents, 250);
  assert.equal(p["parure-queen"].washCents, 300);
  const q = quote({ chemise: 3, "parure-double": 1 }, { wash: true });
  assert.equal(q.subtotalCents, 3 * 400 + 2200 + 3 * 250 + 300);
  // La migration : seulement les anciens prix, le reste intact ; rien sans réglage enregistré.
  const saved = { ...C, products: C.products.map((x) => ({ ...x, priceCents: x.key === "chemise" ? 500 : x.priceCents,
    washCents: x.linen && x.key.startsWith("parure") ? 300 : x.key === "polo" ? 200 : 150 })) };
  const after = S.repricePickup2026(saved);
  const a = Object.fromEntries(after.products.map((x) => [x.key, x]));
  assert.equal(a.chemise.priceCents, 400);
  assert.equal(a.chemise.washCents, 250);
  assert.equal(a.polo.washCents, 200, "un prix choisi par l'artisan reste");
  assert.equal(a["parure-queen"].washCents, 300);
  assert.equal(S.repricePickup2026(after), null);
  assert.equal(S.repricePickup2026(null), null);
  assert.equal(S.repricePickup2026({ products: [{ key: "chemise", priceCents: 450, washCents: 175 }] }), null);
});

test("le cintre : plafonné par commande, jamais pour un drap ni une nappe", () => {
  const q = quote({ chemise: 14, "nappe-grande": 3 }, { hanger: true });
  assert.equal(q.hangerCount, C.hangerMax);
  const linen = quote({ "nappe-petite": 4 }, { hanger: true });
  assert.equal(linen.hangerCount, 0);
  assert.equal(linen.lines.some((l) => l.kind === "hanger"), false);
});

test("les nappes à 8, 12 et 15 $", () => {
  const price = (k) => C.products.find((p) => p.key === k).priceCents;
  assert.deepEqual([price("nappe-petite"), price("nappe-moyenne"), price("nappe-grande")], [800, 1200, 1500]);
});

test("les zones : Rive-Sud et centre de l'île en A, le reste de l'île en B, Laval dehors", () => {
  assert.equal(S.pickupZone("j4k 1a1", C), "A");
  assert.equal(S.pickupZone("H2X 1Y4", C), "A");
  assert.equal(S.pickupZone("H4G 1A1", C), "A"); // le début le plus long l'emporte sur H4
  assert.equal(S.pickupZone("H4A 1A1", C), "B");
  assert.equal(S.pickupZone("H1A 0A1", C), "B");
  assert.equal(S.pickupZone("H9R 1A1", C), "B");
  assert.equal(S.pickupZone("H7N 1A1", C), null);
  assert.equal(S.pickupZone("K1A 0A1", C), null);
  assert.equal(S.pickupZone("J4", C), null);
  const places = S.servedPlaces(C);
  assert.equal(places.montreal, true);
  assert.deepEqual(places.towns, ["Longueuil", "Saint-Lambert", "Brossard", "Greenfield Park", "Saint-Hubert"]);
});

test("toute l'île de Montréal est desservie", () => {
  for (const fsa of ["H1", "H2", "H3", "H4", "H5", "H8", "H9"]) {
    for (const l of "ABCDEGHJKLMNPRSTVWXYZ") {
      assert.ok(S.pickupZone(`${fsa}${l}1A1`, C), `${fsa}${l}`);
    }
  }
});

test("les créneaux : vendredi et dimanche toute la journée, 17 h 30 – 21 h 30 les autres jours", () => {
  const on = (d) => S.windowsOn(d, C.pickupWindows).map((w) => `${w.start}-${w.end}`);
  assert.deepEqual(on("2026-12-11"), ["09:00-13:00", "13:00-17:30", "17:30-21:30"]); // vendredi
  assert.deepEqual(on("2026-12-13"), ["09:00-13:00", "13:00-17:30", "17:30-21:30"]); // dimanche
  for (const d of ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-12"]) assert.deepEqual(on(d), ["17:30-21:30"]);
  assert.ok(S.isPickupWindow({ date: "2026-12-07", start: "17:30", end: "21:30" }, C.pickupWindows));
  assert.ok(!S.isPickupWindow({ date: "2026-12-07", start: "09:00", end: "13:00" }, C.pickupWindows));
  assert.ok(!S.isPickupWindow({ date: "7 déc", start: "17:30", end: "21:30" }, C.pickupWindows));
});

test("les créneaux proposés respectent le préavis et l'horizon", () => {
  const now = S.slotSpan({ date: "2026-12-06", start: "10:00", end: "10:00" }, TZ).start; // dimanche, 10 h
  const slots = S.pickupSlots(C, "2026-12-06", now, TZ);
  assert.deepEqual(slots[0], { date: "2026-12-06", start: "13:00", end: "17:30" });
  assert.equal(slots.some((s) => s.date === "2026-12-06" && s.start === "09:00"), false);
  const last = slots[slots.length - 1].date;
  assert.ok(last <= "2026-12-27", last);
});

test("la livraison : 24 heures sans lavage", () => {
  const d = (date, start, end) => S.deliveryFor({ date, start, end }, false, C, TZ);
  assert.deepEqual(d("2026-12-07", "17:30", "21:30"), { date: "2026-12-08", start: "17:30", end: "21:30" });
  assert.deepEqual(d("2026-12-11", "09:00", "13:00"), { date: "2026-12-12", start: "17:30", end: "21:30" });
  assert.deepEqual(d("2026-12-12", "17:30", "21:30"), { date: "2026-12-13", start: "17:30", end: "21:30" });
  assert.deepEqual(d("2026-12-13", "09:00", "13:00"), { date: "2026-12-14", start: "17:30", end: "21:30" });
});

/* Avec nettoyage (29 décembre 2026) : le premier créneau du quatrième jour
   ouvrable, samedi et dimanche sautés (« 3 à 4 jours ouvrables »). */
test("la livraison : 4 jours ouvrables avec nettoyage", () => {
  const d = (date, start, end) => S.deliveryFor({ date, start, end }, true, C, TZ);
  assert.deepEqual(d("2026-12-07", "17:30", "21:30"), { date: "2026-12-11", start: "09:00", end: "13:00" }, "lundi → vendredi");
  assert.deepEqual(d("2026-12-11", "17:30", "21:30"), { date: "2026-12-17", start: "17:30", end: "21:30" }, "vendredi → jeudi");
  assert.deepEqual(d("2026-12-13", "13:00", "17:30"), { date: "2026-12-17", start: "17:30", end: "21:30" }, "dimanche → jeudi");
  assert.equal(S.addBusinessDays("2026-12-24", 4), "2026-12-30", "les Fêtes ne sont pas fermées : seuls samedi et dimanche sautent");
});

test("les réglages se relisent avec prudence", () => {
  assert.deepEqual(S.cleanPickupConfig(null), C);
  assert.deepEqual(S.cleanPickupConfig("n'importe quoi"), C);
  const c = S.cleanPickupConfig({ ...C, feeACents: -5, hangerMax: "abc", zoneA: ["j4k", "zz9", "H2"], products: [{ key: "veston", fr: "Veston", en: "Jacket", priceCents: 900, washCents: 0, linen: false, active: true }] });
  assert.equal(c.feeACents, C.feeACents);
  assert.equal(c.hangerMax, C.hangerMax);
  assert.deepEqual(c.zoneA, ["J4K", "H2"]);
  assert.equal(c.products.length, 1);
  assert.equal(c.products[0].fr, "Veston");
  assert.ok(S.pickupConfigProblems({ ...C, zoneB: [...C.zoneB, "H2"] }).some((p) => p.includes("H2")));
  assert.deepEqual(S.cleanCounts({ chemise: 3, inconnu: 4, pantalon: -1, polo: "2" }, C.products), { chemise: 3, polo: 2 });
});

test("le message hors zone donne le téléphone de la maison", () => {
  assert.match(getPickupText("fr").form.outOfZone, /Cette adresse est hors de notre zone pour l'instant\. Écrivez-nous ou appelez-nous au \{phone\}\./);
  assert.match(getPickupText("en").form.outOfZone, /\{phone\}/);
});

/* Les textes au client : en « nous », signés par l'équipe, jamais « à la main ». */
const FIRST_PERSON = /(^|[\s«(])((je|me|mon|ma|mes|moi)(?=[\s,.;:!?»)])|[jm]['’])/i;
/* La voix du client, approuvée : la case qu'il coche. */
const CLIENT_VOICE = [/Mes vêtements sont propres et secs/, /^J'accepte/, /^I accept/];

function strings(v, out = []) {
  if (typeof v === "string") out.push(v);
  else if (typeof v === "function") { /* ignorée */ } else if (v && typeof v === "object") for (const x of Object.values(v)) strings(x, out);
  return out;
}

test("les textes de la collecte parlent en « nous »", () => {
  for (const l of ["fr", "en"]) {
    for (const s of strings(getPickupText(l))) {
      if (CLIENT_VOICE.some((r) => r.test(s))) continue;
      if (l === "fr") assert.doesNotMatch(s, FIRST_PERSON, s);
      else assert.doesNotMatch(s, /\b(I|I'll|I'm|my|me)\b/, s);
    }
  }
  const when = "vendredi 11 décembre, entre 17 h 30 et 21 h 30";
  const texts = ["fr", "en"].flatMap((l) => [
    SMS.pickupConfirmed(l, when), SMS.pickupReminder(l, "entre 17 h 30 et 21 h 30", false),
    SMS.pickupReady(l, when), SMS.pickupDeliveryMoved(l, when), SMS.pickupCancelled(l, when),
  ]);
  for (const t of texts) {
    assert.match(t, /(L'équipe NIVEX|The NIVEX team)$/, t);
    assert.doesNotMatch(t.replace(/Répondez STOP|Reply STOP/g, ""), FIRST_PERSON, t);
  }
});

test("les courriels de la collecte sont signés « L'équipe NIVEX »", () => {
  const d = {
    locale: "fr", ref: "C-TEST", name: "Julie Exemple", pickupText: "lundi 7 décembre, entre 17 h 30 et 21 h 30",
    deliveryText: "mardi 8 décembre, entre 17 h 30 et 21 h 30", address: "123, rue Exemple, Longueuil J4K 1A1",
    dropoff: "door", dropoffNote: null, wash: false, hanger: false, perfume: false, starch: false,
    lines: [], totalText: "70,00 $", manageUrl: null, phone: "450-367-6231",
  };
  for (const kind of ["confirmed", "reminder", "ready", "delivery_moved", "cancelled"]) {
    for (const locale of ["fr", "en"]) {
      const m = pickupEmail({ ...d, locale }, kind);
      assert.match(m.text, locale === "fr" ? /L'équipe NIVEX/ : /The NIVEX team/, `${kind} ${locale}`);
      assert.doesNotMatch(m.text, /à la main|by hand/i, `${kind} ${locale}`);
    }
  }
});

test("« à la main » ne s'écrit nulle part dans ce que lit le client", () => {
  for (const s of [...strings(fr), ...strings(en), ...strings(getPickupText("fr")), ...strings(getPickupText("en"))]) {
    assert.doesNotMatch(s, /à la main|by hand|handmade|fait main/i, s);
  }
});

test("les conditions et la politique décrivent la collecte", () => {
  const terms = fr.legal.terms.sections.find((s) => s.title === "La collecte et livraison");
  assert.ok(terms);
  const all = [...terms.body, ...terms.list].join(" ");
  for (const bit of ["nettoyage à sec seulement", "étiquette d'entretien", "photographiés", "30 jours", "indemnisons entièrement"]) assert.ok(all.includes(bit), bit);
  assert.ok(en.legal.terms.sections.some((s) => s.title === "Pickup and delivery"));
  assert.ok(fr.legal.privacy.sections.some((s) => (s.list ?? []).some((x) => x.startsWith("Collecte et livraison —"))));
  assert.ok(fr.legal.privacy.sections.some((s) => (s.list ?? []).some((x) => x.includes("90 jours après la livraison"))));
  assert.ok(en.legal.privacy.sections.some((s) => (s.list ?? []).some((x) => x.includes("90 days after delivery"))));
});

/* ============================ Les abonnements collecte ============================ */

const plan = (key) => C.plans.find((p) => p.key === key);

test("les quatre formules du 7 décembre 2026 : pièces, rythme, prix par mois de quatre semaines", () => {
  assert.deepEqual(C.plans.map((p) => [p.key, p.fr, p.shirts, p.sheets, p.everyWeeks, p.monthCents]), [
    ["collecte-10", "Collecte 10", 5, 0, 2, 5000],
    ["collecte-20", "Collecte 20", 5, 0, 1, 10000],
    ["collecte-40", "Collecte 40", 10, 0, 1, 17500],
    ["collecte-maison", "Collecte Maison", 10, 1, 1, 26000],
  ]);
  assert.deepEqual(S.planMonthPieces(plan("collecte-10")), { shirts: 10, sheets: 0 });
  assert.deepEqual(S.planMonthPieces(plan("collecte-20")), { shirts: 20, sheets: 0 });
  assert.deepEqual(S.planMonthPieces(plan("collecte-40")), { shirts: 40, sheets: 0 });
  assert.deepEqual(S.planMonthPieces(plan("collecte-maison")), { shirts: 40, sheets: 4 });
  assert.equal(S.passagesPerCycle(plan("collecte-10")), 2);
  assert.equal(S.passagesPerCycle(plan("collecte-20")), 4);
  assert.equal(C.planFeeACents, 0);
  assert.equal(C.planFeeBCents, 1000);
  assert.equal(C.planPantsCents, 200);
  assert.equal(C.planWashCents, 250);
  assert.equal(C.planSheetWashCents, 300);
});

test("le montant d'un mois : la formule, puis les options et les frais de chaque passage", () => {
  const none = { pants: 0, wash: false, hanger: false };
  assert.equal(S.quotePlan(plan("collecte-20"), none, "A", C).cycleCents, 10000, "zone A : comprises");
  assert.equal(S.quotePlan(plan("collecte-20"), none, "B", C).cycleCents, 10000 + 4 * 1000, "zone B : 10 $ par passage");
  assert.equal(S.quotePlan(plan("collecte-10"), none, "B", C).cycleCents, 5000 + 2 * 1000, "aux deux semaines : 2 passages");
  /* 2 pantalons sur 5 chemises, chaque semaine : 8 pantalons dans le mois. */
  const q = S.quotePlan(plan("collecte-20"), { pants: 2, wash: true, hanger: true }, "A", C);
  assert.equal(q.lines.find((l) => l.key === "pants").qty, 8);
  assert.equal(q.lines.find((l) => l.key === "wash").amountCents, 20 * 250);
  assert.equal(q.lines.find((l) => l.key === "hanger").amountCents, 20 * 100);
  assert.equal(q.cycleCents, 10000 + 8 * 200 + 20 * 250 + 20 * 100);
  /* La parure se lave à 3 $ et ne va jamais sur cintre. */
  const m = S.quotePlan(plan("collecte-maison"), { pants: 0, wash: true, hanger: true }, "B", C);
  assert.equal(m.lines.find((l) => l.key === "sheet-wash").amountCents, 4 * 300);
  assert.equal(m.lines.find((l) => l.key === "wash").amountCents, 40 * 250);
  assert.equal(m.lines.find((l) => l.key === "hanger").qty, 40);
  assert.equal(m.cycleCents, 26000 + 4 * 300 + 40 * 250 + 40 * 100 + 4 * 1000);
  /* Plus de pantalons que de chemises : ramené au nombre de chemises. */
  assert.deepEqual(S.passagePieces(plan("collecte-20"), 9), { shirts: 0, pants: 5, sheets: 0 });
});

test("les passages : le même jour chaque semaine ou aux deux semaines, et un passage annulé prolonge le mois", () => {
  assert.deepEqual(S.passageDates("2026-12-14", 1, 5), ["2026-12-14", "2026-12-21", "2026-12-28", "2027-01-04", "2027-01-11"]);
  assert.deepEqual(S.passageDates("2026-12-14", 2, 3), ["2026-12-14", "2026-12-28", "2027-01-11"]);
  const r = S.passageRanks(["picked", "cancelled", "booked", "booked", "booked", "booked"], 4);
  assert.equal(r[1], null);
  assert.deepEqual(r[4], { cycle: 1, pos: 4 }, "le 4e passage effectif ferme le mois");
  assert.deepEqual(r[5], { cycle: 2, pos: 1 }, "le mois suivant part un passage plus tard");
});

test("les réglages des formules se relisent : un réglage sans formules prend celles du code", () => {
  const c = S.cleanPickupConfig({ products: C.products });
  assert.equal(c.plans.length, 4);
  const d = S.cleanPickupConfig({ plans: [{ key: "x1", fr: "X", shirts: 3, everyWeeks: 7, monthCents: 1234 }, { key: "vide", fr: "Vide", shirts: 0, sheets: 0 }] });
  assert.deepEqual(d.plans.map((p) => [p.key, p.everyWeeks, p.monthCents]), [["x1", 1, 1234]]);
});

test("les courriels de l'abonnement collecte : « nous », signés, le premier passage ne fait que ramasser", () => {
  const d = {
    locale: "fr", name: "Jeanne Exemple", ref: "CLA-TEST", plan: "Collecte 20", rhythm: "chaque lundi, entre 17 h 30 et 21 h 30",
    passageText: "lundi 14 décembre, entre 17 h 30 et 21 h 30", firstPassage: true, address: "1 rue Exemple, J4K 1A1",
    dropoff: "À la porte", options: "Sans lavage · Plié sur carton", lines: [{ label: "Collecte 20 · 4 passages", qty: 1, amount: "100 $" }], total: "100 $",
  };
  for (const locale of ["fr", "en"]) {
    for (const kind of ["confirmed", "reminder", "cancelled", "ended"]) {
      const m = pickupPlanEmail({ ...d, locale }, kind);
      assert.match(m.text, locale === "fr" ? /L'équipe NIVEX/ : /The NIVEX team/, `${kind} ${locale}`);
      assert.doesNotMatch(m.text + m.subject, /!|\bje\b|\bmon\b|\bma\b|à la main|by hand/i, `${kind} ${locale}`);
    }
  }
  assert.match(pickupPlanEmail(d, "confirmed").text, /Le premier passage ne fait que ramasser/);
  assert.match(pickupPlanEmail({ ...d, payNow: true, firstPassage: false }, "reminder").text, /Le mois se règle à ce passage/);
  assert.match(pickupPlanEmail({ ...d, firstPassage: false }, "reminder").text, /rapportons vos vêtements repassés/);
  for (const l of ["fr", "en"]) {
    for (const t of [SMS.pickupPlanConfirmed(l, "Collecte 20", "lundi"), SMS.pickupPlanReminder(l, "entre 17 h 30 et 21 h 30", false, true),
      SMS.pickupPlanCancelled(l, "lundi"), SMS.pickupPlanEnded(l, "Collecte 20")]) {
      assert.doesNotMatch(t, /!|—/, t);
      assert.match(t, l === "fr" ? /L'équipe NIVEX$/ : /The NIVEX team$/, t);
    }
  }
});

test("les textes des abonnements collecte : aucun chiffre écrit à la main, le français a son anglais", () => {
  const fr_ = getPickupText("fr").plans, en_ = getPickupText("en").plans;
  assert.deepEqual(Object.keys(en_).sort(), Object.keys(fr_).sort());
  assert.deepEqual(Object.keys(en_.form).sort(), Object.keys(fr_.form).sort());
  for (const s of [...strings(fr_), ...strings(en_)]) {
    assert.doesNotMatch(s, /\d\s?\$|\$\s?\d|!/, s);
  }
  assert.ok(fr.legal.terms.sections.find((s) => s.title === "La collecte et livraison").list.some((x) => x.startsWith("Abonnement collecte")));
  assert.ok(fr.legal.privacy.sections.some((s) => (s.list ?? []).some((x) => x.includes("Un abonnement collecte"))));
  assert.ok(en.legal.privacy.sections.some((s) => (s.list ?? []).some((x) => x.includes("A pickup subscription"))));
});

let failed = 0;
for (const [name, fn] of tests) {
  try { await fn(); } catch (e) { failed++; console.error(`✗ ${name}\n  ${e.message}`); }
}
if (failed) { console.error(`${failed} test(s) de collecte en échec.`); process.exit(1); }
console.log(`${tests.length} tests de collecte réussis.`);
