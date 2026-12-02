"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { InvoiceAction, PiecesFields, invoiceError, piecesDraft, piecesFromDraft } from "./invoices";
import type { AdminInvoice, AdminProClient, AdminProSession } from "./types";
import { dollarsText, parseDollars } from "./inputs";
import { PRO_EMAIL_KIND, actualMinutes, amountCents, hoursText } from "@/lib/pro-shared";
import { CONTACT_EMAIL } from "@/lib/brand";
import { dateKey, toWall } from "@/lib/time";

/*
 * Les séances NIVEX Pro en atelier, dans l'admin (1er décembre 2026) : la
 * carte d'une séance (onglets Rendez-vous et Entreprises) et le formulaire
 * « Nouvelle séance entreprise ». Elles se distinguent des séances à domicile
 * par l'encre : bande à gauche et étiquette « Entreprise » en noir chaud, là
 * où les rendez-vous à domicile gardent l'or. La charte n'a pas d'autre
 * couleur à leur donner.
 */

export const money = (cents: number) =>
  new Intl.NumberFormat("fr-CA", { style: "currency", currency: "CAD", minimumFractionDigits: cents % 100 === 0 ? 0 : 2 }).format(cents / 100);

export function when(iso: string, tz: string) {
  return new Intl.DateTimeFormat("fr-CA", {
    timeZone: tz, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
  }).format(new Date(iso));
}

/** « 18:15 », pour un champ d'heure. */
export function hmInput(iso: string, tz: string) {
  const w = toWall(new Date(iso), tz);
  return `${String(w.hour).padStart(2, "0")}:${String(w.minute).padStart(2, "0")}`;
}

/** « 18 h 15 », pour lire. */
function hm(iso: string, tz: string) {
  const w = toWall(new Date(iso), tz);
  return w.minute ? `${w.hour} h ${String(w.minute).padStart(2, "0")}` : `${w.hour} h`;
}

export function day(iso: string, tz: string) {
  return new Intl.DateTimeFormat("fr-CA", { timeZone: tz, weekday: "short", day: "numeric", month: "short" }).format(new Date(iso));
}

export const spanText = (s: { startsAt: string; endsAt: string }, tz: string) =>
  `${day(s.startsAt, tz)}, ${hm(s.startsAt, tz)} – ${hm(s.endsAt, tz)}`;

const minutesBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 60_000);

type Reply = { status: number; d: Record<string, unknown> | null };

export async function post(body: Record<string, unknown>): Promise<Reply> {
  try {
    const res = await fetch("/api/admin/pro", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    });
    return { status: res.status, d: await res.json().catch(() => null) };
  } catch {
    return { status: 0, d: null };
  }
}

const ERRORS: Record<string, string> = {
  too_short: "Une séance dure au moins 30 minutes, et finit le même jour que son début.",
  too_long: "Une séance ne dépasse pas 16 heures.",
  too_many: "Une série compte au plus 53 semaines, soit un an.",
  until_before: "La date de fin de la série précède la première séance.",
  rate: "Indiquez le montant convenu.",
  has_upcoming: "Cette entreprise a encore des séances à venir : annulez-les d'abord.",
  not_found: "Introuvable : la page n'est plus à jour. Rechargez-la.",
  cancelled: "Cette séance est annulée.",
  nothing: "Rien à envoyer : aucune séance à venir à annoncer.",
  google: "Google n'est pas branché : le courriel ne peut pas partir. Voyez l'onglet Connexion.",
  send: "Le courriel n'est pas parti. Réessayez dans un instant.",
  calendar: "L'agenda Google a refusé. Réessayez dans un instant.",
  invalid: "Vérifiez les champs : une valeur n'est pas valable.",
};

/** La phrase d'un refus, ou `null` quand c'est un conflit ou un avertissement, que l'appelant liste. */
export function errorText(r: Reply): string {
  if (r.status === 0) return "Le site n'a pas répondu. Réessayez.";
  if (r.status === 401) return "Votre session a expiré : reconnectez-vous.";
  const code = String(r.d?.error ?? "");
  return ERRORS[code] ?? "L'enregistrement n'a pas abouti. Réessayez.";
}

