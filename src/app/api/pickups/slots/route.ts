import { NextRequest, NextResponse } from "next/server";
import { offeredSlots } from "@/lib/pickups";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/pickups/slots?wash=1 — les créneaux de collecte encore libres,
 * chacun avec sa livraison prévue (avec ou sans lavage). Rien de personnel :
 * des dates et des heures.
 */
export async function GET(req: NextRequest) {
  const wash = new URL(req.url).searchParams.get("wash") === "1";
  try {
    const slots = await offeredSlots(wash);
    return NextResponse.json({ ok: true, slots }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    console.error("[nivex] créneaux de collecte illisibles :", e);
    return NextResponse.json({ ok: false, error: "unavailable" }, { status: 503 });
  }
}
