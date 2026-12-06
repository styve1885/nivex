import type { Settings } from "./settings";
import { formatMoney } from "./time";
import type { Dict } from "./i18n";
import {
  INSTALL_MINUTES, MIN_SESSION_MINUTES, PACKUP_MINUTES, PIECES_PER_HOUR, SUBSCRIBER_HOURLY_DISCOUNT_CENTS,
} from "./brand";
import { zoneFeeCents, type Zone } from "./travel";

/**
 * La grille tarifaire.
 *
 * Une offre se décrit par sa durée, jamais par son prix : le montant découle
 * du taux horaire en vigueur, réglé depuis l'espace artisan. C'est ce qui
 * garantit qu'une grille publiée sur Facebook et le devis calculé par le
 * tunnel de réservation ne se contrediront jamais.
 *
 * Les prix à la pièce, eux, sont fixes : ils s'appliquent à un ajout ponctuel,
 * pas à un panier, et ne suivent donc pas le taux horaire.
 *
 * Aucune offre n'écrit de quantité : le volume d'une durée se lit de
 * `capacityPieces`, le seul chiffre de pièces du site. Un « 10 à 15 pièces »
 * écrit ici finirait par contredire le « jusqu'à 18 pièces » de la FAQ.
 */

type Text = { name: string; tag?: string; detail: string };

/**
 * Ce que la page Tarifs publie en plus des abonnements, de la séance de deux
 * heures et des pièces à l'unité.
 *
 * Les séances, les forfaits, les ajouts, le contenu d'une séance et la
 * comparaison avec le repassage de ménage ont quitté la vitrine le
 * 23 octobre 2026 : le site ne vend plus que les abonnements, la séance
 * d'essai et les pièces à l'unité. Leurs définitions restent ici, leurs
 * textes dans i18n/retired.ts, pour pouvoir les remettre : il suffit de
 * repasser leur drapeau à `true` (voir RetiredSections). Le tunnel, lui, ne
 * les a jamais réservés : une offre se vendait au temps.
 */
export const PUBLISHED: Record<"contents" | "difference" | "blocks" | "bundles" | "addons", boolean> = {
  contents: false, difference: false, blocks: false, bundles: false, addons: false,
};

export type Offer = { key: string; minutes: number; fr: Text; en: Text };

/** Blocs horaires : vous réservez du temps, nous le remplissons. */
export const BLOCKS: Offer[] = [
  {
    key: "decouverte", minutes: 120,
    fr: { name: "Exécutif & Découverte",
          detail: "Les chemises, pantalons et vestons de la semaine, ou une première séance pour faire connaissance." },
    en: { name: "Executive & Discovery",
          detail: "The week's shirts, trousers and jackets, or a first session to get acquainted." },
  },
  {
    key: "famille", minutes: 180,
    fr: { name: "Famille & Scolaire",
          detail: "Chemises, pantalons et uniformes scolaires de toute la maisonnée." },
    en: { name: "Family & School",
          detail: "Shirts, trousers and school uniforms for the whole household." },
  },
  {
    key: "prestige", minutes: 240,
    fr: { name: "Garde-robe Prestige",
          detail: "Chemises, pantalons, vestons et linge de maison : la garde-robe entière remise en ordre." },
    en: { name: "Prestige Wardrobe",
          detail: "Shirts, trousers, jackets and household linen: the whole wardrobe put back in order." },
  },
];

