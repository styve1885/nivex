import { getDict } from "./i18n";
import type { Settings } from "./settings";
import { CONTACT_EMAIL, PHONE } from "./brand";
import { siteOrigin } from "./google";
import { formatMoney, minutesToText } from "./time";
import { feeTable, feeZones, montrealTravelFree, servedText, type FeeRow } from "./travel";
import { delayFill, pageDescription } from "./seo";
import { DEFAULT_PICKUP_CONFIG, planMonthPieces, servedPlaces, type PickupConfig } from "./pickup-shared";
import { getPickupText } from "./i18n/pickup";
import { cleaningPath, getCleaningText } from "./i18n/cleaning";
import { CLEANING_GROUPS, EXPRESS_PERCENT, cleaningDelayText, expressDelayText } from "./cleaning-shared";
import { faqFill } from "@/components/home/faq-fill";
import { openingLine } from "@/components/home/opening-line";
import {
  PLANS, UNIT_GARMENTS, UNIT_LINEN, cycleTravel, cycleTravelText, planCents, planFullCents, planPieces,
  fillFirst, sessionLength, type UnitPrice,
} from "./pricing";

/**
 * Ce que les assistants lisent de la maison, en Markdown, en français puis
 * en anglais, sur deux fichiers :
 *  — /llms.txt, court : le service, la collecte et livraison, les quartiers de la liste de l'artisan
 *    puis toutes les zones, les cinq abonnements et la séance d'essai avec
 *    leurs prix, le contact et l'horaire, les pages principales, dont la
 *    présentation en vidéo ;
 *  — /llms-full.txt, le détail : pièces à l'unité, frais par zone et coût
 *    d'un cycle en zone payante, conditions, les sept questions et leurs
 *    réponses.
 *
 * Rien n'y est écrit à la main : les prix, la séance d'essai, les zones et
 * leurs frais, l'horaire, les questions et leurs réponses sortent des mêmes
 * réglages et des mêmes dictionnaires que les pages. Un assistant qui les
 * lit cite donc exactement ce que la page affiche.
 */
export function llmsText(s: Settings, pickup: PickupConfig = DEFAULT_PICKUP_CONFIG): string {
  return [shortSection(s, "fr", pickup), shortSection(s, "en", pickup)].join("\n\n---\n\n");
}

export function llmsFullText(s: Settings, pickup: PickupConfig = DEFAULT_PICKUP_CONFIG): string {
  return [section(s, "fr", pickup), section(s, "en", pickup)].join("\n\n---\n\n");
}

/**
 * La collecte et livraison (6 décembre 2026), depuis les réglages de l'onglet
 * Collectes : ce qu'elle fait et ses délais, les lieux, les frais et leur
 * seuil, et, dans la version détaillée, le prix de chaque pièce et les
 * conditions.
 */
function pickupLines(c: PickupConfig, s: Settings, lang: "fr" | "en", full: boolean): string[] {
  const p = getPickupText(lang);
  const money = (x: number) => formatMoney(x, s.currency, lang);
  const d = delayFill(c, lang);
  const fill = (x: string) => x.replace("{hours}", d.hours).replace("{days}", d.days);
  const { towns, montreal } = servedPlaces(c);
  const areas = [
    ...(montreal ? [p.zone.montreal] : []),
    ...(towns.length ? [p.zone.southShore.replace("{towns}", towns.join(", "))] : []),
  ].join(lang === "en" ? " and " : " et ");
  const fee = (x: number) => (x > 0 ? money(x) : lang === "en" ? "free" : "offertes");
  const products = c.products.filter((x) => x.active);
  return [
    `## ${p.prices.fees}`,
    "",
    `${p.title} ${fill(p.lede)}`,
    ...(areas ? ["", p.zone.served.replace("{areas}", areas)] : []),
    "",
    `- ${p.prices.zoneA.replace("{fee}", fee(c.feeACents))}`,
    `- ${p.prices.zoneB.replace("{fee}", fee(c.feeBCents))}`,
    `- ${p.prices.freeFrom.replace("{amount}", money(c.freeFromCents))}`,
    ...(full ? planLines(c, p, money, lang) : []),
    ...(full ? [
      "",
      `### ${p.prices.title}`,
      "",
      p.prices.lede,
      "",
      ...products.map((x) => `- ${lang === "en" ? x.en : x.fr} : ${money(x.priceCents)}`),
      ...(c.hangerMax > 0 ? [`- ${p.prices.hanger.replace("{price}", money(c.hangerCents)).replace("{max}", String(c.hangerMax))}`] : []),
      "",
      `### ${p.refused.title}`,
      "",
      ...p.refused.items.map((x) => `- ${x}`),
      "",
      `### ${p.conditions.title}`,
      "",
      ...p.conditions.items.map((x) => `- ${x}`),
    ] : []),
    "",
  ];
}

