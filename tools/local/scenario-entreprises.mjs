/**
 * NIVEX Pro en atelier (1er décembre 2026), rejoué par le vrai code, sur la
 * base locale, avec Google et Twilio simulés (tests/tools/fake-google.mjs) :
 * aucun courriel ni texto ne sort du conteneur.
 *
 *   node tools/local/neon-relay.mjs &
 *   bash -c 'source tools/local/env.sh && npx tsx tools/local/scenario-entreprises.mjs'
 *
 * Une entreprise test (test@example.com) ; une série de deux mardis, de
 * 18 h 15 à 22 h 15, case « Avertir le client » cochée. Le scénario vérifie
 * le courriel reçu (un seul, les deux dates, copie cachée à la maison),
 * l'agenda, puis qu'aucun client ne peut plus réserver à domicile ces soirs-là
 * — la grille du tunnel (/api/schedule) comme l'écriture d'une séance. Suivent
 * un déplacement sans avertir puis « Envoyer la confirmation », le rappel de
 * la veille, les heures réelles et leur total, l'annulation de la série. Il
 * efface ce qu'il a écrit.
 *
 * `KEEP=1` garde l'entreprise et ses deux séances (sans les annuler), pour
 * regarder l'admin dans Chromium ; `CLEAN=1` efface seulement ce qu'un
 * passage avec KEEP a laissé.
 */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { writeFileSync, mkdirSync } from "node:fs";

const { fakeGoogle } = await import("../../tests/tools/fake-google.mjs");
const { sql, ensureSchema } = await import("../../src/lib/db.ts");
const { encrypt } = await import("../../src/lib/crypto.ts");
const { fromWall, dateKey, addDaysToKey, weekdayOfKey } = await import("../../src/lib/time.ts");
const { REQUEST_INBOX, CONTACT_EMAIL } = await import("../../src/lib/brand.ts");
const { createBooking } = await import("../../src/lib/bookings.ts");
const { runDaily } = await import("../../src/lib/subscriptions.ts");
const pro = await import("../../src/lib/pro-sessions.ts");
const { weeklyTotals } = await import("../../src/lib/pro-shared.ts");
const { GET: schedule } = await import("../../src/app/api/schedule/route.ts");
const { NextRequest } = await import("next/server");

const TZ = "America/Toronto";
const HOST = "localhost:3000";
const OWNER = "+15145550199";
const CONTACT = { email: "test@example.com", phone: "514 555-0123", e164: "+15145550123" };
const BUSINESS = "Nettoyeur Test";
const OUT = process.env.OUT ?? "/tmp/nivex-entreprises";
process.env.SMS_OWNER_TO = OWNER;

if (process.env.CLEAN) {
  await ensureSchema();
  const r = await sql()`DELETE FROM nivex_pro_clients WHERE email = ${CONTACT.email} RETURNING id`;
  console.log(`${r.length} fiche(s) test effacée(s).`);
  process.exit(0);
}

const texts = [];
const g = fakeGoogle({ tz: TZ });
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
g.route(/^https:\/\/api\.twilio\.com\//, (url, init) => {
  const form = new URLSearchParams(String(init?.body ?? ""));
  texts.push({ to: form.get("To"), body: form.get("Body") });
  return json(201, { sid: `SM${randomBytes(16).toString("hex")}`, status: "queued" });
});
g.install();

const decode = (s) => s.replace(/=\?UTF-8\?B\?([^?]+)\?=/g, (_, b) => Buffer.from(b, "base64").toString("utf8"));
const parts = (raw) => [...raw.matchAll(/Content-Transfer-Encoding: base64\r?\n\r?\n([A-Za-z0-9+/=\r\n]+)/g)]
  .map((m) => Buffer.from(m[1].replace(/\s+/g, ""), "base64").toString("utf8"));
