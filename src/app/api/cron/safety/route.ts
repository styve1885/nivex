import { NextRequest, NextResponse } from "next/server";
import { safeEqual } from "@/lib/crypto";
import { tick } from "@/lib/safety";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * La vérification du suivi de sécurité : programme du jour à 7 h, visites
 * ajoutées, alertes, fins d'alerte. Le workflow GitHub `safety.yml`
 * l'appelle toutes les 5 minutes, et Vercel chaque jour en filet, avec
 * `Authorization: Bearer <CRON_SECRET>`. Elle ne tourne qu'une fois par
 * 50 secondes, et chaque envoi est réservé en base : un appel de trop ne
 * double rien. Son journal ne montre que des nombres.
 */
async function run(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const header = req.headers.get("authorization") ?? "";
  if (!secret || !safeEqual(header, `Bearer ${secret}`)) {
    return NextResponse.json({ ok: false, error: secret ? "unauthorized" : "cron_not_configured" }, { status: 401 });
  }
  try {
    return NextResponse.json({ ok: true, ...(await tick()) });
  } catch (e) {
    console.error("[nivex] safety tick failed:", e);
    return NextResponse.json({ ok: false, error: "server_error" }, { status: 500 });
  }
}

export const GET = run;
export const POST = run;