/**
 * Le nettoyage (29 décembre 2026) : ce qu'il est et son délai ; dans la
 * version détaillée, la grille, prix avant taxes. Le nettoyeur partenaire
 * n'est jamais nommé.
 */
function cleaningLines(s: Settings, lang: "fr" | "en", full: boolean): string[] {
  const t = getCleaningText(lang);
  const money = (x: number) => formatMoney(x, s.currency, lang);
  const percent = lang === "en" ? `${EXPRESS_PERCENT}%` : `${EXPRESS_PERCENT}\u00a0%`;
  return [
    `## ${t.eyebrow}`,
    "",
    ...(full ? [t.lede, ""] : []),
    `- ${t.delay.replace("{days}", cleaningDelayText(lang)).replace("{express}", expressDelayText(lang)).replace("{percent}", percent)}`,
    `- ${t.taxNote}.`,
    ...(full ? CLEANING_GROUPS.flatMap((g) => [
      "",
      `### ${lang === "en" ? g.en : g.fr}`,
      "",
      ...g.items.map((x) => `- ${lang === "en" ? x.en : x.fr} : ${money(x.cents)} ${t.plusTax}`),
    ]) : []),
    "",
  ];
}

/* Les abonnements collecte (7 décembre 2026) : chaque formule et son prix,
   puis les frais par passage, depuis l'onglet Collectes. */
function planLines(c: PickupConfig, p: ReturnType<typeof getPickupText>, money: (x: number) => string, lang: "fr" | "en"): string[] {
  const plans = c.plans.filter((x) => x.active);
  if (plans.length === 0) return [];
  const t = p.plans;
  const n = (x: string, v: number) => x.replace("{n}", String(v)).replace(/\u00a0/g, " ");
  const feeA = c.planFeeACents > 0 ? t.feeZone.replace("{fee}", money(c.planFeeACents)) : t.feesIncluded;
  const feeB = c.planFeeBCents > 0 ? money(c.planFeeBCents) : t.feesIncluded;
  return [
    "",
    `### ${t.eyebrow}`,
    "",
    ...plans.map((x) => {
      const m = planMonthPieces(x);
      return `- ${lang === "en" ? x.en : x.fr} : ${money(x.monthCents)} ${t.perMonth}, ${n(t.shirtsMonth, m.shirts)}${m.sheets ? ` ${n(t.sheetsMonth, m.sheets)}` : ""}, ${(x.everyWeeks === 2 ? t.biweekly : t.weekly).toLowerCase()}`;
    }),
    `- ${t.fees.replace("{feeA}", feeA).replace("{feeB}", feeB)}`,
  ];
}

/** Une zone et ses frais, en une ligne. */
function feeLine(f: FeeRow, t: ReturnType<typeof getDict>, withSectors = true): string {
  const price = f.free ? t.tarifs.terms.travelFree
    : f.short === f.long ? t.tarifs.terms.travelFlat.replace("{fee}", f.short)
      : `${t.tarifs.terms.travelShort.replace("{fee}", f.short).replace("{hours}", f.threshold)} ; `
        + t.tarifs.terms.travelLong.replace("{fee}", f.long).replace("{hours}", f.threshold);
  /* Les secteurs de la zone, puis ce que son repli couvre en plus ; la
     version courte de l'onglet en tête, la phrase de l'appel pour la zone C. */
  const covers = [...f.sectors,
    ...(f.fallback === "H" ? [t.tarifs.terms.fallbackH] : f.fallback === "*" ? [t.tarifs.terms.fallbackAll] : [])];
  return `- ${f.zone} : ${price}.`
    + (f.summary ? ` ${f.summary}` : "")
    + (withSectors && covers.length ? ` (${covers.join(", ")})` : "")
    + (f.callFirst ? ` ${t.zoneText.callFirst}` : "");
}

