import { CLEANING_DAYS_MAX } from "./cleaning-shared";
import { addDaysToKey, fromWall, parseDateKey, parseHM, weekdayOfKey } from "./time";

/**
 * La collecte et livraison (6 décembre 2026, demande de l'artisan) : ce que
 * le formulaire, l'admin et le serveur partagent, sans dépendance — le
 * navigateur l'importe pour l'estimation et les dates de livraison.
 *
 * Tout se règle dans l'onglet Collectes (`nivex_pickup_settings`) : les
 * produits (l'artisan en ajoute, clé `p-…`), les options, les deux zones et
 * leurs frais, le seuil de gratuité, les créneaux. Les valeurs ci-dessous
 * ne servent que tant que l'onglet n'a rien enregistré.
 *
 * Le prix se compte à la pièce, sans taxe ; il ne suit pas le taux horaire.
 */

export type PickupProduct = {
  key: string;
  fr: string;
  en: string;
  /** Le prix de la pièce, en cents. */
  priceCents: number;
  /** Le supplément « lavage » de cette pièce, en cents. */
  washCents: number;
  /** Un drap, une nappe : jamais sur cintre. */
  linen: boolean;
  active: boolean;
};

/** Un créneau de la semaine : 0 = dimanche … 6 = samedi, heures murales. */
export type PickupWindow = { day: number; start: string; end: string };

export type PickupZone = "A" | "B";

export type PickupConfig = {
  products: PickupProduct[];
  /** Sur cintre, sous housse : le supplément par pièce, et le plafond par commande. */
  hangerCents: number;
  hangerMax: number;
  /** Frais de collecte et livraison, par zone, sous le seuil de gratuité. */
  feeACents: number;
  feeBCents: number;
  freeFromCents: number;
  /** Les débuts de code postal de chaque zone ; le plus long qui convient l'emporte. */
  zoneA: string[];
  zoneB: string[];
  pickupWindows: PickupWindow[];
  deliveryWindows: PickupWindow[];
  /** Avec lavage, la livraison part au plus tôt ce nombre de jours après la collecte. */
  washDays: number;
  /** Sans lavage, la livraison part au plus tôt ce nombre d'heures après le début de la collecte. */
  readyHours: number;
  /** Un créneau se réserve au plus tard ce nombre d'heures avant son début. */
  noticeHours: number;
  /** Jusqu'où le formulaire propose des collectes. */
  horizonDays: number;
  /** Les abonnements collecte (7 décembre 2026) et leurs options. */
  plans: PickupPlan[];
  /** Collecte et livraison d'un passage d'abonné, par zone. */
  planFeeACents: number;
  planFeeBCents: number;
  /** Un pantalon au lieu d'une chemise, par pièce et par passage. */
  planPantsCents: number;
  /** Le lavage d'un abonné : par pièce, et par parure de draps. */
  planWashCents: number;
  planSheetWashCents: number;
};

/**
 * Une formule d'abonnement collecte : tant de chemises (et de parures) par
 * passage, un passage chaque semaine ou aux deux semaines, un prix par mois
 * de quatre semaines.
 */
export type PickupPlan = {
  key: string;
  fr: string;
  en: string;
  shirts: number;
  sheets: number;
  everyWeeks: 1 | 2;
  monthCents: number;
  active: boolean;
};

const P = (key: string, fr: string, en: string, price: number, wash: number, linen = false): PickupProduct =>
  ({ key, fr, en, priceCents: price, washCents: wash, linen, active: true });

export const DEFAULT_PICKUP_PRODUCTS: PickupProduct[] = [
  P("chemise", "Chemise", "Shirt", 400, 250),
  P("polo", "Polo", "Polo", 500, 250),
  P("pantalon", "Pantalon", "Trousers", 600, 250),
  P("nappe-petite", "Nappe, petite", "Tablecloth, small", 800, 250, true),
  P("nappe-moyenne", "Nappe, moyenne", "Tablecloth, medium", 1200, 250, true),
  P("nappe-grande", "Nappe, grande", "Tablecloth, large", 1500, 250, true),
  P("parure-double", "Parure de draps, simple ou double", "Sheet set, single or double", 2200, 300, true),
  P("parure-queen", "Parure de draps, Queen ou King", "Sheet set, Queen or King", 2700, 300, true),
];

