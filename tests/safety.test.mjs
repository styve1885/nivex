/**
 * Le suivi de sécurité (11 décembre 2026) : statut d'une visite, échéance
 * des alertes (prolongations comprises), seconde alerte, fin d'alerte,
 * essai, code (10 caractères), nom d'un appareil, courriels (objets, aucun
 * code, une seule adresse fixée dans le code), page /suivi non indexée et
 * hors de la vitrine, vérification toutes les 5 minutes, politique.
 * La base se rejoue sur le banc (tools/local/scenario-suivi.mjs).
 *
 * Exécution : npx tsx tests/safety.test.mjs
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const S = await import("../src/lib/safety-shared.ts");
const E = await import("../src/lib/email.ts");
const { SAFETY_INBOX } = await import("../src/lib/brand.ts");
const { fr } = await import("../src/lib/i18n/fr.ts");
const { en } = await import("../src/lib/i18n/en.ts");

let n = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const MIN = 60_000;
const T0 = new Date("2026-12-12T23:00:00Z");      // 18 h à Montréal
const since = new Date("2026-12-11T12:00:00Z");

const visit = (o = {}) => ({
  key: "m:00000000-0000-0000-0000-000000000001", kind: "manual", kindLabel: "Prospect", ref: null,
  startsAt: T0, endsAt: new Date(T0.getTime() + 120 * MIN), extendedMinutes: 0,
  address: "123, rue Exemple, Longueuil", clientName: "Client Exemple", clientPhone: "514 555-0123",
  staffId: "owner", staffName: "Styve", arrivedAt: null, doneAt: null, cancelled: false,
  alert1At: null, alert2At: null, endAlertAt: null, announcedAt: null, note: null, ...o,
});
const at = (min) => new Date(T0.getTime() + min * MIN);

test("statut : prévue, en cours, en alerte, terminée, annulée", () => {
  const v = visit();
  assert.equal(S.visitStatus(v, at(-10), since), "planned");
  assert.equal(S.visitStatus(visit({ arrivedAt: at(-5) }), at(-5), since), "ongoing");
  assert.equal(S.visitStatus(v, at(30), since), "ongoing");
  assert.equal(S.visitStatus(v, at(150), since), "ongoing", "entre la fin et l'heure de l'alerte");
  assert.equal(S.visitStatus(v, at(180), since), "alert", "une heure après la fin prévue");
  assert.equal(S.visitStatus(visit({ doneAt: at(119) }), at(400), since), "done");
  assert.equal(S.visitStatus(visit({ cancelled: true }), at(400), since), "cancelled");
});

test("une visite finie avant la mise en service n'alerte personne, et se lit terminée", () => {
  const old = visit({ startsAt: new Date("2026-11-01T22:00:00Z"), endsAt: new Date("2026-11-02T00:00:00Z") });
  assert.equal(S.needsFirstAlert(old, at(0), since), false);
  assert.equal(S.visitStatus(old, at(0), since), "done");
});

test("première alerte : une heure après la fin prévue, prolongations comprises", () => {
  const v = visit();
  assert.equal(S.needsFirstAlert(v, at(179), since), false);
  assert.equal(S.needsFirstAlert(v, at(180), since), true);
  const ext = visit({ extendedMinutes: 60 });                             // deux « Prolonger de 30 min »
  assert.equal(S.alertDueAt(ext).getTime(), at(240).getTime());
  assert.equal(S.needsFirstAlert(ext, at(200), since), false);
  assert.equal(S.needsFirstAlert(ext, at(240), since), true);
  assert.equal(S.needsFirstAlert(visit({ doneAt: at(120) }), at(300), since), false, "« Terminé » touché");
  assert.equal(S.needsFirstAlert(visit({ cancelled: true }), at(300), since), false, "annulée");
  assert.equal(S.needsFirstAlert(visit({ alert1At: at(180) }), at(300), since), false, "déjà partie");
});

test("seconde alerte : une heure après la première, une seule fois", () => {
  const v = visit({ alert1At: at(181) });
  assert.equal(S.needsSecondAlert(v, at(240)), false);
  assert.equal(S.needsSecondAlert(v, at(241)), true);
  assert.equal(S.needsSecondAlert(visit({ alert1At: at(181), alert2At: at(241) }), at(400)), false);
  assert.equal(S.needsSecondAlert(visit({ alert1At: at(181), doneAt: at(200) }), at(400)), false);
});

test("fin d'alerte : validée après une alerte, une fois", () => {
  assert.equal(S.needsEndAlert(visit({ alert1At: at(181), doneAt: at(200) })), true);
  assert.equal(S.needsEndAlert(visit({ doneAt: at(119) })), false, "pas d'alerte, pas de fin d'alerte");
  assert.equal(S.needsEndAlert(visit({ alert1At: at(181), doneAt: at(200), endAlertAt: at(200) })), false);
});

test("l'essai part au bout de cinq minutes, même juste après la mise en service", () => {
  const now = new Date();
  const ends = new Date(now.getTime() - (S.ALERT_AFTER_MINUTES - S.TEST_ALERT_MINUTES) * MIN);
  const t = visit({ kind: "test", startsAt: new Date(ends.getTime() - 60 * MIN), endsAt: ends });
  assert.equal(S.needsFirstAlert(t, now, now), false);
  assert.equal(S.needsFirstAlert(t, new Date(now.getTime() + 5 * MIN), now), true);
});

test("le code : au moins 10 caractères, 72 octets au plus", () => {
  assert.ok(S.codeProblem("court"));
  assert.ok(S.codeProblem(undefined));
  assert.equal(S.codeProblem("dix-signes"), null);
  assert.ok(S.codeProblem("é".repeat(40)), "80 octets");
});

test("le nom d'un appareil", () => {
  assert.equal(S.deviceLabel("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"), "iPhone · Safari");
  assert.equal(S.deviceLabel("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 Edg/131.0"), "Windows · Edge");
  assert.equal(S.deviceLabel(null), "Appareil inconnu");
});

const mv = { kindLabel: "Séance à domicile", startsAt: T0, endsAt: at(120), extendedMinutes: 30, address: "123, rue Exemple, Longueuil J4K 1A1",
  clientName: "Client Exemple", clientPhone: "514 555-0123", staffName: "Styve", arrivedAt: at(-2) };
const URL_ = "https://www.nivexrepassage.ca/suivi";

test("l'alerte : objet, adresse, client, téléphone, heure d'arrivée, lien", () => {
  const m = E.safetyAlert({ visit: mv, second: false, test: false, url: URL_ });
  assert.equal(m.subject, "ALERTE NIVEX – séance non validée");
  for (const s of ["123, rue Exemple, Longueuil J4K 1A1", "Client Exemple", "514 555-0123", "Arrivée indiquée à 17 h 58", URL_, "20 h 30"]) {
    assert.ok(m.text.includes(s), `l'alerte dit « ${s} »`);
    assert.ok(m.html.includes(s.replace(/'/g, "&#39;")), `en HTML aussi : « ${s} »`);
  }
  const second = E.safetyAlert({ visit: { ...mv, arrivedAt: null }, second: true, test: false, url: URL_ });
  assert.equal(second.subject, "ALERTE NIVEX – séance non validée");
  assert.ok(second.text.includes("Seconde alerte") && second.text.includes("Aucune heure d'arrivée"));
  assert.ok(E.safetyAlert({ visit: mv, second: false, test: true, url: URL_ }).subject.startsWith("[ESSAI] "));
});

test("fin d'alerte, programme du jour, visite ajoutée, nouvel appareil", () => {
  assert.equal(E.safetyAlertEnd({ visit: mv, doneAt: at(150), test: false, url: URL_ }).subject, "Fin d'alerte – séance validée à 20 h 30");
  const p = E.safetyProgramme({ day: T0, visits: [mv, { ...mv, clientName: "Autre Exemple" }], url: URL_ });
  assert.ok(p.subject.startsWith("Programme du jour"));
  assert.ok(p.text.includes("2 visites prévues") && p.text.includes("Autre Exemple") && p.text.includes(URL_));
  assert.equal(E.safetyAdded({ visit: mv, url: URL_ }).subject, "Visite ajoutée aujourd'hui");
  const d = E.safetyNewDevice({ area: "suivi", device: "iPhone · Safari", at: T0, url: URL_ });
  assert.ok(d.subject.includes("page de suivi") && d.text.includes("iPhone · Safari"));
});

test("« Code oublié » : l'objet porte l'heure, jamais le code", () => {
  const m = E.safetyCodeReset({ at: T0, device: "iPhone · Safari", url: URL_ });
  assert.equal(m.subject, "Code de la page de suivi changé à 18 h");
  assert.ok(m.text.includes("iPhone · Safari") && m.text.includes("L'ancien code ne fonctionne plus"));
  assert.ok(!/!/.test(m.text));
});

test("« Code oublié » : la connexion Google repassée, pour ce geste seulement", () => {
  const route = read("src/app/api/admin/safety/route.ts");
  const i = route.indexOf('action === "reset_code"');
  const block = route.slice(i, route.indexOf("if (action ===", i + 10));
  assert.ok(block.includes('readReauth("code-suivi", owner.email)'), "preuve Google exigée");
  assert.ok(block.includes("clearReauth()"), "preuve à usage unique");
  const session = read("src/lib/session.ts");
  assert.ok(session.includes('.setAudience("nivex-reauth")') && session.includes("REAUTH_MINUTES = 10"));
  assert.ok(session.includes("payload.email.toLowerCase() !== email.toLowerCase()"), "le même compte");
  const cb = read("src/app/api/auth/google/callback/route.ts");
  /* La preuve ne se pose qu'après le refus d'un autre compte. */
  assert.ok(cb.indexOf('return fail(req, "not_owner")') < cb.indexOf("setReauth(profile.email"));
  assert.ok(read("src/lib/safety.ts").includes('logAccess("suivi", "code_reset", device)'));
  assert.ok(/resetCode[\s\S]*suivi_version = suivi_version \+ 1/.test(read("src/lib/safety.ts")));
});

