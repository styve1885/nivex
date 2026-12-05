"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  BONUS_STATUS_LABELS, DEFAULT_PARTNER_RATES, RATE_LABELS, bonusMoney, normalizeCode, partnerLink,
  type PartnerRates,
} from "@/lib/partners-shared";
import type { AdminPartners } from "./types";

/**
 * L'onglet Partenaires (5 décembre 2026) : les fiches des partenaires (code,
 * contact, barème, lien partenaire et son code QR), puis les primes : chaque
 * client recommandé, le service, la prime et son statut, et le bilan mensuel
 * en PDF à remettre au partenaire.
 */

type Partner = AdminPartners["partners"][number];
type Client = AdminPartners["clients"][number];

const ERRORS: Record<string, string> = {
  unauthorized: "Votre session a expiré : reconnectez-vous.",
  code_taken: "Ce code est déjà celui d'un autre partenaire.",
  has_clients: "Ce partenaire a des clients : désactivez-le plutôt.",
  bonus_paid: "La prime de ce client est versée : retirez d'abord le versement.",
  not_due: "Cette prime n'est pas encore due.",
  invalid: "Un champ est mal rempli (le code : 2 à 20 lettres ou chiffres).",
  not_found: "Introuvable : rechargez la page.",
};
const errorOf = (status: number, code?: unknown) =>
  status === 401 ? ERRORS.unauthorized : ERRORS[String(code ?? "")] ?? "Le geste n'a pas abouti. Réessayez.";

export async function partnerPost(body: unknown): Promise<{ status: number; d: Record<string, unknown> | null }> {
  try {
    const res = await fetch("/api/admin/partners", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return { status: res.status, d: await res.json().catch(() => null) };
  } catch {
    return { status: 0, d: null };
  }
}

const dateFr = (iso: string) => new Intl.DateTimeFormat("fr-CA", { timeZone: "America/Toronto", day: "numeric", month: "short", year: "numeric" })
  .format(new Date(iso));
const input = "mt-1 block w-full border border-gold-300 bg-linen-50 px-3 py-2 text-[0.9rem] normal-case tracking-normal text-ink-800";
const label = "block text-[10px] uppercase tracking-[0.16em] text-ink-400";
const small = "border px-3 py-1.5 text-[10px] uppercase tracking-[0.14em] transition-colors disabled:opacity-40";

export function PartnersPanel({ data, timezone }: { data: AdminPartners; timezone: string }) {
  const [creating, setCreating] = useState(false);
  if (data.failed) return <p className="py-16 text-center text-[0.9rem] text-[#8E332C]">Les partenaires n&apos;ont pas pu être lus. Rechargez la page.</p>;
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="max-w-xl text-[0.88rem] font-light leading-relaxed text-ink-500">
          Les partenaires qui vous recommandent des clients, sous un code. Le code ne change aucun prix : il relie le client au premier partenaire qui l&apos;a recommandé, et vaut une prime une seule fois.
        </p>
        {!creating && (
          <button type="button" onClick={() => setCreating(true)}
            className="bg-ink-800 px-5 py-2.5 text-[10px] uppercase tracking-[0.16em] text-linen-50 hover:bg-ink-700">Nouveau partenaire</button>
        )}
      </div>
      {creating && <div className="mt-6"><PartnerForm onClose={() => setCreating(false)} /></div>}
      {data.partners.length === 0 && !creating ? (
        <p className="py-12 text-center text-[0.9rem] text-ink-400">Aucun partenaire pour le moment.</p>
      ) : (
        <ul className="mt-8 space-y-4">
          {data.partners.map((p) => <PartnerCard key={p.id} p={p} origin={data.origin} clients={data.clients.filter((c) => c.partnerId === p.id)} />)}
        </ul>
      )}
      <Bonuses data={data} timezone={timezone} />
    </div>
  );
}

/* ============================ Une fiche ============================ */