/**
 * Les prix du 7 décembre 2026 (décision de l'artisan) : la chemise passe de
 * 5 $ à 4 $, le lavage de 1,50 $ à 2,50 $ par pièce ; la parure de draps
 * garde ses 3 $. Les réglages enregistrés l'emportent sur les défauts : la
 * migration unique `collecte-prix-2026-12` les y porte, seulement là où ils
 * valent encore l'ancien prix. Rend null quand il n'y a rien à changer (pas
 * de réglage enregistré, ou déjà aux nouveaux prix).
 */
export function repricePickup2026(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  if (!Array.isArray(o.products)) return null;
  let changed = false;
  const products = o.products.map((p) => {
    if (!p || typeof p !== "object") return p;
    const x = { ...(p as Record<string, unknown>) };
    if (x.key === "chemise" && x.priceCents === 500) { x.priceCents = 400; changed = true; }
    if (x.washCents === 150) { x.washCents = 250; changed = true; }
    return x;
  });
  return changed ? { ...o, products } : null;
}

/** Un mois d'abonnement compte quatre semaines. */
export const PLAN_CYCLE_WEEKS = 4;

const PL = (key: string, fr: string, en: string, shirts: number, sheets: number, everyWeeks: 1 | 2, monthCents: number): PickupPlan =>
  ({ key, fr, en, shirts, sheets, everyWeeks, monthCents, active: true });

/* Les quatre formules du 7 décembre 2026 (décision de l'artisan). */
export const DEFAULT_PICKUP_PLANS: PickupPlan[] = [
  PL("collecte-10", "Collecte 10", "Pickup 10", 5, 0, 2, 5000),
  PL("collecte-20", "Collecte 20", "Pickup 20", 5, 0, 1, 10000),
  PL("collecte-40", "Collecte 40", "Pickup 40", 10, 0, 1, 17500),
  PL("collecte-maison", "Collecte Maison", "Home Pickup", 10, 1, 1, 26000),
];

/* Vendredi et dimanche toute la journée, en trois créneaux ; les autres
   jours, 17 h 30 – 21 h 30. Les livraisons se font pendant les mêmes
   tournées. */
const EVENING = { start: "17:30", end: "21:30" };
const FULL_DAY = [{ start: "09:00", end: "13:00" }, { start: "13:00", end: "17:30" }, EVENING];
export const DEFAULT_PICKUP_WINDOWS: PickupWindow[] = [0, 1, 2, 3, 4, 5, 6].flatMap((day) =>
  (day === 0 || day === 5 ? FULL_DAY : [EVENING]).map((w) => ({ day, ...w })));

/** Rive-Sud : Longueuil, Saint-Lambert, Brossard, Greenfield Park, Saint-Hubert. */
export const RIVE_SUD_PREFIXES = [
  "J4H", "J4J", "J4K", "J4L", "J4M", "J4N", // Longueuil
  "J4P", "J4R", "J4S", // Saint-Lambert
  "J4W", "J4X", "J4Y", "J4Z", // Brossard
  "J4V", // Greenfield Park
  "J3Y", "J4T", // Saint-Hubert
];

/** Les villes de la Rive-Sud que la page nomme, chacune tenue par ses codes : elle paraît si les zones les prennent tous. */
export const SOUTH_SHORE_TOWNS: { name: string; prefixes: string[] }[] = [
  { name: "Longueuil", prefixes: ["J4H", "J4J", "J4K", "J4L", "J4M", "J4N"] },
  { name: "Saint-Lambert", prefixes: ["J4P", "J4R", "J4S"] },
  { name: "Brossard", prefixes: ["J4W", "J4X", "J4Y", "J4Z"] },
  { name: "Greenfield Park", prefixes: ["J4V"] },
  { name: "Saint-Hubert", prefixes: ["J3Y", "J4T"] },
];

