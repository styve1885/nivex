import { PDFDocument, rgb, degrees, setCharacterSpacing, type PDFFont, type PDFPage, type RGB } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import { CORMORANT_SEMIBOLD, JOST_MEDIUM, JOST_REGULAR } from "./invoice-fonts";
import { CONTACT_EMAIL, FOUNDER, PHONE, SITE_URL } from "./brand";
import {
  invoiceMoney, invoicePiecesTotal, invoiceTotals, minutesText, piecesParts, piecesText, piecesTotal, piecesTotalText, rateText,
  METHOD_LABELS, type InvoiceLine,
} from "./invoice-shared";
import { dateKey } from "./time";
import type { Invoice } from "./invoices";

/**
 * Le PDF d'une facture (1er décembre 2026), au style des factures de
 * l'artisan : bande verte en haut, « NIVEX » en Cormorant vert, tableau à
 * en-tête vert, total sur fond crème sous un filet or, texte en Jost.
 *
 * Ces couleurs sont celles de ses factures, données par lui, et ne valent que
 * pour ce document : le site et l'admin gardent la charte de `globals.css`.
 * Les polices sont embarquées (`invoice-fonts.ts`), réduites aux signes
 * latins ; un signe qu'elles n'ont pas perd son accent plutôt que de
 * s'afficher en carré.
 */

const hex = (h: string): RGB => rgb(parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255);
const GREEN = hex("#264A38");
const CREAM = hex("#F5F1E8");
const GOLD = hex("#BBA46D");
const TEXT = hex("#28201A");
const WHITE = rgb(1, 1, 1);
const MUTED_OPACITY = 0.68;

const W = 612, H = 792;              // Lettre US, en points
const M = 50;                        // marges
const RIGHT = W - M;
const BOTTOM = 70;                   // au-dessus du pied de page

type L = "fr" | "en";

const TXT = {
  fr: {
    tagline: "Repassage à domicile", taglinePickup: "Repassage · Collecte et livraison", area: "Montréal · Rive-Sud", title: "FACTURE",
    number: "N°", date: "Date", due: "Échéance", draft: "Brouillon", draftDate: "à l'émission",
    from: "De", to: "Facturé à",
    cols: { date: "Date", desc: "Description", qty: "Quantité", hours: "Heures", rate: "Taux", amount: "Montant" },
    subtotal: "Sous-total", gst: (r: string) => `TPS (${r})`, qst: (r: string) => `TVQ (${r})`, total: "Total",
    smallSupplier: "Petit fournisseur, non inscrit aux fichiers de la TPS et de la TVQ.",
    taxNumbers: (g: string, q: string) => `TPS : ${g} · TVQ : ${q}`,
    payment: "Paiement",
    pay: {
      pro: `Virement Interac à ${CONTACT_EMAIL}, en indiquant le numéro de facture.`,
      home: "Sur place, à la fin de la séance : comptant, Interac ou carte.",
      subscription: "À la première séance du cycle : comptant, Interac ou carte.",
      pickup: "À la livraison : Interac ou argent comptant.",
    },
    paid: (d: string, m: string | null) => `Payée le ${d}${m ? `, par ${m}` : ""}.`,
    note: "Note",
    thanks: "Merci de votre confiance.",
    cancelled: "ANNULÉE", watermark: "BROUILLON",
    page: (a: number, b: number) => `Page ${a} de ${b}`,
    pieces: "Pièces repassées",
    piecesCount: (n: number) => `${n} pièce${n > 1 ? "s" : ""}`,
    piecesAll: (t: string) => `Pièces repassées, toutes séances · ${t}`,
    perHour: "/h",
  },
  en: {
    tagline: "In-home ironing", taglinePickup: "Ironing · Pickup and delivery", area: "Montréal · South Shore", title: "INVOICE",
    number: "No.", date: "Date", due: "Due date", draft: "Draft", draftDate: "on issue",
    from: "From", to: "Billed to",
    cols: { date: "Date", desc: "Description", qty: "Quantity", hours: "Hours", rate: "Rate", amount: "Amount" },
    subtotal: "Subtotal", gst: (r: string) => `GST (${r})`, qst: (r: string) => `QST (${r})`, total: "Total",
    smallSupplier: "Small supplier, not registered for the GST and the QST.",
    taxNumbers: (g: string, q: string) => `GST No. ${g} · QST No. ${q}`,
    payment: "Payment",
    pay: {
      pro: `Interac e-Transfer to ${CONTACT_EMAIL}, with the invoice number in the message.`,
      home: "On site, at the end of the session: cash, Interac or card.",
      subscription: "At the first session of the cycle: cash, Interac or card.",
      pickup: "On delivery: Interac or cash.",
    },
    paid: (d: string, m: string | null) => `Paid on ${d}${m ? `, by ${m}` : ""}.`,
    note: "Note",
    thanks: "Thank you for your trust.",
    cancelled: "CANCELLED", watermark: "DRAFT",
    page: (a: number, b: number) => `Page ${a} of ${b}`,
    pieces: "Pieces ironed",
    piecesCount: (n: number) => `${n} piece${n > 1 ? "s" : ""}`,
    piecesAll: (t: string) => `Pieces ironed, all sessions · ${t}`,
    perHour: "/h",
  },
} as const;