/* Le français met une espace avant les deux-points ; l'anglais, non. */
const punctuate = (text: string, lang: "fr" | "en") =>
  lang === "en" ? text.replace(/ : /g, ": ").replace(/ ; /g, "; ") : text;

/* Le contact : téléphone, courriel, puis l'horaire de l'onglet Réglages, la
   même ligne que le bloc « Nous écrire » (`openingLine`). */
function contactLines(s: Settings, lang: "fr" | "en", t: ReturnType<typeof getDict>): string[] {
  const L = LABELS[lang];
  const hours = openingLine(t, s, lang);
  return [
    `- ${L.phone} : ${PHONE}`,
    `- ${L.email} : ${CONTACT_EMAIL}`,
    ...(hours ? [`- ${t.footer.hours} : ${hours}`] : []),
  ];
}

function shortSection(s: Settings, lang: "fr" | "en", pickup: PickupConfig): string {
  const t = getDict(lang);
  const origin = siteOrigin();
  const money = (c: number) => formatMoney(c, s.currency, lang);
  const L = LABELS[lang];
  const plans = PLANS.map((p) => {
    const text = lang === "en" ? p.en : p.fr;
    return `- ${text.name} : ${money(planCents(p, s))} ${t.pricing.perCycle}, ${text.short.charAt(0).toLowerCase()}${text.short.slice(1)}`;
  });
  const lines = [
    `# ${L.title}`,
    "",
    `> ${pageDescription("home", lang, s)}`,
    "",
    ...pickupLines(pickup, s, lang, false),
    ...cleaningLines(s, lang, false),
    `## ${L.zones}`,
    "",
    servedText(s.zonePolicy, lang, t.zoneText),
    ...(montrealTravelFree(s.zonePolicy) ? ["", t.zoneText.montrealFree] : []),
    "",
    /* La version courte : chaque zone par son résumé ; la liste de ses
       secteurs est dans llms-full.txt. */
    ...feeTable(s.zonePolicy, lang, money).map((f) => feeLine(f, t, false)),
    "",
    `## ${t.tarifs.plans.title}`,
    "",
    ...plans,
    "",
    `## ${L.trial}`,
    "",
    fillFirst((s.firstHourFree ? t.tarifs.trialFirst : t.tarifs.trial).replace("{min}", minutesToText(sessionLength(s), lang)), s, lang),
    "",
    `## ${t.nav.contact}`,
    "",
    ...contactLines(s, lang, t),
    "",
    `## ${L.pages}`,
    "",
    `- [${t.nav.home}](${origin}/${lang})`,
    `- [${t.nav.pickup}](${origin}/${lang}/collecte)`,
    `- [${t.tarifs.eyebrow}](${origin}/${lang}/tarifs)`,
    `- [${t.footer.cleaning}](${origin}${cleaningPath(lang)})`,
    `- [${t.montreal.eyebrow}](${origin}/${lang}/montreal)`,
    `- [${t.booking.title}](${origin}/${lang}/reserver)`,
    `- [${t.tarifs.plans.title}](${origin}/${lang}/abonnement)`,
    `- [${t.video.pageName}](${origin}/${lang}/presentation)`,
    `- [${L.full}](${origin}/llms-full.txt)`,
  ];
  return punctuate(lines.join("\n"), lang);
}

