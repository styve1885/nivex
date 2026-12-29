"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  DROPOFFS, DROPOFF_LABELS, PICKUP_STATUS_LABELS, WEEKDAYS_FR, cleanPrefix, pickupConfigProblems,
  quotePickup, slotText,
  type Dropoff, type PickupConfig, type PickupCounts, type PickupPlan, type PickupProduct, type PickupSlot, type PickupStatus,
  type PickupWindow, type PickupZone,
} from "@/lib/pickup-shared";
import { dateKey, formatMoney, toWall } from "@/lib/time";
import { InvoiceAction } from "./invoices";
import { dollarsText, parseDollars } from "./inputs";
import { notifyHint } from "./client-email";
import type { AdminInvoices } from "./types";
import { CleaningEditor, CleaningLines, TaxedTotals, cleaningDraftOf, cleaningOfDraft, cleaningPayload } from "./CleaningEditor";
import { hasCleaning, PICKUP_TO_CLEANING, pressingCounts, quoteCleaning, type Cleaning } from "@/lib/cleaning-shared";
import { ManualCleaning } from "./ManualCleaning";

/**
 * L'onglet Collectes (6 décembre 2026) : les commandes de collecte et
 * livraison, la tournée du jour (au téléphone, dans la voiture) et les
 * réglages (produits, prix, frais, zones, créneaux, délais).
 *
 * Sur chaque commande : le bordereau, les pièces réellement reçues, le
 * nombre lavées et sur cintre, les options, les défauts (texte et photos),
 * le lieu de dépôt ; le montant se recalcule. Les statuts avancent un à un,
 * de Réservée à Payée ; « Prête » prévient le client, « Livrée » envoie la
 * facture, « Payée » la marque payée, Interac ou comptant.
 */

type Pickup = {
  id: string; ref: string; status: PickupStatus; locale: "fr" | "en";
  clientName: string; clientEmail: string; clientPhone: string; address: string; postalCode: string; zone: PickupZone;
  dropoff: Dropoff; dropoffNote: string | null; wash: boolean;
  /** Le nettoyage de la commande (29 décembre 2026) ; `costCents`, le coût du nettoyeur, ne sort jamais de l'admin. */
  cleaning: Cleaning | null; hanger: boolean; perfume: boolean; starch: boolean;
  comment: string | null; partnerCode: string | null;
  prices: Pick<PickupConfig, "products" | "hangerCents" | "hangerMax" | "feeACents" | "feeBCents" | "freeFromCents">;
  estimate: PickupCounts; estimateCents: number;
  pickupStart: string; pickupEnd: string; deliveryStart: string; deliveryEnd: string;
  slipNo: string | null; actual: PickupCounts | null; washCount: number | null; hangerCount: number | null;
  defects: string | null; totalCents: number | null; invoiceAuto: boolean;
  pickedAt: string | null; readyAt: string | null; deliveredAt: string | null; paidAt: string | null;
  paymentMethod: string | null; cancelledAt: string | null; clientEmailedAt: string | null; clientEmailKind: string | null;
  createdAt: string; photos: number;
  /** Un passage d'abonnement collecte : il se gère dans l'onglet Abonnés, et se règle au mois. */
  subscriptionId: string | null; seq: number | null;
  /** D'où vient la commande ; `gclid` : arrivée par une annonce Google Ads. */
  origin?: { source: string | null; campaign: string | null; gclid: string | null };
};
type Data = { config: PickupConfig; pickups: Pickup[]; timezone: string; currency: string; photoMax: number; photoBytes: number };

const ERRORS: Record<string, string> = {
  unauthorized: "Votre session a expiré : reconnectez-vous.",
  not_found: "Introuvable : rechargez la page.",
  cancelled: "Cette collecte est annulée.",
  invalid_slot: "Ce créneau ne se lit pas : la fin doit suivre le début.",
  invalid_config: "Les réglages se contredisent.",
  too_many_photos: "Le nombre de photos de cette commande est atteint.",
  photo_too_big: "La photo reste trop lourde, même réduite.",
  bad_photo: "Ce fichier n'est pas une photo (JPEG, PNG ou WebP).",
  invalid: "Un champ est mal rempli.",
};
const errorOf = (status: number, d: Record<string, unknown> | null) =>
  status === 401 ? ERRORS.unauthorized : ERRORS[String(d?.error ?? "")]
    ?? (d?.detail ? String(d.detail) : "Le geste n'a pas abouti. Réessayez.");

async function post(body: unknown): Promise<{ status: number; d: Record<string, unknown> | null }> {
  try {
    const res = await fetch("/api/admin/pickups", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return { status: res.status, d: await res.json().catch(() => null) };
  } catch {
    return { status: 0, d: null };
  }
}

const NEXT: Partial<Record<PickupStatus, { to: PickupStatus; label: string }>> = {
  booked: { to: "picked", label: "Marquer ramassée" },
  picked: { to: "processing", label: "En traitement" },
  processing: { to: "ready", label: "Marquer prête" },
  ready: { to: "delivered", label: "Marquer livrée" },
  delivered: { to: "paid", label: "Marquer payée" },
};
const EMAIL_KINDS: Record<string, string> = {
  confirmation: "Confirmation", reminder: "Rappel de la veille", ready: "Avis « Prête »", update: "Nouvelle livraison", cancelled: "Annulation",
};
const METHODS = [["interac", "Interac"], ["cash", "Comptant"], ["card", "Carte"], ["other", "Autre"]] as const;

const hm = (iso: string, tz: string) => {
  const w = toWall(new Date(iso), tz);
  return `${String(w.hour).padStart(2, "0")}:${String(w.minute).padStart(2, "0")}`;
};
const leg = (start: string, end: string, tz: string): PickupSlot => ({ date: dateKey(new Date(start), tz), start: hm(start, tz), end: hm(end, tz) });
const money = (c: number, currency = "CAD") => formatMoney(c, currency, "fr");
const btn = "border px-3 py-2 text-[10px] uppercase tracking-[0.14em] transition-colors disabled:opacity-40";
const btnGold = `${btn} border-gold-500 text-gold-700 hover:bg-gold-300/10`;
const btnInk = `${btn} border-ink-800 bg-ink-800 text-linen-50 hover:bg-ink-700`;
const field = "mt-1 w-full border border-gold-300/70 bg-linen-50 px-3 py-2 text-[0.9rem] text-ink-800 focus:border-gold-500 focus:outline-none";

/* Le même calcul que le serveur (`pickupQuote`, `pickupTotals`) : le
   repassage sur les pièces qui comptent, le nettoyage à part, qui compte pour
   le seuil de gratuité et porte seul la TPS et la TVQ. */
function quoteOf(p: Pickup) {
  return quotePickup(pressingCounts(p), p.prices.products, {
    wash: p.wash, hanger: p.hanger, zone: p.zone,
    washCount: p.actual ? p.washCount : null, hangerCount: p.actual ? p.hangerCount : null,
    extraCents: hasCleaning(p.cleaning) ? quoteCleaning(p.cleaning).subtotalCents : 0,
  }, p.prices, "fr");
}
function totalsOf(p: Pickup) {
  const q = quoteOf(p);
  const c = hasCleaning(p.cleaning) ? quoteCleaning(p.cleaning) : null;
  const subtotalCents = q.totalCents + (c?.subtotalCents ?? 0);
  return { q, c, subtotalCents, gstCents: c?.gstCents ?? 0, qstCents: c?.qstCents ?? 0, totalCents: subtotalCents + (c?.gstCents ?? 0) + (c?.qstCents ?? 0) };
}

function StatusChip({ status }: { status: PickupStatus }) {
  const cls = status === "paid" ? "border-gold-500 bg-gold-300/15 text-gold-700"
    : status === "cancelled" ? "border-ink-300 text-ink-400 line-through"
      : status === "ready" ? "border-ink-800 bg-ink-800 text-linen-50"
        : "border-ink-800 text-ink-800";
  return <span className={`inline-block border px-2 py-0.5 text-[9px] uppercase tracking-[0.14em] ${cls}`}>{PICKUP_STATUS_LABELS[status]}</span>;
}

async function fetchPickups(): Promise<Data | null> {
  try {
    const res = await fetch("/api/admin/pickups", { cache: "no-store" });
    const d = await res.json();
    return d?.ok ? d : null;
  } catch {
    return null;
  }
}

export function PickupsPanel({ invoices }: { invoices: AdminInvoices }) {
  const [data, setData] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);
  const [view, setView] = useState<"orders" | "round" | "cleaning" | "settings">("orders");

  const load = useCallback(() => {
    fetchPickups().then((d) => {
      if (d) { setData(d); setFailed(false); } else setFailed(true);
    });
  }, []);
  useEffect(() => {
    let alive = true;
    fetchPickups().then((d) => {
      if (!alive) return;
      if (d) setData(d); else setFailed(true);
    });
    return () => { alive = false; };
  }, []);

  if (failed && !data) {
    return <p role="alert" className="text-[0.9rem] text-[#8E332C]">Les collectes n&apos;ont pas pu se charger. Rechargez la page.</p>;
  }
  if (!data) return <p className="text-[0.9rem] text-ink-500">Chargement des collectes…</p>;

  const views = [["orders", "Commandes"], ["round", "Tournée du jour"], ["cleaning", "Nettoyage des visites"], ["settings", "Réglages de la collecte"]] as const;
  return (
    <div>
      <div className="mb-8 flex flex-wrap gap-2">
        {views.map(([k, label]) => (
          <button key={k} type="button" onClick={() => setView(k)} aria-pressed={view === k}
            className={`${btn} ${view === k ? "border-ink-800 bg-ink-800 text-linen-50" : "border-gold-300 text-ink-600 hover:border-gold-500"}`}>
            {label}
          </button>
        ))}
      </div>
      {view === "orders" && <Orders data={data} invoices={invoices} reload={load} />}
      {view === "round" && <Round data={data} reload={load} />}
      {view === "cleaning" && <ManualCleaning currency={data.currency} timezone={data.timezone} />}
      {view === "settings" && <SettingsEditor config={data.config} onSaved={load} />}
    </div>
  );
}