/** Forfaits composés : un panier type, déjà chiffré. */
export const BUNDLES: Offer[] = [
  {
    key: "grand-foyer", minutes: 180,
    fr: { name: "Grand Foyer", tag: "Familles, lits multiples",
          detail: "Parures complètes et linge de maison : draps-housses, housses de couette, taies, nappes et serviettes." },
    en: { name: "Full Household", tag: "Families, several beds",
          detail: "Complete bed sets and household linen: fitted sheets, duvet covers, pillowcases, tablecloths and napkins." },
  },
  {
    key: "reception", minutes: 120,
    fr: { name: "Prestige Réception", tag: "Linge délicat",
          detail: "Parures haut de gamme et grandes nappes de réception. Lin, coton d'Égypte, broderies : vapeur sans contact." },
    en: { name: "Reception Linen", tag: "Delicate linen",
          detail: "Fine bed sets and large dining tablecloths. Linen, Egyptian cotton, embroidery: contactless steam." },
  },
  {
    key: "duo", minutes: 120,
    fr: { name: "Duo Garde-robe & Literie", tag: "Vêtements et lit",
          detail: "Vêtements courants et parures complètes — la chambre entière en une visite." },
    en: { name: "Wardrobe & Bedding Duo", tag: "Clothes and bed",
          detail: "Everyday garments and complete bed sets — the whole bedroom in one visit." },
  },
  {
    key: "rentree", minutes: 120,
    fr: { name: "Rentrée & Écoles privées", tag: "Enfants, scolaire",
          detail: "Les uniformes de la semaine pour toute la fratrie. Jupes plissées, chemises, blazers, sur cintres numérotés." },
    en: { name: "Back to School", tag: "Children, uniforms",
          detail: "The week's uniforms for all the children. Pleated skirts, shirts, blazers, on numbered hangers." },
  },
  {
    key: "affaires", minutes: 180,
    fr: { name: "Garde-robe Affaires", tag: "Professionnels",
          detail: "Chemises, complets et pantalons, amidon léger sur cols et poignets compris." },
    en: { name: "Business Wardrobe", tag: "Professionals",
          detail: "Shirts, suits and trousers, light starch on collars and cuffs included." },
  },
];

/** Ajouts : ils se greffent à une séance déjà réservée, sans second déplacement. */
export const ADDONS: Offer[] = [
  {
    key: "douce-nuit", minutes: 90,
    fr: { name: "Pack Douce Nuit", tag: "Solo ou couple",
          detail: "Parures complètes : draps-housses, housses de couette et taies." },
    en: { name: "Good Night Pack", tag: "Single or couple",
          detail: "Complete bed sets: fitted sheets, duvet covers and pillowcases." },
  },
  {
    key: "panier-bebe", minutes: 60,
    fr: { name: "Panier Bébé", tag: "Tout-petits",
          detail: "Pièces bébé ou enfant : bodys, pyjamas, draps de berceau, gigoteuses." },
    en: { name: "Baby Basket", tag: "Little ones",
          detail: "Baby or toddler pieces: bodysuits, pyjamas, crib sheets, sleep sacks." },
  },
  {
    key: "enfant-plus", minutes: 60,
    fr: { name: "Enfant supplémentaire", tag: "Forfait Rentrée",
          detail: "Les ensembles d'uniforme d'un troisième enfant et au-delà." },
    en: { name: "Additional Child", tag: "Back to School package",
          detail: "The uniform sets of a third child and beyond." },
  },
  {
    key: "prolongation", minutes: 60,
    fr: { name: "Prolongation", tag: "Décidée sur place",
          detail: "Une heure de plus, si le panier est plus gros que prévu." },
    en: { name: "Extra hour", tag: "Decided on the spot",
          detail: "One more hour, if the basket turns out bigger than expected." },
  },
];

/* ============================ Prix à la pièce ============================ */

/**
 * Une pièce à l'unité. La clé est ce que le tunnel envoie et ce que la
 * réservation garde : elle ne change jamais, même si le libellé change.
 * `toCents` : le haut de la fourchette d'une pièce au prix variable.
 */
export type UnitPrice = { key: string; cents: number; toCents?: number; fr: string; en: string };

