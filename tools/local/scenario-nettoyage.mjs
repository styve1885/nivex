/**
 * Le nettoyage (29 décembre 2026), rejoué par le vrai code sur la base
 * locale, Google et Twilio simulés (tests/tools/fake-google.mjs) : rien ne
 * sort du conteneur.
 *
 *   node tools/local/neon-relay.mjs &
 *   bash -c 'source tools/local/env.sh && npx tsx tools/local/scenario-nettoyage.mjs'
 *
 * Une collecte « Avec nettoyage » (test@example.com) : 5 chemises et une
 * parure passent à la grille (5 chemises, 2 draps, 2 taies), une nappe reste
 * au repassage ; la livraison tombe 4 jours ouvrables après ; la confirmation
 * porte le nettoyage, la TPS et la TVQ, jamais le coût du nettoyeur. Puis
 * l'artisan ajoute un veston et l'express, note le coût du nettoyeur : le
 * total se recalcule, la facture de la livraison porte une ligne par article.
 * Enfin une visite ajoutée (prospect) reçoit du nettoyage depuis Collectes :
 * il paraît dans les revenus (`cl:`), taxes à part, et jamais dans le suivi.
 *
 * Tout s'efface à la fin, compteur de factures compris ; `KEEP=1` garde la
 * commande et la visite pour regarder l'onglet Collectes.
 */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

const { fakeGoogle } = await import("../../tests/tools/fake-google.mjs");
const { sql, ensureSchema } = await import("../../src/lib/db.ts");
const { encrypt } = await import("../../src/lib/crypto.ts");
const { dateKey, addDaysToKey, weekdayOfKey } = await import("../../src/lib/time.ts");
const pk = await import("../../src/lib/pickups.ts");
const { listManualCleaning, saveManualCleaning } = await import("../../src/lib/cleaning.ts");
const { addManualVisit, loadVisits } = await import("../../src/lib/safety.ts");
const { loadRevenue } = await import("../../src/lib/revenue.ts");
const { DEFAULT_PICKUP_CONFIG, addBusinessDays } = await import("../../src/lib/pickup-shared.ts");
const { quoteCleaning } = await import("../../src/lib/cleaning-shared.ts");

const TZ = "America/Toronto";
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
const parse = (raw) => ({
  to: (/^To: (?:.*<)?([^<>\s]+@[^<>\s]+)>?$/m.exec(raw) ?? [])[1],
  subject: decode((/^Subject: (.*)$/m.exec(raw) ?? [])[1] ?? ""),
  text: Buffer.from(((/text\/plain; charset="UTF-8"\r\nContent-Transfer-Encoding: base64\r\n\r\n([A-Za-z0-9+/=\r\n]+)/.exec(raw) ?? [])[1] ?? "").replace(/\s+/g, ""), "base64").toString("utf8"),
});
const clientMails = (from = 0) => g.mails.slice(from).map(parse).filter((m) => m.to === EMAIL);

const today = dateKey(new Date(), TZ);
const year = Number(today.slice(0, 4));
let n = 0;
const step = async (name, fn) => { await fn(); n++; console.log(`  ✓ ${name}`); };

await ensureSchema();
await sql()`INSERT INTO nivex_settings (id) VALUES (1) ON CONFLICT DO NOTHING`;
const HOURS = [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, enabled: true, open: day === 0 || day === 5 || day === 6 ? "07:00" : "18:00", close: "22:00" }));
await sql()`UPDATE nivex_settings SET refresh_token = ${encrypt("jeton-essai")}, owner_email = 'artisan@example.com', calendar_id = 'primary',
  paused = false, horizon_days = 90, lead_hours = 24, buffer_minutes = 30, slot_step = 30, min_minutes = 120,
  hours = ${JSON.stringify(HOURS)}::jsonb, hours_change = NULL WHERE id = 1`;
await pk.savePickupConfig(DEFAULT_PICKUP_CONFIG);
const counterBefore = (await sql()`SELECT next FROM nivex_invoice_counters WHERE year = ${year}`)[0]?.next ?? null;
const PROSPECT = "Prospect Essai";
async function clean() {
  await sql()`DELETE FROM nivex_invoices WHERE bill_to->>'email' = ${EMAIL}`;
  await sql()`DELETE FROM nivex_pickups WHERE client_email = ${EMAIL}`;
  await sql()`DELETE FROM nivex_safety_visits WHERE client_name = ${PROSPECT}`;
}
await clean();

