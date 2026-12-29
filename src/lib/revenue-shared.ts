/**
 * Les revenus par client (27 décembre 2026, demande de l'artisan) : ce que
 * l'onglet « Revenus par client » partage avec le serveur, sans dépendance.
 *
 * Une **entrée** est un montant attendu ou reçu d'un client : une séance à
 * domicile, un cycle d'abonné, une collecte, un mois d'abonnement collecte,
 * une séance en atelier, ou un paiement ajouté à la main. Les entrées se
 * déduisent des tables à chaque affichage (lib/revenue.ts) : rien n'est
 * recopié, sinon ce que l'artisan corrige ou ajoute (`nivex_payments`).
 *
 * Tout reste dans l'admin : aucun montant ne paraît sur le site public, dans
 * un courriel ni sur la page de suivi.
 */

export type RevenueCategory = "particulier" | "abonne" | "entreprise";
export type RevenueService = "seance" | "abonnement" | "collecte" | "abonnement-collecte" | "entreprise" | "nettoyage" | "autre";
export type RevenueMethod = "square" | "interac" | "cash" | "card" | "other";
/**
 * - `paid` : encaissé, compte dans le total ;
 * - `due` : « à encaisser » — la séance a eu lieu (ou le cycle a commencé), rien n'est noté reçu ;
 * - `planned` : « prévu » — à venir ;
 * - `cancelled` : retiré par l'artisan (offert, jamais payé) : ne compte nulle part.
 */
export type EntryStatus = "paid" | "due" | "planned" | "cancelled";

export const CATEGORY_LABELS: Record<RevenueCategory, string> = {
  particulier: "Particuliers",
  abonne: "Abonnés",
  entreprise: "Entreprises",
};

export const SERVICE_LABELS: Record<RevenueService, string> = {
  seance: "Séance à domicile",
  abonnement: "Abonnement",
  collecte: "Collecte",
  "abonnement-collecte": "Abonnement collecte",
  entreprise: "Entreprise",
  nettoyage: "Nettoyage",
  autre: "Autre",
};

export const METHOD_LABELS_FR: Record<RevenueMethod, string> = {
  square: "Square",
  interac: "Interac",
  cash: "Comptant",
  card: "Carte",
  other: "Autre",
};

export const STATUS_LABELS_FR: Record<EntryStatus, string> = {
  paid: "Encaissé",
  due: "À encaisser",
  planned: "Prévu",
  cancelled: "Retiré",
};

export const REVENUE_METHODS = ["square", "interac", "cash", "card", "other"] as const;
export const REVENUE_SERVICES = ["seance", "abonnement", "collecte", "abonnement-collecte", "entreprise", "nettoyage", "autre"] as const;

export function isRevenueMethod(v: unknown): v is RevenueMethod {
  return typeof v === "string" && (REVENUE_METHODS as readonly string[]).includes(v);
}

/**
 * Les frais de Square, que l'artisan a donnés : 1,5 % du montant. Le site ne
 * parle pas à Square ; « Square » est un mode de paiement qu'il choisit, et le
 * net s'en déduit.
 */
export const SQUARE_FEE_BPS = 150;

export function squareFeeCents(amountCents: number): number {
  return Math.round((amountCents * SQUARE_FEE_BPS) / 10_000);
}

/** Le montant qui reste après les frais : celui d'un paiement Square, moins 1,5 %. */
export function netCents(amountCents: number, method: RevenueMethod | null): number {
  return method === "square" ? amountCents - squareFeeCents(amountCents) : amountCents;
}

export type Entry = {
  /** `b:<id>`, `sub:<id>:<cycle>`, `pk:<id>`, `pps:<id>:<mois>`, `pro:<id>`, `m:<id>`. */
  key: string;
  clientKey: string;
  clientName: string;
  service: RevenueService;
  label: string;
  /** La date de la séance, du début du cycle ou du paiement ajouté (ISO). */
  date: string;
  /** Le jour où l'argent est entré (ISO), pour une entrée encaissée. */
  paidAt: string | null;
  /** Avant taxes. */
  amountCents: number;
  taxCents: number;
  /** Compté à part : jamais dans le total. */
  tipCents: number;
  method: RevenueMethod | null;
  status: EntryStatus;
  note: string | null;
  /** Ajouté à la main dans l'onglet. */
  manual: boolean;
  /** L'artisan a corrigé l'entrée (montant, pourboire, mode, date, statut). */
  adjusted: boolean;
  /** Le montant que donne la source, avant correction. */
  sourceAmountCents: number;
  /**
   * Comment « Payé » se coche pour cette entrée : `cycle` (« Paiement reçu »
   * de l'onglet Abonnés), `plan-month` (abonnement collecte), `ledger` (noté
   * ici seulement). Une entrée déjà payée par sa facture ou sa commande est
   * `source` : on la retire de la facture, pas d'ici.
   */
  payVia: "cycle" | "plan-month" | "ledger" | "source";
};

/** La correction d'une entrée, ou un paiement ajouté à la main. */
export type Adjustment = {
  id: string;
  sourceKey: string | null;
  amountCents: number | null;
  taxCents: number | null;
  tipCents: number;
  method: RevenueMethod | null;
  /** `paid` : noté reçu ici ; `cancelled` : retiré ; nul : suit la source. */
  status: "paid" | "cancelled" | null;
  /** AAAA-MM-JJ. */
  paidOn: string | null;
  note: string | null;
};

/** Un jour AAAA-MM-JJ, lu à midi à Montréal : il ne glisse jamais d'un jour. */
export function dayIso(day: string): string {
  return `${day}T17:00:00.000Z`;
}