/** Ce que la page dit de la zone, depuis les réglages : les villes de la Rive-Sud servies, et l'île si un code H (hors Laval) y est. */
export function servedPlaces(c: Pick<PickupConfig, "zoneA" | "zoneB">): { towns: string[]; montreal: boolean } {
  const towns = SOUTH_SHORE_TOWNS.filter((t) => t.prefixes.every((p) => pickupZone(`${p}1A1`, c))).map((t) => t.name);
  const montreal = [...c.zoneA, ...c.zoneB].some((p) => p.startsWith("H") && !p.startsWith("H7"));
  return { towns, montreal };
}

export const DEFAULT_PICKUP_CONFIG: PickupConfig = {
  products: DEFAULT_PICKUP_PRODUCTS,
  hangerCents: 100,
  hangerMax: 10,
  feeACents: 800,
  feeBCents: 2000,
  freeFromCents: 10000,
  /* Zone A : la Rive-Sud et le centre de l'île ; zone B : le reste de l'île
     de Montréal. Laval (H7) n'y est pas. L'artisan les règle. */
  zoneA: [...RIVE_SUD_PREFIXES, "H2", "H3", "H4G", "H4H", "H4E", "H5"],
  zoneB: ["H1", "H4", "H8", "H9"],
  pickupWindows: DEFAULT_PICKUP_WINDOWS,
  deliveryWindows: DEFAULT_PICKUP_WINDOWS,
  washDays: 3,
  readyHours: 24,
  noticeHours: 3,
  horizonDays: 21,
  plans: DEFAULT_PICKUP_PLANS,
  planFeeACents: 0,
  planFeeBCents: 1000,
  planPantsCents: 200,
  planWashCents: 250,
  planSheetWashCents: 300,
};

/* ============================ Lecture prudente ============================ */

const HM = /^([01]\d|2[0-3]):[0-5]\d$/;
const int = (v: unknown, min: number, max: number, dflt: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n >= min && n <= max ? n : dflt;
};
const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export function cleanPrefix(v: unknown): string | null {
  const s = String(v ?? "").toUpperCase().replace(/\s+/g, "");
  return /^[A-Z](\d([A-Z])?)?$/.test(s) ? s : null;
}

function cleanWindows(v: unknown, dflt: PickupWindow[]): PickupWindow[] {
  if (!Array.isArray(v)) return dflt;
  const out: PickupWindow[] = [];
  for (const w of v.slice(0, 60)) {
    const o = (w ?? {}) as Record<string, unknown>;
    const day = int(o.day, 0, 6, -1);
    const start = String(o.start ?? ""), end = String(o.end ?? "");
    if (day < 0 || !HM.test(start) || !HM.test(end) || parseHM(end) - parseHM(start) < 30) continue;
    out.push({ day, start, end });
  }
  return out.sort((a, b) => a.day - b.day || parseHM(a.start) - parseHM(b.start));
}

export function cleanProducts(v: unknown): PickupProduct[] {
  if (!Array.isArray(v)) return DEFAULT_PICKUP_PRODUCTS;
  const seen = new Set<string>();
  const out: PickupProduct[] = [];
  for (const p of v.slice(0, 60)) {
    const o = (p ?? {}) as Record<string, unknown>;
    const key = text(o.key, 40).toLowerCase();
    if (!/^[a-z0-9-]{2,40}$/.test(key) || seen.has(key)) continue;
    const fr = text(o.fr, 80), en = text(o.en, 80) || fr;
    if (!fr) continue;
    seen.add(key);
    out.push({
      key, fr, en,
      priceCents: int(o.priceCents, 0, 100_000, 0),
      washCents: int(o.washCents, 0, 100_000, 0),
      linen: o.linen === true,
      active: o.active !== false,
    });
  }
  return out;
}

