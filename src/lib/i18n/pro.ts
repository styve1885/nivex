/*
 * NIVEX Pro : le pressage en atelier pour les nettoyeurs (30 novembre 2026,
 * texte de l'artisan, dans les deux langues ; mis au « nous » de la maison le
 * 6 décembre 2026, à sa demande).
 *
 * Un autre service que le repassage à domicile, pour une autre clientèle :
 * ses tarifs ne suivent pas le taux horaire des réglages, et rien ici ne
 * touche aux prix de la maison. La page `/pro` n'est liée que depuis le pied
 * de page ; l'accueil reste aux clients à domicile.
 *
 * Nouvelle offre le 13 décembre 2026 (texte de l'artisan) : première séance à
 * 25 $, ponctuel à 30 $, contrat à 28 $, la section « Notre cadence » et les
 * nouvelles disponibilités. Les prix par pièce de la cadence se calculent
 * depuis les tarifs (`PRO_RATES`, `PRO_FIRST_RATE`) et les pièces à l'heure,
 * jamais écrits à la main ; un test les compare aux chiffres de l'artisan.
 *
 * Hors des dictionnaires : seule la page le lit, et son formulaire ne reçoit
 * que ses propres libellés (`form`). La typographie française suit le reste
 * du site (espace insécable avant « : » et dans « 35 $ », espace fine avant
 * « ? »).
 */

export type ProText = {
  eyebrow: string;
  title: string;
  lede: string;
  why: { title: string; items: string[] };
  rates: { title: string; items: { label: string; value: string }[] };
  cadence: {
    title: string; intro: string;
    headers: [string, string, string, string, string];
    rows: { label: string; pace: string; prices: string[] }[];
    note: string;
  };
  availability: { title: string; items: string[] };
  how: { title: string; steps: string[] };
  faq: { title: string; items: { q: string; a: string }[] };
  contact: { title: string; phone: string; phoneHref: string; email: string };
  form: ProFormText;
};

/** Les libellés du formulaire, seuls envoyés au composant client. */
export type ProFormText = {
  business: string; name: string; phone: string; email: string;
  message: string; messagePlaceholder: string;
  submit: string; submitting: string;
  success: string;
  errors: { required: string; email: string; phone: string; short: string; rate: string; generic: string };
};

import { PRO_FIRST_RATE, PRO_RATES } from "../brand";

/** Une ligne de la cadence : pièces à l'heure, et « dès » pour une cadence plafond. */
type CadenceRow = { label: string; pace: string; perHour: number; from?: boolean };

/** Les trois tarifs de la cadence, dans l'ordre des colonnes. */
const CADENCE_RATES = [PRO_FIRST_RATE, PRO_RATES.ponctuel, PRO_RATES.contrat] as const;

/** Le coût d'une pièce à un tarif, arrondi au cent (1,5625 $ donne 1,56 $). */
export function perPieceCents(rateCents: number, perHour: number): number {
  return Math.round(rateCents / perHour);
}

function cadence(lang: "fr" | "en", rows: CadenceRow[]) {
  const money = (c: number) => lang === "fr"
    ? `${(c / 100).toFixed(2).replace(".", ",")}\u00a0$`
    : `$${(c / 100).toFixed(2)}`;
  const from = lang === "fr" ? "dès " : "from ";
  return rows.map((r) => ({
    label: r.label, pace: r.pace,
    prices: CADENCE_RATES.map((rate) => `${r.from ? from : ""}${money(perPieceCents(rate, r.perHour))}`),
  }));
}

const PHONE_HREF = "tel:+14503676231";