/* ============================ Les commandes ============================ */

function Orders({ data, invoices, reload }: { data: Data; invoices: AdminInvoices; reload: () => void }) {
  const [showDone, setShowDone] = useState(false);
  const orders = data.pickups.filter((p) => !p.subscriptionId);
  const open = orders.filter((p) => p.status !== "paid" && p.status !== "cancelled")
    .sort((a, b) => a.pickupStart.localeCompare(b.pickupStart));
  const done = orders.filter((p) => p.status === "paid" || p.status === "cancelled");
  const byPickup = useMemo(() => {
    const m: Record<string, AdminInvoices["list"][number]> = {};
    for (const i of invoices.list) if (i.pickupId && i.status !== "cancelled") m[i.pickupId] = i;
    return m;
  }, [invoices]);
  return (
    <div className="space-y-4">
      <p className="text-[0.85rem] text-ink-500">
        {open.length === 0 ? "Aucune collecte en cours." : `${open.length} collecte${open.length > 1 ? "s" : ""} en cours.`}
        {" "}Les passages des abonnements collecte se gèrent dans l&apos;onglet Abonnés ; ils paraissent aussi dans la tournée du jour.
      </p>
      {open.map((p) => <Order key={p.id} p={p} data={data} invoice={byPickup[p.id]} reload={reload} />)}
      {done.length > 0 && (
        <button type="button" onClick={() => setShowDone((x) => !x)} className="text-[0.85rem] text-gold-700 underline underline-offset-4">
          {showDone ? "Masquer" : "Voir"} les collectes terminées ({done.length})
        </button>
      )}
      {showDone && done.map((p) => <Order key={p.id} p={p} data={data} invoice={byPickup[p.id]} reload={reload} />)}
    </div>
  );
}

function Order({ p, data, invoice, reload }: {
  p: Pickup; data: Data; invoice?: AdminInvoices["list"][number]; reload: () => void;
}) {
  const tz = data.timezone;
  const [open, setOpen] = useState(false);
  const tt = totalsOf(p);
  const q = tt.q;
  /* Le montant d'en-tête, taxes du nettoyage comprises. */
  const amount = (p.totalCents ?? tt.subtotalCents) + tt.gstCents + tt.qstCents;
  return (
    <article className="border border-gold-300/60 bg-linen-50">
      <button type="button" onClick={() => setOpen((x) => !x)} aria-expanded={open}
        className="flex w-full flex-wrap items-start justify-between gap-3 px-5 py-4 text-left">
        <span className="min-w-0">
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-display text-[1.2rem] text-ink-800">{p.clientName}</span>
            <StatusChip status={p.status} />
            <span className="text-[0.75rem] text-ink-500">{p.ref}{p.slipNo ? ` · bordereau ${p.slipNo}` : ""}</span>
            {p.origin?.gclid && (
              <span title="Arrivée par un clic sur une annonce Google Ads"
                className="border border-gold-300 px-2 py-0.5 text-[9px] uppercase tracking-[0.14em] text-gold-600">
                Google Ads
              </span>
            )}
          </span>
          <span className="mt-1 block text-[0.83rem] text-ink-600">
            Collecte : {slotText(leg(p.pickupStart, p.pickupEnd, tz), "fr")}
          </span>
          <span className="block text-[0.83rem] text-ink-600">
            Livraison : {slotText(leg(p.deliveryStart, p.deliveryEnd, tz), "fr")}
          </span>
        </span>
        <span className="text-right">
          <span className="block font-display text-[1.2rem] text-ink-800">{money(amount, data.currency)}</span>
          <span className="block text-[0.72rem] text-ink-500">
            {p.actual ? "pièces reçues" : "estimation"} · {q.pieces + (tt.c?.pieces ?? 0)} pièce{q.pieces + (tt.c?.pieces ?? 0) > 1 ? "s" : ""}{tt.c ? " dont nettoyage" : ""} · zone {p.zone}
          </span>
        </span>
      </button>
      {open && <OrderDetails p={p} data={data} invoice={invoice} reload={reload} />}
    </article>
  );
}

