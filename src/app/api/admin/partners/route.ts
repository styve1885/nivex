import { NextRequest, NextResponse } from "next/server";
import { z, ZodError } from "zod";
import { requireOwner } from "@/lib/session";
import {
  ClientLinkInput, CortegeInput, PartnerError, PartnerInput,
  deletePartner, markBonusPaid, markBonusUnpaid, savePartner, setClientPartner, setCortege,
} from "@/lib/partners";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Id = z.string().uuid();
const Action = z.discriminatedUnion("action", [
  z.object({ action: z.literal("partner.save"), id: Id.optional(), partner: PartnerInput }),
  z.object({ action: z.literal("partner.delete"), id: Id }),
  z.object({ action: z.literal("client.set"), client: ClientLinkInput }),
  z.object({ action: z.literal("cortege"), cortege: CortegeInput }),
  z.object({ action: z.literal("bonus.paid"), id: Id, date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional() }),
  z.object({ action: z.literal("bonus.unpaid"), id: Id }),
]);

/**
 * POST /api/admin/partners — les gestes de l'onglet Partenaires (5 décembre
 * 2026, lib/partners.ts) : fiches, lien d'un client, Forfait Cortège, primes
 * versées.
 */
export async function POST(req: NextRequest) {
  if (!(await requireOwner())) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  try {
    const a = Action.parse(await req.json().catch(() => null));
    switch (a.action) {
      case "partner.save":
        return NextResponse.json({ ok: true, id: (await savePartner(a.partner, a.id)).id });
      case "partner.delete":
        await deletePartner(a.id);
        return NextResponse.json({ ok: true });
      case "client.set":
        await setClientPartner(a.client);
        return NextResponse.json({ ok: true });
      case "cortege":
        await setCortege(a.cortege);
        return NextResponse.json({ ok: true });
      case "bonus.paid":
        await markBonusPaid(a.id, a.date ? new Date(`${a.date}T17:00:00Z`) : new Date());
        return NextResponse.json({ ok: true });
      case "bonus.unpaid":
        await markBonusUnpaid(a.id);
        return NextResponse.json({ ok: true });
    }
  } catch (e) {
    if (e instanceof ZodError) {
      return NextResponse.json({ ok: false, error: "invalid", fields: e.issues.map((i) => i.path.join(".")) }, { status: 400 });
    }
    if (e instanceof PartnerError) return NextResponse.json({ ok: false, error: e.code }, { status: e.code === "not_found" ? 404 : 409 });
    console.error("[nivex] geste partenaire impossible :", e);
    return NextResponse.json({ ok: false, error: "server_error" }, { status: 500 });
  }
}
