import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireOwner } from "@/lib/session";
import { autoForVisit, refreshDraftFor, setVisitPieces, syncCyclePaid } from "@/lib/invoices";
import { getSettings } from "@/lib/settings";
import { findById } from "@/lib/bookings";
import { rhythmPhrase, slotPhrase } from "@/lib/email";
import { TERM_SERIES } from "@/lib/brand";
import { visitsToEndOfSeries } from "@/lib/cycles";
import {
  amountOfCycle, cancelVisit, createOwnerSubscription, deleteSubscription, endSubscription, findPlan,
  knownClients, listSubscriptions, markDone, moveVisit, OwnerSubscriptionInput, ownerFirstVisit, ownerInstant,
  placeMakeup, planName, previewSeries, renewSeries, resendSubscription, scheduleInstant, sendSubscriptionUpdate,
  setEarlyArrival, setGuaranteedPrice, setSubscriptionReminders,
  setPaid, setTravelFee, syncVisitCalendar,
  SubscriptionError, type SubscriptionFull, type VisitMoved,
  confirmSubscriptionCall, subAwaitingCall,
} from "@/lib/subscriptions";
import { clientBehind, type Booking } from "@/lib/bookings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Ce que l'onglet Abonnés affiche : tout est déjà calculé, le navigateur ne compte rien. */
function serialise(f: SubscriptionFull, tz: string) {
  const { sub, view, visits } = f;
  const current = view.cycles.find((c) => c.cycle === view.currentCycle) ?? null;
  const currentFirst = current?.visitIds[0] ? visits.find((v) => v.id === current.visitIds[0]) : null;
  const now = new Date();
  /* Le dernier courriel parti au client, toutes visites confondues. */
  const lastEmail = visits.reduce<Booking | null>((m, v) => v.clientEmailedAt
    && (!m?.clientEmailedAt || v.clientEmailedAt.getTime() > m.clientEmailedAt.getTime()) ? v : m, null);
  return {
    id: sub.id, ref: sub.ref, status: sub.status, manageToken: sub.manageToken, locale: sub.locale,
    planKey: sub.planKey, planName: planName(sub, "fr"), perCycle: sub.perCycle,
    minutesPerVisit: sub.minutesPerVisit,
    slot: slotPhrase(scheduleInstant(sub, tz), tz, "fr"),
    rhythm: rhythmPhrase(sub.everyWeeks, "fr"),
    clientName: sub.clientName, clientEmail: sub.clientEmail, clientPhone: sub.clientPhone,
    address: sub.address, city: sub.city, postalCode: sub.postalCode, notes: sub.notes,
    /* Le cycle en cours : tel qu'il a été encaissé s'il l'est, sinon tel qu'il se paiera. */
    amount: amountOfCycle(sub, view.currentCycle),
    feePerVisitCents: sub.feePerVisitCents, travelZone: sub.travelZone, currency: sub.currency,
    /* Le prix garanti d'un cycle, hors frais, et l'arrivée de l'abonné. */
    cycleCents: sub.cycleCents, setupMinutes: sub.setupMinutes,
    /* Les rappels de séance de ses visites : coupés par défaut. */
    reminders: sub.reminders,
    currentCycle: view.currentCycle, doneInCurrent: view.doneInCurrent,
    currentPaidAt: current?.paidAt ?? null,
    currentDueAt: currentFirst?.startsAt.toISOString() ?? null,
    nextVisit: view.nextVisit?.startsAt.toISOString() ?? null,
    termEndsAt: view.termEndsAt?.toISOString() ?? null,
    latestSeries: view.latestSeries,
    canRenew: sub.status === "active" && view.latestSeries < TERM_SERIES,
    pendingMakeups: sub.pendingMakeups,
    createdBy: sub.createdBy, createdAt: sub.createdAt.toISOString(), endedAt: sub.endedAt?.toISOString() ?? null,
    hasDone: visits.some((v) => v.doneAt) || sub.startDone > 0 || sub.startCycle > 1,
    /* Les courriels au client : le dernier parti, et combien de visites à
       venir il ne connaît pas à leur heure actuelle. */
    lastClientEmailAt: lastEmail?.clientEmailedAt?.toISOString() ?? null,
    lastClientEmailKind: lastEmail?.clientEmailKind ?? null,
    clientNeverEmailed: !visits.some((v) => v.clientEmailKind),
    /* Zone C : l'abonnement attend l'appel de l'artisan. */
    awaitingCall: subAwaitingCall(sub),
    clientBehind: visits.filter((v) => clientBehind(v, now)).length,
    cycles: view.cycles.map((c) => ({
      cycle: c.cycle, done: c.done, complete: c.complete, paidAt: c.paidAt, overdue: c.overdue,
      firstAt: c.firstAt?.toISOString() ?? null, lastAt: c.lastAt?.toISOString() ?? null,
    })),
    alerts: view.alerts.map((a) => {
      switch (a.kind) {
        case "overdue": return { kind: a.kind, cycle: a.cycle, at: a.firstAt.toISOString() };
        case "to_confirm": return { kind: a.kind, visitId: a.visitId, at: a.startsAt.toISOString() };
        case "makeup_pending": return { kind: a.kind, count: a.count };
        case "series_ending": return { kind: a.kind, series: a.series, at: a.lastAt.toISOString() };
        case "term_ending": return { kind: a.kind, at: a.endsAt.toISOString() };
      }
    }),
    visits: visits.map((v) => {
      const n = view.numbers.get(v.id);
      return {
        id: v.id, ref: v.ref, status: v.status, startsAt: v.startsAt.toISOString(), endsAt: v.endsAt.toISOString(),
        doneAt: v.doneAt?.toISOString() ?? null, makeup: v.makeup, series: v.seriesNo ?? 1,
        cycle: n?.cycle ?? null, index: n?.index ?? null, inCalendar: Boolean(v.googleEventId),
        /* L'événement Google n'a pas suivi la base : à remettre à l'heure. */
        calendarStale: Boolean(v.calendarStaleAt),
        /* Le client ne connaît pas cette visite à son heure actuelle. */
        clientBehind: clientBehind(v, now),
      };
    }),
  };
}

