import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { checkCode, logAccess } from "@/lib/safety";
import { issueSuivi } from "@/lib/suivi-session";
import { deviceCookie } from "@/lib/device";
import { deviceLabel } from "@/lib/safety-shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HEADERS = { "cache-control": "no-store", "x-robots-tag": "noindex, nofollow" };

/** Le code de la page de suivi. 5 codes faux ferment la page 15 minutes. */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const label = deviceLabel(req.headers.get("user-agent"));
  let result;
  try {
    result = await checkCode(typeof body?.code === "string" ? body.code.slice(0, 200) : "");
  } catch {
    return NextResponse.json({ error: "unavailable" }, { status: 503, headers: HEADERS });
  }
  if (!result.ok) {
    await logAccess("suivi", result.reason === "locked" ? "locked" : result.reason === "not_set" ? "not_set" : "bad", label);
    const status = result.reason === "locked" ? 423 : result.reason === "not_set" ? 409 : 401;
    return NextResponse.json({ error: result.reason, until: result.until?.toISOString() ?? null }, { status, headers: HEADERS });
  }
  const jar = await cookies();
  await issueSuivi(jar);
  await deviceCookie(jar, req.headers.get("user-agent"), "suivi", "ok");
  return NextResponse.json({ ok: true }, { headers: HEADERS });
}
