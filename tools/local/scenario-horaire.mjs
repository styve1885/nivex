/**
 * Un seul horaire, premier arrivé, premier servi (2 décembre 2026), rejoué
 * par le vrai code sur la base locale, Google et Twilio simulés
 * (tests/tools/fake-google.mjs) : aucun courriel ni texto ne sort.
 *
 *   node tools/local/neon-relay.mjs &
 *   bash -c 'source tools/local/env.sh && npx tsx tools/local/scenario-horaire.mjs'
 *
 * Un vendredi (7 h – 22 h) : un client réserve à domicile de 10 h à 12 h ; une
 * séance entreprise posée par-dessus est refusée ; une autre, de 15 h à 17 h,
 * est inscrite, et la réservation en ligne ne propose plus rien entre 14 h et
 * 18 h (la marge de trajet d'une heure de part et d'autre) ; une marge réglée
 * à 1 h 30 ferme 18 h ; un client qui force 17 h 30 est refusé. Puis
 * l'annulation par l'artisan, « Avertir le client » cochée : courriel et
 * texto, et le créneau libre aussitôt. Tout ce qui a été écrit est effacé, et
 * la marge revient à sa valeur d'avant.
 */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

const { fakeGoogle } = await import("../../tests/tools/fake-google.mjs");
const { sql, ensureSchema } = await import("../../src/lib/db.ts");
const { encrypt } = await import("../../src/lib/crypto.ts");
const { fromWall, dateKey, addDaysToKey, weekdayOfKey } = await import("../../src/lib/time.ts");
const { createBooking, cancelBooking, findById } = await import("../../src/lib/bookings.ts");
const pro = await import("../../src/lib/pro-sessions.ts");
const { GET: schedule } = await import("../../src/app/api/schedule/route.ts");
const { NextRequest } = await import("next/server");

const TZ = "America/Toronto";
const HOST = "localhost:3000";
const EMAIL = "test@example.com";
process.env.SMS_OWNER_TO = "+15145550199";

const texts = [];
const g = fakeGoogle({ tz: TZ });
g.route(/^https:\/\/api\.twilio\.com\//, (url, init) => {
  const form = new URLSearchParams(String(init?.body ?? ""));
  texts.push({ to: form.get("To"), body: form.get("Body") });
  return new Response(JSON.stringify({ sid: `SM${randomBytes(16).toString("hex")}`, status: "queued" }),
    { status: 201, headers: { "content-type": "application/json" } });
});
g.install();
const decode = (s) => s.replace(/=\?UTF-8\?B\?([^?]+)\?=/g, (_, b) => Buffer.from(b, "base64").toString("utf8"));
const mailsTo = (addr) => g.mails.filter((raw) => new RegExp(`^To: (?:.*<)?${addr.replace(/[.]/g, "\\.")}>?$`, "m").test(raw))
  .map((raw) => decode((/^Subject: (.*)$/m.exec(raw) ?? [])[1] ?? ""));

const ymd = (key) => Object.fromEntries(key.split("-").map((x, i) => [["year", "month", "day"][i], Number(x)]));
const at = (key, h, m = 0) => fromWall({ ...ymd(key), hour: h, minute: m }, TZ);
const today = dateKey(new Date(), TZ);
let FRI = addDaysToKey(today, 3);
while (weekdayOfKey(FRI) !== 5) FRI = addDaysToKey(FRI, 1);

let n = 0;
const step = async (name, fn) => { await fn(); n++; console.log(`  ✓ ${name}`); };
async function slots(key) {
  const res = await schedule(new NextRequest(`http://${HOST}/api/schedule?from=${key}&days=1`));
  return (await res.json()).days[0].slots.map((s) => s.time);
}
const toMin = (hm) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3));

await ensureSchema();
await sql()`INSERT INTO nivex_settings (id) VALUES (1) ON CONFLICT DO NOTHING`;
const HOURS = [0, 1, 2, 3, 4, 5, 6].map((day) => ({
  day, enabled: true, open: day === 0 || day === 5 || day === 6 ? "07:00" : "18:00", close: "22:00",
}));
const before = (await sql()`SELECT pro_travel_minutes FROM nivex_settings WHERE id = 1`)[0]?.pro_travel_minutes ?? 60;
await sql()`UPDATE nivex_settings SET refresh_token = ${encrypt("jeton-essai")}, owner_email = 'artisan@example.com',
  calendar_id = 'primary', paused = false, horizon_days = 90, lead_hours = 24, buffer_minutes = 30, slot_step = 30,
  min_minutes = 120, hours = ${JSON.stringify(HOURS)}::jsonb, hours_change = NULL, pro_travel_minutes = 60 WHERE id = 1`;
async function clean() {
  await sql()`DELETE FROM nivex_pro_clients WHERE email = ${EMAIL}`;
  await sql()`DELETE FROM nivex_bookings WHERE client_email = ${EMAIL}`;
  await sql()`UPDATE nivex_settings SET pro_travel_minutes = ${before} WHERE id = 1`;
}
await clean();
await sql()`UPDATE nivex_settings SET pro_travel_minutes = 60 WHERE id = 1`;

