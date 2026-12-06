/**
 * Les partenaires (5 décembre 2026), rejoués par le vrai code sur la base
 * locale, Google et Twilio simulés (tests/tools/fake-google.mjs) : rien ne
 * sort du conteneur.
 *
 *   node tools/local/neon-relay.mjs &
 *   bash -c 'source tools/local/env.sh && npx tsx tools/local/scenario-partenaires.mjs'
 *
 * Un partenaire TEST : la vérification publique du code, une séance réservée
 * avec le code (en minuscules), une autre avec un code inconnu (elle passe,
 * sans lien), un second code pour le même client (le premier partenaire
 * reste), un abonné VIP recommandé (prime en attente au 1er paiement, à
 * verser au 2ᵉ, puis versée), un Forfait Cortège inscrit à la main, un
 * partenaire désactivé, la correction par l'artisan, et le bilan PDF du mois.
 * Tout s'efface à la fin ; `KEEP=1` garde tout pour regarder l'admin.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";

const { fakeGoogle } = await import("../../tests/tools/fake-google.mjs");
const { sql, ensureSchema } = await import("../../src/lib/db.ts");
const { encrypt } = await import("../../src/lib/crypto.ts");
const { fromWall, dateKey, addDaysToKey, weekdayOfKey } = await import("../../src/lib/time.ts");
const { createBooking } = await import("../../src/lib/bookings.ts");
const subs = await import("../../src/lib/subscriptions.ts");
const p = await import("../../src/lib/partners.ts");
const { firstNameInitial } = await import("../../src/lib/partners-shared.ts");
const { renderPartnerReport } = await import("../../src/lib/partner-pdf.ts");
const { GET: checkCode } = await import("../../src/app/api/partner-code/route.ts");
const { NextRequest } = await import("next/server");

const TZ = "America/Toronto";
const HOST = "localhost:3000";
const OUT = process.env.OUT ?? "/tmp/nivex-partenaires";
const EMAILS = ["julie.test@example.com", "marc.test@example.com", "paul.test@example.com", "anne.test@example.com"];
process.env.SMS_OWNER_TO = "+15145550199";

const g = fakeGoogle({ tz: TZ });
g.route(/^https:\/\/api\.twilio\.com\//, () => new Response(JSON.stringify({ sid: `SM${randomBytes(16).toString("hex")}`, status: "queued" }),
  { status: 201, headers: { "content-type": "application/json" } }));
g.install();

const ymd = (key) => Object.fromEntries(key.split("-").map((x, i) => [["year", "month", "day"][i], Number(x)]));
const at = (key, h, m = 0) => fromWall({ ...ymd(key), hour: h, minute: m }, TZ);
const today = dateKey(new Date(), TZ);
const next = (weekday, from = 3) => { let k = addDaysToKey(today, from); while (weekdayOfKey(k) !== weekday) k = addDaysToKey(k, 1); return k; };
const MON = next(1), TUE = next(2), WED = next(3);
let n = 0;
const step = async (name, fn) => { await fn(); n++; console.log(`  ✓ ${name}`); };
const valid = async (code) => (await (await checkCode(new NextRequest(`http://${HOST}/api/partner-code?code=${encodeURIComponent(code)}`))).json()).valid;
const link = async (email) => (await sql()`SELECT l.*, pa.code FROM nivex_partner_clients l JOIN nivex_partners pa ON pa.id = l.partner_id
  WHERE lower(l.client_email) = ${email}`)[0] ?? null;
const book = (name, email, key, code) => createBooking({
  locale: "fr", units: [], name, email, phone: "514 555-0123", address: "8, rue de l'Essai", city: "Saint-Lambert", postalCode: "J4P 1A1",
  startsAt: at(key, 18).toISOString(), consent: true, board: "yes", partnerCode: code,
}, HOST);

await ensureSchema();
await sql()`INSERT INTO nivex_settings (id) VALUES (1) ON CONFLICT DO NOTHING`;
const HOURS = [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, enabled: true, open: day === 0 || day === 5 || day === 6 ? "07:00" : "18:00", close: "22:00" }));
await sql()`UPDATE nivex_settings SET refresh_token = ${encrypt("jeton-essai")}, owner_email = 'artisan@example.com', calendar_id = 'primary',
  paused = false, horizon_days = 90, lead_hours = 24, buffer_minutes = 30, slot_step = 30, min_minutes = 120,
  hours = ${JSON.stringify(HOURS)}::jsonb, hours_change = NULL WHERE id = 1`;
async function clean() {
  await sql()`DELETE FROM nivex_partner_clients WHERE lower(client_email) = ANY(${EMAILS}::text[])`;
  await sql()`DELETE FROM nivex_bookings WHERE lower(client_email) = ANY(${EMAILS}::text[])`;
  await sql()`DELETE FROM nivex_subscriptions WHERE lower(client_email) = ANY(${EMAILS}::text[])`;
  await sql()`DELETE FROM nivex_partners WHERE upper(code) IN ('TEST', 'TEST2')`;
}
await clean();
mkdirSync(OUT, { recursive: true });
console.log("\nLes partenaires, par le vrai code : le partenaire TEST\n");

let test, test2, sub;
try {
  await step("le partenaire TEST, au barème par défaut ; un code saisi en minuscules devient TEST", async () => {
    test = await p.savePartner({ name: "Partenaire Test", code: "test", contactName: "Marc Exemple", phone: "514 555-0123",
      email: "partenaire.test@example.com", active: true, rates: { cortege: 5000, standard: 10000, vip: 20000, prestige: 30000 } });
    assert.equal(test.code, "TEST");
    await assert.rejects(p.savePartner({ name: "Doublon", code: "Test", active: true }), /code_taken/);
  });

  await step("la vérification publique : « test » reconnu, « INCONNU » non, sans jamais dire le nom", async () => {
    assert.equal(await valid("test"), true);
    assert.equal(await valid("INCONNU"), false);
    const body = await (await checkCode(new NextRequest(`http://${HOST}/api/partner-code?code=test`))).text();
    assert.ok(!body.includes("Partenaire Test"));
  });

  await step("une séance réservée avec le code « test » : le client est lié à TEST, le code noté sur la réservation", async () => {
    const b = await book("Julie Exemple", EMAILS[0], MON, "test");
    assert.equal(b.status, "confirmed");
    assert.equal(b.estimateCents, 5000, "première séance à 50 $, comme d'habitude : le code n'ajoute aucun rabais");
    const l = await link(EMAILS[0]);
    assert.equal(l.code, "TEST");
    assert.equal((await sql()`SELECT partner_code FROM nivex_bookings WHERE id = ${b.id}`)[0].partner_code, "TEST");
  });

  await step("un code inconnu ne bloque rien : la séance passe, sans lien", async () => {
    const b = await book("Marc Client", EMAILS[1], TUE, "INCONNU");
    assert.equal(b.status, "confirmed");
    assert.equal(await link(EMAILS[1]), null);
    assert.equal((await sql()`SELECT partner_code FROM nivex_bookings WHERE id = ${b.id}`)[0].partner_code, null);
  });

  await step("le même client revient avec un autre code : il reste lié au premier partenaire", async () => {
    test2 = await p.savePartner({ name: "Partenaire Test 2", code: "TEST2", active: true });
    await book("Julie Exemple", EMAILS[0], WED, "TEST2");
    assert.equal((await link(EMAILS[0])).code, "TEST");
  });

  await step("l'artisan corrige le partenaire d'un client, puis le remet", async () => {
    await p.setClientPartner({ email: EMAILS[0], name: "Julie Exemple", partnerId: test2.id });
    assert.equal((await link(EMAILS[0])).code, "TEST2");
    await p.setClientPartner({ email: EMAILS[0], name: "Julie Exemple", partnerId: test.id });
    assert.equal((await link(EMAILS[0])).code, "TEST");
  });

  await step("un partenaire désactivé : son code n'est plus reconnu", async () => {
    await p.savePartner({ name: "Partenaire Test 2", code: "TEST2", active: false }, test2.id);
    assert.equal(await valid("TEST2"), false);
  });

  await step("un abonné VIP recommandé en ligne avec TEST : séance d'essai de Julie sans prime", async () => {
    let first = addDaysToKey(today, 9);
    while (weekdayOfKey(first) !== 4) first = addDaysToKey(first, 1);
    const full = await subs.createSubscription(subs.SubscriptionInput.parse({
      locale: "fr", planKey: "executif", name: "Paul Exemple", email: EMAILS[2], phone: "514 555-0177",
      address: "12, rue de l'Essai", city: "Saint-Lambert", postalCode: "J4P 1A1",
      startsAt: at(first, 18).toISOString(), consent: true, partnerCode: "TEST",
    }), HOST);
    sub = full.sub.id;
    assert.equal((await link(EMAILS[2])).code, "TEST");
    const clients = await p.listPartnerClients(test.id);
    const julie = clients.find((c) => c.email === EMAILS[0]);
    assert.equal(julie.bonus.status, "none");
    assert.equal(julie.bonus.service, "Séance d'essai");
  });

  await step("1er paiement : en attente ; 2ᵉ paiement : 200 $ à verser ; puis versée", async () => {
    await subs.setPaid(sub, 1, true);
    let paul = (await p.listPartnerClients(test.id)).find((c) => c.email === EMAILS[2]);
    assert.equal(paul.bonus.status, "pending");
    assert.equal(paul.bonus.detail, "1 paiement sur 2");
    await subs.setPaid(sub, 2, true);
    paul = (await p.listPartnerClients(test.id)).find((c) => c.email === EMAILS[2]);
    assert.equal(paul.bonus.status, "due");
    assert.equal(paul.bonus.cents, 20000);
    assert.equal(paul.bonus.service, "Abonnement VIP");
    await p.markBonusPaid(paul.id);
    paul = (await p.listPartnerClients(test.id)).find((c) => c.email === EMAILS[2]);
    assert.equal(paul.bonus.status, "paid");
    await assert.rejects(p.setClientPartner({ email: EMAILS[2], name: "Paul Exemple", partnerId: test2.id }), /bonus_paid/);
  });

  await step("un Forfait Cortège inscrit à la main : 50 $ à verser quand la séance est faite", async () => {
    await p.setClientPartner({ email: EMAILS[3], name: "Anne Exemple", partnerId: test.id });
    const anne = (await p.listPartnerClients(test.id)).find((c) => c.email === EMAILS[3]);
    await p.setCortege({ id: anne.id, date: today, done: false });
    assert.equal((await p.listPartnerClients(test.id)).find((c) => c.id === anne.id).bonus.status, "pending");
    await p.setCortege({ id: anne.id, date: today, done: true });
    const after = (await p.listPartnerClients(test.id)).find((c) => c.id === anne.id);
    assert.equal(after.bonus.status, "due");
    assert.equal(after.bonus.cents, 5000);
  });

  await step("le bilan du mois, en PDF : prénom et initiale seulement", async () => {
    const month = today.slice(0, 7);
    const report = await p.partnerReport(test.id, month, TZ, firstNameInitial);
    assert.equal(report.clients.length, 3);
    assert.equal(report.outstandingCents, 5000);
    const pdf = await renderPartnerReport(report, today);
    const file = `${OUT}/NIVEX-bilan-TEST-${month}.pdf`;
    writeFileSync(file, pdf);
    const t = execFileSync("pdftotext", ["-layout", file, "-"], { encoding: "utf8" }).replace(/[  ]/g, " ");
    for (const s of ["Partenaire Test", "Code TEST", "Julie E.", "Paul E.", "Anne E.", "Abonnement VIP", "200 $", "Forfait Cortège", "50 $"]) {
      assert.ok(t.includes(s), `le bilan dit « ${s} »`);
    }
    for (const s of ["Julie Exemple", "Paul Exemple", ...EMAILS, "514 555-0177"]) assert.ok(!t.includes(s), `le bilan tait « ${s} »`);
    console.log(`     bilan : ${file}`);
  });
} finally {
  if (!process.env.KEEP) await clean();
}
console.log(`\n${n} réussis, 0 échoués.${process.env.KEEP ? " KEEP : les données restent." : " Données de test effacées."}\n`);
process.exit(0);
