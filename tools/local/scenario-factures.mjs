/**
 * Les factures (1er décembre 2026), rejouées par le vrai code, sur la base
 * locale, avec Google et Twilio simulés (tests/tools/fake-google.mjs) : aucun
 * courriel ne sort du conteneur.
 *
 *   node tools/local/neon-relay.mjs &
 *   bash -c 'source tools/local/env.sh && npx tsx tools/local/scenario-factures.mjs'
 *
 * Un essai par type, chacun avec test@example.com et « Envoyer la facture :
 * oui » : une séance NIVEX Pro d'hier soir, dont on inscrit les heures
 * réelles ; une séance à domicile d'avant-hier, première réservation du
 * client en zone B, marquée terminée avec ses pièces et une demi-heure de
 * plus ; un abonné VIP en zone B, dont la première visite est marquée
 * effectuée. Chaque fois : la facture part, on relit le courriel et le PDF
 * joint (numéro, lignes, total), puis on la marque payée. Suivent les
 * garde-fous de la numérotation et les totaux de l'année.
 *
 * Les PDF reçus sont écrits dans `OUT` (par défaut /tmp/nivex-factures).
 * `FRESH=1` remet d'abord le compteur de 2026 à 002 en effaçant les factures
 * de test@example.com — sur le banc seulement : en production, un numéro
 * ne se réutilise jamais. `KEEP=1` garde tout pour regarder l'admin.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";

const { fakeGoogle } = await import("../../tests/tools/fake-google.mjs");
const { sql, ensureSchema } = await import("../../src/lib/db.ts");
const { encrypt } = await import("../../src/lib/crypto.ts");
const { fromWall, dateKey, addDaysToKey, weekdayOfKey } = await import("../../src/lib/time.ts");
const { REQUEST_INBOX, CONTACT_EMAIL } = await import("../../src/lib/brand.ts");
const pro = await import("../../src/lib/pro-sessions.ts");
const subs = await import("../../src/lib/subscriptions.ts");
const inv = await import("../../src/lib/invoices.ts");

const TZ = "America/Toronto";
const EMAIL = "test@example.com";
const OUT = process.env.OUT ?? "/tmp/nivex-factures";
process.env.SMS_OWNER_TO = "+15145550199";

const g = fakeGoogle({ tz: TZ });
g.route(/^https:\/\/api\.twilio\.com\//, () => new Response(JSON.stringify({ sid: `SM${randomBytes(16).toString("hex")}`, status: "queued" }),
  { status: 201, headers: { "content-type": "application/json" } }));
g.install();

const decode = (s) => s.replace(/=\?UTF-8\?B\?([^?]+)\?=/g, (_, b) => Buffer.from(b, "base64").toString("utf8"));
/** Le dernier courriel parti : destinataire, copie, objet, texte, et la pièce jointe. */
function lastMail() {
  const raw = g.mails.at(-1);
  const b64 = (re) => (re.exec(raw)?.[1] ?? "").replace(/\s+/g, "");
  return {
    to: (/^To: (?:.*<)?([^<>\s]+@[^<>\s]+)>?$/m.exec(raw) ?? [])[1],
    bcc: (/^Bcc: (.*)$/m.exec(raw) ?? [])[1] ?? "",
    subject: decode((/^Subject: (.*)$/m.exec(raw) ?? [])[1] ?? ""),
    text: Buffer.from(b64(/text\/plain; charset="UTF-8"\r\nContent-Transfer-Encoding: base64\r\n\r\n([A-Za-z0-9+/=\r\n]+)/), "base64").toString("utf8"),
    filename: (/Content-Disposition: attachment; filename="([^"]+)"/.exec(raw) ?? [])[1],
    pdf: Buffer.from(b64(/Content-Type: application\/pdf;[^\r\n]*\r\nContent-Disposition:[^\r\n]*\r\nContent-Transfer-Encoding: base64\r\n\r\n([A-Za-z0-9+/=\r\n]+)/), "base64"),
  };
}
const pdfText = (file) => execFileSync("pdftotext", ["-layout", file, "-"], { encoding: "utf8" }).replace(/[  ]/g, " ");