/** Ce qu'il faut dire après un geste réussi : le courriel, l'agenda. */
export function outcome(d: Record<string, unknown> | null, notify: boolean): string[] {
  const out: string[] = [];
  if (notify) {
    if (d?.emailed === true) out.push(`Le contact a reçu le courriel, avec une copie cachée à ${CONTACT_EMAIL}.`);
    else if (d?.emailed === false) out.push(`${ERRORS[String(d?.emailError ?? "send")] ?? ERRORS.send} « Envoyer la confirmation » le renverra.`);
  }
  const failed = Number(d?.calendarFailed ?? 0);
  if (failed > 0) {
    out.push(`L'agenda Google n'a pas suivi pour ${failed === 1 ? "une séance" : `${failed} séances`} : la tâche du matin réessaie, et « Remettre dans l'agenda » aussi.`);
  }
  return out;
}

function Problems({ conflicts, warnings }: { conflicts: string[]; warnings: string[] }) {
  if (conflicts.length === 0 && warnings.length === 0) return null;
  return (
    <div role="alert" className="border border-[#B4453C]/40 bg-[#B4453C]/5 px-4 py-3 text-[0.82rem] leading-relaxed text-[#8E332C]">
      {conflicts.length > 0 && <p className="font-medium">Impossible : ces heures sont déjà prises.</p>}
      {conflicts.length === 0 && <p className="font-medium">À vérifier avant d&apos;inscrire :</p>}
      <ul className="mt-1.5 list-disc space-y-1 pl-5">
        {[...conflicts, ...warnings].map((x, i) => <li key={i}>{x}</li>)}
      </ul>
    </div>
  );
}

export function Line({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-0.5 sm:grid-cols-[8rem_1fr] sm:gap-4">
      <span className="text-[10px] uppercase tracking-[0.16em] text-ink-400">{label}</span>
      <span className="text-ink-700">{children}</span>
    </div>
  );
}

const smallButton = "border border-gold-300/70 px-3 py-2 text-[10px] uppercase tracking-[0.14em] text-ink-600 transition-colors hover:border-gold-500 hover:text-gold-700 disabled:opacity-40";
const inkButton = "bg-ink-800 px-5 py-2.5 text-[10px] uppercase tracking-[0.16em] text-linen-50 transition-colors hover:bg-ink-700 disabled:opacity-40";

/* ============================ Le formulaire ============================ */

/**
 * « Nouvelle séance entreprise » : l'entreprise, le jour, les heures, le
 * tarif (celui de la fiche, modifiable), des notes, et « Répéter chaque
 * semaine » jusqu'à une date. « Avertir le client » est cochée.
 */
/** Ce que « Envoyer la facture : oui » a fait quand la séance s'est terminée. */
export function invoiceOutcome(d: Record<string, unknown> | null): string[] {
  const inv = d?.invoice as { number: string | null; sent: boolean; error: string | null } | null | undefined;
  if (!inv) return [];
  if (inv.sent) return [`Facture ${inv.number} envoyée au contact, avec une copie à ${CONTACT_EMAIL}.`];
  return [`La facture n'est pas partie : ${invoiceError(inv.error)}`];
}

