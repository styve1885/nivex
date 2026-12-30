import { createHmac, timingSafeEqual } from "node:crypto";
import { ensureSchema, logEvent, sql } from "./db";
import { CALL_FIRST, PHONE, SMS_SIGNATURE } from "./brand";
import { GSM7, isCanadianNumber, readable, toE164 } from "./phone";
import { toWall } from "./time";
import type { BoardAnswer } from "./board";

export { isCanadianNumber, readable, toE164 } from "./phone";

/**
 * Les textos, par Twilio, en `fetch` pur.
 *
 * Un texto est un doublon commode du courriel, jamais une étape : il ne fait
 * échouer ni une réservation, ni une annulation, ni la tâche quotidienne. Une
 * clé absente, un numéro mal saisi, un refus de Twilio — tout se note au
 * journal et la maison continue.
 *
 * Trois variables : TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM (le
 * numéro acheté chez Twilio, qui est aussi le numéro de la maison). Une
 * quatrième, SMS_OWNER_TO, est le cellulaire de l'artisan : ses avis, les
 * réponses des clients et les appels y arrivent ; sans elle, rien de tout
 * cela ne lui parvient, et l'onglet Connexion le dit.
 *
 * Le site ne programme plus aucun texto depuis le 14 novembre 2026 : le
 * « Je serai chez vous » de deux heures avant, seul texto programmé, est
 * retiré. TWILIO_MESSAGING_SERVICE_SID, qui servait à le programmer, ne sert
 * plus ; seule l'annulation de ceux qui restaient (`cancelScheduledSms`)
 * demeure.
 */

export function smsConfigured(): boolean {
  return Boolean(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_FROM);
}

/**
 * Le cellulaire de l'artisan : SMS_OWNER_TO, et rien d'autre.
 *
 * Jusqu'au 6 novembre 2026, le numéro de la maison (PHONE) servait de repli :
 * c'était le cellulaire. C'est désormais le numéro de Twilio, qui ne peut pas
 * s'écrire à lui-même, et vers lequel un appel renvoyé tournerait en rond.
 * Une variable absente, ou qui désigne ce numéro, ne rend donc rien : les avis
 * de l'artisan ne partent pas, et l'onglet Connexion le signale.
 */
export function ownerSmsNumber(): string | null {
  const own = toE164(process.env.SMS_OWNER_TO);
  if (!own) return null;
  return own === toE164(process.env.TWILIO_FROM) || own === toE164(PHONE) ? null : own;
}

/**
 * Le numéro où écrire, ou la raison de ne pas écrire. Hors du Canada, le
 * texto ne part pas, et rien d'autre ne change : la réservation tient, le
 * courriel part. Seul l'indicatif est noté — il dit d'où venait le numéro
 * sans dire à qui il appartient.
 */
async function recipient(to: string | null | undefined, ref?: string): Promise<string | null> {
  const number = toE164(to);
  if (!number) {
    await logEvent("sms_skipped", { ref, reason: "invalid_number" });
    return null;
  }
  if (!isCanadianNumber(number)) {
    await logEvent("sms_skipped", { ref, reason: "not_canadian", area: number.slice(2, 5) });
    return null;
  }
  return number;
}

