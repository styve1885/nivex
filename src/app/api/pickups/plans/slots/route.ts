import { NextRequest, NextResponse } from "next/server";
import { getPickupConfig } from "@/lib/pickups";
import { planSlots } from "@/lib/pickup-plans";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/pickups/plans/slots?plan=collecte-20 — les premiers passages
 * possibles d'un abonnement collecte : les créneaux dont chaque passage des
 * quatre premières semaines est libre. Rien de personnel : des dates et des heures.
 */
export async function GET(req: NextRequest) {
  const key = new URL(req.url).searchParams.get("plan") ?? "";
  try {
    const plan = (await getPickupConfig()).plans.find((p) => p.key === key && p.active);
    if (!plan) return NextResponse.json({ ok: false, error: "invalid_plan" }, { status: 400 });
    const slots = await planSlots(plan);
    return NextResponse.json({ ok: true, slots }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    console.error("[nivex] créneaux d'abonnement collecte illisibles :", e);
    return NextResponse.json({ ok: false, error: "unavailable" }, { status: 503 });
  }
}
