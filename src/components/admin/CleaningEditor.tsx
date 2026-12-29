"use client";

import {
  CLEANING_GROUPS, freezeCleaning, hasCleaning, quoteCleaning, type Cleaning,
} from "@/lib/cleaning-shared";
import { formatMoney } from "@/lib/time";
import { dollarsText, parseDollars } from "./inputs";

/**
 * La catégorie « Nettoyage » de l'admin (29 décembre 2026) : sur une commande
 * de collecte et sur une visite ajoutée à la main. Les pièces de la grille
 * (lib/cleaning-shared.ts), l'express, et le coût du nettoyeur, que le client
 * ne voit jamais : il ne sert qu'à suivre la marge. Le prix de chaque pièce
 * se fige à la première saisie (`freezeCleaning`).
 */

export type CleaningDraft = { counts: Record<string, string>; express: boolean; cost: string };

export function cleaningDraftOf(c: Cleaning | null): CleaningDraft {
  return {
    counts: Object.fromEntries((c?.lines ?? []).map((l) => [l.key, String(l.qty)])),
    express: c?.express ?? false,
    cost: c?.costCents == null ? "" : dollarsText(c.costCents),
  };
}

/** Le brouillon, relu : nul sans aucune pièce (le serveur fait de même). */
export function cleaningOfDraft(d: CleaningDraft, previous: Cleaning | null): Cleaning | null {
  const cost = d.cost.trim() === "" ? null : parseDollars(d.cost);
  const c = freezeCleaning({
    counts: Object.fromEntries(Object.entries(d.counts).map(([k, v]) => [k, Math.max(0, Math.round(Number(v) || 0))])),
    express: d.express, costCents: cost,
  }, previous);
  return hasCleaning(c) ? c : null;
}

/** Ce qu'envoie l'enregistrement : les nombres, l'express et le coût. */
export function cleaningPayload(d: CleaningDraft) {
  const cost = d.cost.trim() === "" ? null : parseDollars(d.cost);
  return {
    counts: Object.fromEntries(Object.entries(d.counts)
      .map(([k, v]) => [k, Math.max(0, Math.round(Number(v) || 0))]).filter(([, n]) => Number(n) > 0)),
    express: d.express,
    costCents: cost != null && Number.isFinite(cost) ? cost : null,
  };
}

const field = "mt-1 w-full border border-gold-300/70 bg-linen-50 px-2 py-1.5 text-[0.88rem] text-ink-800 focus:border-gold-500 focus:outline-none";

export function CleaningEditor({ draft, onChange, previous, disabled, currency }: {
  draft: CleaningDraft; onChange: (d: CleaningDraft) => void; previous: Cleaning | null; disabled?: boolean; currency: string;
}) {
  const money = (c: number) => formatMoney(c, currency, "fr");
  /* Le prix affiché : celui figé sur la commande, sinon celui de la grille. */
  const frozen = new Map((previous?.lines ?? []).map((l) => [l.key, l.cents]));
  const filled = (keys: string[]) => keys.some((k) => Number(draft.counts[k] ?? 0) > 0);
  return (
    <div>
      <div className="space-y-2">
        {CLEANING_GROUPS.map((g) => (
          <details key={g.key} open={filled(g.items.map((x) => x.key))} className="border border-gold-300/50 bg-linen-50 px-3 py-2">
            <summary className="cursor-pointer text-[0.86rem] text-ink-800">
              {g.fr}
              {filled(g.items.map((x) => x.key)) && (
                <span className="ml-2 text-[0.78rem] text-gold-700">
                  {g.items.reduce((n, x) => n + Math.max(0, Number(draft.counts[x.key] ?? 0) || 0), 0)}
                </span>
              )}
            </summary>
            <div className="mt-2 grid gap-3 pb-1 sm:grid-cols-2 lg:grid-cols-3">
              {g.items.map((x) => (
                <label key={x.key} className="block text-[0.8rem] text-ink-600">
                  {x.fr} <span className="text-ink-400">({money(frozen.get(x.key) ?? x.cents)})</span>
                  <input className={field} inputMode="numeric" value={draft.counts[x.key] ?? ""} placeholder="0" disabled={disabled}
                    onChange={(e) => onChange({ ...draft, counts: { ...draft.counts, [x.key]: e.target.value.replace(/\D/g, "").slice(0, 4) } })} />
                </label>
              ))}
            </div>
          </details>
        ))}
      </div>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <label className="flex items-center gap-2 text-[0.88rem] text-ink-800">
          <input type="checkbox" checked={draft.express} disabled={disabled}
            onChange={(e) => onChange({ ...draft, express: e.target.checked })} />
          Express (24 à 48 h, +20 %)
        </label>
        <label className="block text-[0.82rem] text-ink-600">
          Coût nettoyeur, avant taxes <span className="text-ink-400">(jamais montré au client)</span>
          <input className={field} inputMode="decimal" value={draft.cost} placeholder="0,00" disabled={disabled}
            onChange={(e) => onChange({ ...draft, cost: e.target.value.slice(0, 12) })} />
        </label>
      </div>
    </div>
  );
}

