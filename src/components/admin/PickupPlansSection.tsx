"use client";

import { useCallback, useEffect, useState } from "react";
import type { PickupSubscriptionView } from "@/lib/pickup-plans";

/**
 * Les abonnements collecte dans l'onglet Abonnés (7 décembre 2026), sous les
 * abonnements à domicile et dans le même style : la formule, le jour et le
 * créneau des passages, le mois en cours, le paiement de chaque mois, les
 * passages un à un. L'artisan annule un passage (« Avertir le client »
 * cochée) ou met fin à l'abonnement (décochée). Le reste — ramassé, livré —
 * se marque dans la tournée du jour de l'onglet Collectes.
 */

type Data = { subscriptions: PickupSubscriptionView[]; timezone: string; currency: string };

const ERRORS: Record<string, string> = {
  unauthorized: "Votre session a expiré : reconnectez-vous.",
  already_picked: "Ce passage est déjà ramassé : il ne s'annule plus.",
  not_found: "Introuvable : rechargez la page.",
};

async function post(body: Record<string, unknown>): Promise<{ ok: boolean; error?: string; notified?: { email: boolean; sms: boolean } | null; cancelled?: number }> {
  try {
    const r = await fetch("/api/admin/pickup-plans", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const d = await r.json().catch(() => null);
    if (r.status === 401) return { ok: false, error: "unauthorized" };
    return d ?? { ok: false, error: "server_error" };
  } catch {
    return { ok: false, error: "network" };
  }
}

const said = (n: { email: boolean; sms: boolean } | null | undefined) =>
  !n ? "" : n.email && n.sms ? "Courriel et texto partis." : n.email ? "Courriel parti." : n.sms ? "Texto parti." : "Rien n'est parti : vérifiez Google et Twilio dans l'onglet Connexion.";

async function read(): Promise<Data | null> {
  try {
    const d = await (await fetch("/api/admin/pickup-plans", { cache: "no-store" })).json();
    return d?.ok ? d : null;
  } catch {
    return null;
  }
}

/* L'heure lue hors du rendu : un passage fini, un passage à venir. */
const isOver = (iso: string) => new Date(iso).getTime() <= Date.now();

export function PickupPlansSection({ timezone }: { timezone: string }) {
  const [data, setData] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);

  const apply = useCallback((d: Data | null) => {
    if (d) { setData(d); setFailed(false); } else setFailed(true);
  }, []);
  const load = useCallback(async () => { apply(await read()); }, [apply]);
  useEffect(() => { read().then(apply); }, [apply]);

  const when = (iso: string, time = true) => new Intl.DateTimeFormat("fr-CA", {
    timeZone: data?.timezone ?? timezone, weekday: "short", day: "numeric", month: "short",
    ...(time ? { hour: "2-digit", minute: "2-digit" } : { year: "numeric" }),
  }).format(new Date(iso));
  const money = (c: number) => new Intl.NumberFormat("fr-CA", {
    style: "currency", currency: data?.currency || "CAD", minimumFractionDigits: c % 100 === 0 ? 0 : 2,
  }).format(c / 100);

  const active = data?.subscriptions.filter((s) => s.status === "active") ?? [];
  return (
    <section className="mt-14">
      <h2 className="font-display text-2xl text-ink-800">Abonnements collecte</h2>
      <p className="mt-1 text-[0.9rem] font-light text-ink-500">
        {failed ? "La liste n'a pas pu être lue. Rechargez la page."
          : !data ? "Lecture…"
            : active.length === 0 ? "Aucun abonnement collecte en cours."
              : `${active.length} abonnement${active.length > 1 ? "s" : ""} collecte en cours.`}
        {" "}Ramassé et livré se marquent dans la tournée du jour, onglet Collectes.
      </p>
      <ul className="mt-6 space-y-3">
        {data?.subscriptions.map((s) => <PlanCard key={s.id} s={s} when={when} money={money} reload={load} />)}
      </ul>
    </section>
  );
}

