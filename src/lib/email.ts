import { formatDateTime, formatLongDate, minutesToText, formatMoney } from "./time";
import { CALL_FIRST, CANCEL_WINDOW_HOURS, CONTACT_EMAIL, PHONE, PHONE_HREF } from "./brand";
import { estimateRange, itemText, moneyRange, type ItemLike } from "./items";
import { BOARD_LABELS_FR, boardNeedsContact, type BoardAnswer } from "./board";

/**
 * Gabarits de courriel. HTML en tableaux et styles en ligne : c'est laid
 * à écrire, mais c'est le seul dialecte que tous les clients de messagerie
 * comprennent (Outlook compris).
 */

/* Les ors de la charte (`@theme`) : gold-600 pour tout ce qui se lit — il
   tient 4,5:1 sur le lin —, gold-500 pour les filets et le grand logotype. */
const GOLD = "#866836";
const GOLD_RULE = "#A7864B";
const INK = "#1F1B16";

/* La devise sous le logotype, celle du dictionnaire (`brand.tagline`) — un
   test veille à ce qu'elles restent les mêmes. Recopiée plutôt qu'importée :
   le tunnel d'abonnement charge ce module dans le navigateur, et les deux
   dictionnaires entiers n'ont rien à y faire. */
const TAGLINE = { fr: "Repassage à domicile de prestige", en: "Prestige in-home ironing" } as const;
const LINEN = "#FBF8F2";
const MUTED = "#6B6459";

export type BookingEmailData = {
  ref: string;
  locale: "fr" | "en";
  clientName: string;
  clientEmail: string;
  clientPhone: string;
  address: string;
  city: string;
  postalCode: string;
  notes?: string | null;
  /* La séance et ses pièces à l'unité (prix compris), ou l'ancien panier. */
  items: ItemLike[];
  startsAt: Date;
  durationMinutes: number;
  /* Minutes d'arrivée anticipée : absentes ou nulles aujourd'hui, l'artisan
     arrivant au début ; quinze pour un rendez-vous de l'ancien déroulement. */
  setupMinutes?: number;
  estimateCents: number;
  currency: string;
  firstHourFree: boolean;
  /* Frais de route, hors estimation. Zéro quand l'adresse n'en demande pas. */
  travelFeeCents?: number;
  travelZone?: string | null;
  /* La planche à repasser du client, sa réponse au tunnel. Seule la fiche de
     l'artisan la montre ; nulle pour une séance prise avant la question. */
  ironingBoard?: BoardAnswer | null;
  timezone: string;
  manageUrl: string;
  siteUrl: string;
  businessPhone: string;
  businessEmail: string;
  /* L'invitation à l'agenda est-elle réellement partie ? Faux, la
     confirmation n'en parle pas. Absent, elle en parle comme avant. */
  invited?: boolean;
  /* Zone C, en attente de l'appel de l'artisan (30 décembre 2026) : le
     client lit qu'on l'appellera, jamais que la séance est confirmée ;
     l'artisan lit « Zone C, client à appeler ». */
  callFirst?: boolean;
  /* D'où vient ce client. Absent pour les rendez-vous pris avant la mesure,
     et absent aussi du courriel du client : cela ne regarde que l'artisan. */
  origin?: {
    heardFromLabel: string | null;
    source: string | null;
    campaign: string | null;
    firstSeenAt: Date | null;
    visits: number | null;
  } | null;
};

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/**
 * L'enveloppe commune. Le client la lit dans sa langue — l'en-tête comme le
 * pied de page ; l'artisan, en français, d'où la valeur par défaut. Le pied
 * ne nomme aucun secteur : la zone desservie s'écrit depuis l'onglet « Zones
 * et frais », pas dans un gabarit.
 */
function shell(inner: string, preheader: string, contact = CONTACT_EMAIL, locale: "fr" | "en" = "fr"): string {
  return `<!doctype html>
<html lang="${locale === "en" ? "en-CA" : "fr-CA"}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light only"><title>NIVEX</title></head>
<body style="margin:0;padding:0;background:${LINEN};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${LINEN};padding:32px 12px;">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#FEFDFB;border:1px solid #E8D9B5;">
  <tr><td style="padding:38px 40px 26px;text-align:center;border-bottom:1px solid #F0E6D2;">
    <div style="font-family:Georgia,'Times New Roman',serif;font-size:34px;letter-spacing:0.22em;color:${GOLD_RULE};font-weight:400;">NIVEX</div>
    <div style="font-family:Helvetica,Arial,sans-serif;font-size:10px;letter-spacing:0.28em;text-transform:uppercase;color:${MUTED};margin-top:10px;">${esc(TAGLINE[locale])}</div>
  </td></tr>
  ${inner}
  <tr><td style="padding:26px 40px 34px;border-top:1px solid #F0E6D2;text-align:center;font-family:Helvetica,Arial,sans-serif;font-size:12px;color:${MUTED};line-height:1.8;">
    NIVEX<br>
    <a href="${esc(PHONE_HREF)}" style="color:${GOLD};text-decoration:none;">${esc(PHONE)}</a> &nbsp;·&nbsp;
    <a href="mailto:${esc(contact)}" style="color:${GOLD};text-decoration:none;">${esc(contact)}</a>
  </td></tr>
</table>
</td></tr></table></body></html>`;
}

function row(label: string, value: string): string {
  return `<tr>
    <td style="padding:11px 0;border-bottom:1px solid #F4EDE0;font-family:Helvetica,Arial,sans-serif;font-size:11px;letter-spacing:0.14em;text-transform:uppercase;color:${MUTED};width:38%;vertical-align:top;">${esc(label)}</td>
    <td style="padding:11px 0;border-bottom:1px solid #F4EDE0;font-family:Helvetica,Arial,sans-serif;font-size:15px;color:${INK};line-height:1.6;">${value}</td>
  </tr>`;
}

function button(href: string, label: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 auto;">
    <tr><td style="background:${INK};">
      <a href="${esc(href)}" style="display:inline-block;padding:15px 34px;font-family:Helvetica,Arial,sans-serif;font-size:12px;letter-spacing:0.18em;text-transform:uppercase;color:${LINEN};text-decoration:none;">${esc(label)}</a>
    </td></tr></table>`;
}

const T = {
  fr: {
    subject: (ref: string) => `Votre séance NIVEX est confirmée · ${ref}`,
    receivedSubject: (ref: string) => `Demande de séance NIVEX reçue · ${ref}`,
    receivedIntro: "Nous avons bien reçu votre demande de séance, et le créneau vous est réservé.",
    hi: (n: string) => `Bonjour ${n},`,
    intro: "Votre séance de repassage à domicile est confirmée. Votre artisan a été prévenu et l'invitation a été ajoutée à votre agenda.",
    introNoInvite: "Votre séance de repassage à domicile est confirmée. Votre artisan a été prévenu.",
    when: "Rendez-vous", where: "Adresse", what: "Prestations", duration: "Durée estimée",
    estimate: "Estimation", ref: "Référence", notes: "Vos précisions", phone: "Téléphone",
    free: "Prix de la première séance, déjà appliqué",
    travel: "Frais de déplacement", total: "Total estimé",
    travelNote: "Les frais de déplacement s'ajoutent au prix de la séance.",
    travelNoteOffer: "Le prix de la première séance ne les couvre pas.",
    manage: "Gérer ma réservation",
    arrival: "Votre artisan arrive à l'heure du début.",
    early: (m: number) => `Votre repasseur arrive ${m} minutes avant le début de votre séance pour s'installer, sans frais : vos heures réservées sont entièrement consacrées au repassage.`,
    before: "Avant notre arrivée",
    beforeList: [
      "Rassemblez les pièces à traiter (panier, lit, dossier de chaise : tout convient).",
      "Prévoyez votre planche à repasser, une prise électrique et environ deux mètres carrés de dégagement.",
      "Mettez de côté les pièces fragiles : nous vous consulterons avant d'y toucher.",
    ],
    footNote: "L'estimation est indicative. Le montant final vous sera confirmé sur place, avant de commencer.",
    cancelNote: `Vous pouvez annuler en ligne jusqu'à ${CANCEL_WINDOW_HOURS} h avant le rendez-vous. Pour le déplacer, appelez-nous au ${PHONE}.`,
    /* La ligne de l'artisan (14 novembre 2026), dans la confirmation et le rappel. */
    boardReady: "Pensez à préparer votre planche à repasser.",
    // Rappel
    reminderSubject: (when: string) => `Rappel : votre séance NIVEX ${when}`,
    reminderIntro: "Un mot pour vous rappeler votre séance de demain.",
    reminderToday: "Un mot pour vous rappeler votre séance d'aujourd'hui.",
    // Annulation
    cancelSubject: (ref: string) => `Séance NIVEX annulée · ${ref}`,
    cancelIntro: "Votre séance a bien été annulée. Aucun montant ne vous sera facturé.",
    cancelCta: "Prendre un nouveau rendez-vous",
    cancelBye: "Au plaisir de vous revoir.",
    // Artisan
    ownerSubject: (n: string, ref: string) => `Nouvelle réservation — ${n} · ${ref}`,
    toCall: (zone: string) => `${zone}, client à appeler`,
    toCallNote: "Le créneau est retenu. Appelez le client pour confirmer la séance et le déplacement, puis touchez « Client appelé, séance confirmée » dans l'onglet Rendez-vous : la confirmation lui part alors. Si vous refusez, annulez comme d'habitude.",
    board: "Planche à repasser", toContact: "À contacter",
    boardContactNote: "Le client n'a pas de planche en bon état, ou n'en est pas sûr : contactez-le avant la séance.",
    ownerIntro: "Une nouvelle séance vient d'être réservée sur le site.",
    ownerCancelSubject: (n: string, ref: string) => `Annulation — ${n} · ${ref}`,
    ownerCancelIntro: "Un client vient d'annuler sa séance. Le créneau est de nouveau libre.",
    client: "Client", email: "Courriel", clientNotes: "Précisions du client",
    heardFrom: "Nous a connus par", originSource: "Provenance",
    firstVisit: "Première visite", visitCount: "Visites avant de réserver",
  },
  en: {
    subject: (ref: string) => `Your NIVEX session is confirmed · ${ref}`,
    receivedSubject: (ref: string) => `NIVEX session request received · ${ref}`,
    receivedIntro: "We have received your session request, and the time slot is held for you.",
    hi: (n: string) => `Hello ${n},`,
    intro: "Your in-home ironing session is confirmed. Your craftsman has been notified and the invitation has been added to your calendar.",
    introNoInvite: "Your in-home ironing session is confirmed. Your craftsman has been notified.",
    when: "Appointment", where: "Address", what: "Services", duration: "Estimated duration",
    estimate: "Estimate", ref: "Reference", notes: "Your notes", phone: "Phone",
    free: "First-session price, already applied",
    travel: "Travel fee", total: "Estimated total",
    travelNote: "The travel fee is added to the price of the session.",
    travelNoteOffer: "The first-session price does not cover it.",
    manage: "Manage my booking",
    arrival: "Your presser arrives at the start time.",
    early: (m: number) => `Your presser arrives ${m} minutes before your session begins to set up, at no charge: the hours you booked are given entirely to ironing.`,
    before: "Before we arrive",
    beforeList: [
      "Gather the pieces to be handled (a basket, a bed, the back of a chair: anything works).",
      "Have your ironing board, a power outlet and roughly two square metres of clear space available.",
      "Set aside anything fragile — we'll check with you before touching it.",
    ],
    footNote: "The estimate is indicative. The final amount will be confirmed on site, before we begin.",
    cancelNote: `You may cancel online up to ${CANCEL_WINDOW_HOURS} h before the appointment. To move it, call us at ${PHONE}.`,
    boardReady: "Please have your ironing board ready.",
    reminderSubject: (when: string) => `Reminder: your NIVEX session ${when}`,
    reminderIntro: "A short note to remind you of tomorrow's session.",
    reminderToday: "A short note to remind you of today's session.",
    cancelSubject: (ref: string) => `NIVEX session cancelled · ${ref}`,
    cancelIntro: "Your session has been cancelled. Nothing will be charged.",
    cancelCta: "Book a new appointment",
    cancelBye: "We hope to see you again.",
    ownerSubject: (n: string, ref: string) => `New booking — ${n} · ${ref}`,
    ownerIntro: "A new session has just been booked on the website.",
    ownerCancelSubject: (n: string, ref: string) => `Cancellation — ${n} · ${ref}`,
    ownerCancelIntro: "A client just cancelled. The slot is open again.",
    client: "Client", email: "Email", clientNotes: "Client notes",
  },
} as const;

function itemsHtml(d: BookingEmailData): string {
  const money = (c: number) => formatMoney(c, d.currency, d.locale);
  return d.items.map((i) => esc(itemText(i, money))).join("<br>");
}

function itemsText(d: BookingEmailData): string {
  const money = (c: number) => formatMoney(c, d.currency, d.locale);
  return d.items.map((i) => `  · ${itemText(i, money)}`).join("\n");
}

/** L'estimation, en fourchette quand une pièce à l'unité a un prix variable ; `plus` : les frais de route. */
function estimateText(d: BookingEmailData, plus = 0): string {
  const { low, high } = estimateRange(d.items, d.estimateCents);
  return moneyRange(low + plus, high + plus, (c) => formatMoney(c, d.currency, d.locale));
}

/**
 * La ligne des frais de route, et le total qu'elle rend nécessaire.
 *
 * Rien ne s'affiche quand il n'y a pas de frais : un « 0 $ » sur la
 * confirmation d'un client de Longueuil n'apprend rien et inquiète. Dès
 * qu'il y en a, en revanche, l'estimation seule devient trompeuse — c'est
 * donc le total qui ferme le tableau, et une note dit pourquoi l'offre ne
 * s'applique pas à eux.
 */
/* Typé sur les deux seules clés utilisées, et non sur un dictionnaire
   entier : la confirmation du client se rend en anglais, où les libellés
   propres à la fiche de l'artisan n'existent pas. */
type TravelLabels = { travel: string; total: string };

function travelRowsHtml(d: BookingEmailData, t: TravelLabels): string {
  const fee = d.travelFeeCents ?? 0;
  if (fee <= 0) return "";
  const label = d.travelZone ? `${t.travel} (${d.travelZone})` : t.travel;
  return (
    row(label, esc(formatMoney(fee, d.currency, d.locale))) +
    row(t.total, `<strong>${esc(estimateText(d, fee))}</strong>`)
  );
}

function travelRowsText(d: BookingEmailData, t: TravelLabels): string[] {
  const fee = d.travelFeeCents ?? 0;
  if (fee <= 0) return [];
  const label = d.travelZone ? `${t.travel} (${d.travelZone})` : t.travel;
  return [
    `${label}: ${formatMoney(fee, d.currency, d.locale)}`,
    `${t.total}: ${estimateText(d, fee)}`,
  ];
}

