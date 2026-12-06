"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  cleanPieces, invoiceMoney, invoiceTotals, lineAmount, minutesText, piecesText, piecesTotal, METHOD_LABELS, PIECE_CATEGORIES, PIECE_LABELS,
  PIECES_TEXT_MAX, STATUS_LABELS,
  type InvoiceLine, type PaymentMethod, type PieceCategory, type PieceEntry, type Pieces,
} from "@/lib/invoice-shared";
import type { AdminInvoice } from "./types";

/**
 * Les factures dans l'admin (1er décembre 2026) : l'éditeur (aperçu du PDF,
 * lignes, envoi, paiement), le bouton « Voir la facture » des séances, la
 * fiche « Séance terminée » d'un rendez-vous à domicile et l'interrupteur
 * « Envoyer la facture ». La charte de l'admin, pas celle du PDF.
 */

export type Source =
  | { kind: "home"; bookingId: string }
  | { kind: "subscription"; subscriptionId: string; cycle: number }
  | { kind: "pro"; sessionIds: string[] }
  | { kind: "pickup"; pickupId: string };

type FullInvoice = {
  id: string; kind: AdminInvoice["kind"]; status: AdminInvoice["status"]; number: string | null; locale: "fr" | "en";
  billTo: { name: string; address: string; contact: string; email: string; firstName: string };
  lines: InvoiceLine[]; note: string | null; period: string | null;
  issueDate: string | null; dueDate: string | null;
  totalCents: number; sentAt: string | null; sentTo: string | null; paidAt: string | null;
  paymentMethod: PaymentMethod | null; cancelledAt: string | null;
  /** La confirmation de paiement envoyée au client. */
  receiptSentAt: string | null;
  meta: { paidOnSite?: { method: PaymentMethod; at: string } | null };
};

const ERRORS: Record<string, string> = {
  unauthorized: "Votre session a expiré : reconnectez-vous.",
  google: "Google n'est pas branché : reconnectez-le depuis l'onglet Connexion, puis renvoyez.",
  send: "Le courriel n'est pas parti. Réessayez dans un instant.",
  not_draft: "Cette facture est émise : elle ne se modifie plus. Annulez-la et refaites-en une.",
  already_invoiced: "Une de ces séances est déjà sur une autre facture.",
  nothing_to_invoice: "Aucune séance commencée de cette semaine n'est à facturer.",
  number_used: "Ce numéro est déjà donné.",
  tax_numbers: "Les taxes demandent vos deux numéros d'inscription, TPS et TVQ.",
  paid: "Cette facture est payée : retirez d'abord le paiement.",
  not_issued: "Émettez d'abord la facture.",
  not_paid: "La facture n'est pas encore marquée payée.",
  cancelled: "Cette facture est annulée.",
  cancelled_source: "La séance est annulée : il n'y a rien à facturer.",
  subscription_visit: "Une visite d'abonné se facture avec son cycle, dans l'onglet Abonnés.",
  not_started: "La séance n'a pas encore commencé.",
  no_cycle: "Ce cycle n'a pas de visite.",
  mixed_clients: "Une facture ne regroupe que les séances d'une même entreprise.",
  invalid: "Un champ est mal rempli.",
  not_found: "Introuvable : rechargez la page.",
};
export const invoiceError = (code: string | null | undefined, detail?: string | null) =>
  `${ERRORS[code ?? ""] ?? "Le geste n'a pas abouti. Réessayez."}${code === "number_used" && detail ? ` Dernier donné : ${detail}.` : ""}`;

export async function invoicePost(body: unknown): Promise<{ status: number; d: Record<string, unknown> | null }> {
  try {
    const res = await fetch("/api/admin/invoices", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    });
    return { status: res.status, d: await res.json().catch(() => null) };
  } catch {
    return { status: 0, d: null };
  }
}

