import { NextRequest, NextResponse, after } from "next/server";
import { cookies } from "next/headers";
import { board, tick } from "@/lib/safety";
import { issueSuivi, readSuivi } from "@/lib/suivi-session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HEADERS = { "cache-control": "no-store", "x-robots-tag": "noindex, nofollow" };

/**
 * Le tableau de la page de suivi, en lecture seule. `active=1` : la personne
 * a touché la page depuis la dernière lecture, la session repart pour dix
 * minutes ; sans lui, le rafraîchissement automatique ne la prolonge pas.
 */
export async function GET(req: NextRequest) {
  const jar = await cookies();
  if (!(await readSuivi(jar))) return NextResponse.json({ error: "locked" }, { status: 401, headers: HEADERS });
  if (req.nextUrl.searchParams.get("active") === "1") await issueSuivi(jar);
  /* La page ouverte fait aussi tourner la vérification des alertes. */
  after(() => tick().catch(() => undefined));
  try {
    return NextResponse.json({ now: new Date().toISOString(), ...(await board()) }, { headers: HEADERS });
  } catch {
    return NextResponse.json({ error: "unavailable" }, { status: 503, headers: HEADERS });
  }
}
