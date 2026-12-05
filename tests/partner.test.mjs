/**
 * Les partenaires (5 décembre 2026) : le code, le prénom et l'initiale, le
 * barème par formule, la prime d'un client (une fois, au 2ᵉ paiement d'un
 * abonnement, après la séance d'un Forfait Cortège, jamais pour une séance
 * d'essai), le lien partenaire, le bilan PDF (sans nom complet ni
 * coordonnées), et la politique de confidentialité qui le dit.
 * La base se rejoue sur le banc (tools/local/scenario-partenaires.mjs).
 *
 * Exécution : npx tsx tests/partner.test.mjs
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const { normalizeCode, firstNameInitial, rateKeyOfPlan, bonusOf, partnerLink, DEFAULT_PARTNER_RATES } = await import("../src/lib/partners-shared.ts");
const { renderPartnerReport } = await import("../src/lib/partner-pdf.ts");
const { fr } = await import("../src/lib/i18n/fr.ts");
const { en } = await import("../src/lib/i18n/en.ts");

let n = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const R = DEFAULT_PARTNER_RATES;
const facts = (o = {}) => ({ subscriptions: [], hasSession: false, cortegeDate: null, cortegeDoneAt: null, paid: null, ...o });

test("le code : sans tenir compte des majuscules, des espaces ni des accents", () => {
  assert.equal(normalizeCode(" diamo "), "DIAMO");
  assert.equal(normalizeCode("Diamo-2026"), "DIAMO-2026");
  assert.equal(normalizeCode("dïamo"), "DIAMO");
  assert.equal(normalizeCode("x"), null);
  assert.equal(normalizeCode("<script>"), null);
  assert.equal(normalizeCode(42), null);
});

test("le partenaire n'apprend que le prénom et l'initiale du nom", () => {
  assert.equal(firstNameInitial("Julie Exemple"), "Julie E.");
  assert.equal(firstNameInitial("  marie claire dubois "), "marie D.");
  assert.equal(firstNameInitial("Paul"), "Paul");
});

test("le barème se lit par la clé de la formule, jamais par son nom", () => {
  assert.equal(rateKeyOfPlan("essentiel-2h"), "standard");   // Essentiel
  assert.equal(rateKeyOfPlan("essentiel"), "standard");      // Premium
  assert.equal(rateKeyOfPlan("confort"), "standard");        // Premium Plus
  assert.equal(rateKeyOfPlan("executif"), "vip");
  assert.equal(rateKeyOfPlan("grande-famille"), "prestige");
  assert.deepEqual(R, { cortege: 5000, standard: 10000, vip: 20000, prestige: 30000 });
});

test("une séance d'essai seule ne vaut pas de prime", () => {
  const b = bonusOf(facts({ hasSession: true }), R);
  assert.equal(b.status, "none");
  assert.equal(b.service, "Séance d'essai");
  assert.equal(b.cents, 0);
});

test("un abonnement : en attente au 1er paiement, dû au 2ᵉ, à la date du 2ᵉ", () => {
  const one = bonusOf(facts({ subscriptions: [{ planKey: "executif", planName: "VIP", paidAt: ["2026-12-04T15:00:00Z"] }] }), R);
  assert.equal(one.status, "pending");
  assert.equal(one.detail, "1 paiement sur 2");
  assert.equal(one.cents, 20000);
  const two = bonusOf(facts({ subscriptions: [{ planKey: "executif", planName: "VIP", paidAt: ["2027-01-01T15:00:00Z", "2026-12-04T15:00:00Z"] }] }), R);
  assert.equal(two.status, "due");
  assert.equal(two.service, "Abonnement VIP");
  assert.equal(two.cents, 20000);
  assert.equal(two.dueAt, "2027-01-01T15:00:00Z");
  assert.equal(bonusOf(facts({ subscriptions: [{ planKey: "grande-famille", planName: "Prestige", paidAt: ["a", "b"] }] }), R).cents, 30000);
  assert.equal(bonusOf(facts({ subscriptions: [{ planKey: "confort", planName: "Premium Plus", paidAt: ["a", "b"] }] }), R).cents, 10000);
});

test("un essai puis un abonnement : la prime de l'abonnement", () => {
  const b = bonusOf(facts({ hasSession: true, subscriptions: [{ planKey: "essentiel-2h", planName: "Essentiel", paidAt: ["a", "b"] }] }), R);
  assert.equal(b.status, "due");
  assert.equal(b.service, "Abonnement Essentiel");
  assert.equal(b.cents, 10000);
});

test("le Forfait Cortège : en attente, puis dû quand la séance est faite", () => {
  assert.equal(bonusOf(facts({ cortegeDate: "2026-12-12" }), R).status, "pending");
  const b = bonusOf(facts({ cortegeDate: "2026-12-12", cortegeDoneAt: "2026-12-12T23:00:00Z" }), R);
  assert.equal(b.status, "due");
  assert.equal(b.cents, 5000);
  assert.equal(b.service, "Forfait Cortège");
});

test("une seule prime par client : la première due l'emporte ; versée, elle se fige", () => {
  const both = bonusOf(facts({
    cortegeDate: "2026-12-12", cortegeDoneAt: "2026-12-12T23:00:00Z",
    subscriptions: [{ planKey: "executif", planName: "VIP", paidAt: ["2026-12-20T00:00:00Z", "2027-01-15T00:00:00Z"] }],
  }), R);
  assert.equal(both.service, "Forfait Cortège");
  const paid = bonusOf(facts({ paid: { at: "2026-12-30T00:00:00Z", cents: 4500, service: "Forfait Cortège" },
    subscriptions: [{ planKey: "grande-famille", planName: "Prestige", paidAt: ["a", "b"] }] }), { ...R, cortege: 9900 });
  assert.equal(paid.status, "paid");
  assert.equal(paid.cents, 4500, "le montant versé ne suit pas un barème changé ensuite");
});

test("le lien partenaire, en français et en anglais", () => {
  assert.equal(partnerLink("https://www.nivexrepassage.ca", "DIAMO"), "https://www.nivexrepassage.ca/fr/reserver?code=DIAMO");
  assert.equal(partnerLink("https://www.nivexrepassage.ca/", "DIAMO", "en"), "https://www.nivexrepassage.ca/en/reserver?code=DIAMO");
});

test("le champ du tunnel, dans les deux langues, sans point d'exclamation", () => {
  assert.equal(fr.booking.step2.partnerCode, "Code partenaire (facultatif)");
  assert.equal(fr.booking.step2.partnerCodeUnknown, "Ce code n'est pas reconnu.");
  assert.equal(en.booking.step2.partnerCode, "Partner code (optional)");
  for (const s of [fr.booking.step2.partnerCode, fr.booking.step2.partnerCodeUnknown, en.booking.step2.partnerCodeUnknown]) assert.ok(!s.includes("!"));
});

test("la politique de confidentialité dit ce que le partenaire apprend, en français et en anglais", () => {
  const all = (d) => JSON.stringify(d.legal.privacy);
  assert.match(all(fr), /Code partenaire — .*Le partenaire apprend votre prénom et l'initiale de votre nom/);
  assert.match(all(en), /Partner code — .*The partner learns your first name and the initial of your last name/);
});

test("le bilan PDF : prénom et initiale, ni nom complet, ni courriel, ni téléphone", async () => {
  const report = {
    partner: { id: "p", name: "Diamo Uomo", code: "DIAMO", contactName: "Marc Exemple", phone: null, email: null, active: true, rates: R, createdAt: new Date() },
    month: "2026-12",
    clients: [
      { date: "2026-12-04", name: firstNameInitial("Julie Exemple"), service: "Séance d'essai", status: "none", cents: 0, detail: null },
      { date: "2026-12-05", name: firstNameInitial("Paul Exemple"), service: "Abonnement VIP", status: "pending", cents: 20000, detail: "1 paiement sur 2" },
    ],
    outstanding: [{ name: "Anne T.", service: "Forfait Cortège", cents: 5000, date: "2026-12-12" }],
    paidInMonth: [{ name: "Anne T.", service: "Forfait Cortège", cents: 5000, date: "2026-12-20" }],
    outstandingCents: 0, outstandingCount: 0,
  };
  const pdf = await renderPartnerReport(report, "2026-12-31");
  const dir = mkdtempSync(join(tmpdir(), "nivex-bilan-"));
  const f = join(dir, "b.pdf");
  writeFileSync(f, pdf);
  const t = execFileSync("pdftotext", ["-layout", f, "-"], { encoding: "utf8" }).replace(/[  ]/g, " ");
  rmSync(dir, { recursive: true, force: true });
  for (const s of ["BILAN PARTENAIRE", "Décembre 2026", "Diamo Uomo", "Code DIAMO", "Julie E.", "Paul E.", "Abonnement VIP",
    "En attente (1 paiement sur 2)", "Forfait Cortège", "50 $", "Merci de votre confiance."]) {
    assert.ok(t.includes(s), `le bilan dit « ${s} »`);
  }
  assert.ok(!t.includes("Julie Exemple") && !t.includes("Paul Exemple"), "aucun nom complet");
  assert.ok(!/@(?!nivexrepassage)/.test(t), "aucun courriel de client");
});

for (const [name, fn] of tests) {
  await fn();
  n++;
  console.log(`  ✓ ${name}`);
}
console.log(`\n${n} tests partenaires réussis.`);