/** « Avant notre arrivée » : ce que le client prépare. La confirmation et le rappel le montrent. */
function beforeBox(locale: "fr" | "en"): string {
  const t = T[locale];
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${LINEN};border:1px solid #F0E6D2;">
      <tr><td style="padding:22px 24px;font-family:Helvetica,Arial,sans-serif;">
        <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:${GOLD};margin-bottom:12px;">${esc(t.before)}</div>
        <ul style="margin:0;padding-left:18px;font-size:14px;line-height:1.85;color:${MUTED};">
          ${t.beforeList.map((x) => `<li>${esc(x)}</li>`).join("")}
        </ul>
      </td></tr>
    </table>`;
}

export function clientConfirmation(d: BookingEmailData) {
  const t = T[d.locale];
  const when = formatDateTime(d.startsAt, d.timezone, d.locale);
  const dur = minutesToText(d.durationMinutes, d.locale);
  const money = estimateText(d);
  /* Zone C : la demande est reçue et le créneau retenu, rien de plus. */
  const intro = d.callFirst ? `${t.receivedIntro} ${CALL_FIRST[d.locale]}`
    : d.invited === false ? t.introNoInvite : t.intro;

  const inner = `
  <tr><td style="padding:36px 40px 8px;font-family:Helvetica,Arial,sans-serif;color:${INK};">
    <p style="margin:0 0 14px;font-size:16px;">${esc(t.hi(d.clientName.split(" ")[0]))}</p>
    <p style="margin:0 0 26px;font-size:15px;line-height:1.75;color:${MUTED};">${esc(intro)}</p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      ${row(t.when, `<strong style="font-size:16px;">${esc(when)}</strong>`)}
      ${row(t.where, esc(`${d.address}, ${d.city} ${d.postalCode}`))}
      ${row(t.what, itemsHtml(d))}
      ${row(t.duration, esc(dur))}
      ${row(t.estimate, `<strong>${esc(money)}</strong>${d.firstHourFree ? `<br><span style="font-size:12px;color:${GOLD};">${esc(t.free)}</span>` : ""}`)}
      ${travelRowsHtml(d, t)}
      ${d.notes ? row(t.notes, esc(d.notes)) : ""}
      ${row(t.ref, `<code style="font-family:monospace;letter-spacing:0.06em;">${esc(d.ref)}</code>`)}
    </table>
  </td></tr>
  ${(d.travelFeeCents ?? 0) > 0 ? `<tr><td style="padding:20px 40px 0;">
    <p style="margin:0;font-family:Helvetica,Arial,sans-serif;font-size:13px;line-height:1.75;color:${MUTED};">${esc(t.travelNote)}${d.firstHourFree ? ` ${esc(t.travelNoteOffer)}` : ""}</p>
  </td></tr>` : ""}
  <tr><td style="padding:24px 40px 0;">
    <p style="margin:0;padding-left:14px;border-left:2px solid ${GOLD_RULE};font-family:Helvetica,Arial,sans-serif;font-size:14px;line-height:1.8;color:${MUTED};">${esc(setupLine(d))}</p>
  </td></tr>
  ${note(t.boardReady)}
  <tr><td style="padding:28px 40px 30px;text-align:center;">${button(d.manageUrl, t.manage)}
    <p style="margin:14px 0 0;font-family:Helvetica,Arial,sans-serif;font-size:12px;color:${MUTED};">${esc(t.cancelNote)}</p>
  </td></tr>
  <tr><td style="padding:0 40px 30px;">
    ${beforeBox(d.locale)}
    <p style="margin:18px 0 0;font-family:Helvetica,Arial,sans-serif;font-size:12px;line-height:1.7;color:${MUTED};text-align:center;">${esc(t.footNote)}</p>
  </td></tr>`;

  const text = [
    t.hi(d.clientName.split(" ")[0]), "", intro, "",
    `${t.when}: ${when}`,
    `${t.where}: ${d.address}, ${d.city} ${d.postalCode}`,
    `${t.what}:`, itemsText(d),
    `${t.duration}: ${dur}`,
    `${t.estimate}: ${money}${d.firstHourFree ? ` (${t.free})` : ""}`,
    ...travelRowsText(d, t),
    d.notes ? `${t.notes}: ${d.notes}` : "",
    `${t.ref}: ${d.ref}`, "",
    setupLine(d), "", t.boardReady, "",
    `${t.manage}: ${d.manageUrl}`, "",
    t.cancelNote, "", t.footNote, "",
    `NIVEX · ${d.businessPhone} · ${d.businessEmail}`,
  ].filter(Boolean).join("\n");

  return { subject: d.callFirst ? t.receivedSubject(d.ref) : t.subject(d.ref), html: shell(inner, `${when} — ${d.ref}`, d.businessEmail, d.locale), text };
}

/**
 * Le rappel de la veille d'une séance ponctuelle, ou du jour même pour une
 * séance réservée après le passage de la tâche quotidienne : le rendez-vous,
 * l'adresse, ce que la séance contient et ce qu'elle coûte, ce qu'il faut
 * prévoir, et le lien pour l'annuler tant que le délai le permet. Il part
 * par courriel même quand les textos ne passent pas.
 */
export function sessionReminder(d: BookingEmailData, today = false) {
  const t = T[d.locale];
  const when = formatDateTime(d.startsAt, d.timezone, d.locale);
  const dur = minutesToText(d.durationMinutes, d.locale);
  const money = estimateText(d);
  const intro = today ? t.reminderToday : t.reminderIntro;
  const shortWhen = today ? (d.locale === "en" ? "today" : "aujourd'hui") : (d.locale === "en" ? "tomorrow" : "demain");

  const inner = `
  <tr><td style="padding:36px 40px 8px;font-family:Helvetica,Arial,sans-serif;color:${INK};">
    ${opening(d.clientName, intro, d.locale)}
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      ${row(t.when, `<strong style="font-size:16px;">${esc(when)}</strong>`)}
      ${row(t.where, esc(`${d.address}, ${d.city} ${d.postalCode}`))}
      ${row(t.what, itemsHtml(d))}
      ${row(t.duration, esc(dur))}
      ${row(t.estimate, `<strong>${esc(money)}</strong>${d.firstHourFree ? `<br><span style="font-size:12px;color:${GOLD};">${esc(t.free)}</span>` : ""}`)}
      ${travelRowsHtml(d, t)}
      ${row(t.ref, `<code style="font-family:monospace;letter-spacing:0.06em;">${esc(d.ref)}</code>`)}
    </table>
  </td></tr>
  ${note(setupLine(d))}
  ${note(t.boardReady)}
  <tr><td style="padding:28px 40px 30px;text-align:center;">${button(d.manageUrl, t.manage)}
    <p style="margin:14px 0 0;font-family:Helvetica,Arial,sans-serif;font-size:12px;color:${MUTED};">${esc(t.cancelNote)}</p>
  </td></tr>
  <tr><td style="padding:0 40px 30px;">
    ${beforeBox(d.locale)}
    <p style="margin:18px 0 0;font-family:Helvetica,Arial,sans-serif;font-size:12px;line-height:1.7;color:${MUTED};text-align:center;">${esc(t.footNote)}</p>
  </td></tr>`;

  const text = [
    t.hi(d.clientName.split(" ")[0]), "", intro, "",
    `${t.when}: ${when}`,
    `${t.where}: ${d.address}, ${d.city} ${d.postalCode}`,
    `${t.what}:`, itemsText(d),
    `${t.duration}: ${dur}`,
    `${t.estimate}: ${money}${d.firstHourFree ? ` (${t.free})` : ""}`,
    ...travelRowsText(d, t),
    `${t.ref}: ${d.ref}`, "",
    setupLine(d), "", t.boardReady, "",
    `${t.before}:`, ...t.beforeList.map((x) => `  · ${x}`), "",
    `${t.manage}: ${d.manageUrl}`, "",
    t.cancelNote, "", t.footNote, "",
    `NIVEX · ${d.businessPhone} · ${d.businessEmail}`,
  ].join("\n");

  return { subject: t.reminderSubject(shortWhen), html: shell(inner, `${when} — ${d.ref}`, d.businessEmail, d.locale), text };
}

export function clientCancellation(d: BookingEmailData) {
  const t = T[d.locale];
  const when = formatDateTime(d.startsAt, d.timezone, d.locale);
  const inner = `
  <tr><td style="padding:36px 40px 30px;font-family:Helvetica,Arial,sans-serif;color:${INK};text-align:center;">
    <p style="margin:0 0 14px;font-size:16px;">${esc(t.hi(d.clientName.split(" ")[0]))}</p>
    <p style="margin:0 0 22px;font-size:15px;line-height:1.75;color:${MUTED};">${esc(t.cancelIntro)}</p>
    <p style="margin:0 0 28px;font-size:15px;color:${MUTED};text-decoration:line-through;">${esc(when)}</p>
    ${button(`${d.siteUrl}/${d.locale}/reserver`, t.cancelCta)}
    <p style="margin:20px 0 0;font-size:13px;color:${MUTED};">${esc(t.cancelBye)}</p>
  </td></tr>`;
  const text = [t.hi(d.clientName.split(" ")[0]), "", t.cancelIntro, "", when, "", `${t.cancelCta}: ${d.siteUrl}/${d.locale}/reserver`].join("\n");
  return { subject: t.cancelSubject(d.ref), html: shell(inner, t.cancelIntro, d.businessEmail, d.locale), text };
}

/** Fiche de mission pour l'artisan — dense, actionnable. */
/**
 * D'où vient ce client, en bas de la fiche de mission.
 *
 * Ce bloc est à part, et visuellement en retrait : c'est un renseignement
 * commercial, pas une consigne de séance. Il ne figure que dans le courriel
 * de l'artisan — le client n'a pas à relire par quel chemin il est arrivé.
 * Rien ne s'affiche quand il n'y a rien à dire : un rendez-vous pris avant la
 * mesure ne doit pas se lire comme une provenance vide.
 */
function originRows(d: BookingEmailData): [string, string][] {
  const t = T.fr;
  const o = d.origin;
  if (!o) return [];

  const rows: [string, string][] = [];
  if (o.heardFromLabel) rows.push([t.heardFrom, o.heardFromLabel]);

  const source = [o.source, o.campaign].filter(Boolean).join(" · ");
  if (source) rows.push([t.originSource, source]);

  if (o.firstSeenAt) {
    rows.push([t.firstVisit, formatDateTime(o.firstSeenAt, d.timezone, "fr")]);
  }
  if (o.visits && o.visits > 0) {
    rows.push([t.visitCount, String(o.visits)]);
  }
  return rows;
}

function originHtml(d: BookingEmailData): string {
  const rows = originRows(d);
  if (rows.length === 0) return "";
  return `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0"
           style="margin-top:26px;border-top:1px solid #F0E6D2;padding-top:4px;">
      <tr><td style="padding:16px 0 6px;font-family:Helvetica,Arial,sans-serif;font-size:10px;
                     letter-spacing:0.2em;text-transform:uppercase;color:${MUTED};">Provenance</td></tr>
      ${rows.map(([k, v]) => row(k, esc(v))).join("")}
    </table>`;
}

function originText(d: BookingEmailData): string[] {
  const rows = originRows(d);
  if (rows.length === 0) return [];
  return ["", "Provenance :", ...rows.map(([k, v]) => `${k}: ${v}`)];
}

/**
 * La planche à repasser, sur la fiche de l'artisan : la réponse du client, et
 * « À contacter » en évidence quand il n'en a pas, ou n'en est pas sûr. Rien
 * pour une séance prise avant la question.
 */
function boardRowHtml(d: BookingEmailData): string {
  if (!d.ironingBoard) return "";
  const t = T.fr;
  const answer = esc(BOARD_LABELS_FR[d.ironingBoard]);
  return boardNeedsContact(d.ironingBoard)
    ? row(t.board, `<strong style="color:#8E332C;">${answer} · ${esc(t.toContact)}</strong><br><span style="font-size:12px;color:${MUTED};">${esc(t.boardContactNote)}</span>`)
    : row(t.board, answer);
}

function boardText(d: BookingEmailData): string {
  if (!d.ironingBoard) return "";
  const t = T.fr;
  return `${t.board}: ${BOARD_LABELS_FR[d.ironingBoard]}${boardNeedsContact(d.ironingBoard) ? ` · ${t.toContact}` : ""}`;
}

/** L'encadré « Zone C, client à appeler » des avis de l'artisan : la zone, le numéro, la marche à suivre. */
export function callBoxHtml(title: string, phone: string, note: string): string {
  return `<div style="margin:0 0 22px;padding:14px 18px;border-left:3px solid #8E332C;background:${LINEN};">
      <div style="font-size:15px;color:#8E332C;"><strong>${esc(title)}</strong> · <a href="tel:${esc(phone.replace(/[^\d+]/g, ""))}" style="color:#8E332C;">${esc(phone)}</a></div>
      <div style="margin-top:6px;font-size:13px;line-height:1.7;color:${MUTED};">${esc(note)}</div>
    </div>`;
}

export function ownerNotification(d: BookingEmailData, cancelled = false) {
  const t = T.fr; // l'artisan lit en français
  /* Les montants aussi, même quand le client a réservé en anglais : sinon
     la fiche mêlait « 100 $ » et « $15 ». */
  const fr = { ...d, locale: "fr" as const };
  const when = formatDateTime(d.startsAt, d.timezone, "fr");
  const dur = minutesToText(d.durationMinutes, "fr");
  const money = estimateText(fr);
  const maps = `https://maps.google.com/?q=${encodeURIComponent(`${d.address}, ${d.city}, QC ${d.postalCode}`)}`;
  const toCall = !cancelled && Boolean(d.callFirst);
  const zoneName = d.travelZone || "Zone C";

  const inner = `
  <tr><td style="padding:34px 40px 8px;font-family:Helvetica,Arial,sans-serif;color:${INK};">
    <p style="margin:0 0 22px;font-size:15px;line-height:1.7;color:${MUTED};">${esc(cancelled ? t.ownerCancelIntro : t.ownerIntro)}</p>
    ${toCall ? callBoxHtml(t.toCall(zoneName), d.clientPhone, t.toCallNote) : ""}
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      ${row(t.when, `<strong style="font-size:16px;${cancelled ? "text-decoration:line-through;" : ""}">${esc(when)}</strong>`)}
      ${row(t.client, `<strong>${esc(d.clientName)}</strong>`)}
      ${row(t.phone, `<a href="tel:${esc(d.clientPhone.replace(/[^\d+]/g, ""))}" style="color:${GOLD};text-decoration:none;">${esc(d.clientPhone)}</a>`)}
      ${row(t.email, `<a href="mailto:${esc(d.clientEmail)}" style="color:${GOLD};text-decoration:none;">${esc(d.clientEmail)}</a>`)}
      ${row(t.where, `<a href="${esc(maps)}" style="color:${GOLD};text-decoration:none;">${esc(`${d.address}, ${d.city} ${d.postalCode}`)}</a>`)}
      ${row(t.what, itemsHtml(d))}
      ${row(t.duration, esc(dur))}
      ${row(t.estimate, `<strong>${esc(money)}</strong>${d.firstHourFree ? `<br><span style="font-size:12px;color:${GOLD};">${esc(t.free)}</span>` : ""}`)}
      ${travelRowsHtml(fr, t)}
      ${boardRowHtml(d)}
      ${d.notes ? row(t.clientNotes, esc(d.notes)) : ""}
      ${row(t.ref, `<code style="font-family:monospace;">${esc(d.ref)}</code>`)}
    </table>
    ${originHtml(d)}
  </td></tr>
  <tr><td style="padding:26px 40px 34px;text-align:center;">${button(`${d.siteUrl}/admin`, "Ouvrir le tableau de bord")}</td></tr>`;

  const text = [
    cancelled ? t.ownerCancelIntro : t.ownerIntro, "",
    ...(toCall ? [`${t.toCall(zoneName).toUpperCase()} : ${d.clientPhone}`, t.toCallNote, ""] : []),
    `${t.when}: ${when}`, `${t.client}: ${d.clientName}`,
    `${t.phone}: ${d.clientPhone}`, `${t.email}: ${d.clientEmail}`,
    `${t.where}: ${d.address}, ${d.city} ${d.postalCode}`, `${t.what}:`, itemsText(d),
    `${t.duration}: ${dur}`, `${t.estimate}: ${money}`,
    ...travelRowsText(fr, t),
    boardText(d),
    d.notes ? `${t.clientNotes}: ${d.notes}` : "", `${t.ref}: ${d.ref}`,
    ...originText(d), "", `${d.siteUrl}/admin`,
  ].filter(Boolean).join("\n");

  /* « À contacter » jusque dans l'objet : l'artisan le voit sans ouvrir. */
  const contact = !cancelled && boardNeedsContact(d.ironingBoard);
  return {
    subject: cancelled
      ? t.ownerCancelSubject(d.clientName, d.ref)
      : `${t.ownerSubject(d.clientName, d.ref)}${toCall ? ` · ${t.toCall(zoneName)}` : ""}${contact ? ` · ${t.toContact}` : ""}`,
    html: shell(inner, `${when} — ${d.clientName}`, d.businessEmail),
    text,
  };
}

/* ============================================================
   Formulaire de contact
   ============================================================ */

export type ContactEmailData = {
  locale: "fr" | "en";
  name: string;
  email: string;
  phone?: string;
  subject?: string;
  body: string;
  siteUrl: string;
  businessEmail?: string;
};

/**
 * Une demande NIVEX Pro (le pressage en atelier pour les nettoyeurs, page
 * `/pro`) : l'objet est toujours « Demande NIVEX Pro », pour qu'elle ne se
 * confonde ni avec un message d'un client à domicile, ni avec une
 * réservation. Aucune réservation n'en naît.
 */
export const PRO_SUBJECT = "Demande NIVEX Pro";