export const UNIT_LINEN: UnitPrice[] = [
  { key: "parure-grand-lit", cents: 2800, fr: "Parure Queen ou King complète", en: "Complete Queen or King set" },
  { key: "parure-lit", cents: 2200, fr: "Parure simple ou double complète", en: "Complete single or double set" },
  { key: "housse-couette", cents: 1400, fr: "Housse de couette seule", en: "Duvet cover alone" },
  { key: "drap", cents: 800,  fr: "Drap plat ou drap-housse", en: "Flat sheet or fitted sheet" },
  { key: "nappe", cents: 1200, toCents: 1800, fr: "Nappe de réception", en: "Dining tablecloth" },
  { key: "berceau", cents: 600,  fr: "Draps de berceau et gigoteuse", en: "Crib sheets and sleep sack" },
  { key: "serviette", cents: 300,  fr: "Serviette de table", en: "Table napkin" },
];

export const UNIT_GARMENTS: UnitPrice[] = [
  { key: "complet-2", cents: 3000, fr: "Complet 2 pièces (veston, pantalon)", en: "Two-piece suit (jacket, trousers)" },
  { key: "complet-3", cents: 4000, fr: "Complet 3 pièces (veston, gilet, pantalon)", en: "Three-piece suit (jacket, waistcoat, trousers)" },
  { key: "robe-soiree", cents: 3500, toCents: 4500, fr: "Robe de soirée ou cocktail", en: "Evening or cocktail dress" },
  { key: "robe-gala", cents: 6500, toCents: 8500, fr: "Robe de gala, cérémonie ou mariée", en: "Gala, ceremony or wedding dress" },
  { key: "manteau", cents: 3200, fr: "Manteau en laine ou cachemire", en: "Wool or cashmere coat" },
  { key: "chemise-soie-lin", cents: 1000, fr: "Chemise en soie pure ou en lin pur", en: "Pure silk or pure linen shirt" },
  { key: "chemise-enfant", cents: 500,  fr: "Chemise ou robe d'enfant", en: "Child's shirt or dress" },
];

/** Toutes les pièces à l'unité, linge puis vêtements : l'ordre de la page Tarifs. */
export const UNIT_PRICES: UnitPrice[] = [...UNIT_LINEN, ...UNIT_GARMENTS];

/** Une pièce à l'unité par sa clé, ou rien si la clé n'existe pas (ou plus). */
export function unitByKey(key: string): UnitPrice | undefined {
  return UNIT_PRICES.find((u) => u.key === key);
}

/* ============================ Abonnements ============================ */

export type Plan = {
  key: string;
  /** Le mot de l'adresse (`/abonnement?formule=…`), tiré du nom du jour. */
  slug: string;
  /** Visites par cycle : c'est ce nombre, effectué, qui fait un « mois ». */
  visits: number;
  minutesPerVisit: number;
  /** Rythme des visites, en semaines : 1 chaque semaine, 2 aux deux semaines… */
  everyWeeks: number;
  /* `short` : la même formule en une ligne, pour l'accueil et le tunnel. */
  fr: { name: string; detail: string; short: string };
  en: { name: string; detail: string; short: string };
};

/*
 * Les formules, de la plus légère à la plus complète. La clé est un
 * identifiant interne, jamais un nom : elle vit dans les liens
 * (`/abonnement?formule=…`) et dans chaque abonnement en base, et une clé ne
 * désigne jamais deux formules. Le 1er novembre 2026, les quatre formules
 * d'alors ont changé de nom sans changer de clé — « essentiel » est devenue
 * Premium, « confort » Premium Plus, « executif » VIP, « grande-famille »
 * Prestige — et le nouvel Essentiel a reçu une clé neuve, `essentiel-2h`.
 * Un lien imprimé ou envoyé avant ouvre donc toujours la même formule, au
 * même rythme, sous son nouveau nom. Les abonnés gardent leur prix et leur
 * rythme, figés dans leur ligne ; seul le nom affiché suit, et la base
 * avec lui (`formules-2026-11`, lib/db.ts).
 *
 * Les liens du site portent le `slug`, pour que l'adresse dise le nom du
 * jour (`?formule=premium`) ; une ancienne clé y est encore comprise
 * (`planFromParam`). Le nouvel Essentiel n'a jamais le mot « essentiel » :
 * un ancien lien `?formule=essentiel` ouvre toujours le Premium.
 */
