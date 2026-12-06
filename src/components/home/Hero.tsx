import Link from "next/link";
import { Lockup } from "../Logo";
import { ArrowIcon, PlayIcon } from "../Icons";
import type { Dict } from "@/lib/i18n";
import type { Settings } from "@/lib/settings";
import { PRESENTATION, minutesLabel } from "@/lib/video";
import { fillFirst } from "@/lib/pricing";

export function Hero({ t, locale, settings, delays }: {
  t: Dict; locale: "fr" | "en"; settings: Settings; delays: { hours: string; days: string };
}) {
  return (
    /* Un ivoire uni depuis le 24 novembre 2026, à la demande de l'artisan :
       ni cadre filet, ni trame, ni halos. Le lin-200 est la teinte de la
       charte la plus proche de l'ancien fond tel que l'œil le voyait (mesuré
       sur les captures : #F3EEE5 en moyenne à l'écran, la trame fondue).
       L'ancien décor reste plus bas, `HeroBackdrop`, pour pouvoir le remettre.
       Les marges ne bougent pas : le cadre était posé par-dessus, il ne
       prenait aucune place. */
    <section className="relative flex min-h-[100svh] items-center overflow-hidden bg-linen-200 pt-28 pb-28">
      <div className="relative mx-auto w-full max-w-5xl px-8 text-center sm:px-14">
        {/* Un nom de lieu ne se coupe pas à son trait d'union : chaque segment
            reste d'un bloc, et c'est entre eux que la ligne se replie. */}
        <p className="eyebrow animate-fade" style={{ animationDelay: "80ms" }}>
          {t.hero.eyebrow.split(" · ").map((part, i) => (
            <span key={part}>
              {i > 0 && " · "}
              <span className="whitespace-nowrap">{part}</span>
            </span>
          ))}
        </p>

        <div className="mt-9 flex justify-center animate-rise" style={{ animationDelay: "160ms" }}>
          <Lockup className="h-28 w-auto sm:h-36" priority />
        </div>

        <h1 className="mt-8 font-display text-[2.65rem] font-light leading-[1.06] tracking-tight text-ink-800 sm:text-6xl lg:text-[4.6rem]">
          <span className="block animate-rise" style={{ animationDelay: "260ms" }}>{t.hero.titleTop}</span>
          <span className="mt-1 block animate-rise italic gold-sheen" style={{ animationDelay: "380ms" }}>
            {t.hero.titleBottom}
          </span>
        </h1>

        <div className="rule-diamond mx-auto mt-9 max-w-xs animate-fade" style={{ animationDelay: "520ms" }} aria-hidden="true">
          <span className="text-[10px]">◆</span>
        </div>

        {/* Ce que fait la maison, dit sans détour : c'est la phrase que reprend
            quiconque résume le site, moteur ou assistant compris. Depuis le
            6 décembre 2026, la collecte et livraison, ses délais tirés de
            l'onglet Collectes. */}
        <p className="mx-auto mt-8 max-w-xl text-[1.02rem] leading-[1.75] text-ink-700 animate-rise sm:text-[1.08rem]"
          style={{ animationDelay: "560ms" }}>
          {t.hero.onSite.replace("{hours}", delays.hours).replace("{days}", delays.days)}
        </p>

        {/* La phrase longue de l'artisan (`hero.lede`) a quitté l'accueil le
            23 octobre 2026 : ce que fait la maison tient dans les deux
            phrases ci-dessus. */}

        <div className="mt-11 flex flex-col items-center justify-center gap-4 animate-rise sm:flex-row"
          style={{ animationDelay: "720ms" }}>
          <Link href={`/${locale}/collecte/reserver`} className="btn w-full sm:w-auto">
            {t.hero.ctaPrimary}<ArrowIcon />
          </Link>
          <Link href={`/${locale}/reserver`} className="btn btn-ghost w-full sm:w-auto">{t.hero.ctaSecondary}</Link>
        </div>

        {/* La présentation en vidéo, juste dessous : un lien discret, la
            section suit le héros. Sa durée vient du fichier (lib/video.ts). */}
        <p className="mt-7 animate-fade" style={{ animationDelay: "800ms" }}>
          <a href="#presentation"
            className="inline-flex items-center gap-2 text-[11px] uppercase tracking-[0.2em] text-gold-700 underline decoration-gold-400 decoration-1 underline-offset-4 transition-colors hover:text-gold-600">
            <PlayIcon />
            {t.video.heroLink.replace("{min}", minutesLabel(PRESENTATION.seconds))}
          </a>
        </p>

        {/* La ligne de l'offre — reprise du cintre de porte. Elle suit le
            réglage de l'artisan, comme la grille : une offre retirée ne
            s'annonce plus. Ses conditions complètes sont sur la page Tarifs. */}
        {settings.firstHourFree && (
          <p className="mx-auto mt-12 max-w-md border border-gold-400/60 px-7 py-4 text-[0.9rem] font-light leading-[1.7] text-gold-700 animate-fade"
            style={{ animationDelay: "860ms" }}>
            {fillFirst(t.hero.offer, settings, locale)}
          </p>
        )}
      </div>

      {/* L'invitation à défiler monte à près de 95 px du bas de la section.
          Le `pb-28` de celle-ci (112 px) garde le contenu au-dessus d'elle,
          bandeau de l'offre compris, même quand il dépasse la hauteur de
          l'écran. */}
      <div className="absolute bottom-8 left-1/2 flex -translate-x-1/2 flex-col items-center gap-2 animate-fade"
        style={{ animationDelay: "1100ms" }} aria-hidden="true">
        <span className="text-[9px] uppercase tracking-[0.3em] text-ink-400">{t.hero.scroll}</span>
        <span className="h-10 w-px overflow-hidden bg-gold-300/50">
          <span className="block h-4 w-px bg-gold-600"
            style={{ animation: "rise 2.2s var(--ease-silk) infinite" }} />
        </span>
      </div>
    </section>
  );
}