export function proRequestNotification(d: {
  locale: "fr" | "en"; business: string; name: string; phone: string; email: string; message: string;
  siteUrl: string; businessEmail: string;
}) {
  const tel = d.phone.replace(/[^\d+]/g, "");
  const inner = `
  <tr><td style="padding:34px 40px 10px;font-family:Helvetica,Arial,sans-serif;color:${INK};">
    <p style="margin:0 0 22px;font-size:15px;line-height:1.7;color:${MUTED};">
      Nouvelle demande NIVEX Pro, envoyée depuis la page pour les nettoyeurs. Ce n'est pas une réservation à domicile.
    </p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      ${row("Commerce", `<strong>${esc(d.business)}</strong>`)}
      ${row("Personne", esc(d.name))}
      ${row("Téléphone", `<a href="tel:${esc(tel)}" style="color:${GOLD};text-decoration:none;">${esc(d.phone)}</a>`)}
      ${row("Courriel", `<a href="mailto:${esc(d.email)}" style="color:${GOLD};text-decoration:none;">${esc(d.email)}</a>`)}
      ${row("Langue", d.locale === "en" ? "Anglais" : "Français")}
    </table>
    <div style="margin-top:26px;padding:22px 24px;background:${LINEN};border:1px solid #F0E6D2;">
      <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:${GOLD};margin-bottom:12px;">Message</div>
      <div style="font-size:15px;line-height:1.85;color:${INK};white-space:pre-wrap;">${esc(d.message)}</div>
    </div>
    <p style="margin:18px 0 0;font-size:12px;color:${MUTED};">
      La page promet un rappel dans les 24 heures. Répondre à ce courriel écrit à ${esc(d.email)}.
    </p>
  </td></tr>
  <tr><td style="padding:24px 40px 34px;text-align:center;">${button(`tel:${tel}`, "Rappeler")}</td></tr>`;

  const text = [
    "Nouvelle demande NIVEX Pro (page pour les nettoyeurs). Ce n'est pas une réservation à domicile.", "",
    `Commerce : ${d.business}`,
    `Personne : ${d.name}`,
    `Téléphone : ${d.phone}`,
    `Courriel : ${d.email}`,
    `Langue : ${d.locale === "en" ? "anglais" : "français"}`,
    "", "Message :", d.message, "",
    "La page promet un rappel dans les 24 heures.",
  ].join("\n");

  return { subject: PRO_SUBJECT, html: shell(inner, `${d.business} — ${d.name}`, d.businessEmail), text };
}

/** Ce que reçoit l'artisan : le message, et de quoi répondre en un clic. */
export function contactNotification(d: ContactEmailData) {
  const t = T.fr;
  const subject = d.subject?.trim();
  const inner = `
  <tr><td style="padding:34px 40px 10px;font-family:Helvetica,Arial,sans-serif;color:${INK};">
    <p style="margin:0 0 22px;font-size:15px;line-height:1.7;color:${MUTED};">
      Nouveau message envoyé depuis le formulaire de contact du site.
    </p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      ${row(t.client, `<strong>${esc(d.name)}</strong>`)}
      ${row(t.email, `<a href="mailto:${esc(d.email)}" style="color:${GOLD};text-decoration:none;">${esc(d.email)}</a>`)}
      ${d.phone ? row(t.phone, `<a href="tel:${esc(d.phone.replace(/[^\d+]/g, ""))}" style="color:${GOLD};text-decoration:none;">${esc(d.phone)}</a>`) : ""}
      ${subject ? row("Objet", esc(subject)) : ""}
    </table>
    <div style="margin-top:26px;padding:22px 24px;background:${LINEN};border:1px solid #F0E6D2;">
      <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:${GOLD};margin-bottom:12px;">Message</div>
      <div style="font-size:15px;line-height:1.85;color:${INK};white-space:pre-wrap;">${esc(d.body)}</div>
    </div>
    <p style="margin:18px 0 0;font-size:12px;color:${MUTED};">
      Répondez directement à ce courriel : votre réponse partira vers ${esc(d.email)}.
    </p>
  </td></tr>
  <tr><td style="padding:24px 40px 34px;text-align:center;">${button(`mailto:${d.email}`, "Répondre")}</td></tr>`;

  const text = [
    "Nouveau message depuis le formulaire de contact.", "",
    `${t.client} : ${d.name}`,
    `${t.email} : ${d.email}`,
    d.phone ? `${t.phone} : ${d.phone}` : "",
    subject ? `Objet : ${subject}` : "",
    "", "Message :", d.body, "",
    `Répondez directement à ce courriel (${d.email}).`,
  ].filter(Boolean).join("\n");

  return {
    subject: subject ? `Message du site — ${d.name} · ${subject}` : `Message du site — ${d.name}`,
    html: shell(inner, `${d.name} — ${d.body.slice(0, 60)}`, d.businessEmail),
    text,
  };
}

const ACK = {
  fr: {
    subject: "Nous avons bien reçu votre message · NIVEX",
    hi: "Bonjour,",
    intro: "Merci de nous avoir écrit. Votre message est arrivé et nous vous répondons en général dans la journée.",
    urgent: "C'est urgent ?",
    urgentBody: "Appelez-nous, nous décrochons.",
    cta: "Réserver une séance",
    signoff: "À très bientôt,",
    team: "NIVEX",
    notYou: "Vous n'avez pas écrit à NIVEX ? Ignorez simplement ce courriel.",
  },
  en: {
    subject: "We received your message · NIVEX",
    hi: "Hello,",
    intro: "Thank you for writing. Your message arrived, and we usually reply the same day.",
    urgent: "In a hurry?",
    urgentBody: "Call us — we pick up.",
    cta: "Book a session",
    signoff: "Talk soon,",
    team: "NIVEX",
    notYou: "Didn't write to NIVEX? Simply ignore this email.",
  },
} as const;

/**
 * Accusé de réception envoyé à la personne : elle sait que c'est parti.
 *
 * Un texte fixe, sans rien de ce qu'elle a tapé — ni son nom, ni son
 * message. L'adresse, elle, n'est vérifiée par personne : un accusé qui
 * recopierait le message enverrait depuis le Gmail de la maison, sous le nom
 * NIVEX, le texte de n'importe qui à l'adresse de n'importe qui. D'où le
 * type, qui ne laisse entrer aucun champ du formulaire.
 */
export function contactAcknowledgement(d: { locale: "fr" | "en"; siteUrl: string; businessEmail?: string }) {
  const a = ACK[d.locale];
  const inner = `
  <tr><td style="padding:36px 40px 10px;font-family:Helvetica,Arial,sans-serif;color:${INK};">
    <p style="margin:0 0 14px;font-size:16px;">${esc(a.hi)}</p>
    <p style="margin:0 0 26px;font-size:15px;line-height:1.75;color:${MUTED};">${esc(a.intro)}</p>
    <p style="margin:0 0 4px;font-size:13px;color:${MUTED};">
      <strong style="color:${INK};">${esc(a.urgent)}</strong> ${esc(a.urgentBody)}
      <a href="${esc(PHONE_HREF)}" style="color:${GOLD};text-decoration:none;">${esc(PHONE)}</a>
    </p>
  </td></tr>
  <tr><td style="padding:22px 40px 34px;text-align:center;">
    ${button(`${d.siteUrl}/${d.locale}/reserver`, a.cta)}
    <p style="margin:20px 0 0;font-family:Helvetica,Arial,sans-serif;font-size:13px;color:${MUTED};">
      ${esc(a.signoff)}<br><span style="font-family:Georgia,serif;letter-spacing:0.12em;color:${GOLD};">${esc(a.team)}</span>
    </p>
    <p style="margin:22px 0 0;font-family:Helvetica,Arial,sans-serif;font-size:11px;line-height:1.7;color:${MUTED};">${esc(a.notYou)}</p>
  </td></tr>`;

  const text = [
    a.hi, "", a.intro, "",
    `${a.urgent} ${a.urgentBody} ${PHONE}`, "",
    `${a.cta}${d.locale === "en" ? ":" : "\u00a0:"} ${d.siteUrl}/${d.locale}/reserver`, "",
    a.signoff, a.team, "", a.notYou,
  ].join("\n");

  return { subject: a.subject, html: shell(inner, a.intro, d.businessEmail, d.locale), text };
}

/* ============================================================
   Remerciement après la séance
   ============================================================ */

const REVIEW = {
  fr: {
    subject: "Merci pour votre confiance · NIVEX",
    hi: (n: string) => `Bonjour ${n},`,
    thanks: "Merci d'avoir confié votre repassage à NIVEX.",
    ask: "Votre avis sur Google, quel qu'il soit, aide d'autres foyers à nous trouver et nous dit ce qu'il faut garder ou améliorer. Il prend une minute.",
    cta: "Laisser un avis",
    reply: "Une remarque à nous faire directement ? Répondez à ce courriel : il arrive chez votre artisan.",
    signoff: "Au plaisir de vous revoir,",
    once: "Ce courriel ne vous est envoyé qu'une fois. Pour ne plus en recevoir de ce genre, répondez simplement à ce message.",
  },
  en: {
    subject: "Thank you for your trust · NIVEX",
    hi: (n: string) => `Hello ${n},`,
    thanks: "Thank you for trusting NIVEX with your ironing.",
    ask: "Your review on Google, whatever it says, helps other households find us and tells us what to keep and what to improve. It takes a minute.",
    cta: "Leave a review",
    reply: "Something you would rather tell us directly? Reply to this email: it goes straight to your presser.",
    signoff: "Hoping to see you again,",
    once: "This email is sent only once. To receive no more emails of this kind, simply reply to this message.",
  },
} as const;

/**
 * Le remerciement, le lendemain de la première séance d'un client.
 *
 * Il invite à laisser un avis, quel qu'il soit : Google interdit de ne
 * solliciter que les clients satisfaits, et l'invitation ne promet rien en
 * échange. Une seule fois par client ; la tâche quotidienne en tient le
 * compte. Le lien vient de Réglages, jamais d'un texte.
 */
export function reviewRequest(d: {
  locale: "fr" | "en"; clientName: string; reviewUrl: string; businessEmail?: string;
}) {
  const r = REVIEW[d.locale];
  const inner = `
  <tr><td style="padding:36px 40px 10px;font-family:Helvetica,Arial,sans-serif;color:${INK};">
    <p style="margin:0 0 14px;font-size:16px;">${esc(r.hi(d.clientName))}</p>
    <p style="margin:0 0 14px;font-size:15px;line-height:1.75;color:${MUTED};">${esc(r.thanks)}</p>
    <p style="margin:0 0 6px;font-size:15px;line-height:1.75;color:${MUTED};">${esc(r.ask)}</p>
  </td></tr>
  <tr><td style="padding:22px 40px 34px;text-align:center;">
    ${button(d.reviewUrl, r.cta)}
    <p style="margin:24px 0 0;font-family:Helvetica,Arial,sans-serif;font-size:13px;line-height:1.7;color:${MUTED};">${esc(r.reply)}</p>
    <p style="margin:20px 0 0;font-family:Helvetica,Arial,sans-serif;font-size:13px;color:${MUTED};">
      ${esc(r.signoff)}<br><span style="font-family:Georgia,serif;letter-spacing:0.12em;color:${GOLD};">NIVEX</span>
    </p>
    <p style="margin:22px 0 0;font-family:Helvetica,Arial,sans-serif;font-size:11px;line-height:1.7;color:${MUTED};">${esc(r.once)}</p>
  </td></tr>`;

  const text = [
    r.hi(d.clientName), "", r.thanks, "", r.ask, "",
    `${r.cta}${d.locale === "en" ? ":" : "\u00a0:"} ${d.reviewUrl}`, "",
    r.reply, "", r.signoff, "NIVEX", "", r.once,
  ].join("\n");

  return { subject: r.subject, html: shell(inner, r.thanks, d.businessEmail, d.locale), text };
}

/* ============================================================
   Abonnements
   ============================================================ */

export type SubscriptionEmailData = {
  ref: string;
  locale: "fr" | "en";
  clientName: string;
  clientEmail: string;
  clientPhone: string;
  address: string;
  city: string;
  postalCode: string;
  notes?: string | null;
  /** Nom de la formule, dans la langue du client. */
  planName: string;
  perCycle: number;
  everyWeeks: number;
  minutesPerVisit: number;
  /** Minutes d'arrivée anticipée de l'abonné : 15 pour l'ancien déroulement, 0 sinon. */
  setupMinutes?: number;
  /** Les visites posées, dans l'ordre : la première dit le jour et l'heure. */
  visits: Date[];
  planCents: number;
  travelCents: number;
  totalCents: number;
  feePerVisitCents: number;
  travelZone: string | null;
  currency: string;
  timezone: string;
  manageUrl: string;
  siteUrl: string;
  businessPhone: string;
  businessEmail: string;
  /** Zone C, en attente de l'appel de l'artisan (30 décembre 2026) : la demande est reçue, rien n'est encore confirmé. */
  callFirst?: boolean;
};

/** Une visite précise, pour un rappel ou un changement. */
export type VisitEmailData = SubscriptionEmailData & {
  startsAt: Date;
  cycle: number;
  index: number;
  /** Le cycle reste à régler et se paie à cette visite. */
  paymentDue: boolean;
};

export type VisitChange =
  | { kind: "cancelled"; replacement: Date | null }
  | { kind: "moved"; from: Date };

/**
 * La phrase sur l'arrivée d'une séance : à l'heure du début, ou un quart
 * d'heure avant dans l'ancien déroulement. Ce que contient la séance
 * (installation, rangement, temps de repassage) ne s'y dit plus depuis le
 * 25 novembre 2026, à la demande de l'artisan.
 */
function setupLine(d: BookingEmailData): string {
  const t = T[d.locale];
  return (d.setupMinutes ?? 0) > 0 ? t.early(d.setupMinutes!) : t.arrival;
}

/** La même, pour les visites d'un abonné. */
function arrivalLine(d: SubscriptionEmailData): string {
  return S[d.locale].arrival(d.setupMinutes ?? 0);
}

