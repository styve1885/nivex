/**
 * Les revenus par client (27 décembre 2026), rejoués par le vrai code sur la
 * base locale : rien ne sort du conteneur.
 *
 *   node tools/local/neon-relay.mjs &
 *   bash -c 'source tools/local/env.sh && npx tsx tools/local/scenario-revenus.mjs'
 *
 * Des clients fictifs (@example.com) depuis septembre 2026 : une cliente à la
 * séance (première séance à 50 $, payée Square avec pourboire ; une seconde
 * corrigée de 110 $ à 120 $), un abonné VIP (neuf visites, une annulée : deux
 * cycles, le premier payé, le second « à encaisser » puis payé ici, ce que
 * l'onglet Abonnés voit), une cliente apportée par un partenaire, un
 * nettoyeur (deux séances en atelier), une collecte livrée et payée, un
 * paiement ajouté à la main (modifié, annulé, rétabli), une séance passée à
 * compléter et une à venir. Puis les totaux, la provenance, le partenaire, le
 * journal et l'export du mois. Tout s'efface ; `KEEP=1` garde tout pour
 * regarder l'onglet.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const { sql, ensureSchema } = await import("../../src/lib/db.ts");
const { fromWall } = await import("../../src/lib/time.ts");
const r = await import("../../src/lib/revenue.ts");

const TZ = "America/Toronto";
const at = (y, m, d, h = 18) => fromWall({ year: y, month: m, day: d, hour: h, minute: 0 }, TZ).toISOString();
const plus = (iso, min) => new Date(new Date(iso).getTime() + min * 60_000).toISOString();
const EMAILS = ["julie.essai@example.com", "marc.essai@example.com", "lea.essai@example.com", "anne.essai@example.com", "tel.essai@example.com"];
const NOW = new Date(at(2026, 12, 27, 12));
let n = 0;
const step = async (name, fn) => { await fn(); n++; console.log(`  ✓ ${name}`); };
const q = () => sql();

async function clean() {
  const subIds = (await q()`SELECT id FROM nivex_subscriptions WHERE client_email = ANY(${EMAILS}::text[])`).map((x) => x.id);
  await q()`DELETE FROM nivex_payment_log WHERE entry_key LIKE ANY(${[
    ...(await q()`SELECT id FROM nivex_bookings WHERE client_email = ANY(${EMAILS}::text[])`).map((x) => `b:${x.id}`),
    ...subIds.map((id) => `sub:${id}:%`),
    ...(await q()`SELECT id FROM nivex_pickups WHERE client_email = ANY(${EMAILS}::text[])`).map((x) => `pk:${x.id}`),
    ...(await q()`SELECT s.id FROM nivex_pro_sessions s JOIN nivex_pro_clients c ON c.id = s.client_id WHERE c.email = 'atelier.essai@example.com'`).map((x) => `pro:${x.id}`),
    ...(await q()`SELECT id FROM nivex_payments WHERE client_name LIKE '%(essai)%'`).map((x) => `m:${x.id}`),
  ]}::text[])`;
  await q()`DELETE FROM nivex_payments WHERE client_name LIKE '%(essai)%'
    OR source_key LIKE ANY(${[...subIds.map((id) => `sub:${id}:%`)]}::text[])
    OR source_key IN (SELECT 'b:' || id FROM nivex_bookings WHERE client_email = ANY(${EMAILS}::text[]))
    OR source_key IN (SELECT 'pk:' || id FROM nivex_pickups WHERE client_email = ANY(${EMAILS}::text[]))
    OR source_key IN (SELECT 'pro:' || s.id FROM nivex_pro_sessions s JOIN nivex_pro_clients c ON c.id = s.client_id WHERE c.email = 'atelier.essai@example.com')`;
  await q()`DELETE FROM nivex_bookings WHERE client_email = ANY(${EMAILS}::text[])`;
  await q()`DELETE FROM nivex_subscriptions WHERE client_email = ANY(${EMAILS}::text[])`;
  await q()`DELETE FROM nivex_pickups WHERE client_email = ANY(${EMAILS}::text[])`;
  await q()`DELETE FROM nivex_pro_clients WHERE email = 'atelier.essai@example.com'`;
  await q()`DELETE FROM nivex_partner_clients WHERE client_email = ANY(${EMAILS}::text[])`;
  await q()`DELETE FROM nivex_partners WHERE code = 'ESSAI'`;
}

let seq = 0;
async function booking(o) {
  const id = randomUUID();
  seq++;
  await q()`
    INSERT INTO nivex_bookings (id, ref, manage_token, status, client_name, client_email, client_phone, address, city, postal_code,
      items, starts_at, ends_at, duration_minutes, estimate_cents, travel_fee_cents, setup_minutes, completed_at, subscription_id,
      done_at, heard_from, utm_source, created_at)
    VALUES (${id}, ${`ESSAI${Date.now()}${seq}`}, ${randomUUID()}, ${o.status ?? "confirmed"}, ${o.name}, ${o.email}, '514 555-0123',
      '8, rue de l''Essai', 'Saint-Lambert', 'J4P 1A1', '[]'::jsonb, ${o.start}, ${plus(o.start, 120)}, 120, ${o.cents ?? 0},
      ${o.fee ?? 0}, 0, ${o.completed ?? null}, ${o.sub ?? null}, ${o.done ?? null}, ${o.heard ?? null}, ${o.utm ?? null}, ${o.created ?? o.start})`;
  return id;
}

await ensureSchema();
await clean();

const ids = {};
await step("des clients fictifs depuis septembre 2026", async () => {
  ids.julie1 = await booking({ name: "Julie Essai", email: EMAILS[0], start: at(2026, 9, 20, 10), cents: 5000, completed: at(2026, 9, 20, 12), heard: "porte-a-porte" });
  ids.julie2 = await booking({ name: "Julie Essai", email: EMAILS[0], start: at(2026, 10, 18, 10), cents: 11000, completed: at(2026, 10, 18, 12) });
  ids.julieTodo = await booking({ name: "Julie Essai", email: EMAILS[0], start: at(2026, 12, 20, 10), cents: 11000 });
  ids.julieNext = await booking({ name: "Julie Essai", email: EMAILS[0], start: at(2027, 1, 10, 10), cents: 11000 });

  ids.sub = randomUUID();
  await q()`
    INSERT INTO nivex_subscriptions (id, ref, manage_token, plan_key, plan_name, visits_per_cycle, every_weeks, minutes_per_visit,
      grid_anchor, grid_hm, client_name, client_email, client_phone, address, city, postal_code, cycle_cents, travel_fee_cents,
      paid_cycles, paid_amounts, created_at)
    VALUES (${ids.sub}, ${`ABESSAI${Date.now()}`}, ${randomUUID()}, 'executif', 'VIP', 4, 1, 120, '2026-11-03', '18:00', 'Marc Essai', ${EMAILS[1]},
      '514 555-0123', '8, rue de l''Essai', 'Saint-Lambert', 'J4P 1A1', 40000, 0,
      ${JSON.stringify({ 1: at(2026, 11, 3, 20) })}::jsonb, ${JSON.stringify({ 1: 40000 })}::jsonb, ${at(2026, 10, 28, 9)})`;
  const days = [[11, 3], [11, 10], [11, 17], [11, 24], [12, 1], [12, 8], [12, 15], [12, 22], [12, 29]];
  for (const [i, [m, d]] of days.entries()) {
    const s = at(2026, m, d, 18);
    await booking({
      name: "Marc Essai", email: EMAILS[1], start: s, sub: ids.sub, status: i === 2 ? "cancelled" : "confirmed",
      done: i !== 2 && new Date(s) < NOW ? plus(s, 120) : null, heard: i === 0 ? "google" : null, created: at(2026, 10, 28, 9),
    });
  }

  ids.partner = (await q()`INSERT INTO nivex_partners (name, code) VALUES ('Boutique Essai', 'ESSAI') RETURNING id`)[0].id;
  ids.lea = await booking({ name: "Léa Essai", email: EMAILS[2], start: at(2026, 12, 5, 10), cents: 11000, completed: at(2026, 12, 5, 12) });
  await q()`INSERT INTO nivex_partner_clients (client_email, client_name, partner_id, source) VALUES (${EMAILS[2]}, 'Léa Essai', ${ids.partner}, 'owner')`;

  ids.pro = (await q()`INSERT INTO nivex_pro_clients (business, address, contact_name, phone, email, rate_kind, rate_cents)
    VALUES ('Nettoyeur Essai', '1, rue de l''Atelier, Longueuil', 'Contact Essai', '514 555-0123', 'atelier.essai@example.com', 'contrat', 2800)
    RETURNING id`)[0].id;
  ids.pro1 = (await q()`INSERT INTO nivex_pro_sessions (client_id, starts_at, ends_at, rate_cents, actual_start, actual_end)
    VALUES (${ids.pro}, ${at(2026, 12, 1, 8)}, ${at(2026, 12, 1, 12)}, 2800, ${at(2026, 12, 1, 8)}, ${at(2026, 12, 1, 13)}) RETURNING id`)[0].id;
  ids.pro2 = (await q()`INSERT INTO nivex_pro_sessions (client_id, starts_at, ends_at, rate_cents)
    VALUES (${ids.pro}, ${at(2026, 12, 8, 8)}, ${at(2026, 12, 8, 12)}, 2800) RETURNING id`)[0].id;

  ids.pickup = (await q()`INSERT INTO nivex_pickups (ref, status, client_name, client_email, client_phone, address, postal_code, zone,
      pickup_start, pickup_end, delivery_start, delivery_end, estimate_cents, total_cents, picked_at, delivered_at, paid_at, payment_method, utm_source)
    VALUES ('CLESSAI1', 'paid', 'Anne Essai', ${EMAILS[3]}, '514 555-0123', '8, rue de l''Essai', 'J4P 1A1', 'A',
      ${at(2026, 11, 16, 18)}, ${at(2026, 11, 16, 21)}, ${at(2026, 11, 17, 18)}, ${at(2026, 11, 17, 21)}, 4400, 4800,
      ${at(2026, 11, 16, 19)}, ${at(2026, 11, 17, 19)}, ${at(2026, 11, 17, 19)}, 'interac', 'facebook') RETURNING id`)[0].id;
});

await step("les entrées se lisent : séances, cycles, atelier, collecte", async () => {
  const d = await r.loadRevenue(NOW);
  const mine = d.entries.filter((e) => EMAILS.some((m) => e.clientKey === `e:${m}`) || e.clientKey === `pro:${ids.pro}`);
  const subs = mine.filter((e) => e.key.startsWith(`sub:${ids.sub}:`)).sort((a, b) => a.key.localeCompare(b.key));
  assert.equal(subs.length, 2, "neuf visites, une annulée : deux cycles");
  assert.deepEqual(subs.map((e) => e.status), ["paid", "due"]);
  assert.equal(mine.find((e) => e.key === `b:${ids.julieTodo}`).status, "due");
  assert.equal(mine.find((e) => e.key === `b:${ids.julieNext}`).status, "planned");
  assert.equal(mine.find((e) => e.key === `pro:${ids.pro1}`).amountCents, 5 * 2800, "les heures réelles : 5 h");
  assert.equal(mine.find((e) => e.key === `pro:${ids.pro2}`).amountCents, 4 * 2800, "les heures prévues : 4 h");
  assert.equal(mine.find((e) => e.key === `pk:${ids.pickup}`).status, "paid");
  const marc = d.clients.find((c) => c.key === `e:${EMAILS[1]}`);
  assert.equal(marc.category, "abonne");
  assert.equal(marc.formula, "Abonnement VIP");
  assert.equal(marc.provenance, "google");
  assert.equal(d.clients.find((c) => c.key === `e:${EMAILS[2]}`).provenance, "partenaire");
  assert.equal(d.clients.find((c) => c.key === `e:${EMAILS[3]}`).provenance, "facebook");
  assert.equal(d.clients.find((c) => c.key === `pro:${ids.pro}`).category, "entreprise");
});

await step("payée Square avec pourboire, montant corrigé, payée Interac", async () => {
  await r.saveAdjustment({ key: `b:${ids.julie1}`, amountCents: null, taxCents: null, tipCents: 1000, method: "square", paidOn: null, note: null });
  await r.setEntryPaid({ key: `b:${ids.julie1}`, paid: true, paidOn: "2026-09-20", method: "square" }, NOW);
  await r.saveAdjustment({ key: `b:${ids.julie2}`, amountCents: 12000, taxCents: null, tipCents: 0, method: "interac", paidOn: null, note: "Temps de plus sur place" });
  await r.setEntryPaid({ key: `b:${ids.julie2}`, paid: true, paidOn: "2026-10-18" }, NOW);
  await r.setEntryPaid({ key: `b:${ids.lea}`, paid: true, paidOn: "2026-12-05", method: "interac" }, NOW);
  await r.setEntryPaid({ key: `pro:${ids.pro1}`, paid: true, paidOn: "2026-12-08", method: "interac" }, NOW);
  const d = await r.loadRevenue(NOW);
  const j = d.clients.find((c) => c.key === `e:${EMAILS[0]}`);
  assert.equal(j.totalCents, 5000 + 12000);
  assert.equal(j.tipsCents, 1000);
  assert.equal(j.upcomingCents, 11000 + 11000, "à encaisser et à venir, à part");
  assert.equal(d.entries.find((e) => e.key === `b:${ids.julie1}`).method, "square");
});

await step("le cycle 2 de l'abonné, payé ici : l'onglet Abonnés le voit", async () => {
  await r.setEntryPaid({ key: `sub:${ids.sub}:2`, paid: true, paidOn: "2026-12-01" }, NOW);
  const row = (await q()`SELECT paid_cycles, paid_amounts FROM nivex_subscriptions WHERE id = ${ids.sub}`)[0];
  assert.ok(row.paid_cycles["2"]);
  assert.equal(Number(row.paid_amounts["2"]), 40000);
  const d = await r.loadRevenue(NOW);
  assert.equal(d.clients.find((c) => c.key === `e:${EMAILS[1]}`).totalCents, 80000);
});

await step("un paiement ajouté à la main : modifié, annulé, rétabli, au journal", async () => {
  const body = { clientKey: null, clientName: "Client au téléphone (essai)", clientEmail: EMAILS[4], category: "particulier", service: "seance",
    amountCents: 9000, taxCents: null, tipCents: 0, method: "square", paidOn: "2026-10-10", note: "Séance prise par téléphone" };
  ids.manual = await r.addPayment(body);
  await r.updatePayment(ids.manual, { ...body, amountCents: 9500 });
  await r.cancelPayment(ids.manual, true);
  let d = await r.loadRevenue(NOW);
  assert.equal(d.entries.find((e) => e.key === `m:${ids.manual}`).status, "cancelled");
  await r.cancelPayment(ids.manual, false);
  d = await r.loadRevenue(NOW);
  assert.equal(d.entries.find((e) => e.key === `m:${ids.manual}`).amountCents, 9500);
  const log = await r.paymentLog(`m:${ids.manual}`);
  assert.deepEqual(log.map((l) => l.action), ["restore", "cancel", "update", "create"]);
  assert.equal(log[2].before.amountCents, 9000);
  assert.equal(log[2].after.amountCents, 9500);
});

await step("une séance retirée puis remise ; une entrée payée par sa commande ne se décoche pas ici", async () => {
  await r.setEntryCancelled(`b:${ids.julieTodo}`, true);
  let d = await r.loadRevenue(NOW);
  assert.equal(d.entries.find((e) => e.key === `b:${ids.julieTodo}`).status, "cancelled");
  await r.setEntryCancelled(`b:${ids.julieTodo}`, false);
  d = await r.loadRevenue(NOW);
  assert.equal(d.entries.find((e) => e.key === `b:${ids.julieTodo}`).status, "due");
  await assert.rejects(r.setEntryPaid({ key: `pk:${ids.pickup}`, paid: false }, NOW), /source_paid/);
});

await step("totaux, catégories, provenance, partenaire, export de décembre", async () => {
  const d = await r.loadRevenue(NOW);
  const p = d.partners.find((x) => x.partnerId === ids.partner);
  assert.equal(p.clients, 1);
  assert.equal(p.collectedCents, 11000);
  assert.ok(d.totals.byProvenance.some((x) => x.key === "partenaire"));
  assert.ok(d.totals.byCategory.entreprise >= 14000);
  const csv = await r.revenueMonthCsv("2026-12", NOW);
  assert.match(csv, /Léa Essai;Particuliers;Séance à domicile;Séance du 5 déc\. 2026;110,00;0,00;0,00;Interac;110,00;/);
  assert.match(csv, /Marc Essai;Abonnés;Abonnement;Abonnement VIP · cycle 2;400,00/);
  assert.doesNotMatch(csv, /Julie Essai/, "Julie n'a rien payé en décembre");
});

if (process.env.KEEP) console.log("  (KEEP=1 : les données d'essai restent en base)");
else await clean();
console.log(`\n${n} étapes réussies`);