const ymd = (key) => Object.fromEntries(key.split("-").map((x, i) => [["year", "month", "day"][i], Number(x)]));
const at = (key, h, m = 0) => fromWall({ ...ymd(key), hour: h, minute: m }, TZ);
const today = dateKey(new Date(), TZ);
const year = Number(today.slice(0, 4));
let n = 0;
const step = async (name, fn) => { await fn(); n++; console.log(`  ✓ ${name}`); };

await ensureSchema();
await sql()`INSERT INTO nivex_settings (id) VALUES (1) ON CONFLICT DO NOTHING`;
const HOURS = [0, 1, 2, 3, 4, 5, 6].map((day) => ({
  day, enabled: true, open: day === 0 || day === 5 || day === 6 ? "07:00" : "18:00", close: "22:00",
}));
await sql()`UPDATE nivex_settings SET refresh_token = ${encrypt("jeton-essai")}, owner_email = 'artisan@example.com',
  calendar_id = 'primary', paused = false, horizon_days = 90, lead_hours = 24, buffer_minutes = 30, slot_step = 30,
  min_minutes = 120, hourly_rate = 5500, first_hour_free = true, hours = ${JSON.stringify(HOURS)}::jsonb, hours_change = NULL WHERE id = 1`;

async function cleanTestData() {
  await sql()`DELETE FROM nivex_pro_clients WHERE email = ${EMAIL}`;
  await sql()`DELETE FROM nivex_bookings WHERE client_email = ${EMAIL}`;
  await sql()`DELETE FROM nivex_subscriptions WHERE client_email = ${EMAIL}`;
}
await cleanTestData();
if (process.env.FRESH) {
  /* Le banc seulement : on efface les factures d'essai pour repartir de 002. */
  await sql()`DELETE FROM nivex_invoices WHERE bill_to->>'email' = ${EMAIL}`;
  await sql()`UPDATE nivex_invoice_counters SET next = 2 WHERE year = 2026`;
}
mkdirSync(OUT, { recursive: true });
/* Le compteur d'avant l'essai : il y revient à la fin, et les factures
   d'essai s'effacent (sur le banc seulement). */
const counterBefore = (await sql()`SELECT next FROM nivex_invoice_counters WHERE year = ${year}`)[0]?.next ?? null;
const start = await inv.nextNumber(year);
const expected = (k) => `NIV-${year}-${String(start.next + k).padStart(3, "0")}`;

console.log(`\nFactures, par le vrai code — première attendue : ${expected(0)}\n`);

const received = [];
async function checkSent(r, number, needles) {
  assert.equal(r.sent, true, `facture envoyée (${r.error ?? ""})`);
  assert.equal(r.invoice.number, number);
  assert.equal(r.invoice.status, "sent");
  const m = lastMail();
  assert.equal(m.to, EMAIL);
  assert.ok(m.bcc.includes(CONTACT_EMAIL) && m.bcc.includes(REQUEST_INBOX), "copie cachée à la maison");
  assert.equal(m.subject, `Facture NIVEX ${number}`);
  assert.equal(m.filename, `${number}.pdf`);
  assert.equal(m.pdf.subarray(0, 5).toString(), "%PDF-");
  assert.ok(!/[!]/.test(m.text), "pas de point d'exclamation");
  const file = `${OUT}/${number}.pdf`;
  writeFileSync(file, m.pdf);
  received.push(file);
  const t = pdfText(file);
  for (const s of [number, "Styve Ketchandji Ngaleu", "450-367-6231", "Petit fournisseur, non inscrit aux fichiers de la TPS et de la TVQ.",
    "Merci de votre confiance.", ...needles]) {
    assert.ok(t.includes(s), `le PDF reçu dit « ${s} »`);
  }
  return m;
}

