/**
 * NIVEX Pro en atelier (1er décembre 2026) : les séances que l'artisan
 * inscrit chez les nettoyeurs. Le calendrier d'une série, les heures d'une
 * séance, le blocage des réservations à domicile (une heure de route avant et
 * après), le dernier courriel du contact, le total par semaine, les courriels
 * et le texto de rappel.
 *
 * Exécution : npx tsx tests/pro.test.mjs
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { computeSlots, proBlock, slotVerdict } = await import("../src/lib/availability.ts");
const { refusalText } = await import("../src/lib/subscriptions.ts");
const { weeklyKeys, sessionTimes, proChanges, proEmailKind, rateFor, ProSessionError } = await import("../src/lib/pro-sessions.ts");
const { proBehind, weeklyTotals, weekOf, amountCents, actualMinutes } = await import("../src/lib/pro-shared.ts");
const { proSessionEmail, proSpan } = await import("../src/lib/email.ts");
const { SMS } = await import("../src/lib/sms.ts");
const { PRO_RATES, PRO_FIRST_RATE, PRO_TRAVEL_MINUTES, proTravelOf } = await import("../src/lib/brand.ts");
const { fromWall } = await import("../src/lib/time.ts");

const TZ = "America/Toronto";
let n = 0;
const test = (name, fn) => { fn(); n++; console.log(`  ✓ ${name}`); };
const at = (key, h, m = 0) => fromWall({ ...Object.fromEntries(key.split("-").map((x, i) => [["year", "month", "day"][i], Number(x)])), hour: h, minute: m }, TZ);

const settings = {
  connected: true, paused: false, calendarId: "primary", timezone: TZ,
  businessName: "NIVEX", hourlyRate: 5500, currency: "CAD",
  minMinutes: 120, bufferMinutes: 30, leadHours: 24, horizonDays: 90, slotStep: 30,
  firstHourFree: true, ownerEmail: "a@b.c", ownerName: null, ownerPicture: null, connectedAt: null,
  hours: [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, enabled: true, open: day === 2 ? "18:00" : "07:00", close: "22:00" })),
  services: [],
};

console.log("\nUne série chaque semaine");
test("deux mardis : le premier et le suivant, la date de fin comprise", () => {
  assert.deepEqual(weeklyKeys("2026-12-08", "2026-12-15"), ["2026-12-08", "2026-12-15"]);
});
test("une seule séance sans date de fin", () => {
  assert.deepEqual(weeklyKeys("2026-12-08"), ["2026-12-08"]);
});
test("une fin avant le début, ou plus d'un an, est refusée", () => {
  assert.throws(() => weeklyKeys("2026-12-08", "2026-12-01"), (e) => e instanceof ProSessionError && e.code === "until_before");
  assert.throws(() => weeklyKeys("2026-12-08", "2028-01-01"), (e) => e.code === "too_many");
});
test("la série garde 18 h 15 de part et d'autre du changement d'heure", () => {
  const keys = weeklyKeys("2027-03-09", "2027-03-16");
  const [a, b] = keys.map((k) => sessionTimes(k, "18:15", "22:15", TZ));
  assert.equal(a.startsAt.toISOString(), "2027-03-09T23:15:00.000Z");
  assert.equal(b.startsAt.toISOString(), "2027-03-16T22:15:00.000Z");
});

console.log("\nLes heures d'une séance");
test("18 h 15 – 22 h 15 dure quatre heures", () => {
  const t = sessionTimes("2026-12-08", "18:15", "22:15", TZ);
  assert.equal((t.endsAt - t.startsAt) / 60_000, 240);
});
test("une fin avant le début, ou trop courte, est refusée", () => {
  assert.throws(() => sessionTimes("2026-12-08", "22:15", "18:15", TZ), (e) => e.code === "too_short");
  assert.throws(() => sessionTimes("2026-12-08", "18:00", "18:15", TZ), (e) => e.code === "too_short");
  assert.throws(() => sessionTimes("2026-12-08", "25:00", "26:00", TZ), (e) => e.code === "invalid");
});
test("les tarifs de la fiche sont ceux du texte de l'artisan", () => {
  const text = readFileSync(new URL("../src/lib/i18n/pro.ts", import.meta.url), "utf8").replace(/\u00a0/g, " ");
  assert.ok(text.includes(`${PRO_RATES.ponctuel / 100} $ de l'heure`));
  assert.ok(text.includes(`${PRO_RATES.contrat / 100} $ de l'heure`));
  assert.ok(text.includes(`${PRO_FIRST_RATE / 100} $ de l'heure, une seule fois`));
  assert.equal(rateFor("ponctuel"), 3000);
  assert.equal(rateFor("contrat"), 2800);
  assert.equal(PRO_FIRST_RATE, 2500);
  assert.equal(rateFor("autre", 3375), 3375);
  assert.throws(() => rateFor("autre"), (e) => e.code === "rate");
});

console.log("\nLe blocage des réservations à domicile");
const TUE = "2026-12-08";   // mardi, ouvert de 18 h à 22 h dans ces réglages
const THU = "2026-12-10";   // jeudi, de 7 h à 22 h
const NOW = new Date("2026-12-01T15:00:00Z");
const proOcc = (key, h1, m1, h2, m2) => {
  const s = at(key, h1, m1).getTime(), e = at(key, h2, m2).getTime();
  return { ...proBlock({ start: s, end: e }, settings.bufferMinutes), who: { kind: "pro", id: "x", name: "Nettoyeur Test", startsAt: s, endsAt: e } };
};
const slotsOf = (key, busy) => computeSlots({ fromKey: key, days: 1, durationMinutes: 120, settings, busy, now: NOW })[0].slots.map((x) => x.time);
test("sans séance entreprise, le mardi soir offre ses créneaux", () => {
  assert.deepEqual(slotsOf(TUE, []), ["18:00", "18:30", "19:00", "19:30", "20:00"]);
});
test("une séance entreprise de 18 h 15 à 22 h 15 ferme tout le mardi soir", () => {
  assert.deepEqual(slotsOf(TUE, [proOcc(TUE, 18, 15, 22, 15)]), []);
});
test("une heure de route avant et après, pas plus : 12 h – 14 h laisse 9 h – 11 h et 15 h", () => {
  const slots = slotsOf(THU, [proOcc(THU, 12, 0, 14, 0)]);
  assert.ok(slots.includes("09:00"), "9 h – 11 h finit une heure avant");
  assert.ok(!slots.includes("09:30"), "9 h 30 – 11 h 30 laisse trente minutes");
  assert.ok(!slots.includes("14:30"), "14 h 30 commence trente minutes après");
  assert.ok(slots.includes("15:00"), "15 h commence une heure après");
  assert.equal(PRO_TRAVEL_MINUTES, 60);
});
test("la marge de trajet se règle : 90 min ferment 1 h 30 avant et après", () => {
  const b = proBlock({ start: 0, end: 1000 }, 30, 90);
  assert.deepEqual(b, { start: -60 * 60_000, end: 1000 + 60 * 60_000 }, "1 h 30 en tout, le battement de 30 min s'y ajoute");
  const none = proBlock({ start: 0, end: 1000 }, 30, 0);
  assert.deepEqual(none, { start: 0, end: 1000 }, "sans marge, le battement ordinaire seul");
  assert.equal(proTravelOf(undefined), 60);
  assert.equal(proTravelOf("90"), 90);
  assert.equal(proTravelOf(999), 240);
  const s90 = { ...settings, proTravelMinutes: 90 };
  const slots = computeSlots({ fromKey: THU, days: 1, durationMinutes: 120, settings: s90, busy: [proOccWith(THU, 12, 0, 14, 0, 90)], now: NOW })[0]
    .slots.map((x) => x.time);
  assert.ok(slots.includes("08:30"), "8 h 30 – 10 h 30 laisse 1 h 30");
  assert.ok(!slots.includes("09:00"), "9 h – 11 h laisse une heure seulement");
  assert.ok(!slots.includes("15:00"), "15 h ne laisse qu'une heure après");
  assert.ok(slots.includes("15:30"), "15 h 30 laisse 1 h 30");
  const near = slotVerdict(at(THU, 9, 0).getTime(), 120, [proOccWith(THU, 12, 0, 14, 0, 90)], s90, NOW, { checkLead: false });
  assert.match(refusalText(near, { tz: TZ, bufferMinutes: 30, durationMinutes: 120, proTravelMinutes: 90 }), /il faut 1 h 30 avant et après/);
});
test("un battement de route réglé plus long que l'heure l'emporte", () => {
  const b = proBlock({ start: 0, end: 1000 }, 90);
  assert.deepEqual(b, { start: 0, end: 1000 });
});
function proOccWith(key, h1, m1, h2, m2, travel) {
  const st = at(key, h1, m1).getTime(), e = at(key, h2, m2).getTime();
  return { ...proBlock({ start: st, end: e }, settings.bufferMinutes, travel), who: { kind: "pro", id: "x", name: "Nettoyeur Test", startsAt: st, endsAt: e } };
}
test("le refus nomme la séance entreprise, et l'heure de route", () => {
  const occ = proOcc(THU, 12, 0, 14, 0);
  const near = slotVerdict(at(THU, 9, 30).getTime(), 120, [occ], settings, NOW, { checkLead: false });
  assert.equal(near.problem, "busy");
  assert.equal(near.overlap, false);
  const text = refusalText(near, { tz: TZ, bufferMinutes: 30, durationMinutes: 120 });
  assert.match(text, /^Trop près de la séance entreprise chez Nettoyeur Test, .*12 h – 14 h : il faut 1 h avant et après, pour la route\.$/);
  const hit = slotVerdict(at(THU, 13, 0).getTime(), 120, [occ], settings, NOW, { checkLead: false });
  assert.equal(hit.overlap, true);
  assert.match(refusalText(hit, { tz: TZ, bufferMinutes: 30, durationMinutes: 120 }), /^Conflit avec la séance entreprise chez Nettoyeur Test/);
});

console.log("\nLe dernier courriel du contact");
const base = (o = {}) => ({
  id: "s", clientId: "c", seriesId: null, status: "confirmed",
  startsAt: at(TUE, 18, 15), endsAt: at(TUE, 22, 15), rateCents: 3500, notes: null,
  actualStart: null, actualEnd: null, googleEventId: null, calendarOk: true,
  clientEmailedAt: null, clientEmailKind: null, clientEmailedFor: null, clientEmailedEnd: null,
  reminderSentAt: null, smsRemindedAt: null, createdAt: NOW, ...o,
});
const told = (s) => ({ ...s, clientEmailedAt: NOW, clientEmailKind: "confirmation", clientEmailedFor: s.startsAt, clientEmailedEnd: s.endsAt });
test("une séance jamais annoncée : contact non averti, courriel de confirmation", () => {
  const s = base();
  assert.equal(proBehind(s, NOW), true);
  assert.equal(proEmailKind([s], NOW), "confirmed");
  assert.deepEqual(proChanges([s], NOW).map((c) => c.kind), ["added"]);
});
test("annoncée telle quelle : à jour ; renvoyer, c'est la confirmation", () => {
  const s = told(base());
  assert.equal(proBehind(s, NOW), false);
  assert.equal(proEmailKind([s], NOW), "confirmed");
});
test("déplacée après l'annonce : horaire mis à jour, l'ancienne heure barrée", () => {
  const s = { ...told(base()), startsAt: at(TUE, 18, 30), endsAt: at(TUE, 22, 30) };
  assert.equal(proBehind(s, NOW), true);
  assert.equal(proEmailKind([s], NOW), "updated");
  const [c] = proChanges([s], NOW);
  assert.equal(c.kind, "moved");
  assert.equal(c.from.toISOString(), at(TUE, 18, 15).toISOString());
});
test("la fin seule changée compte aussi", () => {
  assert.equal(proBehind({ ...told(base()), endsAt: at(TUE, 21, 15) }, NOW), true);
});
test("annulée après l'annonce : avis d'annulation ; jamais annoncée : rien à dire", () => {
  const s = { ...told(base()), status: "cancelled" };
  assert.equal(proBehind(s, NOW), true);
  assert.equal(proEmailKind([s], NOW), "cancelled");
  const silent = base({ status: "cancelled" });
  assert.equal(proBehind(silent, NOW), false);
  assert.equal(proEmailKind([silent], NOW), null);
  assert.equal(proBehind({ ...s, clientEmailKind: "cancelled" }, NOW), false);
});
test("une séance passée n'est jamais en retard", () => {
  assert.equal(proBehind(base(), new Date(at(TUE, 23, 0))), false);
});

console.log("\nLe total par semaine");
test("les heures réelles de la semaine, à leur tarif ; une séance sans heures est à inscrire", () => {
  const s1 = base({ actualStart: at("2026-12-08", 18, 10), actualEnd: at("2026-12-08", 22, 25) });   // 4 h 15 à 35 $
  const s2 = base({ startsAt: at("2026-12-10", 18, 0), endsAt: at("2026-12-10", 22, 0), rateCents: 3200,
    actualStart: at("2026-12-10", 18, 0), actualEnd: at("2026-12-10", 22, 0) });                       // 4 h à 32 $
  const s3 = base({ startsAt: at("2026-12-13", 9, 0), endsAt: at("2026-12-13", 13, 0) });            // dimanche, sans heures
  const s4 = base({ startsAt: at("2026-12-14", 18, 0), endsAt: at("2026-12-14", 22, 0), status: "cancelled" });
  const s5 = base({ startsAt: at("2026-12-21", 18, 0), endsAt: at("2026-12-21", 22, 0) });           // à venir
  const now = new Date(at("2026-12-15", 12, 0));
  const weeks = weeklyTotals([s1, s2, s3, s4, s5], TZ, now);
  assert.equal(weeks.length, 1);
  const [w] = weeks;
  assert.equal(w.week, "2026-12-07");
  assert.equal(w.sessions, 3);
  assert.equal(w.minutes, 255 + 240);
  assert.equal(w.cents, amountCents(255, 3500) + amountCents(240, 3200));
  assert.equal(w.cents, 14875 + 12800);
  assert.equal(w.missing, 1);
  assert.equal(w.missingMinutes, 240);
});
test("la semaine commence le lundi, à l'heure de Montréal", () => {
  assert.equal(weekOf(at("2026-12-13", 23, 30), TZ), "2026-12-07");   // dimanche soir
  assert.equal(weekOf(at("2026-12-14", 0, 30), TZ), "2026-12-14");    // lundi, 5 h 30 en UTC
  assert.equal(actualMinutes({ actualStart: null, actualEnd: null }), null);
});

console.log("\nLes courriels au contact");
const data = (o = {}) => ({
  locale: "fr", business: "Nettoyeur Test", contactName: "Marie Exemple", address: "123, rue Exemple, Longueuil",
  currency: "CAD", timezone: TZ, rateCents: 3500, businessPhone: "+1 450 367 6231", businessEmail: "contact@nivexrepassage.ca",
  sessions: [
    { startsAt: at(TUE, 18, 15), endsAt: at(TUE, 22, 15), rateCents: 3500 },
    { startsAt: at("2026-12-15", 18, 15), endsAt: at("2026-12-15", 22, 15), rateCents: 3500 },
  ],
  changes: [], ...o,
});
const plain = (s) => s.replace(/[  ]/g, " ");
test("une série : un seul courriel, les deux dates, l'adresse et le tarif", () => {
  const m = proSessionEmail(data(), "confirmed");
  assert.equal(m.subject, "NIVEX Pro · 2 séances confirmées");
  const text = plain(m.text);
  assert.ok(text.includes("Atelier : Nettoyeur Test"));
  assert.ok(text.includes("Adresse : 123, rue Exemple, Longueuil"));
  assert.ok(text.includes("Tarif horaire : 35 $ de l'heure"));
  assert.ok(text.includes("mardi 8 décembre 2026, 18 h 15 – 22 h 15"));
  assert.ok(text.includes("mardi 15 décembre 2026, 18 h 15 – 22 h 15"));
  assert.ok(plain(m.html).includes("mardi 15 décembre 2026, 18 h 15 – 22 h 15"));
});
test("une seule séance : l'objet nomme le jour", () => {
  const m = proSessionEmail(data({ sessions: data().sessions.slice(0, 1) }), "confirmed");
  assert.equal(m.subject, "NIVEX Pro · Séance confirmée le mardi 8 décembre");
});
test("l'horaire mis à jour barre l'ancienne heure", () => {
  const m = proSessionEmail(data({
    changes: [{ kind: "moved", from: at(TUE, 18, 15), fromEnd: at(TUE, 22, 15), to: at(TUE, 18, 30), toEnd: at(TUE, 22, 30) }],
  }), "updated");
  assert.equal(m.subject, "NIVEX Pro · Horaire mis à jour");
  assert.ok(m.html.includes("line-through"));
  assert.ok(plain(m.text).includes("Déplacée : mardi 8 décembre 2026, 18 h 15 – 22 h 15 → mardi 8 décembre 2026, 18 h 30 – 22 h 30"));
});
test("des tarifs différents se disent sur chaque ligne", () => {
  const d = data();
  d.sessions[1].rateCents = 3200;
  const text = plain(proSessionEmail(d, "confirmed").text);
  assert.ok(!text.includes("Tarif horaire"));
  assert.ok(text.includes("22 h 15 · 32 $ de l'heure"));
});
test("en anglais, et jamais de point d'exclamation ni d'émoji", () => {
  const kinds = ["confirmed", "updated", "cancelled", "reminder"];
  for (const locale of ["fr", "en"]) {
    for (const k of kinds) {
      const m = proSessionEmail(data({ locale, changes: [{ kind: "cancelled", from: at(TUE, 18, 15), fromEnd: at(TUE, 22, 15) }] }), k);
      for (const s of [m.subject, m.text]) {
        assert.ok(!s.includes("!"), `${locale} ${k} : ${s}`);
        assert.ok(!/\p{Extended_Pictographic}/u.test(s), `${locale} ${k}`);
      }
    }
  }
  const en = proSessionEmail(data({ locale: "en" }), "confirmed");
  assert.equal(en.subject, "NIVEX Pro · 2 sessions confirmed");
  assert.ok(plain(en.text).includes("Hourly rate: $35 per hour"));
  assert.ok(plain(en.text).includes("Tuesday, December 8, 2026, 6:15 p.m. – 10:15 p.m."));
});
test("le rappel dit demain, ou aujourd'hui", () => {
  assert.equal(proSessionEmail(data(), "reminder").subject, "Rappel : votre séance NIVEX Pro demain");
  assert.equal(proSessionEmail(data(), "reminder", true).subject, "Rappel : votre séance NIVEX Pro aujourd'hui");
  assert.equal(plain(proSpan(at(TUE, 18, 0), at(TUE, 22, 0), TZ, "fr")), "mardi 8 décembre 2026, 18 h – 22 h");
});

console.log("\nLe texto de rappel");
test("le jour, les heures et le commerce, signé, sans tiret cadratin", () => {
  const fr = SMS.proReminder("fr", "mardi 8 décembre", "18 h 15", "22 h 15", "Nettoyeur Test", false);
  assert.equal(fr, "NIVEX Pro - Rappel : demain mardi 8 décembre, de 18 h 15 à 22 h 15 chez Nettoyeur Test. À demain. Répondez STOP pour ne plus recevoir de textos. L'équipe NIVEX");
  const en = SMS.proReminder("en", "Tuesday, December 8", "6:15 p.m.", "10:15 p.m.", "Test Cleaners", true);
  assert.ok(en.startsWith("NIVEX Pro - Reminder: today, Tuesday, December 8, from 6:15 p.m. to 10:15 p.m. at Test Cleaners."));
  for (const s of [fr, en]) {
    assert.ok(!s.includes("—") && !s.includes("!"));
  }
});

console.log("\nLe texto d'annulation");
test("une séance, puis une série : dates, commerce, signé, sans tiret cadratin", () => {
  const one = SMS.proCancelled("fr", 1, "mardi 8 décembre", "mardi 8 décembre", "de 18 h 15 à 22 h 15", "Nettoyeur Test");
  assert.match(one, /^NIVEX Pro - Votre séance du mardi 8 décembre, de 18 h 15 à 22 h 15, chez Nettoyeur Test est annulée\./);
  const many = SMS.proCancelled("fr", 3, "mardi 8 décembre", "mardi 22 décembre", "de 18 h 15 à 22 h 15", "Nettoyeur Test");
  assert.match(many, /Vos 3 séances chez Nettoyeur Test, du mardi 8 décembre au mardi 22 décembre, sont annulées\./);
  const en = SMS.proCancelled("en", 1, "Tuesday, December 8", "Tuesday, December 8", "6:15 p.m. to 10:15 p.m.", "Test Cleaners");
  assert.match(en, /^NIVEX Pro - Your session on Tuesday, December 8, 6:15 p\.m\. to 10:15 p\.m\., at Test Cleaners is cancelled\./);
  for (const t of [one, many, en]) { assert.ok(!t.includes("—") && !t.includes("!")); assert.match(t, /(L'équipe NIVEX|The NIVEX team)$/); }
});

console.log(`\n${n} tests NIVEX Pro réussis.`);