export const PLANS: Plan[] = [
  {
    key: "essentiel-2h", slug: "essentiel-2h", visits: 1, minutesPerVisit: 120, everyWeeks: 4,
    fr: { name: "Essentiel", detail: "1 visite de 2 h toutes les quatre semaines — les chemises et les pantalons du mois.",
          short: "1 visite de 2 h toutes les 4 semaines" },
    en: { name: "Essential", detail: "One 2-hour visit every four weeks — the month's shirts and trousers.",
          short: "One 2-hour visit every 4 weeks" },
  },
  {
    key: "essentiel", slug: "premium", visits: 1, minutesPerVisit: 180, everyWeeks: 4,
    fr: { name: "Premium", detail: "1 visite de 3 h toutes les quatre semaines — les vêtements du mois et les draps de la maison.",
          short: "1 visite de 3 h toutes les 4 semaines" },
    en: { name: "Premium", detail: "One 3-hour visit every four weeks — the month's clothes and the household sheets.",
          short: "One 3-hour visit every 4 weeks" },
  },
  {
    key: "confort", slug: "premium-plus", visits: 2, minutesPerVisit: 120, everyWeeks: 2,
    fr: { name: "Premium Plus", detail: "2 visites de 2 h, aux deux semaines — le linge de tous les jours tenu à jour.",
          short: "2 visites de 2 h, aux deux semaines" },
    en: { name: "Premium Plus", detail: "Two 2-hour visits, every other week — everyday clothes kept current.",
          short: "Two 2-hour visits, every other week" },
  },
  {
    key: "executif", slug: "vip", visits: 4, minutesPerVisit: 120, everyWeeks: 1,
    fr: { name: "VIP", detail: "4 visites de 2 h, une par semaine — la garde-robe de travail tenue à jour.",
          short: "4 visites de 2 h, une par semaine" },
    en: { name: "VIP", detail: "Four 2-hour visits, one a week — the work wardrobe kept current.",
          short: "Four 2-hour visits, one a week" },
  },
  {
    key: "grande-famille", slug: "prestige", visits: 4, minutesPerVisit: 180, everyWeeks: 1,
    fr: { name: "Prestige", detail: "4 visites de 3 h, une par semaine — vêtements, uniformes et literie de toute la maison.",
          short: "4 visites de 3 h, une par semaine" },
    en: { name: "Prestige", detail: "Four 3-hour visits, one a week — clothes, uniforms and bedding for the whole house.",
          short: "Four 3-hour visits, one a week" },
  },
];

/**
 * La formule que désigne un `?formule=` : son mot d'adresse, ou, pour un lien
 * d'avant le 1er novembre 2026, sa clé. Rien si le mot n'est à personne.
 */
export function planFromParam(v: string | null | undefined): Plan | null {
  if (!v) return null;
  return PLANS.find((p) => p.slug === v) ?? PLANS.find((p) => p.key === v) ?? null;
}

/* ============================ Calculs ============================ */

/**
 * La séance qui se réserve en ligne : la durée minimale réglée, deux heures
 * par défaut, jamais moins. C'est la seule séance ponctuelle du tunnel ; une
 * heure de plus se décide sur place, au taux horaire.
 */
export function sessionLength(s: Pick<Settings, "minMinutes">): number {
  return Math.max(s.minMinutes, MIN_SESSION_MINUTES);
}

/** Son prix plein, au taux horaire en vigueur : 110 $ à 55 $ l'heure. */
export function sessionPriceCents(s: Pick<Settings, "minMinutes" | "hourlyRate">): number {
  return Math.round((sessionLength(s) / 60) * s.hourlyRate);
}

/** Montant d'une offre, au taux horaire en vigueur. */
export function offerCents(o: Offer, s: Settings): number {
  return Math.round((o.minutes / 60) * s.hourlyRate);
}

/** Le même montant, au prix de la première séance (sans jamais le dépasser). */
export function firstTimeCents(o: Offer, s: Settings): number {
  return Math.min(offerCents(o, s), s.firstSessionCents);
}