const mails = () => g.mails.map((raw) => ({
  to: (/^To: (?:.*<)?([^<>\s]+@[^<>\s]+)>?$/m.exec(raw) ?? [])[1] ?? "?",
  bcc: (/^Bcc: (.*)$/m.exec(raw) ?? [])[1] ?? "",
  subject: decode((/^Subject: (.*)$/m.exec(raw) ?? [])[1] ?? ""),
  text: (parts(raw)[0] ?? "").replace(/[  ]/g, " "),
  html: parts(raw)[1] ?? "",
}));
let mark = 0, tmark = 0;
const sent = () => {
  const m = mails().slice(mark), t = texts.slice(tmark);
  mark = g.mails.length; tmark = texts.length;
  return { mails: m, texts: t };
};

const ymd = (key) => Object.fromEntries(key.split("-").map((x, i) => [["year", "month", "day"][i], Number(x)]));
const at = (key, h, m = 0) => fromWall({ ...ymd(key), hour: h, minute: m }, TZ);
const today = dateKey(new Date(), TZ);
let T1 = addDaysToKey(today, 3);
while (weekdayOfKey(T1) !== 2) T1 = addDaysToKey(T1, 1);
const T2 = addDaysToKey(T1, 7);

let n = 0;
const step = async (name, fn) => { await fn(); n++; console.log(`  ✓ ${name}`); };

/* Les créneaux à domicile d'un jour, tels que le tunnel les reçoit. */
async function homeSlots(key) {
  const res = await schedule(new NextRequest(`http://${HOST}/api/schedule?from=${key}&days=1`));
  const d = await res.json();
  return d.days[0].slots.map((s) => s.time);
}

await ensureSchema();
await sql()`INSERT INTO nivex_settings (id) VALUES (1) ON CONFLICT DO NOTHING`;
/* L'horaire de la production : 18 h – 22 h du lundi au jeudi et le samedi d'avant
   décembre, 7 h – 22 h le vendredi et le dimanche. Le mardi est donc un soir. */
const HOURS = [0, 1, 2, 3, 4, 5, 6].map((day) => ({
  day, enabled: true, open: day === 0 || day === 5 || day === 6 ? "07:00" : "18:00", close: "22:00",
}));
await sql()`UPDATE nivex_settings SET refresh_token = ${encrypt("jeton-essai")}, owner_email = 'artisan@example.com',
  calendar_id = 'primary', paused = false, horizon_days = 90, lead_hours = 24, buffer_minutes = 30, slot_step = 30,
  min_minutes = 120, hours = ${JSON.stringify(HOURS)}::jsonb, hours_change = NULL WHERE id = 1`;
await sql()`DELETE FROM nivex_pro_clients WHERE email = ${CONTACT.email}`;

console.log(`\nNIVEX Pro, par le vrai code : deux mardis, ${T1} et ${T2}\n`);
mkdirSync(OUT, { recursive: true });

