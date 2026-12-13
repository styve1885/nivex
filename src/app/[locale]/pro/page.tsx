import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ArrowIcon } from "@/components/Icons";
import { ProForm } from "@/components/ProForm";
import { getDict, isLocale } from "@/lib/i18n";
import { getPro } from "@/lib/i18n/pro";
import { pageMeta } from "@/lib/seo";

/*
 * NIVEX Pro : le pressage en atelier pour les nettoyeurs (30 novembre 2026).
 *
 * Le texte est celui de l'artisan, mot pour mot (lib/i18n/pro.ts). Une page
 * pour une autre clientèle que celle de l'accueil : seul le pied de page y
 * mène, jamais le menu. Les tarifs et les disponibilités, en cartes, se
 * lisent d'un coup d'œil ; le formulaire, en bas, envoie une demande par
 * courriel, sans créer de réservation (lib/pro.ts).
 */

export const revalidate = 300;

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  return pageMeta(getDict(locale), locale, "/pro", "pro");
}

export default async function ProPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const p = getPro(locale);

  return (
    <div className="bg-linen-100">
      {/* — En-tête — */}
      <section className="px-7 pb-16 pt-36 sm:px-10 sm:pb-20 sm:pt-40">
        <div className="mx-auto max-w-4xl">
          <p className="eyebrow">{p.eyebrow}</p>
          <h1 className="mt-5 max-w-3xl font-display text-4xl font-light leading-tight text-ink-800 sm:text-5xl">
            {p.title}
          </h1>
          <p className="mt-7 max-w-2xl text-[1.05rem] leading-[1.85] text-ink-700">{p.lede}</p>
          <div className="mt-10 flex flex-wrap items-center gap-6">
            <a href="#demande" className="btn">{p.contact.title}<ArrowIcon /></a>
            <a href={p.contact.phoneHref} className="text-[0.95rem] text-gold-700 transition-colors hover:text-gold-600">
              {p.contact.phone}
            </a>
          </div>
        </div>
      </section>

      {/* — Pourquoi — */}
      <section className="bg-linen-50 px-7 py-20 sm:px-10 sm:py-24">
        <div className="mx-auto max-w-4xl">
          <h2 className="font-display text-3xl font-light leading-tight text-ink-800 sm:text-4xl">{p.why.title}</h2>
          <ul className="mt-10 border-t border-gold-300/40">
            {p.why.items.map((x) => (
              <li key={x} className="relative border-b border-gold-300/40 py-5 pl-7 text-[0.97rem] leading-[1.8] text-ink-700">
                <span aria-hidden="true" className="absolute left-0 top-[1.55rem] text-[0.7rem] text-gold-500">◇</span>
                {x}
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* — Tarifs et disponibilités, en cartes — */}
      <section className="px-7 py-20 sm:px-10 sm:py-24">
        <div className="mx-auto grid max-w-4xl gap-6 md:grid-cols-2">
          <div className="border border-gold-400/60 bg-linen-50 px-7 py-8 sm:px-9">
            <h2 className="font-display text-3xl font-light leading-tight text-ink-800">{p.rates.title}</h2>
            <dl className="mt-6 space-y-6">
              {p.rates.items.map((r) => (
                <div key={r.label} className="border-t border-gold-300/50 pt-5">
                  <dt className="text-[10px] uppercase tracking-[0.22em] text-gold-600">{r.label}</dt>
                  <dd className="mt-2 font-display text-[1.45rem] leading-snug text-ink-800">{r.value}</dd>
                </div>
              ))}
            </dl>
          </div>
          <div className="border border-gold-400/60 bg-linen-50 px-7 py-8 sm:px-9">
            <h2 className="font-display text-3xl font-light leading-tight text-ink-800">{p.availability.title}</h2>
            <ul className="mt-6 space-y-5">
              {p.availability.items.map((x) => (
                <li key={x} className="border-t border-gold-300/50 pt-5 text-[0.97rem] leading-[1.75] text-ink-700">{x}</li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* — Notre cadence : pièces à l'heure et coût par pièce à chaque tarif
           (calculés depuis les tarifs, lib/i18n/pro.ts). Un tableau à partir
           de la tablette ; au téléphone, une fiche par équipement, les trois
           prix côte à côte. — */}
      <section className="bg-linen-50 px-7 py-20 sm:px-10 sm:py-24">
        <div className="mx-auto max-w-4xl">
          <h2 className="font-display text-3xl font-light leading-tight text-ink-800 sm:text-4xl">{p.cadence.title}</h2>
          <p className="mt-5 max-w-2xl text-[0.97rem] leading-[1.8] text-ink-700">{p.cadence.intro}</p>
          <ul className="mt-8 border-t border-gold-400/60 sm:hidden">
            {p.cadence.rows.map((r) => (
              <li key={r.label} className="border-b border-gold-300/40 py-5">
                <p className="font-display text-[1.15rem] leading-snug text-ink-800">{r.label}</p>
                <p className="mt-1 text-[0.9rem] leading-[1.6] text-ink-700">{r.pace}</p>
                <dl className="mt-3 grid grid-cols-3 gap-3">
                  {r.prices.map((x, i) => (
                    <div key={i}>
                      <dt className="text-[9px] uppercase tracking-[0.18em] text-gold-600">{p.cadence.headers[i + 2]}</dt>
                      <dd className="mt-1 whitespace-nowrap text-[0.93rem] text-ink-800">{x}</dd>
                    </div>
                  ))}
                </dl>
              </li>
            ))}
          </ul>
          <div className="mt-10 hidden overflow-x-auto sm:block">
            <table className="w-full min-w-[34rem] border-collapse text-left">
              <thead>
                <tr className="border-b border-gold-400/60">
                  {p.cadence.headers.map((h, i) => (
                    <th key={h} scope="col"
                      className={`pb-3 pr-4 text-[10px] font-normal uppercase tracking-[0.22em] text-gold-600 ${i >= 2 ? "text-right" : ""}`}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {p.cadence.rows.map((r) => (
                  <tr key={r.label} className="border-b border-gold-300/40 align-top">
                    <th scope="row" className="py-4 pr-4 font-display text-[1.1rem] font-normal leading-snug text-ink-800">{r.label}</th>
                    <td className="py-4 pr-4 text-[0.93rem] leading-[1.7] text-ink-700">{r.pace}</td>
                    {r.prices.map((x, i) => (
                      <td key={i} className="whitespace-nowrap py-4 pr-4 text-right text-[0.93rem] leading-[1.7] text-ink-800 last:pr-0">{x}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-6 text-[0.88rem] italic leading-[1.7] text-ink-600">{p.cadence.note}</p>
        </div>
      </section>

      {/* — Comment ça marche — */}
      <section className="px-7 py-20 sm:px-10 sm:py-24">
        <div className="mx-auto max-w-4xl">
          <h2 className="font-display text-3xl font-light leading-tight text-ink-800 sm:text-4xl">{p.how.title}</h2>
          <ol className="mt-10 grid gap-8 md:grid-cols-3">
            {p.how.steps.map((x, i) => (
              <li key={x} className="border-t border-gold-400/60 pt-5">
                <span className="font-display text-3xl text-gold-600" aria-hidden="true">{i + 1}</span>
                <p className="mt-3 text-[0.95rem] leading-[1.8] text-ink-700">
                  <span className="sr-only">{i + 1}. </span>{x}
                </p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* — Questions — */}
      <section className="bg-linen-50 px-7 py-20 sm:px-10 sm:py-24">
        <div className="mx-auto max-w-4xl">
          <h2 className="font-display text-3xl font-light leading-tight text-ink-800 sm:text-4xl">{p.faq.title}</h2>
          <dl className="mt-10 border-t border-gold-300/40">
            {p.faq.items.map((f) => (
              <div key={f.q} className="border-b border-gold-300/40 py-6">
                <dt className="font-display text-[1.25rem] leading-snug text-ink-800">{f.q}</dt>
                <dd className="mt-3 max-w-3xl text-[0.93rem] font-light leading-[1.9] text-ink-700">{f.a}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {/* — Parlons de votre besoin : le téléphone, le courriel, puis le formulaire — */}
      <section id="demande" className="scroll-mt-24 px-7 py-20 sm:px-10 sm:py-24">
        <div className="mx-auto max-w-4xl">
          <h2 className="font-display text-3xl font-light leading-tight text-ink-800 sm:text-4xl">{p.contact.title}</h2>
          <p className="mt-5 text-[1rem] text-ink-700">
            <a href={p.contact.phoneHref} className="text-gold-700 transition-colors hover:text-gold-600">{p.contact.phone}</a>
            {" · "}
            <a href={`mailto:${p.contact.email}`} className="break-all text-gold-700 transition-colors hover:text-gold-600">
              {p.contact.email}
            </a>
          </p>
          <div className="mt-10">
            <ProForm t={p.form} locale={locale} />
          </div>
        </div>
      </section>
    </div>
  );
}