/** Un appel à l'API des messages : la réponse lue, ou le code d'erreur noté. */
async function twilio(path: string, params: Record<string, string>, ref?: string): Promise<{ sid: string } | null> {
  const sid = process.env.TWILIO_ACCOUNT_SID!;
  try {
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/${path}`, {
      method: "POST",
      headers: {
        authorization: `Basic ${Buffer.from(`${sid}:${process.env.TWILIO_AUTH_TOKEN}`).toString("base64")}`,
        "content-type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams(params),
    });
    if (!res.ok) {
      /* Twilio rend un code (21608 : numéro non vérifié en compte d'essai,
         21610 : destinataire désabonné par STOP…) et un message qui cite
         souvent le numéro. Le journal garde le code, pas le message. */
      const code = await res.json().then((j) => Number(j?.code) || null).catch(() => null);
      await logEvent("sms_failed", { ref, status: res.status, code });
      return null;
    }
    const json = await res.json().catch(() => ({}));
    return { sid: typeof json?.sid === "string" ? json.sid : "" };
  } catch (e) {
    await logEvent("sms_failed", { ref, error: String((e as Error)?.message ?? e).slice(0, 300) });
    return null;
  }
}

/** Envoie un texto. Vrai s'il est parti ; jamais d'exception. */
export async function sendSms(to: string | null | undefined, body: string, ref?: string): Promise<boolean> {
  if (!smsConfigured()) {
    await logEvent("sms_skipped", { ref, reason: "not_configured" });
    return false;
  }
  const number = await recipient(to, ref);
  if (!number) return false;
  const sent = await twilio("Messages.json", { To: number, From: process.env.TWILIO_FROM!, Body: body }, ref);
  if (!sent) return false;
  await logEvent("sms_sent", { ref });
  return true;
}

/** Annule un texto programmé. Vrai si Twilio l'a retiré ; jamais d'exception. */
export async function cancelScheduledSms(messageSid: string, ref?: string): Promise<boolean> {
  if (!smsConfigured() || !/^SM[0-9a-f]{32}$/i.test(messageSid)) return false;
  const done = await twilio(`Messages/${encodeURIComponent(messageSid)}.json`, { Status: "canceled" }, ref);
  if (done) await logEvent("sms_unscheduled", { ref });
  return Boolean(done);
}

/* ============================ Les messages ============================ */

/*
 * Courts, sans fioriture : un texto se lit d'un coup d'œil, et chaque
 * tranche de 70 caractères accentués se paie. Le ton reste celui de la
 * maison — aucun point d'exclamation. Le client lit dans sa langue,
 * l'artisan en français.
 */

type Locale = "fr" | "en";

/** « mardi 20 octobre à 9 h 00 » / « Tuesday, October 20 at 9:00 a.m. » */
export function smsWhen(d: Date, tz: string, locale: Locale): string {
  return new Intl.DateTimeFormat(locale === "en" ? "en-CA" : "fr-CA", {
    timeZone: tz, weekday: "long", day: "numeric", month: "long",
    hour: "numeric", minute: "2-digit", hour12: locale === "en",
  }).format(d);
}

/** « mardi 20 octobre » / « Tuesday, October 20 ». */
export function smsDay(d: Date, tz: string, locale: Locale): string {
  return new Intl.DateTimeFormat(locale === "en" ? "en-CA" : "fr-CA", {
    timeZone: tz, weekday: "long", day: "numeric", month: "long",
  }).format(d);
}

/** « 12 h », « 9 h 30 » ; « 12 p.m. », « 9:30 a.m. » — à l'heure de Montréal. */
export function smsTime(d: Date, tz: string, locale: Locale): string {
  const { hour: h, minute: m } = toWall(d, tz);
  const mm = String(m).padStart(2, "0");
  if (locale === "fr") return m ? `${h} h ${mm}` : `${h} h`;
  const suffix = h < 12 ? "a.m." : "p.m.";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return m ? `${h12}:${mm} ${suffix}` : `${h12} ${suffix}`;
}

/*
 * Comment ne plus en recevoir. Dit une fois, dans la confirmation : les
 * opérateurs l'attendent, et le répéter à chaque texto ferait payer une
 * tranche de plus.
 */
const STOP_LINE = { fr: " Répondez STOP pour ne plus recevoir de textos.", en: " Reply STOP to opt out." } as const;

/* La signature des textos du client, posée en dernier : « L'équipe NIVEX »
   (6 décembre 2026 ; « Styve » avant), « The NIVEX team » en anglais. Leur
   « NIVEX - » remplace le tiret cadratin des modèles : il ferait passer le
   texto en Unicode, payé deux tranches. */
const sign = (l: Locale) => ` ${SMS_SIGNATURE[l]}`;



/* Une phrase qui finit sur une heure anglaise (« 2:00 p.m. ») a déjà son
   point : on n'en ajoute pas un second. */
const period = (s: string) => (s.endsWith(".") ? s : `${s}.`);

/* La ligne de l'artisan (14 novembre 2026), dans la confirmation et le
   rappel de la veille d'une séance à la carte. Elle remplace, dans la
   confirmation, « Vous n'avez que la planche à prévoir » : deux phrases sur
   la planche, dans un texto, se répétaient. */
const BOARD_READY = { fr: " Pensez à préparer votre planche à repasser.", en: " Please have your ironing board ready." } as const;

/* Ce que l'artisan lit de la planche, dans l'avis d'une nouvelle séance.
   « Pas sûr » perdrait son accent dans l'alphabet des textos (`toGsm7`) :
   « ne sait pas » dit la même chose. */
const BOARD_OWNER: Record<BoardAnswer, string> = { yes: "oui", no: "non, à contacter", unsure: "ne sait pas, à contacter" };

export const SMS = {
  /** Une séance ponctuelle vient d'être réservée : le jour, l'heure du début et celle de la fin. */
  bookingConfirmed: (l: Locale, day: string, start: string, end: string) => (l === "en"
    ? `NIVEX - Your session is confirmed for ${day}, from ${start} to ${period(end)}`
    : `NIVEX - Votre séance est confirmée le ${day}, de ${start} à ${end}.`) + BOARD_READY[l] + STOP_LINE[l] + sign(l),

  /**
   * Une séance réservée dans une zone où l'on appelle avant de confirmer
   * (zone C, 30 décembre 2026) : le créneau est retenu, rien n'est encore
   * confirmé. La phrase de l'artisan, mot pour mot (`CALL_FIRST`).
   */
  bookingReceived: (l: Locale, day: string, start: string, end: string) => (l === "en"
    ? `NIVEX - We have received your session request for ${day}, from ${start} to ${period(end)}`
    : `NIVEX - Nous avons bien reçu votre demande de séance le ${day}, de ${start} à ${end}.`) + ` ${CALL_FIRST[l]}` + STOP_LINE[l] + sign(l),

  /** Un abonnement demandé dans une zone où l'on appelle avant de confirmer. */
  subscriptionReceived: (l: Locale, plan: string, when: string, url: string) => (l === "en"
    ? `NIVEX: we have received your ${plan} subscription request, first visit ${when}. ${CALL_FIRST.en} Manage: ${url}`
    : `NIVEX : nous avons bien reçu votre demande d'abonnement ${plan}, première visite le ${when}. ${CALL_FIRST.fr} Gérer : ${url}`) + STOP_LINE[l],

  /** Un abonnement vient d'être posé. */
  subscriptionConfirmed: (l: Locale, plan: string, when: string, rhythm: string, url: string) => (l === "en"
    ? `NIVEX: your ${plan} subscription is in place. First visit ${when}, then ${rhythm}. Manage: ${url}`
    : `NIVEX : votre abonnement ${plan} est en place. Première visite le ${when}, puis ${rhythm}. Gérer : ${url}`) + STOP_LINE[l],

  /**
   * Le rappel de la veille, ou du jour même pour une séance prise tard.
   * `arrival` est l'heure où l'artisan sonne : le début de la séance, ou un
   * quart d'heure avant pour un abonné resté à l'ancien déroulement. Le
   * montant n'y figure qu'à la première visite d'un cycle à régler. `board` :
   * la ligne de la planche, pour une séance à la carte ; la visite d'un
   * abonné garde son texto d'avant.
   */
  reminder: (l: Locale, day: string, arrival: string, today: boolean, payment: string | null, board = false) => {
    const pay = payment ? (l === "en" ? ` Payment for the cycle at this visit: ${payment}.` : ` Paiement du cycle à cette visite : ${payment}.`) : "";
    const ready = board ? BOARD_READY[l] : "";
    if (l === "en") {
      return today
        ? `NIVEX - Reminder: today, ${day}, we arrive at ${period(arrival)}${pay}${ready} See you soon.${sign(l)}`
        : `NIVEX - Reminder: tomorrow, ${day}, we arrive at ${period(arrival)}${pay}${ready} See you tomorrow.${sign(l)}`;
    }
    return today
      ? `NIVEX - Rappel : aujourd'hui ${day}, nous arrivons à ${arrival}.${pay}${ready} À tout à l'heure.${sign(l)}`
      : `NIVEX - Rappel : demain ${day}, nous arrivons à ${arrival}.${pay}${ready} À demain.${sign(l)}`;
  },

  /**
   * Le rappel d'une séance NIVEX Pro en atelier (1er décembre 2026), au
   * contact du nettoyeur : le jour, les heures et le commerce. Aucune
   * confirmation par texto ne l'a précédé : il dit donc comment arrêter.
   */
  proReminder: (l: Locale, day: string, start: string, end: string, business: string, today: boolean) => (l === "en"
    ? `NIVEX Pro - Reminder: ${today ? "today" : "tomorrow"}, ${day}, from ${start} to ${end} at ${business}.${today ? " See you soon." : " See you tomorrow."}`
    : `NIVEX Pro - Rappel : ${today ? "aujourd'hui" : "demain"} ${day}, de ${start} à ${end} chez ${business}.${today ? " À tout à l'heure." : " À demain."}`)
    + STOP_LINE[l] + sign(l),

  /**
   * Une ou plusieurs séances NIVEX Pro annulées par l'artisan, « Avertir le
   * client » cochée (2 décembre 2026) : le texto double le courriel.
   */
  proCancelled: (l: Locale, n: number, first: string, last: string, firstSpan: string, business: string) => (n <= 1
    ? (l === "en"
      ? `NIVEX Pro - Your session on ${first}, ${firstSpan}, at ${business} is cancelled.`
      : `NIVEX Pro - Votre séance du ${first}, ${firstSpan}, chez ${business} est annulée.`)
    : (l === "en"
      ? `NIVEX Pro - Your ${n} sessions at ${business}, from ${first} to ${last}, are cancelled.`
      : `NIVEX Pro - Vos ${n} séances chez ${business}, du ${first} au ${last}, sont annulées.`))
    + STOP_LINE[l] + sign(l),

  /** Une séance ponctuelle annulée par l'artisan. */
  bookingCancelled: (l: Locale, when: string) => l === "en"
    ? `NIVEX: your session on ${when} is cancelled. Nothing will be charged.`
    : `NIVEX : votre séance du ${when} est annulée. Aucun montant ne vous sera facturé.`,

  /** Une visite d'abonnement annulée, avec son remplacement s'il y en a un. */
  visitCancelled: (l: Locale, when: string, replacement: string | null) => l === "en"
    ? `NIVEX: your visit on ${when} is cancelled.${replacement ? ` It is replaced on ${period(replacement)}` : ""}`
    : `NIVEX : votre visite du ${when} est annulée.${replacement ? ` Elle est remplacée le ${replacement}.` : ""}`,

  visitMoved: (l: Locale, from: string, to: string) => l === "en"
    ? `NIVEX: your visit on ${from} is moved to ${period(to)}`
    : `NIVEX : votre visite du ${from} est déplacée au ${to}.`,

  /** Une visite de remplacement posée à la main par l'artisan. */
  visitPlaced: (l: Locale, when: string) => l === "en"
    ? `NIVEX: your replacement visit is booked for ${period(when)}`
    : `NIVEX : votre visite de remplacement est posée le ${when}.`,

  /** La série suivante d'un abonnement, posée par l'artisan. */
  seriesRenewed: (l: Locale, when: string, rhythm: string, url: string) => l === "en"
    ? `NIVEX: your subscription continues. Next series: first visit ${when}, then ${rhythm}. Manage: ${url}`
    : `NIVEX : votre abonnement se poursuit. Série suivante : première visite le ${when}, puis ${rhythm}. Gérer : ${url}`,

  /** Un abonnement qui prend fin, et les visites à venir qu'il retire. */
  subscriptionEnded: (l: Locale, count: number) => l === "en"
    ? `NIVEX: your subscription is ending. ${count === 1 ? "Your upcoming visit is cancelled." : `Your ${count} upcoming visits are cancelled.`}`
    : `NIVEX : votre abonnement prend fin. ${count === 1 ? "Votre visite à venir est annulée." : `Vos ${count} visites à venir sont annulées.`}`,

  /*
   * La collecte et livraison (6 décembre 2026). `when` est le créneau en
   * clair : « vendredi 11 décembre, entre 17 h 30 et 21 h 30 ».
   */
  pickupConfirmed: (l: Locale, when: string) => (l === "en"
    ? `NIVEX - Thank you. We will pick up your clothes on ${when}.`
    : `NIVEX - Merci, nous passerons récupérer vos vêtements le ${when}.`) + STOP_LINE[l] + sign(l),

  pickupReminder: (l: Locale, span: string, today: boolean) => (l === "en"
    ? `NIVEX - Reminder: we pick up your clothes ${today ? "today" : "tomorrow"}, ${span}.`
    : `NIVEX - Rappel : nous passons ${today ? "aujourd'hui" : "demain"} récupérer vos vêtements, ${span}.`) + sign(l),

  pickupReady: (l: Locale, when: string) => (l === "en"
    ? `NIVEX - Your clothes are ready. We will deliver them on ${when}.`
    : `NIVEX - Vos vêtements sont prêts. Nous vous les livrons le ${when}.`) + sign(l),

  pickupDeliveryMoved: (l: Locale, when: string) => (l === "en"
    ? `NIVEX - New delivery time for your clothes: ${when}.`
    : `NIVEX - Nouvelle livraison de vos vêtements : le ${when}.`) + sign(l),

  pickupCancelled: (l: Locale, when: string) => (l === "en"
    ? `NIVEX - Your pickup on ${when} is cancelled. Nothing will be charged.`
    : `NIVEX - Votre collecte du ${when} est annulée. Aucun montant ne vous sera facturé.`) + sign(l),

  /* Les abonnements collecte (7 décembre 2026). */
  pickupPlanConfirmed: (l: Locale, plan: string, when: string) => (l === "en"
    ? `NIVEX - Thank you, your ${plan} subscription is confirmed. First pickup on ${when}.`
    : `NIVEX - Merci, votre abonnement ${plan} est confirmé. Premier passage le ${when}.`) + STOP_LINE[l] + sign(l),

  pickupPlanReminder: (l: Locale, span: string, today: boolean, first: boolean) => (l === "en"
    ? `NIVEX - Reminder: we come by ${today ? "today" : "tomorrow"}, ${span}${first ? " to pick up your clothes" : ", with last time's clothes"}.`
    : `NIVEX - Rappel : nous passons ${today ? "aujourd'hui" : "demain"}, ${span}${first ? ", récupérer vos vêtements" : ", avec vos vêtements de la dernière fois"}.`) + sign(l),

  pickupPlanCancelled: (l: Locale, when: string) => (l === "en"
    ? `NIVEX - The pickup on ${when} is cancelled. Your month is extended accordingly.`
    : `NIVEX - Le passage du ${when} est annulé. Votre mois se prolonge d'autant.`) + sign(l),

  pickupPlanEnded: (l: Locale, plan: string) => (l === "en"
    ? `NIVEX - Your ${plan} subscription is ending. Upcoming pickups are cancelled.`
    : `NIVEX - Votre abonnement ${plan} prend fin. Les passages à venir sont annulés.`) + sign(l),

  /** Pour l'artisan. Sans tiret cadratin, et ramenés à l'alphabet des
      textos (`toGsm7`) : un seul caractère hors de cet alphabet — le û
      d'« août », le ç de François — ferait passer tout le message en
      Unicode, payé deux tranches. */
  owner: {
    /* La planche à repasser à la fin, « à contacter » quand le client n'en a
       pas ou n'en est pas sûr ; rien pour une réponse absente. */
    newBooking: (name: string, when: string, city: string, board: BoardAnswer | null = null) =>
      toGsm7(`NIVEX : nouvelle séance, ${name}, ${when}, ${city}.${board ? ` Planche : ${BOARD_OWNER[board]}.` : ""}`),
    newSubscription: (name: string, plan: string, when: string) => toGsm7(`NIVEX : nouvel abonnement ${plan}, ${name}, première visite le ${when}.`),
    /* Zone C (30 décembre 2026) : ajouté à l'avis d'une nouvelle séance ou
       d'un nouvel abonnement, avec le numéro du client. */
    toCall: (zone: string, phone: string) => toGsm7(` ${zone}, client à appeler : ${phone}.`),
    cancelled: (name: string, when: string) => toGsm7(`NIVEX : ${name} a annulé sa visite du ${when}.`),
    moved: (name: string, from: string, to: string) => toGsm7(`NIVEX : ${name} a déplacé sa visite du ${from} au ${to}.`),
    newPickup: (name: string, when: string, postal: string, pieces: number, wash: boolean) =>
      toGsm7(`NIVEX : nouvelle collecte, ${name}, ${when}, ${postal}, environ ${pieces} pièce${pieces > 1 ? "s" : ""}${wash ? ", avec nettoyage" : ""}.`),
    newPickupPlan: (name: string, plan: string, when: string, postal: string) =>
      toGsm7(`NIVEX : nouvel abonnement ${plan}, ${name}, premier passage le ${when}, ${postal}.`),
  },
};

const TYPOGRAPHY: Record<string, string> = {
  "’": "'", "‘": "'", "«": "\"", "»": "\"", "“": "\"", "”": "\"", "–": "-", "—": "-", "…": "...",
  "\u00a0": " ", "\u202f": " ", "œ": "oe", "Œ": "OE",
};

/**
 * Ramène un texte à l'alphabet des textos : ce qui en sort perd son accent
 * (û devient u, ç devient c), le reste garde le sien (é, è, à, ù). Pour les
 * textos de l'artisan seulement ; ceux du client gardent leur orthographe.
 * Un texte qui ne s'y ramène pas entièrement — un nom en caractères
 * chinois — reste tel quel : mieux vaut deux tranches qu'un nom illisible.
 */
export function toGsm7(s: string): string {
  const out = [...s].map((c) => {
    if (GSM7.has(c)) return c;
    if (TYPOGRAPHY[c] !== undefined) return TYPOGRAPHY[c];
    return c.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  }).join("");
  return [...out].every((c) => GSM7.has(c)) ? out : s;
}

/* ============================ Les réponses des clients ============================ */

/**
 * La signature que Twilio pose sur chaque requête qu'il nous envoie.
 *
 * HMAC-SHA1 du jeton d'authentification, sur l'adresse exacte appelée suivie
 * de chaque paramètre du formulaire, clé puis valeur, triés par clé ; le tout
 * en base64. Sans elle, n'importe qui pourrait faire parvenir des « réponses »
 * au téléphone de l'artisan en appelant la route à la main.
 */
export function twilioSignature(url: string, params: Record<string, string>, token: string): string {
  const data = url + Object.keys(params).sort().map((k) => k + params[k]).join("");
  return createHmac("sha1", token).update(data, "utf8").digest("base64");
}

export function twilioSignatureValid(
  urls: string[], params: Record<string, string>, signature: string | null, token: string,
): boolean {
  if (!signature || !token) return false;
  const got = Buffer.from(signature);
  return urls.some((u) => {
    const want = Buffer.from(twilioSignature(u, params, token));
    return want.length === got.length && timingSafeEqual(want, got);
  });
}

/** Un texte sûr dans une instruction TwiML, attribut compris. */
export function xmlEscape(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]!);
}