export function cleanPlans(v: unknown): PickupPlan[] {
  if (!Array.isArray(v)) return DEFAULT_PICKUP_PLANS;
  const seen = new Set<string>();
  const out: PickupPlan[] = [];
  for (const p of v.slice(0, 20)) {
    const o = (p ?? {}) as Record<string, unknown>;
    const key = text(o.key, 40).toLowerCase();
    if (!/^[a-z0-9-]{2,40}$/.test(key) || seen.has(key)) continue;
    const fr = text(o.fr, 60), en = text(o.en, 60) || fr;
    const shirts = int(o.shirts, 0, 50, 0), sheets = int(o.sheets, 0, 10, 0);
    if (!fr || shirts + sheets === 0) continue;
    seen.add(key);
    out.push({
      key, fr, en, shirts, sheets,
      everyWeeks: Number(o.everyWeeks) === 2 ? 2 : 1,
      monthCents: int(o.monthCents, 0, 1_000_000, 0),
      active: o.active !== false,
    });
  }
  return out;
}

/** Les réglages tels qu'enregistrés, chaque champ relu ; un champ absent prend sa valeur par défaut. */
export function cleanPickupConfig(raw: unknown): PickupConfig {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const d = DEFAULT_PICKUP_CONFIG;
  const prefixes = (v: unknown, dflt: string[]) => Array.isArray(v)
    ? [...new Set(v.map(cleanPrefix).filter((x): x is string => Boolean(x)))].slice(0, 200)
    : dflt;
  return {
    products: o.products === undefined ? d.products : cleanProducts(o.products),
    hangerCents: int(o.hangerCents, 0, 10_000, d.hangerCents),
    hangerMax: int(o.hangerMax, 0, 500, d.hangerMax),
    feeACents: int(o.feeACents, 0, 100_000, d.feeACents),
    feeBCents: int(o.feeBCents, 0, 100_000, d.feeBCents),
    freeFromCents: int(o.freeFromCents, 0, 1_000_000, d.freeFromCents),
    zoneA: prefixes(o.zoneA, d.zoneA),
    zoneB: prefixes(o.zoneB, d.zoneB),
    pickupWindows: cleanWindows(o.pickupWindows, d.pickupWindows),
    deliveryWindows: cleanWindows(o.deliveryWindows, d.deliveryWindows),
    washDays: int(o.washDays, 0, 14, d.washDays),
    readyHours: int(o.readyHours, 0, 168, d.readyHours),
    noticeHours: int(o.noticeHours, 0, 168, d.noticeHours),
    horizonDays: int(o.horizonDays, 1, 90, d.horizonDays),
    plans: o.plans === undefined ? d.plans : cleanPlans(o.plans),
    planFeeACents: int(o.planFeeACents, 0, 100_000, d.planFeeACents),
    planFeeBCents: int(o.planFeeBCents, 0, 100_000, d.planFeeBCents),
    planPantsCents: int(o.planPantsCents, 0, 100_000, d.planPantsCents),
    planWashCents: int(o.planWashCents, 0, 100_000, d.planWashCents),
    planSheetWashCents: int(o.planSheetWashCents, 0, 100_000, d.planSheetWashCents),
  };
}

/** Deux zones ne partagent jamais un même début de code. */
export function pickupConfigProblems(c: PickupConfig): string[] {
  const out: string[] = [];
  const b = new Set(c.zoneB);
  for (const p of c.zoneA) if (b.has(p)) out.push(`Le début ${p} est dans les deux zones.`);
  if (c.products.filter((p) => p.active).length === 0) out.push("Aucun produit actif.");
  if (c.pickupWindows.length === 0) out.push("Aucun créneau de collecte.");
  if (c.deliveryWindows.length === 0) out.push("Aucun créneau de livraison.");
  return out;
}

/* ============================ La zone ============================ */