export function ProSessionForm({
  clients, timezone, clientId, onClose,
}: {
  clients: AdminProClient[]; timezone: string; clientId?: string; onClose: () => void;
}) {
  const router = useRouter();
  const first = clients.find((c) => c.id === clientId) ?? clients[0];
  const [client, setClient] = useState(first?.id ?? "");
  const [date, setDate] = useState(() => dateKey(new Date(), timezone));
  const [start, setStart] = useState("18:00");
  const [end, setEnd] = useState("22:00");
  const [rate, setRate] = useState(first ? dollarsText(first.rateCents) : "");
  const [notes, setNotes] = useState("");
  const [repeat, setRepeat] = useState(false);
  const [until, setUntil] = useState("");
  const [notify, setNotify] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflicts, setConflicts] = useState<string[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [done, setDone] = useState<string[] | null>(null);

  if (clients.length === 0) {
    return (
      <div className="border border-ink-800/20 bg-linen-50 px-5 py-5 text-[0.88rem] text-ink-600">
        Aucune entreprise : créez d&apos;abord sa fiche dans l&apos;onglet Entreprises.
        <button type="button" onClick={onClose} className="ml-3 text-[10px] uppercase tracking-[0.16em] text-ink-400 underline">Fermer</button>
      </div>
    );
  }

  function pick(id: string) {
    setClient(id);
    const c = clients.find((x) => x.id === id);
    if (c) setRate(dollarsText(c.rateCents));
  }

  async function submit(force = false) {
    setError(null);
    setConflicts([]);
    if (!force) setWarnings([]);
    const cents = parseDollars(rate);
    if (!cents) { setError("Indiquez le tarif horaire, par exemple 35 ou 32,50."); return; }
    if (repeat && !until) { setError("Choisissez la dernière date de la série."); return; }
    setBusy(true);
    const r = await post({
      action: "session.create", clientId: client, date, start, end, rateCents: cents,
      notes: notes.trim() || null, repeatUntil: repeat ? until : null, notify, force,
    });
    setBusy(false);
    if (r.status === 200 && r.d?.ok) {
      const n = Array.isArray(r.d.ids) ? r.d.ids.length : 1;
      setDone([n > 1 ? `${n} séances inscrites.` : "Séance inscrite.", ...outcome(r.d, notify)]);
      router.refresh();
      return;
    }
    if (r.d?.error === "conflict") setConflicts((r.d.conflicts as string[]) ?? []);
    else if (r.d?.error === "warning") setWarnings((r.d.warnings as string[]) ?? []);
    else setError(errorText(r));
  }

  if (done) {
    return (
      <div role="status" className="border border-ink-800/25 border-l-[3px] border-l-ink-800 bg-linen-50 px-5 py-5 text-[0.88rem] text-ink-700">
        {done.map((x, i) => <p key={i} className={i ? "mt-1.5 text-ink-500" : "font-medium"}>{x}</p>)}
        <button type="button" onClick={onClose} className={`mt-4 ${smallButton}`}>Fermer</button>
      </div>
    );
  }

  return (
    <form onSubmit={(e) => { e.preventDefault(); submit(false); }}
      className="space-y-4 border border-ink-800/25 border-l-[3px] border-l-ink-800 bg-linen-50 px-5 py-6">
      <p className="text-[10px] uppercase tracking-[0.2em] text-ink-800">Nouvelle séance entreprise</p>
      <label className="block">
        <span className="label">Entreprise</span>
        <select value={client} onChange={(e) => pick(e.target.value)} className="field">
          {clients.map((c) => <option key={c.id} value={c.id}>{c.business}</option>)}
        </select>
      </label>
      <div className="grid gap-4 sm:grid-cols-3">
        <label className="block">
          <span className="label">Date</span>
          <input type="date" required value={date} onChange={(e) => setDate(e.target.value)} className="field" />
        </label>
        <label className="block">
          <span className="label">Début</span>
          <input type="time" required step={300} value={start} onChange={(e) => setStart(e.target.value)} className="field" />
        </label>
        <label className="block">
          <span className="label">Fin</span>
          <input type="time" required step={300} value={end} onChange={(e) => setEnd(e.target.value)} className="field" />
        </label>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <label className="block">
          <span className="label">Tarif ($ de l&apos;heure)</span>
          <input inputMode="decimal" required value={rate} onChange={(e) => setRate(e.target.value)} className="field" />
        </label>
        <label className="block sm:col-span-2">
          <span className="label">Notes</span>
          <input value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} className="field" />
        </label>
      </div>
      <div>
        <label className="flex items-center gap-2.5 text-[0.85rem] text-ink-700">
          <input type="checkbox" checked={repeat} onChange={(e) => setRepeat(e.target.checked)} className="h-4 w-4 accent-[#1F1B16]" />
          Répéter chaque semaine
        </label>
        {repeat && (
          <label className="mt-3 block sm:w-1/3">
            <span className="label">Jusqu&apos;au (compris)</span>
            <input type="date" required min={date} value={until} onChange={(e) => setUntil(e.target.value)} className="field" />
          </label>
        )}
        {repeat && (
          <p className="mt-1.5 text-[0.74rem] text-ink-400">Le même jour de la semaine, aux mêmes heures, jusqu&apos;à cette date. Un an au plus.</p>
        )}
      </div>
      <div>
        <label className="flex items-center gap-2.5 text-[0.85rem] text-ink-700">
          <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} className="h-4 w-4 accent-[#866836]" />
          Avertir le client
        </label>
        <p className="mt-1 text-[0.74rem] text-ink-400">
          {notify
            ? `Le contact reçoit un seul courriel avec toutes les dates ; copie cachée à ${CONTACT_EMAIL}. Pas de texto.`
            : "Le contact ne reçoit rien. « Envoyer la confirmation », sur la séance, lui écrira une seule fois."}
        </p>
      </div>
      <Problems conflicts={conflicts} warnings={warnings} />
      {error && <p role="alert" className="text-[0.82rem] text-[#8E332C]">{error}</p>}
      <div className="flex flex-wrap items-center gap-3">
        {warnings.length > 0 && conflicts.length === 0 ? (
          <button type="button" onClick={() => submit(true)} disabled={busy} className={inkButton}>
            {busy ? "Inscription…" : "Inscrire quand même"}
          </button>
        ) : (
          <button type="submit" disabled={busy} className={inkButton}>{busy ? "Inscription…" : "Inscrire"}</button>
        )}
        <button type="button" onClick={onClose} className="text-[10px] uppercase tracking-[0.16em] text-ink-400 hover:text-ink-700">Fermer</button>
      </div>
    </form>
  );
}

