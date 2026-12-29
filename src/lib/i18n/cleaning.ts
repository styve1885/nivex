/*
 * Les textes de la page du nettoyage (/fr/nettoyage, /en/cleaning,
 * 29 décembre 2026), hors des dictionnaires comme ceux de la collecte : seule
 * la page, rendue au serveur, les lit.
 *
 * Aucun chiffre n'y est écrit : la grille, les délais, l'express et la reprise
 * viennent de lib/cleaning-shared.ts ; les formules d'abonnement, de leur clé
 * (`planName`) ; les frais de collecte, de l'onglet Collectes. Le nettoyeur
 * partenaire n'est jamais nommé.
 */

export type CleaningText = {
  eyebrow: string;
  title: string;
  lede: string;
  /** Au-dessus de la grille. */
  taxNote: string;
  /** À côté de chaque prix. */
  plusTax: string;
  priceHeader: string;
  itemHeader: string;
  conditionsTitle: string;
  /** {days} : « 3 à 4 jours ouvrables » ; {express} : « 24 à 48 h » ; {percent} : « 20 % ». */
  delay: string;
  /** {plans} : « Premium Plus, VIP et Prestige ». */
  subscribers: string;
  /** {feeA}, {feeB}, {free} : depuis l'onglet Collectes ; {pickup} : le lien vers la page collecte. */
  pickup: string;
  pickupLink: string;
  shirts: string;
  /** {days} : « 5 jours ». */
  redo: string;
  ctaPickup: string;
  ctaContact: string;
  and: string;
  /** Le lien de Tarifs et de la collecte : {link} porte `linkText`. */
  elsewhere: string;
  linkText: string;
};

export const cleaningFr: CleaningText = {
  eyebrow: "Nettoyage",
  title: "Le nettoyage de vos vêtements, à la pièce.",
  lede: "En complément du repassage, nous prenons en charge le nettoyage de vos vêtements et de votre linge de maison. Chaque pièce a son prix, publié ci-dessous.",
  taxNote: "Prix avant taxes (TPS et TVQ en sus)",
  plusTax: "+ taxes",
  priceHeader: "Prix",
  itemHeader: "Pièce",
  conditionsTitle: "Conditions",
  delay: "Délai\u00a0: {days}. Express en {express}\u00a0: +{percent}.",
  subscribers: "Abonnés {plans}\u00a0: vêtements emportés pendant une séance et rapportés à la séance suivante, sans frais de livraison.",
  pickup: "Sinon, ou pour un retour plus rapide\u00a0: collecte et livraison aux tarifs de la {pickup} (zone A {feeA}, zone B {feeB}, gratuite dès {free}), plus taxes.",
  pickupLink: "page collecte",
  shirts: "Chemises\u00a0: cols et poignets prétraités. Sur une tache ancienne, le résultat peut varier\u00a0; nous vous prévenons avant tout traitement spécial.",
  redo: "Reprise gratuite si un problème est signalé dans les {days} suivant le retour.",
  ctaPickup: "Réserver une collecte",
  ctaContact: "Nous écrire",
  and: " et ",
  elsewhere: "Nous nettoyons aussi vos vêtements, à la pièce : {link}.",
  linkText: "voir la grille du nettoyage",
};

export const cleaningEn: CleaningText = {
  eyebrow: "Cleaning",
  title: "Cleaning for your clothes, by the piece.",
  lede: "Alongside pressing, we take care of cleaning your clothes and household linen. Each piece has its own price, published below.",
  taxNote: "Prices before taxes (GST and QST extra)",
  plusTax: "+ taxes",
  priceHeader: "Price",
  itemHeader: "Piece",
  conditionsTitle: "Conditions",
  delay: "Turnaround: {days}. Express in {express}: +{percent}.",
  subscribers: "{plans} subscribers: clothes taken during a session and brought back at the next one, with no delivery fee.",
  pickup: "Otherwise, or for a faster return: pickup and delivery at the rates on the {pickup} (zone A {feeA}, zone B {feeB}, free from {free}), plus taxes.",
  pickupLink: "pickup page",
  shirts: "Shirts: collars and cuffs pre-treated. On an old stain, results may vary; we let you know before any special treatment.",
  redo: "Free redo if a problem is reported within {days} of the return.",
  ctaPickup: "Book a pickup",
  ctaContact: "Write to us",
  and: " and ",
  elsewhere: "We also clean your clothes, by the piece: {link}.",
  linkText: "see the cleaning prices",
};

export const getCleaningText = (locale: "fr" | "en"): CleaningText => (locale === "en" ? cleaningEn : cleaningFr);

/** Le chemin de la page dans une langue. */
export const cleaningPath = (locale: "fr" | "en") => `/${locale}/${locale === "en" ? "cleaning" : "nettoyage"}`;
