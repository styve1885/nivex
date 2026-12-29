"use client";

import { useCallback, useEffect, useState } from "react";
import { hasCleaning, quoteCleaning, type Cleaning } from "@/lib/cleaning-shared";
import { formatMoney } from "@/lib/time";
import { CleaningEditor, CleaningLines, TaxedTotals, cleaningDraftOf, cleaningOfDraft, cleaningPayload } from "./CleaningEditor";

/**
 * « Nettoyage des visites » (onglet Collectes, 29 décembre 2026) : les visites
 * ajoutées à la main dans l'onglet Sécurité, des 120 derniers jours et des 30
 * prochains, et le nettoyage de chacune. Les montants vivent ici, jamais dans
 * l'onglet Sécurité ni sur la page de suivi.
 */

type Visit = {
  id: string; kindLabel: string; clientName: string; address: string; startsAt: string; endsAt: string;
  cancelled: boolean; cleaning: Cleaning | null;
};

const btnInk = "border border-ink-800 bg-ink-800 px-3 py-2 text-[10px] uppercase tracking-[0.14em] text-linen-50 transition-colors hover:bg-ink-700 disabled:opacity-40";

export function ManualCleaning({ currency, timezone }: { currency: string; timezone: string }) {
  const [visits, setVisits] = useState<Visit[] | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(() => {
    fetch("/api/admin/pickups?vue=nettoyage", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => { if (d?.ok) { setVisits(d.visits); setFailed(false); } else setFailed(true); })
      .catch(() => setFailed(true));
  }, []);
  useEffect(() => { load(); }, [load]);

  if (failed && !visits) return <p role="alert" className="text-[0.9rem] text-[#8E332C]">Les visites n&apos;ont pas pu se charger. Rechargez la page.</p>;
  if (!visits) return <p className="text-[0.9rem] text-ink-500">Chargement des visites…</p>;
  return (
    <div className="space-y-4">
      <p className="text-[0.85rem] text-ink-500">
        Les visites ajoutées à la main (onglet Sécurité), des 120 derniers jours et des 30 prochains. Inscrivez-y les pièces
        emportées chez le nettoyeur : prix de la grille, avant taxes, TPS et TVQ en sus. Le coût du nettoyeur ne sort pas de l&apos;admin.
      </p>
      {visits.length === 0 && <p className="text-[0.9rem] text-ink-600">Aucune visite ajoutée sur cette période.</p>}
      {visits.map((v) => <VisitCleaning key={v.id} v={v} currency={currency} timezone={timezone} onSaved={load} />)}
    </div>
  );
}

function VisitCleaning({ v, currency, timezone, onSaved }: { v: Visit; currency: string; timezone: string; onSaved: () => void }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(() => cleaningDraftOf(v.cleaning));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const money = (x: number) => formatMoney(x, currency, "fr");
  const when = new Date(v.startsAt).toLocaleString("fr-CA", { timeZone: timezone, dateStyle: "long", timeStyle: "short" });
  const saved = hasCleaning(v.cleaning) ? quoteCleaning(v.cleaning) : null;
  const next = cleaningOfDraft(draft, v.cleaning);
  const q = hasCleaning(next) ? quoteCleaning(next) : null;

  async function save() {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/admin/pickups", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "manualCleaning", manual: { id: v.id, cleaning: cleaningPayload(draft) } }),
      });
      const d = await res.json().catch(() => null);
      if (res.ok && d?.ok) { setMsg({ ok: true, text: "Enregistré." }); onSaved(); }
      else setMsg({ ok: false, text: res.status === 401 ? "Votre session a expiré : reconnectez-vous." : "L'enregistrement n'a pas abouti. Réessayez." });
    } catch {
      setMsg({ ok: false, text: "L'enregistrement n'a pas abouti. Réessayez." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="border border-gold-300/60 bg-linen-50">
      <button type="button" onClick={() => setOpen((x) => !x)} aria-expanded={open}
        className="flex w-full flex-wrap items-start justify-between gap-3 px-5 py-4 text-left">
        <span className="min-w-0">
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-display text-[1.2rem] text-ink-800">{v.clientName}</span>
            <span className="border border-ink-800 px-2 py-0.5 text-[9px] uppercase tracking-[0.14em] text-ink-800">{v.kindLabel}</span>
            {v.cancelled && <span className="text-[0.75rem] text-ink-400 line-through">annulée</span>}
          </span>
          <span className="mt-1 block text-[0.83rem] text-ink-600">{when} · {v.address}</span>
        </span>
        <span className="text-right">
          <span className="block font-display text-[1.2rem] text-ink-800">{saved ? money(saved.totalCents) : "—"}</span>
          <span className="block text-[0.72rem] text-ink-500">{saved ? `${saved.pieces} pièce${saved.pieces > 1 ? "s" : ""} · taxes comprises` : "aucun nettoyage"}</span>
        </span>
      </button>
      {open && (
        <div className="space-y-5 border-t border-gold-300/50 px-5 py-6">
          <section>
            <h3 className="text-[10px] uppercase tracking-[0.22em] text-gold-600">Nettoyage</h3>
            <div className="mt-3">
              <CleaningEditor draft={draft} onChange={setDraft} previous={v.cleaning} currency={currency} />
            </div>
          </section>
          <section className="border border-gold-300/60 bg-linen-100 px-4 py-4">
            <h3 className="text-[10px] uppercase tracking-[0.22em] text-gold-600">Montant</h3>
            <dl className="mt-3 space-y-1 text-[0.88rem]">
              <CleaningLines c={next} currency={currency} />
              <TaxedTotals subtotalCents={q?.subtotalCents ?? 0} gstCents={q?.gstCents ?? 0} qstCents={q?.qstCents ?? 0} cleaning={next} currency={currency} />
            </dl>
            <button type="button" onClick={save} disabled={busy} className={`${btnInk} mt-4`}>
              {busy ? "Enregistrement…" : "Enregistrer le nettoyage"}
            </button>
          </section>
          {msg && <p role={msg.ok ? "status" : "alert"} className={`text-[0.85rem] ${msg.ok ? "text-gold-700" : "text-[#8E332C]"}`}>{msg.text}</p>}
        </div>
      )}
    </article>
  );
}
