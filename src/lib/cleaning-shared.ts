/**
 * Le nettoyage (29 décembre 2026, demande de l'artisan) : un service
 * secondaire, confié à un nettoyeur partenaire que le site ne nomme jamais.
 * La grille, les extras, l'express, les taxes et le montant d'une commande,
 * sans dépendance : la page publique, le formulaire de collecte et l'admin
 * l'importent.
 *
 * Les prix sont ceux de l'artisan, avant taxes. Comme les prix à la pièce
 * des séances (`UNIT_PRICES`), ce sont des constantes : ils ne suivent pas le
 * taux horaire. Une commande garde les prix du jour où l'article y est entré
 * (`freezeCleaning`), si bien qu'une grille changée ne réécrit pas une
 * commande passée.
 *
 * Le coût du nettoyeur (`costCents`) ne sert qu'à l'artisan, pour suivre sa
 * marge : il ne paraît dans aucun texte au client, ni facture, ni courriel.
 */

export type CleaningGroupKey = "tops" | "suits" | "bottoms" | "dresses" | "coats" | "accessories" | "home" | "extras";

export type CleaningItem = { key: string; fr: string; en: string; cents: number };
export type CleaningGroup = { key: CleaningGroupKey; fr: string; en: string; items: CleaningItem[] };

const I = (key: string, fr: string, en: string, cents: number): CleaningItem => ({ key, fr, en, cents });

/* La grille du 29 décembre 2026, mot pour mot. */
export const CLEANING_GROUPS: CleaningGroup[] = [
  { key: "tops", fr: "Hauts", en: "Tops", items: [
    I("chemise", "Chemise", "Shirt", 695),
    I("polo", "Polo", "Polo", 795),
    I("t-shirt", "T-shirt", "T-shirt", 795),
    I("camisole", "Camisole", "Tank top", 795),
    I("chandail", "Chandail", "Sweater", 1295),
    I("blouse", "Blouse", "Blouse", 1295),
  ] },
  { key: "suits", fr: "Vestons et complets", en: "Jackets and suits", items: [
    I("veston", "Veston", "Suit jacket", 1595),
    I("complet-2", "Complet 2 pièces", "Two-piece suit", 2495),
    I("complet-3", "Complet 3 pièces", "Three-piece suit", 2995),
  ] },
  { key: "bottoms", fr: "Bas", en: "Bottoms", items: [
    I("pantalon", "Pantalon", "Trousers", 1195),
    I("jupe", "Jupe", "Skirt", 1195),
    I("short", "Short", "Shorts", 1095),
  ] },
  { key: "dresses", fr: "Robes", en: "Dresses", items: [
    I("robe-simple", "Robe simple", "Simple dress", 2195),
    I("robe-chic", "Robe chic", "Formal dress", 3495),
    I("combinaison", "Combinaison", "Jumpsuit", 2495),
  ] },
  { key: "coats", fr: "Manteaux", en: "Coats", items: [
    I("veste", "Veste", "Jacket", 4195),
    I("manteau-long", "Manteau long", "Long coat", 4595),
    I("manteau-hiver", "Manteau d'hiver", "Winter coat", 6295),
  ] },
  { key: "accessories", fr: "Accessoires", en: "Accessories", items: [
    I("cravate", "Cravate", "Tie", 1095),
    I("foulard", "Foulard", "Scarf", 1095),
  ] },
  { key: "home", fr: "Maison", en: "Home", items: [
    I("drap", "Drap", "Sheet", 1295),
    I("taie", "Taie d'oreiller", "Pillowcase", 595),
    I("douillette", "Douillette", "Duvet", 5495),
    I("nappe", "Nappe", "Tablecloth", 1695),
    I("rideau", "Rideau", "Curtain", 2295),
  ] },
  { key: "extras", fr: "Extras", en: "Extras", items: [
    I("x-tache", "Tache tenace", "Stubborn stain", 500),
    I("x-blanchissage", "Blanchissage", "Whitening", 500),
    I("x-main", "Lavage à la main", "Hand wash", 500),
    I("x-deodorisant", "Déodorisant", "Deodorizing", 500),
    I("x-impermeable", "Imperméabilisation", "Waterproofing", 1000),
  ] },
];

export const CLEANING_ITEMS: CleaningItem[] = CLEANING_GROUPS.flatMap((g) => g.items);
const BY_KEY = new Map(CLEANING_ITEMS.map((x) => [x.key, x]));
export const cleaningItem = (key: string): CleaningItem | undefined => BY_KEY.get(key);
export const isExtra = (key: string) => key.startsWith("x-");