const S = {
  fr: {
    rhythm: (w: number) => w === 1 ? "chaque semaine" : w === 2 ? "aux deux semaines" : `toutes les ${w === 4 ? "quatre" : w} semaines`,
    slot: (wd: string, hm: string) => `le ${wd}, à ${hm}`,
    subject: (plan: string, ref: string) => `Votre abonnement ${plan} est confirmé · ${ref}`,
    receivedSubject: (plan: string, ref: string) => `Demande d'abonnement ${plan} reçue · ${ref}`,
    receivedIntro: "Nous avons bien reçu votre demande d'abonnement, et ces créneaux vous sont réservés.",
    intro: "Votre abonnement est en place. Vos visites sont réservées dans notre agenda : personne d'autre ne peut prendre ces créneaux.",
    plan: "Formule", rhythmLabel: "Rythme", first: "Première visite", series: "Visites réservées",
    seriesValue: (n: number, last: string) => n === 1 ? `Une visite, le ${last}` : `${n} visites, jusqu'au ${last}`,
    duration: "Durée d'une visite", where: "Adresse", ref: "Référence",
    cycle: "Par cycle", cycleTravel: "Frais de déplacement du cycle", cycleTotal: "Total d'un cycle",
    cycleNote: (n: number) => n === 1
      ? "Un cycle correspond à une visite effectuée. Il se règle à cette visite, sur place : comptant, virement Interac ou carte."
      : `Un cycle correspond à ${n} visites effectuées. Il se règle à la première visite du cycle, sur place : comptant, virement Interac ou carte. Une visite annulée ne compte pas : le cycle se prolonge jusqu'à la suivante.`,
    travelNote: (fee: string) => `Frais de déplacement de votre zone : ${fee} par visite, réglés avec le cycle.`,
    arrival: (m: number) => m > 0
      ? `Votre repasseur arrive ${m} minutes avant le début de chaque visite pour s'installer, sans frais.`
      : "Votre artisan arrive à l'heure du début.",
    rule: "Chaque visite s'annule ou se déplace sans frais jusqu'à 23 h 59 la veille, depuis le lien ci-dessous. Une visite annulée est ajoutée en fin de série. Passé ce délai, appelez-nous.",
    manage: "Gérer mes visites",
    upcoming: "Vos prochaines visites",
    // Rappel
    reminderSubject: (when: string) => `Rappel : votre visite NIVEX ${when}`,
    reminderIntro: "Un mot pour vous rappeler votre visite de demain.",
    reminderToday: "Un mot pour vous rappeler votre visite d'aujourd'hui.",
    visit: "Visite", visitValue: (i: number, n: number, c: number) => `${i}/${n} du cycle ${c}`,
    when: "Rendez-vous",
    payment: "Paiement du cycle",
    paymentNote: (c: number, total: string) => `Cette visite ouvre le cycle ${c} : son montant de ${total} se règle sur place, comptant, par virement Interac ou par carte.`,
    stillTime: "Un empêchement ? Vous pouvez encore annuler ou déplacer cette visite jusqu'à 23 h 59 ce soir.",
    tooLateNote: "Pour tout changement, appelez-nous.",
    // Changements
    cancelledSubject: (when: string) => `Visite annulée · ${when}`,
    cancelledIntro: "Votre visite a bien été annulée. Elle ne compte pas dans votre cycle.",
    replaced: (when: string) => `Elle est remplacée en fin de série, le ${when}.`,
    notReplaced: "Nous vous appellerons pour la replacer en fin de série.",
    movedSubject: (when: string) => `Visite déplacée · ${when}`,
    movedIntro: "Votre visite a bien été déplacée. Le reste de votre série ne change pas.",
    from: "Ancienne date", to: "Nouvelle date",
    // Horaire à jour (« Envoyer la confirmation au client »)
    updateSubject: (ref: string) => `Votre horaire NIVEX à jour · ${ref}`,
    updateIntro: "Voici l'horaire à jour de vos visites. Il remplace celui de nos messages précédents.",
    changes: "Ce qui change", movedLabel: "Déplacée", cancelledLabel: "Annulée", addedLabel: "Ajoutée",
    endedSubject: "Votre abonnement NIVEX prend fin",
    endedIntro: "Votre abonnement prend fin. Les visites suivantes sont retirées de notre agenda :",
    endedBye: "Merci de votre confiance. Au plaisir de vous revoir.",
  },
  en: {
    rhythm: (w: number) => w === 1 ? "every week" : w === 2 ? "every other week" : `every ${w === 4 ? "four" : w} weeks`,
    slot: (wd: string, hm: string) => `${wd}s at ${hm}`,
    subject: (plan: string, ref: string) => `Your ${plan} subscription is confirmed · ${ref}`,
    receivedSubject: (plan: string, ref: string) => `${plan} subscription request received · ${ref}`,
    receivedIntro: "We have received your subscription request, and these time slots are held for you.",
    intro: "Your subscription is in place. Your visits are reserved in our calendar: nobody else can take these slots.",
    plan: "Plan", rhythmLabel: "Rhythm", first: "First visit", series: "Visits reserved",
    seriesValue: (n: number, last: string) => n === 1 ? `One visit, on ${last}` : `${n} visits, until ${last}`,
    duration: "Length of a visit", where: "Address", ref: "Reference",
    cycle: "Per cycle", cycleTravel: "Travel fees for the cycle", cycleTotal: "Total per cycle",
    cycleNote: (n: number) => n === 1
      ? "A cycle is one completed visit. It is paid at that visit, on site: cash, Interac e-Transfer or card."
      : `A cycle is ${n} completed visits. It is paid at the first visit of the cycle, on site: cash, Interac e-Transfer or card. A cancelled visit does not count: the cycle simply runs on to the next one.`,
    travelNote: (fee: string) => `Travel fee for your area: ${fee} per visit, paid with the cycle.`,
    arrival: (m: number) => m > 0
      ? `Your presser arrives ${m} minutes before each visit begins to set up, at no charge.`
      : "Your presser arrives at the start time.",
    rule: "Each visit can be cancelled or moved at no charge until 11:59 p.m. the day before, from the link below. A cancelled visit is added at the end of the series. After that, please call us.",
    manage: "Manage my visits",
    upcoming: "Your next visits",
    reminderSubject: (when: string) => `Reminder: your NIVEX visit ${when}`,
    reminderIntro: "A short note to remind you of tomorrow's visit.",
    reminderToday: "A short note to remind you of today's visit.",
    visit: "Visit", visitValue: (i: number, n: number, c: number) => `${i}/${n} of cycle ${c}`,
    when: "Appointment",
    payment: "Payment for the cycle",
    paymentNote: (c: number, total: string) => `This visit opens cycle ${c}: its amount of ${total} is paid on site, by cash, Interac e-Transfer or card.`,
    stillTime: "Something came up? You can still cancel or move this visit until 11:59 p.m. tonight.",
    tooLateNote: "For any change, please call us.",
    cancelledSubject: (when: string) => `Visit cancelled · ${when}`,
    cancelledIntro: "Your visit has been cancelled. It does not count towards your cycle.",
    /* « 2:00 p.m. » porte déjà son point. */
    replaced: (when: string) => `It is replaced at the end of the series, on ${when.endsWith(".") ? when : `${when}.`}`,
    notReplaced: "We will call you to place it at the end of the series.",
    movedSubject: (when: string) => `Visit moved · ${when}`,
    movedIntro: "Your visit has been moved. The rest of your series stays as it is.",
    from: "Previous date", to: "New date",
    updateSubject: (ref: string) => `Your updated NIVEX schedule · ${ref}`,
    updateIntro: "Here is the updated schedule for your visits. It replaces the one in our earlier messages.",
    changes: "What changes", movedLabel: "Moved", cancelledLabel: "Cancelled", addedLabel: "Added",
    endedSubject: "Your NIVEX subscription is ending",
    endedIntro: "Your subscription is ending. The following visits have been removed from our calendar:",
    endedBye: "Thank you for your trust. We hope to see you again.",
  },
} as const;

function weekdayName(d: Date, tz: string, locale: "fr" | "en"): string {
  return new Intl.DateTimeFormat(locale === "en" ? "en-CA" : "fr-CA", { timeZone: tz, weekday: "long" }).format(d);
}

function timeOf(d: Date, tz: string, locale: "fr" | "en"): string {
  return new Intl.DateTimeFormat(locale === "en" ? "en-CA" : "fr-CA", {
    timeZone: tz, hour: "numeric", minute: "2-digit", hour12: locale === "en",
  }).format(d);
}

function dayOf(d: Date, tz: string, locale: "fr" | "en"): string {
  return new Intl.DateTimeFormat(locale === "en" ? "en-CA" : "fr-CA", {
    timeZone: tz, weekday: "long", day: "numeric", month: "long",
  }).format(d);
}

/** « le vendredi, à 10 h 00 » — le créneau fixe d'une série. */
export function slotPhrase(first: Date, tz: string, locale: "fr" | "en"): string {
  return S[locale].slot(weekdayName(first, tz, locale), timeOf(first, tz, locale));
}

export function rhythmPhrase(everyWeeks: number, locale: "fr" | "en"): string {
  return S[locale].rhythm(everyWeeks);
}

function cycleRowsHtml(d: SubscriptionEmailData): string {
  const t = S[d.locale];
  const m = (c: number) => esc(formatMoney(c, d.currency, d.locale));
  if (d.travelCents <= 0) return row(t.cycle, `<strong>${m(d.planCents)}</strong>`);
  return row(t.cycle, m(d.planCents))
    + row(d.travelZone ? `${t.cycleTravel} (${d.travelZone})` : t.cycleTravel, m(d.travelCents))
    + row(t.cycleTotal, `<strong>${m(d.totalCents)}</strong>`);
}

function cycleRowsText(d: SubscriptionEmailData): string[] {
  const t = S[d.locale];
  const m = (c: number) => formatMoney(c, d.currency, d.locale);
  if (d.travelCents <= 0) return [`${t.cycle}: ${m(d.planCents)}`];
  return [`${t.cycle}: ${m(d.planCents)}`, `${t.cycleTravel}: ${m(d.travelCents)}`, `${t.cycleTotal}: ${m(d.totalCents)}`];
}

function note(text: string): string {
  return `<tr><td style="padding:20px 40px 0;">
    <p style="margin:0;padding-left:14px;border-left:2px solid ${GOLD_RULE};font-family:Helvetica,Arial,sans-serif;font-size:14px;line-height:1.8;color:${MUTED};">${esc(text)}</p>
  </td></tr>`;
}

function opening(name: string, intro: string, locale: "fr" | "en"): string {
  return `<p style="margin:0 0 14px;font-size:16px;">${esc(T[locale].hi(name.split(" ")[0]))}</p>
    <p style="margin:0 0 26px;font-size:15px;line-height:1.75;color:${MUTED};">${esc(intro)}</p>`;
}

/** La confirmation d'un abonnement, envoyée une seule fois pour toute la série. */
export function subscriptionConfirmation(d: SubscriptionEmailData) {
  const t = S[d.locale];
  const first = d.visits[0];
  const last = d.visits[d.visits.length - 1];
  const slot = slotPhrase(first, d.timezone, d.locale);
  const firstText = formatDateTime(first, d.timezone, d.locale);
  const seriesText = t.seriesValue(d.visits.length, dayOf(last, d.timezone, d.locale));
  const next = d.visits.slice(0, 6).map((v) => dayOf(v, d.timezone, d.locale));
  const fee = formatMoney(d.feePerVisitCents, d.currency, d.locale);
  /* Zone C : la demande est reçue, les créneaux retenus, rien de plus. */
  const intro = d.callFirst ? `${t.receivedIntro} ${CALL_FIRST[d.locale]}` : t.intro;

  const inner = `
  <tr><td style="padding:36px 40px 8px;font-family:Helvetica,Arial,sans-serif;color:${INK};">
    ${opening(d.clientName, intro, d.locale)}
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      ${row(t.plan, `<strong>${esc(d.planName)}</strong>`)}
      ${row(t.rhythmLabel, esc(`${slot}, ${t.rhythm(d.everyWeeks)}`))}
      ${row(t.first, `<strong style="font-size:16px;">${esc(firstText)}</strong>`)}
      ${row(t.series, esc(seriesText))}
      ${row(t.duration, esc(minutesToText(d.minutesPerVisit, d.locale)))}
      ${row(t.where, esc(`${d.address}, ${d.city} ${d.postalCode}`))}
      ${cycleRowsHtml(d)}
      ${row(t.ref, `<code style="font-family:monospace;letter-spacing:0.06em;">${esc(d.ref)}</code>`)}
    </table>
  </td></tr>
  ${note(t.cycleNote(d.perCycle))}
  ${d.feePerVisitCents > 0 ? note(t.travelNote(fee)) : ""}
  ${note(arrivalLine(d))}
  <tr><td style="padding:24px 40px 0;font-family:Helvetica,Arial,sans-serif;">
    <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:${GOLD};margin-bottom:10px;">${esc(t.upcoming)}</div>
    <p style="margin:0;font-size:14px;line-height:1.9;color:${MUTED};">${next.map(esc).join("<br>")}</p>
  </td></tr>
  <tr><td style="padding:28px 40px 34px;text-align:center;">${button(d.manageUrl, t.manage)}
    <p style="margin:14px 0 0;font-family:Helvetica,Arial,sans-serif;font-size:12px;line-height:1.7;color:${MUTED};">${esc(t.rule)}</p>
  </td></tr>`;

  const text = [
    T[d.locale].hi(d.clientName.split(" ")[0]), "", intro, "",
    `${t.plan}: ${d.planName}`,
    `${t.rhythmLabel}: ${slot}, ${t.rhythm(d.everyWeeks)}`,
    `${t.first}: ${firstText}`,
    `${t.series}: ${seriesText}`,
    `${t.duration}: ${minutesToText(d.minutesPerVisit, d.locale)}`,
    `${t.where}: ${d.address}, ${d.city} ${d.postalCode}`,
    ...cycleRowsText(d),
    `${t.ref}: ${d.ref}`, "",
    t.cycleNote(d.perCycle),
    d.feePerVisitCents > 0 ? t.travelNote(fee) : "",
    arrivalLine(d), "",
    `${t.upcoming}:`, ...next.map((x) => `  · ${x}`), "",
    `${t.manage}: ${d.manageUrl}`, "", t.rule, "",
    `NIVEX · ${d.businessPhone} · ${d.businessEmail}`,
  ].filter((x) => x !== null).join("\n");

  return { subject: (d.callFirst ? t.receivedSubject : t.subject)(d.planName, d.ref), html: shell(inner, `${slot} — ${d.ref}`, d.businessEmail, d.locale), text };
}

/** La fiche de l'artisan pour un nouvel abonnement. */
export function subscriptionOwnerNotification(d: SubscriptionEmailData, byOwner = false, quiet = false) {
  const first = d.visits[0];
  const last = d.visits[d.visits.length - 1];
  const fr = { ...d, locale: "fr" as const };
  const slot = slotPhrase(first, d.timezone, "fr");
  const maps = `https://maps.google.com/?q=${encodeURIComponent(`${d.address}, ${d.city}, QC ${d.postalCode}`)}`;
  const intro = (byOwner
    ? "L'abonnement que vous venez d'entrer est en place, et ses visites sont dans votre agenda."
    : "Un nouvel abonnement vient d'être pris sur le site. Ses visites sont dans votre agenda.")
    + (quiet ? ` ${QUIET_NOTE}` : "");
  const toCall = Boolean(d.callFirst) && !byOwner;
  const callTitle = T.fr.toCall(d.travelZone || "Zone C");
  const callNote = "Les créneaux sont retenus. Appelez le client pour confirmer l'abonnement et le déplacement, puis touchez « Client appelé, abonnement confirmé » dans l'onglet Abonnés : la confirmation lui part alors. Si vous refusez, mettez fin à l'abonnement comme d'habitude.";

  const inner = `
  <tr><td style="padding:34px 40px 8px;font-family:Helvetica,Arial,sans-serif;color:${INK};">
    <p style="margin:0 0 22px;font-size:15px;line-height:1.7;color:${MUTED};">${esc(intro)}</p>
    ${toCall ? callBoxHtml(callTitle, d.clientPhone, callNote) : ""}
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      ${row("Client", `<strong>${esc(d.clientName)}</strong>`)}
      ${row("Téléphone", `<a href="tel:${esc(d.clientPhone.replace(/[^\d+]/g, ""))}" style="color:${GOLD};text-decoration:none;">${esc(d.clientPhone)}</a>`)}
      ${row("Courriel", `<a href="mailto:${esc(d.clientEmail)}" style="color:${GOLD};text-decoration:none;">${esc(d.clientEmail)}</a>`)}
      ${row("Adresse", `<a href="${esc(maps)}" style="color:${GOLD};text-decoration:none;">${esc(`${d.address}, ${d.city} ${d.postalCode}`)}</a>`)}
      ${row("Formule", `<strong>${esc(d.planName)}</strong>`)}
      ${row("Rythme", esc(`${slot}, ${S.fr.rhythm(d.everyWeeks)}`))}
      ${row("Première visite", esc(formatDateTime(first, d.timezone, "fr")))}
      ${row("Série", esc(S.fr.seriesValue(d.visits.length, dayOf(last, d.timezone, "fr"))))}
      ${cycleRowsHtml(fr)}
      ${d.notes ? row("Précisions du client", esc(d.notes)) : ""}
      ${row("Référence", `<code style="font-family:monospace;">${esc(d.ref)}</code>`)}
    </table>
  </td></tr>
  <tr><td style="padding:26px 40px 34px;text-align:center;">${button(`${d.siteUrl}/admin`, "Ouvrir le tableau de bord")}</td></tr>`;

  const text = [
    intro, "",
    ...(toCall ? [`${callTitle.toUpperCase()} : ${d.clientPhone}`, callNote, ""] : []),
    `Client : ${d.clientName}`, `Téléphone : ${d.clientPhone}`, `Courriel : ${d.clientEmail}`,
    `Adresse : ${d.address}, ${d.city} ${d.postalCode}`,
    `Formule : ${d.planName}`, `Rythme : ${slot}, ${S.fr.rhythm(d.everyWeeks)}`,
    `Première visite : ${formatDateTime(first, d.timezone, "fr")}`,
    `Série : ${S.fr.seriesValue(d.visits.length, dayOf(last, d.timezone, "fr"))}`,
    ...cycleRowsText(fr),
    d.notes ? `Précisions du client : ${d.notes}` : "",
    `Référence : ${d.ref}`, "", `${d.siteUrl}/admin`,
  ].filter(Boolean).join("\n");

  return {
    subject: `${byOwner ? "Abonnement entré" : "Nouvel abonnement"}${quiet ? ", client non averti" : ""} — ${d.clientName} · ${d.planName}${toCall ? ` · ${callTitle}` : ""}`,
    html: shell(inner, `${d.clientName} — ${d.planName}`, d.businessEmail),
    text,
  };
}

