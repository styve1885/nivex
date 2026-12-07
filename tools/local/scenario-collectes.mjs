/**
 * La collecte et livraison (6 décembre 2026), rejouée par le vrai code sur la
 * base locale, Google et Twilio simulés (tests/tools/fake-google.mjs) : rien
 * ne sort du conteneur.
 *
 *   node tools/local/neon-relay.mjs &
 *   bash -c 'source tools/local/env.sh && npx tsx tools/local/scenario-collectes.mjs'
 *
 * Deux commandes avec test@example.com : l'une sans lavage un lundi soir
 * (livrée le lendemain soir, 24 heures), l'autre avec lavage un vendredi
 * matin (livrée trois jours plus tard). Chacune passe par tous les statuts —
 * Réservée, Ramassée, En traitement, Prête, Livrée, Payée — avec le
 * bordereau, les pièces réellement reçues, une photo de défaut, la facture
 * envoyée à la livraison (PDF relu) et payée. Puis : un code postal hors
 * zone, un créneau pris par une séance à domicile, la séance à domicile
 * refusée sur un créneau de tournée, la tournée du jour, et les textes reçus
 * par le client (en « nous », signés « L'équipe NIVEX »).
 *
 * Les PDF vont dans `OUT` (par défaut /tmp/nivex-collectes). Tout s'efface à
 * la fin, compteur de factures compris ; `KEEP=1` garde tout pour regarder
 * l'onglet Collectes.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";

const { fakeGoogle } = await import("../../tests/tools/fake-google.mjs");
const { sql, ensureSchema } = await import("../../src/lib/db.ts");
const { encrypt } = await import("../../src/lib/crypto.ts");
const { fromWall, dateKey, addDaysToKey, weekdayOfKey } = await import("../../src/lib/time.ts");
const { createBooking } = await import("../../src/lib/bookings.ts");
const pk = await import("../../src/lib/pickups.ts");
const inv = await import("../../src/lib/invoices.ts");
const { DEFAULT_PICKUP_CONFIG } = await import("../../src/lib/pickup-shared.ts");

const TZ = "America/Toronto";
const HOST = "localhost:3000";
const EMAIL = "test@example.com";
const OUT = process.env.OUT ?? "/tmp/nivex-collectes";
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
    pdf: Buffer.from(b64(/Content-Type: application\/pdf;[^\r\n]*\r\nContent-Disposition:[^\r\n]*\r\nContent-Transfer-Encoding: base64\r\n\r\n([A-Za-z0-9+/=\r\n]+)/), "base64"),
  };
}
const clientMails = (from = 0) => g.mails.slice(from).map(parse).filter((m) => m.to === EMAIL);
const pdfText = (file) => execFileSync("pdftotext", ["-layout", file, "-"], { encoding: "utf8" }).replace(/[  ]/g, " ");

const ymd = (key) => Object.fromEntries(key.split("-").map((x, i) => [["year", "month", "day"][i], Number(x)]));
const at = (key, h, m = 0) => fromWall({ ...ymd(key), hour: h, minute: m }, TZ);
const today = dateKey(new Date(), TZ);
const year = Number(today.slice(0, 4));
const next = (weekday, from = 2) => { let k = addDaysToKey(today, from); while (weekdayOfKey(k) !== weekday) k = addDaysToKey(k, 1); return k; };
const MON = next(1), FRI = next(5), TUE = addDaysToKey(MON, 1), WED = next(3, 9);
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

const counterBefore = (await sql()`SELECT next FROM nivex_invoice_counters WHERE year = ${year}`)[0]?.next ?? null;
async function clean() {
  await sql()`DELETE FROM nivex_invoices WHERE bill_to->>'email' = ${EMAIL}`;
  await sql()`DELETE FROM nivex_pickups WHERE client_email = ${EMAIL}`;
  await sql()`DELETE FROM nivex_bookings WHERE client_email = ${EMAIL}`;
}
await clean();
mkdirSync(OUT, { recursive: true });

const base = {
  locale: "fr", name: "Julie Exemple", email: EMAIL, phone: "514 555-0123", address: "8, rue de l'Essai, Longueuil",
  postalCode: "J4K 1A1", dropoff: "door", dropoffNote: "Sac sur le perron", hanger: false, perfume: false, starch: false,
  accept: true, partnerCode: "", comment: "", hp: "",
};
const slotOf = (p) => ({ pickup: pk.legSlot(p.pickupStart, p.pickupEnd, TZ), delivery: pk.legSlot(p.deliveryStart, p.deliveryEnd, TZ) });

console.log(`\nLa collecte et livraison, par le vrai code — lundi ${MON}, vendredi ${FRI}\n`);

let dry, wet;
const pdfs = [];
async function walk(p, label, actual, needles) {
  await step(`${label} : Ramassée, bordereau, pièces reçues, une photo de défaut`, async () => {
    let r = await pk.setPickupStatus({ id: p.id, status: "picked" });
    assert.equal(r.pickup.status, "picked");
    await pk.savePickupDetails({ id: p.id, slipNo: `B-${label === "Sans lavage" ? "001" : "002"}`, actual, defects: "Tache au col de la chemise bleue." });
    const jpeg = Buffer.from("/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=", "base64");
    const photo = await pk.addPhoto(p.id, "image/jpeg", jpeg);
    assert.equal((await pk.listPhotos(p.id)).length, 1);
    assert.ok(await pk.readPhoto(photo));
  });
  await step(`${label} : En traitement, puis Prête (client averti par courriel et texto)`, async () => {
    await pk.setPickupStatus({ id: p.id, status: "processing" });
    const m0 = g.mails.length, t0 = texts.length;
    const r = await pk.setPickupStatus({ id: p.id, status: "ready", notify: true });
    assert.deepEqual(r.notified, { email: true, sms: true });
    assert.match(clientMails(m0)[0].subject, /Vos vêtements sont prêts/);
    assert.match(texts.slice(t0).find((x) => x.to === "+15145550123").body, /Vos vêtements sont prêts\. Nous vous les livrons le .*L'équipe NIVEX$/s);
  });
  let number;
  await step(`${label} : Livrée, la facture part avec le PDF`, async () => {
    const m0 = g.mails.length;
    const r = await pk.setPickupStatus({ id: p.id, status: "delivered" });
    assert.equal(r.invoice?.sent, true, JSON.stringify(r.invoice));
    number = r.invoice.number;
    const mail = clientMails(m0).find((m) => m.pdf.length > 0);
    assert.ok(mail, "courriel de facture");
    assert.match(mail.subject, new RegExp(`Facture NIVEX ${number}`));
    const file = `${OUT}/${number}.pdf`;
    writeFileSync(file, mail.pdf);
    pdfs.push(file);
    const t = pdfText(file);
    for (const x of [number, ...needles]) assert.ok(t.includes(x), `${x} absent du PDF :\n${t}`);
  });
  await step(`${label} : Payée par Interac, la facture aussi, et la confirmation de paiement part`, async () => {
    const m0 = g.mails.length;
    const r = await pk.setPickupStatus({ id: p.id, status: "paid", method: "interac", receipt: true });
    assert.equal(r.pickup.status, "paid");
    const i = await inv.invoiceForSource({ kind: "pickup", pickupId: p.id });
    assert.equal(i.status, "paid");
    assert.equal(i.paymentMethod, "interac");
    assert.equal(i.number, number);
    assert.ok(clientMails(m0).some((m) => /paiement/i.test(m.subject)), "confirmation de paiement");
  });
}

try {
  await step("un code postal hors zone est refusé (Laval, Ottawa)", async () => {
    for (const postalCode of ["H7N 1A1", "K1A 0A1"]) {
      await assert.rejects(pk.createPickup({ ...base, postalCode, counts: { chemise: 5 }, wash: false, cleanDry: true, slot: { date: MON, start: "17:30", end: "21:30" } }),
        (e) => e.code === "out_of_area");
    }
  });

  await step("sans lavage, « Mes vêtements sont propres et secs » est exigé", async () => {
    await assert.rejects(pk.createPickup({ ...base, counts: { chemise: 5 }, wash: false, cleanDry: false, slot: { date: MON, start: "17:30", end: "21:30" } }),
      (e) => e.code === "clean_dry");
  });

  await step("sans lavage, lundi 17 h 30 : livraison mardi 17 h 30 (24 heures), confirmation au client", async () => {
    const m0 = g.mails.length, t0 = texts.length;
    dry = await pk.createPickup({ ...base, counts: { chemise: 8, pantalon: 2 }, wash: false, cleanDry: true, slot: { date: MON, start: "17:30", end: "21:30" } });
    assert.deepEqual(slotOf(dry), { pickup: { date: MON, start: "17:30", end: "21:30" }, delivery: { date: TUE, start: "17:30", end: "21:30" } });
    assert.equal(dry.estimateCents, 8 * 400 + 2 * 600 + 800);
    const m = clientMails(m0)[0];
    assert.match(m.subject, /Votre collecte NIVEX est confirmée/);
    assert.match(m.text, /L'équipe NIVEX/);
    assert.match(m.text, /Le montant final est calculé sur les pièces réellement reçues/);
    assert.ok(g.mails.slice(m0).map(parse).some((x) => /^Nouvelle collecte/.test(x.subject) && x.to !== EMAIL), "avis de l'artisan");
    assert.ok(texts.slice(t0).some((x) => x.to === "+15145550123" && /nous passerons récupérer vos vêtements/.test(x.body)));
    assert.ok(texts.slice(t0).some((x) => x.to === "+15145550199"), "texto de l'artisan");
  });

  await step("avec lavage, vendredi 9 h : livraison trois jours plus tard, lundi 17 h 30", async () => {
    wet = await pk.createPickup({ ...base, name: "Julie Exemple", counts: { chemise: 10, "nappe-grande": 1 }, wash: true, hanger: true,
      slot: { date: FRI, start: "09:00", end: "13:00" } });
    const mon = addDaysToKey(FRI, 3);
    assert.deepEqual(slotOf(wet).delivery, { date: mon, start: "17:30", end: "21:30" });
    /* Prix du 7 décembre 2026 : 10 × 4 $ + 15 $ + lavage 11 pièces × 2,50 $ + cintre 10 × 1 $ = 92,50 $, + 8 $ de zone A. */
    assert.equal(wet.estimateCents, 4000 + 1500 + 2750 + 1000 + 800);
  });

  await step("le créneau de collecte ferme la séance à domicile qui le croise, premier arrivé, premier servi", async () => {
    await assert.rejects(createBooking({
      locale: "fr", units: [], name: "Marc Exemple", email: EMAIL, phone: "514 555-0123", address: "9, rue de l'Essai", city: "Longueuil",
      postalCode: "J4K 1A1", startsAt: at(MON, 18).toISOString(), consent: true, board: "yes",
    }, HOST), (e) => /slot|taken|invalid/i.test(String(e?.code ?? e?.message)));
  });

  await step("une séance à domicile déjà prise retire le créneau de collecte qui la croise", async () => {
    const b = await createBooking({
      locale: "fr", units: [], name: "Marc Exemple", email: EMAIL, phone: "514 555-0123", address: "9, rue de l'Essai", city: "Longueuil",
      postalCode: "J4K 1A1", startsAt: at(WED, 18).toISOString(), consent: true, board: "yes",
    }, HOST);
    assert.ok(b);
    const offered = await pk.offeredSlots(false);
    assert.equal(offered.some((s) => s.date === WED && s.start === "17:30"), false);
    assert.equal(offered.some((s) => s.date === MON && s.start === "17:30"), true, "les autres commandes ne ferment pas une tournée");
    await assert.rejects(pk.createPickup({ ...base, counts: { chemise: 5 }, wash: false, cleanDry: true, slot: { date: WED, start: "17:30", end: "21:30" } }),
      (e) => e.code === "slot_taken");
  });

  await step("la tournée du lundi : la livraison avec lavage (vendredi + 3 jours) et la collecte sans lavage, dans le même créneau", async () => {
    const all = await pk.listPickups();
    const mon = pk.roundOf(all.filter((p) => p.clientEmail === EMAIL), MON, TZ);
    assert.equal(addDaysToKey(FRI, 3), MON);
    assert.deepEqual(mon.map((s) => `${s.leg} ${s.ref}`), [`delivery ${wet.ref}`, `pickup ${dry.ref}`]);
    const fri = pk.roundOf(all.filter((p) => p.clientEmail === EMAIL), FRI, TZ);
    assert.deepEqual(fri.map((s) => s.leg), ["pickup"]);
  });

  /* 10 chemises reçues au lieu de 8, 2 pantalons : 52 $ + 8 $ de zone A = 60 $. */
  await walk(dry, "Sans lavage", { chemise: 10, pantalon: 2 }, ["Chemise", "Pantalon", "Bordereau n° B-001", "60,00"]);
  /* 12 chemises lavées et 1 nappe : 48 + 15 + lavage 32,50 + cintre 10 = 105,50 $ ; plus de 100 $ : collecte offerte. */
  await walk(wet, "Avec lavage", { chemise: 12, "nappe-grande": 1 }, ["Chemise", "Lavage", "Sur cintre", "105,50"]);

  await step("le montant final suit les pièces reçues ; dès 100 $, la collecte et la livraison sont offertes", async () => {
    const a = await pk.findPickup(dry.id), b = await pk.findPickup(wet.id);
    assert.equal(pk.pickupQuote(a).totalCents, 6000);
    assert.equal(pk.pickupQuote(b).feeCents, 0);
    assert.equal(pk.pickupQuote(b).totalCents, 10550);
  });

  await step("une commande annulée, « Avertir le client » cochée : courriel et texto, le créneau se libère", async () => {
    const c = await pk.createPickup({ ...base, counts: { polo: 3 }, wash: false, cleanDry: true, slot: { date: next(4), start: "17:30", end: "21:30" } });
    const t0 = texts.length;
    const r = await pk.cancelPickup({ id: c.id, notify: true });
    assert.deepEqual(r.notified, { email: true, sms: true });
    assert.match(texts.slice(t0).find((x) => x.to === "+15145550123").body, /est annulée\. Aucun montant ne vous sera facturé\./);
    assert.ok((await pk.offeredSlots(false)).some((s) => s.date === next(4) && s.start === "17:30"), "créneau libéré");
  });

  await step("rien de ce que reçoit le client ne dit « je », « mon », « ma » ni « à la main »", async () => {
    const mine = /(^|[\s«(])((je|me|mon|ma|moi)(?=[\s,.;:!?»)])|[jm]['’])/i;
    const bodies = [...clientMails(0).map((m) => `${m.subject}\n${m.text}`), ...texts.filter((x) => x.to === "+15145550123").map((x) => x.body)];
    assert.ok(bodies.length > 8);
    for (const b of bodies) {
      /* « Gérer ma réservation » est un bouton, dans la voix du client, comme « Gérer mes visites ». */
      assert.doesNotMatch(b.replace(/Répondez STOP[^.]*\./g, "").replace(/Gérer ma réservation/g, ""), mine, b);
      assert.doesNotMatch(b, /à la main/i, b);
    }
  });

  console.log(`\n${n} étapes réussies. PDF : ${pdfs.join(", ")}`);
} finally {
  if (!process.env.KEEP) {
    await clean();
    if (counterBefore != null) await sql()`UPDATE nivex_invoice_counters SET next = ${counterBefore} WHERE year = ${year}`;
    if (configBefore) await pk.savePickupConfig(configBefore);
  }
}