/**
 * Le prix de la première séance d'un nouveau client (6 décembre 2026 : 50 $),
 * jamais au-dessus du prix plein de la séance d'essai.
 */
export function firstSessionPriceCents(s: Pick<Settings, "minMinutes" | "hourlyRate" | "firstSessionCents">): number {
  return Math.min(sessionPriceCents(s), s.firstSessionCents);
}

/**
 * Remplit {first} (le prix de la première séance) et {price} (le prix plein
 * de la séance d'essai) d'un texte de l'offre, depuis les réglages.
 */
export function fillFirst(text: string, s: Pick<Settings, "minMinutes" | "hourlyRate" | "firstSessionCents" | "currency">, locale: "fr" | "en"): string {
  return text
    .replaceAll("{first}", formatMoney(firstSessionPriceCents(s), s.currency, locale))
    .replaceAll("{price}", formatMoney(sessionPriceCents(s), s.currency, locale));
}

/**
 * Montant d'un cycle d'abonnement : ses heures au tarif abonné, soit le taux
 * horaire moins `SUBSCRIBER_HOURLY_DISCOUNT_CENTS`, arrondi au multiple de
 * 5 $ le plus proche. À 55 $ l'heure : 100, 150, 200, 400 et 600 $.
 */
export function planCents(p: Plan, s: Pick<Settings, "hourlyRate">): number {
  const rate = Math.max(0, s.hourlyRate - SUBSCRIBER_HOURLY_DISCOUNT_CENTS);
  return Math.round(((p.visits * p.minutesPerVisit / 60) * rate) / 500) * 500;
}

/** Le plus bas montant par cycle de la gamme — le « à partir de » annoncé. */
export function cheapestPlanCents(s: Pick<Settings, "hourlyRate">): number {
  return Math.min(...PLANS.map((p) => planCents(p, s)));
}

/** Montant du même volume, sans abonnement. */
export function planFullCents(p: Plan, s: Pick<Settings, "hourlyRate">): number {
  return Math.round((p.visits * p.minutesPerVisit / 60) * s.hourlyRate);
}

/** Le volume d'une formule sur un cycle : ses visites, à la capacité de leur durée. */
export function planPieces(p: Pick<Plan, "visits" | "minutesPerVisit">): number {
  return p.visits * capacityPieces(p.minutesPerVisit);
}

export type CycleTravel = { plan: Plan; planCents: number; feeCents: number; travelCents: number };

/**
 * Un cycle de chaque formule dans une zone qui facture le déplacement : le
 * montant de la formule, puis les frais de chaque visite selon sa durée.
 * Le même calcul que la souscription (`quoteCycle`), au taux du jour ; la
 * page Tarifs et /llms.txt l'écrivent pour chaque zone payante.
 */
export function cycleTravel(zone: Zone, s: Pick<Settings, "hourlyRate">): CycleTravel[] {
  return PLANS.map((plan) => {
    const feeCents = zoneFeeCents(zone, plan.minutesPerVisit);
    return { plan, planCents: planCents(plan, s), feeCents, travelCents: feeCents * plan.visits };
  });
}

/** « VIP : 400 $ + 60 $ de déplacement, soit 4 visites × 15 $ ». */
export function cycleTravelText(
  c: CycleTravel, t: Dict, locale: "fr" | "en", money: (cents: number) => string,
): string {
  const terms = t.tarifs.terms;
  const name = locale === "en" ? c.plan.en.name : c.plan.fr.name;
  if (c.travelCents <= 0) return terms.cycleLineFree.replace("{plan}", name).replace("{price}", money(c.planCents));
  const visits = c.plan.visits === 1 ? terms.visitOne : terms.visitMany.replace("{n}", String(c.plan.visits));
  return terms.cycleLine
    .replace("{plan}", name)
    .replace("{price}", money(c.planCents))
    .replace("{travel}", money(c.travelCents))
    .replace("{visits}", visits)
    .replace("{fee}", money(c.feeCents));
}

