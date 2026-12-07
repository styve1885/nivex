import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { ArrowIcon } from "@/components/Icons";
import { PickupPlanCards } from "@/components/pickup/PickupPlanCards";
import { PickupZoneCheck } from "@/components/pickup/PickupZoneCheck";
import { phoneDashed } from "@/lib/brand";
import { getDict, isLocale } from "@/lib/i18n";
import { getPickupText } from "@/lib/i18n/pickup";
import { servedPlaces } from "@/lib/pickup-shared";
import { getPickupConfig } from "@/lib/pickups";
import { delayFill, jsonLdHtml, pageMeta, pickupServiceJsonLd } from "@/lib/seo";
import { getSettingsStrict } from "@/lib/settings";
import { formatMoney } from "@/lib/time";

/*
 * La collecte et livraison (6 décembre 2026) : trois étapes, la grille des
 * prix, les abonnements collecte (7 décembre 2026), la zone, ce que nous prenons et ce que nous refusons, les conditions.
 *
 * Tout chiffre vient de l'onglet Collectes (`getPickupConfig`, lecture
 * stricte : une base muette fait échouer la régénération, et la dernière page
 * réussie reste servie). Les textes vivent dans lib/i18n/pickup.ts, hors des
 * dictionnaires.
 */

export const revalidate = 300;

const config = cache(getPickupConfig);

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const c = await config();
  return pageMeta(getDict(locale), locale, "/collecte", "collecte", undefined, delayFill(c, locale === "en" ? "en" : "fr"));
}

