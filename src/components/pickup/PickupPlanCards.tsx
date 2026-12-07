import Link from "next/link";
import { ArrowIcon } from "../Icons";
import type { PickupText } from "@/lib/i18n/pickup";
import { planMonthPieces, type PickupConfig } from "@/lib/pickup-shared";
import { formatMoney } from "@/lib/time";

/**
 * Les abonnements collecte (7 décembre 2026), en quatre cartes, puis leurs
 * règles : sur la page de la collecte et sur celle des abonnements à
 * domicile. Tous les chiffres viennent de l'onglet Collectes. Un composant
 * serveur : rien ne part dans le navigateur.
 */
export function PickupPlanCards({ c, p, locale, currency, id = "abonnements-collecte", tone = "linen-50" }: {
  c: PickupConfig; p: PickupText; locale: "fr" | "en"; currency: string; id?: string; tone?: "linen-50" | "linen-100";
}) {
  const plans = c.plans.filter((x) => x.active);
  if (plans.length === 0) return null;
  const t = p.plans;
  const money = (x: number) => formatMoney(x, currency, locale);
  const n = (s: string, v: number) => s.replace("{n}", String(v));
  const feeA = c.planFeeACents > 0 ? t.feeZone.replace("{fee}", money(c.planFeeACents)) : t.feesIncluded;
  const feeB = c.planFeeBCents > 0 ? money(c.planFeeBCents) : t.feesIncluded;
  const rules = [
    t.fees.replace("{feeA}", feeA).replace("{feeB}", feeB),
    t.first,
    t.options.replace("{pants}", money(c.planPantsCents)).replace("{wash}", money(c.planWashCents))
      .replace("{sheetWash}", money(c.planSheetWashCents)).replace("{hanger}", money(c.hangerCents)),
    t.month,
    t.pay,
  ];
  return (
    <section id={id} className={`scroll-mt-24 ${tone === "linen-50" ? "bg-linen-50" : "bg-linen-100"} px-7 py-20 sm:px-10 sm:py-24`}>
      <div className="mx-auto max-w-5xl">
        <p className="eyebrow">{t.eyebrow}</p>
        <h2 className="mt-4 max-w-3xl font-display text-3xl font-light leading-tight text-ink-800 sm:text-4xl">{t.title}</h2>
        <p className="mt-5 max-w-2xl text-[0.97rem] leading-[1.8] text-ink-700">{t.lede}</p>
        <ul className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {plans.map((x) => {
            const m = planMonthPieces(x);
            return (
              <li key={x.key} className="flex flex-col border border-gold-400/60 bg-linen-50 px-6 py-7">
                <h3 className="font-display text-[1.6rem] leading-tight text-ink-800">{locale === "en" ? x.en : x.fr}</h3>
                <p className="mt-4 font-display text-[2rem] leading-none text-ink-800">
                  {money(x.monthCents)} <span className="font-sans text-[0.8rem] text-ink-500">{t.perMonth}</span>
                </p>
                <p className="mt-4 text-[0.92rem] leading-[1.7] text-ink-700">
                  {n(t.shirtsMonth, m.shirts)}{m.sheets ? ` ${n(t.sheetsMonth, m.sheets)}` : ""}
                </p>
                <p className="mt-1 text-[0.85rem] leading-[1.7] text-ink-500">
                  {n(t.perPassage, x.shirts)}{x.sheets ? ` ${n(t.sheetsPassage, x.sheets)}` : ""}
                  <br />{x.everyWeeks === 2 ? t.biweekly : t.weekly}
                </p>
                <Link href={`/${locale}/collecte/abonnement?formule=${x.key}`}
                  className="mt-auto inline-flex items-center gap-2 pt-6 text-[0.9rem] text-gold-700 underline decoration-gold-400 underline-offset-4 hover:text-gold-600">
                  {t.choose}<ArrowIcon />
                </Link>
              </li>
            );
          })}
        </ul>
        <div className="mt-10 border-t border-gold-300/50 pt-5">
          <h3 className="text-[10px] uppercase tracking-[0.22em] text-gold-600">{t.rulesTitle}</h3>
          <ul className="mt-3 space-y-2.5 text-[0.95rem] leading-[1.75] text-ink-700">
            {rules.map((r) => <li key={r}>{r}</li>)}
          </ul>
        </div>
      </div>
    </section>
  );
}