/**
 * Le rappel de la veille.
 *
 * Celui de la première visite d'un cycle dit ce qui se paie, et combien : le
 * client ne doit pas l'apprendre à la porte.
 */
export function visitReminder(d: VisitEmailData, today = false) {
  const t = S[d.locale];
  const when = formatDateTime(d.startsAt, d.timezone, d.locale);
  const total = formatMoney(d.totalCents, d.currency, d.locale);
  const shortWhen = today ? (d.locale === "en" ? "today" : "aujourd'hui") : (d.locale === "en" ? "tomorrow" : "demain");

  const inner = `
  <tr><td style="padding:36px 40px 8px;font-family:Helvetica,Arial,sans-serif;color:${INK};">
    ${opening(d.clientName, today ? t.reminderToday : t.reminderIntro, d.locale)}
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      ${row(t.when, `<strong style="font-size:16px;">${esc(when)}</strong>`)}
      ${row(t.plan, esc(d.planName))}
      ${row(t.visit, esc(t.visitValue(d.index, d.perCycle, d.cycle)))}
      ${row(t.duration, esc(minutesToText(d.minutesPerVisit, d.locale)))}
      ${row(t.where, esc(`${d.address}, ${d.city} ${d.postalCode}`))}
      ${d.paymentDue ? cycleRowsHtml(d) : ""}
    </table>
  </td></tr>
  ${d.paymentDue ? note(t.paymentNote(d.cycle, total)) : ""}
  ${note(arrivalLine(d))}
  <tr><td style="padding:28px 40px 34px;text-align:center;">${button(d.manageUrl, t.manage)}
    <p style="margin:14px 0 0;font-family:Helvetica,Arial,sans-serif;font-size:12px;line-height:1.7;color:${MUTED};">${esc(today ? t.tooLateNote : t.stillTime)}</p>
  </td></tr>`;

  const text = [
    T[d.locale].hi(d.clientName.split(" ")[0]), "", today ? t.reminderToday : t.reminderIntro, "",
    `${t.when}: ${when}`, `${t.plan}: ${d.planName}`,
    `${t.visit}: ${t.visitValue(d.index, d.perCycle, d.cycle)}`,
    `${t.where}: ${d.address}, ${d.city} ${d.postalCode}`,
    ...(d.paymentDue ? ["", ...cycleRowsText(d), t.paymentNote(d.cycle, total)] : []),
    "", arrivalLine(d), "", `${t.manage}: ${d.manageUrl}`, today ? t.tooLateNote : t.stillTime, "",
    `NIVEX · ${d.businessPhone} · ${d.businessEmail}`,
  ].join("\n");

  return { subject: t.reminderSubject(shortWhen), html: shell(inner, when, d.businessEmail, d.locale), text };
}

/** Ce que reçoit le client quand une visite est annulée ou déplacée. */
export function visitChanged(d: VisitEmailData, change: VisitChange) {
  const t = S[d.locale];
  const when = formatDateTime(d.startsAt, d.timezone, d.locale);
  let rows: string;
  let lines: string[];
  let intro: string;
  let subject: string;
  if (change.kind === "cancelled") {
    const repl = change.replacement ? formatDateTime(change.replacement, d.timezone, d.locale) : null;
    intro = `${t.cancelledIntro} ${repl ? t.replaced(repl) : t.notReplaced}`;
    subject = t.cancelledSubject(dayOf(d.startsAt, d.timezone, d.locale));
    rows = row(t.when, `<span style="text-decoration:line-through;">${esc(when)}</span>`)
      + (repl ? row(t.to, `<strong>${esc(repl)}</strong>`) : "");
    lines = [`${t.when}: ${when}`, ...(repl ? [`${t.to}: ${repl}`] : [])];
  } else {
    const from = formatDateTime(change.from, d.timezone, d.locale);
    intro = t.movedIntro;
    subject = t.movedSubject(dayOf(d.startsAt, d.timezone, d.locale));
    rows = row(t.from, `<span style="text-decoration:line-through;">${esc(from)}</span>`) + row(t.to, `<strong>${esc(when)}</strong>`);
    lines = [`${t.from}: ${from}`, `${t.to}: ${when}`];
  }

  const inner = `
  <tr><td style="padding:36px 40px 8px;font-family:Helvetica,Arial,sans-serif;color:${INK};">
    ${opening(d.clientName, intro, d.locale)}
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      ${row(t.plan, esc(d.planName))}
      ${rows}
    </table>
  </td></tr>
  <tr><td style="padding:28px 40px 34px;text-align:center;">${button(d.manageUrl, t.manage)}</td></tr>`;

  const text = [
    T[d.locale].hi(d.clientName.split(" ")[0]), "", intro, "",
    `${t.plan}: ${d.planName}`, ...lines, "", `${t.manage}: ${d.manageUrl}`, "",
    `NIVEX · ${d.businessPhone} · ${d.businessEmail}`,
  ].join("\n");

  return { subject, html: shell(inner, intro, d.businessEmail, d.locale), text };
}

/** L'artisan est prévenu de ce que le client a changé lui-même. */
export function ownerVisitChanged(d: VisitEmailData, change: VisitChange) {
  const when = formatDateTime(d.startsAt, d.timezone, "fr");
  const lines = change.kind === "cancelled"
    ? [
        `${d.clientName} a annulé sa visite du ${when} (visite ${d.index}/${d.perCycle} du cycle ${d.cycle}).`,
        change.replacement
          ? `Une visite de remplacement est posée en fin de série : ${formatDateTime(change.replacement, d.timezone, "fr")}.`
          : "Aucun créneau libre n'a été trouvé en fin de série : la visite est à replacer depuis l'onglet Abonnés.",
      ]
    : [
        `${d.clientName} a déplacé une visite.`,
        `Ancienne date : ${formatDateTime(change.from, d.timezone, "fr")}`,
        `Nouvelle date : ${when}`,
      ];

  const inner = `
  <tr><td style="padding:34px 40px 8px;font-family:Helvetica,Arial,sans-serif;color:${INK};">
    ${lines.map((l) => `<p style="margin:0 0 14px;font-size:15px;line-height:1.7;color:${MUTED};">${esc(l)}</p>`).join("")}
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      ${row("Formule", esc(d.planName))}
      ${row("Téléphone", esc(d.clientPhone))}
      ${row("Adresse", esc(`${d.address}, ${d.city} ${d.postalCode}`))}
    </table>
  </td></tr>
  <tr><td style="padding:26px 40px 34px;text-align:center;">${button(`${d.siteUrl}/admin`, "Ouvrir le tableau de bord")}</td></tr>`;

  return {
    subject: `${change.kind === "cancelled" ? "Visite annulée" : "Visite déplacée"} — ${d.clientName} · ${d.planName}`,
    html: shell(inner, lines[0], d.businessEmail),
    text: [...lines, "", `Formule : ${d.planName}`, `Téléphone : ${d.clientPhone}`, "", `${d.siteUrl}/admin`].join("\n"),
  };
}

/** Ce qui a changé dans l'horaire d'un abonné depuis son dernier courriel. */
export type ScheduleChange =
  | { kind: "moved"; from: Date; to: Date }
  | { kind: "cancelled"; from: Date }
  | { kind: "added"; to: Date };

/**
 * L'horaire à jour d'un abonné, d'un seul courriel : ce qui a changé depuis
 * son dernier message (déplacée, annulée, ajoutée), puis ses prochaines
 * visites, chacune avec son heure. C'est ce que part le bouton « Envoyer la
 * confirmation au client », quand l'artisan a fini ses changements.
 */
export function subscriptionUpdate(d: SubscriptionEmailData, changes: ScheduleChange[]) {
  const t = S[d.locale];
  const at = (x: Date) => formatDateTime(x, d.timezone, d.locale);
  const strike = (x: Date) => `<span style="text-decoration:line-through;color:${MUTED};">${esc(at(x))}</span>`;
  const next = d.visits.slice(0, 6);

  const changeRows = changes.map((c) => c.kind === "moved"
    ? row(t.movedLabel, `${strike(c.from)}<br><strong>${esc(at(c.to))}</strong>`)
    : c.kind === "cancelled"
      ? row(t.cancelledLabel, strike(c.from))
      : row(t.addedLabel, `<strong>${esc(at(c.to))}</strong>`)).join("");
  const changeLines = changes.map((c) => c.kind === "moved"
    ? `  · ${t.movedLabel}: ${at(c.from)} → ${at(c.to)}`
    : c.kind === "cancelled" ? `  · ${t.cancelledLabel}: ${at(c.from)}` : `  · ${t.addedLabel}: ${at(c.to)}`);

  const inner = `
  <tr><td style="padding:36px 40px 8px;font-family:Helvetica,Arial,sans-serif;color:${INK};">
    ${opening(d.clientName, t.updateIntro, d.locale)}
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      ${row(t.plan, esc(d.planName))}
    </table>
  </td></tr>
  ${changes.length > 0 ? `<tr><td style="padding:20px 40px 0;font-family:Helvetica,Arial,sans-serif;">
    <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:${GOLD};margin-bottom:4px;">${esc(t.changes)}</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${changeRows}</table>
  </td></tr>` : ""}
  ${next.length > 0 ? `<tr><td style="padding:24px 40px 0;font-family:Helvetica,Arial,sans-serif;">
    <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:${GOLD};margin-bottom:10px;">${esc(t.upcoming)}</div>
    <p style="margin:0;font-size:14px;line-height:1.9;color:${INK};">${next.map((x) => esc(at(x))).join("<br>")}</p>
  </td></tr>` : ""}
  ${note(arrivalLine(d))}
  <tr><td style="padding:28px 40px 34px;text-align:center;">${button(d.manageUrl, t.manage)}</td></tr>`;

  const text = [
    T[d.locale].hi(d.clientName.split(" ")[0]), "", t.updateIntro, "",
    `${t.plan}: ${d.planName}`,
    ...(changes.length > 0 ? ["", `${t.changes}:`, ...changeLines] : []),
    ...(next.length > 0 ? ["", `${t.upcoming}:`, ...next.map((x) => `  · ${at(x)}`)] : []),
    "", arrivalLine(d), "",
    `${t.manage}: ${d.manageUrl}`, "",
    `NIVEX · ${d.businessPhone} · ${d.businessEmail}`,
  ].join("\n");

  return { subject: t.updateSubject(d.ref), html: shell(inner, t.updateIntro, d.businessEmail, d.locale), text };
}

/** Ce que l'artisan lit quand il a changé un rendez-vous sans avertir le client. */
const QUIET_NOTE = "Le client n'a reçu ni courriel ni texto. Quand l'horaire est final, envoyez-le-lui d'un clic : « Envoyer la confirmation au client », dans l'onglet Abonnés ou Rendez-vous.";

/**
 * L'avis de l'artisan, à la boîte de la maison, quand il a changé un
 * rendez-vous en décochant « Avertir le client » : ce qu'il a fait, et
 * comment envoyer l'horaire final.
 */
export function ownerQuietChange(d: { clientName: string; what: string; lines: string[]; siteUrl: string; businessEmail: string }) {
  const lines = [...d.lines, QUIET_NOTE];
  const inner = `
  <tr><td style="padding:34px 40px 8px;font-family:Helvetica,Arial,sans-serif;color:${INK};">
    ${lines.map((l) => `<p style="margin:0 0 14px;font-size:15px;line-height:1.7;color:${MUTED};">${esc(l)}</p>`).join("")}
  </td></tr>
  <tr><td style="padding:20px 40px 34px;text-align:center;">${button(`${d.siteUrl}/admin`, "Ouvrir le tableau de bord")}</td></tr>`;
  return {
    subject: `Client non averti — ${d.clientName} · ${d.what}`,
    html: shell(inner, lines[0], d.businessEmail),
    text: [...lines, "", `${d.siteUrl}/admin`].join("\n"),
  };
}

/** La fin d'un abonnement, et les visites qu'elle retire. */
export function subscriptionEnded(d: SubscriptionEmailData, removed: Date[]) {
  const t = S[d.locale];
  const list = removed.map((v) => formatDateTime(v, d.timezone, d.locale));
  const inner = `
  <tr><td style="padding:36px 40px 30px;font-family:Helvetica,Arial,sans-serif;color:${INK};">
    ${opening(d.clientName, t.endedIntro, d.locale)}
    <p style="margin:0 0 24px;font-size:14px;line-height:1.9;color:${MUTED};text-decoration:line-through;">${list.map(esc).join("<br>")}</p>
    <p style="margin:0;font-size:14px;color:${MUTED};">${esc(t.endedBye)}</p>
  </td></tr>`;
  const text = [T[d.locale].hi(d.clientName.split(" ")[0]), "", t.endedIntro, ...list.map((x) => `  · ${x}`), "", t.endedBye].join("\n");
  return { subject: t.endedSubject, html: shell(inner, t.endedIntro, d.businessEmail, d.locale), text };
}

/**
 * Le courriel de l'artisan, une semaine avant la dernière visite d'une série.
 *
 * Après la première série : faut-il poser la seconde, au même tarif, ou
 * quelque chose change-t-il ? Après la seconde : les douze mois se terminent,
 * c'est le moment de proposer le renouvellement.
 */
export function seriesNotice(d: SubscriptionEmailData, o: { series: number; lastAt: Date; termEnds: boolean }) {
  const last = formatDateTime(o.lastAt, d.timezone, "fr");
  const lines = o.termEnds
    ? [
        `Les douze mois de l'abonnement de ${d.clientName} se terminent : sa dernière visite a lieu le ${last}.`,
        "C'est le moment de lui proposer le renouvellement. Le tarif garanti s'arrête avec cette visite.",
      ]
    : [
        `La série ${o.series} de l'abonnement de ${d.clientName} se termine : sa dernière visite a lieu le ${last}.`,
        "La réservation est-elle confirmée pour la série suivante, au même tarif, ou y a-t-il un changement ? Confirmez avec le client, puis posez la série depuis l'onglet Abonnés.",
      ];
  const inner = `
  <tr><td style="padding:34px 40px 8px;font-family:Helvetica,Arial,sans-serif;color:${INK};">
    ${lines.map((l) => `<p style="margin:0 0 14px;font-size:15px;line-height:1.7;color:${MUTED};">${esc(l)}</p>`).join("")}
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      ${row("Formule", esc(d.planName))}
      ${row("Rythme", esc(`${slotPhrase(d.visits[0] ?? o.lastAt, d.timezone, "fr")}, ${S.fr.rhythm(d.everyWeeks)}`))}
      ${row("Téléphone", `<a href="tel:${esc(d.clientPhone.replace(/[^\d+]/g, ""))}" style="color:${GOLD};text-decoration:none;">${esc(d.clientPhone)}</a>`)}
      ${row("Courriel", esc(d.clientEmail))}
      ${row("Référence", `<code style="font-family:monospace;">${esc(d.ref)}</code>`)}
    </table>
  </td></tr>
  <tr><td style="padding:26px 40px 34px;text-align:center;">${button(`${d.siteUrl}/admin`, "Ouvrir l'onglet Abonnés")}</td></tr>`;
  return {
    subject: o.termEnds
      ? `Fin des douze mois — ${d.clientName} · ${d.planName}`
      : `Fin de la série ${o.series} — ${d.clientName} · ${d.planName}`,
    html: shell(inner, lines[0], d.businessEmail),
    text: [...lines, "", `Formule : ${d.planName}`, `Téléphone : ${d.clientPhone}`, `Courriel : ${d.clientEmail}`, "", `${d.siteUrl}/admin`].join("\n"),
  };
}

/* ============================ NIVEX Pro en atelier ============================ */

/*
 * Les courriels des séances NIVEX Pro (1er décembre 2026) : au contact d'un
 * nettoyeur, pour les séances que l'artisan inscrit dans l'onglet
 * Entreprises (lib/pro-sessions.ts). Sobres, au gabarit de la maison : la
 * date, les heures, l'adresse de l'atelier et le tarif horaire. Une série
 * tient en un seul courriel, qui liste toutes ses dates.
 */