console.log(`\nUn seul horaire, par le vrai code : le vendredi ${FRI}\n`);
let booking, client, proIds = [];
try {
  await step("avant : le vendredi offre ses créneaux de 7 h à 20 h (une séance de 2 h finit à 22 h au plus tard)", async () => {
    const s = await slots(FRI);
    assert.equal(s[0], "07:00");
    assert.equal(s.at(-1), "20:00");
  });

  await step("un client réserve en ligne de 10 h à 12 h", async () => {
    booking = await createBooking({
      locale: "fr", units: [], name: "Julie Exemple", email: EMAIL, phone: "514 555-0123",
      address: "8, rue de l'Essai", city: "Saint-Lambert", postalCode: "J4P 1A1",
      startsAt: at(FRI, 10).toISOString(), consent: true, board: "yes",
    }, HOST);
    assert.equal(booking.status, "confirmed");
  });

  await step("une séance entreprise par-dessus (11 h – 13 h) est refusée, et rien ne s'inscrit", async () => {
    client = await pro.saveProClient(pro.ClientInput.parse({
      business: "Nettoyeur Test", address: "123, rue de l'Essai, Longueuil (Québec) J4K 1A1", contactName: "Marie Essai",
      phone: "514 555-0123", email: EMAIL, rateKind: "ponctuel",
    }));
    await assert.rejects(pro.createProSessions({
      clientId: client.id, date: FRI, start: "11:00", end: "13:00", rateCents: 3500, notes: null, notify: false, force: true,
    }), (e) => e?.code === "conflict" && /chevauche la séance de Julie Exemple/.test(e.details.join(" ")));
    assert.equal((await pro.listProSessions(client.id)).length, 0);
  });

  await step("dans la marge (12 h 30 – 14 h 30), l'admin avertit, sans inscrire", async () => {
    await assert.rejects(pro.createProSessions({
      clientId: client.id, date: FRI, start: "12:30", end: "14:30", rateCents: 3500, notes: null, notify: false, force: false,
    }), (e) => e?.code === "warning" && /moins d'une heure de route avec la séance de Julie Exemple/.test(e.details.join(" ")));
  });

  await step("une séance entreprise de 15 h à 17 h s'inscrit", async () => {
    const r = await pro.createProSessions({
      clientId: client.id, date: FRI, start: "15:00", end: "17:00", rateCents: 3500, notes: null, notify: true, force: false,
    });
    proIds = r.ids;
    assert.equal(r.ids.length, 1);
  });

  await step("en ligne, plus rien entre 14 h et 18 h : la séance et 1 h de trajet de part et d'autre", async () => {
    const s = await slots(FRI);
    for (const t of s) {
      const a = toMin(t), b = a + 120;
      assert.ok(b <= 14 * 60 || a >= 18 * 60 || b <= 10 * 60, `${t} chevauche 14 h – 18 h`);
    }
    assert.ok(s.includes("18:00"), "18 h, une heure après la fin");
    assert.ok(!s.includes("17:30"));
    assert.ok(!s.includes("10:00") && !s.includes("11:00"), "le client de 10 h garde son créneau");
  });

  await step("un client qui force 17 h 30 est refusé par le serveur", async () => {
    await assert.rejects(createBooking({
      locale: "fr", units: [], name: "Client Essai", email: EMAIL, phone: "514 555-0144",
      address: "9, rue de l'Essai", city: "Saint-Lambert", postalCode: "J4P 1A1",
      startsAt: at(FRI, 17, 30).toISOString(), consent: true, board: "yes",
    }, HOST), (e) => /slot/i.test(String(e?.code ?? e?.message)));
  });

  await step("la marge réglée à 1 h 30 ferme aussi 18 h ; 18 h 30 reste", async () => {
    await pro.setProTravel(90);
    const s = await slots(FRI);
    assert.ok(!s.includes("18:00") && s.includes("18:30"));
    await pro.setProTravel(60);
  });

  await step("l'artisan annule la séance entreprise, « Avertir le client » cochée : courriel et texto, créneau libre", async () => {
    const t0 = texts.length;
    const r = await pro.cancelProSessions({ id: proIds[0], scope: "one", notify: true });
    assert.equal(r.emailed, true);
    assert.ok(mailsTo(EMAIL).some((s) => /annulée/.test(s)), "courriel d'annulation au contact");
    const sms = texts.slice(t0).find((x) => x.to === "+15145550123");
    assert.match(sms?.body ?? "", /^NIVEX Pro - Votre séance du .* est annulée\./);
    const s = await slots(FRI);
    assert.ok(s.includes("15:00") && s.includes("14:00"), "la séance et sa marge redeviennent libres");
  });

  await step("l'artisan annule la séance à domicile, « Avertir le client » cochée : courriel et texto, créneau libre", async () => {
    const t0 = texts.length;
    await cancelBooking(await findById(booking.id), "owner", { notify: true });
    assert.ok(mailsTo(EMAIL).filter((s) => /annul/i.test(s)).length >= 2);
    assert.ok(texts.slice(t0).some((x) => x.to === "+15145550123" && /annulée/.test(x.body)));
    assert.ok((await slots(FRI)).includes("10:00"));
  });
} finally {
  await clean();
}
console.log(`\n${n} réussis, 0 échoués. Données de test effacées, marge remise à ${before} min.\n`);
process.exit(0);
