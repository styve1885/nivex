/**
 * Le suivi de sécurité (11 décembre 2026), rejoué par le vrai code sur la
 * base locale, Gmail simulé (tests/tools/fake-google.mjs) : rien ne sort du
 * conteneur.
 *
 *   node tools/local/neon-relay.mjs &
 *   bash -c 'source tools/local/env.sh && npx tsx tools/local/scenario-suivi.mjs'
 *
 * Une séance à domicile, une collecte (deux trajets) et une visite ajoutée à
 * la main, toutes fictives (test@example.com, 514 555-0123), aujourd'hui :
 * le programme du jour, « Visite ajoutée aujourd'hui », « J'arrive »,
 * « Prolonger de 30 min », l'alerte une heure après la fin prolongée, pas
 * de doublon, la seconde alerte, « Terminé » et la fin d'alerte, la collecte
 * validée par « Ramassée » ; puis « Tester l'alerte » (cinq minutes, puis la
 * fausse visite s'efface), le code (10 caractères, ancien code exigé, verrou
 * après 5 codes faux), le nouvel appareil, « Déconnecter tous les
 * appareils ». Chaque courriel part à SAFETY_INBOX et à elle seule, sans
 * code. Tout s'efface à la fin, réglages du suivi compris.
 */
import assert from "node:assert/strict";

const { fakeGoogle } = await import("../../tests/tools/fake-google.mjs");
const { sql, ensureSchema } = await import("../../src/lib/db.ts");
const { encrypt } = await import("../../src/lib/crypto.ts");
const { fromWall, parseDateKey, dateKey } = await import("../../src/lib/time.ts");
const S = await import("../../src/lib/safety.ts");
const { SAFETY_INBOX } = await import("../../src/lib/brand.ts");

const TZ = "America/Toronto";
const EMAIL = "test@example.com";
const CODE = "code-essai-2026";

const g = fakeGoogle({ tz: TZ });
g.install();

const decode = (s) => s.replace(/=\?UTF-8\?B\?([^?]+)\?=/g, (_, b) => Buffer.from(b, "base64").toString("utf8"));
function parse(raw) {
  const b64 = (re) => (re.exec(raw)?.[1] ?? "").replace(/\s+/g, "");
  return {
    to: (/^To: (?:.*<)?([^<>\s]+@[^<>\s]+)>?$/m.exec(raw) ?? [])[1],
    bcc: /^Bcc:/m.test(raw),
    subject: decode((/^Subject: (.*)$/m.exec(raw) ?? [])[1] ?? ""),
    text: Buffer.from(b64(/text\/plain; charset="UTF-8"\r\nContent-Transfer-Encoding: base64\r\n\r\n([A-Za-z0-9+/=\r\n]+)/), "base64").toString("utf8"),
  };
}
const mails = (from = 0) => g.mails.slice(from).map(parse);

let n = 0;
const step = async (name, fn) => { await fn(); n++; console.log(`  ✓ ${name}`); };
const MIN = 60_000;

await ensureSchema();
await sql()`INSERT INTO nivex_settings (id) VALUES (1) ON CONFLICT DO NOTHING`;
await sql()`UPDATE nivex_settings SET refresh_token = ${encrypt("jeton-essai")}, owner_email = 'artisan@example.com' WHERE id = 1`;
const [before] = await sql()`SELECT * FROM nivex_safety WHERE id = 1`;

/* Midi aujourd'hui, à Montréal : toutes les heures du scénario en partent. */
const todayKey = dateKey(new Date(), TZ);
const NOON = fromWall({ ...parseDateKey(todayKey), hour: 12, minute: 0 }, TZ);
const at = (min) => new Date(NOON.getTime() + min * MIN);
const hm = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);

