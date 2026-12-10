import { NextRequest, NextResponse } from "next/server";
import { ensureSchema, logEvent, sql } from "@/lib/db";
import { PickupError } from "@/lib/pickups";
import { createPickupSubscription, PlanInput } from "@/lib/pickup-plans";
import { SettingsUnavailableError } from "@/lib/settings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/pickups/plans — un abonnement collecte pris sur le site
 * (7 décembre 2026).
 *
 * Mêmes gardes que la collecte : le pot de miel, sans adresse IP ; 2
 * abonnements par courriel et par jour, un seul en cours par téléphone, 6 par
 * jour pour tout le site. Le serveur relit tout (`createPickupSubscription`) :
 * formule, zone, créneau de chaque passage, prix.
 */
export async function POST(req: NextRequest) {
  const parsed = PlanInput.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "invalid_input", fields: parsed.error.flatten().fieldErrors }, { status: 400 });
  }
  if (parsed.data.hp) {
    await logEvent("honeypot", { form: "pickup_plan" });
    return NextResponse.json({ ok: false, error: "rate_limited" }, { status: 429 });
  }
  try {
    await ensureSchema();
    const digits = parsed.data.phone.replace(/\D/g, "").slice(-10);
    const [c] = (await sql()`
      SELECT
        count(*) FILTER (WHERE lower(client_email) = ${parsed.data.email} AND created_at > now() - interval '1 day')::int AS by_email,
        count(*) FILTER (WHERE status = 'active' AND right(regexp_replace(client_phone, '\\D', '', 'g'), 10) = ${digits})::int AS by_phone,
        count(*) FILTER (WHERE created_at > now() - interval '1 day')::int AS site_wide
      FROM nivex_pickup_subscriptions`) as { by_email: number; by_phone: number; site_wide: number }[];
    if ((c?.by_email ?? 0) >= 2 || (c?.by_phone ?? 0) >= 1 || (c?.site_wide ?? 0) >= 6) {
      return NextResponse.json({ ok: false, error: "rate_limited" }, { status: 429 });
    }
  } catch { /* createPickupSubscription échouera proprement plus bas */ }

  try {
    const { subscription: s, passages } = await createPickupSubscription(parsed.data);
    return NextResponse.json({
      ok: true, ref: s.ref,
      /* Le montant du mois, frais compris : la valeur de la conversion. */
      cycleCents: s.cycleCents,
      passages: passages.map((p) => ({ start: p.pickupStart.toISOString(), end: p.pickupEnd.toISOString() })),
    }, { status: 201 });
  } catch (e) {
    if (e instanceof PickupError) {
      const status = e.code === "slot_taken" || e.code === "invalid_slot" ? 409
        : e.code === "paused" ? 503 : 422;
      return NextResponse.json({ ok: false, error: e.code }, { status });
    }
    if (e instanceof SettingsUnavailableError) return NextResponse.json({ ok: false, error: "unavailable" }, { status: 503 });
    console.error("[nivex] abonnement collecte impossible :", e);
    return NextResponse.json({ ok: false, error: "server_error" }, { status: 500 });
  }
}
