import { NextRequest, NextResponse } from "next/server";
import { ZodError } from "zod";
import { requireOwner } from "@/lib/session";
import { autoForPro, refreshDraftFor } from "@/lib/invoices";
import {
  ActualInput, CancelInput, ClientInput, ProSessionError, SessionInput, UpdateInput,
  cancelProSessions, confirmProSessions, createProSessions, deleteProClient, resyncProSession,
  saveProClient, setProActual, setProTravel, updateProSessions,
} from "@/lib/pro-sessions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * POST /api/admin/pro — les gestes de l'onglet Entreprises (1er décembre
 * 2026) : fiches des nettoyeurs et séances NIVEX Pro en atelier
 * (lib/pro-sessions.ts). Un seul point d'entrée, l'action dans le corps :
 *
 *   client.save      { id?, ...fiche }
 *   client.delete    { id }
 *   session.create   { clientId, date, start, end, rateCents, notes, repeatUntil?, notify, force }
 *   session.update   { id, scope, date?, start, end, rateCents, notes, notify, force }
 *   session.cancel   { id, scope, notify }
 *   session.confirm  { id, scope }          « Envoyer la confirmation »
 *   session.calendar { id }                 « Remettre dans l'agenda »
 *   session.actual   { id, arrival, departure, pieces? }
 *   settings.travel  { minutes }                 marge de trajet, onglet Entreprises
 *
 * Un conflit répond 409 avec ses phrases (`conflicts`), un rendez-vous à
 * domicile à moins d'une heure de route 409 avec `warnings`, que
 * l'artisan peut passer en renvoyant `force: true`.
 */
export async function POST(req: NextRequest) {
  if (!(await requireOwner())) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body.action !== "string") return NextResponse.json({ ok: false, error: "invalid" }, { status: 400 });
  const id = typeof body.id === "string" && /^[0-9a-f-]{36}$/i.test(body.id) ? body.id : null;

  try {
    switch (body.action) {
      case "client.save": {
        const client = await saveProClient(ClientInput.parse(body), id ?? undefined);
        return NextResponse.json({ ok: true, id: client.id });
      }
      case "client.delete": {
        if (!id) return NextResponse.json({ ok: false, error: "missing_id" }, { status: 400 });
        await deleteProClient(id);
        return NextResponse.json({ ok: true });
      }
      case "session.create":
        return NextResponse.json(await createProSessions(SessionInput.parse(body)));
      case "session.update":
        return NextResponse.json(await updateProSessions(UpdateInput.parse(body)));
      case "session.cancel":
        return NextResponse.json(await cancelProSessions(CancelInput.parse(body)));
      case "session.confirm": {
        if (!id) return NextResponse.json({ ok: false, error: "missing_id" }, { status: 400 });
        const r = await confirmProSessions(id, body.scope === "series" ? "series" : "one");
        return NextResponse.json(r, { status: r.ok ? 200 : 502 });
      }
      case "session.calendar": {
        if (!id) return NextResponse.json({ ok: false, error: "missing_id" }, { status: 400 });
        const r = await resyncProSession(id);
        return NextResponse.json(r, { status: r.ok ? 200 : 502 });
      }
      case "session.actual": {
        const s = await setProActual(ActualInput.parse(body));
        await refreshDraftFor({ kind: "pro", sessionId: s.id }).catch(() => {});
        /* Les heures inscrites : la séance est terminée. « Envoyer la
           facture : oui » sur la fiche, et la facture part (lib/invoices.ts). */
        const r = await autoForPro(s.id).catch((e) => {
          console.error("[nivex] facture NIVEX Pro non envoyée :", e);
          return { invoice: null, sent: false, error: "server_error" };
        });
        return NextResponse.json({
          ok: true,
          invoice: r && { number: r.invoice?.number ?? null, sent: r.sent, error: r.error ?? null },
        });
      }
      case "settings.travel":
        return NextResponse.json({ ok: true, minutes: await setProTravel(Number(body.minutes)) });
      default:
        return NextResponse.json({ ok: false, error: "invalid" }, { status: 400 });
    }
  } catch (e) {
    if (e instanceof ZodError) {
      return NextResponse.json({ ok: false, error: "invalid", fields: e.issues.map((i) => i.path.join(".")) }, { status: 400 });
    }
    if (e instanceof ProSessionError) {
      const status = e.code === "not_found" ? 404 : e.code === "conflict" || e.code === "warning" || e.code === "has_upcoming" ? 409 : 400;
      return NextResponse.json({
        ok: false, error: e.code,
        ...(e.code === "conflict" ? { conflicts: e.details } : {}),
        ...(e.code === "warning" ? { warnings: e.details } : {}),
      }, { status });
    }
    console.error("[nivex] geste NIVEX Pro impossible :", e);
    return NextResponse.json({ ok: false, error: "server_error" }, { status: 500 });
  }
}
