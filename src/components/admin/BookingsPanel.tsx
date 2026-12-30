"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { AdminBooking, AdminInvoices, AdminPartners, AdminPro, AdminStats } from "./types";
import { PartnerLine } from "./PartnersPanel";
import { CompleteBooking, InvoiceAction } from "./invoices";
import { ProSessionCard, ProSessionForm } from "./ProSessions";
import { sessionPhases, type Phase } from "@/lib/pricing";
import { estimateRange, itemText, moneyRange } from "@/lib/items";
import { BOARD_LABELS_FR, boardNeedsContact } from "@/lib/board";
import { CLIENT_EMAIL_KIND, LEGACY_EMAIL, notifyHint } from "./client-email";

const money = (cents: number, currency: string) =>
  new Intl.NumberFormat("fr-CA", { style: "currency", currency, minimumFractionDigits: cents % 100 === 0 ? 0 : 2 }).format(cents / 100);

function when(iso: string, tz: string) {
  return new Intl.DateTimeFormat("fr-CA", {
    timeZone: tz, weekday: "short", day: "numeric", month: "short",
    hour: "2-digit", minute: "2-digit",
  }).format(new Date(iso));
}

/** « 12 h 00 », à l'heure de Montréal. */
function hm(d: Date, tz: string) {
  return new Intl.DateTimeFormat("fr-CA", { timeZone: tz, hour: "2-digit", minute: "2-digit" }).format(d);
}
const span = (p: Phase, tz: string) => `${hm(p.start, tz)} – ${hm(p.end, tz)}`;

/**
 * Les trois temps d'une séance : installation, repassage, rangement. Pour
 * un rendez-vous de l'ancien déroulement, l'installation précède l'heure
 * réservée et le rangement la suit.
 */
function Phases({ b, tz }: { b: AdminBooking; tz: string }) {
  const p = sessionPhases(new Date(b.startsAt), new Date(b.endsAt), b.setupMinutes);
  return (
    <Line label="Déroulement">
      <span className="block tabular-nums">{span(p.install, tz)} · installation{b.setupMinutes > 0 ? ", avant la séance (arrivée anticipée)" : ""}</span>
      <span className="block tabular-nums">{span(p.ironing, tz)} · repassage</span>
      <span className="block tabular-nums">{span(p.packup, tz)} · rangement{b.setupMinutes > 0 ? ", après la séance" : ""}</span>
      <span className="mt-1 block text-[0.78rem] text-ink-400">Repassage effectif : {duration(p.ironingMinutes)}</span>
    </Line>
  );
}

function duration(min: number) {
  const h = Math.floor(min / 60), m = min % 60;
  return h && m ? `${h} h ${m}` : h ? `${h} h` : `${m} min`;
}

