import { PDFDocument, rgb, setCharacterSpacing, type PDFFont, type PDFPage, type RGB } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import { CORMORANT_SEMIBOLD, JOST_MEDIUM, JOST_REGULAR } from "./invoice-fonts";
import { CONTACT_EMAIL, PHONE, SITE_URL } from "./brand";
import { BONUS_STATUS_LABELS, bonusMoney } from "./partners-shared";
import type { PartnerReport } from "./partners";

/**
 * Le bilan mensuel d'un partenaire, en PDF (5 décembre 2026), au style des
 * factures de l'artisan (lib/invoice-pdf.ts) : bande verte, NIVEX en
 * Cormorant, tableau à en-tête vert, totaux sur crème sous un filet or.
 *
 * Il est remis au partenaire : de chaque client, seulement le prénom et
 * l'initiale du nom (`firstNameInitial`, appliqué par `partnerReport`) —
 * jamais l'adresse, le courriel ni le téléphone. La politique de
 * confidentialité le dit.
 */

const hex = (h: string): RGB => rgb(parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255);
const GREEN = hex("#264A38"), CREAM = hex("#F5F1E8"), GOLD = hex("#BBA46D"), TEXT = hex("#28201A"), WHITE = rgb(1, 1, 1);
const W = 612, H = 792, M = 50, RIGHT = W - M, BOTTOM = 70;