export type ProChange =
  | { kind: "added"; to: Date; toEnd: Date }
  | { kind: "moved"; from: Date; fromEnd: Date; to: Date; toEnd: Date }
  | { kind: "cancelled"; from: Date; fromEnd: Date };

export type ProEmailKind = "confirmed" | "updated" | "cancelled" | "reminder";

export type ProEmailData = {
  locale: "fr" | "en";
  business: string;
  contactName: string;
  address: string;
  currency: string;
  timezone: string;
  /* Les séances confirmées que le courriel annonce, dans l'ordre, chacune à son tarif. */
  sessions: { startsAt: Date; endsAt: Date; rateCents: number }[];
  /* Ce qui a changé depuis le dernier courriel du contact. */
  changes: ProChange[];
  /* Le tarif de la fiche, pour un courriel qui n'annonce plus aucune séance. */
  rateCents: number;
  businessPhone: string;
  businessEmail: string;
};

const P = {
  fr: {
    confirmedOne: (day: string) => `NIVEX Pro · Séance confirmée le ${day}`,
    confirmedMany: (n: number) => `NIVEX Pro · ${n} séances confirmées`,
    updated: "NIVEX Pro · Horaire mis à jour",
    cancelledOne: (day: string) => `NIVEX Pro · Séance du ${day} annulée`,
    cancelledMany: "NIVEX Pro · Séances annulées",
    reminder: (today: boolean) => `Rappel : votre séance NIVEX Pro ${today ? "aujourd'hui" : "demain"}`,
    introConfirmedOne: "Votre séance NIVEX Pro est confirmée. En voici le détail.",
    introConfirmedMany: "Vos séances NIVEX Pro sont confirmées. En voici le détail, avec toutes les dates.",
    introUpdated: "L'horaire de vos séances NIVEX Pro a changé. Voici ce qui change, puis l'horaire à jour.",
    introCancelledOne: "Cette séance NIVEX Pro est annulée.",
    introCancelledMany: "Ces séances NIVEX Pro sont annulées.",
    introReminder: (today: boolean) => today
      ? "Un mot pour vous rappeler la séance d'aujourd'hui."
      : "Un mot pour vous rappeler la séance de demain.",
    workshop: "Atelier", address: "Adresse", rate: "Tarif horaire",
    session: "Séance", sessions: "Séances", changes: "Ce qui change",
    moved: "Déplacée", cancelled: "Annulée", added: "Ajoutée",
    perHour: (m: string) => `${m} de l'heure`,
    contact: (phone: string) => `Pour toute question ou modification, répondez à ce courriel ou appelez au ${phone}.`,
  },
  en: {
    confirmedOne: (day: string) => `NIVEX Pro · Session confirmed on ${day}`,
    confirmedMany: (n: number) => `NIVEX Pro · ${n} sessions confirmed`,
    updated: "NIVEX Pro · Schedule updated",
    cancelledOne: (day: string) => `NIVEX Pro · Session on ${day} cancelled`,
    cancelledMany: "NIVEX Pro · Sessions cancelled",
    reminder: (today: boolean) => `Reminder: your NIVEX Pro session ${today ? "today" : "tomorrow"}`,
    introConfirmedOne: "Your NIVEX Pro session is confirmed. Here are the details.",
    introConfirmedMany: "Your NIVEX Pro sessions are confirmed. Here are the details, with every date.",
    introUpdated: "The schedule of your NIVEX Pro sessions has changed. Here is what changes, then the updated schedule.",
    introCancelledOne: "This NIVEX Pro session is cancelled.",
    introCancelledMany: "These NIVEX Pro sessions are cancelled.",
    introReminder: (today: boolean) => today
      ? "A short note to remind you of today's session."
      : "A short note to remind you of tomorrow's session.",
    workshop: "Workshop", address: "Address", rate: "Hourly rate",
    session: "Session", sessions: "Sessions", changes: "What changes",
    moved: "Moved", cancelled: "Cancelled", added: "Added",
    perHour: (m: string) => `${m} per hour`,
    contact: (phone: string) => `For any question or change, reply to this email or call ${phone}.`,
  },
} as const;

