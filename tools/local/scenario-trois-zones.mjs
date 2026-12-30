/**
 * Les trois zones et le client à appeler (30 décembre 2026), rejoués par le
 * vrai code sur la base locale, Google et Twilio simulés
 * (tests/tools/fake-google.mjs) : aucun courriel ni texto ne sort du
 * conteneur, aucune réservation n'est réelle.
 *
 *   node tools/local/neon-relay.mjs &
 *   bash -c 'source tools/local/env.sh && npx tsx tools/local/scenario-trois-zones.mjs'
 *
 * Les codes d'essai de l'artisan passent par la route du vérificateur
 * (/api/zone) : J4K et H2S sans frais, H1G et H7N à 15 $ et 10 $, J6A et
 * G1R à 25 $ et 20 $ avec l'appel, un code mal écrit refusé. Puis une séance
 * en zone B et une en zone C : la seconde est reçue, pas confirmée ; ni
 * invitation ni rappel de la veille tant que l'artisan n'a pas appelé ;
 * « Client appelé, séance confirmée » envoie la confirmation, une seule
 * fois. Enfin un abonnement en zone B et un en zone C, le même chemin, et un
 * code mal écrit refusé par les deux tunnels. Tout s'efface à la fin.
 */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

const { fakeGoogle } = await import("../../tests/tools/fake-google.mjs");
const { sql, ensureSchema } = await import("../../src/lib/db.ts");
const { encrypt } = await import("../../src/lib/crypto.ts");
const { fromWall, dateKey, addDaysToKey, weekdayOfKey } = await import("../../src/lib/time.ts");
const { REQUEST_INBOX, CALL_FIRST } = await import("../../src/lib/brand.ts");
const { createBooking, findById, confirmCall, BookingInput, awaitingCall } = await import("../../src/lib/bookings.ts");
const subs = await import("../../src/lib/subscriptions.ts");
const { GET: zoneRoute } = await import("../../src/app/api/zone/route.ts");

const TZ = "America/Toronto";
const HOST = "localhost:3000";
const OWNER = "+15145550199";
process.env.SMS_OWNER_TO = OWNER;

const texts = [];
const g = fakeGoogle({ tz: TZ });
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
g.route(/^https:\/\/api\.twilio\.com\//, (url, init) => {
  const form = new URLSearchParams(String(init?.body ?? ""));
  texts.push({ to: form.get("To"), body: form.get("Body"), scheduled: Boolean(form.get("SendAt")) });
  return json(201, { sid: `SM${randomBytes(16).toString("hex")}`, status: "queued" });
});
g.install();

const decode = (s) => s.replace(/=\?UTF-8\?B\?([^?]+)\?=/g, (_, b) => Buffer.from(b, "base64").toString("utf8"));
const body = (raw) => [...raw.matchAll(/Content-Transfer-Encoding: base64\r?\n\r?\n([A-Za-z0-9+/=\r\n]+)/g)]
  .map((m) => Buffer.from(m[1].replace(/\s+/g, ""), "base64").toString("utf8")).join("\n").replace(/[\u00a0\u202f]/g, " ");
const mails = () => g.mails.map((raw) => ({
  to: (/^To: (?:.*<)?([^<>\s]+@[^<>\s]+)>?$/m.exec(raw) ?? [])[1] ?? "?",
  subject: decode((/^Subject: (.*)$/m.exec(raw) ?? [])[1] ?? ""),
  text: body(raw),
}));
let mailMark = 0, textMark = 0, callMark = 0;
const sent = () => {
  const m = mails().slice(mailMark), t = texts.slice(textMark), c = g.calls.slice(callMark);
  mailMark = g.mails.length; textMark = texts.length; callMark = g.calls.length;
  return { mails: m, texts: t, calls: c };
};
const to = (list, who) => list.filter((x) => x.to === who);
/* Une séance ou un abonnement n'est jamais dit confirmé au client avant l'appel. */
const CONFIRMED = /confirmée|(séance|rendez-vous|abonnement|réservation) (est )?confirmé|C'est confirmé|est en place|(session|appointment|booking|subscription)( is)? confirmed|is in place/i;
const notConfirmed = (s, l = "fr") => assert.doesNotMatch(s.replace(CALL_FIRST[l], ""), CONFIRMED, s.slice(0, 160));