/**
 * Jusqu'à combien de pièces tiennent dans une séance de cette durée :
 * 18 en deux heures, 27 en trois. Arrondi vers le bas — on promet ce qu'on
 * tient. Le texte l'accompagne toujours de « selon la taille, le type et la
 * matière des vêtements ».
 */
export function capacityPieces(minutes: number): number {
  return Math.max(0, Math.floor((minutes * PIECES_PER_HOUR) / 60));
}

/** Le temps de repassage d'une séance : sa durée, moins l'installation et le rangement. */
export function ironingMinutes(minutes: number): number {
  return Math.max(0, minutes - INSTALL_MINUTES - PACKUP_MINUTES);
}

export type Phase = { start: Date; end: Date };

/**
 * Les trois temps d'une séance, tels que l'espace artisan les affiche. Sans
 * dépendance : l'onglet Rendez-vous, un composant client, s'en sert.
 *
 * Aujourd'hui : installation pendant les cinq premières minutes, repassage,
 * rangement pendant les cinq dernières. Dans l'ancien déroulement
 * (`setupMinutes` > 0), l'installation précède la séance, le rangement la
 * suit, et tout le temps réservé est du repassage.
 */
export function sessionPhases(startsAt: Date, endsAt: Date, setupMinutes: number): {
  install: Phase; ironing: Phase; packup: Phase; ironingMinutes: number;
} {
  const s = startsAt.getTime(), e = endsAt.getTime();
  const at = (ms: number) => new Date(ms);
  if (setupMinutes > 0) {
    return {
      install: { start: at(s - setupMinutes * 60_000), end: at(s) },
      ironing: { start: at(s), end: at(e) },
      packup: { start: at(e), end: at(e + setupMinutes * 60_000) },
      ironingMinutes: Math.round((e - s) / 60_000),
    };
  }
  const a = s + INSTALL_MINUTES * 60_000, b = Math.max(a, e - PACKUP_MINUTES * 60_000);
  return {
    install: { start: at(s), end: at(a) },
    ironing: { start: at(a), end: at(b) },
    packup: { start: at(b), end: at(e) },
    ironingMinutes: Math.round((b - a) / 60_000),
  };
}


/**
 * Les offres que le tunnel peut encore produire : aucune plus courte que la
 * durée minimale réglée. Une séance de deux heures affichée sous « minimum
 * 3 heures » se réserverait trois heures, au prix de trois.
 */
export function bookableOffers(offers: Offer[], s: Settings): Offer[] {
  return offers.filter((o) => o.minutes >= s.minMinutes);
}

/** Précisions de métier, par prestation du moteur. Aucune ne compte de pièces. */
export const CADENCE_NOTE: Record<string, { fr: string; en: string }> = {
  shirt:    { fr: "Col, empiècement, poignets, manches, corps — dans cet ordre, toujours.",
              en: "Collar, yoke, cuffs, sleeves, body — in that order, always." },
  linen:    { fr: "Pliage hôtelier compris, arêtes vives, prêt pour l'armoire.",
              en: "Hotel folding included, sharp edges, ready for the cupboard." },
  "linen-xl": { fr: "Les grandes largeurs demandent un second passage sur la table. Comptées à part.",
              en: "The wide sizes need a second pass on the board. Counted separately." },
  trousers: { fr: "L'arête existante est suivie, jamais recréée.",
              en: "The existing crease is followed, never recreated." },
  uniform:  { fr: "Ensemble haut et bas, rendu sur cintres numérotés par enfant.",
              en: "Top and bottom together, returned on hangers numbered per child." },
  delicate: { fr: "Vapeur sans contact ou pattemouille, selon ce que la fibre exige.",
              en: "Contactless steam or a pressing cloth, as the fibre requires." },
  suit:     { fr: "Remise en forme des épaules, marquage du pli. Sans lustrage, jamais.",
              en: "Shoulders reshaped, crease marked. Never any shine." },
};