test("aucun code secret dans les courriels, et une seule adresse, fixée dans le code", () => {
  assert.equal(SAFETY_INBOX, "nivexrepassage@gmail.com");
  const src = read("src/lib/safety.ts");
  const sends = src.match(/sendGmail\(/g) ?? [];
  assert.equal(sends.length, 1, "un seul envoi dans le module");
  assert.ok(/sendGmail\(at, \{ to: SAFETY_INBOX,/.test(src), "vers SAFETY_INBOX seulement");
  assert.ok(!/code_hash|code:/.test(read("src/lib/email.ts").slice(read("src/lib/email.ts").indexOf("Suivi de sécurité"))), "aucun code dans les gabarits");
  /* Aucune route ne règle l'adresse. */
  const walk = (d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
  for (const f of walk("src/app/api")) assert.ok(!read(f).includes("SAFETY_INBOX =") , f);
  assert.ok(!/safetyInbox|safety_inbox/i.test(read("src/lib/settings.ts")), "rien dans les réglages");
});

test("le code se garde en empreinte bcrypt, jamais en clair", () => {
  const src = read("src/lib/safety.ts");
  assert.ok(src.includes('bcrypt.hash(next as string, 12)'));
  assert.ok(src.includes("bcrypt.compare(code, r.code_hash)"));
  assert.ok(!/code_plain|SET code =/.test(src));
  assert.ok(read("src/lib/db.ts").includes("code_hash      text"));
});

test("la page /suivi : à part de la vitrine, non indexée, hors du plan du site", () => {
  const layout = read("src/app/suivi/layout.tsx");
  assert.ok(layout.includes("index: false") && !layout.includes("SiteMeasurement") && !layout.includes("headScript"));
  assert.ok(read("src/middleware.ts").includes('pathname === "/suivi"'));
  assert.ok(read("src/app/robots.ts").includes('"/suivi"'));
  assert.ok(!read("src/lib/pages.ts").includes('"/suivi"'));
  for (const r of ["login", "data"]) assert.ok(read(`src/app/api/suivi/${r}/route.ts`).includes('"x-robots-tag": "noindex, nofollow"'));
});

test("la vérification : toutes les 5 minutes par GitHub, chaque jour par Vercel", () => {
  const wf = read(".github/workflows/safety.yml");
  assert.ok(wf.includes('cron: "*/5 * * * *"') && wf.includes("/api/cron/safety") && wf.includes("secrets.CRON_SECRET"));
  assert.ok(JSON.parse(read("vercel.json")).crons.some((c) => c.path === "/api/cron/safety"));
  assert.ok(read("src/app/api/cron/safety/route.ts").includes("safeEqual(header, `Bearer ${secret}`)"));
});

test("« Déconnecter tous les appareils » : la version de session est vérifiée", () => {
  const s = read("src/lib/session.ts");
  assert.ok(s.includes("if (v.sv !== current) return null"));
  assert.ok(read("src/lib/suivi-session.ts").includes("payload.sv === suivi"));
  assert.ok(read("src/lib/safety.ts").includes("admin_version = admin_version + 1, suivi_version = suivi_version + 1"));
});

test("la politique de confidentialité le dit, mot pour mot", () => {
  const phrase = "Pour la sécurité de notre personnel, l'adresse et l'heure de chaque visite sont communiquées à une personne-ressource désignée, uniquement à cette fin.";
  const all = (doc) => JSON.stringify(doc.legal.privacy);
  assert.ok(all(fr).includes(phrase));
  assert.ok(all(en).includes("designated contact person, solely for that purpose"));
});

for (const [name, fn] of tests) {
  await fn();
  n++;
  console.log(`  ✓ ${name}`);
}
console.log(`\n${n} tests du suivi de sécurité réussis.`);