function section(s: Settings, lang: "fr" | "en", pickup: PickupConfig): string {
  const t = getDict(lang);
  const origin = siteOrigin();
  const money = (c: number) => formatMoney(c, s.currency, lang);
  const range = (u: UnitPrice) => (u.toCents ? `${money(u.cents)} – ${money(u.toCents)}` : money(u.cents));
  const label = (u: UnitPrice) => (lang === "en" ? u.en : u.fr);
  const L = LABELS[lang];
  const min = minutesToText(sessionLength(s), lang);

  const plans = PLANS.map((p) => {
    const text = lang === "en" ? p.en : p.fr;
    return `- ${t.meta.plan.replace("{name}", text.name)} : ${money(planCents(p, s))} ${t.pricing.perCycle}`
      + ` (${t.pricing.insteadOf} ${money(planFullCents(p, s))}). ${text.detail} `
      + `${t.capacity.perCycle.replace("{n}", String(planPieces(p)))}.`;
  });

  const fees = feeTable(s.zonePolicy, lang, money).map((f) => feeLine(f, t));

  /* Le coût d'un cycle dans chaque zone payante, comme sur la page Tarifs. */
  const cycles = feeZones(s.zonePolicy).flatMap(({ zone }) => [
    `### ${t.tarifs.terms.cycleTitle.replace("{zone}", lang === "en" ? zone.nameEn || zone.nameFr : zone.nameFr)}`,
    "",
    ...cycleTravel(zone, s).map((c) => `- ${cycleTravelText(c, t, lang, money)}`),
    "",
  ]);

  const faq = t.faq.items.map((f) => `### ${f.q}\n\n${faqFill(f.a, t, s, lang)}`);

  const lines = [
    `# NIVEX — ${t.meta.service}`,
    "",
    `> ${pageDescription("home", lang, s)}`,
    "",
    ...pickupLines(pickup, s, lang, true),
    ...cleaningLines(s, lang, true),
    `## ${L.prices}`,
    "",
    ...plans,
    `- ${fillFirst((s.firstHourFree ? t.tarifs.trialFirst : t.tarifs.trial).replace("{min}", min), s, lang)}`,
    `- ${t.tarifs.conditions.extraHour.replace("{rate}", money(s.hourlyRate))}`,
    ...(s.firstHourFree ? [`- ${fillFirst(t.pricing.firstFree, s, lang)} : ${fillFirst(t.pricing.firstFreeConditions, s, lang)}`] : []),
    `- ${t.capacity.caveat}`,
    "",
    `## ${t.tarifs.units.title}`,
    "",
    t.tarifs.units.lede,
    "",
    ...[...UNIT_LINEN, ...UNIT_GARMENTS].map((u) => `- ${label(u)} : ${range(u)}`),
    "",
    `## ${t.tarifs.terms.travel}`,
    "",
    servedText(s.zonePolicy, lang, t.zoneText),
    ...(montrealTravelFree(s.zonePolicy) ? ["", t.zoneText.montrealFree] : []),
    "",
    ...fees,
    "",
    t.tarifs.terms.travelNote,
    "",
    ...cycles,
    `## ${t.tarifs.conditions.title}`,
    "",
    ...t.tarifs.conditions.items.map((c) => `- ${c}`),
    "",
    `## ${t.faq.eyebrow}`,
    "",
    faq.join("\n\n"),
    "",
    `## ${L.pages}`,
    "",
    `- [${t.nav.home}](${origin}/${lang})`,
    `- [${t.nav.pickup}](${origin}/${lang}/collecte)`,
    `- [${t.tarifs.eyebrow}](${origin}/${lang}/tarifs)`,
    `- [${t.footer.cleaning}](${origin}${cleaningPath(lang)})`,
    `- [${t.booking.title}](${origin}/${lang}/reserver)`,
    `- [${t.tarifs.plans.title}](${origin}/${lang}/abonnement)`,
    `- [${t.montreal.eyebrow}](${origin}/${lang}/montreal)`,
    `- [${t.video.pageName}](${origin}/${lang}/presentation)`,
    "",
    `## ${t.nav.contact}`,
    "",
    ...contactLines(s, lang, t),
  ];
  return punctuate(lines.join("\n"), lang);
}

const LABELS = {
  fr: {
    title: "NIVEX Repassage à domicile", prices: "Abonnements et séance d'essai", pages: "Pages",
    phone: "Téléphone", email: "Courriel", zones: "Zones desservies", trial: "Séance d'essai",
    full: "Version détaillée pour les assistants",
  },
  en: {
    title: "NIVEX In-Home Ironing", prices: "Subscriptions and trial session", pages: "Pages",
    phone: "Phone", email: "Email", zones: "Areas served", trial: "Trial session",
    full: "Detailed version for assistants",
  },
} as const;
