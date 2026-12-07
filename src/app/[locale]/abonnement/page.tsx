import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getDict, isLocale } from "@/lib/i18n";
import { getSettings } from "@/lib/settings";
import { servedText } from "@/lib/travel";
import { pageMeta } from "@/lib/seo";
import { PLANS, planCents, planFromParam, planFullCents, planPieces } from "@/lib/pricing";
import { rhythmPhrase } from "@/lib/email";
import { SERIES_CYCLES } from "@/lib/brand";
import { SubscriptionWizard, type SubscriptionConfig } from "@/components/booking/SubscriptionWizard";
import { PausedNotice } from "@/components/booking/PausedNotice";
import { LEGAL_UPDATED } from "@/components/LegalDocument";
import { PickupPlanCards } from "@/components/pickup/PickupPlanCards";
import { getPickupText } from "@/lib/i18n/pickup";
import { getPickupConfig } from "@/lib/pickups";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = getDict(locale);
  return pageMeta(t, locale, "/abonnement", "abonnement");
}

export default async function SubscribePage({
  params, searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ formule?: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const sp = await searchParams;

  const t = getDict(locale);
  const s = await getSettings();

  /* La pause ferme aussi les abonnements : dit dès l'arrivée, comme sur la
     page de réservation. */
  if (s.paused) {
    return (
      <div className="bg-linen-100 pt-24">
        <PausedNotice t={t} locale={locale} title={t.subscribe.title} />
      </div>
    );
  }

  /* Les montants viennent des réglages en vigueur : la page Tarifs et ce
     parcours lisent la même fonction, et la création la relit encore. */
  const config: SubscriptionConfig = {
    locale,
    plans: PLANS.map((p) => ({
      key: p.key,
      name: locale === "en" ? p.en.name : p.fr.name,
      detail: locale === "en" ? p.en.detail : p.fr.detail,
      visits: p.visits,
      minutesPerVisit: p.minutesPerVisit,
      everyWeeks: p.everyWeeks,
      rhythm: rhythmPhrase(p.everyWeeks, locale),
      cycleCents: planCents(p, s),
      fullCents: planFullCents(p, s),
      pieces: planPieces(p),
    })),
    currency: s.currency,
    timezone: s.timezone,
    firstHourFree: s.firstHourFree,
    seriesCycles: SERIES_CYCLES,
    /* Le mot de l'adresse, ou la clé d'un lien d'avant le 1er novembre 2026. */
    initialPlan: planFromParam(sp.formule)?.key ?? null,
    areaText: servedText(s.zonePolicy, locale, t.zoneText),
    legalUpdated: LEGAL_UPDATED,
  };

  /* Les abonnements collecte (7 décembre 2026), sous le parcours : une base
     muette pour la collecte ne retire que cette section. */
  const pickup = await getPickupConfig().catch(() => null);
  const p = getPickupText(locale);

  return (
    <div className="bg-linen-100 pt-24">
      <SubscriptionWizard t={t} config={config} />
      {pickup && (
        <>
          <p className="mx-auto mt-16 max-w-5xl px-7 text-[0.97rem] leading-[1.8] text-ink-700 sm:px-10">{p.plans.fromHome}</p>
          <PickupPlanCards c={pickup} p={p} locale={locale} currency={s.currency} tone="linen-50" />
        </>
      )}
    </div>
  );
}
