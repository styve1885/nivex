import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PausedNotice } from "@/components/booking/PausedNotice";
import { PickupForm, type PickupFormConfig } from "@/components/pickup/PickupForm";
import { phoneDashed } from "@/lib/brand";
import { getDict, isLocale } from "@/lib/i18n";
import { getPickupText } from "@/lib/i18n/pickup";
import { getPickupConfig } from "@/lib/pickups";
import { delayFill, pageMeta } from "@/lib/seo";
import { getSettings } from "@/lib/settings";

/*
 * La réservation d'une collecte (6 décembre 2026). Comme `/reserver`, rendue
 * à la visite : la pause s'y lit à l'arrivée. Les créneaux se demandent au
 * serveur selon le lavage (`/api/pickups/slots`) ; le serveur refait tout à
 * la création (`createPickup`).
 */

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const c = await getPickupConfig().catch(() => null);
  const lang = locale === "en" ? "en" : "fr";
  return pageMeta(getDict(locale), locale, "/collecte/reserver", "collecteReserver", undefined,
    c ? delayFill(c, lang) : { hours: lang === "en" ? "24 hours" : "24 heures", days: lang === "en" ? "3 days" : "3 jours" });
}

export default async function PickupBookPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDict(locale);
  const p = getPickupText(locale);
  const [s, c] = await Promise.all([getSettings(), getPickupConfig()]);

  if (s.paused) {
    return (
      <div className="bg-linen-100 pt-24">
        <PausedNotice t={t} locale={locale} title={p.cta} />
      </div>
    );
  }

  const delays = delayFill(c, locale);
  const config: PickupFormConfig = {
    locale,
    currency: s.currency,
    products: c.products.filter((x) => x.active)
      .map(({ key, fr, en, priceCents, washCents, linen }) => ({ key, fr, en, priceCents, washCents, linen })),
    hangerCents: c.hangerCents,
    hangerMax: c.hangerMax,
    feeACents: c.feeACents,
    feeBCents: c.feeBCents,
    freeFromCents: c.freeFromCents,
    zoneA: c.zoneA,
    zoneB: c.zoneB,
    hours: delays.hours,
    days: delays.days,
    phone: phoneDashed(),
  };

  return (
    <div className="bg-linen-100 px-5 pb-24 pt-32 sm:px-10 sm:pt-36">
      <div className="mx-auto max-w-5xl">
        <p className="eyebrow">{p.eyebrow}</p>
        <h1 className="mt-4 font-display text-4xl font-light leading-tight text-ink-800 sm:text-5xl">{p.cta}</h1>
        <p className="mt-4 max-w-2xl text-[0.97rem] leading-[1.8] text-ink-700">
          {p.lede.replace("{hours}", delays.hours).replace("{days}", delays.days)}{" "}
          <Link href={`/${locale}/reserver`} className="text-gold-700 underline decoration-gold-400 underline-offset-4 hover:text-gold-600">
            {p.home}
          </Link>
        </p>
        <div className="mt-10">
          <PickupForm t={p.form} c={config} />
        </div>
      </div>
    </div>
  );
}