export default async function PickupPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const [c, s] = await Promise.all([config(), getSettingsStrict()]);
  const p = getPickupText(locale);
  const en = locale === "en";
  const money = (x: number) => formatMoney(x, s.currency, locale);
  const delays = delayFill(c, locale);
  const fill = (x: string) => x.replace("{hours}", delays.hours).replace("{days}", delays.days);
  const products = c.products.filter((x) => x.active);
  const garments = products.filter((x) => !x.linen);
  const linen = products.filter((x) => x.linen);
  const anyWash = products.some((x) => x.washCents > 0);

  const { towns, montreal } = servedPlaces(c);
  const and = en ? " and " : " et ";
  const areas = [
    ...(montreal ? [p.zone.montreal] : []),
    ...(towns.length ? [p.zone.southShore.replace("{towns}", towns.join(", "))] : []),
  ].join(and);

  const feeText = (cents: number) => (cents > 0 ? money(cents) : en ? "free" : "offertes");
  const colon = en ? ":" : "\u00a0:";
  const checkLabels = {
    postal: p.form.postal,
    inA: `${p.form.inZone.replace("{zone}", "A")} ${p.form.fee}${colon} ${feeText(c.feeACents)}.`,
    inB: `${p.form.inZone.replace("{zone}", "B")} ${p.form.fee}${colon} ${feeText(c.feeBCents)}.`,
    out: p.form.outOfZone.replace("{phone}", phoneDashed()),
  };

  const table = (items: typeof products) => (
    <table className="w-full border-collapse text-left text-[0.95rem]">
      <thead>
        <tr className="border-b border-gold-400/60 text-[10px] uppercase tracking-[0.22em] text-gold-600">
          <th scope="col" className="py-3 pr-4 font-normal">{p.prices.piece}</th>
          <th scope="col" className="py-3 pr-4 text-right font-normal">{p.prices.price}</th>
          {anyWash && <th scope="col" className="py-3 text-right font-normal">{p.prices.withWash}</th>}
        </tr>
      </thead>
      <tbody>
        {items.map((x) => (
          <tr key={x.key} className="border-b border-gold-300/40">
            <th scope="row" className="py-3.5 pr-4 font-normal text-ink-800">{en ? x.en : x.fr}</th>
            <td className="py-3.5 pr-4 text-right font-display text-[1.15rem] text-ink-800">{money(x.priceCents)}</td>
            {anyWash && (
              <td className="py-3.5 text-right text-ink-600">{x.washCents > 0 ? `+\u00a0${money(x.washCents)}` : "—"}</td>
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );

  return (
    <div className="bg-linen-100">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdHtml(pickupServiceJsonLd(c, s.currency, locale)) }} />

      {/* — En-tête — */}
      <section className="px-7 pb-16 pt-36 sm:px-10 sm:pb-20 sm:pt-40">
        <div className="mx-auto max-w-4xl">
          <p className="eyebrow">{p.eyebrow}</p>
          <h1 className="mt-5 max-w-3xl font-display text-4xl font-light leading-tight text-ink-800 sm:text-5xl">{p.title}</h1>
          <p className="mt-7 max-w-2xl text-[1.05rem] leading-[1.85] text-ink-700">{fill(p.lede)}</p>
          <div className="mt-10 flex flex-col gap-5 sm:flex-row sm:items-center sm:gap-7">
            <Link href={`/${locale}/collecte/reserver`} className="btn w-full sm:w-auto">{p.cta}<ArrowIcon /></Link>
            <Link href={`/${locale}/reserver`}
              className="text-[0.95rem] text-gold-700 underline decoration-gold-400 underline-offset-4 transition-colors hover:text-gold-600">
              {p.home}
            </Link>
          </div>
        </div>
      </section>

      {/* — Trois étapes — */}
      <section className="bg-linen-50 px-7 py-20 sm:px-10 sm:py-24">
        <div className="mx-auto max-w-4xl">
          <h2 className="font-display text-3xl font-light leading-tight text-ink-800 sm:text-4xl">{p.steps.title}</h2>
          <ol className="mt-10 grid gap-8 md:grid-cols-3">
            {p.steps.items.map((x, i) => (
              <li key={x.title} className="border-t border-gold-400/60 pt-5">
                <span className="font-display text-3xl text-gold-600" aria-hidden="true">{i + 1}</span>
                <h3 className="mt-3 font-display text-[1.3rem] leading-snug text-ink-800">
                  <span className="sr-only">{i + 1}. </span>{x.title}
                </h3>
                <p className="mt-2 text-[0.95rem] leading-[1.8] text-ink-700">{fill(x.body)}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* — Les prix — */}
      <section id="prix" className="scroll-mt-24 px-7 py-20 sm:px-10 sm:py-24">
        <div className="mx-auto max-w-4xl">
          <h2 className="font-display text-3xl font-light leading-tight text-ink-800 sm:text-4xl">{p.prices.title}</h2>
          <p className="mt-4 max-w-2xl text-[0.97rem] leading-[1.8] text-ink-700">{p.prices.lede}</p>
          <div className="mt-10 grid gap-10 md:grid-cols-2">
            <div className="border border-gold-400/60 bg-linen-50 px-6 py-6 sm:px-8">{table(garments)}</div>
            {linen.length > 0 && <div className="border border-gold-400/60 bg-linen-50 px-6 py-6 sm:px-8">{table(linen)}</div>}
          </div>

          <div className="mt-10 grid gap-6 md:grid-cols-2">
            <div className="border-t border-gold-300/50 pt-5">
              <h3 className="text-[10px] uppercase tracking-[0.22em] text-gold-600">{p.prices.options}</h3>
              <ul className="mt-3 space-y-2.5 text-[0.95rem] leading-[1.75] text-ink-700">
                {anyWash && <li>{p.prices.washOption}</li>}
                {c.hangerMax > 0 && (
                  <li>{p.prices.hanger.replace("{price}", money(c.hangerCents)).replace("{max}", String(c.hangerMax))}</li>
                )}
                <li>{p.prices.perfume}, {p.prices.included}.</li>
                <li>{p.prices.starch}, {p.prices.included}.</li>
              </ul>
            </div>
            <div className="border-t border-gold-300/50 pt-5">
              <h3 className="text-[10px] uppercase tracking-[0.22em] text-gold-600">{p.prices.fees}</h3>
              <ul className="mt-3 space-y-2.5 text-[0.95rem] leading-[1.75] text-ink-700">
                <li>{p.prices.zoneA.replace("{fee}", feeText(c.feeACents))}</li>
                <li>{p.prices.zoneB.replace("{fee}", feeText(c.feeBCents))}</li>
                <li className="text-gold-700">{p.prices.freeFrom.replace("{amount}", money(c.freeFromCents))}</li>
                <li>{p.prices.noTax}</li>
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* — Les abonnements collecte (7 décembre 2026) — */}
      <PickupPlanCards c={c} p={p} locale={locale} currency={s.currency} />

      {/* — La zone — */}
      <section className="px-7 py-20 sm:px-10 sm:py-24">
        <div className="mx-auto max-w-4xl">
          <h2 className="font-display text-3xl font-light leading-tight text-ink-800 sm:text-4xl">{p.zone.title}</h2>
          {areas && <p className="mt-5 max-w-2xl text-[1rem] leading-[1.85] text-ink-700">{p.zone.served.replace("{areas}", areas)}</p>}
          <p className="mt-3 text-[0.95rem] text-ink-600">{p.zone.check}</p>
          <PickupZoneCheck zoneA={c.zoneA} zoneB={c.zoneB} labels={checkLabels} />
        </div>
      </section>

      {/* — Ce que nous prenons, ce que nous refusons — */}
      <section className="bg-linen-50 px-7 py-20 sm:px-10 sm:py-24">
        <div className="mx-auto grid max-w-4xl gap-12 md:grid-cols-2">
          <div>
            <h2 className="font-display text-3xl font-light leading-tight text-ink-800">{p.accepted.title}</h2>
            <ul className="mt-6 border-t border-gold-300/40">
              {products.map((x) => (
                <li key={x.key} className="border-b border-gold-300/40 py-3 text-[0.95rem] text-ink-700">{en ? x.en : x.fr}</li>
              ))}
            </ul>
          </div>
          <div>
            <h2 className="font-display text-3xl font-light leading-tight text-ink-800">{p.refused.title}</h2>
            <ul className="mt-6 border-t border-gold-300/40">
              {p.refused.items.map((x) => (
                <li key={x} className="border-b border-gold-300/40 py-3 text-[0.95rem] text-ink-700">{x}</li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* — Conditions — */}
      <section id="conditions" className="scroll-mt-24 px-7 py-20 sm:px-10 sm:py-24">
        <div className="mx-auto max-w-4xl">
          <h2 className="font-display text-3xl font-light leading-tight text-ink-800 sm:text-4xl">{p.conditions.title}</h2>
          <ul className="mt-10 border-t border-gold-300/40">
            {p.conditions.items.map((x) => (
              <li key={x} className="relative border-b border-gold-300/40 py-5 pl-7 text-[0.95rem] leading-[1.8] text-ink-700">
                <span aria-hidden="true" className="absolute left-0 top-[1.5rem] text-[0.7rem] text-gold-500">◇</span>
                {x}
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* — Pour finir — */}
      <section className="bg-linen-50 px-7 py-20 text-center sm:px-10 sm:py-24">
        <div className="mx-auto max-w-2xl">
          <h2 className="font-display text-3xl font-light leading-tight text-ink-800 sm:text-4xl">{p.closing.title}</h2>
          <div className="mt-9 flex flex-col items-center gap-5">
            <Link href={`/${locale}/collecte/reserver`} className="btn w-full sm:w-auto">{p.cta}<ArrowIcon /></Link>
            <Link href={`/${locale}/reserver`}
              className="text-[0.95rem] text-gold-700 underline decoration-gold-400 underline-offset-4 transition-colors hover:text-gold-600">
              {p.closing.home}
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
