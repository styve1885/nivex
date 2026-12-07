import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PausedNotice } from "@/components/booking/PausedNotice";
import { PickupPlanForm, type PlanFormConfig } from "@/components/pickup/PickupPlanForm";
import { phoneDashed } from "@/lib/brand";
import { getDict, isLocale } from "@/lib/i18n";
import { getPickupText } from "@/lib/i18n/pickup";
import { getPickupConfig } from "@/lib/pickups";
import { pageMeta } from "@/lib/seo";
import { getSettings } from "@/lib/settings";

/*
 * L'abonnement collecte (7 décembre 2026). Comme `/collecte/reserver`, rendu
 * à la visite : la pause s'y lit à l'arrivée. Les premiers passages se
 * demandent au serveur selon la formule (`/api/pickups/plans/slots`) ; le
 * serveur refait tout à la création (`createPickupSubscription`).
 */

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  return pageMeta(getDict(locale), locale, "/collecte/abonnement", "collecteAbonnement");
}

export default async function PickupPlanPage({
  params, searchParams,
}: { params: Promise<{ locale: string }>; searchParams: Promise<{ formule?: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const sp = await searchParams;
  const t = getDict(locale);
  const p = getPickupText(locale);
  const [s, c] = await Promise.all([getSettings(), getPickupConfig()]);

  if (s.paused) {
    return (
      <div className="bg-linen-100 pt-24">
        <PausedNotice t={t} locale={locale} title={p.plans.cta} />
      </div>
    );
  }

  const config: PlanFormConfig = {
    locale,
    currency: s.currency,
    plans: c.plans.filter((x) => x.active)
      .map(({ key, fr, en, shirts, sheets, everyWeeks, monthCents, active }) => ({ key, fr, en, shirts, sheets, everyWeeks, monthCents, active })),
    prices: {
      hangerCents: c.hangerCents, hangerMax: c.hangerMax, planFeeACents: c.planFeeACents, planFeeBCents: c.planFeeBCents,
      planPantsCents: c.planPantsCents, planWashCents: c.planWashCents, planSheetWashCents: c.planSheetWashCents,
    },
    zoneA: c.zoneA,
    zoneB: c.zoneB,
    phone: phoneDashed(),
    initialPlan: typeof sp.formule === "string" ? sp.formule : null,
    weekdays: locale === "en"
      ? ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
      : ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"],
  };

  return (
    <div className="bg-linen-100 px-5 pb-24 pt-32 sm:px-10 sm:pt-36">
      <div className="mx-auto max-w-5xl">
        <p className="eyebrow">{p.plans.eyebrow}</p>
        <h1 className="mt-4 font-display text-4xl font-light leading-tight text-ink-800 sm:text-5xl">{p.plans.cta}</h1>
        <p className="mt-4 max-w-2xl text-[0.97rem] leading-[1.8] text-ink-700">
          {p.plans.lede}{" "}
          <Link href={`/${locale}/collecte#abonnements-collecte`} className="text-gold-700 underline decoration-gold-400 underline-offset-4 hover:text-gold-600">
            {p.plans.rulesTitle}
          </Link>
        </p>
        <div className="mt-10">
          <PickupPlanForm t={p.form} tp={p.plans.form} c={config} />
        </div>
      </div>
    </div>
  );
}