function OrderDetails({ p, data, invoice, reload }: {
  p: Pickup; data: Data; invoice?: AdminInvoices["list"][number]; reload: () => void;
}) {
  const tz = data.timezone;
  const products = p.prices.products.filter((x) => x.active || (p.estimate[x.key] ?? 0) > 0 || (p.actual?.[x.key] ?? 0) > 0);
  const [counts, setCounts] = useState<Record<string, string>>(() =>
    Object.fromEntries(products.map((x) => [x.key, String(pressingCounts(p)[x.key] ?? 0)])));
  const [cleaningDraft, setCleaningDraft] = useState(() => cleaningDraftOf(p.cleaning));
  /* L'ancien lavage à la pièce (avant le 29 décembre 2026) : seules les commandes d'avant l'ont encore. */
  const legacyWash = p.prices.products.some((x) => x.washCents > 0);
  const [slip, setSlip] = useState(p.slipNo ?? "");
  const [washCount, setWashCount] = useState(p.washCount == null ? "" : String(p.washCount));
  const [hangerCount, setHangerCount] = useState(p.hangerCount == null ? "" : String(p.hangerCount));
  const [opts, setOpts] = useState({ wash: p.wash, hanger: p.hanger, perfume: p.perfume, starch: p.starch, invoiceAuto: p.invoiceAuto });
  const [dropoff, setDropoff] = useState<Dropoff>(p.dropoff);
  const [dropoffNote, setDropoffNote] = useState(p.dropoffNote ?? "");
  const [defects, setDefects] = useState(p.defects ?? "");
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  /* Payée ou annulée : la commande se lit, elle ne se modifie plus. */
  const live = p.status !== "cancelled" && p.status !== "paid";

  const draft: Pickup = {
    ...p, ...opts,
    actual: Object.fromEntries(Object.entries(counts).map(([k, v]) => [k, Math.max(0, Math.round(Number(v) || 0))])),
    washCount: washCount === "" ? null : Number(washCount), hangerCount: hangerCount === "" ? null : Number(hangerCount),
    cleaning: cleaningOfDraft(cleaningDraft, p.cleaning),
  };
  const dt = totalsOf(draft);
  const dq = dt.q;

  async function act(name: string, body: unknown, ok: (d: Record<string, unknown>) => string) {
    setBusy(name);
    setMsg(null);
    const r = await post(body);
    setBusy(null);
    if (r.status === 200 && r.d?.ok) { setMsg({ ok: true, text: ok(r.d) }); reload(); }
    else setMsg({ ok: false, text: errorOf(r.status, r.d) });
  }

  const save = () => act("save", {
    action: "details",
    details: {
      id: p.id, slipNo: slip.trim() || null, actual: draft.actual,
      washCount: washCount === "" ? null : Math.max(0, Math.round(Number(washCount) || 0)),
      hangerCount: hangerCount === "" ? null : Math.max(0, Math.round(Number(hangerCount) || 0)),
      defects: defects.trim() || null, dropoff, dropoffNote: dropoffNote.trim() || null, ...opts,
      cleaning: cleaningPayload(cleaningDraft),
    },
  }, () => "Enregistré. Le montant est recalculé.");

  return (
    <div className="space-y-7 border-t border-gold-300/50 px-5 py-6">
      {/* — Le client — */}
      <dl className="grid gap-x-6 gap-y-2 text-[0.88rem] sm:grid-cols-2">
        <Info k="Téléphone"><a className="text-gold-700 underline" href={`tel:${p.clientPhone}`}>{p.clientPhone}</a></Info>
        <Info k="Courriel">{p.clientEmail}</Info>
        <Info k="Adresse">{p.address}, {p.postalCode} · zone {p.zone}</Info>
        <Info k="Langue">{p.locale === "en" ? "anglais" : "français"}</Info>
        {p.partnerCode && <Info k="Code partenaire">{p.partnerCode}</Info>}
        {p.origin?.gclid && <Info k="Google Ads">Clic sur une annonce (gclid)</Info>}
        {(p.origin?.source || p.origin?.campaign) && (
          <Info k="Source">{[p.origin.source, p.origin.campaign].filter(Boolean).join(" · ")}</Info>
        )}
        {p.comment && <Info k="Commentaire du client">{p.comment}</Info>}
        <Info k="Dernier courriel au client">
          {p.clientEmailedAt
            ? `${EMAIL_KINDS[p.clientEmailKind ?? ""] ?? "Courriel"}, ${new Date(p.clientEmailedAt).toLocaleString("fr-CA", { timeZone: tz, dateStyle: "long", timeStyle: "short" })}`
            : "aucun"}
        </Info>
        <Info k="Estimation du client">{money(p.estimateCents, data.currency)}</Info>
      </dl>

      {/* — Le bordereau et les pièces reçues — */}
      <section>
        <h3 className="text-[10px] uppercase tracking-[0.22em] text-gold-600">Bordereau et pièces reçues</h3>
        <div className="mt-3 grid gap-4 sm:grid-cols-3">
          <label className="block text-[0.82rem] text-ink-600">N° de bordereau
            <input className={field} value={slip} onChange={(e) => setSlip(e.target.value)} maxLength={40} disabled={!live} />
          </label>
          {legacyWash && (
            <label className="block text-[0.82rem] text-ink-600">Pièces lavées {opts.wash ? "" : "(sans lavage)"}
              <input className={field} inputMode="numeric" value={washCount} placeholder={opts.wash ? "toutes" : "0"}
                onChange={(e) => setWashCount(e.target.value.replace(/\D/g, ""))} disabled={!live || !opts.wash} />
            </label>
          )}
          <label className="block text-[0.82rem] text-ink-600">Pièces sur cintre {opts.hanger ? `(au plus ${p.prices.hangerMax})` : "(pliées)"}
            <input className={field} inputMode="numeric" value={hangerCount} placeholder={opts.hanger ? "le plafond" : "0"}
              onChange={(e) => setHangerCount(e.target.value.replace(/\D/g, ""))} disabled={!live || !opts.hanger} />
          </label>
        </div>
        {p.cleaning && p.wash && (
          <p className="mt-3 text-[0.8rem] text-ink-500">
            Réservée avec nettoyage : les pièces qui ont leur prix dans la grille du nettoyage sont passées dans la section Nettoyage ; ne les recomptez pas ici.
          </p>
        )}
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {products.map((x) => (
            <label key={x.key} className="block text-[0.82rem] text-ink-600">
              {x.fr} <span className="text-ink-400">({money(x.priceCents)} · {p.wash && p.cleaning && PICKUP_TO_CLEANING[x.key] ? `estimé ${p.estimate[x.key] ?? 0}, au nettoyage` : `estimé ${p.estimate[x.key] ?? 0}`})</span>
              <input className={field} inputMode="numeric" value={counts[x.key] ?? "0"} disabled={!live}
                onChange={(e) => setCounts((o) => ({ ...o, [x.key]: e.target.value.replace(/\D/g, "") }))} />
            </label>
          ))}
        </div>
      </section>

      {/* — Les options et le dépôt — */}
      <section className="grid gap-6 lg:grid-cols-2">
        <div>
          <h3 className="text-[10px] uppercase tracking-[0.22em] text-gold-600">Options</h3>
          <div className="mt-3 space-y-2 text-[0.88rem] text-ink-800">
            {([["wash", legacyWash ? "Lavage" : "Avec nettoyage (livraison en 3 à 4 jours ouvrables)"], ["hanger", "Sur cintre, sous housse"], ["perfume", "Parfum"], ["starch", "Col légèrement amidonné"],
              ["invoiceAuto", "Envoyer la facture à la livraison"]] as const).map(([k, label]) => (
              <label key={k} className="flex items-center gap-2">
                <input type="checkbox" checked={opts[k]} disabled={!live} onChange={(e) => setOpts((o) => ({ ...o, [k]: e.target.checked }))} />
                {label}
              </label>
            ))}
          </div>
        </div>
        <div>
          <h3 className="text-[10px] uppercase tracking-[0.22em] text-gold-600">Lieu de dépôt</h3>
          <select className={`${field} mt-3`} value={dropoff} disabled={!live} onChange={(e) => setDropoff(e.target.value as Dropoff)}>
            {DROPOFFS.map((d) => <option key={d} value={d}>{DROPOFF_LABELS.fr[d]}</option>)}
          </select>
          <input className={`${field} mt-2`} value={dropoffNote} maxLength={200} placeholder="Précision (code, concierge…)"
            disabled={!live} onChange={(e) => setDropoffNote(e.target.value)} />
        </div>
      </section>

      {/* — Les défauts — */}
      <section>
        <h3 className="text-[10px] uppercase tracking-[0.22em] text-gold-600">Défauts constatés</h3>
        <textarea className={`${field} mt-3`} rows={3} value={defects} maxLength={3000} disabled={!live}
          placeholder="Tache au col de la chemise bleue, bouton manquant…" onChange={(e) => setDefects(e.target.value)} />
        <Photos pickupId={p.id} count={p.photos} max={data.photoMax} maxBytes={data.photoBytes} disabled={!live} onChange={reload} />
      </section>

      {/* — Le nettoyage (29 décembre 2026) — */}
      <section>
        <h3 className="text-[10px] uppercase tracking-[0.22em] text-gold-600">Nettoyage</h3>
        <p className="mt-2 text-[0.8rem] text-ink-500">Les pièces confiées au nettoyeur, au prix de la grille, avant taxes. La TPS et la TVQ s&apos;appliquent au nettoyage seulement.</p>
        <div className="mt-3">
          <CleaningEditor draft={cleaningDraft} onChange={setCleaningDraft} previous={p.cleaning} disabled={!live} currency={data.currency} />
        </div>
      </section>

      {/* — Le montant — */}
      <section className="border border-gold-300/60 bg-linen-100 px-4 py-4">
        <h3 className="text-[10px] uppercase tracking-[0.22em] text-gold-600">Montant {p.actual ? "" : "(sur l'estimation tant que les pièces ne sont pas enregistrées)"}</h3>
        <dl className="mt-3 space-y-1 text-[0.88rem]">
          {dq.lines.map((l) => (
            <div key={l.key} className="flex justify-between gap-3">
              <dt className="text-ink-700">{l.label}{l.kind !== "fee" ? ` × ${l.qty}` : ""}</dt>
              <dd className="text-ink-800">{money(l.amountCents, data.currency)}</dd>
            </div>
          ))}
          <CleaningLines c={draft.cleaning} currency={data.currency} />
          {dq.feeCents === 0 && dq.subtotalCents + (dt.c?.subtotalCents ?? 0) >= p.prices.freeFromCents && (
            <div className="flex justify-between gap-3 text-ink-500"><dt>Collecte et livraison</dt><dd>offertes</dd></div>
          )}
          <TaxedTotals subtotalCents={dt.subtotalCents} gstCents={dt.gstCents} qstCents={dt.qstCents} cleaning={draft.cleaning} currency={data.currency} />
        </dl>
        {live && (
          <button type="button" onClick={save} disabled={busy !== null} className={`${btnInk} mt-4`}>
            {busy === "save" ? "Enregistrement…" : "Enregistrer le bordereau"}
          </button>
        )}
      </section>

      {/* — Les gestes — */}
      {live && <Gestures p={p} tz={tz} busy={busy} act={act} />}

      <section className="flex flex-wrap items-center gap-3">
        <InvoiceAction source={{ kind: "pickup", pickupId: p.id }} invoice={invoice} />
        <button type="button" disabled={busy !== null} className={btnGold}
          onClick={() => act("resend", { action: "resend", id: p.id }, (d) => (d.email ? "Le courriel est parti." : "Le courriel n'est pas parti : vérifiez Google dans l'onglet Connexion."))}>
          {busy === "resend" ? "Envoi…" : "Envoyer la confirmation au client"}
        </button>
      </section>

      {msg && <p role={msg.ok ? "status" : "alert"} className={`text-[0.85rem] ${msg.ok ? "text-gold-700" : "text-[#8E332C]"}`}>{msg.text}</p>}
    </div>
  );
}