function PlanCard({ s, when, money, reload }: {
  s: PickupSubscriptionView; when: (iso: string, time?: boolean) => string; money: (c: number) => string; reload: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [notifyEnd, setNotifyEnd] = useState(false);
  const ended = s.status === "ended";
  const next = s.passages.find((p) => p.status === "booked" && !isOver(p.end));
  const doneInCurrent = s.passages.filter((p) => p.cycle === s.currentCycle && p.pickedAt).length;
  const future = s.passages.filter((p) => !isOver(p.end));
  const past = s.passages.filter((p) => isOver(p.end)).slice(-4);
  const shown = all ? s.passages : [...past, ...future];
  const cycles = [...new Set(s.passages.map((p) => p.cycle).filter((c): c is number => c != null))];
  const firstOf = (c: number) => s.passages.find((p) => p.cycle === c && p.pos === 1);

  async function run(key: string, body: Record<string, unknown>, ok: (d: Awaited<ReturnType<typeof post>>) => string) {
    setBusy(key);
    setMsg(null);
    const d = await post(body);
    setBusy(null);
    setMsg(d.ok ? ok(d) : ERRORS[d.error ?? ""] ?? "Le geste n'a pas abouti.");
    if (d.ok) { setConfirmEnd(false); await reload(); }
  }

  return (
    <li className={`border border-gold-300/40 bg-linen-50 ${ended ? "opacity-60" : ""}`}>
      <button onClick={() => setOpen((v) => !v)} aria-expanded={open}
        className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 px-5 py-4 text-left transition-colors hover:bg-linen-100">
        <div className="min-w-0 flex-1 basis-full sm:basis-auto">
          <p className="text-[0.95rem] text-ink-800">
            {s.clientName}
            <span className="ml-2 text-[11px] uppercase tracking-wider text-ink-400">{s.planName}</span>
            <span className="ml-2 border border-gold-300/70 px-1.5 py-0.5 text-[9px] uppercase tracking-[0.14em] text-gold-700">collecte</span>
            {ended && <span className="ml-2 text-[10px] uppercase tracking-wider text-ink-400">terminé</span>}
          </p>
          <p className="mt-0.5 text-[0.82rem] text-ink-500">{s.rhythm[0].toUpperCase() + s.rhythm.slice(1)}</p>
        </div>
        {!ended && (
          <span className="text-[0.82rem] tabular-nums text-ink-600">
            mois {s.currentCycle} — {doneInCurrent}/{s.perCycle} passages faits
          </span>
        )}
        <span aria-hidden="true" className={`text-gold-500 transition-transform duration-500 ${open ? "rotate-180" : ""}`}>⌄</span>
      </button>

      {open && (
        <div className="space-y-6 border-t border-gold-300/40 px-5 py-5 text-[0.85rem]">
          <div className="space-y-2.5">
            <Line label="Prochain passage">{next ? when(next.start) : "—"}</Line>
            <Line label="Adresse">{s.address}, {s.postalCode} · zone {s.zone}</Line>
            <Line label="Dépôt">{s.dropoff}</Line>
            <Line label="Téléphone"><a href={`tel:${s.clientPhone}`} className="text-gold-700 underline underline-offset-4">{s.clientPhone}</a></Line>
            <Line label="Courriel">{s.clientEmail}</Line>
            <Line label="Options">{s.options}</Line>
            <Line label="Par mois">
              <span className="block">{money(s.cycleCents)}, réglé au premier passage du mois</span>
              {s.lines.map((l) => (
                <span key={l.label} className="block text-[0.78rem] text-ink-400">{l.label}{l.qty > 1 ? ` × ${l.qty}` : ""} : {money(l.amountCents)}</span>
              ))}
            </Line>
            {s.partnerCode && <Line label="Code partenaire">{s.partnerCode}</Line>}
            {s.googleAds && <Line label="Google Ads">Clic sur une annonce (gclid)</Line>}
            {s.source && <Line label="Source">{s.source}</Line>}
            {s.comment && <Line label="Commentaire">{s.comment}</Line>}
            <Line label="Référence">{s.ref}</Line>
          </div>

          {cycles.length > 0 && (
            <div>
              <p className="text-[10px] uppercase tracking-[0.16em] text-ink-400">Paiement de chaque mois</p>
              <ul className="mt-2 space-y-1.5">
                {cycles.map((c) => {
                  const f = firstOf(c);
                  const paid = s.paidCycles.includes(c);
                  return (
                    <li key={c} className="flex flex-wrap items-center gap-3">
                      <span className="min-w-[5rem] text-ink-700">Mois {c}</span>
                      <span className="text-[0.8rem] text-ink-500">{f ? `au passage du ${when(f.start, false)}` : ""}</span>
                      <label className="ml-auto flex items-center gap-2 text-[0.82rem] text-ink-700">
                        <input type="checkbox" checked={paid} disabled={busy === `paid-${c}`} className="h-4 w-4 accent-[#866836]"
                          onChange={(e) => run(`paid-${c}`, { action: "paid", paid: { id: s.id, cycle: c, paid: e.target.checked } }, () => "Enregistré.")} />
                        Paiement reçu
                      </label>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          <div>
            <div className="flex items-center justify-between gap-3">
              <p className="text-[10px] uppercase tracking-[0.16em] text-ink-400">Passages</p>
              {s.passages.length > shown.length || all ? (
                <button type="button" onClick={() => setAll((v) => !v)} className="text-[0.78rem] text-gold-700 underline underline-offset-4">
                  {all ? "Moins" : `Tous (${s.passages.length})`}
                </button>
              ) : null}
            </div>
            <ul className="mt-1 divide-y divide-gold-300/30">
              {shown.map((p) => <PassageRow key={p.id} p={p} perCycle={s.perCycle} when={when} reload={reload} />)}
            </ul>
            <p className="mt-2 text-[0.76rem] text-ink-400">
              Les passages se posent quatre semaines à l&apos;avance ; la tâche du matin pose les suivants. Un passage annulé ne compte pas : le mois se prolonge.
            </p>
          </div>

          {!ended && (
            <div className="border-t border-gold-300/40 pt-4">
              {!confirmEnd ? (
                <button type="button" onClick={() => setConfirmEnd(true)}
                  className="text-[10px] uppercase tracking-[0.14em] text-[#8E332C] underline decoration-[#B4453C]/40 underline-offset-4">
                  Mettre fin à l&apos;abonnement
                </button>
              ) : (
                <div className="space-y-2">
                  <p className="text-ink-700">Les passages à venir encore réservés s&apos;annulent ; les vêtements déjà ramassés sont rapportés au créneau prévu.</p>
                  <label className="flex items-center gap-2.5 text-[0.82rem] text-ink-700">
                    <input type="checkbox" checked={notifyEnd} onChange={(e) => setNotifyEnd(e.target.checked)} className="h-4 w-4 accent-[#866836]" />
                    Avertir le client
                  </label>
                  <p className="text-[0.74rem] text-ink-400">{notifyEnd ? "Le client reçoit l'avis de fin par courriel et par texto." : "Rien ne part au client ; vous recevez un avis."}</p>
                  <div className="flex gap-4">
                    <button type="button" disabled={busy === "end"}
                      onClick={() => run("end", { action: "end", end: { id: s.id, notify: notifyEnd } },
                        (d) => `Abonnement terminé, ${d.cancelled ?? 0} passage(s) annulé(s). ${said(d.notified)}`)}
                      className="border border-[#B4453C]/60 px-3 py-2 text-[10px] uppercase tracking-[0.14em] text-[#8E332C] disabled:opacity-40">
                      {busy === "end" ? "…" : "Confirmer la fin"}
                    </button>
                    <button type="button" onClick={() => setConfirmEnd(false)} className="text-[0.8rem] text-ink-500 underline underline-offset-4">Garder</button>
                  </div>
                </div>
              )}
            </div>
          )}
          {msg && <p role="status" className="text-[0.82rem] text-gold-700">{msg}</p>}
        </div>
      )}
    </li>
  );
}

function PassageRow({ p, perCycle, when, reload }: {
  p: PickupSubscriptionView["passages"][number]; perCycle: number; when: (iso: string, time?: boolean) => string; reload: () => Promise<void>;
}) {
  const [cancelling, setCancelling] = useState(false);
  const [notify, setNotify] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const cancelled = p.status === "cancelled";
  const canCancel = p.status === "booked" && !isOver(p.start);

  async function cancel() {
    setBusy(true);
    const d = await post({ action: "cancel", cancel: { id: p.id, notify } });
    setBusy(false);
    setMsg(d.ok ? `Passage annulé. ${said(d.notified)}` : ERRORS[d.error ?? ""] ?? "Le geste n'a pas abouti.");
    if (d.ok) { setCancelling(false); await reload(); }
  }

  const label = cancelled ? "annulé"
    : p.status === "booked" ? (p.pos === 1 ? "premier du mois, paiement" : "")
      : p.status === "picked" || p.status === "processing" || p.status === "ready" ? "ramassé"
        : "livré";
  return (
    <li className={`py-2.5 ${cancelled ? "opacity-50" : ""}`}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <span className={`min-w-[11rem] tabular-nums text-ink-700 ${cancelled ? "line-through" : ""}`}>{when(p.start)}</span>
        <span className="text-[0.78rem] text-ink-400">
          {p.cycle ? `${p.pos}/${perCycle} · mois ${p.cycle}` : ""}{p.seq === 1 && !cancelled ? " · ramasse seulement" : ""}
        </span>
        {label && <span className="text-[10px] uppercase tracking-[0.14em] text-gold-700">{label}</span>}
        {canCancel && (
          <button type="button" onClick={() => setCancelling((v) => !v)}
            className="ml-auto text-[10px] uppercase tracking-[0.14em] text-ink-500 underline decoration-gold-300 underline-offset-4">
            Annuler
          </button>
        )}
      </div>
      {cancelling && (
        <div className="mt-2 space-y-2 pl-1">
          <label className="flex items-center gap-2.5 text-[0.82rem] text-ink-700">
            <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} className="h-4 w-4 accent-[#866836]" />
            Avertir le client
          </label>
          <p className="text-[0.74rem] text-ink-400">{notify ? "Le client reçoit l'annulation par courriel et par texto." : "Rien ne part au client ; vous recevez un avis."}</p>
          <button type="button" disabled={busy} onClick={cancel}
            className="border border-[#B4453C]/60 px-3 py-2 text-[10px] uppercase tracking-[0.14em] text-[#8E332C] disabled:opacity-40">
            {busy ? "…" : "Confirmer l'annulation"}
          </button>
        </div>
      )}
      {msg && <p role="status" className="mt-1 text-[0.8rem] text-gold-700">{msg}</p>}
    </li>
  );
}

function Line({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-0.5 sm:grid-cols-[8.5rem_1fr] sm:gap-4">
      <span className="text-[10px] uppercase tracking-[0.16em] text-ink-400">{label}</span>
      <span className="text-ink-700">{children}</span>
    </div>
  );
}
