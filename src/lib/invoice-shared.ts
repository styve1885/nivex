/**
 * Les factures (1er décembre 2026) : ce que l'admin et le serveur partagent,
 * sans dépendance — l'onglet Factures l'importe dans le navigateur. La logique
 * qui écrit vit dans `lib/invoices.ts`, le PDF dans `lib/invoice-pdf.ts`.
 */

export type InvoiceKind = "pro" | "home" | "subscription" | "pickup";

/**
 * Brouillon (sans numéro, modifiable), Émise (numérotée, téléchargée mais pas
 * envoyée par le site), Envoyée, Payée, Annulée (garde son numéro).
 */
export type InvoiceStatus = "draft" | "issued" | "sent" | "paid" | "cancelled";

export type PaymentMethod = "cash" | "interac" | "card" | "other";

/**
 * Une ligne de facture. `qty` en minutes quand l'unité est l'heure (`h`), en
 * nombre sinon (`u`) ; sans quantité, la ligne n'a qu'un montant (frais,
 * heure offerte). Le montant est gardé tel quel : l'artisan peut le corriger.
 */
export type InvoiceLine = {
  date: string | null;
  label: string;
  detail: string | null;
  qty: number | null;
  unit: "h" | "u" | null;
  unitCents: number | null;
  amountCents: number;
  /** Les pièces repassées de la séance, ou de chaque séance d'un cycle (2 décembre 2026). */
  pieces?: PieceEntry[] | null;
};

/** Les taxes telles qu'elles valaient à l'émission : taux en cent-millièmes (5 % = 5000). */
export type TaxSnapshot = {
  gst: { rate: number; number: string };
  qst: { rate: number; number: string };
};

export const GST_RATE = 5000;      // 5 %
export const QST_RATE = 9975;      // 9,975 %

/** Le seuil du petit fournisseur, et le moment où l'onglet Factures prévient. */
export const SMALL_SUPPLIER_CENTS = 3_000_000;
export const SMALL_SUPPLIER_WARN_CENTS = 2_500_000;

/** NIV-2026-002. */
export function invoiceNumber(year: number, seq: number): string {
  return `NIV-${year}-${String(seq).padStart(3, "0")}`;
}

/** Le montant d'une ligne à partir de sa quantité et de son prix. */
export function lineAmount(qty: number | null, unit: InvoiceLine["unit"], unitCents: number | null): number | null {
  if (qty === null || unitCents === null || !unit) return null;
  return unit === "h" ? Math.round((qty * unitCents) / 60) : Math.round(qty * unitCents);
}

export function taxAmount(subtotal: number, rate: number): number {
  return Math.round((subtotal * rate) / 100_000);
}

export type InvoiceTotals = { subtotal: number; gst: number; qst: number; total: number };

/** Sous-total, TPS, TVQ et total. Sans taxes, le total est le sous-total. */
export function invoiceTotals(lines: Pick<InvoiceLine, "amountCents">[], taxes: TaxSnapshot | null): InvoiceTotals {
  const subtotal = lines.reduce((s, l) => s + Math.round(l.amountCents), 0);
  const gst = taxes ? taxAmount(subtotal, taxes.gst.rate) : 0;
  const qst = taxes ? taxAmount(subtotal, taxes.qst.rate) : 0;
  return { subtotal, gst, qst, total: subtotal + gst + qst };
}

/** « 4 h », « 4 h 15 », « 45 min ». */
export function minutesText(min: number): string {
  const h = Math.floor(min / 60), m = Math.round(min % 60);
  return h && m ? `${h} h ${String(m).padStart(2, "0")}` : h ? `${h} h` : `${m} min`;
}

/** « 1 234,50 $ » / « $1,234.50 » : toujours les cents, sur une facture. */
export function invoiceMoney(cents: number, locale: "fr" | "en" = "fr"): string {
  return new Intl.NumberFormat(locale === "en" ? "en-CA" : "fr-CA", {
    style: "currency", currency: "CAD", minimumFractionDigits: 2, maximumFractionDigits: 2,
  }).format(cents / 100);
}

/** « 9,975 % ». */
export function rateText(rate: number, locale: "fr" | "en" = "fr"): string {
  return `${new Intl.NumberFormat(locale === "en" ? "en-CA" : "fr-CA", { maximumFractionDigits: 3 }).format(rate / 1000)}${locale === "en" ? "%" : " %"}`;
}

export const STATUS_LABELS: Record<InvoiceStatus, string> = {
  draft: "Brouillon",
  issued: "Émise",
  sent: "Envoyée",
  paid: "Payée",
  cancelled: "Annulée",
};

export const KIND_LABELS: Record<InvoiceKind, string> = {
  pro: "Entreprise",
  home: "À domicile",
  subscription: "Abonné",
  pickup: "Collecte",
};

export const METHOD_LABELS: Record<PaymentMethod, { fr: string; en: string }> = {
  cash: { fr: "comptant", en: "cash" },
  interac: { fr: "Interac", en: "Interac" },
  card: { fr: "carte", en: "card" },
  other: { fr: "autre", en: "other" },
};