/** Une réponse TwiML vide : Twilio n'envoie rien. */
export const TWIML_EMPTY = '<?xml version="1.0" encoding="UTF-8"?><Response></Response>';

/**
 * Une réponse TwiML qui fait partir un texto vers un autre numéro que
 * l'expéditeur — et, s'il y a lieu, un second vers l'expéditeur lui-même.
 */
export function twimlForward(to: string, body: string, reply?: string | null): string {
  const back = reply ? `<Message>${xmlEscape(reply)}</Message>` : "";
  return `<?xml version="1.0" encoding="UTF-8"?><Response><Message to="${xmlEscape(to)}">${xmlEscape(body)}</Message>${back}</Response>`;
}

/**
 * Les mots qui désabonnent chez Twilio, sur un numéro ordinaire : l'artisan
 * doit savoir que ce client n'en recevra plus. Ce sont des mots anglais
 * seulement : le français n'y figure pas sans un service de messagerie réglé
 * exprès, et nos textos partent d'un simple numéro.
 */
export const OPT_OUT = /^\s*(stop|stopall|unsubscribe|cancel|end|quit|revoke|optout)\s*$/i;

/** « Arrêt », « ARRÊTER »… : la demande est claire, mais Twilio ne la comprend pas. */
const OPT_OUT_FR = /^\s*arr[eê]te?r?\s*\.?\s*$/i;