const today = dateKey(new Date(), TZ);
const next = (from, wd) => { let k = addDaysToKey(today, from); while (weekdayOfKey(k) !== wd) k = addDaysToKey(k, 1); return k; };
const THU = next(2, 4);
const at = (key, h, m = 0) => fromWall({ ...Object.fromEntries(key.split("-").map((x, i) => [["year", "month", "day"][i], Number(x)])), hour: h, minute: m }, TZ);

let n = 0;
const step = async (name, fn) => { await fn(); n++; console.log(`  ✓ ${name}`); };

await ensureSchema();
await sql()`INSERT INTO nivex_settings (id) VALUES (1) ON CONFLICT DO NOTHING`;
const before = (await sql()`SELECT hours FROM nivex_settings WHERE id = 1`)[0];
await sql()`UPDATE nivex_settings SET refresh_token = ${encrypt("jeton-essai")}, owner_email = 'artisan@example.com',
  calendar_id = 'primary', paused = false WHERE id = 1`;
await sql()`UPDATE nivex_settings SET hours = ${JSON.stringify([0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, enabled: true, open: "07:00", close: "22:00" })))}::jsonb WHERE id = 1`;

console.log(`\nTrois zones et le client à appeler, par le vrai code (jeudi ${THU})\n`);

const bookingIds = [], subIds = [];
const EMAILS = ["zone.b@example.com", "zone.c@example.com", "abonne.b@example.com", "abonne.c@example.com"];