console.log("\nLe nettoyage, par le vrai code\n");
let p;
await step("une collecte « Avec nettoyage » : chemises et parure à la grille, livrée 4 jours ouvrables après", async () => {
  const slots = await pk.offeredSlots(true);
  const slot = slots.find((s) => weekdayOfKey(s.date) === 1) ?? slots[0];
  const m0 = g.mails.length;
  p = await pk.createPickup({
    locale: "fr", name: "Julie Exemple", email: EMAIL, phone: "514 555-0123", address: "8, rue de l'Essai, Longueuil",
    postalCode: "J4K 1A1", dropoff: "door", dropoffNote: "", counts: { chemise: 5, "parure-double": 1, "nappe-petite": 0, polo: 0 },
    wash: true, hanger: false, perfume: false, starch: false, cleanDry: false, accept: true, partnerCode: "", comment: "", hp: "",
    slot: { date: slot.date, start: slot.start, end: slot.end },
  });
  assert.deepEqual(Object.fromEntries(p.cleaning.lines.map((l) => [l.key, l.qty])), { chemise: 5, drap: 2, taie: 2 });
  assert.equal(p.prices.products.every((x) => x.washCents === 0), true, "plus de supplément de lavage figé");
  const del = pk.legSlot(p.deliveryStart, p.deliveryEnd, TZ).date;
  assert.ok(del >= addBusinessDays(slot.date, 4), `livraison ${del} au plus tôt 4 jours ouvrables après ${slot.date}`);
  const t = pk.pickupTotals(p);
  assert.equal(t.cleaning.subtotalCents, 5 * 695 + 2 * 1295 + 2 * 595);
  assert.equal(t.totalCents, t.subtotalCents + t.gstCents + t.qstCents);
  const mail = clientMails(m0)[0];
  assert.ok(mail, "confirmation au client");
  for (const x of ["Nettoyage · Chemise", "Nettoyage · Drap", "TPS", "TVQ", "Avec nettoyage"]) assert.ok(mail.text.includes(x), `${x} absent :\n${mail.text}`);
});

await step("l'artisan ajoute un veston et l'express, note le coût du nettoyeur : le total suit, le client n'en sait rien", async () => {
  await pk.setPickupStatus({ id: p.id, status: "picked" });
  p = await pk.savePickupDetails({ id: p.id, slipNo: "B-NET-1", actual: {},
    cleaning: { counts: { chemise: 5, drap: 2, taie: 2, veston: 1 }, express: true, costCents: 4200 } });
  const q = quoteCleaning(p.cleaning);
  assert.equal(q.itemsCents, 5 * 695 + 2 * 1295 + 2 * 595 + 1595);
  assert.equal(q.expressCents, Math.round(q.itemsCents * 0.2));
  assert.equal(p.cleaning.costCents, 4200);
  const t = pk.pickupTotals(p);
  assert.equal(t.pressingCents, 0, "le nettoyage dépasse 100 $ : la collecte est offerte");
  assert.equal(p.totalCents, t.subtotalCents, "le montant gardé est avant taxes");
});

await step("Livrée : la facture porte une ligne par article et l'express, jamais le coût", async () => {
  await pk.setPickupStatus({ id: p.id, status: "processing" });
  await pk.setPickupStatus({ id: p.id, status: "ready", notify: false });
  const r = await pk.setPickupStatus({ id: p.id, status: "delivered" });
  assert.equal(r.invoice?.sent, true, JSON.stringify(r.invoice));
  const [inv] = await sql()`SELECT lines FROM nivex_invoices WHERE bill_to->>'email' = ${EMAIL}`;
  const labels = inv.lines.map((l) => l.label);
  for (const x of ["Nettoyage · Chemise", "Nettoyage · Veston", "Nettoyage express"]) assert.ok(labels.includes(x), `${x} : ${labels}`);
  assert.doesNotMatch(JSON.stringify(inv.lines), /4200|42,00|nettoyeur/i);
});

let visit;
await step("une visite ajoutée reçoit du nettoyage depuis Collectes ; il paraît dans les revenus, pas dans le suivi", async () => {
  const day = addDaysToKey(today, 3);
  const r = await addManualVisit({ kind: "prospect", date: day, start: "18:00", end: "19:00", address: "1, rue de l'Exemple, Brossard", name: PROSPECT, phone: "514 555-0123" });
  assert.ok(r.ok, JSON.stringify(r));
  visit = r.key.slice(2);
  assert.ok((await listManualCleaning()).some((v) => v.id === visit));
  await saveManualCleaning({ id: visit, cleaning: { counts: { "complet-2": 1, cravate: 2 }, express: false, costCents: 1800 } });
  const rev = await loadRevenue();
  const e = rev.entries.find((x) => x.key === `cl:${visit}`);
  assert.ok(e, "l'entrée du nettoyage");
  assert.equal(e.service, "nettoyage");
  assert.equal(e.amountCents, 2495 + 2 * 1095);
  assert.equal(e.taxCents, Math.round(e.amountCents * 0.05) + Math.round(e.amountCents * 0.09975));
  const sv = await loadVisits(new Date(Date.now() - 86_400_000), new Date(Date.now() + 10 * 86_400_000));
  assert.doesNotMatch(JSON.stringify(sv), /cleaning|complet-2|1800/, "le suivi ne voit ni le nettoyage ni un montant");
  await saveManualCleaning({ id: visit, cleaning: { counts: {} } });
  assert.equal((await loadRevenue()).entries.some((x) => x.key === `cl:${visit}`), false, "vidé, il quitte les revenus");
  await saveManualCleaning({ id: visit, cleaning: { counts: { "complet-2": 1, cravate: 2 }, costCents: 1800 } });
});

if (process.env.KEEP !== "1") {
  await clean();
  if (counterBefore === null) await sql()`DELETE FROM nivex_invoice_counters WHERE year = ${year}`;
  else await sql()`UPDATE nivex_invoice_counters SET next = ${counterBefore} WHERE year = ${year}`;
  console.log("\n  (commande, facture et visite d'essai effacées, compteur rétabli)");
} else console.log("\n  KEEP=1 : la commande et la visite restent pour regarder l'onglet Collectes");
console.log(`\n${n} étapes réussies.`);
process.exit(0);