/**
 * L'ancien décor du héros, plus rendu depuis le 24 novembre 2026 : lin chaud
 * en dégradé, deux halos d'or, trame de tissage (le « petit quadrillé ») et
 * cadre filet double, comme sur le carton d'invitation. L'artisan a voulu un
 * fond ivoire uni. Gardé pour pouvoir le remettre : il se pose en premier
 * enfant de la section, à la place de `bg-linen-200`.
 */
export function HeroBackdrop() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0">
      <div className="absolute inset-0" style={{
        background: "radial-gradient(120% 80% at 50% -10%, var(--color-linen-50) 0%, var(--color-linen-100) 45%, var(--color-linen-200) 100%)",
      }} />
      <div className="absolute -right-[15%] top-[8%] h-[38rem] w-[38rem] rounded-full opacity-40 blur-3xl"
        style={{ background: "radial-gradient(circle, var(--color-gold-200), transparent 65%)" }} />
      <div className="absolute -left-[18%] bottom-[-10%] h-[34rem] w-[34rem] rounded-full opacity-30 blur-3xl"
        style={{ background: "radial-gradient(circle, var(--color-gold-300), transparent 65%)" }} />
      {/* trame de tissage */}
      <div className="absolute inset-0 opacity-[0.045]" style={{
        backgroundImage:
          "repeating-linear-gradient(0deg, var(--color-ink-700) 0 1px, transparent 1px 4px)," +
          "repeating-linear-gradient(90deg, var(--color-ink-700) 0 1px, transparent 1px 4px)",
      }} />
      {/* cadre filet, comme sur le carton d'invitation */}
      <div className="absolute inset-4 border border-gold-300/35 sm:inset-7" />
      <div className="absolute inset-6 border border-gold-300/20 sm:inset-9" />
    </div>
  );
}