let client, proSession, booking, sub;
try {
  /* ———————————————————— a) Une entreprise ———————————————————— */
  const yesterday = addDaysToKey(today, -1);
  await step("entreprise : la fiche « Nettoyeur Test », « Envoyer la facture : oui », une facture par séance", async () => {
    client = await pro.saveProClient(pro.ClientInput.parse({
      business: "Nettoyeur Test", address: "123, rue de l'Essai, Longueuil (Québec) J4K 1A1", contactName: "Marie Essai",
      phone: "514 555-0123", email: EMAIL, rateKind: "ponctuel",
    }));
    await inv.setProInvoicePrefs(client.id, true, "session");
    const rows = await sql()`
      INSERT INTO nivex_pro_sessions (client_id, starts_at, ends_at, rate_cents, calendar_ok)
      VALUES (${client.id}, ${at(yesterday, 18, 15).toISOString()}, ${at(yesterday, 22, 15).toISOString()}, 3500, true)
      RETURNING id`;
    proSession = rows[0].id;
  });

  await step(`entreprise : les heures réelles inscrites (18 h 15 – 22 h 30), la facture ${expected(0)} part`, async () => {
    await pro.setProActual({ id: proSession, arrival: "18:15", departure: "22:30", pieces: { shirts: 24, pants: 10, jackets: 3 } });
    const r = await inv.autoForPro(proSession);
    const m = await checkSent(r, expected(0), [
      "Nettoyeur Test", "Marie Essai", "Repassage et pressage en atelier", "de 18 h 15 à 22 h 15", "4 h 15", "35,00 $/h", "148,75 $",
      "PIÈCES REPASSÉES", "Chemises 24 · Pantalons 10 · Vestes 3 · Total : 37 pièces",
      "Virement Interac à contact@nivexrepassage.ca, en indiquant le numéro de facture.",
    ]);
    assert.match(m.text, /^Bonjour Marie,\n\nVous trouverez ci-joint votre facture pour la séance du \d+ \S+ \d{4}\.\n\nMerci de votre confiance\.\n\nL'équipe NIVEX/);
    assert.equal(r.invoice.dueDate, addDaysToKey(today, 7), "échéance : sept jours");
    assert.equal(r.invoice.totalCents, 14875);
  });

  await step("entreprise : une seconde inscription ne refait pas de facture", async () => {
    const before = g.mails.length;
    await pro.setProActual({ id: proSession, arrival: "18:15", departure: "22:30", pieces: { shirts: 24, pants: 10, jackets: 3 } });
    assert.equal(await inv.autoForPro(proSession), null);
    assert.equal(g.mails.length, before);
  });

  await step("entreprise : « Marquer comme payée », par Interac, et la confirmation de paiement au contact", async () => {
    const i = (await inv.invoiceForSource({ kind: "pro", sessionIds: [proSession] }));
    const p = await inv.markPaid(i.id, "interac");
    assert.equal(p.status, "paid");
    assert.equal(p.paymentMethod, "interac");
    const rc = await inv.sendPaymentReceipt(i.id);
    assert.equal(rc.ok, true);
    assert.ok(rc.invoice.receiptSentAt);
    const m = lastMail();
    assert.equal(m.to, EMAIL);
    assert.ok(m.bcc.includes(CONTACT_EMAIL));
    assert.equal(m.subject, `Paiement reçu · Facture NIVEX ${i.number}`);
    const day = new Intl.DateTimeFormat("fr-CA", { timeZone: TZ, day: "numeric", month: "long", year: "numeric" }).format(new Date()).replace(/^1 /, "1er ");
    for (const x of ["Bonjour Marie,", `Nous avons bien reçu votre paiement pour la facture ${i.number}.`, "Montant reçu : 148,75 $",
      "Moyen de paiement : Interac", `Date de réception : ${day}`]) assert.ok(m.text.replace(/[\u00a0\u202f]/g, " ").includes(x), x);
    writeFileSync(`${OUT}/${i.number}-recu.pdf`, m.pdf);
    assert.ok(pdfText(`${OUT}/${i.number}-recu.pdf`).includes(", par Interac."), "la facture acquittée jointe");
    writeFileSync(`${OUT}/${i.number}-confirmation-paiement.txt`, `${m.subject}\n\n${m.text}`);
    const { pdf } = await inv.invoicePdf(i.id);
    writeFileSync(`${OUT}/${i.number}-payee.pdf`, pdf);
    assert.ok(pdfText(`${OUT}/${i.number}-payee.pdf`).includes(", par Interac."));
  });

  /* ———————————————————— b) Un client à domicile ———————————————————— */
  const before = addDaysToKey(today, -2);
  await step("domicile : la séance d'essai de 2 h d'avant-hier, première réservation, zone A (sans frais)", async () => {
    const rows = await sql()`
      INSERT INTO nivex_bookings (ref, manage_token, locale, client_name, client_email, client_phone, address, city, postal_code,
        items, starts_at, ends_at, duration_minutes, setup_minutes, estimate_cents, first_hour_free, travel_fee_cents, travel_zone, email_sent)
      VALUES (${`NX-TEST-${randomBytes(3).toString("hex")}`}, ${randomBytes(18).toString("hex")}, 'fr', 'Julie Exemple', ${EMAIL},
        '514 555-0123', '45, rue de l''Exemple', 'Saint-Lambert', 'J4P 1A1',
        ${JSON.stringify([{ key: "session", label: "Séance de 2 heures", qty: 1, fullCents: 11000 }])}::jsonb,
        ${at(before, 18).toISOString()}, ${at(before, 20).toISOString()}, 120, 0, 5000, true, 0, 'Zone A', true)
      RETURNING id`;
    booking = rows[0].id;
  });

  await step(`domicile : « Séance terminée » (16 pièces par catégorie), la facture ${expected(1)} part : 110 $ − 55 $ = 55 $`, async () => {
    const r = await inv.completeBooking({
      bookingId: booking, pieces: { shirts: 9, pants: 3, dresses: 1, sheets: 2, other: 1, otherText: "1 jupe" },
      extraMinutes: null, method: null, auto: true,
    });
    const m = await checkSent(r, expected(1), [
      "Julie Exemple", "Saint-Lambert J4P 1A1", "Séance de 2 heures", "2 h", "55,00 $/h", "110,00 $",
      "PIÈCES REPASSÉES", "Chemises 9 · Pantalons 3 · Robes 1 · Draps 2 · Autres 1 (1 jupe) · Total : 16 pièces",
      /* Le libellé passe sur deux lignes dans sa colonne. */
      "Prix de la première séance (une seule fois, sur votre première", "réservation)", "-60,00 $", "50,00 $",
      "Sur place, à la fin de la séance : comptant, Interac ou carte.",
    ]);
    assert.match(m.text, /pour la séance du \S+ \d+ \S+ \d{4}\./);
    assert.equal(r.invoice.totalCents, 5000);
    assert.equal(r.invoice.lines.length, 2, "la séance et le prix de la première séance, rien d'autre");
    const row = (await sql()`SELECT completed_at FROM nivex_bookings WHERE id = ${booking}`)[0];
    assert.ok(row.completed_at, "séance notée terminée");
  });

  await step("domicile : « Marquer comme payée », comptant", async () => {
    const i = await inv.invoiceForSource({ kind: "home", bookingId: booking });
    const p = await inv.markPaid(i.id, "cash");
    assert.equal(p.status, "paid");
    await assert.rejects(inv.cancelInvoice(i.id), /paid/, "une facture payée ne s'annule pas sans retirer le paiement");
  });

  /* ———————————————————— c) Un abonné ———————————————————— */
  await step("abonné : un VIP en zone B, « Envoyer la facture : oui »", async () => {
    let first = addDaysToKey(today, 2);
    while (weekdayOfKey(first) !== 5) first = addDaysToKey(first, 1);
    const full = await subs.createOwnerSubscription(subs.OwnerSubscriptionInput.parse({
      locale: "fr", planKey: "executif", name: "Paul Exemple", email: EMAIL, phone: "514 555-0123",
      address: "12, rue de l'Essai", city: "Saint-Jean-sur-Richelieu", postalCode: "J3B 1A1",
      date: first, time: "10:00", notify: false,
    }), "localhost:3000");
    sub = full.sub.id;
    /* Le cycle 1 a commencé il y a quelques jours : on recule la série de
       dix jours, un écart qui n'est pas un multiple de la semaine, pour
       qu'aucune visite ne passe, le temps de l'instruction, sur l'heure d'une
       autre (l'index des créneaux n'attend pas la fin). */
    await sql()`UPDATE nivex_bookings SET starts_at = starts_at - interval '10 days', ends_at = ends_at - interval '10 days'
      WHERE subscription_id = ${sub}`;
    await inv.setSubscriptionInvoiceAuto(sub, true);
  });

  await step(`abonné : la première visite du cycle marquée effectuée, la facture ${expected(2)} part`, async () => {
    const full = await subs.findSubscription(sub);
    const firstVisit = full.visits.filter((v) => v.status === "confirmed").sort((a, b) => a.startsAt - b.startsAt)[0];
    await subs.markDone(firstVisit.id, true);
    await inv.setVisitPieces(firstVisit.id, { shirts: 14, tablecloths: 2 });
    const r = await inv.autoForVisit(firstVisit.id);
    const dates = full.view.cycles.find((c) => c.cycle === 1).visitIds.map((id) => full.visits.find((v) => v.id === id).startsAt);
    const m = await checkSent(r, expected(2), [
      "Paul Exemple", "Abonnement VIP · cycle 1", "4 séances :", inv.datesList(dates, TZ, "fr").split(" et ")[1],
      "400,00 $", "Frais de déplacement", "Zone B · visite 1 sur 4", "Zone B · visite 4 sur 4", "15,00 $", "460,00 $",
      "PIÈCES REPASSÉES", "Chemises 14 · Nappes 2 · Total : 16 pièces",
      "À la première séance du cycle : comptant, Interac ou carte.",
    ]);
    assert.match(m.text, /pour le cycle 1 de votre abonnement VIP\./);
    /* La formule, puis une ligne de frais par visite, à sa date. */
    assert.equal(r.invoice.lines.length, 5);
    assert.equal(r.invoice.lines[0].amountCents, 40000);
    const fees = r.invoice.lines.slice(1);
    assert.ok(fees.every((l) => l.label === "Frais de déplacement" && l.amountCents === 1500 && l.date));
    assert.deepEqual(fees.map((l) => l.date), dates.map((d) => dateKey(d, TZ)));
    assert.equal(r.invoice.totalCents, 46000);
    /* La deuxième visite effectuée ne renvoie rien. */
    const second = full.visits.filter((v) => v.status === "confirmed").sort((a, b) => a.startsAt - b.startsAt)[1];
    if (second.startsAt.getTime() < Date.now()) {
      await subs.markDone(second.id, true);
      const again = await inv.autoForVisit(second.id);
      assert.equal(again, null);
    }
  });

  await step("abonné : « Marquer comme payée » (carte) coche « Paiement reçu » du cycle, et l'inverse", async () => {
    const i = await inv.invoiceForSource({ kind: "subscription", subscriptionId: sub, cycle: 1 });
    await inv.markPaid(i.id, "card");
    let s = (await subs.findSubscription(sub)).sub;
    assert.ok(s.paidCycles["1"], "cycle 1 payé dans l'onglet Abonnés");
    assert.equal(s.paidAmounts["1"], 46000);
    await inv.markUnpaid(i.id);
    s = (await subs.findSubscription(sub)).sub;
    assert.ok(!s.paidCycles["1"]);
    /* « Paiement reçu » depuis l'onglet Abonnés : la facture suit. */
    await subs.setPaid(sub, 1, true);
    await inv.syncCyclePaid(sub, 1, true);
    assert.equal((await inv.findInvoice(i.id)).status, "paid");
  });

  /* ———————————————————— Numérotation et totaux ———————————————————— */
  await step("numérotation : jamais sous un numéro donné, jamais réutilisé ; un aperçu ne consomme rien", async () => {
    await assert.rejects(inv.setNextNumber(year, start.next + 2), /number_used/);
    const draft = await inv.draftFor({ kind: "pro", sessionIds: [proSession] }).catch((e) => e);
    assert.equal(draft.number, expected(0), "la séance a déjà sa facture : la même revient");
    const nx = await inv.nextNumber(year);
    assert.equal(nx.next, start.next + 3);
    /* Une autre séance en atelier, il y a trois jours : émise, annulée (elle
       garde son numéro), puis refacturée sous le numéro suivant. */
    const d3 = addDaysToKey(today, -3);
    const other = (await sql()`
      INSERT INTO nivex_pro_sessions (client_id, starts_at, ends_at, rate_cents, calendar_ok, actual_start, actual_end)
      VALUES (${client.id}, ${at(d3, 9).toISOString()}, ${at(d3, 12).toISOString()}, 3500, true,
        ${at(d3, 9).toISOString()}, ${at(d3, 12).toISOString()})
      RETURNING id`)[0].id;
    /* Un brouillon n'a pas de numéro : il s'efface sans trou dans la série. */
    const scratch = await inv.draftFor({ kind: "pro", sessionIds: [other] });
    assert.equal(scratch.number, null, "un brouillon n'a pas de numéro");
    assert.equal((await inv.cancelInvoice(scratch.id)).deleted, true);
    const first = await inv.draftFor({ kind: "pro", sessionIds: [other] });
    const issued = await inv.issueInvoice(first.id);
    assert.equal(issued.number, expected(3));
    assert.equal((await inv.issueInvoice(first.id)).number, expected(3), "un second clic ne consomme rien");
    const c = await inv.cancelInvoice(issued.id);
    assert.equal(c.deleted, false);
    assert.equal(c.invoice.status, "cancelled");
    assert.equal(c.invoice.number, expected(3));
    const redo = await inv.issueInvoice((await inv.draftFor({ kind: "pro", sessionIds: [other] })).id);
    assert.equal(redo.number, expected(4));
    assert.equal(redo.status, "issued");
    /* « Voir la facture » sur une séance déjà facturée rouvre sa facture. */
    const again = await inv.draftFor({ kind: "home", bookingId: booking });
    assert.equal(again.number, expected(1));
  });

  await step("totaux : l'encaissé de l'année compte les factures payées", async () => {
    const list = await inv.listInvoices();
    const s = inv.summarize(list.filter((i) => i.billTo.email === EMAIL), { outsidePaid: {} }, TZ);
    assert.equal(s.paidYearCents, 14875 + 5000 + 46000);
    const csv = inv.invoicesCsv(list.filter((i) => i.billTo.email === EMAIL), TZ);
    assert.ok(csv.includes(`${expected(1)};Payée;À domicile`));
    assert.ok(csv.includes(`${expected(3)};Annulée;Entreprise`));
  });
} finally {
  if (!process.env.KEEP) {
    await cleanTestData();
    await sql()`DELETE FROM nivex_invoices WHERE bill_to->>'email' = ${EMAIL}`;
    if (counterBefore !== null) await sql()`UPDATE nivex_invoice_counters SET next = ${counterBefore} WHERE year = ${year}`;
    console.log(`\nDonnées et factures d'essai effacées ; prochain numéro remis à ${counterBefore}.`);
  }
}

console.log(`\n${n} étapes réussies. PDF reçus : ${received.join(", ")}`);
process.exit(0);
