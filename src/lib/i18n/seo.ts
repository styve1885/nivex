/*
 * Ce que lisent les moteurs dans l'en-tête de chaque page : son titre et sa
 * description.
 *
 * Hors des dictionnaires, comme les textes retirés : un dictionnaire part en
 * entier vers les composants clients qui le reçoivent tel quel (les
 * tunnels, les pages personnelles), et ces textes ne servent qu'au serveur,
 * dans `<head>`.
 *
 * Les règles, que les tests tiennent :
 *  — chaque titre commence par « NIVEX Repassage » (« NIVEX In-Home
 *    Ironing » en anglais) et n'appartient qu'à sa page ;
 *  — chaque description tient entre 150 et 160 caractères une fois remplie,
 *    et nomme le repassage à domicile, Montréal et la Rive-Sud. Une seule
 *    exception : celle de l'accueil, dictée par l'artisan le 13 novembre
 *    2026, plus courte, qui nomme sept quartiers de sa liste (lib/areas.ts).
 *    Si la réservation en refuse un, elle cède la place à `fallback`,
 *    l'ancienne, qui suit la règle ;
 *  — les montants ({plan}, {from}, {to}, {min}, {price}) se remplissent
 *    depuis les réglages, jamais à la main (`pageDescription`, lib/seo.ts).
 *    Un changement de taux ne change la longueur que si un montant gagne ou
 *    perd un chiffre : le test le dirait.
 *
 * NIVEX Pro (`pro`, 30 novembre 2026) n'en suit aucune : un autre service,
 * pour les nettoyeurs, dont le titre et la description sont ceux de
 * l'artisan, mot pour mot, ses propres tarifs compris.
 *
 * La collecte et livraison (`collecte`, `collecteReserver`, 6 décembre 2026)
 * non plus : son titre est celui de l'artisan, « … | NIVEX », et sa
 * description reprend le sous-titre de la page. Les délais ({hours},
 * {days}) se remplissent depuis les réglages de l'onglet Collectes.
 * L'abonnement collecte (`collecteAbonnement`, 7 décembre 2026) suit la
 * même forme.
 *
 * Le nettoyage (`nettoyage`, 29 décembre 2026) suit la règle des autres pages :
 * « NIVEX Repassage — … », 150 à 160 caractères, repassage à domicile,
 * Montréal et Rive-Sud.
 */

export type SeoPage =
  | "home" | "tarifs" | "montreal" | "presentation" | "reserver" | "abonnement" | "conditions" | "confidentialite"
  | "reservation" | "subscription" | "notFound" | "optOut" | "pro" | "collecte" | "collecteReserver"
  | "collecteAbonnement" | "nettoyage";

type SeoText = {
  title: string;
  description: string;
  /** L'accueil seul : sa description quand l'un des quartiers qu'elle nomme n'est plus desservi. */
  fallback?: string;
};

