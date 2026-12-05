import { NextRequest, NextResponse } from "next/server";
import { activePartnerByCode } from "@/lib/partners";
import { normalizeCode } from "@/lib/partners-shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/partner-code?code=DIAMO — le code est-il celui d'un partenaire
 * actif ? (5 décembre 2026). La réponse ne dit que oui ou non : jamais le nom
 * du partenaire. Une base muette répond « non », et la réservation passe.
 */
export async function GET(req: NextRequest) {
  const raw = new URL(req.url).searchParams.get("code");
  const code = normalizeCode(raw);
  const valid = code ? Boolean(await activePartnerByCode(code).catch(() => null)) : false;
  return NextResponse.json({ ok: true, valid }, { headers: { "cache-control": "no-store" } });
}