export function BookingsPanel({
  upcoming, past, stats, timezone, pro, invoices, slotStep, partners,
}: {
  upcoming: AdminBooking[]; past: AdminBooking[]; stats: AdminStats; timezone: string; pro: AdminPro;
  invoices: AdminInvoices; slotStep: number; partners: AdminPartners;
}) {
  const [tab, setTab] = useState<"upcoming" | "past">("upcoming");
  const [addingPro, setAddingPro] = useState(false);
  /* Les séances NIVEX Pro en atelier se rangent avec les rendez-vous à
     domicile, à leur heure (1er décembre 2026) ; leur carte est à l'encre. */
  const proUpcoming = pro.sessions.filter((s) => s.upcoming);
  const proPast = pro.sessions.filter((s) => !s.upcoming).reverse().slice(0, 60);
  type Item = { kind: "home"; at: number; b: AdminBooking } | { kind: "pro"; at: number; s: AdminPro["sessions"][number] };
  const home: Item[] = (tab === "upcoming" ? upcoming : past).map((b) => ({ kind: "home", at: Date.parse(b.startsAt), b }));
  const pros: Item[] = (tab === "upcoming" ? proUpcoming : proPast).map((s) => ({ kind: "pro", at: Date.parse(s.startsAt), s }));
  const list = [...home, ...pros].sort((a, b) => (tab === "upcoming" ? a.at - b.at : b.at - a.at));
  const clients = new Map(pro.clients.map((c) => [c.id, c]));

  return (
    <div>
      <div className="grid gap-px overflow-hidden border border-gold-300/40 bg-gold-300/30 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="À venir" value={String(stats.upcoming)} />
        <Stat label="Ce mois-ci" value={String(stats.thisMonth)} />
        <Stat label="Revenus estimés (mois)" value={money(stats.monthCents, "CAD")} />
        <Stat label="Clients servis" value={String(stats.clients)} />
      </div>

      <div className="mt-10 flex items-center gap-6 border-b border-gold-300/40">
        {(["upcoming", "past"] as const).map((k) => (
          <button key={k} onClick={() => setTab(k)} aria-pressed={tab === k}
            className={`relative pb-3 text-[11px] uppercase tracking-[0.18em] transition-colors ${
              tab === k ? "text-ink-800" : "text-ink-400 hover:text-ink-600"
            }`}>
            {k === "upcoming" ? `À venir (${upcoming.length + proUpcoming.length})` : `Historique (${past.length + proPast.length})`}
            {tab === k && <span className="absolute inset-x-0 -bottom-px h-px bg-gold-500" />}
          </button>
        ))}
      </div>

      <div className="mt-6">
        {addingPro ? (
          <ProSessionForm clients={pro.clients} timezone={timezone} onClose={() => setAddingPro(false)} />
        ) : (
          <div className="flex flex-wrap items-center gap-4">
            <button type="button" onClick={() => setAddingPro(true)} disabled={pro.failed}
              className="bg-ink-800 px-5 py-2.5 text-[10px] uppercase tracking-[0.16em] text-linen-50 transition-colors hover:bg-ink-700 disabled:opacity-40">
              Nouvelle séance entreprise
            </button>
            <span className="flex items-center gap-2 text-[0.76rem] text-ink-400">
              <span aria-hidden="true" className="inline-block h-3 w-[3px] bg-ink-800" /> Entreprise
              <span aria-hidden="true" className="ml-3 inline-block h-3 w-3 border border-gold-300" /> À domicile
            </span>
          </div>
        )}
        {pro.failed && <p className="mt-2 text-[0.78rem] text-[#8E332C]">Les séances entreprises n&apos;ont pas pu être lues. Rechargez la page.</p>}
      </div>

      {list.length === 0 ? (
        <p className="py-20 text-center text-[0.9rem] text-ink-400">
          {tab === "upcoming" ? "Aucun rendez-vous à venir pour le moment." : "Aucun rendez-vous passé."}
        </p>
      ) : (
        <ul className="mt-6 space-y-3">
          {list.map((x) => x.kind === "home"
            ? <BookingCard key={x.b.id} b={x.b} tz={timezone} canCancel={tab === "upcoming"} invoices={invoices} slotStep={slotStep} partners={partners} />
            : <ProSessionCard key={x.s.id} s={x.s} client={clients.get(x.s.clientId)} tz={timezone}
                invoice={invoices.list.find((i) => i.id === invoices.proInvoiced[x.s.id])} />)}
        </ul>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-linen-50 px-6 py-7">
      <p className="text-[10px] uppercase tracking-[0.2em] text-ink-400">{label}</p>
      <p className="mt-2 font-display text-3xl font-light text-ink-800">{value}</p>
    </div>
  );
}

function BookingCard({ b, tz, canCancel, invoices, slotStep, partners }: {
  b: AdminBooking; tz: string; canCancel: boolean; invoices: AdminInvoices; slotStep: number; partners: AdminPartners;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [resending, setResending] = useState(false);
  const [resent, setResent] = useState<{ ok: boolean; error: string | null } | null>(null);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [reminders, setReminders] = useState(b.reminders);
  const [remindersBusy, setRemindersBusy] = useState(false);
  const [remindersError, setRemindersError] = useState<string | null>(null);
  /* « Avertir le client » à l'annulation : cochée par défaut (2 décembre 2026). */
  const [notifyCancel, setNotifyCancel] = useState(true);
  const [confirmingClient, setConfirmingClient] = useState(false);
  const [clientSent, setClientSent] = useState<{ ok: boolean; error: string | null } | null>(null);
  const [callBusy, setCallBusy] = useState(false);
  const [callDone, setCallDone] = useState<{ ok: boolean; error: string | null } | null>(null);
  const router = useRouter();
  const cancelled = b.status === "cancelled";

  /* « Envoyer la confirmation au client » : un seul courriel, l'horaire tel
     qu'il est maintenant. Pour une visite d'abonné, l'horaire à jour de tout
     l'abonnement. */
  async function confirmClient() {
    setConfirmingClient(true);
    setClientSent(null);
    try {
      const res = await fetch(`/api/admin/bookings?id=${b.id}`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "confirm" }),
      });
      const d = await res.json().catch(() => null);
      const ok = res.ok && d?.ok === true;
      setClientSent({ ok, error: ok ? null : res.status === 401 ? "Votre session a expiré : reconnectez-vous." : d?.error ?? "Le courriel n'est pas parti. Réessayez." });
      if (ok) router.refresh();
    } catch {
      setClientSent({ ok: false, error: "Le site n'a pas répondu. Réessayez." });
    } finally {
      setConfirmingClient(false);
    }
  }

  /* Zone C : « Client appelé, séance confirmée ». La confirmation part au
     client (courriel, texto, invitation à l'agenda) ; un second clic n'envoie
     rien. S'il refuse la séance, l'artisan l'annule comme d'habitude. */
  async function confirmCalled() {
    setCallBusy(true);
    setCallDone(null);
    try {
      const res = await fetch(`/api/admin/bookings?id=${b.id}`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "callConfirmed" }),
      });
      const d = await res.json().catch(() => null);
      const ok = res.ok && d?.ok === true;
      setCallDone({ ok, error: ok ? d?.error ?? null : res.status === 401 ? "Votre session a expiré : reconnectez-vous." : "La confirmation n'a pas pu être posée. Réessayez." });
      if (ok) router.refresh();
    } catch {
      setCallDone({ ok: false, error: "Le site n'a pas répondu. Réessayez." });
    } finally {
      setCallBusy(false);
    }
  }

  /* Les rappels de séance d'une séance à la carte : le rappel de la veille.
     Le changement s'affiche aussitôt, et revient s'il n'a pas pris. */
  async function toggleReminders(on: boolean) {
    setRemindersBusy(true);
    setRemindersError(null);
    setReminders(on);
    try {
      const res = await fetch(`/api/admin/bookings?id=${b.id}`, {
        method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ reminders: on }),
      });
      const d = await res.json().catch(() => null);
      if (!res.ok || !d?.ok) {
        setReminders(!on);
        setRemindersError(res.status === 401 ? "Votre session a expiré : reconnectez-vous." : "Le réglage n'a pas été enregistré. Réessayez.");
      }
    } catch {
      setReminders(!on);
      setRemindersError("Le site n'a pas répondu. Réessayez.");
    } finally {
      setRemindersBusy(false);
    }
  }

  /* Une réservation prise pendant une rupture du lien avec Google existe,
     mais personne n'en a été averti. Elle se rattrape. */
  const silent = !cancelled && (!b.emailSent || !b.inCalendar);
  /* Seul l'agenda manque : le rattrapage n'envoie aucun courriel. Une visite
     d'abonnement se rattrape avec sa série, confirmation comprise. */
  const calendarOnly = b.emailSent && !b.inCalendar && !b.subscription;
  /* La confirmation jamais partie se rattrape par le bloc « Muet », qui
     remet aussi l'agenda : le bouton de l'horaire s'efface devant lui. */
  const muteBlock = silent && !calendarOnly;
  /* Le bouton de l'horaire : sur un rendez-vous à venir, ou une annulation
     que le client ignore encore. */
  const canConfirm = !muteBlock && !b.done && (b.clientBehind || (canCancel && !cancelled));

  async function resend() {
    setResending(true);
    setResent(null);
    try {
      const res = await fetch(`/api/admin/bookings?id=${b.id}`, { method: "POST" });
      const d = await res.json();
      setResent({ ok: d.ok === true, error: d.error ?? null });
      if (d.ok) router.refresh();
    } catch {
      setResent({ ok: false, error: "Le site n'a pas répondu. Réessayez." });
    } finally {
      setResending(false);
    }
  }

  /* Une annulation qui échoue le dit : la carte qui reste en place, sans un
     mot, laissait croire que le client avait été prévenu. */
  async function cancel() {
    setBusy(true);
    setCancelError(null);
    try {
      const res = await fetch(`/api/admin/bookings?id=${b.id}&notify=${notifyCancel ? 1 : 0}`, { method: "DELETE" });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.ok) {
        setCancelError(res.status === 401
          ? "Votre session a expiré. Reconnectez-vous, puis recommencez."
          : d.error === "done"
            ? "Cette visite est déjà marquée effectuée. Retirez la mention depuis l'onglet Abonnés pour pouvoir l'annuler."
            : "L'annulation n'a pas abouti. Réessayez dans un instant.");
        return;
      }
      setConfirming(false);
      router.refresh();
    } catch {
      setCancelError("Le site n'a pas répondu. Réessayez.");
    } finally {
      setBusy(false);
    }
  }

  const maps = `https://maps.google.com/?q=${encodeURIComponent(`${b.address}, ${b.city}, QC ${b.postalCode}`)}`;
  const toContact = !cancelled && boardNeedsContact(b.ironingBoard);
  /* L'estimation en fourchette, quand une pièce à l'unité a un prix variable. */
  const range = estimateRange(b.items, b.estimateCents);

  return (
    <li className={`border border-gold-300/40 bg-linen-50 transition-opacity ${cancelled ? "opacity-50" : ""}`}>
      <button onClick={() => setOpen((v) => !v)} aria-expanded={open}
        className="flex w-full items-center gap-4 px-5 py-4 text-left transition-colors hover:bg-linen-100">
        <div className="min-w-0 flex-1">
          <p className={`text-[0.95rem] text-ink-800 ${cancelled ? "line-through" : ""}`}>
            {b.clientName}
            <span className="ml-2 text-[11px] uppercase tracking-wider text-ink-400">{b.city}</span>
          </p>
          <p className="mt-0.5 text-[0.82rem] text-ink-500">
            {when(b.startsAt, tz)} · {duration(b.durationMinutes)}
          </p>
        </div>
        {/* Une réservation venue d'une annonce Google se voit sans ouvrir la fiche. */}
        {b.origin.googleAds && (
          <span title="Arrivée par un clic sur une annonce Google Ads"
            className="flex-none border border-gold-300 px-2 py-1 text-[9px] uppercase tracking-[0.14em] text-gold-600">
            Google Ads
          </span>
        )}
        {/* Zone C : la séance attend l'appel de l'artisan. */}
        {b.awaitingCall && !cancelled && (
          <span title={`Appelez le client : ${b.clientPhone}`}
            className="flex-none border border-[#B4453C]/50 bg-[#B4453C]/5 px-2 py-1 text-[9px] uppercase tracking-[0.14em] text-[#8E332C]">
            {b.travelZone || "Zone C"}, client à appeler
          </span>
        )}
        {/* La planche à repasser : « À contacter » se voit sans ouvrir la fiche. */}
        {toContact && (
          <span title={`Planche à repasser : ${BOARD_LABELS_FR[b.ironingBoard!]}`}
            className="flex-none border border-[#B4453C]/50 bg-[#B4453C]/5 px-2 py-1 text-[9px] uppercase tracking-[0.14em] text-[#8E332C]">
            À contacter
          </span>
        )}
        {silent && (
          <span title={!b.emailSent && !b.inCalendar ? "Ni courriel ni agenda" : !b.emailSent ? "Courriel non parti" : "Absent de l'agenda"}
            aria-label={b.emailSent ? "Absent de l'agenda" : "Confirmation non envoyée"}
            className="flex-none border border-[#B4453C]/50 px-2 py-1 text-[9px] uppercase tracking-[0.14em] text-[#8E332C]">
            Muet
          </span>
        )}
        {/* Le montant replié dit le total, frais compris : c'est la somme que
            l'artisan encaissera, et la seule qu'il cherche d'un coup d'œil. */}
        {b.subscription ? (
          <span className="hidden text-[10px] uppercase tracking-[0.14em] text-gold-700 sm:block">Abonnement</span>
        ) : (
          <span className="hidden text-[0.85rem] tabular-nums text-ink-600 sm:block">
            {moneyRange(range.low + b.travelFeeCents, range.high + b.travelFeeCents, (c) => money(c, b.currency))}
          </span>
        )}
        <span aria-hidden="true" className={`text-gold-500 transition-transform duration-500 ${open ? "rotate-180" : ""}`}>⌄</span>
      </button>

      <div className="grid transition-[grid-template-rows] duration-500"
        style={{ gridTemplateRows: open ? "1fr" : "0fr", transitionTimingFunction: "var(--ease-silk)" }}>
        <div className="overflow-hidden">
          <div className="space-y-3 border-t border-gold-300/40 px-5 py-5 text-[0.85rem]">
            {b.awaitingCall && !cancelled && (
              <div className="border border-[#B4453C]/40 bg-[#B4453C]/5 px-4 py-3">
                <p className="font-medium text-[#8E332C]">
                  {b.travelZone || "Zone C"}, client à appeler :{" "}
                  <a href={`tel:${b.clientPhone.replace(/[^\d+]/g, "")}`} className="underline">{b.clientPhone}</a>
                </p>
                <p className="mt-1 text-[0.78rem] text-ink-500">
                  Le créneau est retenu, mais le client n&apos;a reçu qu&apos;un accusé : « Nous vous appellerons pour confirmer la séance et les détails du déplacement. » Appelez-le, puis confirmez ici. S&apos;il refuse, annulez la séance plus bas : le créneau se libère.
                </p>
                <button type="button" onClick={confirmCalled} disabled={callBusy}
                  className="mt-3 border border-gold-500 px-3 py-2 text-[10px] uppercase tracking-[0.14em] text-gold-700 transition-colors hover:bg-gold-300/10 disabled:opacity-40">
                  {callBusy ? "Envoi en cours…" : "Client appelé, séance confirmée"}
                </button>
                <span className="mt-1 block text-[0.74rem] text-ink-400">
                  Le client reçoit la confirmation habituelle : courriel, texto et invitation à l&apos;agenda.
                </span>
                {callDone && (
                  <span role="status" className={`mt-1 block text-[0.76rem] ${callDone.ok && !callDone.error ? "text-gold-700" : "text-[#8E332C]"}`}>
                    {callDone.ok ? callDone.error ?? "Séance confirmée, la confirmation est partie." : callDone.error}
                  </span>
                )}
              </div>
            )}
            <Line label="Téléphone"><a href={`tel:${b.clientPhone.replace(/\D/g, "")}`} className="text-gold-700 hover:underline">{b.clientPhone}</a></Line>
            <Line label="Courriel"><a href={`mailto:${b.clientEmail}`} className="break-all text-gold-700 hover:underline">{b.clientEmail}</a></Line>
            <Line label="Adresse"><a href={maps} target="_blank" rel="noopener noreferrer" className="text-gold-700 hover:underline">{b.address}, {b.city} {b.postalCode}</a></Line>
            {b.ironingBoard && (
              <Line label="Planche à repasser">
                {boardNeedsContact(b.ironingBoard) ? (
                  <span className="font-medium text-[#8E332C]">
                    {BOARD_LABELS_FR[b.ironingBoard]} · À contacter
                    <span className="mt-0.5 block text-[0.76rem] font-normal text-ink-500">
                      Pas de planche en bon état, ou pas sûr : appelez le client avant la séance.
                    </span>
                  </span>
                ) : BOARD_LABELS_FR[b.ironingBoard]}
              </Line>
            )}
            <Phases b={b} tz={tz} />
            <Line label="Prestations">
              <span className="whitespace-pre-line">{b.items.map((i) => itemText(i, (c) => money(c, b.currency))).join("\n")}</span>
            </Line>
            {b.notes && <Line label="Précisions"><span className="italic">{b.notes}</span></Line>}
            {b.subscription ? (
              <Line label="Montant">Réglé avec le cycle — voir l&apos;onglet Abonnés.</Line>
            ) : (
            <Line label="Estimation">
              {moneyRange(range.low, range.high, (c) => money(c, b.currency))}
              {b.firstHourFree && <span className="ml-2 text-[10px] uppercase tracking-wider text-gold-600">1re séance</span>}
            </Line>
            )}
            {b.travelFeeCents > 0 && (
              <>
                <Line label="Frais de déplacement">
                  {money(b.travelFeeCents, b.currency)}
                  {b.travelZone && (
                    <span className="ml-2 text-[10px] uppercase tracking-wider text-ink-400">{b.travelZone}</span>
                  )}
                </Line>
                <Line label="Total">
                  <strong className="font-medium">
                    {moneyRange(range.low + b.travelFeeCents, range.high + b.travelFeeCents, (c) => money(c, b.currency))}
                  </strong>
                </Line>
              </>
            )}
            <Line label="Référence"><code className="font-mono text-xs tracking-wider">{b.ref}</code></Line>
            {/* Le partenaire qui a recommandé ce client (5 décembre 2026). */}
            <Line label="Code partenaire"><PartnerLine email={b.clientEmail} name={b.clientName} data={partners} /></Line>
            {/* La facture d'une séance à domicile (1er décembre 2026). Une
                visite d'abonné se facture avec son cycle, dans l'onglet Abonnés. */}
            {!b.subscription && !cancelled && (() => {
              const invoice = invoices.list.find((i) => i.bookingId === b.id && i.status !== "cancelled");
              const state = invoices.bookings[b.id];
              return (
                <Line label="Facture">
                  <span className="block space-y-3">
                    <CompleteBooking bookingId={b.id} completedAt={state?.completedAt ?? null}
                      auto={state?.auto ?? invoices.settings.homeAuto} invoice={invoice} stepMinutes={slotStep} />
                    <InvoiceAction source={{ kind: "home", bookingId: b.id }} invoice={invoice} />
                  </span>
                </Line>
              );
            })()}
            {!cancelled && (b.subscription ? (
              <Line label="Rappels">
                <span className="text-ink-500">Réglés sur la fiche de l&apos;abonné, dans l&apos;onglet Abonnés.</span>
              </Line>
            ) : (
              <Line label="Rappels">
                <label className="flex items-center gap-2.5">
                  <input type="checkbox" checked={reminders} disabled={remindersBusy}
                    onChange={(e) => toggleReminders(e.target.checked)} className="h-4 w-4 accent-[#866836]" />
                  <span>Rappels de séance</span>
                </label>
                <span className="mt-1 block text-[0.74rem] text-ink-400">
                  Le rappel de la veille, par courriel et par texto. Activé par défaut pour une séance à la carte.
                </span>
                {remindersError && <span role="alert" className="mt-1 block text-[0.78rem] text-[#8E332C]">{remindersError}</span>}
              </Line>
            ))}

            <Line label="Courriel au client">
              <span className="block">
                {b.clientEmailedAt
                  ? `${when(b.clientEmailedAt, tz)} · ${CLIENT_EMAIL_KIND[b.clientEmailKind ?? ""] ?? "courriel"}`
                  : b.clientEmailKind === "legacy" ? LEGACY_EMAIL : "Aucun courriel envoyé au client"}
              </span>
              {!muteBlock && b.clientBehind && (
                <span className="mt-0.5 block text-[0.8rem] text-[#8E332C]">
                  {cancelled
                    ? `Le client n'est pas averti de l'annulation : son dernier courriel annonçait le ${when(b.clientEmailedFor!, tz)}.`
                    : b.clientEmailedFor
                      ? `Le client n'a pas l'horaire actuel : son dernier courriel annonçait le ${when(b.clientEmailedFor, tz)}.`
                      : "Le client n'a reçu aucun courriel avec cet horaire."}
                </span>
              )}
              {!b.clientBehind && !cancelled && canCancel && b.clientEmailedFor && (
                <span className="mt-0.5 block text-[0.76rem] text-ink-400">Le client a l&apos;horaire actuel.</span>
              )}
              {canConfirm && (
                <span className="mt-2 block">
                  <button type="button" onClick={confirmClient} disabled={confirmingClient}
                    className={`border px-3 py-2 text-[10px] uppercase tracking-[0.14em] transition-colors disabled:opacity-40 ${
                      b.clientBehind ? "border-gold-500 text-gold-700 hover:bg-gold-300/10" : "border-gold-300/70 text-ink-500 hover:text-gold-700"
                    }`}>
                    {confirmingClient ? "Envoi en cours…" : "Envoyer la confirmation au client"}
                  </button>
                  <span className="mt-1 block text-[0.74rem] text-ink-400">
                    {b.subscription
                      ? "Un seul courriel : l'horaire à jour de l'abonnement, ce qui a changé puis les prochaines visites. Pas de texto."
                      : cancelled
                        ? "Un seul courriel : l'avis d'annulation. Pas de texto."
                        : "Un seul courriel : la confirmation de la séance, à son heure actuelle. Pas de texto."}
                  </span>
                  {clientSent?.ok && <span role="status" className="mt-1 block text-[0.8rem] text-gold-700">C&apos;est parti : le client a reçu le courriel.</span>}
                  {clientSent && !clientSent.ok && <span role="alert" className="mt-1 block text-[0.8rem] text-[#8E332C]">{clientSent.error}</span>}
                </span>
              )}
            </Line>

            <Origin origin={b.origin} tz={tz} />

            {silent && (
              <div className="!mt-5 border border-[#B4453C]/40 bg-[#B4453C]/5 px-4 py-4">
                <p className="text-[0.85rem] leading-relaxed text-[#8E332C]">
                  {!b.emailSent && !b.inCalendar
                    ? "Ce rendez-vous n'a été ni confirmé par courriel, ni inscrit à votre agenda."
                    : !b.emailSent
                      ? "La confirmation par courriel n'est jamais partie."
                      : "Ce rendez-vous n'est pas inscrit à votre agenda."}
                </p>
                <button type="button" onClick={resend} disabled={resending}
                  className="mt-3 border border-[#B4453C]/50 px-4 py-2 text-[10px] uppercase tracking-[0.16em] text-[#8E332C] transition-colors hover:bg-[#B4453C]/10 disabled:opacity-40">
                  {resending ? "Envoi en cours…" : calendarOnly ? "Inscrire à l'agenda" : "Renvoyer la confirmation"}
                </button>
                {resent?.ok && (
                  <p className="mt-3 text-[0.82rem] text-gold-700">
                    {calendarOnly ? "Le rendez-vous est inscrit à votre agenda." : "C'est parti. Le client a reçu sa confirmation."}
                  </p>
                )}
                {resent && !resent.ok && (
                  <p className="mt-3 text-[0.82rem] leading-relaxed">
                    {resent.error ?? "L'envoi a de nouveau échoué."} Reconnectez Google depuis l&apos;onglet Connexion.
                  </p>
                )}
              </div>
            )}

            {canCancel && !cancelled && b.done && (
              <p className="pt-2 text-[11px] text-ink-400">
                Visite marquée effectuée : pour l&apos;annuler, retirez d&apos;abord la mention depuis l&apos;onglet Abonnés.
              </p>
            )}

            {canCancel && !cancelled && !b.done && (
              <div className="pt-2">
                {confirming ? (
                  <div className="flex items-center gap-3">
                    <button onClick={cancel} disabled={busy}
                      className="border border-[#B4453C]/50 px-4 py-2 text-[10px] uppercase tracking-[0.16em] text-[#8E332C] transition-colors hover:bg-[#B4453C]/5 disabled:opacity-40">
                      {busy ? "Annulation…" : "Confirmer l'annulation"}
                    </button>
                    <button onClick={() => { setConfirming(false); setCancelError(null); }}
                      className="text-[10px] uppercase tracking-[0.16em] text-ink-400 hover:text-ink-700">
                      Garder
                    </button>
                  </div>
                ) : (
                  <button onClick={() => setConfirming(true)}
                    className="text-[10px] uppercase tracking-[0.16em] text-ink-400 underline decoration-gold-300 underline-offset-4 transition-colors hover:text-[#8E332C]">
                    Annuler ce rendez-vous
                  </button>
                )}
                {cancelError && (
                  <p role="alert" className="mt-3 text-[0.82rem] leading-relaxed text-[#8E332C]">{cancelError}</p>
                )}
                <label className="mt-3 flex items-center gap-2.5 text-[0.82rem] text-ink-700">
                  <input type="checkbox" checked={notifyCancel} onChange={(e) => setNotifyCancel(e.target.checked)}
                    className="h-4 w-4 accent-[#866836]" />
                  Avertir le client
                </label>
                <p className="mt-1 text-[11px] text-ink-400">
                  {notifyHint(notifyCancel)} {b.subscription
                    ? "L'agenda suit, et une visite est ajoutée en fin de série."
                    : "L'agenda suit."}
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </li>
  );
}

/**
 * D'où vient ce client.
 *
 * Mis à part visuellement : c'est un renseignement commercial, pas une
 * consigne de séance. Rien ne s'affiche quand il n'y a rien à dire — un
 * rendez-vous pris avant la mesure n'a pas de provenance, et une provenance
 * vide ne doit pas se lire comme une provenance perdue.
 */
function Origin({ origin, tz }: { origin: AdminBooking["origin"]; tz: string }) {
  const source = [origin.source, origin.campaign].filter(Boolean).join(" · ");
  const known = origin.heardFromLabel || origin.referral || source || origin.firstSeenAt || origin.visits || origin.googleAds;
  if (!known) return null;

  return (
    <div className="!mt-5 border-t border-gold-300/30 pt-4">
      <p className="mb-3 text-[9px] uppercase tracking-[0.2em] text-gold-600">Provenance</p>
      <div className="space-y-3">
        {origin.googleAds && <Line label="Google Ads">Clic sur une annonce (gclid)</Line>}
        {origin.heardFromLabel && <Line label="Nous a connus par">{origin.heardFromLabel}</Line>}
        {origin.referral && <Line label="Lien de recommandation">{origin.referral}</Line>}
        {source && (
          <Line label="Source">
            {source}
            {origin.referrer && (
              <span className="mt-0.5 block break-all text-[0.74rem] text-ink-400">{origin.referrer}</span>
            )}
          </Line>
        )}
        {origin.landing && (
          <Line label="Page d'arrivée"><code className="font-mono text-[0.76rem]">{origin.landing}</code></Line>
        )}
        {origin.firstSeenAt && <Line label="Première visite">{when(origin.firstSeenAt, tz)}</Line>}
        {origin.visits != null && (
          <Line label="Visites avant de réserver">{origin.visits}</Line>
        )}
      </div>
    </div>
  );
}

function Line({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-0.5 sm:grid-cols-[7rem_1fr] sm:gap-4">
      <span className="text-[10px] uppercase tracking-[0.16em] text-ink-400">{label}</span>
      <span className="text-ink-700">{children}</span>
    </div>
  );
}