/**
 * Ce qu'on répond au client qui écrit « ARRÊT » : le mot qui le désabonne
 * vraiment. On ne prétend pas l'avoir fait à sa place.
 */
export function stopHint(body: string): string | null {
  return OPT_OUT_FR.test(body) ? "NIVEX : pour ne plus recevoir de textos, répondez STOP." : null;
}

/**
 * Le nom de la personne qui porte ce numéro, si elle a déjà réservé ou
 * souscrit ; sinon rien. Les dix derniers chiffres suffisent : « 514 555-0123 »
 * et « +1 (514) 5550123 » se rejoignent. Une base muette ne bloque rien : le
 * numéro seul suffit à rappeler.
 */
export async function knownClientName(e164: string): Promise<string | null> {
  try {
    await ensureSchema();
    const ten = e164.slice(-10);
    const rows = (await sql()`
      SELECT client_name FROM (
        SELECT client_name, client_phone, created_at FROM nivex_subscriptions
        UNION ALL
        SELECT client_name, client_phone, created_at FROM nivex_bookings
      ) t
      WHERE right(regexp_replace(client_phone, '\\D', '', 'g'), 10) = ${ten}
      ORDER BY created_at DESC LIMIT 1`) as { client_name: string }[];
    return rows[0]?.client_name ?? null;
  } catch {
    return null;
  }
}

/**
 * Le texto que reçoit l'artisan quand un client répond.
 *
 * Le nom quand on le connaît, le numéro toujours — c'est lui qu'on rappelle.
 * Le message est tronqué au-delà de mille caractères : un texto en plusieurs
 * tranches se paie à la tranche. `hinted` dit qu'on vient de répondre au
 * client d'écrire STOP : il reste inscrit, et l'artisan doit le savoir.
 */
export function forwardedReply(o: { from: string; name: string | null; body: string; media: number; hinted?: boolean }): string {
  const who = o.name ? `${o.name} (${readable(o.from)})` : readable(o.from);
  const text = o.body.trim().slice(0, 1000) || "(message vide)";
  const media = o.media > 0 ? ` [${o.media} pièce${o.media > 1 ? "s" : ""} jointe${o.media > 1 ? "s" : ""}, à voir dans la console Twilio]` : "";
  const stop = OPT_OUT.test(o.body) ? " (ce client ne recevra plus de textos)"
    : o.hinted ? " (toujours inscrit : on lui a répondu d'écrire STOP)"
    : "";
  return `NIVEX : réponse de ${who} : ${text}${media}${stop}`;
}
