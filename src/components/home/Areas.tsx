import Link from "next/link";
import { Reveal } from "../Reveal";
import type { Dict } from "@/lib/i18n";
import { servedText, type ZonePolicy } from "@/lib/travel";

/**
 * « Secteurs desservis », juste avant les tarifs. Depuis le 30 décembre
 * 2026, la maison se déplace partout : la section annonce les régions
 * entières (`servedText`, la phrase de `zoneText.everywhere`), puis mène aux
 * frais de chaque zone sur la page Tarifs. La liste des quartiers de
 * l'artisan (`AreaList`) n'est plus rendue.
 */
export function Areas({ t, locale, policy }: {
  t: Pick<Dict, "areas" | "zoneText">; locale: "fr" | "en"; policy: ZonePolicy;
}) {
  const served = servedText(policy, locale, t.zoneText);
  if (!served) return null;

  return (
    <section id="secteurs" className="scroll-mt-24 bg-linen-100 py-24 sm:py-32">
      <div className="mx-auto max-w-4xl px-7 sm:px-10">
        <Reveal className="text-center">
          <p className="eyebrow">{t.areas.eyebrow}</p>
          <h2 className="mt-5 font-display text-4xl font-light leading-tight text-ink-800 sm:text-5xl">
            {t.areas.title}
          </h2>
        </Reveal>
        <Reveal delay={90} className="mx-auto mt-10 max-w-2xl text-center">
          <p className="text-balance font-display text-[1.35rem] font-light leading-[1.7] text-ink-800 sm:text-[1.6rem]">
            {served}
          </p>
          <Link href={`/${locale}/tarifs#deplacement`}
            className="mt-8 inline-block text-[0.9rem] text-gold-700 underline decoration-gold-400 decoration-1 underline-offset-4 transition-colors hover:text-gold-600">
            {t.areas.fees}
          </Link>
        </Reveal>
      </div>
    </section>
  );
}