function PartnerCard({ p, origin, clients }: { p: Partner; origin: string; clients: Client[] }) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const due = clients.filter((c) => c.bonus.status === "due");
  const links = { fr: partnerLink(origin, p.code, "fr"), en: partnerLink(origin, p.code, "en") };

  async function copy(which: "fr" | "en") {
    try {
      await navigator.clipboard.writeText(links[which]);
      setCopied(which);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      setCopied(null);
    }
  }

  return (
    <li className={`border border-gold-300/50 bg-linen-50 ${p.active ? "" : "opacity-70"}`}>
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open}
        className="flex w-full items-center gap-4 px-5 py-4 text-left transition-colors hover:bg-linen-100">
        <div className="min-w-0 flex-1">
          <p className="text-[1rem] text-ink-800">
            {p.name}
            <span className="ml-3 font-mono text-[0.8rem] tracking-wider text-gold-700">{p.code}</span>
            {!p.active && <span className="ml-3 text-[10px] uppercase tracking-[0.14em] text-ink-400">inactif</span>}
          </p>
          <p className="mt-0.5 text-[0.82rem] text-ink-500">
            {clients.length} client{clients.length > 1 ? "s" : ""} recommandé{clients.length > 1 ? "s" : ""}
            {due.length > 0 && <> · {bonusMoney(due.reduce((s, c) => s + c.bonus.cents, 0))} à verser</>}
          </p>
        </div>
        <span aria-hidden="true" className={`text-gold-500 transition-transform duration-500 ${open ? "rotate-180" : ""}`}>⌄</span>
      </button>
      {open && (
        <div className="space-y-6 border-t border-gold-300/40 px-5 py-5 text-[0.85rem]">
          {editing ? <PartnerForm p={p} onClose={() => setEditing(false)} /> : (
            <div className="grid gap-x-8 gap-y-2 sm:grid-cols-2">
              <Line k="Contact">{p.contactName || "—"}</Line>
              <Line k="Téléphone">{p.phone ? <a href={`tel:${p.phone.replace(/[^\d+]/g, "")}`} className="text-gold-700 hover:underline">{p.phone}</a> : "—"}</Line>
              <Line k="Courriel">{p.email ? <a href={`mailto:${p.email}`} className="break-all text-gold-700 hover:underline">{p.email}</a> : "—"}</Line>
              <Line k="Statut">{p.active ? "Actif" : "Inactif : le code n'est plus reconnu"}</Line>
              <div className="sm:col-span-2">
                <p className={label}>Barème des primes</p>
                <ul className="mt-1 space-y-0.5 text-ink-700">
                  {(Object.keys(RATE_LABELS) as (keyof PartnerRates)[]).map((k) => (
                    <li key={k}>{RATE_LABELS[k]} : <span className="tabular-nums">{bonusMoney(p.rates[k])}</span></li>
                  ))}
                </ul>
              </div>
              <div className="sm:col-span-2">
                <button type="button" onClick={() => setEditing(true)}
                  className={`${small} border-gold-300/70 text-ink-600 hover:border-gold-500 hover:text-gold-700`}>Modifier la fiche</button>
              </div>
            </div>
          )}

          {/* Le lien partenaire et son code QR. */}
          <div className="border-t border-gold-300/40 pt-5">
            <p className={label}>Lien partenaire</p>
            <p className="mt-1 text-[0.78rem] text-ink-400">La page de réservation, le code déjà rempli. À partager, ou à imprimer en code QR.</p>
            <div className="mt-3 grid gap-5 sm:grid-cols-2">
              {(["fr", "en"] as const).map((l) => (
                <div key={l} className="space-y-2">
                  <p className="text-[10px] uppercase tracking-[0.14em] text-ink-500">{l === "fr" ? "En français" : "En anglais"}</p>
                  <div className="flex items-center gap-2">
                    <code className="min-w-0 flex-1 truncate border border-gold-300/60 bg-linen-100 px-2 py-1.5 text-[0.78rem]">{links[l]}</code>
                    <button type="button" onClick={() => copy(l)} className={`${small} border-gold-500 text-gold-700 hover:bg-gold-300/10`}>
                      {copied === l ? "Copié" : "Copier"}
                    </button>
                  </div>
                  {/* eslint-disable-next-line @next/next/no-img-element -- une image privée, servie par l'admin */}
                  <img src={`/api/admin/partners/qr?code=${encodeURIComponent(p.code)}&locale=${l}`} alt={`Code QR du lien partenaire ${p.code} (${l})`}
                    width={160} height={160} className="border border-gold-300/50 bg-white" />
                  <a href={`/api/admin/partners/qr?code=${encodeURIComponent(p.code)}&locale=${l}&download=1`}
                    className="inline-block text-[10px] uppercase tracking-[0.14em] text-gold-700 underline decoration-gold-300 underline-offset-4">
                    Télécharger le code QR (PNG)
                  </a>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </li>
  );
}

function Line({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-0.5 sm:grid-cols-[6.5rem_1fr] sm:gap-3">
      <span className="text-[10px] uppercase tracking-[0.16em] text-ink-400">{k}</span>
      <span className="text-ink-700">{children}</span>
    </div>
  );
}

function PartnerForm({ p, onClose }: { p?: Partner; onClose: () => void }) {
  const [f, setF] = useState({
    name: p?.name ?? "", code: p?.code ?? "", contactName: p?.contactName ?? "", phone: p?.phone ?? "", email: p?.email ?? "",
    active: p?.active ?? true,
    rates: Object.fromEntries((Object.keys(RATE_LABELS) as (keyof PartnerRates)[]).map((k) => [k, String((p?.rates ?? DEFAULT_PARTNER_RATES)[k] / 100)])) as Record<keyof PartnerRates, string>,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));

  async function save() {
    setBusy(true); setError(null);
    const rates = Object.fromEntries(Object.entries(f.rates).map(([k, v]) => [k, Math.round(Number(v.replace(",", ".")) * 100)]));
    if (Object.values(rates).some((v) => !Number.isFinite(v) || v < 0)) { setBusy(false); setError("Un montant du barème est illisible."); return; }
    const r = await partnerPost({
      action: "partner.save", id: p?.id,
      partner: { name: f.name, code: f.code, contactName: f.contactName || null, phone: f.phone || null, email: f.email || "", active: f.active, rates },
    });
    setBusy(false);
    if (r.status === 200) { router.refresh(); onClose(); } else setError(errorOf(r.status, r.d?.error));
  }

  async function remove() {
    if (!p || !window.confirm(`Supprimer le partenaire ${p.name} ?`)) return;
    const r = await partnerPost({ action: "partner.delete", id: p.id });
    if (r.status === 200) { router.refresh(); onClose(); } else setError(errorOf(r.status, r.d?.error));
  }

  return (
    <div className="space-y-4 border border-gold-300/60 bg-linen-100 p-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className={label}>Nom du partenaire<input className={input} value={f.name} onChange={(e) => set("name", e.target.value)} placeholder="Diamo Uomo" /></label>
        <label className={label}>Code<input className={`${input} font-mono uppercase`} value={f.code} maxLength={20}
          onChange={(e) => set("code", e.target.value.toUpperCase())} placeholder="DIAMO" />
          {f.code && !normalizeCode(f.code) && <span className="mt-1 block normal-case tracking-normal text-[#8E332C]">2 à 20 lettres, chiffres ou tirets.</span>}
        </label>
        <label className={label}>Personne contact<input className={input} value={f.contactName} onChange={(e) => set("contactName", e.target.value)} /></label>
        <label className={label}>Téléphone<input className={input} value={f.phone} onChange={(e) => set("phone", e.target.value)} /></label>
        <label className={label}>Courriel<input type="email" className={input} value={f.email} onChange={(e) => set("email", e.target.value)} /></label>
        <label className="flex items-center gap-2.5 self-end text-[0.88rem] text-ink-700">
          <input type="checkbox" checked={f.active} onChange={(e) => set("active", e.target.checked)} className="h-4 w-4 accent-[#866836]" />
          Actif (le code est reconnu)
        </label>
      </div>
      <div>
        <p className={label}>Barème des primes ($)</p>
        <div className="mt-1 grid gap-3 sm:grid-cols-2">
          {(Object.keys(RATE_LABELS) as (keyof PartnerRates)[]).map((k) => (
            <label key={k} className="block text-[0.82rem] text-ink-700">{RATE_LABELS[k]}
              <input inputMode="decimal" className={input} value={f.rates[k]} onChange={(e) => set("rates", { ...f.rates, [k]: e.target.value })} />
            </label>
          ))}
        </div>
      </div>
      {error && <p role="alert" className="text-[0.82rem] text-[#8E332C]">{error}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={save} disabled={busy || !f.name.trim() || !normalizeCode(f.code)}
          className="bg-ink-800 px-4 py-2 text-[10px] uppercase tracking-[0.16em] text-linen-50 hover:bg-ink-700 disabled:opacity-40">
          {busy ? "Enregistrement…" : "Enregistrer"}
        </button>
        <button type="button" onClick={onClose} className="text-[10px] uppercase tracking-[0.16em] text-ink-400 hover:text-ink-700">Fermer</button>
        {p && (
          <button type="button" onClick={remove} className="ml-auto text-[10px] uppercase tracking-[0.16em] text-ink-400 underline decoration-gold-300 underline-offset-4 hover:text-[#8E332C]">
            Supprimer
          </button>
        )}
      </div>
    </div>
  );
}

/* ============================ Les primes ============================ */

function Bonuses({ data, timezone }: { data: AdminPartners; timezone: string }) {
  const thisMonth = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit" }).format(new Date()).slice(0, 7);
  const [partnerId, setPartnerId] = useState("");
  const [status, setStatus] = useState("");
  const [month, setMonth] = useState(thisMonth);
  const [adding, setAdding] = useState(false);
  const names = new Map(data.partners.map((p) => [p.id, p]));
  const list = data.clients.filter((c) => (!partnerId || c.partnerId === partnerId) && (!status || c.bonus.status === status));
  const months = useMemo(() => {
    const set = new Set([thisMonth, ...data.clients.map((c) => c.createdAt.slice(0, 7))]);
    return [...set].sort().reverse();
  }, [data.clients, thisMonth]);
  const monthLabel = (m: string) => new Intl.DateTimeFormat("fr-CA", { timeZone: "UTC", month: "long", year: "numeric" }).format(new Date(`${m}-15T12:00:00Z`));

  return (
    <section className="mt-12 border-t border-gold-300/40 pt-8">
      <h3 className="font-display text-2xl font-light text-ink-800">Primes partenaires</h3>
      <p className="mt-1 max-w-2xl text-[0.82rem] text-ink-500">
        Une prime par client, une seule fois : après son deuxième paiement pour un abonnement, après la séance pour un Forfait Cortège. Une séance d&apos;essai n&apos;en vaut pas.
      </p>

      <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {data.partners.map((p) => {
          const mine = data.clients.filter((c) => c.partnerId === p.id);
          const due = mine.filter((c) => c.bonus.status === "due").reduce((s, c) => s + c.bonus.cents, 0);
          const paid = mine.filter((c) => c.bonus.status === "paid").reduce((s, c) => s + c.bonus.cents, 0);
          return (
            <div key={p.id} className="border border-gold-300/40 bg-linen-50 px-5 py-5">
              <p className="text-[10px] uppercase tracking-[0.18em] text-ink-400">{p.name} · {p.code}</p>
              <p className="mt-2 font-display text-2xl font-light text-ink-800">{bonusMoney(due)} <span className="text-[0.8rem] font-sans text-ink-500">à verser</span></p>
              <p className="mt-1 text-[0.76rem] text-ink-400">{mine.length} client{mine.length > 1 ? "s" : ""} · {bonusMoney(paid)} versé{paid > 0 ? "s" : ""}</p>
            </div>
          );
        })}
      </div>

      <div className="mt-6 flex flex-wrap items-end gap-3">
        <label className={label}>Partenaire
          <select value={partnerId} onChange={(e) => setPartnerId(e.target.value)} className={input}>
            <option value="">Tous</option>
            {data.partners.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <label className={label}>Statut
          <select value={status} onChange={(e) => setStatus(e.target.value)} className={input}>
            <option value="">Tous</option>
            {(["due", "pending", "paid", "none"] as const).map((s) => <option key={s} value={s}>{BONUS_STATUS_LABELS[s]}</option>)}
          </select>
        </label>
        <label className={label}>Bilan du mois
          <select value={month} onChange={(e) => setMonth(e.target.value)} className={input}>
            {months.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}
          </select>
        </label>
        {partnerId ? (
          <a href={`/api/admin/partners/report?id=${partnerId}&month=${month}`}
            className="border border-gold-500 px-4 py-2 text-[10px] uppercase tracking-[0.16em] text-gold-700 hover:bg-gold-300/10">Bilan PDF</a>
        ) : (
          <span className="pb-2 text-[0.76rem] text-ink-400">Choisissez un partenaire pour son bilan PDF.</span>
        )}
        {!adding && (
          <button type="button" onClick={() => setAdding(true)} disabled={data.partners.length === 0}
            className="ml-auto border border-gold-300/70 px-4 py-2 text-[10px] uppercase tracking-[0.16em] text-ink-600 hover:text-gold-700 disabled:opacity-40">
            Ajouter un client recommandé
          </button>
        )}
      </div>
      {adding && <AddClient partners={data.partners} onClose={() => setAdding(false)} />}

      {list.length === 0 ? (
        <p className="py-12 text-center text-[0.9rem] text-ink-400">Aucun client recommandé pour ces filtres.</p>
      ) : (
        <ul className="mt-5 divide-y divide-gold-300/40 border border-gold-300/40 bg-linen-50">
          {list.map((c) => <ClientRow key={c.id} c={c} partner={names.get(c.partnerId)} />)}
        </ul>
      )}
    </section>
  );
}

function StatusChip({ c }: { c: Client }) {
  const s = c.bonus.status;
  const cls = s === "paid" ? "border-gold-500 bg-gold-300/15 text-gold-700" : s === "due" ? "border-ink-800 text-ink-800"
    : "border-gold-300 text-ink-500";
  return <span className={`inline-block border px-2 py-0.5 text-[9px] uppercase tracking-[0.14em] ${cls}`}>{BONUS_STATUS_LABELS[s]}</span>;
}

function ClientRow({ c, partner }: { c: Client; partner?: Partner }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cortege, setCortege] = useState(c.cortegeDate ?? "");
  const [payDate, setPayDate] = useState(() => new Date().toLocaleDateString("en-CA", { timeZone: "America/Toronto" }));
  const router = useRouter();

  async function run(body: unknown) {
    setBusy(true); setError(null);
    const r = await partnerPost(body);
    setBusy(false);
    if (r.status === 200) router.refresh(); else setError(errorOf(r.status, r.d?.error));
  }

  return (
    <li className="space-y-2 px-4 py-3 text-[0.85rem]">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <span className="min-w-[10rem] text-ink-800">{c.name}<span className="ml-2 break-all text-[0.76rem] text-ink-400">{c.email}</span></span>
        <span className="font-mono text-[0.76rem] text-gold-700">{partner?.code}</span>
        <span className="text-ink-600">{c.bonus.service}</span>
        <span className="tabular-nums text-ink-800">{c.bonus.cents ? bonusMoney(c.bonus.cents) : "—"}</span>
        <StatusChip c={c} />
        <span className="text-[0.76rem] text-ink-400">
          {c.bonus.status === "pending" && c.bonus.detail}
          {c.bonus.status === "due" && c.bonus.dueAt && `due depuis le ${dateFr(c.bonus.dueAt)}`}
          {c.bonus.status === "paid" && c.bonusPaidAt && `versée le ${dateFr(c.bonusPaidAt)}`}
        </span>
        <span className="ml-auto text-[0.72rem] text-ink-400">recommandé le {dateFr(c.createdAt)}</span>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        {c.bonus.status === "due" && (
          <>
            <input type="date" aria-label="Date du versement" value={payDate} onChange={(e) => setPayDate(e.target.value)}
              className="border border-gold-300 bg-linen-50 px-2 py-1 text-[0.8rem]" />
            <button type="button" disabled={busy} onClick={() => run({ action: "bonus.paid", id: c.id, date: payDate })}
              className={`${small} border-ink-800 bg-ink-800 text-linen-50 hover:bg-ink-700`}>Marquer versée</button>
          </>
        )}
        {c.bonus.status === "paid" && (
          <button type="button" disabled={busy} onClick={() => run({ action: "bonus.unpaid", id: c.id })}
            className="text-[10px] uppercase tracking-[0.14em] text-ink-400 underline decoration-gold-300 underline-offset-4 hover:text-ink-700">Retirer le versement</button>
        )}
        {c.bonus.status !== "paid" && (
          <span className="flex flex-wrap items-center gap-2 text-[0.8rem] text-ink-600">
            Forfait Cortège
            <input type="date" aria-label="Date du Forfait Cortège" value={cortege} onChange={(e) => setCortege(e.target.value)}
              className="border border-gold-300 bg-linen-50 px-2 py-1 text-[0.8rem]" />
            <button type="button" disabled={busy || cortege === (c.cortegeDate ?? "")}
              onClick={() => run({ action: "cortege", cortege: { id: c.id, date: cortege || null, done: c.cortegeDone && Boolean(cortege) } })}
              className={`${small} border-gold-300/70 text-ink-600 hover:text-gold-700`}>Inscrire</button>
            {c.cortegeDate && (
              <label className="flex items-center gap-1.5">
                <input type="checkbox" checked={c.cortegeDone} disabled={busy}
                  onChange={(e) => run({ action: "cortege", cortege: { id: c.id, date: c.cortegeDate, done: e.target.checked } })}
                  className="h-4 w-4 accent-[#866836]" />
                séance faite
              </label>
            )}
          </span>
        )}
      </div>
      {error && <p role="alert" className="text-[0.8rem] text-[#8E332C]">{error}</p>}
    </li>
  );
}

function AddClient({ partners, onClose }: { partners: Partner[]; onClose: () => void }) {
  const [f, setF] = useState({ name: "", email: "", partnerId: partners.find((p) => p.active)?.id ?? partners[0]?.id ?? "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();
  async function save() {
    setBusy(true); setError(null);
    const r = await partnerPost({ action: "client.set", client: { name: f.name, email: f.email, partnerId: f.partnerId } });
    setBusy(false);
    if (r.status === 200) { router.refresh(); onClose(); } else setError(errorOf(r.status, r.d?.error));
  }
  return (
    <div className="mt-4 space-y-3 border border-gold-300/60 bg-linen-100 p-4">
      <p className="text-[0.8rem] text-ink-500">Un client qui a réservé par téléphone, ou un Forfait Cortège : le client est reconnu à son courriel.</p>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className={label}>Nom du client<input className={input} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
        <label className={label}>Courriel<input type="email" className={input} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></label>
        <label className={label}>Partenaire
          <select className={input} value={f.partnerId} onChange={(e) => setF({ ...f, partnerId: e.target.value })}>
            {partners.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.code})</option>)}
          </select>
        </label>
      </div>
      {error && <p role="alert" className="text-[0.82rem] text-[#8E332C]">{error}</p>}
      <div className="flex gap-3">
        <button type="button" onClick={save} disabled={busy || !f.name.trim() || !/\S+@\S+\.\S+/.test(f.email) || !f.partnerId}
          className="bg-ink-800 px-4 py-2 text-[10px] uppercase tracking-[0.16em] text-linen-50 hover:bg-ink-700 disabled:opacity-40">Ajouter</button>
        <button type="button" onClick={onClose} className="text-[10px] uppercase tracking-[0.16em] text-ink-400 hover:text-ink-700">Fermer</button>
      </div>
    </div>
  );
}

/* ============================ Sur un rendez-vous, sur un abonné ============================ */

/**
 * « Code partenaire » sur la fiche d'un rendez-vous ou d'un abonné : le
 * partenaire du client (son courriel), à ajouter ou corriger pour un client
 * qui a réservé par téléphone.
 */
export function PartnerLine({ email, name, data }: { email: string; name: string; data: AdminPartners }) {
  const link = data.clients.find((c) => c.email === email.trim().toLowerCase());
  const current = link ? data.partners.find((p) => p.id === link.partnerId) : undefined;
  const [editing, setEditing] = useState(false);
  const [choice, setChoice] = useState(link?.partnerId ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();
  if (data.failed) return <span className="text-ink-400">—</span>;

  async function save() {
    setBusy(true); setError(null);
    const r = await partnerPost({ action: "client.set", client: { email, name, partnerId: choice || null } });
    setBusy(false);
    if (r.status === 200) { setEditing(false); router.refresh(); } else setError(errorOf(r.status, r.d?.error));
  }

  return (
    <span className="block">
      {!editing ? (
        <span className="flex flex-wrap items-center gap-3">
          <span>{current ? <><span className="font-mono tracking-wider text-gold-700">{current.code}</span> · {current.name}</> : "Aucun"}</span>
          <button type="button" onClick={() => { setChoice(link?.partnerId ?? ""); setEditing(true); }}
            className="text-[10px] uppercase tracking-[0.14em] text-ink-400 underline decoration-gold-300 underline-offset-4 hover:text-ink-700">
            {current ? "Corriger" : "Ajouter"}
          </button>
        </span>
      ) : (
        <span className="flex flex-wrap items-center gap-2">
          <select value={choice} onChange={(e) => setChoice(e.target.value)} className="border border-gold-300 bg-linen-50 px-2 py-1 text-[0.85rem]">
            <option value="">Aucun</option>
            {data.partners.filter((p) => p.active || p.id === link?.partnerId).map((p) => <option key={p.id} value={p.id}>{p.code} · {p.name}</option>)}
          </select>
          <button type="button" onClick={save} disabled={busy}
            className={`${small} border-gold-500 text-gold-700 hover:bg-gold-300/10`}>{busy ? "…" : "Enregistrer"}</button>
          <button type="button" onClick={() => setEditing(false)} className="text-[10px] uppercase tracking-[0.14em] text-ink-400 hover:text-ink-700">Fermer</button>
        </span>
      )}
      {error && <span role="alert" className="mt-1 block text-[0.78rem] text-[#8E332C]">{error}</span>}
    </span>
  );
}