/** « 18 h 15 », « 18 h » ; « 6:15 p.m. » — à l'heure de l'atelier. */
function clock(d: Date, tz: string, locale: "fr" | "en"): string {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: tz, hour: "numeric", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(d).map((x) => [x.type, x.value]));
  const h = Number(p.hour), m = Number(p.minute);
  const mm = String(m).padStart(2, "0");
  if (locale === "fr") return m ? `${h}\u00a0h\u00a0${mm}` : `${h}\u00a0h`;
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${mm}\u00a0${h < 12 ? "a.m." : "p.m."}`;
}

/** « mardi 8 décembre » / « Tuesday, December 8 ». */
function proDay(d: Date, tz: string, locale: "fr" | "en"): string {
  return new Intl.DateTimeFormat(locale === "en" ? "en-CA" : "fr-CA", {
    timeZone: tz, weekday: "long", day: "numeric", month: "long",
  }).format(d);
}

/** « mardi 8 décembre 2026, 18 h 15 – 22 h 15 ». */
export function proSpan(start: Date, end: Date, tz: string, locale: "fr" | "en"): string {
  const date = new Intl.DateTimeFormat(locale === "en" ? "en-CA" : "fr-CA", {
    timeZone: tz, weekday: "long", day: "numeric", month: "long", year: "numeric",
  }).format(start);
  return `${date}, ${clock(start, tz, locale)} – ${clock(end, tz, locale)}`;
}

/**
 * Le courriel d'une ou de plusieurs séances NIVEX Pro : confirmation, horaire
 * mis à jour, annulation ou rappel. Le tarif se dit une fois quand toutes les
 * séances le partagent, sinon sur chaque ligne.
 */
export function proSessionEmail(d: ProEmailData, kind: ProEmailKind, today = false) {
  const t = P[d.locale];
  const money = (c: number) => t.perHour(formatMoney(c, d.currency, d.locale));
  const span = (a: Date, b: Date) => proSpan(a, b, d.timezone, d.locale);
  const rates = new Set(d.sessions.map((s) => s.rateCents));
  const oneRate = rates.size <= 1;
  const rate = d.sessions[0]?.rateCents ?? d.rateCents;
  const line = (s: ProEmailData["sessions"][number]) => span(s.startsAt, s.endsAt) + (oneRate ? "" : ` · ${money(s.rateCents)}`);
  const first = d.sessions[0]?.startsAt ?? (d.changes[0] && "from" in d.changes[0] ? d.changes[0].from : new Date());

  const cancelledOnly = d.changes.filter((c) => c.kind === "cancelled");
  let subject: string, intro: string;
  switch (kind) {
    case "confirmed":
      subject = d.sessions.length > 1 ? t.confirmedMany(d.sessions.length) : t.confirmedOne(proDay(first, d.timezone, d.locale));
      intro = d.sessions.length > 1 ? t.introConfirmedMany : t.introConfirmedOne;
      break;
    case "updated":
      subject = t.updated;
      intro = t.introUpdated;
      break;
    case "cancelled":
      subject = cancelledOnly.length > 1 ? t.cancelledMany : t.cancelledOne(proDay(first, d.timezone, d.locale));
      intro = cancelledOnly.length > 1 ? t.introCancelledMany : t.introCancelledOne;
      break;
    case "reminder":
      subject = t.reminder(today);
      intro = t.introReminder(today);
      break;
  }

  const strike = (s: string) => `<span style="text-decoration:line-through;color:${MUTED};">${esc(s)}</span>`;
  const showChanges = kind === "updated" || kind === "cancelled";
  const changeRows = d.changes.map((c) => c.kind === "moved"
    ? row(t.moved, `${strike(span(c.from, c.fromEnd))}<br><strong>${esc(span(c.to, c.toEnd))}</strong>`)
    : c.kind === "cancelled"
      ? row(t.cancelled, strike(span(c.from, c.fromEnd)))
      : row(t.added, `<strong>${esc(span(c.to, c.toEnd))}</strong>`)).join("");
  const changeLines = d.changes.map((c) => c.kind === "moved"
    ? `  · ${t.moved} : ${span(c.from, c.fromEnd)} → ${span(c.to, c.toEnd)}`
    : c.kind === "cancelled" ? `  · ${t.cancelled} : ${span(c.from, c.fromEnd)}` : `  · ${t.added} : ${span(c.to, c.toEnd)}`)
    .map((l) => (d.locale === "en" ? l.replace(" : ", ": ") : l));
  const label = d.sessions.length > 1 ? t.sessions : t.session;
  const colon = d.locale === "en" ? ":" : "\u00a0:";
  const contact = t.contact(d.businessPhone);

  const inner = `
  <tr><td style="padding:36px 40px 8px;font-family:Helvetica,Arial,sans-serif;color:${INK};">
    ${opening(d.contactName, intro, d.locale)}
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      ${row(t.workshop, `<strong>${esc(d.business)}</strong>`)}
      ${row(t.address, esc(d.address))}
      ${oneRate ? row(t.rate, esc(money(rate))) : ""}
      ${d.sessions.length > 0 && !showChanges ? row(label, d.sessions.map((s) => esc(line(s))).join("<br>")) : ""}
    </table>
  </td></tr>
  ${showChanges && d.changes.length > 0 ? `<tr><td style="padding:20px 40px 0;font-family:Helvetica,Arial,sans-serif;">
    <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:${GOLD};margin-bottom:4px;">${esc(t.changes)}</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${changeRows}</table>
  </td></tr>` : ""}
  ${showChanges && d.sessions.length > 0 ? `<tr><td style="padding:24px 40px 0;font-family:Helvetica,Arial,sans-serif;">
    <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:${GOLD};margin-bottom:10px;">${esc(label)}</div>
    <p style="margin:0;font-size:14px;line-height:1.9;color:${INK};">${d.sessions.map((s) => esc(line(s))).join("<br>")}</p>
  </td></tr>` : ""}
  ${note(contact)}
  <tr><td style="padding:0 40px 30px;"></td></tr>`;

  const text = [
    T[d.locale].hi(d.contactName.split(" ")[0]), "", intro, "",
    `${t.workshop}${colon} ${d.business}`,
    `${t.address}${colon} ${d.address}`,
    ...(oneRate ? [`${t.rate}${colon} ${money(rate)}`] : []),
    ...(showChanges && d.changes.length > 0 ? ["", `${t.changes}${colon}`, ...changeLines] : []),
    ...(d.sessions.length > 0 ? ["", `${label}${colon}`, ...d.sessions.map((s) => `  · ${line(s)}`)] : []),
    "", contact, "",
    `NIVEX · ${d.businessPhone} · ${d.businessEmail}`,
  ].join("\n");

  return { subject, html: shell(inner, intro, d.businessEmail, d.locale), text };
}

/* ============================ Factures ============================ */

const INV = {
  fr: {
    subject: (n: string) => `Facture NIVEX ${n}`,
    body: (about: string) => `Vous trouverez ci-joint votre facture pour ${about}.`,
    thanks: "Merci de votre confiance.",
    sign: "L'équipe NIVEX",
  },
  en: {
    subject: (n: string) => `NIVEX Invoice ${n}`,
    body: (about: string) => `Please find attached your invoice for ${about}.`,
    thanks: "Thank you for your trust.",
    sign: "The NIVEX team",
  },
} as const;

/**
 * Le courriel d'une facture (1er décembre 2026) : court et sobre, la facture
 * en PDF jointe. Le texte est celui de l'artisan, mot pour mot.
 */
export function invoiceEmail(d: { locale: "fr" | "en"; number: string; firstName: string; about: string }) {
  const t = INV[d.locale];
  const body = d.about ? t.body(d.about) : t.body(d.locale === "en" ? "your session" : "votre séance");
  const inner = `
  <tr><td style="padding:36px 40px 30px;font-family:Helvetica,Arial,sans-serif;color:${INK};">
    <p style="margin:0 0 14px;font-size:16px;">${esc(T[d.locale].hi(d.firstName))}</p>
    <p style="margin:0 0 14px;font-size:15px;line-height:1.75;color:${MUTED};">${esc(body)}</p>
    <p style="margin:0 0 22px;font-size:15px;line-height:1.75;color:${MUTED};">${esc(t.thanks)}</p>
    <p style="margin:0;font-size:15px;color:${INK};">${esc(t.sign)}</p>
  </td></tr>`;
  const text = [T[d.locale].hi(d.firstName), "", body, "", t.thanks, "", t.sign].join("\n");
  return { subject: t.subject(d.number), html: shell(inner, body, CONTACT_EMAIL, d.locale), text };
}

const PAID = {
  fr: {
    subject: (n: string) => `Paiement reçu · Facture NIVEX ${n}`,
    body: (n: string) => `Nous avons bien reçu votre paiement pour la facture ${n}. Vous trouverez ci-joint la facture acquittée.`,
    amount: "Montant reçu", method: "Moyen de paiement", date: "Date de réception", invoice: "Facture",
  },
  en: {
    subject: (n: string) => `Payment received · NIVEX Invoice ${n}`,
    body: (n: string) => `We have received your payment for invoice ${n}. Please find attached the paid invoice.`,
    amount: "Amount received", method: "Payment method", date: "Date received", invoice: "Invoice",
  },
} as const;

/**
 * La confirmation de paiement (2 décembre 2026, demande de l'artisan) : le
 * montant reçu, le moyen et la date de réception, la facture acquittée
 * jointe. Court et sobre, comme le courriel de la facture.
 */
export function paymentReceiptEmail(d: {
  locale: "fr" | "en"; number: string; firstName: string; amount: string; method: string | null; date: string;
}) {
  const t = PAID[d.locale];
  const th = INV[d.locale];
  const colon = d.locale === "en" ? ":" : " :";
  const body = t.body(d.number);
  const rows = [
    row(t.amount, `<strong>${esc(d.amount)}</strong>`),
    ...(d.method ? [row(t.method, esc(d.method))] : []),
    row(t.date, esc(d.date)),
    row(t.invoice, esc(d.number)),
  ].join("");
  const inner = `
  <tr><td style="padding:36px 40px 30px;font-family:Helvetica,Arial,sans-serif;color:${INK};">
    <p style="margin:0 0 14px;font-size:16px;">${esc(T[d.locale].hi(d.firstName))}</p>
    <p style="margin:0 0 22px;font-size:15px;line-height:1.75;color:${MUTED};">${esc(body)}</p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows}</table>
    <p style="margin:24px 0 22px;font-size:15px;line-height:1.75;color:${MUTED};">${esc(th.thanks)}</p>
    <p style="margin:0;font-size:15px;color:${INK};">${esc(th.sign)}</p>
  </td></tr>`;
  const text = [
    T[d.locale].hi(d.firstName), "", body, "",
    `${t.amount}${colon} ${d.amount}`,
    ...(d.method ? [`${t.method}${colon} ${d.method}`] : []),
    `${t.date}${colon} ${d.date}`,
    `${t.invoice}${colon} ${d.number}`,
    "", th.thanks, "", th.sign,
  ].join("\n");
  return { subject: t.subject(d.number), html: shell(inner, body, CONTACT_EMAIL, d.locale), text };
}

/* ============================ Collecte et livraison ============================ */

/*
 * La collecte et livraison (6 décembre 2026). Tous ses courriels parlent au
 * nom de la maison, « nous », et sont signés « L'équipe NIVEX ». Les dates
 * arrivent déjà écrites (`slotText`, lib/pickup-shared.ts) : ce module ne
 * dépend pas du calendrier des collectes.
 */

export type PickupEmailKind = "confirmed" | "reminder" | "ready" | "delivery_moved" | "cancelled";

export type PickupEmailData = {
  locale: "fr" | "en";
  name: string;
  ref: string;
  /** « vendredi 11 décembre, entre 17 h 30 et 21 h 30 ». */
  pickupText: string;
  deliveryText: string;
  /** L'ancienne livraison, pour un changement. */
  previousDeliveryText?: string | null;
  address: string;
  dropoff: string;
  wash: boolean;
  hanger: boolean;
  perfume: boolean;
  starch: boolean;
  /** Les lignes de l'estimation (pièces, options, frais), déjà écrites. */
  lines: { label: string; qty: number; amount: string }[];
  total: string;
  today?: boolean;
};

const PK = {
  fr: {
    subject: {
      confirmed: (ref: string) => `Votre collecte NIVEX est confirmée · ${ref}`,
      reminder: (today: boolean) => (today ? "Nous passons aujourd'hui récupérer vos vêtements" : "Nous passons demain récupérer vos vêtements"),
      ready: "Vos vêtements sont prêts",
      delivery_moved: "Nouvelle date de livraison de vos vêtements",
      cancelled: "Votre collecte NIVEX est annulée",
    },
    intro: {
      confirmed: (p: string) => `Merci, nous passerons récupérer vos vêtements le ${p}.`,
      reminder: (p: string, today: boolean) => `Nous passons ${today ? "aujourd'hui" : "demain"} récupérer vos vêtements ${p.replace(/^.*?(entre|between)/, "$1")}.`,
      ready: (d: string) => `Vos vêtements sont prêts. Nous vous les livrons le ${d}.`,
      delivery_moved: (d: string) => `La livraison de vos vêtements est maintenant prévue le ${d}.`,
      cancelled: (p: string) => `Votre collecte du ${p} est annulée. Aucun montant ne vous sera facturé.`,
    },
    pickup: "Collecte", delivery: "Livraison prévue", previous: "Livraison d'abord prévue", address: "Adresse",
    dropoff: "Lieu de dépôt", options: "Options", ref: "Référence", estimate: "Estimation", total: "Total estimé",
    wash: "Avec nettoyage", noWash: "Repassage seulement", hanger: "Sur cintre, sous housse", folded: "Plié sur carton",
    perfume: "Parfum", starch: "Col légèrement amidonné",
    finalNote: "Le montant final est calculé sur les pièces réellement reçues. Il se règle à la livraison, par Interac ou en argent comptant.",
    prepare: "Pour la collecte",
    steps: [
      "Mettez vos vêtements dans un sac fermé.",
      "Videz les poches : nous ne répondons pas des objets qui y restent.",
      "Nous ne prenons pas les vêtements humides, le cuir, le suède, la fourrure ni les robes de mariée ; sans l'option nettoyage, ni les complets, les robes de soirée ou les pièces marquées « nettoyage à sec seulement ».",
    ],
    clean: "Sans l'option nettoyage, vos vêtements doivent être propres et secs : nous ne repassons pas un vêtement sale.",
    fold: "Vos vêtements sont pliés sur carton : une petite marque au pli est normale et disparaît une fois la pièce suspendue.",
    contact: (phone: string) => `Une question, un changement ? Écrivez-nous ou appelez-nous au ${phone}.`,
    sign: "L'équipe NIVEX",
  },
  en: {
    subject: {
      confirmed: (ref: string) => `Your NIVEX pickup is confirmed · ${ref}`,
      reminder: (today: boolean) => (today ? "We pick up your clothes today" : "We pick up your clothes tomorrow"),
      ready: "Your clothes are ready",
      delivery_moved: "New delivery date for your clothes",
      cancelled: "Your NIVEX pickup is cancelled",
    },
    intro: {
      confirmed: (p: string) => `Thank you. We will pick up your clothes on ${p}.`,
      reminder: (p: string, today: boolean) => `We pick up your clothes ${today ? "today" : "tomorrow"} ${p.replace(/^.*?(entre|between)/, "$1")}.`,
      ready: (d: string) => `Your clothes are ready. We will deliver them on ${d}.`,
      delivery_moved: (d: string) => `Your clothes will now be delivered on ${d}.`,
      cancelled: (p: string) => `Your pickup on ${p} is cancelled. Nothing will be charged.`,
    },
    pickup: "Pickup", delivery: "Planned delivery", previous: "First planned delivery", address: "Address",
    dropoff: "Drop-off place", options: "Options", ref: "Reference", estimate: "Estimate", total: "Estimated total",
    wash: "With cleaning", noWash: "Pressing only", hanger: "On hanger, under cover", folded: "Folded on card",
    perfume: "Fragrance", starch: "Light collar starch",
    finalNote: "The final amount is based on the pieces actually received. It is paid on delivery, by Interac or in cash.",
    prepare: "For the pickup",
    steps: [
      "Put your clothes in a closed bag.",
      "Empty the pockets: we are not responsible for items left in them.",
      "We do not take damp clothes, leather, suede, fur or wedding dresses; without the cleaning option, no suits, evening dresses or pieces marked \"dry clean only\".",
    ],
    clean: "Without the cleaning option, your clothes must be clean and dry: we do not press dirty clothes.",
    fold: "Your clothes are folded on card: a light mark at the fold is normal and disappears once the piece is hung.",
    contact: (phone: string) => `A question or a change? Write to us or call us at ${phone}.`,
    sign: "The NIVEX team",
  },
} as const;

export function pickupEmail(d: PickupEmailData, kind: PickupEmailKind) {
  const t = PK[d.locale];
  const today = Boolean(d.today);
  const subject = kind === "confirmed" ? t.subject.confirmed(d.ref)
    : kind === "reminder" ? t.subject.reminder(today) : t.subject[kind];
  const intro = kind === "confirmed" ? t.intro.confirmed(d.pickupText)
    : kind === "reminder" ? t.intro.reminder(d.pickupText, today)
      : kind === "cancelled" ? t.intro.cancelled(d.pickupText)
        : t.intro[kind](d.deliveryText);
  const colon = d.locale === "en" ? ":" : " :";
  const options = [
    d.wash ? t.wash : t.noWash,
    d.hanger ? t.hanger : t.folded,
    ...(d.perfume ? [t.perfume] : []),
    ...(d.starch ? [t.starch] : []),
  ].join(" · ");
  const withOrder = kind !== "cancelled";
  const withPrep = kind === "confirmed" || kind === "reminder";
  const steps = [...t.steps, ...(d.wash ? [] : [t.clean])];
  const showFold = kind === "confirmed" || kind === "ready";

  const inner = `
  <tr><td style="padding:36px 40px 8px;font-family:Helvetica,Arial,sans-serif;color:${INK};">
    ${opening(d.name, intro, d.locale)}
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      ${kind !== "ready" && kind !== "delivery_moved" ? row(t.pickup, `<strong>${esc(d.pickupText)}</strong>`) : ""}
      ${kind !== "cancelled" ? row(t.delivery, `<strong>${esc(d.deliveryText)}</strong>`) : ""}
      ${kind === "delivery_moved" && d.previousDeliveryText
        ? row(t.previous, `<span style="text-decoration:line-through;color:${MUTED};">${esc(d.previousDeliveryText)}</span>`) : ""}
      ${row(t.address, esc(d.address))}
      ${withOrder ? row(t.dropoff, esc(d.dropoff)) : ""}
      ${withOrder ? row(t.options, esc(options)) : ""}
      ${row(t.ref, esc(d.ref))}
    </table>
  </td></tr>
  ${withOrder && d.lines.length > 0 ? `<tr><td style="padding:20px 40px 0;font-family:Helvetica,Arial,sans-serif;">
    <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:${GOLD};margin-bottom:4px;">${esc(t.estimate)}</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      ${d.lines.map((l) => row(`${l.label}${l.qty > 1 ? ` × ${l.qty}` : ""}`, esc(l.amount))).join("")}
      ${row(t.total, `<strong>${esc(d.total)}</strong>`)}
    </table>
  </td></tr>
  ${note(t.finalNote)}` : ""}
  ${withPrep ? `<tr><td style="padding:24px 40px 0;font-family:Helvetica,Arial,sans-serif;">
    <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:${GOLD};margin-bottom:10px;">${esc(t.prepare)}</div>
    <ul style="margin:0;padding-left:18px;font-size:14px;line-height:1.8;color:${INK};">${steps.map((s) => `<li>${esc(s)}</li>`).join("")}</ul>
  </td></tr>` : ""}
  ${showFold ? note(t.fold) : ""}
  ${note(t.contact(PHONE))}
  <tr><td style="padding:22px 40px 30px;font-family:Helvetica,Arial,sans-serif;font-size:14px;color:${INK};">${esc(t.sign)}</td></tr>`;

  const text = [
    T[d.locale].hi(d.name.split(" ")[0]), "", intro, "",
    ...(kind !== "ready" && kind !== "delivery_moved" ? [`${t.pickup}${colon} ${d.pickupText}`] : []),
    ...(kind !== "cancelled" ? [`${t.delivery}${colon} ${d.deliveryText}`] : []),
    ...(kind === "delivery_moved" && d.previousDeliveryText ? [`${t.previous}${colon} ${d.previousDeliveryText}`] : []),
    `${t.address}${colon} ${d.address}`,
    ...(withOrder ? [`${t.dropoff}${colon} ${d.dropoff}`, `${t.options}${colon} ${options}`] : []),
    `${t.ref}${colon} ${d.ref}`,
    ...(withOrder && d.lines.length > 0
      ? ["", `${t.estimate}${colon}`, ...d.lines.map((l) => `  · ${l.label}${l.qty > 1 ? ` × ${l.qty}` : ""} : ${l.amount}`.replace(" : ", d.locale === "en" ? ": " : " : ")),
        `${t.total}${colon} ${d.total}`, "", t.finalNote]
      : []),
    ...(withPrep ? ["", `${t.prepare}${colon}`, ...steps.map((s) => `  · ${s}`)] : []),
    ...(showFold ? ["", t.fold] : []),
    "", t.contact(PHONE), "", t.sign,
  ].join("\n");

  return { subject, html: shell(inner, intro, CONTACT_EMAIL, d.locale), text };
}

/** L'avis de l'artisan : une nouvelle collecte, en français. */
export function pickupOwnerNotification(d: PickupEmailData & { phone: string; email: string; comment: string | null; partnerCode: string | null; pieces: number }) {
  const tel = d.phone.replace(/[^\d+]/g, "");
  const options = [d.wash ? "Avec nettoyage" : "Repassage seulement", d.hanger ? "Sur cintre" : "Plié",
    ...(d.perfume ? ["Parfum"] : []), ...(d.starch ? ["Col amidonné"] : [])].join(" · ");
  const inner = `
  <tr><td style="padding:34px 40px 10px;font-family:Helvetica,Arial,sans-serif;color:${INK};">
    <p style="margin:0 0 22px;font-size:15px;line-height:1.7;color:${MUTED};">Nouvelle collecte réservée sur le site.</p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      ${row("Client", `<strong>${esc(d.name)}</strong>`)}
      ${row("Collecte", `<strong>${esc(d.pickupText)}</strong>`)}
      ${row("Livraison prévue", esc(d.deliveryText))}
      ${row("Adresse", esc(d.address))}
      ${row("Dépôt", esc(d.dropoff))}
      ${row("Téléphone", `<a href="tel:${esc(tel)}" style="color:${GOLD};text-decoration:none;">${esc(d.phone)}</a>`)}
      ${row("Courriel", `<a href="mailto:${esc(d.email)}" style="color:${GOLD};text-decoration:none;">${esc(d.email)}</a>`)}
      ${row("Options", esc(options))}
      ${row("Pièces annoncées", String(d.pieces))}
      ${d.lines.map((l) => row(`${l.label}${l.qty > 1 ? ` × ${l.qty}` : ""}`, esc(l.amount))).join("")}
      ${row("Total estimé", `<strong>${esc(d.total)}</strong>`)}
      ${d.partnerCode ? row("Code partenaire", esc(d.partnerCode)) : ""}
      ${d.comment ? row("Commentaire", esc(d.comment)) : ""}
      ${row("Référence", esc(d.ref))}
      ${row("Langue", d.locale === "en" ? "Anglais" : "Français")}
    </table>
  </td></tr>
  <tr><td style="padding:24px 40px 34px;"></td></tr>`;
  const text = [
    "Nouvelle collecte réservée sur le site.", "",
    `Client : ${d.name}`, `Collecte : ${d.pickupText}`, `Livraison prévue : ${d.deliveryText}`,
    `Adresse : ${d.address}`, `Dépôt : ${d.dropoff}`, `Téléphone : ${d.phone}`, `Courriel : ${d.email}`,
    `Options : ${options}`, `Pièces annoncées : ${d.pieces}`,
    ...d.lines.map((l) => `  · ${l.label}${l.qty > 1 ? ` × ${l.qty}` : ""} : ${l.amount}`),
    `Total estimé : ${d.total}`,
    ...(d.partnerCode ? [`Code partenaire : ${d.partnerCode}`] : []),
    ...(d.comment ? [`Commentaire : ${d.comment}`] : []),
    `Référence : ${d.ref}`,
  ].join("\n");
  return { subject: `Nouvelle collecte · ${d.name} · ${d.pickupText}`, html: shell(inner, d.pickupText), text };
}

/* ============================ Abonnements collecte ============================ */

/*
 * Les abonnements collecte (7 décembre 2026) : la confirmation, le rappel de
 * la veille d'un passage, un passage annulé, la fin de l'abonnement. Au nom
 * de la maison, signés « L'équipe NIVEX ». Les dates arrivent déjà écrites.
 */

export type PickupPlanEmailKind = "confirmed" | "reminder" | "cancelled" | "ended";

export type PickupPlanEmailData = {
  locale: "fr" | "en";
  name: string;
  ref: string;
  plan: string;
  /** « chaque lundi, entre 17 h 30 et 21 h 30 ». */
  rhythm: string;
  /** Le premier passage, ou le passage dont il est question. */
  passageText: string;
  /** Le premier passage ne fait que ramasser. */
  firstPassage: boolean;
  address: string;
  dropoff: string;
  options: string;
  lines: { label: string; qty: number; amount: string }[];
  total: string;
  /** Au rappel : le paiement du mois se fait à ce passage. */
  payNow?: boolean;
  today?: boolean;
};

const PP = {
  fr: {
    subject: {
      confirmed: (ref: string) => `Votre abonnement collecte NIVEX est confirmé · ${ref}`,
      reminder: (today: boolean) => (today ? "Nous passons aujourd'hui" : "Nous passons demain"),
      cancelled: "Un passage de votre abonnement collecte est annulé",
      ended: "Votre abonnement collecte NIVEX prend fin",
    },
    intro: {
      confirmed: (plan: string, p: string) => `Merci, votre abonnement ${plan} est confirmé. Premier passage le ${p}.`,
      reminder: (p: string, today: boolean, first: boolean) => first
        ? `Nous passons ${today ? "aujourd'hui" : "demain"} récupérer vos vêtements ${p.replace(/^.*?(entre|between)/, "$1")}.`
        : `Nous passons ${today ? "aujourd'hui" : "demain"} ${p.replace(/^.*?(entre|between)/, "$1")} : nous vous rapportons vos vêtements repassés et prenons les nouveaux.`,
      cancelled: (p: string) => `Le passage du ${p} est annulé. Il ne compte pas dans votre mois : le mois se prolonge d'autant.`,
      ended: (plan: string) => `Votre abonnement ${plan} prend fin. Les passages à venir sont annulés ; les vêtements déjà ramassés vous sont rapportés.`,
    },
    plan: "Formule", rhythm: "Passages", first: "Premier passage", passage: "Passage", address: "Adresse",
    dropoff: "Lieu de dépôt", options: "Options", ref: "Référence", month: "Chaque mois (4 semaines)", total: "Total du mois",
    how: "À chaque passage, nous vous rapportons les vêtements de la fois précédente et prenons les nouveaux. Le premier passage ne fait que ramasser.",
    pay: "Le mois se règle au premier passage de chaque mois, par Interac ou en argent comptant.",
    payNow: "Le mois se règle à ce passage, par Interac ou en argent comptant.",
    prepare: "Pour chaque passage",
    steps: [
      "Mettez vos vêtements dans un sac fermé, les poches vidées.",
      "Nous ne prenons pas les vêtements humides, le cuir, le suède, la fourrure, les complets, les robes de soirée ou de mariée, ni les pièces marquées « nettoyage à sec seulement ».",
    ],
    clean: "Sans l'option lavage, vos vêtements doivent être propres et secs : nous ne repassons pas un vêtement sale.",
    contact: (phone: string) => `Un passage à déplacer, une question ? Écrivez-nous ou appelez-nous au ${phone}.`,
    sign: "L'équipe NIVEX",
  },
  en: {
    subject: {
      confirmed: (ref: string) => `Your NIVEX pickup subscription is confirmed · ${ref}`,
      reminder: (today: boolean) => (today ? "We come by today" : "We come by tomorrow"),
      cancelled: "A pickup in your subscription is cancelled",
      ended: "Your NIVEX pickup subscription is ending",
    },
    intro: {
      confirmed: (plan: string, p: string) => `Thank you, your ${plan} subscription is confirmed. First pickup on ${p}.`,
      reminder: (p: string, today: boolean, first: boolean) => first
        ? `We pick up your clothes ${today ? "today" : "tomorrow"} ${p.replace(/^.*?(entre|between)/, "$1")}.`
        : `We come by ${today ? "today" : "tomorrow"} ${p.replace(/^.*?(entre|between)/, "$1")}: we bring back your pressed clothes and take the new ones.`,
      cancelled: (p: string) => `The pickup on ${p} is cancelled. It does not count in your month: the month is extended accordingly.`,
      ended: (plan: string) => `Your ${plan} subscription is ending. Upcoming pickups are cancelled; clothes already picked up will be brought back to you.`,
    },
    plan: "Plan", rhythm: "Pickups", first: "First pickup", passage: "Pickup", address: "Address",
    dropoff: "Drop-off place", options: "Options", ref: "Reference", month: "Each month (4 weeks)", total: "Monthly total",
    how: "At each pickup, we bring back last time's clothes and take the new ones. The first pickup only picks up.",
    pay: "Each month is paid at its first pickup, by Interac or in cash.",
    payNow: "This month is paid at this pickup, by Interac or in cash.",
    prepare: "For each pickup",
    steps: [
      "Put your clothes in a closed bag, pockets emptied.",
      "We do not take damp clothes, leather, suede, fur, suits, evening or wedding dresses, or pieces marked \"dry clean only\".",
    ],
    clean: "Without the washing option, your clothes must be clean and dry: we do not press dirty clothes.",
    contact: (phone: string) => `A pickup to move, a question? Write to us or call us at ${phone}.`,
    sign: "The NIVEX team",
  },
} as const;