export function isPaymentMethod(v: unknown): v is PaymentMethod {
  return v === "cash" || v === "interac" || v === "card" || v === "other";
}

/**
 * Une ligne CSV : champs entre guillemets au besoin, et jamais une formule —
 * un nom qui commence par « = » s'ouvrirait comme un calcul dans un tableur.
 */
export function csvRow(fields: (string | number | null)[]): string {
  return fields.map((f) => {
    if (f === null) return "";
    let s = String(f);
    if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+([.,]\d+)?$/.test(s)) s = `'${s}`;
    return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }).join(";");
}

/* ============================ Les pièces repassées ============================ */

/**
 * Les pièces repassées pendant une séance, par catégorie (2 décembre 2026,
 * demande de l'artisan) : inscrites quand la séance est terminée, montrées
 * sur la facture dans un encadré sous la ligne de la séance. Une information
 * seulement : le prix reste à l'heure ou au cycle.
 */
export const PIECE_CATEGORIES = ["shirts", "pants", "dresses", "jackets", "sheets", "tablecloths", "other"] as const;
export type PieceCategory = (typeof PIECE_CATEGORIES)[number];

export const PIECE_LABELS: Record<PieceCategory, { fr: string; en: string }> = {
  shirts: { fr: "Chemises", en: "Shirts" },
  pants: { fr: "Pantalons", en: "Trousers" },
  dresses: { fr: "Robes", en: "Dresses" },
  jackets: { fr: "Vestes", en: "Jackets" },
  sheets: { fr: "Draps", en: "Sheets" },
  tablecloths: { fr: "Nappes", en: "Tablecloths" },
  other: { fr: "Autres", en: "Other" },
};

/** Les nombres par catégorie, et ce que l'artisan précise pour « Autres » (« 3 polos, 1 jupe »). */
export type Pieces = Partial<Record<PieceCategory, number>> & { otherText?: string | null };

/** Les pièces d'une séance, à sa date, telles qu'une ligne de facture les porte. */
export type PieceEntry = { date: string | null; pieces: Pieces };

export const PIECES_MAX = 999;
export const PIECES_TEXT_MAX = 120;

/**
 * Des pièces lues d'un formulaire ou de la base, remises au propre : des
 * entiers de 0 à 999, un texte court. Une catégorie vide ou à 0 disparaît ;
 * rien de rempli donne `null`.
 */
export function cleanPieces(v: unknown): Pieces | null {
  if (!v || typeof v !== "object") return null;
  const src = v as Record<string, unknown>;
  const out: Pieces = {};
  for (const c of PIECE_CATEGORIES) {
    const n = Math.round(Number(src[c]));
    if (Number.isFinite(n) && n > 0) out[c] = Math.min(PIECES_MAX, n);
  }
  const text = typeof src.otherText === "string" ? src.otherText.replace(/\s+/g, " ").trim().slice(0, PIECES_TEXT_MAX) : "";
  if (text) out.otherText = text;
  return PIECE_CATEGORIES.some((c) => out[c]) || out.otherText ? out : null;
}

export function piecesTotal(p: Pieces | null | undefined): number {
  return p ? PIECE_CATEGORIES.reduce((s, c) => s + (p[c] ?? 0), 0) : 0;
}

/** « Chemises 12 », « Autres 2 (3 polos, 1 jupe) » : les catégories remplies, dans l'ordre. */
export function piecesParts(p: Pieces, l: "fr" | "en" = "fr"): string[] {
  const parts = PIECE_CATEGORIES.filter((c) => (p[c] ?? 0) > 0).map((c) => {
    const base = `${PIECE_LABELS[c][l]} ${p[c]}`;
    return c === "other" && p.otherText ? `${base} (${p.otherText})` : base;
  });
  if (!(p.other ?? 0) && p.otherText) parts.push(`${PIECE_LABELS.other[l]} (${p.otherText})`);
  return parts;
}

/** « Total : 18 pièces » / « Total: 18 pieces ». */
export function piecesTotalText(n: number, l: "fr" | "en" = "fr"): string {
  return l === "en" ? `Total: ${n} piece${n > 1 ? "s" : ""}` : `Total : ${n} pièce${n > 1 ? "s" : ""}`;
}

/** « Chemises 12 · Pantalons 4 · Draps 2 · Total : 18 pièces ». */
export function piecesText(p: Pieces, l: "fr" | "en" = "fr"): string {
  return [...piecesParts(p, l), piecesTotalText(piecesTotal(p), l)].join(" · ");
}

/** Le total des pièces d'une facture, toutes lignes et toutes séances. */
export function invoicePiecesTotal(lines: Pick<InvoiceLine, "pieces">[]): number {
  return lines.reduce((s, l) => s + (l.pieces ?? []).reduce((t, e) => t + piecesTotal(e.pieces), 0), 0);
}