async function clean() {
  await sql()`DELETE FROM nivex_safety_marks WHERE key IN (
    SELECT 'b:' || id FROM nivex_bookings WHERE client_email = ${EMAIL}
    UNION SELECT 'pk:' || id FROM nivex_pickups WHERE client_email = ${EMAIL}
    UNION SELECT 'pd:' || id FROM nivex_pickups WHERE client_email = ${EMAIL}
    UNION SELECT 'm:' || id FROM nivex_safety_visits WHERE client_phone = '514 555-0123')`;
  await sql()`DELETE FROM nivex_bookings WHERE client_email = ${EMAIL}`;
  await sql()`DELETE FROM nivex_pickups WHERE client_email = ${EMAIL}`;
  await sql()`DELETE FROM nivex_safety_visits WHERE client_phone = '514 555-0123'`;
  await sql()`DELETE FROM nivex_devices WHERE id LIKE 'appareil-essai-%'`;
}
await clean();
/* Le suivi « en service » depuis hier, le programme pas encore parti. */
await sql()`UPDATE nivex_safety SET started_at = now() - interval '1 day', programme_on = NULL, last_tick_at = NULL,
  code_hash = NULL, failed_count = 0, locked_until = NULL WHERE id = 1`;

console.log("\nLe suivi de sécurité, par le vrai code\n");

