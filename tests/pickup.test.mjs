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
const { pickupEmail } = await import("../src/lib/email.ts");
const { fr } = await import("../src/lib/i18n/fr.ts");
const { en } = await import("../src/lib/i18n/en.ts");

const C = S.DEFAULT_PICKUP_CONFIG;
const TZ = "America/Toronto";
const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const quote = (counts, o = {}) => S.quotePickup(counts, C.products, { wash: false, hanger: false, zone: "A", ...o }, C);

test("le montant : chaque pièce à son prix, les frais de la zone sous 100 $", () => {
  const q = quote({ chemise: 10, pantalon: 2 });
  assert.equal(q.subtotalCents, 10 * 500 + 2 * 600);
  assert.equal(q.feeCents, 800);
  assert.equal(q.totalCents, 6200 + 800);
  assert.equal(quote({ chemise: 10, pantalon: 2 }, { zone: "B" }).feeCents, 2000);
});

test("la collecte et la livraison sont offertes dès 100 $ de commande", () => {
  assert.equal(quote({ chemise: 20 }).feeCents, 0);
  assert.equal(quote({ chemise: 20 }, { zone: "B" }).totalCents, 10000);
  assert.equal(quote({ chemise: 19 }).feeCents, 800);
});

test("le lavage s'ajoute par pièce, sans limite ; l'artisan peut en inscrire moins", () => {
  const q = quote({ chemise: 10, "parure-queen": 1 }, { wash: true });
  assert.equal(q.washCount, 11);
  assert.equal(q.lines.find((l) => l.kind === "wash").amountCents, 10 * 150 + 300);
  const big = quote({ chemise: 300 }, { wash: true });
  assert.equal(big.washCount, 300);
  const fewer = quote({ chemise: 10 }, { wash: true, washCount: 4 });
  assert.equal(fewer.washCount, 4);
  assert.equal(fewer.lines.find((l) => l.kind === "wash").amountCents, 600);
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

test("la livraison : 3 jours avec lavage", () => {
  const d = (date, start, end) => S.deliveryFor({ date, start, end }, true, C, TZ);
  assert.deepEqual(d("2026-12-07", "17:30", "21:30"), { date: "2026-12-10", start: "17:30", end: "21:30" });
  assert.deepEqual(d("2026-12-11", "17:30", "21:30"), { date: "2026-12-14", start: "17:30", end: "21:30" });
  assert.deepEqual(d("2026-12-13", "13:00", "17:30"), { date: "2026-12-16", start: "17:30", end: "21:30" });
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

let failed = 0;
for (const [name, fn] of tests) {
  try { await fn(); } catch (e) { failed++; console.error(`✗ ${name}\n  ${e.message}`); }
}
if (failed) { console.error(`${failed} test(s) de collecte en échec.`); process.exit(1); }
console.log(`${tests.length} tests de collecte réussis.`);
