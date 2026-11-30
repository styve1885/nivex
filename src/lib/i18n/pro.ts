/*
 * NIVEX Pro : le pressage en atelier pour les nettoyeurs (30 novembre 2026,
 * texte de l'artisan, mot pour mot, dans les deux langues).
 *
 * Un autre service que le repassage à domicile, pour une autre clientèle :
 * ses tarifs ne suivent pas le taux horaire des réglages, et rien ici ne
 * touche aux prix de la maison. La page `/pro` n'est liée que depuis le pied
 * de page ; l'accueil reste aux clients à domicile.
 *
 * Hors des dictionnaires : seule la page le lit, et son formulaire ne reçoit
 * que ses propres libellés (`form`). La typographie française suit le reste
 * du site (espace insécable avant « : » et dans « 35 $ », espace fine avant
 * « ? ») ; les mots sont ceux de l'artisan.
 */

export type ProText = {
  eyebrow: string;
  title: string;
  lede: string;
  why: { title: string; items: string[] };
  rates: { title: string; items: { label: string; value: string }[] };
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

const PHONE_HREF = "tel:+14503676231";

export const proFr: ProText = {
  eyebrow: "NIVEX Pro · Pressage en atelier pour les nettoyeurs",
  title: "Un presseur expérimenté, quand votre volume déborde.",
  lede: "Je viens dans votre atelier le soir et la fin de semaine pour absorber vos surplus : fêtes, ouverture d'un comptoir, absence d'un employé. Vous payez seulement les heures dont vous avez besoin, sans embauche ni charges sociales.",
  why: {
    title: "Pourquoi faire appel à moi",
    items: [
      "Six ans d'expérience en nettoyage à sec : je connais vos machines, vos tissus et vos standards.",
      "Chemises, complets, pantalons, robes, linge de maison : je suis efficace dès la première heure.",
      "Une facture NIVEX chaque semaine, simple à comptabiliser.",
      "Je travaille pour vous, jamais auprès de vos clients : je ne sollicite aucun client de votre commerce.",
    ],
  },
  rates: {
    title: "Tarifs",
    items: [
      { label: "Besoin ponctuel", value: "35 $ de l'heure, visite de 4\u00a0heures minimum." },
      { label: "Contrat", value: "32 $ de l'heure, à partir de 10\u00a0heures garanties par semaine." },
    ],
  },
  availability: {
    title: "Disponibilités",
    items: [
      "Le soir en semaine et la fin de semaine, selon vos besoins.",
      "Les horaires sont fixés avec chaque atelier, d'un commun accord.",
      "Idéalement 48\u00a0heures à l'avance ; je fais mon possible pour les urgences.",
    ],
  },
  how: {
    title: "Comment ça marche",
    steps: [
      "Vous m'appelez ou m'écrivez avec votre besoin : volume, jours, type de pièces.",
      "Je viens visiter votre atelier une première fois, sans frais.",
      "On fixe les visites, et je vous facture chaque semaine.",
    ],
  },
  faq: {
    title: "Questions fréquentes",
    items: [
      { q: "Utilisez-vous votre propre matériel ?", a: "En atelier, je travaille avec vos presses et vos tables, pour respecter vos standards de finition." },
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
    success: "Merci, je vous rappelle dans les 24\u00a0heures.",
    errors: {
      required: "Ce champ est requis.",
      email: "Adresse courriel invalide.",
      phone: "Numéro de téléphone invalide.",
      short: "Quelques mots de plus, s'il vous plaît.",
      rate: "Trop de demandes en peu de temps. Réessayez dans quelques minutes, ou appelez-moi.",
      generic: "La demande n'est pas partie. Réessayez, ou appelez-moi au 450-367-6231.",
    },
  },
};

export const proEn: ProText = {
  eyebrow: "NIVEX Pro · In-plant pressing for dry cleaners",
  title: "An experienced presser, when your volume overflows.",
  lede: "I come to your plant in the evening and on weekends to handle your overflow: the holidays, a new counter opening, a staff absence. You only pay for the hours you need, with no hiring and no payroll costs.",
  why: {
    title: "Why work with me",
    items: [
      "Six years of dry-cleaning experience: I know your equipment, your fabrics and your standards.",
      "Shirts, suits, trousers, dresses, household linen: I am efficient from the very first hour.",
      "One NIVEX invoice per week, easy to process.",
      "I work for you, never with your customers: I never solicit any of your clients.",
    ],
  },
  rates: {
    title: "Rates",
    items: [
      { label: "On-demand", value: "$35 per hour, 4-hour minimum per visit." },
      { label: "Contract", value: "$32 per hour, with at least 10 guaranteed hours per week." },
    ],
  },
  availability: {
    title: "Availability",
    items: [
      "Weekday evenings and weekends, based on your needs.",
      "Schedules are set with each plant, by mutual agreement.",
      "Ideally 48 hours in advance; I do my best for urgent needs.",
    ],
  },
  how: {
    title: "How it works",
    steps: [
      "Call or write to me with your needs: volume, days, type of garments.",
      "I visit your plant once, free of charge.",
      "We set the visits, and I invoice you every week.",
    ],
  },
  faq: {
    title: "FAQ",
    items: [
      { q: "Do you use your own equipment?", a: "In your plant, I work with your presses and tables, to match your finishing standards." },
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
    success: "Thank you, I will call you back within 24 hours.",
    errors: {
      required: "This field is required.",
      email: "Invalid email address.",
      phone: "Invalid phone number.",
      short: "A few more words, please.",
      rate: "Too many requests in a short time. Try again in a few minutes, or call me.",
      generic: "The request was not sent. Try again, or call me at 450-367-6231.",
    },
  },
};

export function getPro(locale: string): ProText {
  return locale === "en" ? proEn : proFr;
}
