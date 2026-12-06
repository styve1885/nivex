import { NextRequest, NextResponse } from "next/server";
import { ensureSchema, logEvent, sql } from "@/lib/db";
import { createPickup, PickupError, PickupInput } from "@/lib/pickups";
import { SettingsUnavailableError } from "@/lib/settings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/pickups — une collecte réservée sur le site (6 décembre 2026).
 *
 * Mêmes gardes que la réservation d'une séance : le pot de miel, 3 commandes
 * par courriel et par heure, 12 par heure pour tout le site, sans adresse
 * IP. Le serveur relit tout (`createPickup`) : zone, créneau, produits, prix.
 */
export async function POST(req: NextRequest) {
  const parsed = PickupInput.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "invalid_input", fields: parsed.error.flatten().fieldErrors }, { status: 400 });
  }
  if (parsed.data.hp) {
    await logEvent("honeypot", { form: "pickup" });
    return NextResponse.json({ ok: false, error: "rate_limited" }, { status: 429 });
  }
  try {
    await ensureSchema();
    const [c] = (await sql()`
      SELECT
        count(*) FILTER (WHERE lower(client_email) = ${parsed.data.email} AND created_at > now() - interval '1 hour')::int AS by_email,
        count(*) FILTER (WHERE created_at > now() - interval '1 hour')::int AS site_wide
      FROM nivex_pickups`) as { by_email: number; site_wide: number }[];
    if ((c?.by_email ?? 0) >= 3 || (c?.site_wide ?? 0) >= 12) {
      return NextResponse.json({ ok: false, error: "rate_limited" }, { status: 429 });
    }
  } catch { /* createPickup échouera proprement plus bas */ }

  try {
    const p = await createPickup(parsed.data);
    return NextResponse.json({
      ok: true, ref: p.ref,
      pickupStart: p.pickupStart.toISOString(), pickupEnd: p.pickupEnd.toISOString(),
      deliveryStart: p.deliveryStart.toISOString(), deliveryEnd: p.deliveryEnd.toISOString(),
      estimateCents: p.estimateCents,
    }, { status: 201 });
  } catch (e) {
    if (e instanceof PickupError) {
      const status = e.code === "slot_taken" || e.code === "invalid_slot" ? 409
        : e.code === "paused" ? 503 : 422;
      return NextResponse.json({ ok: false, error: e.code }, { status });
    }
    if (e instanceof SettingsUnavailableError) return NextResponse.json({ ok: false, error: "unavailable" }, { status: 503 });
    console.error("[nivex] collecte impossible :", e);
    return NextResponse.json({ ok: false, error: "server_error" }, { status: 500 });
  }
}
