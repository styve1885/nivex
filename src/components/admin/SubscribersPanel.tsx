"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { AdminSubscription } from "@/app/api/admin/subscriptions/route";
import { CYCLE_MAX_WEEKS } from "@/lib/brand";
import { POSTAL_CODE_RE } from "@/lib/travel";
import { LoadFailure, loadErrorOf, type LoadError } from "./LoadFailure";
import { CLIENT_EMAIL_KIND, LEGACY_EMAIL, notifyHint } from "./client-email";
import { InvoiceAction, PiecesFields, SavedAutoSwitch, invoiceError, invoicePost, piecesFromDraft, type PiecesDraft } from "./invoices";
import type { AdminInvoices, AdminPartners } from "./types";
import { PartnerLine } from "./PartnersPanel";
import { PickupPlansSection } from "./PickupPlansSection";

type Client = { name: string; email: string; phone: string; address: string; city: string; postalCode: string; locale: "fr" | "en" };
type Conflict = { startsAt: string; reason: string };
type Plan = { key: string; name: string; visits: number };

/** La liste des abonnés, ou la raison pour laquelle on n'a pas pu la lire. */
async function readSubscriptions(): Promise<
  { subscriptions: AdminSubscription[]; clients: Client[] } | { error: LoadError }
> {
  try {
    const r = await fetch("/api/admin/subscriptions", { cache: "no-store" });
    const d = await r.json().catch(() => null);
    return r.ok && d?.ok ? { subscriptions: d.subscriptions, clients: d.clients } : { error: loadErrorOf(r.status) };
  } catch {
    return { error: "server" };
  }
}

const REASONS: Record<string, string> = {
  busy: "déjà réservé", closed: "hors de l'horaire", lead: "trop proche", invalid: "date invalide",
};

const ERRORS: Record<string, string> = {
  conflicts: "Des dates de la série sont prises.",
  slot_taken: "Ce créneau vient d'être pris.",
  invalid_slot: "Ce créneau ne convient pas : hors de l'horaire, ou déjà occupé.",
  out_of_area: "Ce code postal est hors des zones desservies.",
  unknown_plan: "Formule inconnue.",
  invalid: "Le nombre de visites déjà faites doit être inférieur au nombre de visites du cycle.",
  done: "Cette visite est déjà marquée effectuée.",
  has_done: "Un abonnement dont une visite a eu lieu ne se supprime pas : mettez-y fin.",
  term_done: "Les douze mois sont déjà posés.",
  ended: "Cet abonnement a pris fin.",
  not_found: "Introuvable.",
  past: "Cette date est déjà passée : entrez la prochaine visite.",
  out_of_range: "Cette date est trop éloignée : entrez une date entre un an en arrière et deux ans devant.",
  invalid_input: "Vérifiez les champs : code postal (A1A 1A1), courriel, téléphone.",
  network: "Le site n'a pas répondu. Réessayez.",
};

/* Les champs que le serveur refuse, nommés comme dans le formulaire. */
const FIELDS: Record<string, string> = {
  name: "nom", email: "courriel", phone: "téléphone", address: "adresse", city: "ville",
  postalCode: "code postal (A1A 1A1)", date: "date", time: "heure", notes: "précisions",
  startCycle: "cycle en cours", startDone: "visites déjà faites",
};

/* Le même motif que le serveur : un code incomplet ne doit pas activer le bouton. */
const POSTAL = POSTAL_CODE_RE;

const money = (cents: number, currency = "CAD") =>
  new Intl.NumberFormat("fr-CA", { style: "currency", currency, minimumFractionDigits: cents % 100 === 0 ? 0 : 2 }).format(cents / 100);

/**
 * L'onglet Abonnés.
 *
 * Tout ce qu'il affiche est calculé par le serveur — le cycle en cours, le
 * rang de chaque visite, la fin des douze mois. Les boutons ne font que
 * demander ; la liste se relit après chaque geste.
 */