const money = (c: number) => invoiceMoney(c, "fr");
const toCents = (s: string) => {
  const n = Number(s.replace(/\s| | |\$/g, "").replace(",", "."));
  return Number.isFinite(n) ? Math.round(n * 100) : NaN;
};
const centsInput = (c: number | null) => (c === null ? "" : (c / 100).toFixed(2).replace(".", ","));
const longDate = (key: string) => new Intl.DateTimeFormat("fr-CA", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" })
  .format(new Date(`${key}T12:00:00Z`));
const stamp = (iso: string) => new Intl.DateTimeFormat("fr-CA", { timeZone: "America/Toronto", day: "numeric", month: "long", year: "numeric" })
  .format(new Date(iso));

/** L'étiquette d'état d'une facture, aux couleurs de la charte. */
export function StatusChip({ status }: { status: AdminInvoice["status"] }) {
  const cls = status === "paid" ? "border-gold-500 bg-gold-300/15 text-gold-700"
    : status === "sent" || status === "issued" ? "border-ink-800 text-ink-800"
      : status === "cancelled" ? "border-ink-300 text-ink-400 line-through"
        : "border-gold-300 text-ink-500";
  return <span className={`inline-block border px-2 py-0.5 text-[9px] uppercase tracking-[0.14em] ${cls}`}>{STATUS_LABELS[status]}</span>;
}

/* ============================ Bouton des séances ============================ */

/**
 * « Voir la facture » : ouvre la facture en cours de la séance, ou en prépare
 * le brouillon. Le numéro et l'état se lisent à côté.
 */
export function InvoiceAction({ source, invoice, label = "Voir la facture" }: {
  source: Source; invoice?: AdminInvoice; label?: string;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function open() {
    if (invoice) { setOpenId(invoice.id); return; }
    setBusy(true);
    setError(null);
    const r = await invoicePost({ action: "draft", source });
    setBusy(false);
    const inv = r.d?.invoice as { id: string } | undefined;
    if (r.status === 200 && inv) setOpenId(inv.id);
    else setError(invoiceError(r.status === 401 ? "unauthorized" : (r.d?.error as string), r.d?.detail as string));
  }

  return (
    <span className="block">
      <span className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={open} disabled={busy}
          className="border border-gold-500 px-3 py-2 text-[10px] uppercase tracking-[0.14em] text-gold-700 transition-colors hover:bg-gold-300/10 disabled:opacity-40">
          {busy ? "Préparation…" : label}
        </button>
        {invoice && (
          <span className="flex items-center gap-2 text-[0.8rem] text-ink-600">
            {invoice.number ?? "Brouillon"} <StatusChip status={invoice.status} />
          </span>
        )}
      </span>
      {error && <span role="alert" className="mt-1 block text-[0.78rem] text-[#8E332C]">{error}</span>}
      {openId && <InvoiceEditor id={openId} onClose={() => setOpenId(null)} />}
    </span>
  );
}

/** « Envoyer la facture : oui / non ». */
export function AutoSwitch({ on, onChange, busy, hint }: {
  on: boolean; onChange: (v: boolean) => void; busy?: boolean; hint?: string;
}) {
  return (
    <span className="block">
      <span className="flex flex-wrap items-center gap-3">
        <span className="text-[0.82rem] text-ink-700">Envoyer la facture</span>
        <span role="radiogroup" aria-label="Envoyer la facture" className="inline-flex border border-gold-300">
          {[true, false].map((v) => (
            <button key={String(v)} type="button" role="radio" aria-checked={on === v} disabled={busy}
              onClick={() => onChange(v)}
              className={`px-3 py-1 text-[10px] uppercase tracking-[0.14em] transition-colors disabled:opacity-40 ${
                on === v ? "bg-ink-800 text-linen-50" : "text-ink-500 hover:text-ink-800"
              }`}>
              {v ? "Oui" : "Non"}
            </button>
          ))}
        </span>
      </span>
      {hint && <span className="mt-1 block text-[0.74rem] text-ink-400">{hint}</span>}
    </span>
  );
}

/** Un interrupteur qui s'enregistre aussitôt, et revient s'il n'a pas pris. */
export function SavedAutoSwitch({ initial, save, hint }: {
  initial: boolean; save: (on: boolean) => Promise<boolean>; hint?: string;
}) {
  const [on, setOn] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const router = useRouter();
  async function change(v: boolean) {
    if (v === on) return;
    setOn(v); setBusy(true); setError(false);
    const ok = await save(v);
    setBusy(false);
    if (!ok) { setOn(!v); setError(true); } else router.refresh();
  }
  return (
    <span className="block">
      <AutoSwitch on={on} onChange={change} busy={busy} hint={hint} />
      {error && <span role="alert" className="mt-1 block text-[0.78rem] text-[#8E332C]">Le réglage n&apos;a pas été enregistré. Réessayez.</span>}
    </span>
  );
}

/* ============================ Séance terminée, à domicile ============================ */

const METHODS: PaymentMethod[] = ["cash", "interac", "card"];

/**
 * « Séance terminée » d'un rendez-vous à domicile : les pièces repassées, le
 * temps de plus décidé sur place, le paiement reçu, et l'interrupteur. À
 * « oui », la facture part aussitôt.
 */
export function CompleteBooking({ bookingId, completedAt, auto, invoice, stepMinutes }: {
  bookingId: string; completedAt: string | null; auto: boolean; invoice?: AdminInvoice; stepMinutes: number;
}) {
  const [open, setOpen] = useState(false);
  const [pieces, setPieces] = useState<PiecesDraft>({});
  const [extra, setExtra] = useState(0);
  const [method, setMethod] = useState<PaymentMethod | null>(null);
  const [send, setSend] = useState(auto);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const router = useRouter();
  const steps = Array.from({ length: 9 }, (_, i) => i * stepMinutes).filter((m) => m <= 240);

  async function submit() {
    setBusy(true); setResult(null);
    const r = await invoicePost({
      action: "complete",
      input: { bookingId, pieces: piecesFromDraft(pieces), extraMinutes: extra || null, method, auto: send },
    });
    setBusy(false);
    const inv = r.d?.invoice as { number: string | null; billTo: { email: string } } | null;
    if (r.status !== 200) {
      setResult({ ok: false, text: invoiceError(r.status === 401 ? "unauthorized" : (r.d?.error as string)) });
      return;
    }
    setOpen(false);
    setResult(r.d?.sent
      ? { ok: true, text: `Séance terminée. Facture ${inv?.number} envoyée à ${inv?.billTo.email}.` }
      : send && r.d?.error
        ? { ok: false, text: `Séance terminée, mais la facture n'est pas partie : ${invoiceError(r.d.error as string)}` }
        : { ok: true, text: "Séance terminée. La facture est prête en brouillon : rien n'est parti." });
    router.refresh();
  }

  async function undo() {
    setBusy(true);
    await invoicePost({ action: "uncomplete", bookingId });
    setBusy(false);
    router.refresh();
  }

  return (
    <span className="block">
      {completedAt && !open ? (
        <span className="flex flex-wrap items-center gap-3">
          <span className="text-[0.85rem] text-gold-700">Terminée le {stamp(completedAt)}</span>
          {!invoice?.sentAt && (
            <button type="button" onClick={undo} disabled={busy}
              className="text-[10px] uppercase tracking-[0.14em] text-ink-400 underline decoration-gold-300 underline-offset-4 hover:text-ink-700">
              Retirer
            </button>
          )}
        </span>
      ) : !open ? (
        <button type="button" onClick={() => setOpen(true)}
          className="bg-ink-800 px-4 py-2 text-[10px] uppercase tracking-[0.16em] text-linen-50 transition-colors hover:bg-ink-700">
          Séance terminée
        </button>
      ) : (
        <span className="block space-y-3 border border-gold-300/60 bg-linen-100 p-4">
          <PiecesFields value={pieces} onChange={setPieces} idPrefix={`pieces-${bookingId}`} />
          <label className="block text-[0.82rem] text-ink-700">
            Temps en plus, décidé sur place
            <select value={extra} onChange={(e) => setExtra(Number(e.target.value))}
              className="mt-1 block border border-gold-300 bg-linen-50 px-3 py-2 text-[0.9rem]">
              {steps.map((m) => <option key={m} value={m}>{m === 0 ? "Aucun" : minutesText(m)}</option>)}
            </select>
          </label>
          <fieldset className="text-[0.82rem] text-ink-700">
            <legend>Paiement reçu sur place</legend>
            <span className="mt-1 flex flex-wrap gap-4">
              {[null, ...METHODS].map((m) => (
                <label key={m ?? "none"} className="flex items-center gap-2">
                  <input type="radio" name={`pay-${bookingId}`} checked={method === m} onChange={() => setMethod(m)}
                    className="h-4 w-4 accent-[#866836]" />
                  {m ? METHOD_LABELS[m].fr[0].toUpperCase() + METHOD_LABELS[m].fr.slice(1) : "Pas encore"}
                </label>
              ))}
            </span>
          </fieldset>
          <AutoSwitch on={send} onChange={setSend}
            hint={send ? "La facture part au client dès que vous confirmez, avec une copie pour vous." : "Rien n'est envoyé : la facture reste en brouillon, à envoyer ou télécharger plus tard."} />
          <span className="flex gap-3 pt-1">
            <button type="button" onClick={submit} disabled={busy}
              className="bg-ink-800 px-4 py-2 text-[10px] uppercase tracking-[0.16em] text-linen-50 hover:bg-ink-700 disabled:opacity-40">
              {busy ? "Enregistrement…" : send ? "Terminer et envoyer la facture" : "Terminer"}
            </button>
            <button type="button" onClick={() => setOpen(false)} className="text-[10px] uppercase tracking-[0.16em] text-ink-400 hover:text-ink-700">
              Fermer
            </button>
          </span>
        </span>
      )}
      {result && (
        <span role={result.ok ? "status" : "alert"} className={`mt-2 block text-[0.8rem] ${result.ok ? "text-gold-700" : "text-[#8E332C]"}`}>
          {result.text}
        </span>
      )}
    </span>
  );
}

/* ============================ L'éditeur ============================ */

type EditLine = {
  date: string; label: string; detail: string; qty: string; unit: "" | "h" | "u"; rate: string; amount: string;
  /** Les pièces repassées de la séance, ou de chaque visite d'un cycle. */
  pieces: { date: string | null; draft: PiecesDraft }[];
};

const toEdit = (l: InvoiceLine): EditLine => ({
  date: l.date ?? "", label: l.label, detail: l.detail ?? "",
  qty: l.qty === null ? "" : l.unit === "h" ? String(Math.round((l.qty / 60) * 100) / 100).replace(".", ",") : String(l.qty).replace(".", ","),
  unit: l.unit ?? "", rate: centsInput(l.unitCents), amount: centsInput(l.amountCents),
  pieces: (l.pieces ?? []).map((e) => ({ date: e.date, draft: piecesDraft(e.pieces) })),
});

function fromEdit(e: EditLine): InvoiceLine | null {
  const amount = toCents(e.amount);
  if (!e.label.trim() || !Number.isFinite(amount)) return null;
  const q = e.qty.trim() === "" ? null : Number(e.qty.replace(",", "."));
  const qty = q === null || !Number.isFinite(q) ? null : e.unit === "h" ? Math.round(q * 60) : q;
  const rate = e.rate.trim() === "" ? null : toCents(e.rate);
  return {
    date: e.date || null, label: e.label.trim(), detail: e.detail.trim() || null,
    qty, unit: e.unit || null, unitCents: rate !== null && Number.isFinite(rate) ? rate : null, amountCents: amount,
    pieces: e.pieces.map((x) => ({ date: x.date, pieces: piecesFromDraft(x.draft) }))
      .filter((x): x is PieceEntry => Boolean(x.pieces)),
  };
}

/** Une quantité ou un taux qui change refait le montant de la ligne. */
function recompute(e: EditLine): EditLine {
  const l = fromEdit({ ...e, label: e.label || "·", amount: e.amount || "0" });
  const a = l ? lineAmount(l.qty, l.unit, l.unitCents) : null;
  return a === null ? e : { ...e, amount: centsInput(a) };
}

export function InvoiceEditor({ id, onClose }: { id: string; onClose: () => void }) {
  const [inv, setInv] = useState<FullInvoice | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [lines, setLines] = useState<EditLine[]>([]);
  const [billTo, setBillTo] = useState({ name: "", address: "", contact: "", email: "" });
  const [note, setNote] = useState("");
  const [period, setPeriod] = useState("");
  const [due, setDue] = useState("");
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [version, setVersion] = useState(0);
  const [confirm, setConfirm] = useState<null | "send" | "download" | "cancel">(null);
  const [payMethod, setPayMethod] = useState<PaymentMethod>("interac");
  const [payDate, setPayDate] = useState(() => new Date().toLocaleDateString("en-CA", { timeZone: "America/Toronto" }));
  const [paying, setPaying] = useState(false);
  const [sendReceipt, setSendReceipt] = useState(true);
  const router = useRouter();

  const load = useCallback((x: FullInvoice) => {
    setInv(x);
    setLines(x.lines.map(toEdit));
    setBillTo({ name: x.billTo.name, address: x.billTo.address, contact: x.billTo.contact, email: x.billTo.email });
    setNote(x.note ?? "");
    setPeriod(x.period ?? "");
    setDue(x.dueDate ?? "");
    setDirty(false);
    setVersion((v) => v + 1);
    if (x.meta?.paidOnSite) setPayMethod(x.meta.paidOnSite.method);
  }, []);

  useEffect(() => {
    let alive = true;
    fetch(`/api/admin/invoices?id=${id}`).then((r) => r.json()).then((d) => {
      if (!alive) return;
      if (d?.ok) load(d.invoice); else setLoadError(invoiceError(d?.error));
    }).catch(() => alive && setLoadError("Le site n'a pas répondu. Réessayez."));
    return () => { alive = false; };
  }, [id, load]);

  /* Échap ferme, sauf modifications en cours. */
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" && !dirty) onClose(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [dirty, onClose]);

  const draft = inv?.status === "draft";
  const parsed = lines.map(fromEdit);
  const valid = parsed.every(Boolean) && parsed.length > 0 && billTo.name.trim() !== "" && /\S+@\S+\.\S+/.test(billTo.email);
  const total = invoiceTotals(parsed.filter((l): l is InvoiceLine => Boolean(l)), null).total;

  async function act(name: string, body: Record<string, unknown>, ok: string): Promise<FullInvoice | null> {
    setBusy(name); setMsg(null);
    const r = await invoicePost(body);
    setBusy(null);
    const x = r.d?.invoice as FullInvoice | undefined;
    if (r.status === 200 && r.d?.ok !== false) {
      if (x) load(x);
      setMsg({ ok: true, text: ok.replace("{n}", x?.number ?? "") });
      router.refresh();
      return x ?? null;
    }
    if (x) load(x);
    setMsg({ ok: false, text: invoiceError(r.status === 401 ? "unauthorized" : (r.d?.error as string), r.d?.detail as string) });
    return null;
  }

  async function save(): Promise<boolean> {
    if (!inv || !draft) return true;
    if (!dirty) return true;
    if (!valid) { setMsg({ ok: false, text: "Chaque ligne demande un libellé et un montant, et la facture une adresse courriel." }); return false; }
    const x = await act("save", {
      action: "update",
      invoice: {
        id: inv.id, lines: parsed, note: note.trim() || null, period: period.trim() || null,
        billTo: { name: billTo.name, address: billTo.address, contact: billTo.contact, email: billTo.email },
        dueDate: due || null,
      },
    }, "Brouillon enregistré.");
    return Boolean(x);
  }

  async function send() {
    setConfirm(null);
    if (!(await save())) return;
    await act("send", { action: "send", id }, "Facture {n} envoyée, avec une copie à contact@nivexrepassage.ca.");
  }

  async function download() {
    setConfirm(null);
    if (!(await save())) return;
    if (draft) {
      const x = await act("issue", { action: "issue", id }, "Facture {n} émise.");
      if (!x) return;
    }
    /* Un lien de téléchargement : le fichier arrive sous son numéro, l'éditeur reste ouvert. */
    const a = document.createElement("a");
    a.href = `/api/admin/invoices/${id}/pdf?download=1`;
    a.download = "";
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  /* « Marquer comme payée », et la confirmation de paiement au client si la
     case est cochée : payée quoi qu'il arrive au courriel, qui se renvoie. */
  async function paid() {
    setBusy("paid"); setMsg(null);
    const r = await invoicePost({ action: "paid", id, method: payMethod, date: payDate, notify: sendReceipt });
    setBusy(null);
    const x = r.d?.invoice as FullInvoice | undefined;
    if (x) load(x);
    if (r.status !== 200) {
      setMsg({ ok: false, text: invoiceError(r.status === 401 ? "unauthorized" : (r.d?.error as string)) });
      return;
    }
    setPaying(false);
    router.refresh();
    setMsg(!sendReceipt
      ? { ok: true, text: "Facture marquée payée." }
      : r.d?.receipt
        ? { ok: true, text: `Facture marquée payée. La confirmation de paiement est partie à ${x?.billTo.email}.` }
        : { ok: false, text: `Facture marquée payée, mais la confirmation n'est pas partie : ${invoiceError(r.d?.receiptError as string)}` });
  }

  function edit(i: number, patch: Partial<EditLine>, redo = false) {
    setLines((ls) => ls.map((l, j) => (j === i ? (redo ? recompute({ ...l, ...patch }) : { ...l, ...patch }) : l)));
    setDirty(true);
  }

  const input = "w-full border border-gold-300 bg-linen-50 px-2 py-1.5 text-[0.85rem] text-ink-800 disabled:bg-transparent disabled:border-transparent disabled:px-0";
  const btn = "border px-3 py-2 text-[10px] uppercase tracking-[0.14em] transition-colors disabled:opacity-40";

  return (
    <div role="dialog" aria-modal="true" aria-label="Facture"
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-ink-800/40 p-0 sm:p-6">
      <div className="w-full max-w-6xl bg-linen-50 shadow-xl">
        <div className="flex items-center justify-between gap-4 border-b border-gold-300/50 px-5 py-4">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="font-display text-2xl font-light text-ink-800">
              {inv?.number ? `Facture ${inv.number}` : "Brouillon de facture"}
            </h2>
            {inv && <StatusChip status={inv.status} />}
          </div>
          <button type="button" onClick={() => { if (!dirty || window.confirm("Fermer sans enregistrer ?")) onClose(); }}
            className="text-[10px] uppercase tracking-[0.16em] text-ink-400 hover:text-ink-800">Fermer</button>
        </div>

        {loadError && <p className="p-6 text-[0.9rem] text-[#8E332C]">{loadError}</p>}
        {!inv && !loadError && <p className="p-6 text-[0.9rem] text-ink-400">Chargement…</p>}

        {inv && (
          <div className="grid gap-6 p-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <div className="min-w-0 space-y-5 text-[0.85rem]">
              {/* — L'état — */}
              <div className="space-y-1 text-ink-600">
                {inv.issueDate && <p>Émise le {longDate(inv.issueDate)}{inv.dueDate ? ` · échéance le ${longDate(inv.dueDate)}` : ""}</p>}
                {inv.sentAt && <p>Envoyée le {stamp(inv.sentAt)} à {inv.sentTo}</p>}
                {inv.paidAt && <p className="text-gold-700">Payée le {stamp(inv.paidAt)}{inv.paymentMethod ? `, ${METHOD_LABELS[inv.paymentMethod].fr}` : ""}</p>}
                {inv.receiptSentAt && <p>Confirmation de paiement envoyée le {stamp(inv.receiptSentAt)}</p>}
                {inv.cancelledAt && <p>Annulée le {stamp(inv.cancelledAt)}. Elle garde son numéro.</p>}
                {draft && <p className="text-ink-400">Brouillon : le numéro se donne à l&apos;envoi ou au téléchargement.{inv.meta?.paidOnSite ? ` Payée sur place (${METHOD_LABELS[inv.meta.paidOnSite.method].fr}) : elle le dira.` : ""}</p>}
              </div>

              {/* — Facturé à — */}
              <fieldset className="space-y-2">
                <legend className="mb-1 text-[10px] uppercase tracking-[0.16em] text-ink-400">Facturé à</legend>
                <input aria-label="Nom" className={input} disabled={!draft} value={billTo.name}
                  onChange={(e) => { setBillTo({ ...billTo, name: e.target.value }); setDirty(true); }} />
                <textarea aria-label="Adresse" rows={2} className={input} disabled={!draft} value={billTo.address}
                  onChange={(e) => { setBillTo({ ...billTo, address: e.target.value }); setDirty(true); }} />
                <input aria-label="Contact" className={input} disabled={!draft} value={billTo.contact}
                  onChange={(e) => { setBillTo({ ...billTo, contact: e.target.value }); setDirty(true); }} />
                <input aria-label="Courriel" type="email" className={input} disabled={!draft} value={billTo.email}
                  onChange={(e) => { setBillTo({ ...billTo, email: e.target.value }); setDirty(true); }} />
              </fieldset>

              {draft && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block text-[10px] uppercase tracking-[0.16em] text-ink-400">Période (facultatif)
                    <input className={`${input} mt-1 normal-case tracking-normal`} value={period}
                      onChange={(e) => { setPeriod(e.target.value); setDirty(true); }} />
                  </label>
                  <label className="block text-[10px] uppercase tracking-[0.16em] text-ink-400">Échéance (vide : automatique)
                    <input type="date" className={`${input} mt-1`} value={due}
                      onChange={(e) => { setDue(e.target.value); setDirty(true); }} />
                  </label>
                </div>
              )}

              {/* — Les lignes — */}
              <div>
                <p className="mb-2 text-[10px] uppercase tracking-[0.16em] text-ink-400">Lignes</p>
                <ul className="space-y-3">
                  {lines.map((l, i) => (
                    <li key={i} className="space-y-2 border border-gold-300/40 bg-linen-100/60 p-3">
                      <div className="grid gap-2 sm:grid-cols-[9rem_1fr]">
                        <input type="date" aria-label="Date" className={input} disabled={!draft} value={l.date} onChange={(e) => edit(i, { date: e.target.value })} />
                        <input aria-label="Libellé" className={input} disabled={!draft} value={l.label} onChange={(e) => edit(i, { label: e.target.value })} />
                      </div>
                      <input aria-label="Détail" placeholder="Détail" className={input} disabled={!draft} value={l.detail} onChange={(e) => edit(i, { detail: e.target.value })} />
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                        <label className="text-[10px] uppercase tracking-[0.12em] text-ink-400">{l.unit === "h" ? "Heures" : "Quantité"}
                          <input inputMode="decimal" className={`${input} mt-0.5`} disabled={!draft} value={l.qty} onChange={(e) => edit(i, { qty: e.target.value }, true)} />
                        </label>
                        <label className="text-[10px] uppercase tracking-[0.12em] text-ink-400">Unité
                          <select className={`${input} mt-0.5`} disabled={!draft} value={l.unit} onChange={(e) => edit(i, { unit: e.target.value as EditLine["unit"] }, true)}>
                            <option value="">—</option><option value="h">heure</option><option value="u">pièce</option>
                          </select>
                        </label>
                        <label className="text-[10px] uppercase tracking-[0.12em] text-ink-400">Taux ($)
                          <input inputMode="decimal" className={`${input} mt-0.5`} disabled={!draft} value={l.rate} onChange={(e) => edit(i, { rate: e.target.value }, true)} />
                        </label>
                        <label className="text-[10px] uppercase tracking-[0.12em] text-ink-400">Montant ($)
                          <input inputMode="decimal" className={`${input} mt-0.5`} disabled={!draft} value={l.amount} onChange={(e) => edit(i, { amount: e.target.value })} />
                        </label>
                      </div>
                      {/* Les pièces repassées : une information, sous la ligne. */}
                      {l.pieces.map((e, k) => (
                        <div key={k} className="border-l-2 border-gold-300 bg-linen-50 px-3 py-2">
                          {l.pieces.length > 1 && e.date && <p className="mb-1 text-[0.76rem] text-ink-500">Visite du {longDate(e.date)}</p>}
                          {draft ? (
                            <PiecesFields idPrefix={`line-${i}-${k}`} value={e.draft}
                              onChange={(d) => edit(i, { pieces: l.pieces.map((x, j) => (j === k ? { ...x, draft: d } : x)) })} />
                          ) : (
                            <p className="text-[0.8rem] text-ink-600">{(() => { const p = piecesFromDraft(e.draft); return p ? piecesText(p) : "—"; })()}</p>
                          )}
                        </div>
                      ))}
                      {draft && l.pieces.length === 0 && l.date && (
                        <button type="button" onClick={() => edit(i, { pieces: [{ date: l.date || null, draft: {} }] })}
                          className="mr-4 text-[10px] uppercase tracking-[0.14em] text-gold-700 hover:underline">Ajouter les pièces repassées</button>
                      )}
                      {draft && lines.length > 1 && (
                        <button type="button" onClick={() => { setLines(lines.filter((_, j) => j !== i)); setDirty(true); }}
                          className="text-[10px] uppercase tracking-[0.14em] text-ink-400 hover:text-[#8E332C]">Retirer la ligne</button>
                      )}
                    </li>
                  ))}
                </ul>
                {draft && (
                  <button type="button" onClick={() => { setLines([...lines, { date: "", label: "", detail: "", qty: "", unit: "", rate: "", amount: "", pieces: [] }]); setDirty(true); }}
                    className="mt-3 text-[10px] uppercase tracking-[0.14em] text-gold-700 hover:underline">Ajouter une ligne</button>
                )}
                <p className="mt-3 text-right text-[0.95rem] text-ink-800">Total : <strong className="font-medium tabular-nums">{money(draft ? total : inv.totalCents)}</strong>
                  {draft && <span className="block text-[0.74rem] text-ink-400">Avant taxes, si elles sont activées.</span>}
                </p>
              </div>

              <label className="block text-[10px] uppercase tracking-[0.16em] text-ink-400">Note sur la facture
                <textarea rows={2} className={`${input} mt-1 normal-case tracking-normal`} disabled={!draft} value={note}
                  onChange={(e) => { setNote(e.target.value); setDirty(true); }} />
              </label>

              {/* — Les gestes — */}
              <div className="space-y-3 border-t border-gold-300/40 pt-4">
                <div className="flex flex-wrap gap-2">
                  {draft && (
                    <button type="button" onClick={save} disabled={!dirty || busy !== null} className={`${btn} border-gold-300 text-ink-600 hover:text-gold-700`}>
                      {busy === "save" ? "Enregistrement…" : "Enregistrer le brouillon"}
                    </button>
                  )}
                  {inv.status !== "cancelled" && (
                    <button type="button" onClick={() => setConfirm("send")} disabled={busy !== null || (draft && !valid)}
                      className={`${btn} border-ink-800 bg-ink-800 text-linen-50 hover:bg-ink-700`}>
                      {busy === "send" ? "Envoi…" : inv.sentAt ? "Renvoyer la facture" : "Envoyer la facture"}
                    </button>
                  )}
                  <button type="button" onClick={() => (draft ? setConfirm("download") : download())} disabled={busy !== null || (draft && !valid)}
                    className={`${btn} border-gold-500 text-gold-700 hover:bg-gold-300/10`}>
                    Télécharger le PDF
                  </button>
                  {(inv.status === "issued" || inv.status === "sent") && (
                    <button type="button" onClick={() => setPaying((v) => !v)} className={`${btn} border-gold-500 text-gold-700 hover:bg-gold-300/10`}>
                      Marquer comme payée
                    </button>
                  )}
                  {inv.status === "paid" && (
                    <button type="button" onClick={() => act("receipt", { action: "receipt", id }, "La confirmation de paiement est partie au client.")} disabled={busy !== null}
                      className={`${btn} border-gold-500 text-gold-700 hover:bg-gold-300/10`}>
                      {busy === "receipt" ? "Envoi…" : inv.receiptSentAt ? "Renvoyer la confirmation de paiement" : "Envoyer la confirmation de paiement"}
                    </button>
                  )}
                  {inv.status === "paid" && (
                    <button type="button" onClick={() => act("unpaid", { action: "unpaid", id }, "Paiement retiré.")} disabled={busy !== null}
                      className={`${btn} border-gold-300 text-ink-500 hover:text-ink-800`}>Retirer le paiement</button>
                  )}
                </div>

                {paying && (
                  <div className="space-y-2 border border-gold-300/60 bg-linen-100 p-3">
                    <span className="flex flex-wrap gap-4">
                      {(["cash", "interac", "card", "other"] as PaymentMethod[]).map((m) => (
                        <label key={m} className="flex items-center gap-2">
                          <input type="radio" name={`m-${id}`} checked={payMethod === m} onChange={() => setPayMethod(m)} className="h-4 w-4 accent-[#866836]" />
                          {METHOD_LABELS[m].fr[0].toUpperCase() + METHOD_LABELS[m].fr.slice(1)}
                        </label>
                      ))}
                    </span>
                    <label className="flex items-center gap-2">Le
                      <input type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} className="border border-gold-300 bg-linen-50 px-2 py-1" />
                    </label>
                    <label className="flex items-start gap-2">
                      <input type="checkbox" checked={sendReceipt} onChange={(e) => setSendReceipt(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[#866836]" />
                      <span>
                        Envoyer la confirmation de paiement au client
                        <span className="block text-[0.74rem] text-ink-400">Un courriel : le montant reçu, le moyen, la date de réception, et la facture acquittée jointe ; copie à contact@nivexrepassage.ca.</span>
                      </span>
                    </label>
                    <button type="button" onClick={paid} disabled={busy !== null}
                      className={`${btn} border-ink-800 bg-ink-800 text-linen-50 hover:bg-ink-700`}>{busy === "paid" ? "…" : "Confirmer le paiement"}</button>
                  </div>
                )}

                {confirm && (
                  <div className="space-y-2 border border-gold-500 bg-linen-100 p-3">
                    <p className="text-ink-700">
                      {confirm === "send"
                        ? `La facture part à ${billTo.email}, avec une copie à contact@nivexrepassage.ca.${draft ? " Elle reçoit son numéro et ne se modifie plus." : ""}`
                        : confirm === "download"
                          ? "La facture reçoit son numéro et ne se modifie plus. Rien n'est envoyé."
                          : "La facture garde son numéro et passe à « Annulée ». Elle ne se supprime pas."}
                    </p>
                    <span className="flex gap-3">
                      <button type="button" onClick={confirm === "send" ? send : confirm === "download" ? download
                        : async () => { setConfirm(null); await act("cancel", { action: "cancel", id }, "Facture annulée."); }}
                        className={`${btn} border-ink-800 bg-ink-800 text-linen-50 hover:bg-ink-700`}>Confirmer</button>
                      <button type="button" onClick={() => setConfirm(null)} className="text-[10px] uppercase tracking-[0.14em] text-ink-400 hover:text-ink-700">Retour</button>
                    </span>
                  </div>
                )}

                {msg && <p role={msg.ok ? "status" : "alert"} className={`text-[0.82rem] ${msg.ok ? "text-gold-700" : "text-[#8E332C]"}`}>{msg.text}</p>}

                <div className="flex flex-wrap gap-4 pt-1">
                  {draft && (
                    <button type="button" onClick={() => act("refill", { action: "refill", id }, "Lignes reprises de la séance.")} disabled={busy !== null}
                      className="text-[10px] uppercase tracking-[0.14em] text-ink-400 underline decoration-gold-300 underline-offset-4 hover:text-ink-700">
                      Reprendre les lignes de la séance
                    </button>
                  )}
                  {draft && (
                    <button type="button" onClick={async () => {
                      if (!window.confirm("Supprimer ce brouillon ? Il n'a pas de numéro.")) return;
                      const r = await invoicePost({ action: "cancel", id });
                      if (r.status === 200) { router.refresh(); onClose(); } else setMsg({ ok: false, text: invoiceError(r.d?.error as string) });
                    }} className="text-[10px] uppercase tracking-[0.14em] text-ink-400 underline decoration-gold-300 underline-offset-4 hover:text-[#8E332C]">
                      Supprimer le brouillon
                    </button>
                  )}
                  {(inv.status === "issued" || inv.status === "sent") && (
                    <button type="button" onClick={() => setConfirm("cancel")}
                      className="text-[10px] uppercase tracking-[0.14em] text-ink-400 underline decoration-gold-300 underline-offset-4 hover:text-[#8E332C]">
                      Annuler la facture
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* — L'aperçu du PDF, tel qu'il partira. — */}
            <div className="min-w-0">
              <div className="mb-2 flex items-center justify-between text-[10px] uppercase tracking-[0.16em] text-ink-400">
                <span>Aperçu{dirty ? " (enregistrez pour le mettre à jour)" : ""}</span>
                <a href={`/api/admin/invoices/${id}/pdf?v=${version}`} target="_blank" rel="noopener noreferrer" className="text-gold-700 hover:underline">
                  Ouvrir le PDF
                </a>
              </div>
              <iframe key={version} title="Aperçu de la facture" src={`/api/admin/invoices/${id}/pdf?v=${version}#view=FitH`}
                className="h-[70vh] w-full border border-gold-300/50 bg-white lg:h-[82vh]" />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/* ============================ Les pièces repassées ============================ */

/** Les champs tels qu'on les tape : du texte, nettoyé à l'envoi (`cleanPieces`). */
export type PiecesDraft = Partial<Record<PieceCategory | "otherText", string>>;

export function piecesDraft(p: Pieces | null | undefined): PiecesDraft {
  const d: PiecesDraft = {};
  if (!p) return d;
  for (const c of PIECE_CATEGORIES) if (p[c]) d[c] = String(p[c]);
  if (p.otherText) d.otherText = p.otherText;
  return d;
}

export function piecesFromDraft(d: PiecesDraft): Pieces | null {
  return cleanPieces(Object.fromEntries(Object.entries(d).map(([k, v]) => [k, k === "otherText" ? v : Number(String(v).replace(",", "."))])));
}

/**
 * Les pièces repassées par catégorie (2 décembre 2026) : toutes facultatives,
 * le total se calcule seul. Une information pour la facture : le prix n'en
 * dépend pas.
 */
export function PiecesFields({ value, onChange, idPrefix }: {
  value: PiecesDraft; onChange: (d: PiecesDraft) => void; idPrefix: string;
}) {
  const total = piecesTotal(piecesFromDraft(value));
  const input = "mt-0.5 block w-full border border-gold-300 bg-linen-50 px-2 py-1.5 text-[0.85rem] text-ink-800";
  return (
    <fieldset className="text-[0.8rem] text-ink-700">
      <legend className="mb-1">Pièces repassées <span className="text-ink-400">(facultatif)</span></legend>
      <span className="grid grid-cols-3 gap-2 sm:grid-cols-7">
        {PIECE_CATEGORIES.map((c) => (
          <label key={c} htmlFor={`${idPrefix}-${c}`} className="block text-[10px] uppercase tracking-[0.1em] text-ink-400">
            {PIECE_LABELS[c].fr}
            <input id={`${idPrefix}-${c}`} type="number" min={0} max={999} inputMode="numeric" value={value[c] ?? ""}
              onChange={(e) => onChange({ ...value, [c]: e.target.value })} className={input} />
          </label>
        ))}
      </span>
      <label htmlFor={`${idPrefix}-otherText`} className="mt-2 block text-[10px] uppercase tracking-[0.1em] text-ink-400">
        Autres, à préciser
        <input id={`${idPrefix}-otherText`} maxLength={PIECES_TEXT_MAX} placeholder="3 polos, 1 jupe" value={value.otherText ?? ""}
          onChange={(e) => onChange({ ...value, otherText: e.target.value })} className={`${input} normal-case tracking-normal`} />
      </label>
      <span className="mt-1 block text-[0.76rem] text-ink-500">
        {total > 0 ? `Total : ${total} pièce${total > 1 ? "s" : ""}.` : "Aucune pièce inscrite."} Le prix n&apos;en dépend pas.
      </span>
    </fieldset>
  );
}