export const seoFr: Record<SeoPage, SeoText> = {
  home: {
    title: "NIVEX Repassage à domicile — Montréal et Rive-Sud",
    /* Dictée par l'artisan, le 13 novembre 2026 ; la collecte et livraison
       en tête depuis le 6 décembre 2026, à sa demande. */
    description: "Collecte et livraison ou repassage à domicile à Montréal (Westmount, Outremont, L'Île-des-Sœurs, centre-ville) et sur la Rive-Sud (Saint-Lambert, Brossard, Longueuil).",
    /* {plan} : le plus bas montant par cycle. */
    fallback: "NIVEX, repassage à domicile à Montréal et sur la Rive-Sud, ou collecte et livraison de vos vêtements. Abonnements dès {plan} par cycle, réservation en ligne.",
  },
  tarifs: {
    title: "NIVEX Repassage — Tarifs et abonnements",
    /* {from} et {to} : le plus bas et le plus haut montant par cycle ; {min}
       et {price} : la séance d'essai. */
    description: "Tarifs du repassage à domicile à Montréal et sur la Rive-Sud\u00a0: abonnements de {from} à {to} par cycle, séance de {min} à {price}, prix des pièces à l'unité.",
  },
  montreal: {
    title: "NIVEX Repassage à domicile à Montréal",
    description: "Repassage à domicile à Montréal comme sur la Rive-Sud\u00a0: NIVEX repasse vos vêtements et votre literie chez vous, dans tous les quartiers de l'île, à votre heure.",
  },
  presentation: {
    title: "NIVEX Repassage — La présentation en vidéo",
    description: "La présentation de NIVEX en vidéo\u00a0: le repassage à domicile à Montréal et sur la Rive-Sud, avec l'équipement professionnel apporté chez vous, en une minute.",
  },
  reserver: {
    title: "NIVEX Repassage — Réserver une séance",
    description: "Réservez une séance de repassage à domicile à Montréal ou sur la Rive-Sud\u00a0: choisissez votre créneau en ligne, la confirmation part aussitôt par courriel.",
  },
  abonnement: {
    title: "NIVEX Repassage — S'abonner",
    description: "Abonnement de repassage à domicile à Montréal et sur la Rive-Sud\u00a0: choisissez votre formule, votre jour et votre heure\u202f; vos visites se suivent au même rythme.",
  },
  conditions: {
    title: "NIVEX Repassage — Conditions d'utilisation",
    description: "Conditions d'utilisation de NIVEX, repassage à domicile à Montréal et sur la Rive-Sud\u00a0: réservation, annulation, abonnements, paiement et zones desservies.",
  },
  confidentialite: {
    title: "NIVEX Repassage — Politique de confidentialité",
    description: "Politique de confidentialité de NIVEX, repassage à domicile à Montréal et sur la Rive-Sud\u00a0: données recueillies, usages, durées de conservation et vos droits.",
  },
  reservation: {
    title: "NIVEX Repassage — Gérer ma réservation",
    description: "Gérez votre réservation de repassage à domicile NIVEX, à Montréal ou sur la Rive-Sud\u00a0: date, heure, adresse, et annulation en ligne dans le délai prévu.",
  },
  subscription: {
    title: "NIVEX Repassage — Gérer mes visites",
    description: "Gérez vos visites d'abonné NIVEX, repassage à domicile à Montréal et sur la Rive-Sud\u00a0: prochaines dates, déplacement ou annulation jusqu'à 23 h 59 la veille.",
  },
  notFound: {
    title: "NIVEX Repassage — Page introuvable",
    description: "Cette page n'existe pas ou plus. NIVEX, repassage à domicile à Montréal et sur la Rive-Sud\u00a0: retrouvez l'accueil, les tarifs et la réservation en ligne.",
  },
  optOut: {
    title: "NIVEX Repassage — Ne pas compter ce navigateur",
    description: "Retirer ce navigateur du décompte des visites de NIVEX, service de repassage à domicile à Montréal et sur la Rive-Sud. Cette page est réservée à l'artisan.",
  },
  pro: {
    title: "Presseur en renfort pour nettoyeurs à Montréal | NIVEX Pro",
    description: "Presseur expérimenté en atelier, le soir, le vendredi et le dimanche. 30\u00a0$/h ponctuel, 28\u00a0$/h en contrat, 1re séance à 25\u00a0$/h. Montréal et Rive-Sud.",
  },
  collecte: {
    title: "Collecte et livraison de repassage à Montréal et sur la Rive-Sud | NIVEX",
    description: "Repassage professionnel et pliage sur carton. Prêts à ranger en {hours}, ou en {days} avec nettoyage. Collecte et livraison, Montréal et Rive-Sud.",
  },
  collecteReserver: {
    title: "Réserver une collecte de repassage | NIVEX",
    description: "Réservez la collecte de vos vêtements\u00a0: repassage professionnel, livrés en {hours}, ou en {days} avec nettoyage. Montréal et Rive-Sud.",
  },
  collecteAbonnement: {
    title: "Abonnement collecte de repassage | NIVEX",
    description: "Abonnez-vous à la collecte\u00a0: vos chemises ramassées, repassées et rapportées chaque semaine, le même jour, à la même heure. Montréal et Rive-Sud.",
  },
  nettoyage: {
    title: "NIVEX Repassage — Nettoyage à la pièce",
    description: "Nettoyage de vos vêtements et de votre linge de maison, à la pièce, avec notre repassage à domicile et notre collecte. Grille publiée, Montréal et Rive-Sud.",
  },
};

