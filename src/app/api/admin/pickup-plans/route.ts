import { NextRequest, NextResponse } from "next/server";
import { z, ZodError } from "zod";
import { requireOwner } from "@/lib/session";
import { PickupError } from "@/lib/pickups";
import {
  cancelPassage, endPickupSubscription, listPickupSubscriptions, PassageCancelInput, PlanEndInput, PlanPaidInput, setPlanCyclePaid,
} from "@/lib/pickup-plans";
import { getSettings } from "@/lib/settings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Action = z.discriminatedUnion("action", [
  z.object({ action: z.literal("cancel"), cancel: PassageCancelInput }),
  z.object({ action: z.literal("end"), end: PlanEndInput }),
  z.object({ action: z.literal("paid"), paid: PlanPaidInput }),
]);

/** GET /api/admin/pickup-plans — les abonnements collecte, pour l'onglet Abonnés. */
export async function GET() {
  if (!(await requireOwner())) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  try {
    const [subscriptions, settings] = await Promise.all([listPickupSubscriptions(), getSettings()]);
    return NextResponse.json({ ok: true, subscriptions, timezone: settings.timezone, currency: settings.currency },
      { headers: { "cache-control": "no-store" } });
  } catch (e) {
    console.error("[nivex] abonnements collecte illisibles :", e);
    return NextResponse.json({ ok: false, error: "unavailable" }, { status: 503 });
  }
}

/**
 * POST /api/admin/pickup-plans — les gestes de l'artisan : annuler un
 * passage (« Avertir le client » cochée par défaut), mettre fin à un
 * abonnement (décochée), noter le paiement d'un mois.
 */
export async function POST(req: NextRequest) {
  if (!(await requireOwner())) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  try {
    const a = Action.parse(await req.json().catch(() => null));
    switch (a.action) {
      case "cancel": {
        const r = await cancelPassage(a.cancel);
        return NextResponse.json({ ok: true, notified: r.notified ?? null });
      }
      case "end": {
        const r = await endPickupSubscription(a.end);
        return NextResponse.json({ ok: true, cancelled: r.cancelled, notified: r.notified ?? null });
      }
      case "paid":
        await setPlanCyclePaid(a.paid);
        return NextResponse.json({ ok: true });
    }
  } catch (e) {
    if (e instanceof ZodError) return NextResponse.json({ ok: false, error: "invalid" }, { status: 400 });
    if (e instanceof PickupError) return NextResponse.json({ ok: false, error: e.code }, { status: e.code === "not_found" ? 404 : 409 });
    console.error("[nivex] geste d'abonnement collecte impossible :", e);
    return NextResponse.json({ ok: false, error: "server_error" }, { status: 500 });
  }
}