export function normalizePostal(v: unknown): string {
  return String(v ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
}

/** La zone d'un code postal (A, B), ou `null` hors zone. Le début le plus long qui convient l'emporte. */
export function pickupZone(postal: unknown, c: Pick<PickupConfig, "zoneA" | "zoneB">): PickupZone | null {
  const code = normalizePostal(postal);
  if (code.length < 3) return null;
  let best: { zone: PickupZone; len: number } | null = null;
  for (const [zone, list] of [["A", c.zoneA], ["B", c.zoneB]] as const) {
    for (const p of list) {
      if (code.startsWith(p) && (!best || p.length > best.len)) best = { zone, len: p.length };
    }
  }
  return best?.zone ?? null;
}

/* ============================ Le montant ============================ */

export type PickupCounts = Record<string, number>;

/** Les quantités, relues contre les produits : une clé inconnue ou un nombre absurde disparaît. */
export function cleanCounts(v: unknown, products: PickupProduct[], max = 500): PickupCounts {
  const known = new Set(products.map((p) => p.key));
  const out: PickupCounts = {};
  if (!v || typeof v !== "object") return out;
  for (const [k, n] of Object.entries(v as Record<string, unknown>)) {
    const q = Math.round(Number(n));
    if (known.has(k) && Number.isFinite(q) && q > 0) out[k] = Math.min(q, max);
  }
  return out;
}

export type PickupOptions = { wash: boolean; hanger: boolean };

export type PickupLine = { key: string; label: string; qty: number; unitCents: number; amountCents: number; kind: "product" | "wash" | "hanger" | "fee" };

export type PickupQuote = {
  lines: PickupLine[];
  pieces: number;
  /** Pièces et options, avant les frais. */
  subtotalCents: number;
  feeCents: number;
  totalCents: number;
  hangerCount: number;
  washCount: number;
};

/**
 * Le montant d'une commande : chaque pièce à son prix, le lavage par pièce,
 * le cintre sous housse (au plus `hangerMax` pièces, jamais un drap ni une
 * nappe), puis les frais de la zone sous le seuil de gratuité (le nettoyage
 * de la commande, `extraCents`, y compte). Sert à
 * l'estimation du formulaire comme au montant final, sur les pièces reçues.
 *
 * `washCount` et `hangerCount` forcent le nombre réel quand l'artisan l'a
 * inscrit ; sinon, toutes les pièces sont lavées avec l'option, et autant
 * de pièces que permis vont sur cintre.
 */
export function quotePickup(
  counts: PickupCounts, products: PickupProduct[],
  o: PickupOptions & { zone: PickupZone | null; washCount?: number | null; hangerCount?: number | null; extraCents?: number },
  c: Pick<PickupConfig, "hangerCents" | "hangerMax" | "feeACents" | "feeBCents" | "freeFromCents">, locale: "fr" | "en" = "fr",
): PickupQuote {
  const lines: PickupLine[] = [];
  let pieces = 0, garments = 0;
  let washCents = 0, washAll = 0;
  for (const p of products) {
    const q = counts[p.key] ?? 0;
    if (q <= 0) continue;
    pieces += q;
    if (!p.linen) garments += q;
    lines.push({ key: p.key, label: locale === "en" ? p.en : p.fr, qty: q, unitCents: p.priceCents, amountCents: q * p.priceCents, kind: "product" });
    washAll += q;
    washCents += q * p.washCents;
  }
  const L = locale === "en"
    ? { wash: "Washing", hanger: "On hanger, under cover", fee: "Pickup and delivery" }
    : { wash: "Lavage", hanger: "Sur cintre, sous housse", fee: "Collecte et livraison" };

  let washCount = 0;
  if (o.wash) {
    washCount = o.washCount != null ? Math.max(0, Math.min(Math.round(o.washCount), washAll)) : washAll;
    /* Lavage forcé à un nombre de pièces : on applique le supplément moyen
       des pièces de la commande, au cent près. */
    const amount = washCount === washAll ? washCents : Math.round((washCents / Math.max(1, washAll)) * washCount);
    if (washCount > 0 && amount > 0) {
      lines.push({ key: "wash", label: L.wash, qty: washCount, unitCents: Math.round(amount / washCount), amountCents: amount, kind: "wash" });
    }
  }
  let hangerCount = 0;
  if (o.hanger) {
    const cap = Math.min(garments, c.hangerMax);
    hangerCount = o.hangerCount != null ? Math.max(0, Math.min(Math.round(o.hangerCount), cap)) : cap;
    if (hangerCount > 0 && c.hangerCents > 0) {
      lines.push({ key: "hanger", label: L.hanger, qty: hangerCount, unitCents: c.hangerCents, amountCents: hangerCount * c.hangerCents, kind: "hanger" });
    }
  }
  const subtotalCents = lines.reduce((s, l) => s + l.amountCents, 0);
  const zoneFee = o.zone === "B" ? c.feeBCents : o.zone === "A" ? c.feeACents : 0;
  /* Le nettoyage de la même commande (`extraCents`, avant taxes) compte pour le seuil de gratuité. */
  const feeCents = subtotalCents + (o.extraCents ?? 0) >= c.freeFromCents ? 0 : zoneFee;
  if (feeCents > 0) lines.push({ key: "fee", label: L.fee, qty: 1, unitCents: feeCents, amountCents: feeCents, kind: "fee" });
  return { lines, pieces, subtotalCents, feeCents, totalCents: subtotalCents + feeCents, hangerCount, washCount };
}

/* ============================ Les abonnements ============================ */

export type PlanPrices = Pick<PickupConfig, "hangerCents" | "hangerMax" | "planFeeACents" | "planFeeBCents" | "planPantsCents" | "planWashCents" | "planSheetWashCents">;
export type PlanOptions = { pants: number; wash: boolean; hanger: boolean };

/** Les passages d'un mois de quatre semaines : 4 chaque semaine, 2 aux deux semaines. */
export function passagesPerCycle(plan: Pick<PickupPlan, "everyWeeks">): number {
  return PLAN_CYCLE_WEEKS / plan.everyWeeks;
}

/** Les pièces d'un mois : « 10 chemises », « 40 chemises et 4 parures ». */
export function planMonthPieces(plan: Pick<PickupPlan, "shirts" | "sheets" | "everyWeeks">): { shirts: number; sheets: number } {
  const n = passagesPerCycle(plan);
  return { shirts: plan.shirts * n, sheets: plan.sheets * n };
}

/** Les pièces d'un passage : les pantalons remplacent autant de chemises. */
export function passagePieces(plan: Pick<PickupPlan, "shirts" | "sheets">, pants: number): { shirts: number; pants: number; sheets: number } {
  const p = Math.max(0, Math.min(Math.round(pants) || 0, plan.shirts));
  return { shirts: plan.shirts - p, pants: p, sheets: plan.sheets };
}

export type PlanQuote = {
  lines: PickupLine[];
  passages: number;
  /** Les options et les frais d'un passage. */
  passageExtraCents: number;
  /** Le montant d'un mois de quatre semaines, réglé au premier passage. */
  cycleCents: number;
};

/**
 * Le montant d'un mois d'abonnement : la formule, puis, pour chaque passage
 * du mois, les pantalons, le lavage, le cintre (au plus `hangerMax` pièces,
 * jamais une parure) et les frais de la zone.
 */
export function quotePlan(plan: PickupPlan, o: PlanOptions, zone: PickupZone | null, c: PlanPrices, locale: "fr" | "en" = "fr"): PlanQuote {
  const n = passagesPerCycle(plan);
  const x = passagePieces(plan, o.pants);
  const en = locale === "en";
  const L = en
    ? { pants: "Trousers instead of a shirt", wash: "Washing", sheetWash: "Washing, sheet set", hanger: "On hanger, under cover", fee: "Pickup and delivery", passages: "passages" }
    : { pants: "Pantalon au lieu d'une chemise", wash: "Lavage", sheetWash: "Lavage, parure de draps", hanger: "Sur cintre, sous housse", fee: "Collecte et livraison", passages: "passages" };
  const lines: PickupLine[] = [
    { key: "plan", label: `${en ? plan.en : plan.fr} · ${n} ${L.passages}`, qty: 1, unitCents: plan.monthCents, amountCents: plan.monthCents, kind: "product" },
  ];
  const add = (key: string, label: string, perPassage: number, unit: number, kind: PickupLine["kind"]) => {
    const qty = perPassage * n;
    if (qty > 0 && unit > 0) lines.push({ key, label, qty, unitCents: unit, amountCents: qty * unit, kind });
  };
  add("pants", L.pants, x.pants, c.planPantsCents, "product");
  if (o.wash) {
    add("wash", L.wash, x.shirts + x.pants, c.planWashCents, "wash");
    add("sheet-wash", L.sheetWash, x.sheets, c.planSheetWashCents, "wash");
  }
  if (o.hanger) add("hanger", L.hanger, Math.min(x.shirts + x.pants, c.hangerMax), c.hangerCents, "hanger");
  const fee = zone === "B" ? c.planFeeBCents : zone === "A" ? c.planFeeACents : 0;
  add("fee", L.fee, 1, fee, "fee");
  const cycleCents = lines.reduce((s, l) => s + l.amountCents, 0);
  return { lines, passages: n, passageExtraCents: Math.round((cycleCents - plan.monthCents) / n), cycleCents };
}

/** Les dates des passages : le même jour de la semaine, toutes les `everyWeeks` semaines. */
export function passageDates(first: string, everyWeeks: number, count: number): string[] {
  return Array.from({ length: Math.max(0, count) }, (_, i) => addDaysToKey(first, i * 7 * everyWeeks));
}

/**
 * Le rang de chaque passage dans son mois : un passage annulé ne compte pas,
 * et le mois se prolonge d'autant (comme une visite d'abonné à domicile).
 */
export function passageRanks(statuses: string[], perCycle: number): ({ cycle: number; pos: number } | null)[] {
  let i = 0;
  return statuses.map((s) => {
    if (s === "cancelled") return null;
    const r = { cycle: Math.floor(i / perCycle) + 1, pos: (i % perCycle) + 1 };
    i++;
    return r;
  });
}

/* ============================ Les créneaux ============================ */

export type PickupSlot = { date: string; start: string; end: string };

/** Le début et la fin d'un créneau, en millisecondes, à l'heure de l'artisan. */
export function slotSpan(s: PickupSlot, tz: string): { start: number; end: number } {
  const d = parseDateKey(s.date);
  const [sh, sm] = s.start.split(":").map(Number);
  const [eh, em] = s.end.split(":").map(Number);
  return {
    start: fromWall({ ...d, hour: sh, minute: sm }, tz).getTime(),
    end: fromWall({ ...d, hour: eh, minute: em }, tz).getTime(),
  };
}

/** Les créneaux d'une liste qui tombent sur un jour donné. */
export function windowsOn(key: string, windows: PickupWindow[]): PickupSlot[] {
  const day = weekdayOfKey(key);
  return windows.filter((w) => w.day === day).map((w) => ({ date: key, start: w.start, end: w.end }));
}

/**
 * Les créneaux de collecte proposés, du jour `today` jusqu'à l'horizon, à
 * partir de `noticeHours` heures d'avance. Le serveur retire ensuite ceux
 * que l'horaire de l'artisan a déjà pris.
 */
export function pickupSlots(c: PickupConfig, today: string, now: number, tz: string): PickupSlot[] {
  const out: PickupSlot[] = [];
  const earliest = now + c.noticeHours * 3600_000;
  for (let i = 0; i <= c.horizonDays; i++) {
    const key = addDaysToKey(today, i);
    for (const s of windowsOn(key, c.pickupWindows)) {
      if (slotSpan(s, tz).start >= earliest) out.push(s);
    }
  }
  return out;
}

/** Le créneau est-il l'un de ceux que l'onglet a réglés ? */
export function isPickupWindow(s: PickupSlot, windows: PickupWindow[]): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(s.date)
    && windowsOn(s.date, windows).some((w) => w.start === s.start && w.end === s.end);
}

