import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { CleaningPage } from "@/components/cleaning/CleaningPage";
import { getDict } from "@/lib/i18n";
import { getPickupConfig } from "@/lib/pickups";
import { pageMeta } from "@/lib/seo";
import { getSettingsStrict } from "@/lib/settings";

/*
 * Le nettoyage, en anglais : /en/cleaning. Le français vit sous /fr/nettoyage
 * (lib/pages.ts, `enPath`) ; l'autre langue, ici, est introuvable, et
 * next.config.ts la redirige.
 */

export const revalidate = 300;

const config = cache(getPickupConfig);

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  return pageMeta(getDict(locale), locale, { fr: "/nettoyage", en: "/cleaning" }, "nettoyage");
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (locale !== "en") notFound();
  const [c, s] = await Promise.all([config(), getSettingsStrict()]);
  return <CleaningPage locale="en" currency={s.currency} pickup={c} />;
}