export function pickupPlanEmail(d: PickupPlanEmailData, kind: PickupPlanEmailKind) {
  const t = PP[d.locale];
  const today = Boolean(d.today);
  const subject = kind === "confirmed" ? t.subject.confirmed(d.ref)
    : kind === "reminder" ? t.subject.reminder(today) : t.subject[kind];
  const intro = kind === "confirmed" ? t.intro.confirmed(d.plan, d.passageText)
    : kind === "reminder" ? t.intro.reminder(d.passageText, today, d.firstPassage)
      : kind === "cancelled" ? t.intro.cancelled(d.passageText) : t.intro.ended(d.plan);
  const colon = d.locale === "en" ? ":" : " :";
  const full = kind === "confirmed";
  const withPrep = kind === "confirmed" || kind === "reminder";
  const steps = [...t.steps, ...(d.options.includes(d.locale === "en" ? "With washing" : "Avec lavage") ? [] : [t.clean])];
  const payLine = kind === "reminder" ? (d.payNow ? t.payNow : null) : full ? t.pay : null;

  const inner = `
  <tr><td style="padding:36px 40px 8px;font-family:Helvetica,Arial,sans-serif;color:${INK};">
    ${opening(d.name, intro, d.locale)}
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      ${row(t.plan, `<strong>${esc(d.plan)}</strong>`)}
      ${kind !== "ended" ? row(full ? t.first : t.passage, `<strong>${esc(d.passageText)}</strong>`) : ""}
      ${full || kind === "reminder" ? row(t.rhythm, esc(d.rhythm)) : ""}
      ${row(t.address, esc(d.address))}
      ${full ? row(t.dropoff, esc(d.dropoff)) : ""}
      ${full ? row(t.options, esc(d.options)) : ""}
      ${row(t.ref, esc(d.ref))}
    </table>
  </td></tr>
  ${full ? `<tr><td style="padding:20px 40px 0;font-family:Helvetica,Arial,sans-serif;">
    <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:${GOLD};margin-bottom:4px;">${esc(t.month)}</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      ${d.lines.map((l) => row(`${l.label}${l.qty > 1 ? ` × ${l.qty}` : ""}`, esc(l.amount))).join("")}
      ${row(t.total, `<strong>${esc(d.total)}</strong>`)}
    </table>
  </td></tr>
  ${note(t.how)}` : ""}
  ${payLine ? note(payLine) : ""}
  ${withPrep ? `<tr><td style="padding:24px 40px 0;font-family:Helvetica,Arial,sans-serif;">
    <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:${GOLD};margin-bottom:10px;">${esc(t.prepare)}</div>
    <ul style="margin:0;padding-left:18px;font-size:14px;line-height:1.8;color:${INK};">${steps.map((s) => `<li>${esc(s)}</li>`).join("")}</ul>
  </td></tr>` : ""}
  ${note(t.contact(PHONE))}
  <tr><td style="padding:22px 40px 30px;font-family:Helvetica,Arial,sans-serif;font-size:14px;color:${INK};">${esc(t.sign)}</td></tr>`;

  const text = [
    T[d.locale].hi(d.name.split(" ")[0]), "", intro, "",
    `${t.plan}${colon} ${d.plan}`,
    ...(kind !== "ended" ? [`${full ? t.first : t.passage}${colon} ${d.passageText}`] : []),
    ...(full || kind === "reminder" ? [`${t.rhythm}${colon} ${d.rhythm}`] : []),
    `${t.address}${colon} ${d.address}`,
    ...(full ? [`${t.dropoff}${colon} ${d.dropoff}`, `${t.options}${colon} ${d.options}`] : []),
    `${t.ref}${colon} ${d.ref}`,
    ...(full
      ? ["", `${t.month}${colon}`, ...d.lines.map((l) => `  · ${l.label}${l.qty > 1 ? ` × ${l.qty}` : ""}${colon} ${l.amount}`),
        `${t.total}${colon} ${d.total}`, "", t.how]
      : []),
    ...(payLine ? ["", payLine] : []),
    ...(withPrep ? ["", `${t.prepare}${colon}`, ...steps.map((s) => `  · ${s}`)] : []),
    "", t.contact(PHONE), "", t.sign,
  ].join("\n");

  return { subject, html: shell(inner, intro, CONTACT_EMAIL, d.locale), text };
}

/** L'avis de l'artisan : un nouvel abonnement collecte, en français. */
export function pickupPlanOwnerNotification(d: PickupPlanEmailData & { phone: string; email: string; comment: string | null; partnerCode: string | null; passages: string[] }) {
  const tel = d.phone.replace(/[^\d+]/g, "");
  const inner = `
  <tr><td style="padding:34px 40px 10px;font-family:Helvetica,Arial,sans-serif;color:${INK};">
    <p style="margin:0 0 22px;font-size:15px;line-height:1.7;color:${MUTED};">Nouvel abonnement collecte pris sur le site.</p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      ${row("Client", `<strong>${esc(d.name)}</strong>`)}
      ${row("Formule", `<strong>${esc(d.plan)}</strong>`)}
      ${row("Passages", esc(d.rhythm))}
      ${row("Premier passage", `<strong>${esc(d.passageText)}</strong>`)}
      ${row("Passages posés", esc(d.passages.join(" · ")))}
      ${row("Adresse", esc(d.address))}
      ${row("Dépôt", esc(d.dropoff))}
      ${row("Téléphone", `<a href="tel:${esc(tel)}" style="color:${GOLD};text-decoration:none;">${esc(d.phone)}</a>`)}
      ${row("Courriel", `<a href="mailto:${esc(d.email)}" style="color:${GOLD};text-decoration:none;">${esc(d.email)}</a>`)}
      ${row("Options", esc(d.options))}
      ${d.lines.map((l) => row(`${l.label}${l.qty > 1 ? ` × ${l.qty}` : ""}`, esc(l.amount))).join("")}
      ${row("Total du mois", `<strong>${esc(d.total)}</strong>`)}
      ${d.partnerCode ? row("Code partenaire", esc(d.partnerCode)) : ""}
      ${d.comment ? row("Commentaire", esc(d.comment)) : ""}
      ${row("Référence", esc(d.ref))}
      ${row("Langue", d.locale === "en" ? "Anglais" : "Français")}
    </table>
  </td></tr>
  <tr><td style="padding:24px 40px 34px;"></td></tr>`;
  const text = [
    "Nouvel abonnement collecte pris sur le site.", "",
    `Client : ${d.name}`, `Formule : ${d.plan}`, `Passages : ${d.rhythm}`, `Premier passage : ${d.passageText}`,
    `Passages posés : ${d.passages.join(" · ")}`,
    `Adresse : ${d.address}`, `Dépôt : ${d.dropoff}`, `Téléphone : ${d.phone}`, `Courriel : ${d.email}`,
    `Options : ${d.options}`,
    ...d.lines.map((l) => `  · ${l.label}${l.qty > 1 ? ` × ${l.qty}` : ""} : ${l.amount}`),
    `Total du mois : ${d.total}`,
    ...(d.partnerCode ? [`Code partenaire : ${d.partnerCode}`] : []),
    ...(d.comment ? [`Commentaire : ${d.comment}`] : []),
    `Référence : ${d.ref}`,
  ].join("\n");
  return { subject: `Nouvel abonnement collecte · ${d.plan} · ${d.name}`, html: shell(inner, d.passageText), text };
}

/* ============================ Suivi de sécurité ============================ */

/*
 * Les courriels du suivi de sécurité (11 décembre 2026), tous à
 * SAFETY_INBOX et à elle seule : programme du jour, visite ajoutée, alerte,
 * fin d'alerte, nouvel appareil. Jamais de code secret dedans : le lien mène
 * à la page /suivi, qui le demande.
 */

export type SafetyMailVisit = {
  kindLabel: string;
  startsAt: Date;
  endsAt: Date;
  extendedMinutes: number;
  address: string;
  clientName: string;
  clientPhone: string;
  staffName: string;
  arrivedAt: Date | null;
};

const SAFETY_TZ = "America/Toronto";

/** « 18 h », « 18 h 30 », à l'heure de Montréal. */
export function safetyHour(d: Date): string {
  return new Intl.DateTimeFormat("fr-CA", { timeZone: SAFETY_TZ, hour: "numeric", minute: "2-digit" })
    .format(d).replace(/\s?h\s?00$/, " h").replace(/ /g, " ");
}

function safetyEnd(v: SafetyMailVisit): Date {
  return new Date(v.endsAt.getTime() + v.extendedMinutes * 60_000);
}

function safetyLines(v: SafetyMailVisit, withDate = false): string[] {
  const day = withDate ? `${formatLongDate(v.startsAt, SAFETY_TZ, "fr")}, ` : "";
  const ext = v.extendedMinutes ? ` (prolongée de ${v.extendedMinutes} min)` : "";
  return [
    `${day}${safetyHour(v.startsAt)} – ${safetyHour(safetyEnd(v))}${ext} · ${v.kindLabel}`,
    `Adresse : ${v.address}`,
    `Client : ${v.clientName} · ${v.clientPhone}`,
    `Sur place : ${v.staffName}`,
  ];
}

function safetyMail(subject: string, paragraphs: string[], blocks: string[][], url: string, label: string) {
  const p = (t: string, strong = false) =>
    `<p style="margin:0 0 12px;font-size:15px;line-height:1.7;color:${strong ? INK : MUTED};">${strong ? `<strong>${esc(t)}</strong>` : esc(t)}</p>`;
  const block = (lines: string[]) =>
    `<div style="margin:0 0 18px;padding:14px 16px;border:1px solid #E8D9B5;background:${LINEN};">${
      lines.map((l, i) => `<p style="margin:0 0 4px;font-size:15px;line-height:1.6;color:${i === 0 ? INK : MUTED};">${esc(l)}</p>`).join("")}</div>`;
  const inner = `
  <tr><td style="padding:34px 40px 8px;font-family:Helvetica,Arial,sans-serif;color:${INK};">
    ${paragraphs.map((t, i) => p(t, i === 0)).join("")}
    ${blocks.map(block).join("")}
  </td></tr>
  <tr><td style="padding:12px 40px 34px;text-align:center;">${button(url, label)}</td></tr>`;
  const text = [...paragraphs, "", ...blocks.flatMap((b) => [...b, ""]), `${label} : ${url}`].join("\n");
  return { subject, html: shell(inner, paragraphs[0], CONTACT_EMAIL), text };
}

/** Le programme du jour, à 7 h. */
export function safetyProgramme(d: { day: Date; visits: SafetyMailVisit[]; url: string }) {
  const n = d.visits.length;
  return safetyMail(
    `Programme du jour – ${formatLongDate(d.day, SAFETY_TZ, "fr")}`,
    [`${n} visite${n > 1 ? "s" : ""} prévue${n > 1 ? "s" : ""} aujourd'hui.`,
      "Chaque visite se valide par « Terminé ». Sans validation une heure après la fin prévue, une alerte part à cette adresse."],
    d.visits.map((v) => safetyLines(v)), d.url, "Ouvrir le suivi");
}

/** Une visite ajoutée après l'envoi du programme. */
export function safetyAdded(d: { visit: SafetyMailVisit; url: string }) {
  return safetyMail("Visite ajoutée aujourd'hui",
    ["Une visite a été ajoutée au programme d'aujourd'hui."], [safetyLines(d.visit)], d.url, "Ouvrir le suivi");
}

/** L'alerte : « Terminé » n'a pas été touché une heure après la fin prévue. */
export function safetyAlert(d: { visit: SafetyMailVisit; second: boolean; test: boolean; url: string }) {
  const v = d.visit;
  const arrived = v.arrivedAt ? `Arrivée indiquée à ${safetyHour(v.arrivedAt)}.` : "Aucune heure d'arrivée indiquée.";
  return safetyMail(
    `${d.test ? "[ESSAI] " : ""}ALERTE NIVEX – séance non validée`,
    [
      d.test ? "Ceci est un essai, déclenché depuis l'espace artisan. Aucune visite réelle n'est concernée."
        : `${v.staffName} n'a pas validé la fin de sa visite, prévue à ${safetyHour(safetyEnd(v))}.`,
      d.second ? "Seconde alerte : toujours aucune validation une heure après la première."
        : "Aucune validation une heure après la fin prévue.",
      arrived,
    ],
    [safetyLines(v, true)], d.url, "Ouvrir le suivi");
}

/** La fin d'alerte : la visite vient d'être validée. */
export function safetyAlertEnd(d: { visit: SafetyMailVisit; doneAt: Date; test: boolean; url: string }) {
  return safetyMail(
    `${d.test ? "[ESSAI] " : ""}Fin d'alerte – séance validée à ${safetyHour(d.doneAt)}`,
    [`${d.visit.staffName} a validé la fin de la visite à ${safetyHour(d.doneAt)}.`],
    [safetyLines(d.visit, true)], d.url, "Ouvrir le suivi");
}

/** « Code oublié » : le code de la page de suivi a été remplacé. Jamais le code lui-même. */
export function safetyCodeReset(d: { at: Date; device: string; url: string }) {
  return safetyMail(
    `Code de la page de suivi changé à ${safetyHour(d.at)}`,
    [
      `Le code de la page de suivi a été remplacé le ${formatDateTime(d.at, SAFETY_TZ, "fr")}, depuis l'espace artisan (« Code oublié »), après une connexion Google.`,
      `Appareil : ${d.device}.`,
      "L'ancien code ne fonctionne plus, et les pages de suivi qui étaient ouvertes se sont refermées. Le nouveau code n'est jamais envoyé par courriel.",
      "Si ce n'est pas vous, ouvrez l'admin, onglet Sécurité, et touchez « Déconnecter tous les appareils », puis recréez le code.",
    ],
    [], d.url, "Ouvrir l'admin");
}

/** Un appareil inconnu vient d'ouvrir l'admin ou la page de suivi. */
export function safetyNewDevice(d: { area: "admin" | "suivi"; device: string; at: Date; url: string }) {
  const where = d.area === "admin" ? "l'espace artisan (admin)" : "la page de suivi de sécurité";
  return safetyMail(
    `Nouvel appareil – ${d.area === "admin" ? "espace artisan" : "page de suivi"}`,
    [
      `Un nouvel appareil vient d'ouvrir ${where}.`,
      `Appareil : ${d.device}. Le ${formatDateTime(d.at, SAFETY_TZ, "fr")}.`,
      "Si ce n'est pas vous, ouvrez l'admin, onglet Sécurité, et touchez « Déconnecter tous les appareils », puis changez le code de la page de suivi.",
    ],
    [], d.url, "Ouvrir l'admin");
}