/** 450-367-6231, comme sur les factures de l'artisan. */
export function phoneDashed(): string {
  const d = PHONE.replace(/\D/g, "").slice(-10);
  return `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`;
}

const SITE = SITE_URL.replace(/^https?:\/\/(www\.)?/, "");

/** « 1 décembre 2026 » / « December 1, 2026 », depuis une date sans heure. */
function longDate(key: string, l: L): string {
  const s = new Intl.DateTimeFormat(l === "en" ? "en-CA" : "fr-CA", {
    timeZone: "UTC", day: "numeric", month: "long", year: "numeric",
  }).format(new Date(`${key}T12:00:00Z`));
  /* « 1er décembre », comme on l'écrit en français. */
  return l === "fr" ? s.replace(/^1 /, "1er ") : s;
}

/** « 8 déc. 2026 » / « Dec 8, 2026 ». */
function shortDate(key: string, l: L): string {
  return new Intl.DateTimeFormat(l === "en" ? "en-CA" : "fr-CA", {
    timeZone: "UTC", day: "numeric", month: "short", year: "numeric",
  }).format(new Date(`${key}T12:00:00Z`));
}

type Fonts = { body: PDFFont; medium: PDFFont; display: PDFFont };

/** Ce que la police sait écrire ; le reste perd son accent, ou devient « ? ». */
function cleaner(font: PDFFont) {
  const set = new Set(font.getCharacterSet());
  return (s: string) => [...s.replace(/\r/g, "")].map((ch) => {
    const cp = ch.codePointAt(0)!;
    if (set.has(cp) || ch === "\n") return ch;
    const base = ch.normalize("NFD").replace(/[̀-ͯ]/g, "");
    return [...base].every((c) => set.has(c.codePointAt(0)!)) && base ? base : "?";
  }).join("");
}

function textWidth(font: PDFFont, s: string, size: number, spacing = 0): number {
  return font.widthOfTextAtSize(s, size) + spacing * Math.max(0, [...s].length - 1);
}

/** Les lignes d'un texte dans une largeur donnée, coupé aux espaces. */
function wrap(font: PDFFont, text: string, size: number, width: number): string[] {
  const out: string[] = [];
  for (const para of text.split("\n")) {
    let line = "";
    for (const word of para.split(/ +/)) {
      const tryLine = line ? `${line} ${word}` : word;
      if (textWidth(font, tryLine, size) <= width || !line) {
        line = tryLine;
        /* Un mot plus long que la colonne (une adresse courriel) se coupe. */
        while (textWidth(font, line, size) > width && line.length > 1) {
          let cut = line.length - 1;
          while (cut > 1 && textWidth(font, line.slice(0, cut), size) > width) cut--;
          out.push(line.slice(0, cut));
          line = line.slice(cut);
        }
      } else {
        out.push(line);
        line = word;
      }
    }
    out.push(line);
  }
  return out;
}