/** Le délai, en jours ouvrables, et l'express. */
export const CLEANING_DAYS_MIN = 3;
export const CLEANING_DAYS_MAX = 4;
export const EXPRESS_HOURS_MIN = 24;
export const EXPRESS_HOURS_MAX = 48;
/** L'express : tant de pour cent de plus sur le nettoyage. */
export const EXPRESS_PERCENT = 20;
/** Une reprise gratuite, si le problème est signalé dans ce nombre de jours après le retour. */
export const REDO_DAYS = 5;
/**
 * Les formules dont les vêtements partent pendant une séance et reviennent à
 * la suivante, sans frais de livraison : Premium Plus, VIP et Prestige, par
 * leur clé (lib/pricing.ts, `PLANS`), jamais par leur nom.
 */
export const CLEANING_PLAN_KEYS = ["confort", "executif", "grande-famille"] as const;

/** TPS et TVQ, en cent-millièmes (comme lib/invoice-shared.ts) : 5 % et 9,975 %. */
export const CLEANING_GST_RATE = 5000;
export const CLEANING_QST_RATE = 9975;
const tax = (cents: number, rate: number) => Math.round((cents * rate) / 100_000);

/* ============================ La commande ============================ */

/** Une ligne gardée : l'article, la quantité et le prix du jour où il est entré. */
export type CleaningLine = { key: string; qty: number; cents: number };

export type Cleaning = {
  lines: CleaningLine[];
  express: boolean;
  /** Ce que le nettoyeur facture à l'artisan, avant taxes ; jamais montré au client. */
  costCents: number | null;
};

export const EMPTY_CLEANING: Cleaning = { lines: [], express: false, costCents: null };

const int = (v: unknown, min: number, max: number): number | null => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n >= min && n <= max ? n : null;
};

/** Une commande relue : une clé inconnue, une quantité absurde ou un prix illisible disparaît. */
export function cleanCleaning(raw: unknown): Cleaning {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const lines: CleaningLine[] = [];
  const seen = new Set<string>();
  for (const l of Array.isArray(o.lines) ? o.lines.slice(0, 80) : []) {
    const x = (l ?? {}) as Record<string, unknown>;
    const key = String(x.key ?? "");
    const qty = int(x.qty, 1, 500), cents = int(x.cents, 0, 1_000_000);
    if (!BY_KEY.has(key) || seen.has(key) || qty === null || cents === null) continue;
    seen.add(key);
    lines.push({ key, qty, cents });
  }
  return { lines, express: o.express === true, costCents: int(o.costCents, 0, 10_000_000) };
}

/**
 * Ce que l'admin envoie (des quantités par article) devient une commande :
 * un article déjà présent garde son prix, un nouveau prend celui de la grille.
 */
export function freezeCleaning(
  input: { counts: Record<string, unknown>; express?: boolean; costCents?: number | null },
  previous: Cleaning | null,
): Cleaning {
  const before = new Map((previous?.lines ?? []).map((l) => [l.key, l.cents]));
  const lines: CleaningLine[] = [];
  for (const item of CLEANING_ITEMS) {
    const qty = int(input.counts?.[item.key], 0, 500) ?? 0;
    if (qty > 0) lines.push({ key: item.key, qty, cents: before.get(item.key) ?? item.cents });
  }
  return {
    lines,
    express: input.express === true,
    costCents: input.costCents == null ? null : int(input.costCents, 0, 10_000_000),
  };
}

export const hasCleaning = (c: Cleaning | null | undefined): c is Cleaning => Boolean(c && c.lines.length > 0);

export type CleaningQuoteLine = { key: string; label: string; qty: number; unitCents: number; amountCents: number; extra: boolean };

export type CleaningQuote = {
  lines: CleaningQuoteLine[];
  pieces: number;
  /** Les articles et les extras, avant l'express. */
  itemsCents: number;
  expressCents: number;
  /** Le nettoyage avant taxes : articles, extras et express. */
  subtotalCents: number;
  gstCents: number;
  qstCents: number;
  totalCents: number;
};