export type AdminSubscription = ReturnType<typeof serialise>;

/**
 * Ce que l'onglet dit de l'agenda après un déplacement ou une remise à
 * l'heure. Rien quand l'événement a suivi un déplacement ; la marche à
 * suivre quand Google l'a refusé ou ne répondait pas. Une visite restée en
 * retard est marquée : son bouton, ou la tâche du matin, la rattrape.
 */
function calendarNote(r: VisitMoved, before: Booking, tz: string): string | undefined {
  const same = r.visit.startsAt.getTime() === before.startsAt.getTime();
  if (r.offline) {
    return same
      ? "Google ne répond pas : l'agenda n'a pas été retouché. Voyez l'onglet Connexion, puis réessayez."
      : "Visite déplacée, mais Google ne répond pas : l'agenda n'a pas été retouché. La visite est marquée ; « Remettre à l'heure » la corrige quand Google répond, et la tâche du matin aussi.";
  }
  const c = r.calendar;
  if (!c) return undefined;
  if (c.status !== "failed") return same ? "L'agenda Google est à l'heure de la visite." : undefined;
  if (!c.stale) return "L'agenda Google n'a pas suivi : la visite n'y est plus. « Remettre dans l'agenda » l'y remet, et la tâche du matin aussi.";
  /* L'événement commence à l'arrivée : un quart d'heure avant la séance à l'ancien déroulement. */
  const old = new Intl.DateTimeFormat("fr-CA", {
    timeZone: tz, weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit",
  }).format(new Date(before.startsAt.getTime() - before.setupMinutes * 60_000));
  return same
    ? "L'agenda Google n'a pas pu être remis à l'heure de la visite. Réessayez dans un moment ; la tâche du matin réessaiera aussi."
    : `L'agenda Google n'a pas suivi : l'événement est resté à l'ancienne heure (${old}). La visite est marquée ; « Remettre à l'heure » réessaie, et la tâche du matin aussi.`;
}

export async function GET() {
  if (!(await requireOwner())) return NextResponse.json({ ok: false }, { status: 401 });
  const settings = await getSettings();
  const [subs, clients] = await Promise.all([listSubscriptions(), knownClients().catch(() => [])]);
  return NextResponse.json({
    ok: true,
    timezone: settings.timezone,
    subscriptions: subs.map((s) => serialise(s, settings.timezone)),
    clients,
  });
}

