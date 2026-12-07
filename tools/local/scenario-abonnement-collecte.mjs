/**
 * L'abonnement collecte (7 décembre 2026), rejoué par le vrai code sur la
 * base locale, Google et Twilio simulés (tests/tools/fake-google.mjs) : rien
 * ne sort du conteneur.
 *
 *   node tools/local/neon-relay.mjs &
 *   bash -c 'source tools/local/env.sh && npx tsx tools/local/scenario-abonnement-collecte.mjs'
 *
 * Une abonnée test (test@example.com, 514 555-0123) prend Collecte 20 en
 * zone B, un pantalon, lavage et cintre : les passages des quatre premières
 * semaines, chaque livraison au passage suivant, l'agenda, la confirmation et
 * l'avis de l'artisan. Une séance à domicile ne peut pas se poser sur un
 * passage. Puis un passage annulé (le mois se prolonge, un passage s'ajoute),
 * le rappel de la veille avec le paiement, « Paiement reçu », et la fin de
 * l'abonnement sans avertir (seul l'artisan est prévenu). Tout s'efface à la
 * fin ; `KEEP=1` garde tout pour regarder l'onglet Abonnés.
 */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

const { fakeGoogle } = await import("../../tests/tools/fake-google.mjs");
const { sql, ensureSchema } = await import("../../src/lib/db.ts");
const { encrypt } = await import("../../src/lib/crypto.ts");
const { fromWall, dateKey, addDaysToKey } = await import("../../src/lib/time.ts");
const { createBooking } = await import("../../src/lib/bookings.ts");
const { getSettings } = await import("../../src/lib/settings.ts");
const pk = await import("../../src/lib/pickups.ts");
const plans = await import("../../src/lib/pickup-plans.ts");
const { DEFAULT_PICKUP_CONFIG, quotePlan } = await import("../../src/lib/pickup-shared.ts");

const TZ = "America/Toronto";
const HOST = "localhost:3000";
const EMAIL = "test@example.com";
const CLIENT = "+15145550123";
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
function parse(raw) {
  const b64 = (re) => (re.exec(raw)?.[1] ?? "").replace(/\s+/g, "");
  return {
    to: (/^To: (?:.*<)?([^<>\s]+@[^<>\s]+)>?$/m.exec(raw) ?? [])[1],
    subject: decode((/^Subject: (.*)$/m.exec(raw) ?? [])[1] ?? ""),
    text: Buffer.from(b64(/text\/plain; charset="UTF-8"\r\nContent-Transfer-Encoding: base64\r\n\r\n([A-Za-z0-9+/=\r\n]+)/), "base64").toString("utf8"),
  };
}
const mailsFrom = (from) => g.mails.slice(from).map(parse);
const clientMails = (from = 0) => mailsFrom(from).filter((m) => m.to === EMAIL);
const ownerMails = (from = 0) => mailsFrom(from).filter((m) => m.to !== EMAIL);
const clientTexts = (from = 0) => texts.slice(from).filter((x) => x.to === CLIENT);
const ownerTexts = (from = 0) => texts.slice(from).filter((x) => x.to === "+15145550199");

let n = 0;
const step = async (name, fn) => { await fn(); n++; console.log(`  ✓ ${name}`); };

await ensureSchema();
await sql()`INSERT INTO nivex_settings (id) VALUES (1) ON CONFLICT DO NOTHING`;
const HOURS = [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, enabled: true, open: day === 0 || day === 5 || day === 6 ? "07:00" : "18:00", close: "22:00" }));
await sql()`UPDATE nivex_settings SET refresh_token = ${encrypt("jeton-essai")}, owner_email = 'artisan@example.com', calendar_id = 'primary',
  paused = false, horizon_days = 90, lead_hours = 24, buffer_minutes = 30, slot_step = 30, min_minutes = 120,
  hours = ${JSON.stringify(HOURS)}::jsonb, hours_change = NULL WHERE id = 1`;
const configBefore = (await sql()`SELECT config FROM nivex_pickup_settings LIMIT 1`.catch(() => []))[0]?.config ?? null;
await pk.savePickupConfig(DEFAULT_PICKUP_CONFIG);

async function clean() {
  await sql()`DELETE FROM nivex_pickups WHERE client_email = ${EMAIL}`;
  await sql()`DELETE FROM nivex_pickup_subscriptions WHERE client_email = ${EMAIL}`;
  await sql()`DELETE FROM nivex_bookings WHERE client_email = ${EMAIL}`;
}
await clean();

const base = {
  locale: "fr", plan: "collecte-20", name: "Julie Exemple", email: EMAIL, phone: "514 555-0123",
  address: "8, rue de l'Essai, Montréal", postalCode: "H1A 1A1", dropoff: "door", dropoffNote: "Sac sur le perron",
  pants: 1, wash: true, hanger: true, perfume: false, starch: true, cleanDry: false, accept: true, partnerCode: "", comment: "", hp: "",
};
const live = async (id) => (await plans.listPickupSubscriptions()).find((s) => s.id === id);
const day = (iso) => dateKey(new Date(iso), TZ);