export const seoEn: Record<SeoPage, SeoText> = {
  home: {
    title: "NIVEX In-Home Ironing — Montreal and South Shore",
    description: "Pickup and delivery or in-home ironing in Montreal (Westmount, Outremont, Nuns' Island, Downtown) and on the South Shore (Saint-Lambert, Brossard, Longueuil).",
    fallback: "NIVEX, in-home ironing in Montreal and on the South Shore, or pickup and delivery of your clothes. Subscriptions from {plan} per cycle, all booked online.",
  },
  tarifs: {
    title: "NIVEX In-Home Ironing — Prices and subscriptions",
    description: "Prices for in-home ironing in Montreal and on the South Shore: subscriptions from {from} to {to} per cycle, a session of {min} for {price}, and single pieces.",
  },
  montreal: {
    title: "NIVEX In-Home Ironing in Montreal",
    description: "In-home ironing in Montreal, just as on the South Shore: NIVEX presses your clothes and bed linen in your home, in every one of the island's neighbourhoods.",
  },
  presentation: {
    title: "NIVEX In-Home Ironing — Video introduction",
    description: "NIVEX's video introduction: in-home ironing in Montreal and on the South Shore, with professional equipment brought to your home, in one minute (in French).",
  },
  reserver: {
    title: "NIVEX In-Home Ironing — Book a session",
    description: "Book an in-home ironing session in Montreal or on the South Shore: pick your time slot online, and the confirmation is sent to you by email right away.",
  },
  abonnement: {
    title: "NIVEX In-Home Ironing — Subscribe",
    description: "In-home ironing subscription in Montreal and on the South Shore: choose your plan, your day and your time once, and your visits follow at the same pace.",
  },
  conditions: {
    title: "NIVEX In-Home Ironing — Terms of use",
    description: "Terms of use of NIVEX, in-home ironing in Montreal and on the South Shore: booking, cancellation, subscriptions, payment, travel fees and the areas we serve.",
  },
  confidentialite: {
    title: "NIVEX In-Home Ironing — Privacy policy",
    description: "Privacy policy of NIVEX, in-home ironing in Montreal and on the South Shore: the data we collect, how it is used, how long it is kept and your rights.",
  },
  reservation: {
    title: "NIVEX In-Home Ironing — Manage my booking",
    description: "Manage your NIVEX in-home ironing booking in Montreal or on the South Shore: the date, time and address, and online cancellation within the notice period.",
  },
  subscription: {
    title: "NIVEX In-Home Ironing — Manage my visits",
    description: "Manage your NIVEX subscriber visits, in-home ironing in Montreal and on the South Shore: upcoming dates, moving or cancelling until 11:59 pm the day before.",
  },
  notFound: {
    title: "NIVEX In-Home Ironing — Page not found",
    description: "This page does not exist, or no longer does. NIVEX, in-home ironing in Montreal and on the South Shore: find the home page, prices and online booking.",
  },
  optOut: {
    title: "NIVEX In-Home Ironing — Don't count this browser",
    description: "Remove this browser from the NIVEX visit count, the in-home ironing service in Montreal and on the South Shore. This page is meant for the craftsman only.",
  },
  pro: {
    title: "Pressing staff for dry cleaners in Montreal | NIVEX Pro",
    description: "Experienced presser in your plant, evenings, Fridays and Sundays. $30/h on demand, $28/h on contract, first session at $25/h. Montreal and South Shore.",
  },
  collecte: {
    title: "Ironing pickup and delivery in Montreal and the South Shore | NIVEX",
    description: "Professional pressing, folded on card. Ready to put away in {hours}, or {days} with cleaning. Pickup and delivery in Montreal and the South Shore.",
  },
  collecteReserver: {
    title: "Book an ironing pickup | NIVEX",
    description: "Book a pickup for your clothes: professional pressing, delivered in {hours}, or {days} with cleaning. Montreal and the South Shore.",
  },
  collecteAbonnement: {
    title: "Ironing pickup subscription | NIVEX",
    description: "Subscribe to pickup: your shirts picked up, pressed and brought back every week, on the same day, at the same time. Montreal and the South Shore.",
  },
  nettoyage: {
    title: "NIVEX In-Home Ironing — Cleaning by the piece",
    description: "Cleaning for your clothes and household linen, by the piece, alongside our in-home ironing and pickup service. Published prices, Montreal and the South Shore.",
  },
};

/* L'espace artisan, en français seulement, et jamais indexé. */
export const seoAdmin = {
  title: "NIVEX Repassage — Espace artisan",
  login: "NIVEX Repassage — Connexion à l'espace artisan",
  description: "Espace artisan de NIVEX, repassage à domicile à Montréal et sur la Rive-Sud\u00a0: rendez-vous, abonnés, messages, visites, réglages, zones et frais de déplacement.",
};

/** Le nom du catalogue des abonnements et de la séance d'essai, dans la fiche LocalBusiness. */
export function catalogName(locale: string): string {
  return locale === "en" ? "Subscriptions and trial session" : "Abonnements et séance d'essai";
}

export function getSeo(locale: string): Record<SeoPage, SeoText> {
  return locale === "en" ? seoEn : seoFr;
}