const phoneDashed = () => { const d = PHONE.replace(/\D/g, "").slice(-10); return `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`; };
const SITE = SITE_URL.replace(/^https?:\/\/(www\.)?/, "");
const monthName = (m: string) => {
  const s = new Intl.DateTimeFormat("fr-CA", { timeZone: "UTC", month: "long", year: "numeric" }).format(new Date(`${m}-15T12:00:00Z`));
  return s.charAt(0).toUpperCase() + s.slice(1);
};
const shortDate = (key: string) => new Intl.DateTimeFormat("fr-CA", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" })
  .format(new Date(`${key}T12:00:00Z`));

export async function renderPartnerReport(r: PartnerReport, today: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const b64 = (s: string) => Uint8Array.from(Buffer.from(s, "base64"));
  const f = {
    body: await doc.embedFont(b64(JOST_REGULAR), { subset: true }),
    medium: await doc.embedFont(b64(JOST_MEDIUM), { subset: true }),
    display: await doc.embedFont(b64(CORMORANT_SEMIBOLD), { subset: true }),
  };
  const sets = Object.fromEntries(Object.entries(f).map(([k, v]) => [k, new Set(v.getCharacterSet())])) as Record<keyof typeof f, Set<number>>;
  const clean = (k: keyof typeof f, s: string) => [...s].map((ch) => {
    if (sets[k].has(ch.codePointAt(0)!)) return ch;
    const base = ch.normalize("NFD").replace(/[̀-ͯ]/g, "");
    return base && [...base].every((c) => sets[k].has(c.codePointAt(0)!)) ? base : "?";
  }).join("");
  doc.setTitle(`Bilan partenaire ${r.partner.code} ${r.month}`);
  doc.setAuthor("NIVEX");
  doc.setCreator("NIVEX");
  doc.setProducer("NIVEX");
  doc.setLanguage("fr-CA");

  const pages: PDFPage[] = [];
  let page!: PDFPage;
  const newPage = () => {
    page = doc.addPage([W, H]);
    pages.push(page);
    page.drawRectangle({ x: 0, y: H - 16, width: W, height: 16, color: GREEN });
    page.drawRectangle({ x: 0, y: H - 18, width: W, height: 1.2, color: GOLD });
  };
  const text = (s: string, x: number, y: number, o: { font?: keyof typeof f; size?: number; color?: RGB; spacing?: number; align?: "right"; opacity?: number } = {}) => {
    const font: PDFFont = f[o.font ?? "body"];
    const size = o.size ?? 9.5;
    const str = clean(o.font ?? "body", s);
    const w = font.widthOfTextAtSize(str, size) + (o.spacing ?? 0) * Math.max(0, [...str].length - 1);
    if (o.spacing) page.pushOperators(setCharacterSpacing(o.spacing));
    page.drawText(str, { x: o.align === "right" ? x - w : x, y, size, font, color: o.color ?? TEXT, opacity: o.opacity ?? 1 });
    if (o.spacing) page.pushOperators(setCharacterSpacing(0));
  };
  const rule = (y: number, opacity = 1) => page.drawLine({ start: { x: M, y }, end: { x: RIGHT, y }, thickness: 0.5, color: GOLD, opacity });

  newPage();
  text("NIVEX", M, H - 76, { font: "display", size: 38, color: GREEN, spacing: 5 });
  text("Repassage à domicile", M + 1, H - 96, { size: 10 });
  text("Montréal · Rive-Sud", M + 1, H - 110, { size: 8.5, opacity: 0.68 });
  text("BILAN PARTENAIRE", RIGHT, H - 70, { font: "display", size: 20, color: GREEN, spacing: 3, align: "right" });
  text(monthName(r.month), RIGHT, H - 92, { font: "medium", size: 10, align: "right" });
  text(`Établi le ${shortDate(today)}`, RIGHT, H - 106, { size: 8.5, opacity: 0.68, align: "right" });
  rule(H - 130);

  let y = H - 154;
  text("PARTENAIRE", M, y, { font: "medium", size: 7.5, color: GREEN, spacing: 1.4 });
  y -= 16;
  text(r.partner.name, M, y, { font: "medium" });
  text(`Code ${r.partner.code}`, M + 282, y, { font: "medium" });
  y -= 13;
  if (r.partner.contactName) { text(r.partner.contactName, M, y); y -= 13; }

  /* Les chiffres du mois. */
  y -= 14;
  const paidCents = r.paidInMonth.reduce((s, x) => s + x.cents, 0);
  const stats: [string, string][] = [
    ["Clients recommandés", String(r.clients.length)],
    ["Primes à verser", bonusMoney(r.outstandingCents)],
    ["Primes versées ce mois-ci", bonusMoney(paidCents)],
  ];
  const cw = (RIGHT - M) / 3;
  page.drawRectangle({ x: M, y: y - 44, width: RIGHT - M, height: 52, color: CREAM });
  page.drawRectangle({ x: M, y: y + 8, width: RIGHT - M, height: 1.2, color: GOLD });
  stats.forEach(([k, v], i) => {
    text(k.toUpperCase(), M + 12 + i * cw, y - 8, { font: "medium", size: 6.5, color: GREEN, spacing: 1 });
    text(v, M + 12 + i * cw, y - 32, { font: "display", size: 17, color: GREEN });
  });
  y -= 72;

  /* Un tableau : en-tête vert, une ligne par entrée. */
  const table = (title: string, head: string[], cols: number[], rows: string[][], empty: string) => {
    if (y < BOTTOM + 90) { newPage(); y = H - 80; }
    text(title.toUpperCase(), M, y, { font: "medium", size: 7.5, color: GREEN, spacing: 1.4 });
    y -= 24;
    page.drawRectangle({ x: M, y: y - 6, width: RIGHT - M, height: 20, color: GREEN });
    head.forEach((h, i) => text(h.toUpperCase(), cols[i] + (i === head.length - 1 ? 0 : 6), y + 1,
      { font: "medium", size: 7, color: WHITE, spacing: 1, align: i === head.length - 1 ? "right" : undefined }));
    y -= 24;
    if (rows.length === 0) { text(empty, M + 6, y, { size: 9, opacity: 0.68 }); y -= 24; return; }
    for (const row of rows) {
      if (y < BOTTOM + 30) { newPage(); y = H - 80; }
      row.forEach((c, i) => text(c, cols[i] + (i === row.length - 1 ? 0 : 6), y, { size: 9, align: i === row.length - 1 ? "right" : undefined }));
      rule(y - 7, 0.6);
      y -= 20;
    }
    y -= 14;
  };

  table(`Clients recommandés en ${monthName(r.month).toLowerCase()}`,
    ["Date", "Client", "Service", "Prime", "Montant"], [M, M + 78, M + 168, M + 360, RIGHT - 6],
    r.clients.map((c) => [shortDate(c.date), c.name, c.service, c.status === "pending" && c.detail ? `En attente (${c.detail})` : BONUS_STATUS_LABELS[c.status],
      c.cents ? bonusMoney(c.cents) : "—"]),
    "Aucun nouveau client ce mois-ci.");
  table("Primes à verser", ["Due depuis le", "Client", "Service", "Montant"], [M, M + 78, M + 168, RIGHT - 6],
    r.outstanding.map((x) => [shortDate(x.date), x.name, x.service, bonusMoney(x.cents)]), "Aucune.");
  table("Primes versées ce mois-ci", ["Versée le", "Client", "Service", "Montant"], [M, M + 78, M + 168, RIGHT - 6],
    r.paidInMonth.map((x) => [shortDate(x.date), x.name, x.service, bonusMoney(x.cents)]), "Aucune.");

  if (y < BOTTOM + 60) { newPage(); y = H - 80; }
  text("La prime est due une seule fois par client : après son deuxième paiement pour un abonnement, après la séance pour un Forfait Cortège.",
    M, y, { size: 7.5, opacity: 0.68 });
  y -= 11;
  text("Les clients sont nommés par leur prénom et l'initiale de leur nom seulement.", M, y, { size: 7.5, opacity: 0.68 });
  text("Merci de votre confiance.", M, Math.min(y - 30, BOTTOM + 34), { font: "display", size: 15, color: GREEN });

  const footer = `NIVEX · Repassage à domicile · Montréal · Rive-Sud · ${phoneDashed()} · ${CONTACT_EMAIL} · ${SITE}`;
  pages.forEach((p, i) => {
    page = p;
    rule(BOTTOM - 22);
    const fw = f.body.widthOfTextAtSize(clean("body", footer), 7.5);
    text(footer, W / 2 - fw / 2, BOTTOM - 36, { size: 7.5, opacity: 0.68 });
    if (pages.length > 1) text(`Page ${i + 1} de ${pages.length}`, RIGHT, BOTTOM - 50, { size: 7.5, opacity: 0.68, align: "right" });
  });
  return doc.save();
}