/**
 * La livraison prévue d'une collecte.
 * - Sans lavage : le premier créneau de livraison qui commence au moins
 *   `readyHours` heures (24) après le début de la collecte.
 * - Avec nettoyage (29 décembre 2026, l'ancienne option lavage) : le premier
 *   créneau de livraison à partir du jour de la collecte plus
 *   `CLEANING_DAYS_MAX` jours ouvrables (4), quelle que soit l'heure. Le
 *   réglage `washDays` ne sert plus qu'aux commandes d'avant.
 */
export function deliveryFor(pickup: PickupSlot, wash: boolean, c: PickupConfig, tz: string): PickupSlot | null {
  const from = slotSpan(pickup, tz).start;
  const firstDay = wash ? addBusinessDays(pickup.date, CLEANING_DAYS_MAX) : pickup.date;
  const earliest = wash ? -Infinity : from + c.readyHours * 3600_000;
  for (let i = 0; i < 60; i++) {
    const key = addDaysToKey(firstDay, i);
    for (const s of windowsOn(key, c.deliveryWindows)) {
      if (slotSpan(s, tz).start >= earliest) return s;
    }
  }
  return null;
}

/** Tant de jours ouvrables (du lundi au vendredi) après un jour donné. */
export function addBusinessDays(key: string, days: number): string {
  let k = key, n = 0;
  while (n < days) {
    k = addDaysToKey(k, 1);
    const d = weekdayOfKey(k);
    if (d !== 0 && d !== 6) n++;
  }
  return k;
}

