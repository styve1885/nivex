/**
 * Les factures (1er décembre 2026) : ce que l'admin et le serveur partagent,
 * sans dépendance — l'onglet Factures l'importe dans le navigateur. La logique
 * qui écrit vit dans `lib/invoices.ts`, le PDF dans `lib/invoice-pdf.ts`.
 */

export type InvoiceKind = "pro" | "home" | "subscription";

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