/* ============================ La carte ============================ */

/**
 * Une séance NIVEX Pro : repliée, l'entreprise, le jour et les heures ;
 * ouverte, l'atelier, les heures réelles, le dernier courriel au contact,
 * et les gestes — modifier, annuler, envoyer la confirmation, cette séance
 * ou toute la série.
 */
export function ProSessionCard({ s, client, tz, invoice }: {
  s: AdminProSession; client?: AdminProClient; tz: string;
  /** La facture en cours qui porte cette séance, seule ou avec sa semaine. */
  invoice?: AdminInvoice;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"view" | "edit" | "cancel">("view");
  const cancelled = s.status === "cancelled";
  const series = Boolean(s.seriesId) && s.seriesCount > 1;
  const done = actualMinutes({
    actualStart: s.actualStart ? new Date(s.actualStart) : null, actualEnd: s.actualEnd ? new Date(s.actualEnd) : null,
  });

  /* — Les gestes qui écrivent — */
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; lines: string[] } | null>(null);
  const [conflicts, setConflicts] = useState<string[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);

  const [scope, setScope] = useState<"one" | "series">("one");
  const [date, setDate] = useState(() => dateKey(new Date(s.startsAt), tz));
  const [start, setStart] = useState(() => hmInput(s.startsAt, tz));
  const [end, setEnd] = useState(() => hmInput(s.endsAt, tz));
  const [rate, setRate] = useState(() => dollarsText(s.rateCents));
  const [notes, setNotes] = useState(s.notes ?? "");
  /* « Avertir le client » : décochée pour une modification, cochée pour une annulation (2 décembre 2026). */
  const [notify, setNotify] = useState(false);
  const [arrival, setArrival] = useState(() => (s.actualStart ? hmInput(s.actualStart, tz) : ""));
  const [departure, setDeparture] = useState(() => (s.actualEnd ? hmInput(s.actualEnd, tz) : ""));
  const [pieces, setPieces] = useState(() => piecesDraft(s.pieces));

  async function act(name: string, body: Record<string, unknown>, success: (d: Record<string, unknown> | null) => string[]) {
    setBusy(name);
    setMessage(null);
    setConflicts([]);
    if (!body.force) setWarnings([]);
    const r = await post(body);
    setBusy(null);
    if (r.status === 200 && r.d?.ok) {
      setMessage({ ok: true, lines: success(r.d) });
      setMode("view");
      router.refresh();
      return;
    }
    if (r.d?.error === "conflict") setConflicts((r.d.conflicts as string[]) ?? []);
    else if (r.d?.error === "warning") setWarnings((r.d.warnings as string[]) ?? []);
    else setMessage({ ok: false, lines: [errorText(r)] });
  }

  function save(force = false) {
    const cents = parseDollars(rate);
    if (!cents) { setMessage({ ok: false, lines: ["Indiquez le tarif horaire, par exemple 35 ou 32,50."] }); return; }
    act("edit", {
      action: "session.update", id: s.id, scope, date: scope === "one" ? date : undefined, start, end,
      rateCents: cents, notes: notes.trim() || null, notify, force,
    }, (d) => [scope === "series" ? "La série est modifiée." : "La séance est modifiée.", ...outcome(d, notify)]);
  }

  const maps = `https://maps.google.com/?q=${encodeURIComponent(s.address)}`;

  return (
    <li className={`border border-ink-800/25 border-l-[3px] border-l-ink-800 bg-linen-50 transition-opacity ${cancelled ? "opacity-60" : ""}`}>
      <button onClick={() => setOpen((v) => !v)} aria-expanded={open}
        className="flex w-full items-center gap-4 px-5 py-4 text-left transition-colors hover:bg-linen-100">
        <div className="min-w-0 flex-1">
          <p className={`text-[0.95rem] text-ink-800 ${cancelled ? "line-through" : ""}`}>
            {s.business}
            {series && <span className="ml-2 text-[11px] uppercase tracking-wider text-ink-400">Série</span>}
          </p>
          <p className="mt-0.5 text-[0.82rem] text-ink-500">
            {spanText(s, tz)} · {hoursText(minutesBetween(s.startsAt, s.endsAt))}
          </p>
        </div>
        {s.behind && (
          <span title="Le contact n'a pas l'horaire actuel" className="flex-none border border-[#B4453C]/50 px-2 py-1 text-[9px] uppercase tracking-[0.14em] text-[#8E332C]">
            Non averti
          </span>
        )}
        <span className="flex-none bg-ink-800 px-2 py-1 text-[9px] uppercase tracking-[0.14em] text-linen-50">Entreprise</span>
        <span className="hidden text-[0.85rem] tabular-nums text-ink-600 sm:block">{money(s.rateCents)} / h</span>
        <span aria-hidden="true" className={`text-ink-600 transition-transform duration-500 ${open ? "rotate-180" : ""}`}>⌄</span>
      </button>

      {open && (
        <div className="space-y-3 border-t border-ink-800/15 px-5 py-5 text-[0.85rem]">
          <Line label="Atelier"><a href={maps} target="_blank" rel="noopener noreferrer" className="text-gold-700 hover:underline">{s.address}</a></Line>
          {client && (
            <Line label="Contact">
              {client.contactName} ·{" "}
              <a href={`tel:${client.phone.replace(/[^\d+]/g, "")}`} className="text-gold-700 hover:underline">{client.phone}</a> ·{" "}
              <a href={`mailto:${client.email}`} className="break-all text-gold-700 hover:underline">{client.email}</a>
            </Line>
          )}
          <Line label="Tarif">{money(s.rateCents)} de l&apos;heure</Line>
          {series && (
            <Line label="Série">
              {s.seriesCount} séances confirmées chaque semaine
              {s.seriesLast && <>, jusqu&apos;au {day(s.seriesLast, tz)}</>}
            </Line>
          )}
          {s.notes && <Line label="Notes"><span className="italic">{s.notes}</span></Line>}
          <Line label="Agenda">
            {cancelled ? "Retirée de l'agenda" : s.inCalendar && s.calendarOk ? "Inscrite dans l'agenda Google" : (
              <span className="text-[#8E332C]">
                Agenda à mettre à jour
                <button type="button" disabled={busy !== null}
                  onClick={() => act("calendar", { action: "session.calendar", id: s.id }, () => ["L'agenda est à jour."])}
                  className={`ml-3 ${smallButton}`}>
                  {busy === "calendar" ? "…" : s.inCalendar ? "Remettre à l'heure" : "Remettre dans l'agenda"}
                </button>
              </span>
            )}
          </Line>

          {!cancelled && (
            <Line label="Heures réelles">
              <span className="flex flex-wrap items-center gap-2">
                <input type="time" aria-label="Arrivée" value={arrival} onChange={(e) => setArrival(e.target.value)} className="field !w-auto !py-1.5" />
                <span className="text-ink-400">à</span>
                <input type="time" aria-label="Départ" value={departure} onChange={(e) => setDeparture(e.target.value)} className="field !w-auto !py-1.5" />
                <button type="button" disabled={busy !== null || Boolean(arrival) !== Boolean(departure)}
                  onClick={() => act("actual", { action: "session.actual", id: s.id, arrival: arrival || null, departure: departure || null, pieces: piecesFromDraft(pieces) },
                    (d) => [arrival ? "Heures réelles enregistrées : la séance est terminée." : "Heures réelles effacées.", ...invoiceOutcome(d)])}
                  className={smallButton}>
                  {busy === "actual" ? "…" : "Enregistrer"}
                </button>
              </span>
              <span className="mt-1 block text-[0.76rem] text-ink-400">
                {done !== null
                  ? `${hoursText(done)} faites, soit ${money(amountCents(done, s.rateCents))} à ${money(s.rateCents)} de l'heure.`
                  : "L'arrivée et le départ, pour le total de la semaine dans la fiche de l'entreprise."}
              </span>
              <span className="mt-3 block">
                <PiecesFields idPrefix={`pro-${s.id}`} value={pieces} onChange={setPieces} />
                <span className="mt-1 block text-[0.74rem] text-ink-400">Enregistrées avec les heures, par le même bouton ; elles paraissent sur la facture.</span>
              </span>
            </Line>
          )}

          {/* La facture (1er décembre 2026) : une séance commencée, seule, ou
              sa semaine depuis la fiche de l'entreprise. */}
          {!cancelled && (!s.upcoming || done !== null || invoice) && (
            <Line label="Facture">
              <InvoiceAction source={{ kind: "pro", sessionIds: invoice?.proSessionIds ?? [s.id] }} invoice={invoice} />
              {invoice && invoice.proSessionIds.length > 1 && (
                <span className="mt-1 block text-[0.74rem] text-ink-400">Avec {invoice.proSessionIds.length - 1} autre{invoice.proSessionIds.length > 2 ? "s" : ""} séance{invoice.proSessionIds.length > 2 ? "s" : ""} de la semaine.</span>
              )}
            </Line>
          )}

          <Line label="Courriel au contact">
            <span className="block">
              {s.clientEmailedAt
                ? `${when(s.clientEmailedAt, tz)} · ${PRO_EMAIL_KIND[s.clientEmailKind ?? ""] ?? "courriel"}`
                : "Aucun courriel envoyé au contact"}
            </span>
            {s.behind && (
              <span className="mt-0.5 block text-[0.8rem] text-[#8E332C]">
                {cancelled
                  ? "Le contact n'est pas averti de l'annulation."
                  : s.clientEmailedFor && s.clientEmailKind !== "cancelled"
                    ? `Le contact n'a pas l'horaire actuel : son dernier courriel annonçait ${spanText({ startsAt: s.clientEmailedFor, endsAt: s.clientEmailedEnd ?? s.endsAt }, tz)}.`
                    : "Le contact n'a reçu aucun courriel avec cet horaire."}
              </span>
            )}
            {s.upcoming && (
              <span className="mt-2 flex flex-wrap gap-2">
                <button type="button" disabled={busy !== null}
                  onClick={() => act("confirm", { action: "session.confirm", id: s.id, scope: "one" },
                    () => [`C'est parti : le contact a reçu le courriel, avec une copie cachée à ${CONTACT_EMAIL}.`])}
                  className={s.behind ? `${smallButton} !border-gold-500 !text-gold-700` : smallButton}>
                  {busy === "confirm" ? "Envoi…" : "Envoyer la confirmation"}
                </button>
                {series && (
                  <button type="button" disabled={busy !== null}
                    onClick={() => act("confirmSeries", { action: "session.confirm", id: s.id, scope: "series" },
                      () => [`C'est parti : un seul courriel pour toute la série, avec une copie cachée à ${CONTACT_EMAIL}.`])}
                    className={smallButton}>
                    {busy === "confirmSeries" ? "Envoi…" : "Envoyer pour toute la série"}
                  </button>
                )}
              </span>
            )}
            {s.upcoming && (
              <span className="mt-1 block text-[0.74rem] text-ink-400">Un seul courriel avec l&apos;horaire tel qu&apos;il est maintenant. Pas de texto.</span>
            )}
          </Line>

          {message && (
            <div role={message.ok ? "status" : "alert"} className={`text-[0.82rem] ${message.ok ? "text-gold-700" : "text-[#8E332C]"}`}>
              {message.lines.map((x, i) => <p key={i}>{x}</p>)}
            </div>
          )}

          {s.upcoming && !cancelled && mode === "view" && (
            <div className="flex flex-wrap gap-4 pt-2">
              <button type="button" onClick={() => {
                /* Repartir de la séance telle qu'elle est : une modification
                   précédente a pu la changer depuis l'ouverture de la carte. */
                setDate(dateKey(new Date(s.startsAt), tz)); setStart(hmInput(s.startsAt, tz)); setEnd(hmInput(s.endsAt, tz));
                setRate(dollarsText(s.rateCents)); setNotes(s.notes ?? ""); setNotify(false); setScope("one");
                setMode("edit"); setMessage(null);
              }}
                className="text-[10px] uppercase tracking-[0.16em] text-ink-600 underline decoration-gold-300 underline-offset-4 hover:text-gold-700">
                Modifier
              </button>
              <button type="button" onClick={() => { setNotify(true); setScope("one"); setMode("cancel"); setMessage(null); }}
                className="text-[10px] uppercase tracking-[0.16em] text-ink-400 underline decoration-gold-300 underline-offset-4 hover:text-[#8E332C]">
                Annuler
              </button>
            </div>
          )}

          {mode !== "view" && (
            <div className="space-y-4 border-t border-ink-800/15 pt-4">
              {series && (
                <fieldset className="flex flex-wrap gap-5 text-[0.85rem] text-ink-700">
                  <legend className="sr-only">Portée</legend>
                  <label className="flex items-center gap-2">
                    <input type="radio" name={`scope-${s.id}`} checked={scope === "one"} onChange={() => setScope("one")} className="accent-[#1F1B16]" />
                    Cette séance
                  </label>
                  <label className="flex items-center gap-2">
                    <input type="radio" name={`scope-${s.id}`} checked={scope === "series"} onChange={() => setScope("series")} className="accent-[#1F1B16]" />
                    Toute la série (séances à venir)
                  </label>
                </fieldset>
              )}

              {mode === "edit" && (
                <>
                  <div className="grid gap-4 sm:grid-cols-3">
                    {scope === "one" ? (
                      <label className="block">
                        <span className="label">Date</span>
                        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="field" />
                      </label>
                    ) : (
                      <p className="self-end pb-3 text-[0.78rem] text-ink-500">Chaque séance garde son jour.</p>
                    )}
                    <label className="block">
                      <span className="label">Début</span>
                      <input type="time" step={300} value={start} onChange={(e) => setStart(e.target.value)} className="field" />
                    </label>
                    <label className="block">
                      <span className="label">Fin</span>
                      <input type="time" step={300} value={end} onChange={(e) => setEnd(e.target.value)} className="field" />
                    </label>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-3">
                    <label className="block">
                      <span className="label">Tarif ($ de l&apos;heure)</span>
                      <input inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} className="field" />
                    </label>
                    <label className="block sm:col-span-2">
                      <span className="label">Notes</span>
                      <input value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} className="field" />
                    </label>
                  </div>
                </>
              )}

              <div>
                <label className="flex items-center gap-2.5 text-[0.85rem] text-ink-700">
                  <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} className="h-4 w-4 accent-[#866836]" />
                  Avertir le client
                </label>
                <p className="mt-1 text-[0.74rem] text-ink-400">
                  {notify
                    ? mode === "cancel"
                      ? `Le contact reçoit un seul courriel (copie cachée à ${CONTACT_EMAIL}) et un texto.`
                      : `Le contact reçoit un seul courriel ; copie cachée à ${CONTACT_EMAIL}.`
                    : "Le contact ne reçoit rien. Quand vous aurez fini, « Envoyer la confirmation » lui écrit une seule fois."}
                </p>
              </div>

              <Problems conflicts={conflicts} warnings={warnings} />

              <div className="flex flex-wrap items-center gap-3">
                {mode === "edit" ? (
                  warnings.length > 0 && conflicts.length === 0 ? (
                    <button type="button" onClick={() => save(true)} disabled={busy !== null} className={inkButton}>
                      {busy === "edit" ? "Enregistrement…" : "Enregistrer quand même"}
                    </button>
                  ) : (
                    <button type="button" onClick={() => save(false)} disabled={busy !== null} className={inkButton}>
                      {busy === "edit" ? "Enregistrement…" : "Enregistrer"}
                    </button>
                  )
                ) : (
                  <button type="button" disabled={busy !== null}
                    onClick={() => act("cancel", { action: "session.cancel", id: s.id, scope, notify },
                      (d) => [scope === "series" ? "La série est annulée." : "La séance est annulée.", ...outcome(d, notify)])}
                    className="border border-[#B4453C]/50 px-4 py-2 text-[10px] uppercase tracking-[0.16em] text-[#8E332C] transition-colors hover:bg-[#B4453C]/5 disabled:opacity-40">
                    {busy === "cancel" ? "Annulation…" : scope === "series" ? "Annuler toute la série" : "Annuler cette séance"}
                  </button>
                )}
                <button type="button" onClick={() => { setMode("view"); setConflicts([]); setWarnings([]); }}
                  className="text-[10px] uppercase tracking-[0.16em] text-ink-400 hover:text-ink-700">
                  {mode === "edit" ? "Fermer" : "Garder"}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </li>
  );
}