/** Le montant d'un nettoyage : chaque article à son prix, l'express en sus, puis TPS et TVQ, chacune arrondie au cent. */
export function quoteCleaning(c: Cleaning, locale: "fr" | "en" = "fr"): CleaningQuote {
  const lines: CleaningQuoteLine[] = [];
  let pieces = 0;
  for (const l of c.lines) {
    const item = BY_KEY.get(l.key);
    if (!item) continue;
    if (!isExtra(l.key)) pieces += l.qty;
    lines.push({ key: l.key, label: locale === "en" ? item.en : item.fr, qty: l.qty, unitCents: l.cents, amountCents: l.qty * l.cents, extra: isExtra(l.key) });
  }
  const itemsCents = lines.reduce((s, l) => s + l.amountCents, 0);
  const expressCents = c.express ? Math.round((itemsCents * EXPRESS_PERCENT) / 100) : 0;
  const subtotalCents = itemsCents + expressCents;
  const gstCents = tax(subtotalCents, CLEANING_GST_RATE);
  const qstCents = tax(subtotalCents, CLEANING_QST_RATE);
  return { lines, pieces, itemsCents, expressCents, subtotalCents, gstCents, qstCents, totalCents: subtotalCents + gstCents + qstCents };
}

/** La marge d'un nettoyage, quand le coût est inscrit : le nettoyage avant taxes, moins ce que facture le nettoyeur. */
export function cleaningMargin(c: Cleaning): number | null {
  return c.costCents == null ? null : quoteCleaning(c).subtotalCents - c.costCents;
}

/**
 * L'équivalent en nettoyage d'une pièce du formulaire de collecte, pour
 * l'estimation : une parure de draps compte deux draps et deux taies. Une
 * pièce que l'artisan a ajoutée (`p-…`) n'a pas d'équivalent.
 */
export const PICKUP_TO_CLEANING: Record<string, Record<string, number>> = {
  chemise: { chemise: 1 },
  polo: { polo: 1 },
  pantalon: { pantalon: 1 },
  "nappe-petite": { nappe: 1 },
  "nappe-moyenne": { nappe: 1 },
  "nappe-grande": { nappe: 1 },
  "parure-double": { drap: 2, taie: 2 },
  "parure-queen": { drap: 2, taie: 2 },
};

/** Les pièces d'une collecte, en articles de nettoyage ; celles sans équivalent restent à part. */
export function cleaningFromPickup(counts: Record<string, number>): { cleaning: Cleaning; unmatched: Record<string, number> } {
  const qty: Record<string, number> = {};
  const unmatched: Record<string, number> = {};
  for (const [k, n] of Object.entries(counts)) {
    const eq = PICKUP_TO_CLEANING[k];
    if (!eq) { if (n > 0) unmatched[k] = n; continue; }
    for (const [ck, m] of Object.entries(eq)) qty[ck] = (qty[ck] ?? 0) + n * m;
  }
  return { cleaning: freezeCleaning({ counts: qty }, null), unmatched };
}

/** « 3 à 4 jours ouvrables », « 3 to 4 business days ». */
export function cleaningDelayText(locale: "fr" | "en"): string {
  return locale === "en"
    ? `${CLEANING_DAYS_MIN} to ${CLEANING_DAYS_MAX} business days`
    : `${CLEANING_DAYS_MIN} à ${CLEANING_DAYS_MAX}\u00a0jours ouvrables`;
}

/** « 24 à 48 h », « 24 to 48 hours ». */
export function expressDelayText(locale: "fr" | "en"): string {
  return locale === "en"
    ? `${EXPRESS_HOURS_MIN} to ${EXPRESS_HOURS_MAX} hours`
    : `${EXPRESS_HOURS_MIN} à ${EXPRESS_HOURS_MAX}\u00a0h`;
}

/**
 * Les pièces à repasser d'une commande de collecte : celles reçues, ou
 * l'estimation tant qu'elles ne sont pas inscrites. Une collecte réservée avec
 * nettoyage a vu ses pièces passer au nettoyage (`cleaningFromPickup`) : son
 * estimation de repassage ne garde que les pièces sans équivalent. Le serveur
 * (`countsOf`) et l'onglet Collectes lisent la même règle.
 */
export function pressingCounts(p: {
  actual: Record<string, number> | null; estimate: Record<string, number>; wash: boolean; cleaning: Cleaning | null;
}): Record<string, number> {
  if (p.actual) return p.actual;
  if (p.wash && p.cleaning) return Object.fromEntries(Object.entries(p.estimate).filter(([k]) => !PICKUP_TO_CLEANING[k]));
  return p.estimate;
}
