import Link from "next/link";
import { ArrowIcon } from "@/components/Icons";
import {
  CLEANING_GROUPS, CLEANING_PLAN_KEYS, EXPRESS_PERCENT, REDO_DAYS, cleaningDelayText, expressDelayText,
} from "@/lib/cleaning-shared";
import { getCleaningText } from "@/lib/i18n/cleaning";
import type { PickupConfig } from "@/lib/pickup-shared";
import { PLANS } from "@/lib/pricing";
import { cleaningServiceJsonLd, jsonLdHtml } from "@/lib/seo";
import { formatMoney } from "@/lib/time";

/*
 * Le nettoyage (29 décembre 2026) : la grille, prix avant taxes, puis les
 * conditions. Un service secondaire : le pied de page, Tarifs et la collecte
 * y mènent, jamais le menu ni l'accueil. Les prix vivent dans
 * lib/cleaning-shared.ts ; les frais de collecte, dans l'onglet Collectes.
 * Le nettoyeur partenaire n'est jamais nommé.
 */
export function CleaningPage({ locale, currency, pickup }: { locale: "fr" | "en"; currency: string; pickup: PickupConfig }) {
  const t = getCleaningText(locale);
  const en = locale === "en";
  const money = (x: number) => formatMoney(x, currency, locale);
  const fee = (cents: number) => (cents > 0 ? money(cents) : en ? "free" : "offerte");
  const names = CLEANING_PLAN_KEYS.map((k) => PLANS.find((p) => p.key === k)).filter(Boolean)
    .map((p) => (en ? p!.en.name : p!.fr.name));
  const plans = names.length > 1 ? `${names.slice(0, -1).join(", ")}${t.and}${names[names.length - 1]}` : names.join("");
  const percent = en ? `${EXPRESS_PERCENT}%` : `${EXPRESS_PERCENT}\u00a0%`;
  const redoDays = en ? `${REDO_DAYS} days` : `${REDO_DAYS}\u00a0jours`;
  const [pickupBefore, pickupAfter] = t.pickup
    .replace("{feeA}", fee(pickup.feeACents)).replace("{feeB}", fee(pickup.feeBCents)).replace("{free}", money(pickup.freeFromCents))
    .split("{pickup}");

  const conditions = [
    t.delay.replace("{days}", cleaningDelayText(locale)).replace("{express}", expressDelayText(locale)).replace("{percent}", percent),
    t.subscribers.replace("{plans}", plans),
    null,
    t.shirts,
    t.redo.replace("{days}", redoDays),
  ];

  return (
    <div className="bg-linen-100">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdHtml(cleaningServiceJsonLd(currency, locale)) }} />

      {/* — En-tête — */}
      <section className="px-7 pb-14 pt-36 sm:px-10 sm:pb-16 sm:pt-40">
        <div className="mx-auto max-w-4xl">
          <p className="eyebrow">{t.eyebrow}</p>
          <h1 className="mt-5 max-w-3xl font-display text-4xl font-light leading-tight text-ink-800 sm:text-5xl">{t.title}</h1>
          <p className="mt-7 max-w-2xl text-[1.05rem] leading-[1.85] text-ink-700">{t.lede}</p>
        </div>
      </section>

      {/* — La grille — */}
      <section id="grille" className="scroll-mt-24 bg-linen-50 px-7 py-16 sm:px-10 sm:py-20">
        <div className="mx-auto max-w-4xl">
          <p className="border-l-2 border-gold-500 pl-4 text-[0.95rem] font-medium text-ink-800">{t.taxNote}</p>
          <div className="mt-10 grid gap-x-10 gap-y-12 md:grid-cols-2">
            {CLEANING_GROUPS.map((g) => (
              <div key={g.key}>
                <h2 className="font-display text-2xl font-light text-ink-800">{en ? g.en : g.fr}</h2>
                <table className="mt-4 w-full border-collapse text-left text-[0.95rem]">
                  <thead className="sr-only">
                    <tr><th scope="col">{t.itemHeader}</th><th scope="col">{t.priceHeader}</th></tr>
                  </thead>
                  <tbody className="border-t border-gold-400/60">
                    {g.items.map((x) => (
                      <tr key={x.key} className="border-b border-gold-300/40">
                        <th scope="row" className="py-3 pr-4 font-normal text-ink-800">{en ? x.en : x.fr}</th>
                        <td className="whitespace-nowrap py-3 text-right">
                          <span className="font-display text-[1.15rem] text-ink-800">{money(x.cents)}</span>
                          <span className="ml-2 text-[0.78rem] text-ink-500">{t.plusTax}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* — Conditions — */}
      <section id="conditions" className="scroll-mt-24 px-7 py-16 sm:px-10 sm:py-20">
        <div className="mx-auto max-w-4xl">
          <h2 className="font-display text-3xl font-light leading-tight text-ink-800 sm:text-4xl">{t.conditionsTitle}</h2>
          <ul className="mt-8 border-t border-gold-300/40">
            {conditions.map((x, i) => (
              <li key={i} className="relative border-b border-gold-300/40 py-5 pl-7 text-[0.95rem] leading-[1.8] text-ink-700">
                <span aria-hidden="true" className="absolute left-0 top-[1.5rem] text-[0.7rem] text-gold-500">◇</span>
                {x ?? (
                  <>
                    {pickupBefore}
                    <Link href={`/${locale}/collecte`} className="text-gold-700 underline decoration-gold-400 underline-offset-2 hover:text-gold-600">
                      {t.pickupLink}
                    </Link>
                    {pickupAfter}
                  </>
                )}
              </li>
            ))}
          </ul>
          <div className="mt-12 flex flex-col gap-5 sm:flex-row sm:items-center sm:gap-7">
            <Link href={`/${locale}/collecte/reserver`} className="btn w-full sm:w-auto">{t.ctaPickup}<ArrowIcon /></Link>
            <Link href={`/${locale}#contact`}
              className="text-[0.95rem] text-gold-700 underline decoration-gold-400 underline-offset-4 transition-colors hover:text-gold-600">
              {t.ctaContact}
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
