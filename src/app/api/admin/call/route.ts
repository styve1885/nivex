import { NextRequest, NextResponse } from "next/server";
import { startCall } from "@/lib/conversations";
import { requireOwner } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/admin/call { to } — le bouton « Appeler » de l'onglet Messages.
 * Le cellulaire de l'artisan sonne d'abord, puis la personne, sous le numéro
 * de la maison.
 */
export async function POST(req: NextRequest) {
  if (!(await requireOwner())) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { to?: unknown } | null;
  if (!body || typeof body.to !== "string") return NextResponse.json({ ok: false, reason: "Requête incomplète." }, { status: 400 });
  const r = await startCall(body.to);
  if (!r.ok) return NextResponse.json({ ok: false, reason: r.reason }, { status: r.status });
  return NextResponse.json({ ok: true });
}