function Info({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-[10px] uppercase tracking-[0.18em] text-ink-400">{k}</dt>
      <dd className="text-ink-800">{children}</dd>
    </div>
  );
}

function Gestures({ p, tz, busy, act }: {
  p: Pickup; tz: string; busy: string | null;
  act: (name: string, body: unknown, ok: (d: Record<string, unknown>) => string) => Promise<void>;
}) {
  const next = NEXT[p.status];
  const [notifyReady, setNotifyReady] = useState(true);
  const [method, setMethod] = useState<(typeof METHODS)[number][0]>("interac");
  const [receipt, setReceipt] = useState(true);
  const d = leg(p.deliveryStart, p.deliveryEnd, tz);
  const [slot, setSlot] = useState(d);
  const [notifyMove, setNotifyMove] = useState(false);
  const [notifyCancel, setNotifyCancel] = useState(true);
  const [confirmCancel, setConfirmCancel] = useState(false);

  const said = (r: Record<string, unknown>) => {
    const n = r.notified as { email: boolean; sms: boolean } | null;
    const inv = r.invoice as { sent: boolean; number: string | null; error?: string } | null;
    const parts = [] as string[];
    if (n) parts.push(n.email || n.sms ? `Client prévenu (${[n.email && "courriel", n.sms && "texto"].filter(Boolean).join(" et ")}).` : "Le client n'a pas pu être prévenu.");
    if (inv) parts.push(inv.sent ? `Facture ${inv.number ?? ""} envoyée.` : inv.number ? `Facture ${inv.number}.` : `La facture n'est pas partie${inv.error ? ` (${inv.error})` : ""}.`);
    return parts.join(" ") || "C'est fait.";
  };

  return (
    <section className="space-y-5">
      {next && (
        <div className="flex flex-wrap items-center gap-4">
          <button type="button" disabled={busy !== null} className={btnInk}
            onClick={() => act("status", {
              action: "status",
              status: { id: p.id, status: next.to, ...(next.to === "ready" ? { notify: notifyReady } : {}), ...(next.to === "paid" ? { method, receipt } : {}) },
            }, (r) => `${PICKUP_STATUS_LABELS[next.to]}. ${said(r)}`)}>
            {busy === "status" ? "…" : next.label}
          </button>
          {next.to === "ready" && (
            <label className="flex items-center gap-2 text-[0.85rem] text-ink-700">
              <input type="checkbox" checked={notifyReady} onChange={(e) => setNotifyReady(e.target.checked)} /> Avertir le client
            </label>
          )}
          {next.to === "delivered" && (
            <span className="text-[0.8rem] text-ink-500">{p.invoiceAuto ? "La facture part au client à la livraison." : "La facture ne part pas d'elle-même."}</span>
          )}
          {next.to === "paid" && (
            <>
              <select className="border border-gold-300/70 bg-linen-50 px-2 py-2 text-[0.85rem]" value={method} onChange={(e) => setMethod(e.target.value as typeof method)}>
                {METHODS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
              <label className="flex items-center gap-2 text-[0.85rem] text-ink-700">
                <input type="checkbox" checked={receipt} onChange={(e) => setReceipt(e.target.checked)} /> Envoyer la confirmation de paiement au client
              </label>
            </>
          )}
        </div>
      )}
      {next?.to === "ready" && <p className="-mt-3 text-[0.78rem] text-ink-500">{notifyHint(notifyReady)}</p>}

      {/* Déplacer la livraison, tant qu'elle n'a pas eu lieu. */}
      {(["booked", "picked", "processing", "ready"] as PickupStatus[]).includes(p.status) && (
        <div className="border-t border-gold-300/40 pt-4">
          <p className="text-[10px] uppercase tracking-[0.22em] text-gold-600">Déplacer la livraison</p>
          <div className="mt-2 flex flex-wrap items-end gap-3">
            <input type="date" className="border border-gold-300/70 bg-linen-50 px-2 py-2 text-[0.85rem]" value={slot.date}
              onChange={(e) => setSlot((s) => ({ ...s, date: e.target.value }))} aria-label="Date de livraison" />
            <input type="time" className="border border-gold-300/70 bg-linen-50 px-2 py-2 text-[0.85rem]" value={slot.start}
              onChange={(e) => setSlot((s) => ({ ...s, start: e.target.value }))} aria-label="Début" />
            <input type="time" className="border border-gold-300/70 bg-linen-50 px-2 py-2 text-[0.85rem]" value={slot.end}
              onChange={(e) => setSlot((s) => ({ ...s, end: e.target.value }))} aria-label="Fin" />
            <label className="flex items-center gap-2 text-[0.85rem] text-ink-700">
              <input type="checkbox" checked={notifyMove} onChange={(e) => setNotifyMove(e.target.checked)} /> Avertir le client
            </label>
            <button type="button" className={btnGold} disabled={busy !== null || (slot.date === d.date && slot.start === d.start && slot.end === d.end)}
              onClick={() => act("move", { action: "delivery", delivery: { id: p.id, slot, notify: notifyMove } }, (r) => `Livraison déplacée. ${said(r)}`)}>
              {busy === "move" ? "…" : "Déplacer"}
            </button>
          </div>
          <p className="mt-1 text-[0.78rem] text-ink-500">{notifyHint(notifyMove)}</p>
        </div>
      )}

      {/* Annuler, avant la livraison. */}
      {(["booked", "picked", "processing", "ready"] as PickupStatus[]).includes(p.status) && (
        <div className="border-t border-gold-300/40 pt-4">
          {!confirmCancel ? (
            <button type="button" className="text-[0.82rem] text-[#8E332C] underline underline-offset-4" onClick={() => setConfirmCancel(true)}>
              Annuler la collecte
            </button>
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-[0.85rem] text-ink-700">
                <input type="checkbox" checked={notifyCancel} onChange={(e) => setNotifyCancel(e.target.checked)} /> Avertir le client
              </label>
              <button type="button" className={`${btn} border-[#8E332C] text-[#8E332C]`} disabled={busy !== null}
                onClick={() => act("cancel", { action: "cancel", cancel: { id: p.id, notify: notifyCancel } }, (r) => `Collecte annulée. ${said(r)}`)}>
                {busy === "cancel" ? "…" : "Confirmer l'annulation"}
              </button>
              <button type="button" className="text-[0.82rem] text-ink-500 underline" onClick={() => setConfirmCancel(false)}>Garder</button>
              <p className="w-full text-[0.78rem] text-ink-500">{notifyHint(notifyCancel)}</p>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

/* ============================ Les photos ============================ */

/** Réduit une photo dans le navigateur : 1600 px au plus, JPEG, sous le plafond de la base. */
async function shrink(file: File, maxBytes: number): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, ko) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = ko;
      i.src = url;
    });
    for (const [side, quality] of [[1600, 0.82], [1400, 0.72], [1100, 0.65], [900, 0.6]] as const) {
      const scale = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.naturalWidth * scale);
      canvas.height = Math.round(img.naturalHeight * scale);
      canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/jpeg", quality));
      if (blob && blob.size <= maxBytes) return blob;
    }
    throw new Error("too_big");
  } finally {
    URL.revokeObjectURL(url);
  }
}

function Photos({ pickupId, count, max, maxBytes, disabled, onChange }: {
  pickupId: string; count: number; max: number; maxBytes: number; disabled: boolean; onChange: () => void;
}) {
  const [ids, setIds] = useState<string[] | null>(count === 0 ? [] : null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [zoom, setZoom] = useState<string | null>(null);

  const fetchIds = useCallback(async (): Promise<string[]> => {
    const r = await fetch(`/api/admin/pickups/photos?pickup=${pickupId}`, { cache: "no-store" }).then((x) => x.json()).catch(() => null);
    return r?.ok ? r.photos : [];
  }, [pickupId]);
  const list = useCallback(async () => { setIds(await fetchIds()); }, [fetchIds]);
  useEffect(() => {
    if (count === 0) return;
    let alive = true;
    fetchIds().then((x) => { if (alive) setIds(x); });
    return () => { alive = false; };
  }, [count, fetchIds]);

  async function add(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true);
    setError(null);
    for (const f of Array.from(files)) {
      try {
        const blob = await shrink(f, maxBytes);
        const form = new FormData();
        form.set("pickup", pickupId);
        form.set("photo", blob, "photo.jpg");
        const res = await fetch("/api/admin/pickups/photos", { method: "POST", body: form });
        const d = await res.json().catch(() => null);
        if (!d?.ok) { setError(errorOf(res.status, d)); break; }
      } catch {
        setError(ERRORS.photo_too_big);
        break;
      }
    }
    setBusy(false);
    await list();
    onChange();
  }

  async function remove(id: string) {
    setBusy(true);
    await fetch(`/api/admin/pickups/photos?id=${id}`, { method: "DELETE" }).catch(() => null);
    setBusy(false);
    await list();
    onChange();
  }

  return (
    <div className="mt-4">
      <div className="flex flex-wrap gap-3">
        {(ids ?? []).map((id) => (
          <div key={id} className="relative">
            <button type="button" onClick={() => setZoom(id)} className="block border border-gold-300/60">
              {/* eslint-disable-next-line @next/next/no-img-element -- une photo privée, servie par l'admin */}
              <img src={`/api/admin/pickups/photos?id=${id}`} alt="Défaut photographié" className="h-24 w-24 object-cover" />
            </button>
            {!disabled && (
              <button type="button" onClick={() => remove(id)} disabled={busy} aria-label="Supprimer la photo"
                className="absolute -right-2 -top-2 h-6 w-6 rounded-full border border-gold-400 bg-linen-50 text-[0.8rem] text-ink-700">×</button>
            )}
          </div>
        ))}
      </div>
      {!disabled && (ids?.length ?? 0) < max && (
        <label className={`${btnGold} mt-3 inline-block cursor-pointer`}>
          {busy ? "Envoi…" : "Ajouter des photos"}
          <input type="file" accept="image/*" capture="environment" multiple className="sr-only" disabled={busy}
            onChange={(e) => { add(e.target.files); e.target.value = ""; }} />
        </label>
      )}
      <p className="mt-1 text-[0.75rem] text-ink-500">{max} photos au plus, effacées 90 jours après la livraison.</p>
      {error && <p role="alert" className="mt-1 text-[0.8rem] text-[#8E332C]">{error}</p>}
      {zoom && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-ink-900/80 p-4" onClick={() => setZoom(null)}>
          {/* eslint-disable-next-line @next/next/no-img-element -- une photo privée, servie par l'admin */}
          <img src={`/api/admin/pickups/photos?id=${zoom}`} alt="Défaut photographié" className="max-h-full max-w-full" />
        </div>
      )}
    </div>
  );
}