/* ============================ Les statuts ============================ */

export const PICKUP_STATUSES = ["booked", "picked", "processing", "ready", "delivered", "paid"] as const;
export type PickupStatus = (typeof PICKUP_STATUSES)[number] | "cancelled";

export const PICKUP_STATUS_LABELS: Record<PickupStatus, string> = {
  booked: "Réservée", picked: "Ramassée", processing: "En traitement", ready: "Prête",
  delivered: "Livrée", paid: "Payée", cancelled: "Annulée",
};

export const DROPOFFS = ["door", "concierge", "other"] as const;
export type Dropoff = (typeof DROPOFFS)[number];

export const DROPOFF_LABELS: Record<"fr" | "en", Record<Dropoff, string>> = {
  fr: { door: "À la porte", concierge: "Chez le concierge", other: "Autre" },
  en: { door: "At the door", concierge: "With the concierge", other: "Other" },
};

/** « vendredi 11 décembre », « Friday, December 11 ». */
export function slotDay(s: PickupSlot, locale: "fr" | "en"): string {
  const d = parseDateKey(s.date);
  const date = new Date(Date.UTC(d.year, d.month - 1, d.day, 12));
  const f = new Intl.DateTimeFormat(locale === "en" ? "en-CA" : "fr-CA", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" }).format(date);
  return locale === "fr" ? f.replace(/^(\S+) 1 /, "$1 1er ") : f;
}

/** « 17 h 30 », « 5:30 pm ». */
export function hmText(hm: string, locale: "fr" | "en"): string {
  const [h, m] = hm.split(":").map(Number);
  if (locale === "en") {
    const hh = h % 12 === 0 ? 12 : h % 12;
    return `${hh}${m ? `:${String(m).padStart(2, "0")}` : ""}\u00a0${h < 12 ? "am" : "pm"}`;
  }
  return `${h}\u00a0h${m ? `\u00a0${String(m).padStart(2, "0")}` : ""}`;
}

/** « vendredi 11 décembre, entre 17 h 30 et 21 h 30 ». */
export function slotText(s: PickupSlot, locale: "fr" | "en"): string {
  return locale === "en"
    ? `${slotDay(s, locale)}, between ${hmText(s.start, locale)} and ${hmText(s.end, locale)}`
    : `${slotDay(s, locale)}, entre ${hmText(s.start, locale)} et ${hmText(s.end, locale)}`;
}

export const WEEKDAYS_FR = ["Dimanche", "Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi"];