const Id = z.string().uuid();
const When = { date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), time: z.string().regex(/^\d{2}:\d{2}$/) };
/* « Avertir le client » : l'onglet l'envoie toujours. Absente (une page
   restée ouverte d'avant la case), le client est averti, comme avant. */
const Notify = z.boolean().default(true);

const Action = z.discriminatedUnion("action", [
  z.object({ action: z.literal("check"), input: OwnerSubscriptionInput }),
  z.object({ action: z.literal("create"), input: OwnerSubscriptionInput }),
  z.object({ action: z.literal("done"), visitId: Id, done: z.boolean(), pieces: z.unknown().optional() }),
  z.object({ action: z.literal("paid"), id: Id, cycle: z.number().int().min(1).max(100), paid: z.boolean() }),
  z.object({ action: z.literal("fee"), id: Id, cents: z.union([z.number().int().min(0).max(50_000), z.literal("zone")]) }),
  z.object({ action: z.literal("price"), id: Id, cents: z.number().int().min(0).max(1_000_000) }),
  z.object({ action: z.literal("early"), id: Id, early: z.boolean() }),
  z.object({ action: z.literal("reminders"), id: Id, on: z.boolean() }),
  z.object({ action: z.literal("cancel"), visitId: Id, notify: Notify }),
  z.object({ action: z.literal("move"), visitId: Id, ...When, notify: Notify }),
  z.object({ action: z.literal("sync"), visitId: Id }),
  z.object({ action: z.literal("place"), id: Id, ...When, notify: Notify }),
  z.object({ action: z.literal("renew"), id: Id, skipConflicts: z.boolean().default(false), notify: Notify }),
  z.object({ action: z.literal("end"), id: Id, notify: Notify }),
  z.object({ action: z.literal("update"), id: Id }),
  z.object({ action: z.literal("callConfirmed"), id: Id }),
  z.object({ action: z.literal("delete"), id: Id }),
  z.object({ action: z.literal("resync"), id: Id }),
]);