/**
 * Une entrée telle que l'artisan l'a corrigée. Le montant, les taxes, le
 * pourboire et le mode remplacent ceux de la source ; « Payé » noté ici fait
 * entrer l'entrée dans le total à la date donnée ; « Retiré » la sort de tout.
 */
export function applyAdjustment(e: Entry, adj: Adjustment | null | undefined): Entry {
  if (!adj) return e;
  /* Une ligne vidée (séance remise, paiement décoché) ne vaut pas correction. */
  const touched = adj.amountCents != null || adj.taxCents != null || adj.tipCents > 0 || adj.method != null
    || adj.status != null || adj.paidOn != null || Boolean(adj.note);
  if (!touched) return e;
  const out: Entry = { ...e, adjusted: true };
  if (adj.amountCents != null) out.amountCents = adj.amountCents;
  if (adj.taxCents != null) out.taxCents = adj.taxCents;
  out.tipCents = adj.tipCents;
  if (adj.method) out.method = adj.method;
  if (adj.note) out.note = adj.note;
  if (adj.status === "cancelled") {
    out.status = "cancelled";
  } else if (adj.status === "paid" && e.status !== "paid") {
    out.status = "paid";
    out.paidAt = adj.paidOn ? dayIso(adj.paidOn) : e.date;
  } else if (e.status === "paid" && adj.paidOn) {
    out.paidAt = dayIso(adj.paidOn);
  }
  return out;
}

/** Une séance « à compléter » : passée, ni encaissée ni retirée, ou sans montant. */
export function needsCompletion(e: Entry, now = new Date()): boolean {
  if (e.manual || e.status === "cancelled") return false;
  if (e.status === "due") return true;
  return e.amountCents <= 0 && new Date(e.date).getTime() < now.getTime() - 6 * 3600_000;
}

/** « 150 $ » ou « 150,50 $ ». */
export function money(cents: number): string {
  return new Intl.NumberFormat("fr-CA", {
    style: "currency", currency: "CAD", minimumFractionDigits: cents % 100 === 0 ? 0 : 2, maximumFractionDigits: 2,
  }).format(cents / 100);
}

/* ============================ Ce que l'onglet reçoit ============================ */

export type ProvenanceKey =
  | "facebook" | "instagram" | "linkedin" | "ia" | "google" | "porte-a-porte" | "recommandation" | "partenaire" | "direct";

export const PROVENANCE_LABELS: Record<ProvenanceKey, string> = {
  facebook: "Facebook",
  instagram: "Instagram",
  linkedin: "LinkedIn",
  ia: "IA",
  google: "Google",
  "porte-a-porte": "Porte-à-porte",
  recommandation: "Recommandation",
  partenaire: "Partenaire",
  direct: "Direct ou inconnu",
};

export type ClientRow = {
  key: string;
  name: string;
  email: string | null;
  category: RevenueCategory;
  /** La formule en cours : « Abonnement VIP », « Collecte 20 », « Contrat 28 $/h », « À la carte ». */
  formula: string;
  provenance: ProvenanceKey;
  partnerId: string | null;
  partnerName: string | null;
  totalCents: number;
  monthCents: number;
  yearCents: number;
  tipsCents: number;
  /** Prévu et à encaisser : jamais dans le total. */
  upcomingCents: number;
  sessions: number;
  firstAt: string | null;
  lastAt: string | null;
  avgPerMonthCents: number;
};

export type RevenueTotals = {
  allCents: number;
  monthCents: number;
  yearCents: number;
  tipsCents: number;
  upcomingCents: number;
  dueCents: number;
  netCents: number;
  byCategory: Record<RevenueCategory, number>;
  /** Encaissé des clients qu'un partenaire a apportés. */
  partnerCents: number;
  byProvenance: { key: ProvenanceKey; cents: number; clients: number }[];
};

export type PartnerRevenue = {
  partnerId: string;
  name: string;
  clients: number;
  collectedCents: number;
  bonusDueCents: number;
  bonusPaidCents: number;
  netCents: number;
};

export type RevenueData = {
  today: string;
  month: string;
  year: string;
  since: string | null;
  totals: RevenueTotals;
  clients: ClientRow[];
  entries: Entry[];
  partners: PartnerRevenue[];
  /** Les partenaires actifs, pour « Apporté par ». */
  partnerChoices: { id: string; name: string }[];
};

/* ============================ L'historique d'un client ============================ */

/** Le mois d'une date ISO, à l'heure de Montréal : « 2026-10 ». */
export function monthOf(iso: string, tz: string): string {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit" }).formatToParts(new Date(iso));
  return `${p.find((x) => x.type === "year")?.value}-${p.find((x) => x.type === "month")?.value}`;
}

/** « octobre 2026 ». */
export function monthLabel(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return new Intl.DateTimeFormat("fr-CA", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, 15)));
}

/** L'encaissé d'un client, mois par mois, du plus récent au plus ancien. */
export function monthlyHistory(entries: Entry[], tz: string): { month: string; cents: number; tipsCents: number; count: number }[] {
  const by = new Map<string, { cents: number; tipsCents: number; count: number }>();
  for (const e of entries) {
    if (e.status !== "paid" || !e.paidAt) continue;
    const m = monthOf(e.paidAt, tz);
    const cur = by.get(m) ?? { cents: 0, tipsCents: 0, count: 0 };
    cur.cents += e.amountCents;
    cur.tipsCents += e.tipCents;
    cur.count += 1;
    by.set(m, cur);
  }
  return [...by.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([month, v]) => ({ month, ...v }));
}