/* ============================ La tournée du jour ============================ */

type Stop = { kind: "pickup" | "delivery"; p: Pickup; start: string; end: string };

function Round({ data, reload }: { data: Data; reload: () => void }) {
  const tz = data.timezone;
  const [day, setDay] = useState(() => dateKey(new Date(), tz));
  const stops: Stop[] = [];
  for (const p of data.pickups) {
    if (p.status === "cancelled") continue;
    if (p.status === "booked" && dateKey(new Date(p.pickupStart), tz) === day) stops.push({ kind: "pickup", p, start: p.pickupStart, end: p.pickupEnd });
    if (!["delivered", "paid"].includes(p.status) && dateKey(new Date(p.deliveryStart), tz) === day) {
      stops.push({ kind: "delivery", p, start: p.deliveryStart, end: p.deliveryEnd });
    }
  }
  stops.sort((a, b) => a.start.localeCompare(b.start) || a.p.postalCode.localeCompare(b.p.postalCode));

  return (
    <div className="mx-auto max-w-xl">
      <label className="block text-[0.82rem] text-ink-600">Jour
        <input type="date" className={field} value={day} onChange={(e) => setDay(e.target.value || dateKey(new Date(), tz))} />
      </label>
      <p className="mt-4 text-[0.88rem] text-ink-600">
        {stops.length === 0 ? "Aucun arrêt ce jour-là." : `${stops.length} arrêt${stops.length > 1 ? "s" : ""} : ${stops.filter((s) => s.kind === "pickup").length} collecte(s), ${stops.filter((s) => s.kind === "delivery").length} livraison(s).`}
      </p>
      <ol className="mt-5 space-y-4">
        {stops.map((s, i) => <RoundStop key={`${s.kind}-${s.p.id}`} n={i + 1} s={s} tz={tz} currency={data.currency} reload={reload} />)}
      </ol>
    </div>
  );
}