let client, ids = [];
try {
  let before;
  await step("avant : les deux mardis soirs offrent leurs créneaux à domicile", async () => {
    before = [await homeSlots(T1), await homeSlots(T2)];
    assert.deepEqual(before[0], ["18:00", "18:30", "19:00", "19:30", "20:00"]);
    assert.deepEqual(before[1], before[0]);
  });

  await step("la fiche « Nettoyeur Test », au tarif ponctuel", async () => {
    client = await pro.saveProClient(pro.ClientInput.parse({
      business: BUSINESS, address: "123, rue de l'Essai, Longueuil (Québec) J4K 1A1", contactName: "Marie Essai",
      phone: CONTACT.phone, email: CONTACT.email, rateKind: "ponctuel", notes: "Fiche d'essai du banc local.",
    }));
    assert.equal(client.rateCents, 3500);
  });

  await step("une série de deux mardis, 18 h 15 – 22 h 15, « Avertir le client » cochée", async () => {
    const r = await pro.createProSessions({
      clientId: client.id, date: T1, start: "18:15", end: "22:15", rateCents: 3500,
      notes: null, repeatUntil: T2, notify: true, force: false,
    });
    ids = r.ids;
    assert.equal(r.ok, true);
    assert.equal(ids.length, 2);
    assert.equal(r.emailed, true);
    assert.equal(r.calendarFailed, 0);
    const rows = await pro.listProSessions(client.id);
    assert.equal(new Set(rows.map((s) => s.seriesId)).size, 1, "une même série");
    assert.deepEqual(rows.map((s) => s.startsAt.toISOString()), [at(T1, 18, 15).toISOString(), at(T2, 18, 15).toISOString()]);
  });

  let confirmation;
  await step("le courriel reçu : un seul, au contact, les deux dates, l'adresse, le tarif ; copie cachée à la maison", async () => {
    const s = sent();
    assert.equal(s.mails.length, 1, s.mails.map((m) => m.to).join(", "));
    confirmation = s.mails[0];
    assert.equal(confirmation.to, CONTACT.email);
    assert.equal(confirmation.bcc, `${CONTACT_EMAIL}, ${REQUEST_INBOX}`);
    assert.equal(confirmation.subject, "NIVEX Pro · 2 séances confirmées");
    for (const want of ["Atelier : Nettoyeur Test", "Adresse : 123, rue de l'Essai", "Tarif horaire : 35 $ de l'heure", "18 h 15 – 22 h 15"]) {
      assert.ok(confirmation.text.includes(want), want);
    }
    assert.equal((confirmation.text.match(/18 h 15 – 22 h 15/g) ?? []).length, 2);
    assert.ok(!/!/.test(confirmation.text));
    assert.equal(s.texts.length, 0, "aucun texto à la création");
    writeFileSync(`${OUT}/confirmation.html`, confirmation.html);
    writeFileSync(`${OUT}/confirmation.txt`, `Objet : ${confirmation.subject}\nÀ : ${confirmation.to}\nCci : ${confirmation.bcc}\n\n${confirmation.text}`);
  });

  await step("l'agenda : deux événements graphite, sans invité, à la bonne heure", async () => {
    const evs = g.visible().filter((e) => e.summary === `NIVEX Pro · ${BUSINESS}`);
    assert.equal(evs.length, 2);
    assert.deepEqual(evs.map((e) => e.start), [at(T1, 18, 15).toISOString(), at(T2, 18, 15).toISOString()]);
    assert.ok(evs.every((e) => e.colorId === "8"), "graphite");
    assert.ok(evs.every((e) => !e.attendees), "aucun invité : Google n'écrit pas au contact");
    assert.ok(evs.every((e) => e.location.startsWith("123, rue de l'Essai")));
  });

  await step("après : plus aucun créneau à domicile ces deux mardis soirs", async () => {
    assert.deepEqual(await homeSlots(T1), []);
    assert.deepEqual(await homeSlots(T2), []);
  });

  await step("un client qui force la réservation à 18 h ou à 20 h est refusé, par le serveur", async () => {
    for (const [key, h] of [[T1, 18], [T2, 20]]) {
      await assert.rejects(createBooking({
        locale: "fr", units: [], name: "Client Essai", email: "client.essai@example.com", phone: "514 555-0144",
        address: "8 rue de l'Essai", city: "Saint-Lambert", postalCode: "J4P 1A1",
        startsAt: at(key, h).toISOString(), consent: true, board: "yes",
      }, HOST), (e) => /slot|taken|busy|unavailable/i.test(String(e?.code ?? e?.message)), `${key} ${h} h`);
    }
    const [{ count }] = await sql()`SELECT count(*)::int AS count FROM nivex_bookings WHERE client_email = 'client.essai@example.com'`;
    assert.equal(count, 0);
    sent();
  });

  if (process.env.KEEP) {
    console.log(`\n${n} réussis, 0 échoués. KEEP : l'entreprise et ses deux séances restent en base.\n`);
    g.uninstall();
    process.exit(0);
  }

  await step("le second mardi déplacé à 18 h 30 – 22 h 30, sans avertir : rien ne part, le contact est en retard", async () => {
    const r = await pro.updateProSessions({ id: ids[1], scope: "one", date: T2, start: "18:30", end: "22:30", rateCents: 3500, notes: null, notify: false, force: false });
    assert.equal(r.ok, true);
    assert.equal(r.emailed, null);
    assert.equal(sent().mails.length, 0);
    const [, b] = await pro.listProSessions(client.id);
    assert.equal(pro.proChanges([b])[0].kind, "moved");
  });

  await step("« Envoyer pour toute la série » : un seul courriel, l'ancienne heure barrée, puis les deux dates", async () => {
    const r = await pro.confirmProSessions(ids[0], "series");
    assert.equal(r.ok, true);
    const [m] = sent().mails;
    assert.equal(m.subject, "NIVEX Pro · Horaire mis à jour");
    assert.ok(m.text.includes("18 h 15 – 22 h 15 → "), m.text);
    assert.ok(m.text.includes("18 h 30 – 22 h 30"));
    assert.ok(m.html.includes("line-through"));
    writeFileSync(`${OUT}/mise-a-jour.html`, m.html);
    const rows = await pro.listProSessions(client.id);
    assert.ok(rows.every((s) => pro.proChanges([s]).length === 0), "le contact est à jour");
  });

  await step("la veille du premier mardi : rappel par courriel et par texto au contact", async () => {
    await runDaily(HOST, at(addDaysToKey(T1, -1), 9));
    const s = sent();
    const mine = s.mails.filter((m) => m.to === CONTACT.email);
    assert.equal(mine.length, 1);
    assert.equal(mine[0].subject, "Rappel : votre séance NIVEX Pro demain");
    const sms = s.texts.filter((t) => t.to === CONTACT.e164);
    assert.equal(sms.length, 1);
    assert.match(sms[0].body, /^NIVEX Pro - Rappel : demain mardi .*, de 18 h 15 à 22 h 15 chez Nettoyeur Test\. À demain\. Répondez STOP pour ne plus recevoir de textos\. L'équipe NIVEX$/);
    await runDaily(HOST, at(addDaysToKey(T1, -1), 10));
    assert.equal(sent().mails.filter((m) => m.to === CONTACT.email).length, 0, "un second passage ne renvoie rien");
  });

  await step("les heures réelles du premier mardi (18 h 10 – 22 h 25) : 4 h 15, soit 148,75 $", async () => {
    await pro.setProActual({ id: ids[0], arrival: "18:10", departure: "22:25" });
    const rows = await pro.listProSessions(client.id);
    const [w] = weeklyTotals(rows, TZ, at(T1, 23, 0));
    assert.equal(w.minutes, 255);
    assert.equal(w.cents, 14875);
  });

  await step("annuler toute la série, en avertissant : un courriel d'annulation, l'agenda vidé, les mardis rouverts", async () => {
    const r = await pro.cancelProSessions({ id: ids[0], scope: "series", notify: true });
    assert.equal(r.ok, true);
    assert.equal(r.emailed, true);
    const [m] = sent().mails;
    assert.equal(m.subject, "NIVEX Pro · Séances annulées");
    assert.equal(g.visible().filter((e) => e.summary === `NIVEX Pro · ${BUSINESS}`).length, 0);
    assert.deepEqual(await homeSlots(T1), before[0]);
  });

  await step("personne d'autre n'a rien reçu : tous les destinataires sont fictifs", async () => {
    const allowed = new Set([CONTACT.email, REQUEST_INBOX]);
    assert.ok(mails().every((m) => allowed.has(m.to)), [...new Set(mails().map((m) => m.to))].join(", "));
    assert.ok(texts.every((t) => t.to === CONTACT.e164 || t.to === OWNER), [...new Set(texts.map((t) => t.to))].join(", "));
  });
} finally {
  if (!process.env.KEEP) await sql()`DELETE FROM nivex_pro_clients WHERE email = ${CONTACT.email}`;
  g.uninstall();
}

console.log(`\n${n} réussis, 0 échoués. Courriels gardés dans ${OUT}\n`);