export function SubscribersPanel({ timezone, plans, invoices, partners }: {
  timezone: string; plans: Plan[]; invoices: AdminInvoices; partners: AdminPartners;
}) {
  const router = useRouter();
  const [subs, setSubs] = useState<AdminSubscription[] | null>(null);
  const [loadError, setLoadError] = useState<LoadError | null>(null);
  const [clients, setClients] = useState<Client[]>([]);
  const [creating, setCreating] = useState(false);
  const [daily, setDaily] = useState<string | null>(null);

  /* Après chaque geste, la liste se relit — et l'onglet Rendez-vous aussi : ses
     visites et ses chiffres viennent de la page, qui ne se recalcule pas seule. */
  /* Une lecture qui échoue ne se lit pas « aucun abonnement » : l'artisan
     croirait ses abonnés disparus. */
  const apply = useCallback((res: Awaited<ReturnType<typeof readSubscriptions>>) => {
    if ("error" in res) {
      setLoadError(res.error);
    } else {
      setSubs(res.subscriptions);
      setClients(res.clients);
      setLoadError(null);
    }
  }, []);

  const reload = useCallback(async () => {
    apply(await readSubscriptions());
    router.refresh();
  }, [apply, router]);

  useEffect(() => { readSubscriptions().then(apply); }, [apply]);

  async function runDaily() {
    setDaily("…");
    try {
      const d = await (await fetch("/api/cron/daily", { cache: "no-store" })).json();
      setDaily(d.ok
        ? `${d.reminders} rappel(s) par courriel, ${d.smsReminders} par texto, ${d.notices} avis de fin de série, ${d.thanks ?? 0} remerciement(s).`
          + (d.calendarFixed ? ` ${d.calendarFixed} visite(s) remise(s) à l'heure dans l'agenda.` : "")
          + (d.withdrawn ? ` ${d.withdrawn} ancien(s) texto(s) de deux heures avant annulé(s).` : "")
          + (d.google ? "" : " Google n'est pas branché : aucun courriel n'est parti.")
        : "La tâche n'a pas abouti.");
    } catch {
      setDaily("La tâche n'a pas abouti.");
    }
  }

  const when = (iso: string, time = true) => new Intl.DateTimeFormat("fr-CA", {
    timeZone: timezone, weekday: "short", day: "numeric", month: "short",
    ...(time ? { hour: "2-digit", minute: "2-digit" } : { year: "numeric" }),
  }).format(new Date(iso));

  if (loadError && subs === null) return <LoadFailure error={loadError} className="py-20 text-center" />;
  if (subs === null) return <p className="py-20 text-center text-[0.9rem] text-ink-400">Lecture des abonnements…</p>;

  const active = subs.filter((s) => s.status === "active");
  const alerts = active.flatMap((s) => s.alerts.map((a) => ({ s, a })));

  return (
    <div>
      {/* Une relecture ratée après un geste : la liste affichée est celle
          d'avant, et il faut le dire plutôt que de la laisser passer pour
          l'état actuel. */}
      {loadError && (
        <p role="alert" className="mb-6 border border-[#B4453C]/40 bg-[#B4453C]/5 px-4 py-3 text-[0.82rem] text-[#8E332C]">
          {loadError === "session"
            ? "Session expirée : la liste n'a pas pu être relue. Reconnectez-vous, puis rechargez la page."
            : "La liste n'a pas pu être relue : elle peut ne pas montrer votre dernier geste. Rechargez la page."}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="text-[0.9rem] font-light text-ink-500">
          {active.length === 0 ? "Aucun abonnement en cours." : `${active.length} abonnement${active.length > 1 ? "s" : ""} en cours.`}
        </p>
        <div className="flex flex-wrap items-center gap-5">
          <button type="button" onClick={runDaily} disabled={daily === "…"}
            className="text-[10px] uppercase tracking-[0.16em] text-ink-400 underline decoration-gold-300 underline-offset-4 hover:text-ink-700 disabled:opacity-40">
            Envoyer les rappels du jour
          </button>
          <button type="button" onClick={() => setCreating((v) => !v)} className="btn !py-3 !px-6 !text-[10px]">
            {creating ? "Fermer" : "Nouvel abonnement"}
          </button>
        </div>
      </div>
      {daily && <p role="status" className="mt-3 text-[0.82rem] text-gold-700">{daily}</p>}

      {creating && (
        <NewSubscription plans={plans} clients={clients} when={when}
          onDone={() => { setCreating(false); reload(); }} />
      )}

      {alerts.length > 0 && (
        <div className="mt-8 border border-[#B4453C]/40 bg-[#B4453C]/5 px-5 py-4">
          <p className="text-[10px] uppercase tracking-[0.2em] text-[#8E332C]">À regarder</p>
          <ul className="mt-3 space-y-1.5 text-[0.85rem] leading-relaxed text-[#8E332C]">
            {alerts.map(({ s, a }, i) => (
              <li key={`${s.id}-${i}`}>
                <strong className="font-medium">{s.clientName}</strong> — {alertText(a, when)}
              </li>
            ))}
          </ul>
        </div>
      )}

      <ul className="mt-8 space-y-3">
        {subs.map((s) => <SubscriptionCard key={s.id} s={s} when={when} onChange={reload} invoices={invoices} partners={partners} />)}
      </ul>

      <PickupPlansSection timezone={timezone} />
    </div>
  );
}

function alertText(a: AdminSubscription["alerts"][number], when: (iso: string, time?: boolean) => string): string {
  switch (a?.kind) {
    case "overdue": return `le cycle ${a.cycle}, commencé le ${when(a.at, false)}, dépasse ${CYCLE_MAX_WEEKS} semaines. À vous de décider de la suite.`;
    case "to_confirm": return `la visite du ${when(a.at)} n'est ni marquée effectuée ni annulée.`;
    case "makeup_pending": return `${a.count} visite${a.count > 1 ? "s" : ""} à replacer en fin de série : aucun créneau libre n'a été trouvé.`;
    case "series_ending": return `la série ${a.series} se termine le ${when(a.at, false)}. La suite est-elle confirmée ?`;
    case "term_ending": return `les douze mois se terminent le ${when(a.at, false)}. Proposez le renouvellement.`;
    default: return "";
  }
}

/* L'heure qu'il est, lue hors du rendu : une fiche se redessine à chaque
   rechargement de la liste, ce qui suffit à la tenir à jour. */
function isOver(iso: string): boolean {
  return new Date(iso).getTime() <= Date.now();
}

function startsWithin(iso: string, ms: number): boolean {
  return new Date(iso).getTime() <= Date.now() + ms;
}

type ActResult = {
  ok: boolean; error?: string; conflicts?: Conflict[]; detail?: string; fields?: string[];
  replacement?: string | null; cents?: number; price?: number;
  /* La raison précise d'un refus (horaire, rendez-vous en conflit, règle), et
     ce qu'il faut savoir de l'agenda après un déplacement. */
  reason?: string; note?: string;
  /* « Visite effectuée » d'un abonné à « Envoyer la facture : oui » : la facture du cycle. */
  invoice?: { number: string | null; sent: boolean; error: string | null } | null;
};

async function act(body: Record<string, unknown>): Promise<ActResult> {
  try {
    const res = await fetch("/api/admin/subscriptions", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    });
    return await res.json();
  } catch {
    return { ok: false, error: "network" };
  }
}

function errorText(d: Pick<ActResult, "error" | "detail" | "fields" | "reason">): string {
  const named = (d.fields ?? []).map((f) => FIELDS[f]).filter(Boolean);
  if (d.error === "invalid_input" && named.length > 0) return `Vérifiez ${named.length > 1 ? "ces champs" : "ce champ"} : ${named.join(", ")}.`;
  return d.reason || (d.error && ERRORS[d.error]) || d.detail || "L'action n'a pas abouti. Réessayez.";
}

/* ============================ Une fiche ============================ */

function SubscriptionCard({ s, when, onChange, invoices, partners }: {
  s: AdminSubscription; when: (iso: string, time?: boolean) => string; onChange: () => Promise<void>; invoices: AdminInvoices;
  partners: AdminPartners;
}) {
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [renewConflicts, setRenewConflicts] = useState<Conflict[] | null>(null);
  const [confirming, setConfirming] = useState<"end" | "delete" | null>(null);
  const [place, setPlace] = useState({ date: "", time: "" });
  const [fee, setFee] = useState(String(s.feePerVisitCents / 100));
  const [price, setPrice] = useState(String(s.cycleCents / 100));
  /* « Avertir le client » : cochée pour ce qui ajoute des visites (série
     suivante, visite replacée), décochée pour mettre fin. */
  const [notifyRenew, setNotifyRenew] = useState(true);
  const [notifyPlace, setNotifyPlace] = useState(true);
  const [notifyEnd, setNotifyEnd] = useState(false);
  const ended = s.status === "ended";

  async function run(key: string, body: Record<string, unknown>, ok?: string) {
    setBusy(key);
    setMsg(null);
    const d = await act(body);
    setBusy(null);
    if (!d.ok) {
      if (body.action === "renew" && d.error === "conflicts") setRenewConflicts(d.conflicts ?? []);
      setMsg(body.action === "early" && d.error === "slot_taken"
        ? "Le quart d'heure de plus ne tient pas : une visite à venir est collée à un autre rendez-vous. Déplacez-la d'abord."
        : errorText(d));
      if (body.action !== "resync") return;
    } else {
      setMsg(ok ?? null);
      setRenewConflicts(null);
      setConfirming(null);
      if (typeof d.cents === "number") setFee(String(d.cents / 100));
      if (typeof d.price === "number") setPrice(String(d.price / 100));
    }
    await onChange();
  }

  const visits = s.visits;
  const future = visits.filter((v) => !isOver(v.endsAt));
  const recentPast = visits.filter((v) => isOver(v.endsAt)).slice(-4);
  const shown = all ? visits : [...recentPast, ...future.slice(0, 8)];
  const payment = s.currentPaidAt
    ? `Reçu le ${when(s.currentPaidAt, false)}`
    : s.currentDueAt ? `À encaisser à la visite du ${when(s.currentDueAt, false)}` : "À encaisser";

  return (
    <li className={`border border-gold-300/40 bg-linen-50 ${ended ? "opacity-60" : ""}`}>
      <button onClick={() => setOpen((v) => !v)} aria-expanded={open}
        className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 px-5 py-4 text-left transition-colors hover:bg-linen-100">
        <div className="min-w-0 flex-1 basis-full sm:basis-auto">
          <p className="text-[0.95rem] text-ink-800">
            {s.clientName}
            <span className="ml-2 text-[11px] uppercase tracking-wider text-ink-400">{s.planName}</span>
            {ended && <span className="ml-2 text-[10px] uppercase tracking-wider text-ink-400">terminé</span>}
          </p>
          <p className="mt-0.5 text-[0.82rem] text-ink-500">{s.slot}, {s.rhythm}</p>
        </div>
        {!ended && (
          <span className="text-[0.82rem] tabular-nums text-ink-600">
            cycle {s.currentCycle} — {s.doneInCurrent}/{s.perCycle} visites faites
          </span>
        )}
        {s.awaitingCall && !ended && (
          <span title={`Appelez le client : ${s.clientPhone}`}
            className="border border-[#B4453C]/50 bg-[#B4453C]/5 px-2 py-1 text-[9px] uppercase tracking-[0.14em] text-[#8E332C]">
            {s.travelZone || "Zone C"}, client à appeler
          </span>
        )}
        {s.alerts.length > 0 && !ended && (
          <span className="border border-[#B4453C]/50 px-2 py-1 text-[9px] uppercase tracking-[0.14em] text-[#8E332C]">
            {s.alerts.length} alerte{s.alerts.length > 1 ? "s" : ""}
          </span>
        )}
        <span aria-hidden="true" className={`text-gold-500 transition-transform duration-500 ${open ? "rotate-180" : ""}`}>⌄</span>
      </button>

      {open && (
        <div className="space-y-6 border-t border-gold-300/40 px-5 py-5 text-[0.85rem]">
          {s.awaitingCall && !ended && (
            <div className="border border-[#B4453C]/40 bg-[#B4453C]/5 px-4 py-3">
              <p className="font-medium text-[#8E332C]">
                {s.travelZone || "Zone C"}, client à appeler :{" "}
                <a href={`tel:${s.clientPhone.replace(/[^\d+]/g, "")}`} className="underline">{s.clientPhone}</a>
              </p>
              <p className="mt-1 text-[0.78rem] text-ink-500">
                Les créneaux sont retenus, mais le client n&apos;a reçu qu&apos;un accusé : « Nous vous appellerons pour confirmer la séance et les détails du déplacement. » Appelez-le, puis confirmez ici. S&apos;il refuse, mettez fin à l&apos;abonnement : ses créneaux se libèrent.
              </p>
              <button type="button" disabled={busy === "callConfirmed"}
                onClick={() => run("callConfirmed", { action: "callConfirmed", id: s.id }, "Abonnement confirmé : la confirmation est partie au client.")}
                className="mt-3 border border-gold-500 px-3 py-2 text-[10px] uppercase tracking-[0.14em] text-gold-700 hover:bg-gold-300/10 disabled:opacity-40">
                {busy === "callConfirmed" ? "Envoi en cours…" : "Client appelé, abonnement confirmé"}
              </button>
              <span className="mt-1 block text-[0.74rem] text-ink-400">
                Le client reçoit la confirmation habituelle de l&apos;abonnement : courriel et texto.
              </span>
            </div>
          )}
          <div className="space-y-2.5">
            <Line label="Prochaine visite">{s.nextVisit ? when(s.nextVisit) : "—"}</Line>
            <Line label="Courriel au client">
              <span className="block">
                {s.lastClientEmailAt
                  ? `${when(s.lastClientEmailAt)} · ${CLIENT_EMAIL_KIND[s.lastClientEmailKind ?? ""] ?? "courriel"}`
                  : s.clientNeverEmailed ? "Aucun courriel envoyé au client" : LEGACY_EMAIL}
              </span>
              {s.clientBehind > 0 && (
                <span className="mt-0.5 block text-[0.8rem] text-[#8E332C]">
                  {s.clientBehind === 1 ? "Un changement" : `${s.clientBehind} changements`} que le client ignore encore : visite déplacée, annulée ou ajoutée sans l&apos;avertir.
                </span>
              )}
              {s.clientBehind === 0 && !ended && !s.clientNeverEmailed && (
                <span className="mt-0.5 block text-[0.76rem] text-ink-400">Le client a l&apos;horaire actuel.</span>
              )}
              {(!ended || s.clientBehind > 0) && (
                <span className="mt-2 block">
                  <button type="button" disabled={busy === "update"}
                    onClick={() => run("update", { action: "update", id: s.id }, "C'est parti : le client a reçu son horaire à jour.")}
                    className={`border px-3 py-2 text-[10px] uppercase tracking-[0.14em] disabled:opacity-40 ${
                      s.clientBehind > 0 ? "border-gold-500 text-gold-700 hover:bg-gold-300/10" : "border-gold-300/70 text-ink-500 hover:text-gold-700"
                    }`}>
                    {busy === "update" ? "Envoi en cours…" : "Envoyer la confirmation au client"}
                  </button>
                  <span className="mt-1 block text-[0.74rem] text-ink-400">
                    {ended
                      ? "Un seul courriel : l'avis de fin, pour les visites qu'il croit encore prévues. Pas de texto."
                      : s.clientNeverEmailed
                        ? "Un seul courriel : la confirmation de l'abonnement, avec ses prochaines visites. Pas de texto."
                        : "Un seul courriel : ce qui a changé depuis son dernier courriel, puis ses prochaines visites avec l'heure. Pas de texto."}
                  </span>
                </span>
              )}
            </Line>
            <Line label="Paiement du cycle">
              <span>{payment} · {money(s.amount.totalCents, s.currency)}</span>
              {s.amount.travelCents > 0 && (
                <span className="block text-[0.76rem] text-ink-400">
                  {money(s.amount.planCents, s.currency)} + {money(s.amount.travelCents, s.currency)} de frais ({money(Math.round(s.amount.travelCents / s.perCycle), s.currency)} × {s.perCycle}{s.travelZone ? `, ${s.travelZone}` : ""})
                </span>
              )}
              {!ended && (
                <button type="button" disabled={busy === "paid"}
                  onClick={() => run("paid", { action: "paid", id: s.id, cycle: s.currentCycle, paid: !s.currentPaidAt })}
                  className="mt-2 block border border-gold-400/70 px-3 py-1.5 text-[10px] uppercase tracking-[0.14em] text-gold-700 hover:bg-linen-100 disabled:opacity-40">
                  {s.currentPaidAt ? "Annuler le paiement noté" : `Paiement reçu — cycle ${s.currentCycle}`}
                </button>
              )}
            </Line>
            {!ended && (
              <Line label="Frais par visite">
                <span className="flex flex-wrap items-center gap-2">
                  <input type="number" min={0} step={1} value={fee} onChange={(e) => setFee(e.target.value)}
                    aria-label="Frais de déplacement par visite, en dollars"
                    className="field !w-24 !py-1.5 !px-2 text-center text-sm tabular-nums" />
                  <span className="text-[0.8rem] text-ink-400">$</span>
                  <button type="button" disabled={busy === "fee" || fee.trim() === "" || !(Number(fee) >= 0)}
                    onClick={() => run("fee", { action: "fee", id: s.id, cents: Math.round(Number(fee) * 100) }, "Frais enregistrés.")}
                    className="border border-gold-400/70 px-3 py-1.5 text-[10px] uppercase tracking-[0.14em] text-gold-700 disabled:opacity-40">
                    Enregistrer
                  </button>
                  {s.feePerVisitCents > 0 && (
                    <button type="button" disabled={busy === "fee"}
                      onClick={() => { setFee("0"); run("fee", { action: "fee", id: s.id, cents: 0 }, "Frais de déplacement offerts à cet abonné."); }}
                      className="text-[10px] uppercase tracking-[0.14em] text-ink-500 underline decoration-gold-300 underline-offset-4 disabled:opacity-40">
                      Mettre à 0 $
                    </button>
                  )}
                  <button type="button" disabled={busy === "fee"}
                    onClick={() => run("fee", { action: "fee", id: s.id, cents: "zone" }, "Frais de la zone rétablis.")}
                    className="text-[10px] uppercase tracking-[0.14em] text-ink-400 underline decoration-gold-300 underline-offset-4 disabled:opacity-40">
                    Frais de la zone
                  </button>
                </span>
                <span className="mt-1 block text-[0.74rem] text-ink-400">
                  S&apos;applique au cycle en cours s&apos;il n&apos;est pas encore payé, et aux suivants.
                </span>
              </Line>
            )}
            {!ended && (
              <Line label="Prix garanti">
                <span className="flex flex-wrap items-center gap-2">
                  <input type="number" min={0} step={1} value={price} onChange={(e) => setPrice(e.target.value)}
                    aria-label="Prix garanti d'un cycle, hors frais, en dollars"
                    className="field !w-24 !py-1.5 !px-2 text-center text-sm tabular-nums" />
                  <span className="text-[0.8rem] text-ink-400">$ par cycle</span>
                  <button type="button" disabled={busy === "price" || price.trim() === "" || !(Number(price) >= 0)}
                    onClick={() => run("price", { action: "price", id: s.id, cents: Math.round(Number(price) * 100) }, "Prix garanti enregistré.")}
                    className="border border-gold-400/70 px-3 py-1.5 text-[10px] uppercase tracking-[0.14em] text-gold-700 disabled:opacity-40">
                    Enregistrer
                  </button>
                </span>
                <span className="mt-1 block text-[0.74rem] text-ink-400">
                  Le montant d&apos;un cycle, hors frais de déplacement, figé à la souscription pour douze mois. Un cycle déjà payé garde son montant.
                </span>
              </Line>
            )}
            {!ended && (
              <Line label="Arrivée">
                <label className="flex items-center gap-2.5">
                  <input type="checkbox" checked={s.setupMinutes > 0} disabled={busy === "early"}
                    onChange={(e) => run("early", { action: "early", id: s.id, early: e.target.checked },
                      e.target.checked ? "Arrivée 15 min avant : rappels et agenda mis à jour." : "Arrivée à l'heure du début : rappels et agenda mis à jour.")}
                    className="h-4 w-4 accent-[#866836]" />
                  <span>Arrivée 15 min avant</span>
                </label>
                <span className="mt-1 block text-[0.74rem] text-ink-400">
                  L&apos;ancien déroulement, pour un abonné d&apos;avant le changement : installation avant la visite, rangement après, et ce temps bloqué. Décochée, l&apos;installation et le rangement se font dans la visite. S&apos;applique aux visites à venir.
                </span>
              </Line>
            )}
            {!ended && (
              <Line label="Rappels">
                <label className="flex items-center gap-2.5">
                  <input type="checkbox" checked={s.reminders} disabled={busy === "reminders"}
                    onChange={(e) => run("reminders", { action: "reminders", id: s.id, on: e.target.checked },
                      e.target.checked
                        ? "Rappels de séance activés : le rappel de la veille de chaque visite."
                        : "Rappels de séance coupés.")}
                    className="h-4 w-4 accent-[#866836]" />
                  <span>Rappels de séance</span>
                </label>
                <span className="mt-1 block text-[0.74rem] text-ink-400">
                  Le rappel de la veille, par courriel et par texto. Coupés par défaut pour un abonné : il reçoit sa confirmation, puis un message seulement quand une visite change (déplacée, annulée, remplacée) ou que sa série suivante est posée. À cocher pour qui les demande.
                </span>
              </Line>
            )}
            <Line label="Fin des 12 mois">
              {s.termEndsAt ? when(s.termEndsAt, false) : "—"}
              <span className="ml-2 text-[0.76rem] text-ink-400">série {s.latestSeries} posée</span>
            </Line>
            <Line label="Client">
              <a href={`tel:${s.clientPhone.replace(/\D/g, "")}`} className="text-gold-700 hover:underline">{s.clientPhone}</a>
              {" · "}
              <a href={`mailto:${s.clientEmail}`} className="break-all text-gold-700 hover:underline">{s.clientEmail}</a>
            </Line>
            <Line label="Adresse">{s.address}, {s.city} {s.postalCode}</Line>
            {s.notes && <Line label="Précisions"><span className="italic">{s.notes}</span></Line>}
            <Line label="Référence"><code className="font-mono text-xs tracking-wider">{s.ref}</code></Line>
            <Line label="Code partenaire"><PartnerLine email={s.clientEmail} name={s.clientName} data={partners} /></Line>
          </div>

          <CycleInvoice s={s} invoices={invoices} />

          {s.cycles.length > 0 && (
            <div>
              <p className="mb-2 text-[9px] uppercase tracking-[0.2em] text-gold-600">Cycles</p>
              <ul className="flex flex-wrap gap-1.5">
                {s.cycles.map((c) => (
                  <li key={c.cycle} title={c.paidAt ? `Payé le ${when(c.paidAt, false)}` : "Non payé"}
                    className={`border px-2 py-1 text-[10px] tabular-nums ${
                      c.overdue ? "border-[#B4453C]/60 text-[#8E332C]"
                        : c.done >= s.perCycle ? "border-gold-400 text-gold-700" : "border-gold-300/50 text-ink-500"
                    }`}>
                    {c.cycle} · {c.done}/{s.perCycle}{c.paidAt ? " · payé" : ""}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div>
            <div className="mb-2 flex items-center justify-between">
              <p className="text-[9px] uppercase tracking-[0.2em] text-gold-600">Visites</p>
              <button type="button" onClick={() => setAll((v) => !v)}
                className="text-[10px] uppercase tracking-[0.14em] text-ink-400 underline decoration-gold-300 underline-offset-4">
                {all ? "Les prochaines seulement" : `Toutes (${visits.length})`}
              </button>
            </div>
            <ul className="divide-y divide-gold-300/30 border-y border-gold-300/30">
              {shown.map((v) => <VisitRow key={v.id} v={v} perCycle={s.perCycle} when={when} onChange={onChange} />)}
            </ul>
          </div>

          {!ended && s.pendingMakeups > 0 && (
            <div className="border border-gold-300/60 px-4 py-3">
              <p className="text-[0.82rem] text-ink-700">Replacer une visite ({s.pendingMakeups} en attente)</p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <input type="date" aria-label="Date de la visite à replacer" value={place.date} onChange={(e) => setPlace({ ...place, date: e.target.value })} className="field !w-auto !py-1.5" />
                <input type="time" aria-label="Heure de la visite à replacer" step={1800} value={place.time} onChange={(e) => setPlace({ ...place, time: e.target.value })} className="field !w-auto !py-1.5" />
                <button type="button" disabled={!place.date || !place.time || busy === "place"}
                  onClick={() => run("place", { action: "place", id: s.id, ...place, notify: notifyPlace }, "Visite replacée.")}
                  className="border border-gold-400/70 px-3 py-2 text-[10px] uppercase tracking-[0.14em] text-gold-700 disabled:opacity-40">
                  Poser
                </button>
              </div>
              <NotifyBox checked={notifyPlace} onChange={setNotifyPlace}
                hint={notifyPlace ? "Le client reçoit la date par texto." : notifyHint(false)} />
            </div>
          )}

          <div className="flex flex-wrap gap-x-5 gap-y-3 border-t border-gold-300/40 pt-4">
            {s.canRenew && (
              <span className="flex flex-wrap items-center gap-3">
                <button type="button" disabled={busy === "renew"} onClick={() => run("renew", { action: "renew", id: s.id, notify: notifyRenew }, `Série ${s.latestSeries + 1} posée.`)}
                  className="border border-gold-400/70 px-3 py-2 text-[10px] uppercase tracking-[0.14em] text-gold-700 disabled:opacity-40">
                  {busy === "renew" ? "…" : `Poser la série ${s.latestSeries + 1}`}
                </button>
                <label className="flex items-center gap-2 text-[0.8rem] text-ink-600" title={notifyHint(notifyRenew)}>
                  <input type="checkbox" checked={notifyRenew} onChange={(e) => setNotifyRenew(e.target.checked)} className="h-4 w-4 accent-[#866836]" />
                  Avertir le client
                </label>
              </span>
            )}
            {!ended && (
              <button type="button" disabled={busy === "resync"} onClick={() => run("resync", { action: "resync", id: s.id }, "Agenda remis à jour, confirmation renvoyée.")}
                className="text-[10px] uppercase tracking-[0.14em] text-ink-500 underline decoration-gold-300 underline-offset-4 disabled:opacity-40">
                {busy === "resync" ? "…" : "Resynchroniser l'agenda et renvoyer la confirmation"}
              </button>
            )}
            {!ended && (confirming === "end" ? (
              <span className="flex flex-wrap items-center gap-3">
                <button type="button" disabled={busy === "end"} onClick={() => run("end", { action: "end", id: s.id, notify: notifyEnd }, "Abonnement terminé.")}
                  className="border border-[#B4453C]/50 px-3 py-2 text-[10px] uppercase tracking-[0.14em] text-[#8E332C]">
                  Confirmer la fin — les visites à venir seront retirées
                </button>
                <button type="button" onClick={() => setConfirming(null)} className="text-[10px] uppercase tracking-[0.14em] text-ink-400">Garder</button>
                <NotifyBox checked={notifyEnd} onChange={setNotifyEnd} hint={notifyHint(notifyEnd)} />
              </span>
            ) : (
              <button type="button" onClick={() => setConfirming("end")}
                className="text-[10px] uppercase tracking-[0.14em] text-ink-400 underline decoration-gold-300 underline-offset-4 hover:text-[#8E332C]">
                Mettre fin à l&apos;abonnement
              </button>
            ))}
            {!s.hasDone && (confirming === "delete" ? (
              <span className="flex items-center gap-3">
                <button type="button" disabled={busy === "delete"} onClick={() => run("delete", { action: "delete", id: s.id })}
                  className="border border-[#B4453C]/50 px-3 py-2 text-[10px] uppercase tracking-[0.14em] text-[#8E332C]">
                  Supprimer définitivement
                </button>
                <button type="button" onClick={() => setConfirming(null)} className="text-[10px] uppercase tracking-[0.14em] text-ink-400">Garder</button>
              </span>
            ) : (
              <button type="button" onClick={() => setConfirming("delete")}
                className="text-[10px] uppercase tracking-[0.14em] text-ink-400 underline decoration-gold-300 underline-offset-4 hover:text-[#8E332C]">
                Supprimer (essai, erreur de saisie)
              </button>
            ))}
          </div>

          {renewConflicts && renewConflicts.length > 0 && (
            <div className="border-l-2 border-[#B4453C]/60 pl-4">
              <p className="text-[0.82rem] text-ink-700">Ces dates de la série suivante sont prises :</p>
              <ul className="mt-1 text-[0.8rem] text-ink-600">
                {renewConflicts.map((c) => <li key={c.startsAt}>{when(c.startsAt)} — {REASONS[c.reason] ?? c.reason}</li>)}
              </ul>
              <button type="button" disabled={busy === "renew"}
                onClick={() => run("renew", { action: "renew", id: s.id, skipConflicts: true, notify: notifyRenew }, `Série ${s.latestSeries + 1} posée, dates prises sautées.`)}
                className="mt-2 border border-gold-400/70 px-3 py-2 text-[10px] uppercase tracking-[0.14em] text-gold-700 disabled:opacity-40">
                {busy === "renew" ? "…" : "Poser en sautant ces dates"}
              </button>
            </div>
          )}

          {msg && <p role="status" className="text-[0.82rem] text-gold-700">{msg}</p>}
        </div>
      )}
    </li>
  );
}

/**
 * La facture d'un cycle (1er décembre 2026) : un cycle se facture d'un coup,
 * payable à sa première visite. « Envoyer la facture : oui » la fait partir
 * quand cette première visite est marquée effectuée.
 */
function CycleInvoice({ s, invoices }: { s: AdminSubscription; invoices: AdminInvoices }) {
  const [cycle, setCycle] = useState(s.currentCycle);
  const invoice = invoices.list.find((i) => i.subscriptionId === s.id && i.subCycle === cycle && i.status !== "cancelled");
  const choices = [...new Set([...s.cycles.map((c) => c.cycle), s.currentCycle])].sort((a, b) => a - b);
  return (
    <div className="space-y-3">
      <p className="text-[9px] uppercase tracking-[0.2em] text-gold-600">Factures</p>
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-[0.82rem] text-ink-700">
          Cycle
          <select value={cycle} onChange={(e) => setCycle(Number(e.target.value))}
            className="border border-gold-300 bg-linen-50 px-2 py-1 text-[0.85rem]">
            {choices.map((c) => {
              const inv = invoices.list.find((i) => i.subscriptionId === s.id && i.subCycle === c && i.status !== "cancelled");
              return <option key={c} value={c}>{c}{c === s.currentCycle ? " (en cours)" : ""}{inv ? ` · ${inv.number ?? "brouillon"}` : ""}</option>;
            })}
          </select>
        </label>
        <InvoiceAction key={cycle} source={{ kind: "subscription", subscriptionId: s.id, cycle }} invoice={invoice} />
      </div>
      <SavedAutoSwitch initial={Boolean(invoices.subscriptions[s.id])}
        save={async (on) => (await invoicePost({ action: "auto.subscription", id: s.id, on })).status === 200}
        hint="À « oui », la facture du cycle part au client quand sa première visite est marquée effectuée. À « non », rien ne part." />
    </div>
  );
}

function VisitRow({ v, perCycle, when, onChange }: {
  v: AdminSubscription["visits"][number]; perCycle: number;
  when: (iso: string, time?: boolean) => string; onChange: () => Promise<void>;
}) {
  const [mode, setMode] = useState<"idle" | "move" | "cancel" | "done">("idle");
  /* Les pièces repassées, inscrites avec « Visite effectuée » (2 décembre 2026). */
  const [pieces, setPieces] = useState<PiecesDraft>({});
  const [to, setTo] = useState({ date: "", time: "" });
  /* « Avertir le client » : décochée par défaut pour déplacer, cochée pour annuler (2 décembre 2026). */
  const [notify, setNotify] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const cancelled = v.status === "cancelled";
  const startedish = startsWithin(v.startsAt, 2 * 3600_000);

  async function run(body: Record<string, unknown>) {
    setBusy(true);
    setErr(null);
    setNote(null);
    const d = await act(body);
    setBusy(false);
    if (!d.ok) { setErr(errorText(d)); return; }
    /* Fait, mais l'agenda Google n'a peut-être pas suivi : on le dit. Et la
       facture du cycle, quand elle est partie à cette visite. */
    setNote([
      d.note,
      d.invoice?.sent ? `Facture ${d.invoice.number} du cycle envoyée au client.` : null,
      d.invoice && !d.invoice.sent && d.invoice.error ? `La facture du cycle n'est pas partie : ${invoiceError(d.invoice.error)}` : null,
    ].filter(Boolean).join(" ") || null);
    setMode("idle");
    await onChange();
  }

  const small = "text-[10px] uppercase tracking-[0.14em] underline decoration-gold-300 underline-offset-4 disabled:opacity-40";

  return (
    <li className={`py-2.5 ${cancelled ? "opacity-50" : ""}`}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <span className={`min-w-[11rem] tabular-nums text-ink-700 ${cancelled ? "line-through" : ""}`}>{when(v.startsAt)}</span>
        <span className="text-[0.78rem] text-ink-400">
          {cancelled ? "annulée" : v.index ? `${v.index}/${perCycle} · cycle ${v.cycle}` : ""}
          {v.makeup && !cancelled ? " · remplacement" : ""}
          {!cancelled && !v.inCalendar ? " · hors agenda" : ""}
          {!cancelled && v.inCalendar && v.calendarStale ? " · agenda à l'ancienne heure" : ""}
        </span>
        {v.clientBehind && (
          <span className="text-[0.78rem] text-[#8E332C]">{cancelled ? "client non averti de l'annulation" : "client non averti"}</span>
        )}
        {v.doneAt && <span className="text-[10px] uppercase tracking-[0.14em] text-gold-700">effectuée</span>}
        <span className="ml-auto flex gap-4">
          {!cancelled && !v.doneAt && startedish && (
            <button type="button" disabled={busy} onClick={() => setMode(mode === "done" ? "idle" : "done")}
              className="border border-gold-400/70 px-2.5 py-1 text-[10px] uppercase tracking-[0.14em] text-gold-700 disabled:opacity-40">
              Visite effectuée
            </button>
          )}
          {v.doneAt && (
            <button type="button" disabled={busy} onClick={() => run({ action: "done", visitId: v.id, done: false })} className={`${small} text-ink-400`}>
              Retirer
            </button>
          )}
          {/* L'agenda Google n'a pas suivi la base : on le remet à l'heure de la
              visite, sans message au client. */}
          {!cancelled && !v.doneAt && !isOver(v.endsAt) && (!v.inCalendar || v.calendarStale) && (
            <button type="button" disabled={busy} onClick={() => run({ action: "sync", visitId: v.id })} className={`${small} text-gold-700`}>
              {v.inCalendar ? "Remettre à l'heure" : "Remettre dans l'agenda"}
            </button>
          )}
          {!cancelled && !v.doneAt && (
            <>
              <button type="button" onClick={() => { setMode(mode === "move" ? "idle" : "move"); setNotify(false); }} className={`${small} text-ink-500`}>Déplacer</button>
              <button type="button" onClick={() => { setMode(mode === "cancel" ? "idle" : "cancel"); setNotify(true); }} className={`${small} text-ink-500 hover:text-[#8E332C]`}>Annuler</button>
            </>
          )}
        </span>
      </div>
      {mode === "done" && (
        <div className="mt-2 space-y-2 border border-gold-300/60 bg-linen-100 p-3">
          <PiecesFields idPrefix={`visit-${v.id}`} value={pieces} onChange={setPieces} />
          <span className="flex gap-3">
            <button type="button" disabled={busy} onClick={() => run({ action: "done", visitId: v.id, done: true, pieces: piecesFromDraft(pieces) })}
              className="bg-ink-800 px-3 py-2 text-[10px] uppercase tracking-[0.14em] text-linen-50 hover:bg-ink-700 disabled:opacity-40">
              Confirmer : visite effectuée
            </button>
            <button type="button" onClick={() => setMode("idle")} className="text-[10px] uppercase tracking-[0.14em] text-ink-400 hover:text-ink-700">Fermer</button>
          </span>
        </div>
      )}
      {mode === "move" && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <input type="date" aria-label="Nouvelle date" value={to.date} onChange={(e) => setTo({ ...to, date: e.target.value })} className="field !w-auto !py-1.5" />
          <input type="time" aria-label="Nouvelle heure" step={1800} value={to.time} onChange={(e) => setTo({ ...to, time: e.target.value })} className="field !w-auto !py-1.5" />
          <button type="button" disabled={busy || !to.date || !to.time} onClick={() => run({ action: "move", visitId: v.id, ...to, notify })}
            className="border border-gold-400/70 px-3 py-2 text-[10px] uppercase tracking-[0.14em] text-gold-700 disabled:opacity-40">
            Déplacer
          </button>
          <NotifyBox checked={notify} onChange={setNotify} hint={notifyHint(notify)} />
        </div>
      )}
      {mode === "cancel" && (
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <span className="text-[0.8rem] text-ink-600">La visite ne comptera pas ; une visite sera ajoutée en fin de série.</span>
          <button type="button" disabled={busy} onClick={() => run({ action: "cancel", visitId: v.id, notify })}
            className="border border-[#B4453C]/50 px-3 py-1.5 text-[10px] uppercase tracking-[0.14em] text-[#8E332C] disabled:opacity-40">
            Confirmer l&apos;annulation
          </button>
          <NotifyBox checked={notify} onChange={setNotify} hint={notifyHint(notify)} />
        </div>
      )}
      {err && <p role="alert" className="mt-1.5 text-[0.8rem] text-[#8E332C]">{err}</p>}
      {note && <p role="status" className="mt-1.5 text-[0.8rem] text-gold-700">{note}</p>}
    </li>
  );
}

/* ============================ Nouvel abonnement ============================ */

function NewSubscription({ plans, clients, when, onDone }: {
  plans: Plan[]; clients: Client[]; when: (iso: string, time?: boolean) => string; onDone: () => void;
}) {
  const [f, setF] = useState({
    planKey: plans.find((p) => p.key === "executif")?.key ?? plans[0]?.key ?? "",
    name: "", email: "", phone: "", address: "", city: "", postalCode: "", notes: "",
    date: "", time: "", startCycle: 1, startDone: 0, paidCurrent: false,
    locale: "fr" as "fr" | "en",
    /* « Avertir le client » : cochée par défaut pour un abonnement entré. */
    notify: true,
  });
  const [check, setCheck] = useState<{ free: boolean; starts: string[]; conflicts: Conflict[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const plan = plans.find((p) => p.key === f.planKey);

  const set = (k: keyof typeof f, v: string | number | boolean) => { setF((x) => ({ ...x, [k]: v })); setCheck(null); };

  function pick(email: string) {
    const c = clients.find((x) => x.email === email);
    if (c) setF((x) => ({ ...x, name: c.name, email: c.email, phone: c.phone, address: c.address, city: c.city, postalCode: c.postalCode, locale: c.locale }));
    setCheck(null);
  }

  /* La langue choisie ici est celle de tout ce que le client recevra pendant
     les douze mois : confirmation, rappels, textos. */
  const input = { ...f, notes: f.notes || undefined };

  async function verify() {
    setBusy(true); setErr(null);
    const d = await act({ action: "check", input });
    setBusy(false);
    if (!d.ok) { setErr(errorText(d)); return; }
    setCheck(d as unknown as { free: boolean; starts: string[]; conflicts: Conflict[] });
  }

  async function create() {
    setBusy(true); setErr(null);
    const d = await act({ action: "create", input });
    setBusy(false);
    if (!d.ok) {
      if (d.error === "conflicts") setCheck({ free: false, starts: [], conflicts: d.conflicts ?? [] });
      setErr(errorText(d));
      return;
    }
    onDone();
  }

  const ready = f.name.trim().length >= 2 && /\S+@\S+\.\S+/.test(f.email) && f.phone.trim().length >= 7
    && f.address.trim().length >= 4 && f.city.trim().length >= 2 && POSTAL.test(f.postalCode.trim()) && f.date && f.time;

  return (
    <div className="mt-8 border border-gold-400/60 bg-linen-50 px-5 py-6">
      <p className="font-display text-xl text-ink-800">Nouvel abonnement</p>
      <p className="mt-1 text-[0.8rem] font-light text-ink-500">
        Pour un client que vous servez déjà. La date et l&apos;heure sont celles de la prochaine visite, à l&apos;heure de Montréal ; les suivantes en découlent.
      </p>

      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <label className="sm:col-span-2">
          <span className="label">Client existant</span>
          <select className="field" defaultValue="" onChange={(e) => pick(e.target.value)}>
            <option value="">— Saisir à la main —</option>
            {clients.map((c) => <option key={c.email} value={c.email}>{c.name} · {c.email}</option>)}
          </select>
        </label>
        <Input label="Nom" value={f.name} onChange={(v) => set("name", v)} />
        <Input label="Courriel" value={f.email} onChange={(v) => set("email", v)} type="email" />
        <Input label="Téléphone" value={f.phone} onChange={(v) => set("phone", v)} />
        <Input label="Ville" value={f.city} onChange={(v) => set("city", v)} />
        <Input label="Adresse" value={f.address} onChange={(v) => set("address", v)} />
        <Input label="Code postal" value={f.postalCode} onChange={(v) => set("postalCode", v.toUpperCase())} />
        <label>
          <span className="label">Langue des messages</span>
          <select className="field" value={f.locale} onChange={(e) => set("locale", e.target.value === "en" ? "en" : "fr")}>
            <option value="fr">Français</option>
            <option value="en">English</option>
          </select>
        </label>
        <label>
          <span className="label">Formule</span>
          <select className="field" value={f.planKey} onChange={(e) => { set("planKey", e.target.value); set("startDone", 0); }}>
            {plans.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}
          </select>
        </label>
        <div className="grid grid-cols-2 gap-3">
          <Input label="Prochaine visite" value={f.date} onChange={(v) => set("date", v)} type="date" />
          <Input label="Heure" value={f.time} onChange={(v) => set("time", v)} type="time" />
        </div>
        <label>
          <span className="label">Cycle en cours</span>
          <input type="number" min={1} max={12} value={f.startCycle} className="field"
            onChange={(e) => set("startCycle", Math.max(1, Math.min(12, Number(e.target.value) || 1)))} />
        </label>
        <label>
          <span className="label">Visites déjà faites dans ce cycle</span>
          <input type="number" min={0} max={(plan?.visits ?? 1) - 1} value={f.startDone} className="field"
            onChange={(e) => set("startDone", Math.max(0, Math.min((plan?.visits ?? 1) - 1, Number(e.target.value) || 0)))} />
        </label>
        <label className="flex items-center gap-3 sm:col-span-2">
          <input type="checkbox" checked={f.paidCurrent} onChange={(e) => set("paidCurrent", e.target.checked)}
            className="h-4 w-4 accent-[var(--color-gold-500)]" />
          <span className="text-[0.85rem] text-ink-600">Le cycle en cours est déjà payé</span>
        </label>
        <div className="sm:col-span-2">
          {/* Pas par `set` : la case ne touche pas aux dates déjà vérifiées. */}
          <NotifyBox checked={f.notify} onChange={(v) => setF((x) => ({ ...x, notify: v }))}
            hint={f.notify ? "Le client reçoit la confirmation de son abonnement, par courriel et par texto." : notifyHint(false)} />
        </div>
        <label className="sm:col-span-2">
          <span className="label">Précisions</span>
          <textarea rows={2} value={f.notes} onChange={(e) => set("notes", e.target.value)} className="field resize-none" />
        </label>
      </div>

      {check && check.free && (
        <p className="mt-4 text-[0.85rem] text-gold-700">
          {check.starts.length === 1
            ? `La date est libre : le ${when(check.starts[0], false)}.`
            : `Les ${check.starts.length} dates sont libres, du ${when(check.starts[0], false)} au ${when(check.starts[check.starts.length - 1], false)}.`}
        </p>
      )}
      {check && !check.free && (
        <div className="mt-4 border-l-2 border-[#B4453C]/60 pl-4">
          <p className="text-[0.85rem] text-ink-700">Ces dates sont prises ou hors de l&apos;horaire :</p>
          <ul className="mt-1 text-[0.8rem] text-ink-600">
            {check.conflicts.map((c) => <li key={c.startsAt}>{when(c.startsAt)} — {REASONS[c.reason] ?? c.reason}</li>)}
          </ul>
        </div>
      )}
      {err && <p role="alert" className="mt-4 text-[0.85rem] text-[#8E332C]">{err}</p>}

      <div className="mt-5 flex flex-wrap gap-3">
        <button type="button" disabled={!ready || busy} onClick={verify} className="btn btn-ghost !py-3 !px-6 !text-[10px]">
          Vérifier les dates
        </button>
        <button type="button" disabled={!ready || busy || !check?.free} onClick={create} className="btn !py-3 !px-6 !text-[10px]">
          {busy ? "…" : "Créer l'abonnement"}
        </button>
      </div>
    </div>
  );
}

/**
 * « Avertir le client » (27 novembre 2026) : cochée, le geste écrit au
 * client comme avant ; décochée, rien ne lui part, et l'artisan reçoit un
 * avis. La ligne dessous dit ce qui partira.
 */
function NotifyBox({ checked, onChange, hint }: { checked: boolean; onChange: (v: boolean) => void; hint: string }) {
  return (
    <span className="block basis-full">
      <label className="mt-1 flex items-center gap-2.5 text-[0.82rem] text-ink-700">
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="h-4 w-4 accent-[#866836]" />
        Avertir le client
      </label>
      <span className="mt-0.5 block text-[0.74rem] text-ink-400">{hint}</span>
    </span>
  );
}

function Input({ label, value, onChange, type = "text" }: { label: string; value: string; onChange: (v: string) => void; type?: string }) {
  return (
    <label>
      <span className="label">{label}</span>
      <input type={type} value={value} onChange={(e) => onChange(e.target.value)} className="field" />
    </label>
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
