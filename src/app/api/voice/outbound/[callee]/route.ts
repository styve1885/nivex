import { NextRequest, NextResponse } from "next/server";
import { nameOf } from "@/lib/conversations";
import { logEvent } from "@/lib/db";
import { siteOrigin } from "@/lib/google";
import { readTwilioWebhook, twimlResponse } from "@/lib/twilio-webhook";
import { callerFromKey, outboundPrompt, twimlOutboundScreen } from "@/lib/voice";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ callee: string }> };

/**
 * POST /api/voice/outbound/<onze chiffres> — le cellulaire de l'artisan vient
 * de décrocher, pour un appel lancé depuis l'onglet Messages. On annonce qui
 * l'on va joindre, et on attend une touche. La signature de Twilio est
 * exigée : personne d'autre ne peut faire appeler un numéro.
 */
export async function POST(req: NextRequest, ctx: Ctx) {
  const { callee } = await ctx.params;
  const got = await readTwilioWebhook(req, `/api/voice/outbound/${callee}`);
  if (!got.ok) {
    if (got.status === 403) await logEvent("call_rejected", { reason: "bad_signature" });
    return new NextResponse(got.reason, { status: got.status });
  }
  const to = callerFromKey(callee);
  if (!to) return twimlResponse('<?xml version="1.0" encoding="UTF-8"?><Response><Hangup/></Response>');
  const name = await nameOf(to).catch(() => null);
  return twimlResponse(twimlOutboundScreen({
    prompt: outboundPrompt({ to, name }),
    connect: `${siteOrigin()}/api/voice/outbound/${callee}/connect`,
  }));
}