console.log("\nL'abonnement collecte, par le vrai code\n");

let sub, slot;
try {
  await step("les créneaux offerts : chaque passage des quatre premières semaines est libre", async () => {
    const offered = await plans.planSlots({ everyWeeks: 1 });
    assert.ok(offered.length > 5, `${offered.length} créneaux`);
    /* Un soir de semaine, pour la séance à domicile essayée plus bas. */
    slot = offered.find((s) => s.start === "17:30" && new Date(`${s.date}T12:00:00Z`).getUTCDay() === 2) ?? offered[0];
  });

  await step("hors zone, une formule inconnue et sans lavage ni « propres et secs » : refusés", async () => {
    await assert.rejects(plans.createPickupSubscription(plans.PlanInput.parse({ ...base, postalCode: "H7N 1A1", slot })), (e) => e.code === "out_of_area");
    await assert.rejects(plans.createPickupSubscription(plans.PlanInput.parse({ ...base, plan: "collecte-99", slot })), (e) => e.code === "invalid_plan");
    await assert.rejects(plans.createPickupSubscription(plans.PlanInput.parse({ ...base, wash: false, slot })), (e) => e.code === "clean_dry");
  });

  await step(`Collecte 20, zone B, ${slot.date} ${slot.start} : cinq passages chaque semaine, chaque livraison au passage suivant`, async () => {
    const m0 = g.mails.length, t0 = texts.length;
    const r = await plans.createPickupSubscription(plans.PlanInput.parse({ ...base, slot }));
    sub = r.subscription;
    assert.match(sub.ref, /^CLA-/);
    assert.equal(sub.zone, "B");
    assert.equal(r.passages.length, 5);
    for (let i = 0; i < r.passages.length; i++) {
      const p = r.passages[i];
      assert.equal(day(p.pickupStart), addDaysToKey(slot.date, 7 * i));
      assert.equal(p.estimateCents, 0);
      if (r.passages[i + 1]) assert.equal(p.deliveryStart.getTime(), r.passages[i + 1].pickupStart.getTime(), "livraison au passage suivant");
    }
    /* 100 $ + pantalon 4 × 2 $ + lavage 20 × 2,50 $ + cintre 20 × 1 $ + zone B 4 × 10 $ = 218 $. */
    const q = quotePlan(DEFAULT_PICKUP_CONFIG.plans.find((p) => p.key === "collecte-20"), { pants: 1, wash: true, hanger: true }, "B", DEFAULT_PICKUP_CONFIG, "fr");
    assert.equal(sub.cycleCents, q.cycleCents);
    assert.equal(sub.cycleCents, 10000 + 800 + 5000 + 2000 + 4000);
    assert.equal(g.visible().filter((e) => /^Passage · Julie Exemple · Collecte 20/.test(e.summary)).length, 5, "cinq passages à l'agenda");
    const c = clientMails(m0)[0];
    assert.ok(c, "confirmation au client");
    assert.match(c.text, /Collecte 20/);
    assert.match(c.text, /Total du mois : 218[\s\u00a0\u202f]\$/);
    assert.match(c.text, /L'équipe NIVEX/);
    assert.ok(ownerMails(m0).length >= 1, "avis de l'artisan");
    assert.match(clientTexts(t0)[0].body, /abonnement Collecte 20 est confirmé\. Premier passage le/);
    assert.ok(ownerTexts(t0).length >= 1, "texto de l'artisan");
  });

  await step("l'onglet Abonnés : formule, jour, mois 1 sur quatre passages", async () => {
    const v = await live(sub.id);
    assert.equal(v.planName, "Collecte 20");
    assert.match(v.rhythm, /^chaque (lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)/);
    assert.equal(v.perCycle, 4);
    assert.deepEqual(v.passages.map((p) => `${p.cycle}.${p.pos}`), ["1.1", "1.2", "1.3", "1.4", "2.1"]);
  });

  await step("une séance à domicile ne se pose pas sur un passage", async () => {
    const p2 = (await live(sub.id)).passages[1];
    const s = new Date(p2.start);
    await assert.rejects(createBooking({
      locale: "fr", units: [], name: "Marc Exemple", email: EMAIL, phone: "514 555-0123", address: "9, rue de l'Essai", city: "Longueuil",
      postalCode: "J4K 1A1", startsAt: new Date(s.getTime() + 30 * 60_000).toISOString(), consent: true, board: "yes",
    }, HOST), (e) => /slot|taken|invalid|closed/i.test(String(e?.code ?? e?.message)));
  });

  await step("le 2ᵉ passage annulé, « Avertir le client » cochée : le mois se prolonge", async () => {
    const before = await live(sub.id);
    const p2 = before.passages[1];
    const m0 = g.mails.length, t0 = texts.length;
    const r = await plans.cancelPassage({ id: p2.id });
    assert.deepEqual(r.notified, { email: true, sms: true });
    assert.match(clientMails(m0)[0].subject, /annul/i);
    assert.match(clientTexts(t0)[0].body, /est annulé\. Votre mois se prolonge d'autant\./);
    const v = await live(sub.id);
    assert.deepEqual(v.passages.map((p) => p.cycle ? `${p.cycle}.${p.pos}` : "annulé"), ["1.1", "annulé", "1.2", "1.3", "1.4"]);
    const all = (await pk.listPickups()).filter((p) => p.subscriptionId === sub.id).sort((a, b) => a.seq - b.seq);
    assert.equal(all[0].deliveryStart.getTime(), all[2].pickupStart.getTime(), "les vêtements du 1er passage reviennent au 3ᵉ");
    assert.equal(g.visible().filter((e) => /^Passage · Julie Exemple/.test(e.summary)).length, 4, "le passage annulé quitte l'agenda");
  });

  await step("une semaine plus tard, la tâche du matin pose le passage suivant (quatre semaines d'avance)", async () => {
    const later = new Date(new Date(`${slot.date}T15:00:00Z`).getTime() + 7 * 86_400_000);
    const r = await plans.runPickupPlansDaily(later, await getSettings());
    assert.equal(r.passagesAdded, 1);
    assert.equal((await plans.runPickupPlansDaily(later, await getSettings())).passagesAdded, 0, "jamais deux fois");
    const v = await live(sub.id);
    assert.deepEqual(v.passages.map((p) => p.cycle ? `${p.cycle}.${p.pos}` : "annulé"), ["1.1", "annulé", "1.2", "1.3", "1.4", "2.1"]);
    assert.equal(g.visible().filter((e) => /^Passage · Julie Exemple/.test(e.summary)).length, 5);
  });

  await step("le rappel de la veille du premier passage : courriel (paiement du mois) et texto", async () => {
    const p1 = (await live(sub.id)).passages[0];
    const eve = new Date(new Date(p1.start).getTime() - 20 * 3600_000);
    const m0 = g.mails.length, t0 = texts.length;
    const r = await pk.runPickupDaily(eve, await getSettings());
    assert.equal(r.pickupReminders, 1);
    assert.equal(r.pickupSmsReminders, 1);
    const mail = clientMails(m0)[0];
    assert.match(mail.text, /Le mois se règle à ce passage/, mail.text);
    assert.match(clientTexts(t0)[0].body, /nous passons demain, .*récupérer vos vêtements/);
    const again = await pk.runPickupDaily(eve, await getSettings());
    assert.equal(again.pickupReminders + again.pickupSmsReminders, 0, "jamais deux fois");
  });

  await step("« Paiement reçu » pour le mois 1", async () => {
    await plans.setPlanCyclePaid({ id: sub.id, cycle: 1, paid: true });
    assert.deepEqual((await live(sub.id)).paidCycles, [1]);
  });

  await step("fin de l'abonnement sans avertir : passages annulés, rien au client, l'artisan est prévenu", async () => {
    const m0 = g.mails.length, t0 = texts.length;
    const r = await plans.endPickupSubscription({ id: sub.id });
    assert.equal(r.subscription.status, "ended");
    assert.equal(r.cancelled, 5);
    assert.equal(clientMails(m0).length, 0);
    assert.equal(clientTexts(t0).length, 0);
    assert.ok(ownerMails(m0).some((m) => /non averti/i.test(m.subject)), "avis à l'artisan");
    assert.equal(g.visible().filter((e) => /^Passage · Julie Exemple/.test(e.summary)).length, 0, "l'agenda est vidé");
  });

  await step("rien de ce que reçoit l'abonnée ne dit « je », « mon », « ma » ni « à la main »", async () => {
    const mine = /(^|[\s«(])((je|me|mon|ma|moi)(?=[\s,.;:!?»)])|[jm]['’])/i;
    const bodies = [...clientMails(0).map((m) => `${m.subject}\n${m.text}`), ...clientTexts(0).map((x) => x.body)];
    assert.ok(bodies.length >= 6);
    for (const b of bodies) {
      assert.doesNotMatch(b.replace(/Répondez STOP[^.]*\./g, ""), mine, b);
      assert.doesNotMatch(b, /à la main/i, b);
    }
  });

  console.log(`\n${n} étapes réussies.`);
} finally {
  if (!process.env.KEEP) {
    await clean();
    if (configBefore) await pk.savePickupConfig(configBefore);
  }
}