/** Toutes les actions de l'onglet Abonnés, derrière la session de l'artisan. */
export async function POST(req: NextRequest) {
  if (!(await requireOwner())) return NextResponse.json({ ok: false }, { status: 401 });
  const parsed = Action.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    /* Les champs en cause, par leur nom — « postalCode », « email » — pour
       que l'onglet dise lequel corriger au lieu d'inviter à réessayer. */
    const fields = [...new Set(parsed.error.issues.map((i) => String(i.path[i.path.length - 1] ?? "")).filter(Boolean))];
    return NextResponse.json({ ok: false, error: "invalid_input", fields }, { status: 400 });
  }
  const a = parsed.data;
  const host = req.headers.get("host");
  const settings = await getSettings();

  try {
    switch (a.action) {
      case "check": {
        const plan = findPlan(a.input.planKey);
        if (!plan) throw new SubscriptionError("unknown_plan");
        const p = await previewSeries({
          planKey: plan.key,
          first: ownerFirstVisit(a.input.date, a.input.time, settings.timezone),
          count: visitsToEndOfSeries(plan.visits, a.input.startCycle, a.input.startDone),
          checkLead: false,
        });
        return NextResponse.json({
          ok: true, free: p.conflicts.length === 0,
          starts: p.starts.map((d) => d.toISOString()),
          conflicts: p.conflicts.map((c) => ({ startsAt: c.startsAt.toISOString(), reason: c.reason })),
          alternatives: p.alternatives.map((d) => d.toISOString()),
        });
      }
      case "create": {
        const full = await createOwnerSubscription(a.input, host);
        return NextResponse.json({ ok: true, id: full.sub.id });
      }
      case "done": {
        await markDone(a.visitId, a.done);
        /* Les pièces repassées, inscrites avec « Visite effectuée » ; le
           brouillon de la facture du cycle les reprend. */
        if (a.done && a.pieces !== undefined) await setVisitPieces(a.visitId, a.pieces);
        if (a.done) await refreshDraftFor({ kind: "visit", visitId: a.visitId }).catch(() => {});
        /* « Envoyer la facture : oui » : la facture du cycle part à sa
           première visite effectuée (lib/invoices.ts). Un envoi qui échoue
           laisse la visite cochée ; l'onglet le dit. */
        const invoice = a.done ? await autoForVisit(a.visitId).catch((e) => {
          console.error("[nivex] facture du cycle non envoyée :", e);
          return { invoice: null, sent: false, error: "server_error" };
        }) : null;
        return NextResponse.json({
          ok: true,
          invoice: invoice && { number: invoice.invoice?.number ?? null, sent: invoice.sent, error: invoice.error ?? null },
        });
      }
      case "paid":
        await setPaid(a.id, a.cycle, a.paid);
        /* La facture émise du cycle suit « Paiement reçu ». */
        await syncCyclePaid(a.id, a.cycle, a.paid).catch((e) => console.error("[nivex] facture du cycle non suivie :", e));
        return NextResponse.json({ ok: true });
      case "fee": {
        const cents = await setTravelFee(a.id, a.cents, host);
        return NextResponse.json({ ok: true, cents });
      }
      case "price": {
        const price = await setGuaranteedPrice(a.id, a.cents, host);
        return NextResponse.json({ ok: true, price });
      }
      case "early": {
        const minutes = await setEarlyArrival(a.id, a.early, host);
        return NextResponse.json({ ok: true, minutes });
      }
      case "reminders": {
        const on = await setSubscriptionReminders(a.id, a.on);
        return NextResponse.json({ ok: true, on });
      }
      case "cancel": {
        const v = await findById(a.visitId);
        if (!v?.subscriptionId) throw new SubscriptionError("not_found");
        const { replacement } = await cancelVisit(v, "owner", host, { notify: a.notify });
        return NextResponse.json({ ok: true, replacement: replacement?.startsAt.toISOString() ?? null });
      }
      case "move": {
        const v = await findById(a.visitId);
        if (!v?.subscriptionId) throw new SubscriptionError("not_found");
        const r = await moveVisit(v, ownerInstant(a.date, a.time, settings.timezone), "owner", host, { notify: a.notify });
        return NextResponse.json({ ok: true, note: calendarNote(r, v, settings.timezone) });
      }
      case "sync": {
        const v = await findById(a.visitId);
        if (!v?.subscriptionId) throw new SubscriptionError("not_found");
        const r = await syncVisitCalendar(v, host);
        return NextResponse.json({ ok: true, note: calendarNote(r, v, settings.timezone) });
      }
      case "place":
        await placeMakeup(a.id, a.date, a.time, host, a.notify);
        return NextResponse.json({ ok: true });
      case "renew":
        await renewSeries(a.id, { skipConflicts: a.skipConflicts, notify: a.notify }, host);
        return NextResponse.json({ ok: true });
      case "end": {
        const r = await endSubscription(a.id, host, a.notify);
        return NextResponse.json({ ok: true, ...r });
      }
      case "delete":
        await deleteSubscription(a.id);
        return NextResponse.json({ ok: true });
      case "update": {
        /* « Envoyer la confirmation au client » : l'horaire à jour, d'un
           seul courriel. */
        const r = await sendSubscriptionUpdate(a.id, host);
        return NextResponse.json({ ok: r.ok, detail: r.error ?? undefined });
      }
      case "callConfirmed": {
        /* Zone C : « Client appelé, abonnement confirmé ». */
        const r = await confirmSubscriptionCall(a.id, host);
        return NextResponse.json({ ok: r.ok, detail: r.error ?? undefined });
      }
      case "resync": {
        /* La raison en clair, pour l'artisan : reconnecter Google n'appelle
           pas la même réponse qu'une visite restée hors de l'agenda. */
        const r = await resendSubscription(a.id, host);
        return NextResponse.json({
          ok: r.emailSent && r.calendarAdded, ...r,
          detail: r.error ?? (r.emailSent && !r.calendarAdded ? "Courriel envoyé ; certaines visites ne sont pas dans l'agenda." : undefined),
        });
      }
    }
  } catch (e) {
    if (e instanceof SubscriptionError) {
      return NextResponse.json({
        ok: false, error: e.code, reason: e.detail,
        conflicts: e.conflicts.map((c) => ({ startsAt: c.startsAt.toISOString(), reason: c.reason })),
        alternatives: e.alternatives.map((d) => d.toISOString()),
      }, { status: 409 });
    }
    console.error("[nivex] admin subscription action failed:", e);
    return NextResponse.json({ ok: false, error: "server_error", detail: String((e as Error).message).slice(0, 300) }, { status: 500 });
  }
}