export const proFr: ProText = {
  eyebrow: "NIVEX Pro · Pressage en atelier pour les nettoyeurs",
  title: "Un presseur expérimenté, quand votre volume déborde.",
  lede: "Nous venons dans votre atelier le soir, ou toute la journée le vendredi et le dimanche, pour absorber vos surplus : fêtes, ouverture d'un comptoir, absence d'un employé. Vous payez seulement les heures dont vous avez besoin, sans embauche ni charges sociales.",
  why: {
    title: "Pourquoi faire appel à nous",
    items: [
      "Six ans d'expérience en nettoyage à sec : nous connaissons vos machines, vos tissus et vos standards.",
      "Chemises, complets, pantalons, robes, linge de maison : nous sommes efficaces dès la première heure.",
      "Une facture NIVEX chaque semaine, simple à comptabiliser.",
      "Nous travaillons pour vous, jamais auprès de vos clients : nous ne sollicitons aucun client de votre commerce.",
    ],
  },
  rates: {
    title: "Tarifs",
    items: [
      { label: "Première séance", value: "25 $ de l'heure, une seule fois, pour un nouvel atelier." },
      { label: "Besoin ponctuel", value: "30 $ de l'heure, visite de 4\u00a0heures minimum." },
      { label: "Contrat", value: "28 $ de l'heure, à partir de 10\u00a0heures confirmées par semaine." },
      { label: "Facturation", value: "Au nom de NIVEX." },
    ],
  },
  cadence: {
    title: "Notre cadence",
    intro: "Ce que représente une heure de notre travail, en pièces et en coût par pièce.",
    headers: ["Équipement", "Cadence", "1re séance", "Ponctuel", "Contrat"],
    rows: cadence("fr", [
      { label: "Système de presse industriel", pace: "50 pièces à l'heure", perHour: 50 },
      { label: "Presse simple, chemises", pace: "16 à l'heure", perHour: 16 },
      { label: "Presse simple, pantalons", pace: "20 à l'heure", perHour: 20 },
      { label: "Presse simple, autres vêtements", pace: "Jusqu'à 25 à l'heure, selon le type", perHour: 25, from: true },
    ]),
    note: "Cadences moyennes\u00a0: elles varient selon le tissu et l'état des vêtements.",
  },
  availability: {
    title: "Disponibilités",
    items: [
      "Les soirs, de 18\u00a0h à 22\u00a0h.",
      "Le vendredi et le dimanche, toute la journée.",
      "À partir de janvier 2027, aussi en semaine, de jour.",
      "Les horaires sont fixés avec chaque atelier, d'un commun accord.",
      "Idéalement 48\u00a0heures à l'avance ; nous faisons notre possible pour les urgences.",
    ],
  },
  how: {
    title: "Comment ça marche",
    steps: [
      "Vous nous appelez ou nous écrivez avec votre besoin : volume, jours, type de pièces.",
      "Nous venons visiter votre atelier une première fois, sans frais.",
      "Nous fixons les visites, et nous vous facturons chaque semaine.",
    ],
  },
  faq: {
    title: "Questions fréquentes",
    items: [
      { q: "Utilisez-vous votre propre matériel ?", a: "En atelier, nous travaillons avec vos presses et vos tables, pour respecter vos standards de finition." },
      { q: "Et si mon besoin baisse en janvier ?", a: "Le service est flexible : en ponctuel, vous ne réservez que les heures nécessaires." },
      { q: "Où vous déplacez-vous ?", a: "Montréal et la Rive-Sud." },
    ],
  },
  contact: {
    title: "Parlons de votre besoin",
    phone: "450-367-6231", phoneHref: PHONE_HREF, email: "contact@nivexrepassage.ca",
  },
  form: {
    business: "Nom du commerce",
    name: "Votre nom",
    phone: "Téléphone",
    email: "Courriel",
    message: "Message",
    messagePlaceholder: "Volume, jours souhaités",
    submit: "Envoyer",
    submitting: "Envoi…",
    success: "Merci, nous vous rappelons dans les 24\u00a0heures.",
    errors: {
      required: "Ce champ est requis.",
      email: "Adresse courriel invalide.",
      phone: "Numéro de téléphone invalide.",
      short: "Quelques mots de plus, s'il vous plaît.",
      rate: "Trop de demandes en peu de temps. Réessayez dans quelques minutes, ou appelez-nous.",
      generic: "La demande n'est pas partie. Réessayez, ou appelez-nous au 450-367-6231.",
    },
  },
};