/** Le détail chiffré du nettoyage : ses lignes, l'express, puis la marge, pour l'artisan. */
export function CleaningLines({ c, currency }: { c: Cleaning | null; currency: string }) {
  if (!hasCleaning(c)) return null;
  const money = (x: number) => formatMoney(x, currency, "fr");
  const q = quoteCleaning(c, "fr");
  return (
    <>
      {q.lines.map((l) => (
        <div key={`cl-${l.key}`} className="flex justify-between gap-3">
          <dt className="text-ink-700">Nettoyage · {l.label} × {l.qty}</dt>
          <dd className="text-ink-800">{money(l.amountCents)}</dd>
        </div>
      ))}
      {q.expressCents > 0 && (
        <div className="flex justify-between gap-3">
          <dt className="text-ink-700">Nettoyage express (+20 %)</dt>
          <dd className="text-ink-800">{money(q.expressCents)}</dd>
        </div>
      )}
    </>
  );
}

/** Sous-total, TPS (5 %), TVQ (9,975 %), total ; puis coût nettoyeur et marge, en petit. */
export function TaxedTotals({ subtotalCents, gstCents, qstCents, cleaning, currency }: {
  subtotalCents: number; gstCents: number; qstCents: number; cleaning: Cleaning | null; currency: string;
}) {
  const money = (x: number) => formatMoney(x, currency, "fr");
  const cq = hasCleaning(cleaning) ? quoteCleaning(cleaning) : null;
  const cost = cleaning?.costCents ?? null;
  return (
    <>
      <div className="flex justify-between gap-3 border-t border-gold-300/60 pt-2">
        <dt className="text-ink-700">Sous-total</dt><dd className="text-ink-800">{money(subtotalCents)}</dd>
      </div>
      <div className="flex justify-between gap-3">
        <dt className="text-ink-700">TPS (5 %){cq ? " sur le nettoyage" : ""}</dt><dd className="text-ink-800">{money(gstCents)}</dd>
      </div>
      <div className="flex justify-between gap-3">
        <dt className="text-ink-700">TVQ (9,975 %){cq ? " sur le nettoyage" : ""}</dt><dd className="text-ink-800">{money(qstCents)}</dd>
      </div>
      <div className="flex justify-between gap-3 border-t border-gold-300/60 pt-2 font-display text-[1.15rem] text-ink-800">
        <dt>Total</dt><dd>{money(subtotalCents + gstCents + qstCents)}</dd>
      </div>
      {cq && (
        <div className="flex justify-between gap-3 pt-1 text-[0.8rem] text-ink-500">
          <dt>Coût nettoyeur · marge sur le nettoyage</dt>
          <dd>{cost == null ? "coût à inscrire" : `${money(cost)} · ${money(cq.subtotalCents - cost)}`}</dd>
        </div>
      )}
    </>
  );
}
