import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getDict, isLocale } from "@/lib/i18n";
import { getSettingsStrict } from "@/lib/settings";
import { contactEmail } from "@/lib/brand";
import { servedText } from "@/lib/travel";
import { Hero } from "@/components/home/Hero";
import { Story } from "@/components/home/Story";
import { Services } from "@/components/home/Services";
import { HowItWorks } from "@/components/home/HowItWorks";
import { BeforeAfter, BeforeAfterBanner } from "@/components/home/BeforeAfter";
import { Pricing } from "@/components/home/Pricing";
import { Areas } from "@/components/home/Areas";
import { Faq } from "@/components/home/Faq";
import { faqFill } from "@/components/home/faq-fill";
import { faqJsonLd, jsonLdHtml, pageMeta, presentationVideoJsonLd, websiteJsonLd } from "@/lib/seo";
import { Contact } from "@/components/home/Contact";
import { openingLine } from "@/components/home/opening-line";
import { ClosingCta } from "@/components/home/ClosingCta";
import { VideoIntro } from "@/components/home/VideoIntro";
import { getPickupConfig } from "@/lib/pickups";
import { delayFill } from "@/lib/seo";

export const revalidate = 300;

/* Son titre, sa description (avec le plus bas montant par cycle, tiré des
   réglages), son adresse canonique et ses deux langues. */
export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  return pageMeta(getDict(locale), locale, "", "home", await getSettingsStrict());
}

export default async function HomePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();

  const t = getDict(locale);
  const [settings, pickup] = await Promise.all([getSettingsStrict(), getPickupConfig()]);
  /* Les délais de la collecte, que le héros annonce (onglet Collectes). */
  const delays = delayFill(pickup, locale);

  /* Données structurées : le site, et la foire aux questions telle qu'elle
     s'affiche, remplie une seule fois pour les deux. La fiche LocalBusiness
     vient de la racine, sur toutes les pages. */
  const siteLd = websiteJsonLd(locale);
  const faqItems = t.faq.items.map((f) => ({ q: f.q, a: faqFill(f.a, t, settings, locale) }));
  const faqLd = faqJsonLd(faqItems);
  /* La vidéo de présentation, que montre la section qui suit le héros. Sa
     page à elle (/presentation) porte la même, comme contenu principal. */
  const videoLd = presentationVideoJsonLd(locale);

  /* Faq et Contact sont des composants clients : leurs props s'écrivent dans
     la page, lisibles par n'importe qui, et chaque octet se télécharge avant
     qu'elle réponde. Ils ne reçoivent donc que ce qu'ils affichent, écrit ici,
     et des objets neufs : le dictionnaire entier pesait 47 Ko, le quart de la
     page, et les réglages portent le compte Google de l'artisan. */

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdHtml(siteLd) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdHtml(faqLd) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdHtml(videoLd) }} />

      {/* L'ordre du 23 octobre 2026, pour un accueil deux fois plus court.
          Le ruban (Marquee), la galerie (Gallery, dont les photos vivent
          maintenant sous les prestations) et le protocole (Protocol) ont
          quitté la page ; leurs composants et leurs textes restent, pour
          pouvoir les remettre. La vidéo de présentation s'est glissée entre
          le héros et le déroulement le 2 novembre 2026, les secteurs
          desservis juste avant les tarifs le 13 novembre 2026. */}
      <Hero t={t} locale={locale} settings={settings} delays={delays} />
      <VideoIntro t={{ video: t.video }} locale={locale} />
      <HowItWorks t={t} />
      <Services t={t} locale={locale} />
      <BeforeAfter t={t} />
      <BeforeAfterBanner t={t} />
      <Areas t={t} locale={locale} policy={settings.zonePolicy} />
      <Pricing t={t} locale={locale} settings={settings} />
      <Story t={t} />
      <Faq eyebrow={t.faq.eyebrow} title={t.faq.title} items={faqItems} />
      <Contact
        t={{ contact: t.contact, brand: t.brand, photos: t.photos, zoneCheck: t.zoneCheck, montreal: { link: t.montreal.link } }}
        locale={locale} businessEmail={contactEmail()}
        hours={openingLine(t, settings, locale)} served={servedText(settings.zonePolicy, locale, t.zoneText)} />
      <ClosingCta t={t} locale={locale} settings={settings} />
    </>
  );
}
