import { NextRequest, NextResponse } from "next/server";
import { PHONE } from "@/lib/brand";
import { logEvent } from "@/lib/db";
import { isCanadianNumber, toE164 } from "@/lib/sms";
import { readTwilioWebhook, twimlResponse } from "@/lib/twilio-webhook";
import { callerFromKey, twimlOutboundConnect } from "@/lib/voice";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ callee: string }> };

/**
 * POST /api/voice/outbound/<onze chiffres>/connect — la touche de l'artisan.
 * On appelle la personne sous le numéro de la maison, et on relie les deux.
 * Seuls les numéros canadiens sont appelés, comme pour les textos.
 */
export async function POST(req: NextRequest, ctx: Ctx) {
  const { callee } = await ctx.params;
  const got = await readTwilioWebhook(req, `/api/voice/outbound/${callee}/connect`);
  if (!got.ok) {
    if (got.status === 403) await logEvent("call_rejected", { reason: "bad_signature" });
    return new NextResponse(got.reason, { status: got.status });
  }
  const to = callerFromKey(callee);
  const house = toE164(process.env.TWILIO_FROM) ?? toE164(PHONE)!;
  const digits = to && isCanadianNumber(to) ? got.params.Digits : "";
  if ((digits ?? "").trim()) await logEvent("call_admin_connected", {});
  return twimlResponse(twimlOutboundConnect({ digits, to: to ?? "", house }));
}