function RoundStop({ n, s, tz, currency, reload }: { n: number; s: Stop; tz: string; currency: string; reload: () => void }) {
  const { p } = s;
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const tt = totalsOf(p);
  const q = tt.q;
  /* Le montant d'en-tête, taxes du nettoyage comprises. */
  const amount = (p.totalCents ?? tt.subtotalCents) + tt.gstCents + tt.qstCents;
  const maps = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${p.address}, ${p.postalCode}`)}`;
  /* Un passage d'abonné se livre au passage suivant, sans passer par « Prête ». */
  const to: PickupStatus | null = s.kind === "pickup" ? "picked"
    : p.status === "ready" || (p.subscriptionId && p.status !== "booked") ? "delivered" : null;

  async function mark() {
    if (!to) return;
    setBusy(true);
    const r = await post({ action: "status", status: { id: p.id, status: to } });
    setBusy(false);
    setMsg(r.status === 200 && r.d?.ok ? `${PICKUP_STATUS_LABELS[to]}.` : errorOf(r.status, r.d));
    if (r.status === 200) reload();
  }

  return (
    <li className="border border-gold-300/70 bg-linen-50 px-4 py-4">
      <div className="flex items-baseline justify-between gap-3">
        <span className="font-display text-[1.35rem] text-ink-800">{n}. {s.kind === "pickup" ? "Collecte" : "Livraison"}</span>
        <span className="text-[0.95rem] text-ink-800">{hm(s.start, tz).replace(":", " h ")} – {hm(s.end, tz).replace(":", " h ")}</span>
      </div>
      <p className="mt-2 text-[1.05rem] text-ink-800">{p.clientName} <StatusChip status={p.status} /></p>
      <a href={maps} target="_blank" rel="noreferrer" className="mt-1 block text-[1rem] text-gold-700 underline underline-offset-4">
        {p.address}, {p.postalCode}
      </a>
      <p className="mt-1 text-[0.95rem] text-ink-700">
        {DROPOFF_LABELS.fr[p.dropoff]}{p.dropoffNote ? ` · ${p.dropoffNote}` : ""}
      </p>
      <p className="mt-1 text-[0.9rem] text-ink-600">
        {q.pieces + (tt.c?.pieces ?? 0)} pièce{q.pieces + (tt.c?.pieces ?? 0) > 1 ? "s" : ""}{p.wash || tt.c ? " · nettoyage" : ""}{p.hanger ? " · cintre" : ""}
        {p.subscriptionId ? ` · abonnement collecte, passage ${p.seq ?? ""}` : s.kind === "delivery" ? ` · à encaisser : ${money(amount, currency)}` : ""}
        {p.slipNo ? ` · bordereau ${p.slipNo}` : ""}
      </p>
      <div className="mt-3 flex flex-wrap gap-3">
        <a href={`tel:${p.clientPhone}`} className={`${btnGold} !px-4 !py-3 !text-[11px]`}>Appeler</a>
        <a href={`sms:${p.clientPhone}`} className={`${btnGold} !px-4 !py-3 !text-[11px]`}>Texto</a>
        {to && (
          <button type="button" onClick={mark} disabled={busy} className={`${btnInk} !px-4 !py-3 !text-[11px]`}>
            {busy ? "…" : to === "picked" ? "Ramassée" : "Livrée"}
          </button>
        )}
      </div>
      {s.kind === "delivery" && p.status !== "ready" && !p.subscriptionId && (
        <p className="mt-2 text-[0.8rem] text-ink-500">Pas encore prête : passez-la à « Prête » dans Commandes avant de livrer.</p>
      )}
      {msg && <p role="status" className="mt-2 text-[0.85rem] text-gold-700">{msg}</p>}
    </li>
  );
}

/* ============================ Les réglages ============================ */

const windowsText = (ws: PickupWindow[], day: number) =>
  ws.filter((w) => w.day === day).map((w) => `${w.start}-${w.end}`).join(", ");
function parseWindows(texts: string[]): PickupWindow[] | string {
  const out: PickupWindow[] = [];
  for (let day = 0; day < 7; day++) {
    for (const part of texts[day].split(",").map((x) => x.trim()).filter(Boolean)) {
      const m = /^(\d{1,2})[:h](\d{2})\s*[-–]\s*(\d{1,2})[:h](\d{2})$/.exec(part);
      if (!m) return `${WEEKDAYS_FR[day]} : « ${part} » ne se lit pas (ex. 17:30-21:30).`;
      const start = `${m[1].padStart(2, "0")}:${m[2]}`, end = `${m[3].padStart(2, "0")}:${m[4]}`;
      if (end <= start) return `${WEEKDAYS_FR[day]} : la fin de « ${part} » doit suivre le début.`;
      out.push({ day, start, end });
    }
  }
  return out;
}