class Pen {
  page!: PDFPage;
  pages: PDFPage[] = [];
  constructor(public doc: PDFDocument, public f: Fonts, public clean: Record<keyof Fonts, (s: string) => string>) {}

  newPage() {
    this.page = this.doc.addPage([W, H]);
    this.pages.push(this.page);
    /* La bande verte du haut, et son filet or. */
    this.page.drawRectangle({ x: 0, y: H - 16, width: W, height: 16, color: GREEN });
    this.page.drawRectangle({ x: 0, y: H - 18, width: W, height: 1.2, color: GOLD });
  }

  text(s: string, x: number, y: number, o: {
    font?: keyof Fonts; size?: number; color?: RGB; opacity?: number; spacing?: number; align?: "left" | "right" | "center";
  } = {}) {
    const key = o.font ?? "body";
    const font = this.f[key];
    const size = o.size ?? 9.5;
    const spacing = o.spacing ?? 0;
    const str = this.clean[key](s);
    const w = textWidth(font, str, size, spacing);
    const left = o.align === "right" ? x - w : o.align === "center" ? x - w / 2 : x;
    if (spacing) this.page.pushOperators(setCharacterSpacing(spacing));
    this.page.drawText(str, { x: left, y, size, font, color: o.color ?? TEXT, opacity: o.opacity ?? 1 });
    if (spacing) this.page.pushOperators(setCharacterSpacing(0));
    return w;
  }

  rule(y: number, x1 = M, x2 = RIGHT, thickness = 0.6, color: RGB = GOLD, opacity = 1) {
    this.page.drawLine({ start: { x: x1, y }, end: { x: x2, y }, thickness, color, opacity });
  }
}

const COLS = { date: M, desc: M + 74, qtyR: M + 352, rateR: M + 432, amountR: RIGHT };
const DESC_W = 270;

/**
 * Le PDF d'une facture, tel qu'elle est en base : un brouillon le dit (sans
 * numéro, filigrane), une facture annulée aussi. Les totaux se recalculent
 * des lignes pour un brouillon, avec les taxes du moment ; ceux d'une facture
 * émise sont ceux qu'elle porte.
 */
