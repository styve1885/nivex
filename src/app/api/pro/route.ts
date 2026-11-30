import { NextRequest, NextResponse } from "next/server";
import { ProError, ProInput, submitProRequest } from "@/lib/pro";
import { isDemo } from "@/lib/demo";
import { logEvent } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/pro — une demande NIVEX Pro (page `/pro`, pour les nettoyeurs).
 * Un courriel « Demande NIVEX Pro », jamais une réservation (lib/pro.ts).
 */
export async function POST(req: NextRequest) {
  const parsed = ProInput.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    const fields = [...new Set(parsed.error.issues.map((i) => String(i.path[0] ?? "")).filter(Boolean))];
    return NextResponse.json({ ok: false, error: "invalid_input", fields }, { status: 400 });
  }

  /* Pot de miel : le robot reçoit un refus, jamais une fausse confirmation. */
  if (parsed.data.hp) {
    await logEvent("honeypot", { form: "pro" });
    return NextResponse.json({ ok: false, error: "unavailable" }, { status: 503 });
  }

  if (isDemo()) return NextResponse.json({ ok: true, demo: true, sent: false }, { status: 201 });

  try {
    const { sent } = await submitProRequest(parsed.data);
    return NextResponse.json({ ok: true, sent }, { status: 201 });
  } catch (e) {
    if (e instanceof ProError) {
      return NextResponse.json({ ok: false, error: e.code }, { status: e.code === "rate_limited" ? 429 : 503 });
    }
    console.error("[nivex] pro request failed:", e);
    return NextResponse.json({ ok: false, error: "server_error" }, { status: 500 });
  }
}