export const proEn: ProText = {
  eyebrow: "NIVEX Pro · In-plant pressing for dry cleaners",
  title: "An experienced presser, when your volume overflows.",
  lede: "We come to your plant in the evening, or all day on Fridays and Sundays, to handle your overflow: the holidays, a new counter opening, a staff absence. You only pay for the hours you need, with no hiring and no payroll costs.",
  why: {
    title: "Why work with us",
    items: [
      "Six years of dry-cleaning experience: we know your equipment, your fabrics and your standards.",
      "Shirts, suits, trousers, dresses, household linen: we are efficient from the very first hour.",
      "One NIVEX invoice per week, easy to process.",
      "We work for you, never with your customers: we never solicit any of your clients.",
    ],
  },
  rates: {
    title: "Rates",
    items: [
      { label: "First session", value: "$25 per hour, once, for a new plant." },
      { label: "On-demand", value: "$30 per hour, 4-hour minimum per visit." },
      { label: "Contract", value: "$28 per hour, with at least 10 confirmed hours per week." },
      { label: "Invoicing", value: "Issued in the name of NIVEX." },
    ],
  },
  cadence: {
    title: "Our pace",
    intro: "What one hour of our work represents, in pieces and in cost per piece.",
    headers: ["Equipment", "Pace", "First session", "On-demand", "Contract"],
    rows: cadence("en", [
      { label: "Industrial pressing system", pace: "50 pieces per hour", perHour: 50 },
      { label: "Single press, shirts", pace: "16 per hour", perHour: 16 },
      { label: "Single press, trousers", pace: "20 per hour", perHour: 20 },
      { label: "Single press, other garments", pace: "Up to 25 per hour, depending on the type", perHour: 25, from: true },
    ]),
    note: "Average pace: it varies with the fabric and the condition of the garments.",
  },
  availability: {
    title: "Availability",
    items: [
      "Evenings, from 6 pm to 10 pm.",
      "Fridays and Sundays, all day.",
      "Starting in January 2027, also on weekdays, during the day.",
      "Schedules are set with each plant, by mutual agreement.",
      "Ideally 48 hours in advance; we do our best for urgent needs.",
    ],
  },
  how: {
    title: "How it works",
    steps: [
      "Call or write to us with your needs: volume, days, type of garments.",
      "We visit your plant once, free of charge.",
      "We set the visits, and we invoice you every week.",
    ],
  },
  faq: {
    title: "FAQ",
    items: [
      { q: "Do you use your own equipment?", a: "In your plant, we work with your presses and tables, to match your finishing standards." },
      { q: "What if my needs drop in January?", a: "The service is flexible: on demand, you only book the hours you need." },
      { q: "Where do you work?", a: "Montreal and the South Shore." },
    ],
  },
  contact: {
    title: "Let's talk about your needs",
    phone: "450-367-6231", phoneHref: PHONE_HREF, email: "contact@nivexrepassage.ca",
  },
  form: {
    business: "Business name",
    name: "Your name",
    phone: "Phone",
    email: "Email",
    message: "Message",
    messagePlaceholder: "Volume, preferred days",
    submit: "Send",
    submitting: "Sending…",
    success: "Thank you, we will call you back within 24 hours.",
    errors: {
      required: "This field is required.",
      email: "Invalid email address.",
      phone: "Invalid phone number.",
      short: "A few more words, please.",
      rate: "Too many requests in a short time. Try again in a few minutes, or call us.",
      generic: "The request was not sent. Try again, or call us at 450-367-6231.",
    },
  },
};

export function getPro(locale: string): ProText {
  return locale === "en" ? proEn : proFr;
}