export async function renderInvoicePdf(inv: Invoice, tz: string, draftTaxes: Invoice["taxes"] = null): Promise<Uint8Array> {
  const l: L = inv.locale;
  const t = TXT[l];
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const b64 = (s: string) => Uint8Array.from(Buffer.from(s, "base64"));
  const f: Fonts = {
    body: await doc.embedFont(b64(JOST_REGULAR), { subset: true }),
    medium: await doc.embedFont(b64(JOST_MEDIUM), { subset: true }),
    display: await doc.embedFont(b64(CORMORANT_SEMIBOLD), { subset: true }),
  };
  const clean = { body: cleaner(f.body), medium: cleaner(f.medium), display: cleaner(f.display) };
  const title = inv.number ? `${l === "en" ? "Invoice" : "Facture"} ${inv.number}` : `NIVEX · ${t.draft}`;
  doc.setTitle(title);
  doc.setAuthor("NIVEX");
  doc.setCreator("NIVEX");
  doc.setProducer("NIVEX");
  doc.setLanguage(l === "en" ? "en-CA" : "fr-CA");

  const p = new Pen(doc, f, clean);
  p.newPage();
  const draft = inv.status === "draft";
  const taxes = draft ? draftTaxes : inv.taxes;
  const totals = draft ? invoiceTotals(inv.lines, taxes) : {
    subtotal: inv.subtotalCents, gst: inv.gstCents, qst: inv.qstCents, total: inv.totalCents,
  };
  const money = (c: number) => invoiceMoney(c, l);
  const muted = { opacity: MUTED_OPACITY };

  /* — En-tête : la maison à gauche, le titre et le numéro à droite. — */
  p.text("NIVEX", M, H - 76, { font: "display", size: 38, color: GREEN, spacing: 5 });
  p.text(inv.kind === "pickup" ? t.taglinePickup : t.tagline, M + 1, H - 96, { size: 10 });
  p.text(t.area, M + 1, H - 110, { size: 8.5, ...muted, spacing: 0.4 });

  p.text(t.title, RIGHT, H - 72, { font: "display", size: 26, color: GREEN, spacing: 4, align: "right" });
  const meta: [string, string][] = [
    [t.number, inv.number ?? t.draft],
    [t.date, inv.issueDate ? longDate(inv.issueDate, l) : t.draftDate],
    [t.due, inv.dueDate ? longDate(inv.dueDate, l) : t.draftDate],
  ];
  meta.forEach(([k, v], i) => {
    const y = H - 96 - i * 13.5;
    p.text(k, RIGHT - 150, y, { size: 8.5, ...muted });
    p.text(v, RIGHT, y, { font: i === 0 ? "medium" : "body", size: 9.5, align: "right" });
  });

  p.rule(H - 138);

  /* — De / Facturé à — */
  const blockTop = H - 162;
  const colW = 230;
  const fromLines = ["NIVEX", FOUNDER, phoneDashed(), CONTACT_EMAIL, SITE];
  const toLines = [
    inv.billTo.name,
    ...inv.billTo.address.split("\n").filter(Boolean),
    ...(inv.billTo.contact ? [inv.billTo.contact] : []),
  ];
  const block = (label: string, lines: string[], x: number): number => {
    p.text(label.toUpperCase(), x, blockTop, { font: "medium", size: 7.5, color: GREEN, spacing: 1.4 });
    let y = blockTop - 16;
    lines.forEach((line, i) => {
      for (const part of wrap(f.body, clean.body(line), 9.5, colW)) {
        p.text(part, x, y, { font: i === 0 ? "medium" : "body", size: 9.5 });
        y -= 13;
      }
    });
    return y;
  };
  const yFrom = block(t.from, fromLines, M);
  const yTo = block(t.to, toLines, M + 282);
  let y = Math.min(yFrom, yTo) - 8;

  if (inv.period) {
    p.text(inv.period, M, y, { font: "medium", size: 9.5, color: GREEN });
    y -= 20;
  } else {
    y -= 6;
  }

  /* — Le tableau — */
  const qtyHead = inv.kind === "pro" ? t.cols.hours : t.cols.qty;
  const tableHead = () => {
    p.page.drawRectangle({ x: M, y: y - 6, width: RIGHT - M, height: 20, color: GREEN });
    const o = { font: "medium" as const, size: 7.5, color: WHITE, spacing: 1 };
    p.text(t.cols.date.toUpperCase(), COLS.date + 6, y + 1, o);
    p.text(t.cols.desc.toUpperCase(), COLS.desc, y + 1, o);
    p.text(qtyHead.toUpperCase(), COLS.qtyR, y + 1, { ...o, align: "right" });
    p.text(t.cols.rate.toUpperCase(), COLS.rateR, y + 1, { ...o, align: "right" });
    p.text(t.cols.amount.toUpperCase(), COLS.amountR - 6, y + 1, { ...o, align: "right" });
    y -= 26;
  };
  const continuedHeader = () => {
    p.newPage();
    p.text("NIVEX", M, H - 56, { font: "display", size: 20, color: GREEN, spacing: 3 });
    p.text(`${t.title} ${inv.number ?? t.draft}`, RIGHT, H - 54, { font: "medium", size: 8.5, color: GREEN, spacing: 1, align: "right" });
    y = H - 90;
    tableHead();
  };
  tableHead();

  const qtyOf = (line: InvoiceLine) => line.qty === null ? ""
    : line.unit === "h" ? minutesText(line.qty)
      : new Intl.NumberFormat(l === "en" ? "en-CA" : "fr-CA").format(line.qty);
  const rateOf = (line: InvoiceLine) => line.unitCents === null || line.qty === null ? ""
    : `${money(line.unitCents)}${line.unit === "h" ? t.perHour : ""}`;

  /* L'encadré « Pièces repassées » sous la ligne d'une séance : les
     catégories remplies et leur total ; pour un cycle, une ligne par visite,
     puis le total. Une information seulement : le prix n'en dépend pas. */
  const boxX = COLS.desc - 6, boxW = RIGHT - 6 - boxX;
  const piecesBox = (line: InvoiceLine): string[] => {
    const entries = line.pieces ?? [];
    if (entries.length === 0) return [];
    if (entries.length === 1) return wrap(f.body, clean.body(piecesText(entries[0].pieces, l)), 8, boxW - 20);
    return [
      ...entries.flatMap((e) => wrap(f.body, clean.body(
        `${e.date ? `${shortDate(e.date, l)}${l === "en" ? ":" : " :"} ` : ""}${[...piecesParts(e.pieces, l), t.piecesCount(piecesTotal(e.pieces))].join(" · ")}`,
      ), 8, boxW - 20)),
      piecesTotalText(entries.reduce((s, e) => s + piecesTotal(e.pieces), 0), l),
    ];
  };
  const boxHeight = (rows: string[]) => (rows.length ? 22 + rows.length * 10.5 + 6 : 0);

  for (const line of inv.lines) {
    const label = wrap(f.body, clean.body(line.label), 9.5, DESC_W);
    const detail = line.detail ? wrap(f.body, clean.body(line.detail), 8, DESC_W) : [];
    const box = piecesBox(line);
    const height = label.length * 12.5 + detail.length * 11 + 10 + boxHeight(box);
    if (y - height < BOTTOM + 20) continuedHeader();
    const top = y;
    if (line.date) p.text(shortDate(line.date, l), COLS.date + 6, top, { size: 8.5 });
    label.forEach((s, i) => p.text(s, COLS.desc, top - i * 12.5, { size: 9.5 }));
    detail.forEach((s, i) => p.text(s, COLS.desc, top - label.length * 12.5 - i * 11 + 1, { size: 8, ...muted }));
    p.text(qtyOf(line), COLS.qtyR, top, { size: 9.5, align: "right" });
    p.text(rateOf(line), COLS.rateR, top, { size: 9.5, align: "right" });
    p.text(money(line.amountCents), COLS.amountR - 6, top, { size: 9.5, align: "right" });
    if (box.length) {
      const bTop = top - label.length * 12.5 - detail.length * 11 - 4;
      const bH = boxHeight(box) - 6;
      p.page.drawRectangle({ x: boxX, y: bTop - bH, width: boxW, height: bH, color: CREAM });
      p.page.drawRectangle({ x: boxX, y: bTop - bH, width: 1.2, height: bH, color: GOLD });
      p.text(t.pieces.toUpperCase(), boxX + 10, bTop - 11, { font: "medium", size: 6.5, color: GREEN, spacing: 1 });
      box.forEach((s, i) => p.text(s, boxX + 10, bTop - 23 - i * 10.5, {
        size: 8, font: i === box.length - 1 && (line.pieces?.length ?? 0) > 1 ? "medium" : "body",
      }));
    }
    y = top - height + 4;
    p.rule(y + 4, M, RIGHT, 0.4, GOLD, 0.7);
    y -= 10;
  }

  /* Plusieurs séances avec leurs pièces : le total de toutes les séances. */
  const piecedLines = inv.lines.filter((x) => (x.pieces?.length ?? 0) > 0);
  if (piecedLines.length > 1) {
    if (y < BOTTOM + 80) { p.newPage(); y = H - 80; }
    p.text(t.piecesAll(piecesTotalText(invoicePiecesTotal(inv.lines), l)), M, y, { font: "medium", size: 8.5, color: GREEN });
    y -= 20;
  }

  /* — Les totaux — */
  const totalsX = RIGHT - 230;
  const need = (taxes ? 48 : 0) + 70 + 40;
  if (y - need < BOTTOM + 60) { p.newPage(); y = H - 80; }
  y -= 4;
  if (taxes) {
    const rows: [string, number][] = [
      [t.subtotal, totals.subtotal],
      [t.gst(rateText(taxes.gst.rate, l)), totals.gst],
      [t.qst(rateText(taxes.qst.rate, l)), totals.qst],
    ];
    for (const [k, v] of rows) {
      p.text(k, totalsX + 12, y, { size: 9.5 });
      p.text(money(v), RIGHT - 12, y, { size: 9.5, align: "right" });
      y -= 16;
    }
    y -= 2;
  }
  p.page.drawRectangle({ x: totalsX, y: y - 30, width: RIGHT - totalsX, height: 40, color: CREAM });
  p.page.drawRectangle({ x: totalsX, y: y + 10, width: RIGHT - totalsX, height: 1.2, color: GOLD });
  p.text(t.total.toUpperCase(), totalsX + 12, y - 13, { font: "medium", size: 9, color: GREEN, spacing: 1.6 });
  p.text(money(totals.total), RIGHT - 12, y - 16, { font: "display", size: 19, color: GREEN, align: "right" });
  y -= 46;
  const under = taxes ? t.taxNumbers(taxes.gst.number, taxes.qst.number) : t.smallSupplier;
  for (const s of wrap(f.body, clean.body(under), 8, RIGHT - totalsX)) {
    p.text(s, RIGHT, y, { size: 8, ...muted, align: "right" });
    y -= 11;
  }
  y -= 18;

  /* — Paiement et note — */
  const section = (label: string, body: string[]) => {
    const lines = body.flatMap((b) => wrap(f.body, clean.body(b), 9.5, RIGHT - M));
    if (y - (lines.length * 13 + 30) < BOTTOM + 40) { p.newPage(); y = H - 80; }
    p.text(label.toUpperCase(), M, y, { font: "medium", size: 7.5, color: GREEN, spacing: 1.4 });
    y -= 15;
    for (const s of lines) { p.text(s, M, y, { size: 9.5 }); y -= 13; }
    y -= 12;
  };
  const paidLine = inv.status === "paid" && inv.paidAt
    ? t.paid(longDate(dateKey(inv.paidAt, tz), l), inv.paymentMethod ? METHOD_LABELS[inv.paymentMethod][l] : null)
    : null;
  section(t.payment, paidLine ? [paidLine] : [t.pay[inv.kind]]);
  if (inv.note) section(t.note, [inv.note]);

  /* — Le mot de la fin et le pied de page, sur la dernière page. — */
  if (y < BOTTOM + 40) { p.newPage(); y = H - 80; }
  p.text(t.thanks, M, Math.min(y - 6, BOTTOM + 34), { font: "display", size: 15, color: GREEN });

  const footer = `NIVEX · ${inv.kind === "pickup" ? t.taglinePickup : t.tagline} · ${t.area} · ${phoneDashed()} · ${CONTACT_EMAIL} · ${SITE}`;
  p.pages.forEach((page, i) => {
    p.page = page;
    p.rule(BOTTOM - 22, M, RIGHT, 0.6, GOLD);
    p.text(footer, W / 2, BOTTOM - 36, { size: 7.5, ...muted, align: "center" });
    if (p.pages.length > 1) p.text(t.page(i + 1, p.pages.length), RIGHT, BOTTOM - 50, { size: 7.5, ...muted, align: "right" });
    if (draft || inv.status === "cancelled") {
      const mark = draft ? t.watermark : t.cancelled;
      const size = 84;
      const w = textWidth(f.display, mark, size, 8);
      page.pushOperators(setCharacterSpacing(8));
      page.drawText(clean.display(mark), {
        x: W / 2 - (w / 2) * Math.cos(Math.PI / 6), y: H / 2 - (w / 2) * Math.sin(Math.PI / 6) - 20,
        size, font: f.display, color: inv.status === "cancelled" ? TEXT : GOLD, opacity: 0.12, rotate: degrees(30),
      });
      page.pushOperators(setCharacterSpacing(0));
    }
  });

  return doc.save();
}