let bookingKey, pickupKey, manualKey;
try {
  await step("une séance à domicile (10 h – 12 h, aujourd'hui) et une collecte (17 h 30 – 21 h 30) sont lues dans leurs tables", async () => {
    const [b] = await sql()`
      INSERT INTO nivex_bookings (ref, manage_token, client_name, client_email, client_phone, address, city, postal_code,
        starts_at, ends_at, duration_minutes, setup_minutes)
      VALUES ('NVX-SUIVI1', ${`jeton-suivi-${Date.now()}`}, 'Julie Exemple', ${EMAIL}, '514 555-0123', '8, rue de l''Essai',
        'Longueuil', 'J4K 1A1', ${at(-120)}, ${at(0)}, 120, 0) RETURNING id`;
    bookingKey = `b:${b.id}`;
    const [p] = await sql()`
      INSERT INTO nivex_pickups (ref, client_name, client_email, client_phone, address, postal_code, zone,
        pickup_start, pickup_end, delivery_start, delivery_end)
      VALUES ('CLV-SUIVI1', 'Paul Exemple', ${EMAIL}, '514 555-0123', '9, rue de l''Essai, Montréal', 'H2X 1A1', 'a',
        ${at(330)}, ${at(570)}, ${at(330 + 1440)}, ${at(570 + 1440)}) RETURNING id`;
    pickupKey = `pk:${p.id}`;
    const day = S.dayBounds(NOON);
    const list = await S.loadVisits(day.start, new Date(day.end.getTime() + 86_400_000));
    const mine = list.filter((v) => v.clientPhone === "514 555-0123");
    assert.deepEqual(mine.map((v) => v.kindLabel), ["Séance à domicile", "Collecte", "Livraison"]);
    assert.equal(mine[0].address, "8, rue de l'Essai, Longueuil, J4K 1A1");
    assert.equal(mine[0].staffName, "Styve");
  });

  await step("le programme du jour part à 7 h, une fois, à SAFETY_INBOX seulement", async () => {
    const m0 = g.mails.length;
    await S.tick(at(-6 * 60 + 30), true);                                   // 6 h 30 : trop tôt
    assert.equal(mails(m0).length, 0);
    await S.tick(at(-5 * 60), true);                                         // 7 h
    const sent = mails(m0);
    assert.equal(sent.length, 1);
    assert.match(sent[0].subject, /^Programme du jour – /);
    assert.equal(sent[0].to, SAFETY_INBOX);
    assert.ok(!sent[0].bcc, "aucune copie");
    for (const s of ["Julie Exemple", "514 555-0123", "8, rue de l'Essai, Longueuil, J4K 1A1", "Paul Exemple", "/suivi"]) assert.ok(sent[0].text.includes(s), s);
    await S.tick(at(-5 * 60 + 10), true);
    assert.equal(mails(m0).length, 1, "pas deux fois");
  });

  await step("une visite ajoutée à la main aujourd'hui : « Visite ajoutée aujourd'hui » part tout de suite", async () => {
    const m0 = g.mails.length;
    const late = new Date(Math.max(Date.now() + 60 * MIN, at(600).getTime()));
    const startHM = hm(late);
    const endHM = hm(new Date(Math.min(late.getTime() + 60 * MIN, S.dayBounds(NOON).end.getTime() - MIN)));
    const r = await S.addManualVisit({ kind: "prospect", date: todayKey, start: startHM, end: endHM,
      address: "10, rue de l'Essai, Brossard", name: "Prospect Exemple", phone: "514 555-0123", note: "Démonstration" });
    assert.ok(r.ok, JSON.stringify(r));
    manualKey = r.key;
    const sent = mails(m0);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].subject, "Visite ajoutée aujourd'hui");
    assert.ok(sent[0].text.includes("Prospect Exemple") && sent[0].text.includes("10, rue de l'Essai, Brossard"));
    assert.equal((await S.addManualVisit({ kind: "prospect", date: todayKey, start: "10:00", end: "11:00", address: "", name: "x", phone: "1" })).ok, false);
  });

  await step("« J'arrive » et « Prolonger de 30 min » s'enregistrent ; pas d'alerte avant l'heure", async () => {
    await S.gesture(bookingKey, "arrive");
    await S.gesture(bookingKey, "extend");
    const v = await S.visitByKey(bookingKey);
    assert.ok(v.arrivedAt);
    assert.equal(v.extendedMinutes, 30);
    const m0 = g.mails.length;
    await S.tick(at(89), true);                                              // fin prolongée 12 h 30, alerte à 13 h 30
    assert.equal(mails(m0).filter((m) => /ALERTE/.test(m.subject)).length, 0);
  });

  await step("l'alerte part une heure après la fin prolongée, avec l'adresse, le client et l'heure d'arrivée — une seule fois", async () => {
    const m0 = g.mails.length;
    await S.tick(at(91), true);
    const alerts = mails(m0).filter((m) => /ALERTE/.test(m.subject));
    assert.equal(alerts.length, 1);
    assert.equal(alerts[0].subject, "ALERTE NIVEX – séance non validée");
    assert.equal(alerts[0].to, SAFETY_INBOX);
    for (const s of ["8, rue de l'Essai, Longueuil, J4K 1A1", "Julie Exemple", "514 555-0123", "Arrivée indiquée à", "/suivi"]) assert.ok(alerts[0].text.includes(s), s);
    await S.tick(at(100), true);
    assert.equal(mails(m0).filter((m) => /ALERTE/.test(m.subject)).length, 1, "pas de doublon");
    const view = (await S.viewVisits(S.dayBounds(NOON).start, S.dayBounds(NOON).end, at(100))).find((v) => v.key === bookingKey);
    assert.equal(view.status, "alert");
  });

  await step("la seconde alerte, une heure plus tard, puis « Terminé » : « Fin d'alerte – séance validée à … »", async () => {
    /* La première est partie à l'heure réelle : on la recule d'une heure pour la seconde. */
    await sql()`UPDATE nivex_safety_marks SET alert1_at = now() - interval '61 minutes' WHERE key = ${bookingKey}`;
    const m0 = g.mails.length;
    await S.tick(new Date(), true);
    const second = mails(m0).filter((m) => /ALERTE/.test(m.subject));
    assert.equal(second.length, 1);
    assert.ok(second[0].text.includes("Seconde alerte"));
    await S.tick(new Date(Date.now() + 120 * MIN), true);
    /* Seules les alertes de cette séance comptent : le soir, la visite ajoutée
       plus haut finit aussi dans ces deux heures et a la sienne. */
    assert.equal(mails(m0).filter((m) => /ALERTE/.test(m.subject) && m.text.includes("Julie Exemple")).length, 1, "deux alertes au plus");
    const m1 = g.mails.length;
    await S.gesture(bookingKey, "done");
    const end = mails(m1);
    assert.equal(end.length, 1);
    assert.match(end[0].subject, /^Fin d'alerte – séance validée à \d{1,2} h( \d{2})?$/);
    assert.equal(end[0].to, SAFETY_INBOX);
    await S.tick(new Date(Date.now() + 130 * MIN), true);
    assert.equal(mails(m1).length, 1, "une seule fin d'alerte");
  });

  await step("la collecte validée par « Ramassée » n'alerte pas", async () => {
    await sql()`UPDATE nivex_pickups SET picked_at = ${at(400)}, status = 'picked' WHERE id = ${pickupKey.slice(3)}`;
    const m0 = g.mails.length;
    await S.tick(at(700), true);
    assert.equal(mails(m0).filter((m) => /ALERTE/.test(m.subject) && m.text.includes("Paul Exemple")).length, 0);
    const v = await S.visitByKey(pickupKey);
    assert.ok(v.doneAt);
  });

  await step("« Tester l'alerte » : rien avant cinq minutes, puis « [ESSAI] ALERTE », et la fausse visite s'efface", async () => {
    const r = await S.startTest();
    assert.ok(r.ok);
    assert.equal((await S.startTest()).ok, false, "un essai à la fois");
    const m0 = g.mails.length;
    await S.tick(new Date(), true);
    assert.equal(mails(m0).length, 0);
    await S.tick(new Date(Date.now() + 5 * MIN + 1000), true);
    const sent = mails(m0);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].subject, "[ESSAI] ALERTE NIVEX – séance non validée");
    assert.ok(sent[0].text.includes("Ceci est un essai"));
    assert.equal(sent[0].to, SAFETY_INBOX);
    assert.equal(await S.pendingTest(), null);
    assert.equal((await sql()`SELECT count(*)::int AS n FROM nivex_safety_visits WHERE is_test`)[0].n, 0, "la fausse visite est supprimée");
  });

  await step("le code : 10 caractères, empreinte bcrypt, ancien code exigé, verrou après 5 codes faux", async () => {
    assert.equal((await S.setCode(undefined, "court")).ok, false);
    assert.ok((await S.setCode(undefined, CODE)).ok);
    const [row] = await sql()`SELECT code_hash FROM nivex_safety WHERE id = 1`;
    assert.match(row.code_hash, /^\$2[aby]\$12\$/);
    assert.ok(!row.code_hash.includes(CODE));
    assert.equal((await S.checkCode(CODE)).ok, true);
    assert.equal((await S.setCode("mauvais-code-1", "nouveau-code-2026")).ok, false, "ancien code exigé");
    for (let i = 0; i < 3; i++) assert.equal((await S.checkCode("mauvais-code")).reason, "wrong");
    const locked = await S.checkCode("mauvais-code");                       // le 5ᵉ, avec celui du changement refusé
    assert.equal(locked.reason, "locked");
    assert.ok(locked.until.getTime() - Date.now() > 14 * MIN);
    assert.equal((await S.checkCode(CODE)).reason, "locked", "même le bon code attend la fin du verrou");
    await sql()`UPDATE nivex_safety SET locked_until = now() - interval '1 second' WHERE id = 1`;
    assert.equal((await S.checkCode(CODE)).ok, true);
    const v0 = (await S.sessionVersions()).suivi;
    assert.ok((await S.setCode(CODE, "nouveau-code-2026")).ok);
    assert.equal((await S.sessionVersions()).suivi, v0 + 1, "les pages de suivi ouvertes se referment");
  });

  await step("« Code oublié » : sans l'ancien, l'ancien cesse, les pages se referment, journal et courriel sans le code", async () => {
    const m0 = g.mails.length;
    const v0 = (await S.sessionVersions()).suivi;
    /* Le verrou de 5 codes faux tient avant la remise. */
    for (let i = 0; i < 5; i++) await S.checkCode("mauvais-code");
    assert.equal((await S.checkCode("nouveau-code-2026")).reason, "locked");
    assert.equal((await S.resetCode("court", "court", "iPhone · Safari")).ok, false, "10 caractères au moins");
    assert.equal((await S.resetCode("code-oublie-2026", "code-oublie-2027", "iPhone · Safari")).ok, false, "tapé deux fois pareil");
    assert.equal(g.mails.length, m0, "rien ne part pour un refus");
    const r = await S.resetCode("code-oublie-2026", "code-oublie-2026", "iPhone · Safari");
    assert.ok(r.ok);
    assert.equal((await S.checkCode("nouveau-code-2026")).reason, "wrong", "l'ancien code ne marche plus");
    assert.equal((await S.checkCode("code-oublie-2026")).ok, true, "le nouveau marche");
    assert.equal((await S.sessionVersions()).suivi, v0 + 1, "les pages de suivi ouvertes se referment");
    assert.ok((await S.listAccess(5)).some((a) => a.outcome === "code_reset" && a.device === "iPhone · Safari"), "journal des accès");
    const sent = mails(m0);
    assert.equal(sent.length, 1);
    assert.match(sent[0].subject, /^Code de la page de suivi changé à \d{1,2} h( \d{2})?$/);
    assert.ok(!sent[0].text.includes("code-oublie-2026"), "jamais le code");
    console.log(`    « ${sent[0].subject} »`);
    /* Le verrou de 5 essais vaut toujours pour le nouveau code. */
    for (let i = 0; i < 4; i++) assert.equal((await S.checkCode("mauvais-code")).reason, "wrong");
    assert.equal((await S.checkCode("mauvais-code")).reason, "locked");
    await sql()`UPDATE nivex_safety SET failed_count = 0, locked_until = NULL WHERE id = 1`;
  });

  await step("un nouvel appareil : un courriel, une fois ; le journal le note", async () => {
    const m0 = g.mails.length;
    assert.equal(await S.seenDevice("suivi", "appareil-essai-1", "iPhone · Safari"), true);
    assert.equal(await S.seenDevice("suivi", "appareil-essai-1", "iPhone · Safari"), false);
    const sent = mails(m0);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].subject, "Nouvel appareil – page de suivi");
    assert.ok((await S.listAccess(5)).some((a) => a.outcome === "new_device" && a.device === "iPhone · Safari"));
  });

  await step("« Déconnecter tous les appareils » avance les deux versions", async () => {
    const v0 = await S.sessionVersions();
    await S.revokeAll();
    const v1 = await S.sessionVersions();
    assert.equal(v1.admin, v0.admin + 1);
    assert.equal(v1.suivi, v0.suivi + 1);
  });

  await step("chaque courriel est allé à SAFETY_INBOX, sans code ni copie", async () => {
    const all = mails(0);
    /* Huit attendus, plus les alertes de la visite ajoutée quand l'essai tourne le soir. */
    assert.equal(all.filter((m) => !(/ALERTE/.test(m.subject) && !m.text.includes("Julie Exemple"))).length, 8);
    for (const m of all) {
      assert.equal(m.to, SAFETY_INBOX, m.subject);
      assert.ok(!m.bcc, m.subject);
      assert.ok(!m.text.includes(CODE) && !m.text.includes("nouveau-code-2026") && !m.text.includes("code-oublie-2026"), m.subject);
    }
    console.log(`    ${all.length} courriels : ${[...new Set(all.map((m) => m.subject.replace(/ – .*$/, "")))].join(", ")}`);
  });

  console.log(`\n${n} étapes réussies.`);
} finally {
  if (!process.env.KEEP) {
    await clean();
    await sql()`UPDATE nivex_safety SET code_hash = ${before.code_hash}, code_set_at = ${before.code_set_at},
      failed_count = ${before.failed_count}, locked_until = ${before.locked_until}, programme_on = ${before.programme_on},
      started_at = ${before.started_at}, last_tick_at = NULL WHERE id = 1`;
  }
}