function SettingsEditor({ config, onSaved }: { config: PickupConfig; onSaved: () => void }) {
  type Row = { key: string; fr: string; en: string; price: string; wash: string; linen: boolean; active: boolean; added: boolean };
  const [rows, setRows] = useState<Row[]>(() => config.products.map((p) => ({
    key: p.key, fr: p.fr, en: p.en, price: dollarsText(p.priceCents), wash: dollarsText(p.washCents), linen: p.linen, active: p.active, added: false,
  })));
  const [money_, setMoney] = useState({
    hanger: dollarsText(config.hangerCents), feeA: dollarsText(config.feeACents), feeB: dollarsText(config.feeBCents), free: dollarsText(config.freeFromCents),
  });
  const [nums, setNums] = useState({
    hangerMax: String(config.hangerMax), washDays: String(config.washDays), readyHours: String(config.readyHours),
    noticeHours: String(config.noticeHours), horizonDays: String(config.horizonDays),
  });
  type PlanRow = { key: string; fr: string; en: string; shirts: string; sheets: string; everyWeeks: 1 | 2; month: string; active: boolean };
  const [plans, setPlans] = useState<PlanRow[]>(() => config.plans.map((p) => ({
    key: p.key, fr: p.fr, en: p.en, shirts: String(p.shirts), sheets: String(p.sheets), everyWeeks: p.everyWeeks, month: dollarsText(p.monthCents), active: p.active,
  })));
  const [planMoney, setPlanMoney] = useState({
    feeA: dollarsText(config.planFeeACents), feeB: dollarsText(config.planFeeBCents), pants: dollarsText(config.planPantsCents),
    wash: dollarsText(config.planWashCents), sheetWash: dollarsText(config.planSheetWashCents),
  });
  const [zoneA, setZoneA] = useState(config.zoneA.join(", "));
  const [zoneB, setZoneB] = useState(config.zoneB.join(", "));
  const [pickupW, setPickupW] = useState(() => [0, 1, 2, 3, 4, 5, 6].map((d) => windowsText(config.pickupWindows, d)));
  const [deliveryW, setDeliveryW] = useState(() => [0, 1, 2, 3, 4, 5, 6].map((d) => windowsText(config.deliveryWindows, d)));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  function build(): PickupConfig | string {
    const products: PickupProduct[] = [];
    for (const r of rows) {
      const price = parseDollars(r.price), wash = parseDollars(r.wash);
      if (!r.fr.trim()) return "Chaque produit a un nom en français.";
      if (price === null || wash === null) return `${r.fr} : un prix ne se lit pas.`;
      const key = r.added
        ? (r.fr.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 36).padEnd(2, "0") || "piece")
        : r.key;
      let k = key, i = 2;
      while (products.some((x) => x.key === k)) k = `${key}-${i++}`;
      products.push({ key: k, fr: r.fr.trim(), en: r.en.trim() || r.fr.trim(), priceCents: price, washCents: wash, linen: r.linen, active: r.active });
    }
    const cents = Object.fromEntries(Object.entries(money_).map(([k, v]) => [k, parseDollars(v)]));
    if (Object.values(cents).some((v) => v === null)) return "Un montant ne se lit pas.";
    const n = Object.fromEntries(Object.entries(nums).map(([k, v]) => [k, Number(v)]));
    if (Object.values(n).some((v) => !Number.isInteger(v) || v < 0)) return "Un nombre ne se lit pas.";
    const prefixes = (t: string) => t.split(/[,\s]+/).filter(Boolean);
    const badPrefix = [...prefixes(zoneA), ...prefixes(zoneB)].find((x) => !cleanPrefix(x));
    if (badPrefix) return `« ${badPrefix} » n'est pas un début de code postal (ex. J4K, H2, H3A).`;
    const planList: PickupPlan[] = [];
    for (const r of plans) {
      const month = parseDollars(r.month), shirts = Number(r.shirts), sheets = Number(r.sheets);
      if (!r.fr.trim()) return "Chaque formule a un nom en français.";
      if (month === null) return `${r.fr} : le prix par mois ne se lit pas.`;
      if (!Number.isInteger(shirts) || !Number.isInteger(sheets) || shirts < 0 || sheets < 0 || shirts + sheets === 0) return `${r.fr} : les pièces par passage ne se lisent pas.`;
      planList.push({ key: r.key, fr: r.fr.trim(), en: r.en.trim() || r.fr.trim(), shirts, sheets, everyWeeks: r.everyWeeks, monthCents: month, active: r.active });
    }
    const pc = Object.fromEntries(Object.entries(planMoney).map(([k, v]) => [k, parseDollars(v)]));
    if (Object.values(pc).some((v) => v === null)) return "Abonnements : un montant ne se lit pas.";
    const pw = parseWindows(pickupW), dw = parseWindows(deliveryW);
    if (typeof pw === "string") return `Collecte, ${pw}`;
    if (typeof dw === "string") return `Livraison, ${dw}`;
    const c: PickupConfig = {
      products, hangerCents: cents.hanger!, hangerMax: n.hangerMax, feeACents: cents.feeA!, feeBCents: cents.feeB!, freeFromCents: cents.free!,
      zoneA: prefixes(zoneA).map((x) => cleanPrefix(x)!), zoneB: prefixes(zoneB).map((x) => cleanPrefix(x)!),
      pickupWindows: pw, deliveryWindows: dw,
      washDays: n.washDays, readyHours: n.readyHours, noticeHours: n.noticeHours, horizonDays: Math.max(1, n.horizonDays),
      plans: planList, planFeeACents: pc.feeA!, planFeeBCents: pc.feeB!, planPantsCents: pc.pants!,
      planWashCents: pc.wash!, planSheetWashCents: pc.sheetWash!,
    };
    const problems = pickupConfigProblems(c);
    return problems.length ? problems.join(" ") : c;
  }

  async function save() {
    const c = build();
    if (typeof c === "string") { setMsg({ ok: false, text: c }); return; }
    setBusy(true);
    setMsg(null);
    const r = await post({ action: "settings", config: c });
    setBusy(false);
    if (r.status === 200 && r.d?.ok) { setMsg({ ok: true, text: "Enregistré. Les pages de la collecte suivent tout de suite." }); onSaved(); }
    else setMsg({ ok: false, text: errorOf(r.status, r.d) });
  }

  const cell = "border border-gold-300/70 bg-linen-50 px-2 py-1.5 text-[0.85rem] text-ink-800";
  return (
    <div className="space-y-10">
      <section>
        <h3 className="font-display text-2xl text-ink-800">Produits et prix</h3>
        <p className="mt-1 text-[0.82rem] text-ink-500">
          Les prix valent pour les nouvelles commandes ; une commande garde ceux du jour où elle a été passée. Un produit retiré du site se décoche « Actif ».
        </p>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[46rem] border-collapse text-left text-[0.85rem]">
            <thead>
              <tr className="text-[10px] uppercase tracking-[0.16em] text-gold-600">
                <th className="py-2 pr-2 font-normal">Nom</th><th className="py-2 pr-2 font-normal">En anglais</th>
                <th className="py-2 pr-2 font-normal">Prix ($)</th><th className="py-2 pr-2 font-normal">Lavage (+ $)</th>
                <th className="py-2 pr-2 font-normal">Linge plat</th><th className="py-2 pr-2 font-normal">Actif</th><th />
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => {
                const set = (o: Partial<Row>) => setRows((x) => x.map((y, j) => (j === i ? { ...y, ...o } : y)));
                return (
                  <tr key={`${r.key}-${i}`} className="border-t border-gold-300/40">
                    <td className="py-1.5 pr-2"><input className={`${cell} w-full`} value={r.fr} onChange={(e) => set({ fr: e.target.value })} /></td>
                    <td className="py-1.5 pr-2"><input className={`${cell} w-full`} value={r.en} onChange={(e) => set({ en: e.target.value })} /></td>
                    <td className="py-1.5 pr-2"><input className={`${cell} w-20`} inputMode="decimal" value={r.price} onChange={(e) => set({ price: e.target.value })} /></td>
                    <td className="py-1.5 pr-2"><input className={`${cell} w-20`} inputMode="decimal" value={r.wash} onChange={(e) => set({ wash: e.target.value })} /></td>
                    <td className="py-1.5 pr-2 text-center"><input type="checkbox" checked={r.linen} onChange={(e) => set({ linen: e.target.checked })} aria-label="Linge plat (jamais sur cintre)" /></td>
                    <td className="py-1.5 pr-2 text-center"><input type="checkbox" checked={r.active} onChange={(e) => set({ active: e.target.checked })} aria-label="Actif" /></td>
                    <td className="py-1.5">{r.added && <button type="button" className="text-[0.8rem] text-[#8E332C] underline" onClick={() => setRows((x) => x.filter((_, j) => j !== i))}>Retirer</button>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <button type="button" className={`${btnGold} mt-3`}
          onClick={() => setRows((x) => [...x, { key: "", fr: "", en: "", price: "0", wash: "0", linen: false, active: true, added: true }])}>
          Ajouter un produit
        </button>
      </section>

      <section className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        <Labeled label="Sur cintre, par pièce ($)"><input className={field} inputMode="decimal" value={money_.hanger} onChange={(e) => setMoney((o) => ({ ...o, hanger: e.target.value }))} /></Labeled>
        <Labeled label="Sur cintre, plafond par commande"><input className={field} inputMode="numeric" value={nums.hangerMax} onChange={(e) => setNums((o) => ({ ...o, hangerMax: e.target.value }))} /></Labeled>
        <Labeled label="Frais zone A ($)"><input className={field} inputMode="decimal" value={money_.feeA} onChange={(e) => setMoney((o) => ({ ...o, feeA: e.target.value }))} /></Labeled>
        <Labeled label="Frais zone B ($)"><input className={field} inputMode="decimal" value={money_.feeB} onChange={(e) => setMoney((o) => ({ ...o, feeB: e.target.value }))} /></Labeled>
        <Labeled label="Gratuites dès ($ de commande)"><input className={field} inputMode="decimal" value={money_.free} onChange={(e) => setMoney((o) => ({ ...o, free: e.target.value }))} /></Labeled>
      </section>

      <section>
        <h3 className="font-display text-2xl text-ink-800">Abonnements collecte</h3>
        <p className="mt-1 text-[0.82rem] text-ink-500">
          Un mois compte quatre semaines. Les prix valent pour les nouveaux abonnés ; un abonné garde ceux du jour où il s&apos;est abonné. Une formule retirée du site se décoche « Active ».
        </p>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[46rem] border-collapse text-left text-[0.85rem]">
            <thead>
              <tr className="text-[10px] uppercase tracking-[0.16em] text-gold-600">
                <th className="py-2 pr-2 font-normal">Nom</th><th className="py-2 pr-2 font-normal">En anglais</th>
                <th className="py-2 pr-2 font-normal">Chemises / passage</th><th className="py-2 pr-2 font-normal">Parures / passage</th>
                <th className="py-2 pr-2 font-normal">Passage</th><th className="py-2 pr-2 font-normal">Prix / mois ($)</th><th className="py-2 pr-2 font-normal">Active</th>
              </tr>
            </thead>
            <tbody>
              {plans.map((r, i) => {
                const set = (o: Partial<PlanRow>) => setPlans((x) => x.map((y, j) => (j === i ? { ...y, ...o } : y)));
                return (
                  <tr key={r.key} className="border-t border-gold-300/40">
                    <td className="py-1.5 pr-2"><input className={`${cell} w-full`} value={r.fr} onChange={(e) => set({ fr: e.target.value })} /></td>
                    <td className="py-1.5 pr-2"><input className={`${cell} w-full`} value={r.en} onChange={(e) => set({ en: e.target.value })} /></td>
                    <td className="py-1.5 pr-2"><input className={`${cell} w-16`} inputMode="numeric" value={r.shirts} onChange={(e) => set({ shirts: e.target.value })} /></td>
                    <td className="py-1.5 pr-2"><input className={`${cell} w-16`} inputMode="numeric" value={r.sheets} onChange={(e) => set({ sheets: e.target.value })} /></td>
                    <td className="py-1.5 pr-2">
                      <select className={cell} value={r.everyWeeks} onChange={(e) => set({ everyWeeks: e.target.value === "2" ? 2 : 1 })}>
                        <option value={1}>Chaque semaine</option><option value={2}>Aux deux semaines</option>
                      </select>
                    </td>
                    <td className="py-1.5 pr-2"><input className={`${cell} w-24`} inputMode="decimal" value={r.month} onChange={(e) => set({ month: e.target.value })} /></td>
                    <td className="py-1.5 pr-2 text-center"><input type="checkbox" checked={r.active} onChange={(e) => set({ active: e.target.checked })} aria-label="Active" /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="mt-5 grid gap-5 sm:grid-cols-2 lg:grid-cols-5">
          <Labeled label="Frais par passage, zone A ($)"><input className={field} inputMode="decimal" value={planMoney.feeA} onChange={(e) => setPlanMoney((o) => ({ ...o, feeA: e.target.value }))} /></Labeled>
          <Labeled label="Frais par passage, zone B ($)"><input className={field} inputMode="decimal" value={planMoney.feeB} onChange={(e) => setPlanMoney((o) => ({ ...o, feeB: e.target.value }))} /></Labeled>
          <Labeled label="Pantalon au lieu d'une chemise (+ $)"><input className={field} inputMode="decimal" value={planMoney.pants} onChange={(e) => setPlanMoney((o) => ({ ...o, pants: e.target.value }))} /></Labeled>
          <Labeled label="Lavage, par pièce (+ $)"><input className={field} inputMode="decimal" value={planMoney.wash} onChange={(e) => setPlanMoney((o) => ({ ...o, wash: e.target.value }))} /></Labeled>
          <Labeled label="Lavage, par parure (+ $)"><input className={field} inputMode="decimal" value={planMoney.sheetWash} onChange={(e) => setPlanMoney((o) => ({ ...o, sheetWash: e.target.value }))} /></Labeled>
        </div>
        <p className="mt-2 text-[0.78rem] text-ink-500">Le cintre sous housse suit le prix par pièce ci-dessus, avec le même plafond par passage.</p>
      </section>

      <section className="grid gap-5 lg:grid-cols-2">
        <Labeled label="Zone A : débuts de code postal">
          <textarea className={field} rows={4} value={zoneA} onChange={(e) => setZoneA(e.target.value)} />
        </Labeled>
        <Labeled label="Zone B : débuts de code postal">
          <textarea className={field} rows={4} value={zoneB} onChange={(e) => setZoneB(e.target.value)} />
        </Labeled>
        <p className="text-[0.78rem] text-ink-500 lg:col-span-2">
          Le début le plus long l&apos;emporte : H4 en zone B et H4G en zone A placent H4G en A. Un code hors des deux zones ne peut pas réserver en ligne.
        </p>
      </section>

      <section className="grid gap-8 lg:grid-cols-2">
        {([["Créneaux de collecte", pickupW, setPickupW], ["Créneaux de livraison", deliveryW, setDeliveryW]] as const).map(([title, ws, set]) => (
          <div key={title}>
            <h3 className="font-display text-xl text-ink-800">{title}</h3>
            <p className="mt-1 text-[0.78rem] text-ink-500">Par jour, des plages séparées par des virgules : 09:00-13:00, 17:30-21:30. Vide : aucun créneau ce jour-là.</p>
            <div className="mt-3 space-y-2">
              {[1, 2, 3, 4, 5, 6, 0].map((d) => (
                <label key={d} className="flex items-center gap-3 text-[0.85rem] text-ink-700">
                  <span className="w-20">{WEEKDAYS_FR[d]}</span>
                  <input className={field} value={ws[d]} onChange={(e) => set((x: string[]) => x.map((y, j) => (j === d ? e.target.value : y)))} />
                </label>
              ))}
            </div>
          </div>
        ))}
      </section>

      <section className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
        <Labeled label="Sans lavage : livré après (heures)"><input className={field} inputMode="numeric" value={nums.readyHours} onChange={(e) => setNums((o) => ({ ...o, readyHours: e.target.value }))} /></Labeled>
        <Labeled label="Avec lavage : livré après (jours)"><input className={field} inputMode="numeric" value={nums.washDays} onChange={(e) => setNums((o) => ({ ...o, washDays: e.target.value }))} /></Labeled>
        <Labeled label="Préavis d'une collecte (heures)"><input className={field} inputMode="numeric" value={nums.noticeHours} onChange={(e) => setNums((o) => ({ ...o, noticeHours: e.target.value }))} /></Labeled>
        <Labeled label="Réservable jusqu'à (jours)"><input className={field} inputMode="numeric" value={nums.horizonDays} onChange={(e) => setNums((o) => ({ ...o, horizonDays: e.target.value }))} /></Labeled>
      </section>

      <div className="flex flex-wrap items-center gap-4">
        <button type="button" onClick={save} disabled={busy} className={btnInk}>{busy ? "Enregistrement…" : "Enregistrer les réglages de la collecte"}</button>
        {msg && <p role={msg.ok ? "status" : "alert"} className={`text-[0.85rem] ${msg.ok ? "text-gold-700" : "text-[#8E332C]"}`}>{msg.text}</p>}
      </div>
    </div>
  );
}

function Labeled({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="block text-[0.82rem] text-ink-600">{label}{children}</label>;
}