try {
  await step("le vérificateur : les codes d'essai de l'artisan, en 2 h et en 3 h", async () => {
    const ask = async (postal, minutes) => {
      const res = await zoneRoute(new Request(`http://${HOST}/api/zone?postal=${encodeURIComponent(postal)}&minutes=${minutes}`));
      return { http: res.status, ...(await res.json()) };
    };
    for (const [code, zone, court, long, call] of [
      ["J4K 2B3", "Zone A", 0, 0, false], ["H2S 1A1", "Zone A", 0, 0, false],
      ["H1G 3K5", "Zone B", 1500, 1000, false], ["H7N 1A1", "Zone B", 1500, 1000, false],
      ["J6A 1A1", "Zone C", 2500, 2000, true], ["G1R 4P5", "Zone C", 2500, 2000, true],
    ]) {
      const a = await ask(code, 120), b = await ask(code, 180);
      assert.equal(a.http, 200, code);
      assert.equal(a.labelFr, zone, `${code} : ${JSON.stringify(a)}`);
      assert.deepEqual([a.feeCents, b.feeCents, Boolean(a.callFirst)], [court, long, call], code);
    }
    for (const bad of ["J4K 1D1", "ZZZ 999", "J4K"]) assert.equal((await ask(bad, 120)).http, 400, bad);
  });

  let bId, cId;
  await step("une séance en zone B (Montréal-Nord) : confirmée comme toujours, 15 $ de déplacement", async () => {
    const b = await createBooking(BookingInput.parse({
      locale: "fr", units: [], name: "Bianca Essai", email: EMAILS[0], phone: "514 555-0121",
      address: "1 rue de l'Essai", city: "Montréal", postalCode: "H1G 3K5",
      startsAt: at(THU, 9).toISOString(), consent: true, board: "yes",
    }), HOST);
    bId = b.id; bookingIds.push(b.id);
    assert.equal(b.travelFeeCents, 1500);
    assert.equal(awaitingCall(b), false);
    const s = sent();
    assert.match(to(s.mails, EMAILS[0])[0].subject, /confirmée/);
    assert.doesNotMatch(to(s.mails, REQUEST_INBOX)[0].subject, /client à appeler/);
    assert.ok(s.calls.some((c) => c.op === "events.insert"));
  });

  await step("une séance en zone C (Repentigny) : reçue, créneau retenu, client prévenu de l'appel, jamais dit confirmé", async () => {
    const b = await createBooking(BookingInput.parse({
      locale: "fr", units: [], name: "Carole Essai", email: EMAILS[1], phone: "514 555-0122",
      address: "2 rue de l'Essai", city: "Repentigny", postalCode: "J6A 1A1",
      startsAt: at(THU, 15).toISOString(), consent: true, board: "yes",
    }), HOST);
    cId = b.id; bookingIds.push(b.id);
    assert.equal(b.travelFeeCents, 2500);
    assert.equal(b.travelZone, "Zone C");
    assert.equal(awaitingCall(b), true);
    const s = sent();
    const mine = to(s.mails, EMAILS[1]);
    assert.equal(mine.length, 1);
    assert.ok(mine[0].text.includes(CALL_FIRST.fr), "la phrase de l'appel");
    notConfirmed(`${mine[0].subject}\n${mine[0].text}`);
    const sms = to(s.texts, "+15145550122");
    assert.equal(sms.length, 1);
    assert.ok(sms[0].body.includes(CALL_FIRST.fr));
    notConfirmed(sms[0].body);
    /* L'artisan : « Zone C, client à appeler », avec le numéro. */
    const owner = to(s.mails, REQUEST_INBOX)[0];
    assert.match(owner.subject, /Zone C, client à appeler/);
    assert.ok(owner.text.includes("514 555-0122"));
    assert.match(to(s.texts, OWNER)[0].body, /Zone C, client à appeler : 514 555-0122\./);
    /* Le créneau est retenu dans l'agenda, sans invitation au client. */
    const ins = s.calls.find((c) => c.op === "events.insert");
    assert.ok(ins, "l'événement est posé");
    const ev = [...g.events.values()].find((e) => Date.parse(e.start) === at(THU, 15).getTime());
    assert.ok(ev, "à l'heure retenue");
    assert.ok(!(ev.attendees ?? []).some((x) => x.email === EMAILS[1]), "pas d'invitation avant l'appel");
    /* Une autre séance à la même heure ne passe pas. */
    await assert.rejects(createBooking(BookingInput.parse({
      locale: "fr", units: [], name: "Denis Essai", email: "denis.essai@example.com", phone: "514 555-0123",
      address: "3 rue de l'Essai", city: "Saint-Lambert", postalCode: "J4P 1A1",
      startsAt: at(THU, 15).toISOString(), consent: true, board: "yes",
    }), HOST));
    sent();
  });

  await step("la tâche du matin : le rappel part pour la zone B, pas pour la séance qui attend l'appel", async () => {
    await subs.runDaily(HOST, at(addDaysToKey(THU, -1), 7));
    const s = sent();
    assert.equal(to(s.mails, EMAILS[0]).length, 1, "zone B : rappel");
    assert.equal(to(s.mails, EMAILS[1]).length, 0, "zone C : rien tant que l'artisan n'a pas appelé");
    assert.equal(to(s.texts, "+15145550122").length, 0);
  });

  await step("« Client appelé, séance confirmée » : la confirmation part, l'invitation aussi, une seule fois", async () => {
    const r = await confirmCall(await findById(cId), HOST);
    assert.deepEqual([r.ok, r.already, r.emailSent], [true, false, true]);
    const s = sent();
    const mine = to(s.mails, EMAILS[1]);
    assert.equal(mine.length, 1);
    assert.match(mine[0].subject, /confirmée/);
    assert.ok(!mine[0].text.includes(CALL_FIRST.fr));
    assert.equal(to(s.texts, "+15145550122").length, 1);
    assert.ok(s.calls.some((c) => c.op === "events.patch" && JSON.stringify(c.body ?? {}).includes(EMAILS[1])), "le client est invité");
    assert.equal(awaitingCall(await findById(cId)), false);
    const again = await confirmCall(await findById(cId), HOST);
    assert.deepEqual([again.ok, again.already], [true, true]);
    const s2 = sent();
    assert.equal(s2.mails.length + s2.texts.length, 0, "un second clic n'envoie rien");
  });

  await step("un abonnement en zone B (Laval) : en place, 15 $ par visite", async () => {
    const full = await subs.createSubscription(subs.SubscriptionInput.parse({
      locale: "fr", planKey: "essentiel-2h", name: "Bernard Essai", email: EMAILS[2], phone: "514 555-0124",
      address: "4 rue de l'Essai", city: "Laval", postalCode: "H7N 1A1",
      startsAt: at(next(3, 5), 9).toISOString(), consent: true,
    }), HOST);
    subIds.push(full.sub.id);
    assert.deepEqual([full.sub.feePerVisitCents, full.sub.travelZone], [1500, "Zone B"]);
    assert.equal(subs.subAwaitingCall(full.sub), false);
    const s = sent();
    assert.doesNotMatch(to(s.mails, REQUEST_INBOX)[0].subject, /client à appeler/);
    assert.match(to(s.texts, "+15145550124")[0].body, /est en place/);
  });

  await step("un abonnement en zone C (Québec) : reçu, l'artisan appelle, puis la confirmation", async () => {
    const full = await subs.createSubscription(subs.SubscriptionInput.parse({
      locale: "fr", planKey: "essentiel-2h", name: "Céline Essai", email: EMAILS[3], phone: "514 555-0125",
      address: "5 rue de l'Essai", city: "Québec", postalCode: "G1R 4P5",
      startsAt: at(next(3, 6), 9).toISOString(), consent: true,
    }), HOST);
    subIds.push(full.sub.id);
    assert.deepEqual([full.sub.feePerVisitCents, full.sub.travelZone], [2500, "Zone C"]);
    assert.equal(subs.subAwaitingCall(full.sub), true);
    let s = sent();
    const mine = to(s.mails, EMAILS[3])[0];
    assert.ok(mine.text.includes(CALL_FIRST.fr));
    notConfirmed(`${mine.subject}\n${mine.text}`);
    const sms = to(s.texts, "+15145550125")[0];
    notConfirmed(sms.body);
    assert.match(to(s.mails, REQUEST_INBOX)[0].subject, /client à appeler/);
    const r = await subs.confirmSubscriptionCall(full.sub.id, HOST);
    assert.deepEqual([r.ok, r.already], [true, false]);
    s = sent();
    assert.equal(to(s.mails, EMAILS[3]).length, 1);
    assert.ok(!to(s.mails, EMAILS[3])[0].text.includes(CALL_FIRST.fr));
    assert.match(to(s.texts, "+15145550125")[0].body, /est en place/);
    assert.equal(to(s.mails, REQUEST_INBOX).length, 0, "l'artisan n'est pas averti de son propre geste");
  });

  await step("un code mal écrit : refusé par les deux tunnels, rien n'est écrit", async () => {
    const avant = (await sql()`SELECT count(*)::int AS n FROM nivex_bookings`)[0].n;
    assert.throws(() => BookingInput.parse({
      locale: "fr", units: [], name: "Erreur Essai", email: "erreur@example.com", phone: "514 555-0126",
      address: "6 rue de l'Essai", city: "Montréal", postalCode: "J4K 1D1", startsAt: at(THU, 19).toISOString(), consent: true,
    }));
    assert.throws(() => subs.SubscriptionInput.parse({
      locale: "fr", planKey: "essentiel-2h", name: "Erreur Essai", email: "erreur@example.com", phone: "514 555-0126",
      address: "6 rue de l'Essai", city: "Montréal", postalCode: "ZZZ 999", startsAt: at(THU, 19).toISOString(), consent: true,
    }));
    assert.equal((await sql()`SELECT count(*)::int AS n FROM nivex_bookings`)[0].n, avant);
  });

  await step("personne d'autre n'a rien reçu : tous les destinataires sont fictifs", async () => {
    const allowed = new Set([REQUEST_INBOX, ...EMAILS]);
    assert.ok(mails().every((m) => allowed.has(m.to)), [...new Set(mails().map((m) => m.to))].join(", "));
    assert.ok(texts.every((t) => t.to === OWNER || /^\+1514555012[1-6]$/.test(t.to)), [...new Set(texts.map((t) => t.to))].join(", "));
    assert.equal(texts.filter((t) => t.scheduled).length, 0);
  });
} finally {
  for (const id of subIds) {
    await sql()`DELETE FROM nivex_bookings WHERE subscription_id = ${id}`;
    await sql()`DELETE FROM nivex_subscriptions WHERE id = ${id}`;
  }
  for (const id of bookingIds) await sql()`DELETE FROM nivex_bookings WHERE id = ${id}`;
  await sql()`UPDATE nivex_settings SET hours = ${JSON.stringify(before?.hours ?? null)}::jsonb WHERE id = 1`;
  g.uninstall();
}

console.log(`\n${n} réussis, 0 échoués\n`);
