"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  invoiceMoney, invoiceNumber, KIND_LABELS, METHOD_LABELS, SMALL_SUPPLIER_CENTS, SMALL_SUPPLIER_WARN_CENTS, STATUS_LABELS,
} from "@/lib/invoice-shared";
import { InvoiceEditor, StatusChip, invoiceError, invoicePost } from "./invoices";
import type { AdminInvoices } from "./types";

/**
 * L'onglet Factures (1er décembre 2026) : le total encaissé de l'année et des
 * douze derniers mois, avec l'avertissement du seuil de 30 000 $ ; la liste
 * de toutes les factures, ses filtres et son export CSV ; les réglages de
 * facturation (prochain numéro, taxes, encaissé hors du site).
 */

const money = (c: number) => invoiceMoney(c, "fr");
const monthName = (m: string) => new Intl.DateTimeFormat("fr-CA", { timeZone: "UTC", month: "long", year: "numeric" })
  .format(new Date(`${m}-15T12:00:00Z`));
const shortDate = (key: string) => new Intl.DateTimeFormat("fr-CA", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" })
  .format(new Date(`${key}T12:00:00Z`));

export function InvoicesPanel({ invoices }: { invoices: AdminInvoices }) {
  const [kind, setKind] = useState("");
  const [status, setStatus] = useState("");
  const [month, setMonth] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const s = invoices.summary;
  const months = useMemo(() => [...new Set(invoices.list.map((i) => i.month))].sort().reverse(), [invoices.list]);
  const list = invoices.list.filter((i) => (!kind || i.kind === kind) && (!status || i.status === status) && (!month || i.month === month));
  const csv = `/api/admin/invoices/export?${new URLSearchParams({ ...(kind && { kind }), ...(status && { status }), ...(month && { month }) })}`;
  const peak = Math.max(s.paid12Cents, s.billed12Cents);

  if (invoices.failed) {
    return <p className="py-16 text-center text-[0.9rem] text-[#8E332C]">Les factures n&apos;ont pas pu être lues. Rechargez la page.</p>;
  }

  return (
    <div>
      <div className="grid gap-px overflow-hidden border border-gold-300/40 bg-gold-300/30 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label={`Encaissé en ${s.year}`} value={money(s.paidYearCents)}
          hint={s.outsideCents ? `dont ${money(s.outsideCents)} hors du site` : "factures payées"} strong />
        <Stat label="Encaissé, 12 derniers mois" value={money(s.paid12Cents)} strong />
        <Stat label="Facturé, 12 derniers mois" value={money(s.billed12Cents)} hint="factures émises, non annulées" />
        <Stat label="À encaisser" value={money(s.unpaidCents)} hint={`${s.unpaidCount} facture${s.unpaidCount > 1 ? "s" : ""}`} />
      </div>

      {peak >= SMALL_SUPPLIER_WARN_CENTS && (
        <div role="alert" className={`mt-4 border px-4 py-3 text-[0.85rem] leading-relaxed ${
          peak >= SMALL_SUPPLIER_CENTS ? "border-[#B4453C]/50 bg-[#B4453C]/5 text-[#8E332C]" : "border-gold-500 bg-gold-300/10 text-ink-700"
        }`}>
          {peak >= SMALL_SUPPLIER_CENTS
            ? `Le seuil de 30 000 $ est atteint (${money(peak)} sur douze mois). L'inscription aux fichiers de la TPS et de la TVQ devient obligatoire : activez les taxes ci-dessous dès que vous avez vos numéros.`
            : `Vous approchez du seuil de 30 000 $ du petit fournisseur : ${money(peak)} sur douze mois. Au-delà, l'inscription à la TPS et à la TVQ devient obligatoire.`}
          <span className="mt-1 block text-[0.76rem] opacity-80">
            La règle compte les ventes de quatre trimestres civils consécutifs : le plus élevé de l&apos;encaissé et du facturé sert d&apos;alerte.
          </span>
        </div>
      )}

      <div className="mt-8 flex flex-wrap items-end gap-3">
        <Select label="Type" value={kind} onChange={setKind}
          options={[["", "Tous"], ...Object.entries(KIND_LABELS)]} />
        <Select label="Statut" value={status} onChange={setStatus}
          options={[["", "Tous"], ...Object.entries(STATUS_LABELS)]} />
        <Select label="Mois" value={month} onChange={setMonth}
          options={[["", "Tous"], ...months.map((m) => [m, monthName(m)] as [string, string])]} />
        <a href={csv} className="ml-auto border border-gold-500 px-4 py-2 text-[10px] uppercase tracking-[0.16em] text-gold-700 hover:bg-gold-300/10">
          Exporter en CSV
        </a>
      </div>

      {list.length === 0 ? (
        <p className="py-16 text-center text-[0.9rem] text-ink-400">
          {invoices.list.length === 0
            ? "Aucune facture pour l'instant. « Voir la facture » sur une séance en prépare une."
            : "Aucune facture pour ces filtres."}
        </p>
      ) : (
        <ul className="mt-5 divide-y divide-gold-300/40 border border-gold-300/40 bg-linen-50">
          {list.map((i) => (
            <li key={i.id}>
              <button type="button" onClick={() => setOpenId(i.id)}
                className="grid w-full grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 px-4 py-3 text-left transition-colors hover:bg-linen-100 sm:grid-cols-[8.5rem_1fr_7rem_6.5rem_6rem]">
                <span className="font-mono text-[0.8rem] tracking-wide text-ink-800">{i.number ?? "Brouillon"}</span>
                <span className="text-right text-[0.9rem] tabular-nums text-ink-800 sm:hidden">{money(i.totalCents)}</span>
                <span className="min-w-0 truncate text-[0.88rem] text-ink-700">
                  {i.name}
                  <span className="ml-2 text-[10px] uppercase tracking-wider text-ink-400">{KIND_LABELS[i.kind]}</span>
                </span>
                <span className="text-[0.8rem] text-ink-500">{i.issueDate ? shortDate(i.issueDate) : "—"}</span>
                <span className="hidden text-right text-[0.9rem] tabular-nums text-ink-800 sm:block">{money(i.totalCents)}</span>
                <span className="sm:text-right" title={i.paidAt && i.method ? `Payée, ${METHOD_LABELS[i.method].fr}` : undefined}>
                  <StatusChip status={i.status} />
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      <SettingsForm invoices={invoices} />
      {openId && <InvoiceEditor id={openId} onClose={() => setOpenId(null)} />}
    </div>
  );
}

function Stat({ label, value, hint, strong }: { label: string; value: string; hint?: string; strong?: boolean }) {
  return (
    <div className="bg-linen-50 px-6 py-6">
      <p className="text-[10px] uppercase tracking-[0.2em] text-ink-400">{label}</p>
      <p className={`mt-2 font-display font-light text-ink-800 ${strong ? "text-3xl" : "text-2xl"}`}>{value}</p>
      {hint && <p className="mt-1 text-[0.74rem] text-ink-400">{hint}</p>}
    </div>
  );
}

function Select({ label, value, onChange, options }: {
  label: string; value: string; onChange: (v: string) => void; options: [string, string][];
}) {
  return (
    <label className="block text-[10px] uppercase tracking-[0.16em] text-ink-400">{label}
      <select value={value} onChange={(e) => onChange(e.target.value)}
        className="mt-1 block border border-gold-300 bg-linen-50 px-3 py-2 text-[0.85rem] normal-case tracking-normal text-ink-800">
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </label>
  );
}

/** Les réglages de facturation : prochain numéro, taxes, encaissé hors du site, envoi à domicile par défaut. */
function SettingsForm({ invoices }: { invoices: AdminInvoices }) {
  const st = invoices.settings;
  const [next, setNext] = useState(String(invoices.next.next));
  const [taxes, setTaxes] = useState(st.taxesEnabled);
  const [gst, setGst] = useState(st.gstNumber);
  const [qst, setQst] = useState(st.qstNumber);
  const [outside, setOutside] = useState((st.outsidePaidCents / 100).toFixed(2).replace(".", ","));
  const [homeAuto, setHomeAuto] = useState(st.homeAuto);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const router = useRouter();
  const year = invoices.next.year;

  async function save() {
    setBusy(true); setMsg(null);
    const cents = Math.round(Number(outside.replace(/\s| |\$/g, "").replace(",", ".")) * 100);
    if (!Number.isFinite(cents) || cents < 0) { setBusy(false); setMsg({ ok: false, text: "Le montant encaissé hors du site est illisible." }); return; }
    const n = Number(next);
    if (n !== invoices.next.next) {
      const r = await invoicePost({ action: "next", year, next: n });
      if (r.status !== 200) {
        setBusy(false);
        setMsg({ ok: false, text: invoiceError(r.status === 401 ? "unauthorized" : (r.d?.error as string), r.d?.detail as string) });
        return;
      }
    }
    const r = await invoicePost({
      action: "settings",
      settings: { taxesEnabled: taxes, gstNumber: gst.trim(), qstNumber: qst.trim(), outsidePaidCents: cents, homeAuto },
    });
    setBusy(false);
    if (r.status === 200) { setMsg({ ok: true, text: "Réglages enregistrés." }); router.refresh(); }
    else setMsg({ ok: false, text: invoiceError(r.status === 401 ? "unauthorized" : (r.d?.error as string)) });
  }

  const input = "mt-1 block w-full border border-gold-300 bg-linen-50 px-3 py-2 text-[0.9rem] normal-case tracking-normal text-ink-800";
  return (
    <section className="mt-12 border-t border-gold-300/40 pt-8">
      <h3 className="font-display text-2xl font-light text-ink-800">Réglages de facturation</h3>
      <div className="mt-5 grid gap-6 sm:grid-cols-2">
        <label className="block text-[10px] uppercase tracking-[0.16em] text-ink-400">
          Prochain numéro ({year})
          <input type="number" min={invoices.next.min} max={999} value={next} onChange={(e) => setNext(e.target.value)} className={input} />
          <span className="mt-1 block text-[0.76rem] normal-case tracking-normal text-ink-400">
            La prochaine facture sera la {invoiceNumber(year, Number(next) || invoices.next.next)}. On peut sauter des numéros, jamais revenir à un numéro déjà donné{invoices.next.min > 1 ? ` (le dernier : ${invoiceNumber(year, invoices.next.min - 1)})` : ""}.
            {year === 2026 ? " La NIV-2026-001 a été faite à la main." : ""} Le compteur repart à 001 chaque année.
          </span>
        </label>
        <label className="block text-[10px] uppercase tracking-[0.16em] text-ink-400">
          Encaissé en {year} hors du site ($)
          <input inputMode="decimal" value={outside} onChange={(e) => setOutside(e.target.value)} className={input} />
          <span className="mt-1 block text-[0.76rem] normal-case tracking-normal text-ink-400">
            La NIV-2026-001 et ce qui a été encaissé avant les factures du site : compté dans le total de l&apos;année, pour le seuil de 30 000 $.
          </span>
        </label>
        <div className="space-y-3 sm:col-span-2">
          <label className="flex items-center gap-2.5 text-[0.88rem] text-ink-700">
            <input type="checkbox" checked={taxes} onChange={(e) => setTaxes(e.target.checked)} className="h-4 w-4 accent-[#866836]" />
            Facturer la TPS (5 %) et la TVQ (9,975 %)
          </label>
          <p className="text-[0.76rem] text-ink-400">
            Désactivées tant que vous êtes petit fournisseur : la facture le dit sous le total. Activées, elles s&apos;ajoutent aux factures émises ensuite, avec vos numéros ; les factures déjà émises ne changent pas.
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-[10px] uppercase tracking-[0.16em] text-ink-400">Numéro de TPS
              <input value={gst} onChange={(e) => setGst(e.target.value)} placeholder="123456789 RT0001" className={input} />
            </label>
            <label className="block text-[10px] uppercase tracking-[0.16em] text-ink-400">Numéro de TVQ
              <input value={qst} onChange={(e) => setQst(e.target.value)} placeholder="1234567890 TQ0001" className={input} />
            </label>
          </div>
        </div>
        <label className="flex items-start gap-2.5 text-[0.88rem] text-ink-700 sm:col-span-2">
          <input type="checkbox" checked={homeAuto} onChange={(e) => setHomeAuto(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[#866836]" />
          <span>
            Rendez-vous à domicile : « Envoyer la facture » à « oui » par défaut
            <span className="mt-0.5 block text-[0.76rem] text-ink-400">Chaque rendez-vous garde son propre réglage, changé dans sa fiche « Séance terminée ».</span>
          </span>
        </label>
      </div>
      <div className="mt-6 flex items-center gap-4">
        <button type="button" onClick={save} disabled={busy}
          className="bg-ink-800 px-5 py-2.5 text-[10px] uppercase tracking-[0.16em] text-linen-50 hover:bg-ink-700 disabled:opacity-40">
          {busy ? "Enregistrement…" : "Enregistrer"}
        </button>
        {msg && <span role={msg.ok ? "status" : "alert"} className={`text-[0.82rem] ${msg.ok ? "text-gold-700" : "text-[#8E332C]"}`}>{msg.text}</span>}
      </div>
    </section>
  );
}
