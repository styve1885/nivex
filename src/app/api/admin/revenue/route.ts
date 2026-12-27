import { NextRequest, NextResponse } from "next/server";
import { z, ZodError } from "zod";
import { requireOwner } from "@/lib/session";
import {
  AdjustInput, PaidInput, PaymentInput, RevenueError,
  addPayment, cancelPayment, loadRevenue, paymentLog, recentLog, resetAdjustment, revenueMonthCsv,
  saveAdjustment, setEntryCancelled, setEntryPaid, updatePayment,
} from "@/lib/revenue";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * GET /api/admin/revenue — l'onglet « Revenus par client » (27 décembre 2026,
 * lib/revenue.ts). `?log=<clé>` : le journal d'une entrée ; `?log=all` : les
 * derniers gestes ; `?csv=AAAA-MM` : l'export d'un mois. Derrière la session
 * de l'artisan, jamais en cache.
 */
export async function GET(req: NextRequest) {
  if (!(await requireOwner())) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  const url = new URL(req.url);
  try {
    const csv = url.searchParams.get("csv");
    if (csv) {
      if (!/^\d{4}-\d{2}$/.test(csv)) return NextResponse.json({ ok: false, error: "invalid" }, { status: 400 });
      return new NextResponse(await revenueMonthCsv(csv), {
        headers: {
          ...NO_STORE,
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="nivex-revenus-${csv}.csv"`,
        },
      });
    }
    const log = url.searchParams.get("log");
    if (log) {
      return NextResponse.json({ ok: true, log: log === "all" ? await recentLog() : await paymentLog(log.slice(0, 120)) }, { headers: NO_STORE });
    }
    return NextResponse.json({ ok: true, data: await loadRevenue() }, { headers: NO_STORE });
  } catch (e) {
    console.error("[nivex] revenus illisibles :", e);
    return NextResponse.json({ ok: false, error: "server_error" }, { status: 500 });
  }
}

const Id = z.string().uuid();
const Action = z.discriminatedUnion("action", [
  z.object({ action: z.literal("adjust"), adjust: AdjustInput }),
  z.object({ action: z.literal("paid"), paid: PaidInput }),
  z.object({ action: z.literal("cancel"), key: z.string().max(120), cancelled: z.boolean() }),
  z.object({ action: z.literal("reset"), key: z.string().max(120) }),
  z.object({ action: z.literal("payment.add"), payment: PaymentInput }),
  z.object({ action: z.literal("payment.update"), id: Id, payment: PaymentInput }),
  z.object({ action: z.literal("payment.cancel"), id: Id, cancelled: z.boolean() }),
]);

/** POST /api/admin/revenue — les gestes de l'onglet : corriger, payé, retirer, ajouter un paiement. */
export async function POST(req: NextRequest) {
  if (!(await requireOwner())) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  try {
    const a = Action.parse(await req.json().catch(() => null));
    switch (a.action) {
      case "adjust": await saveAdjustment(a.adjust); break;
      case "paid": await setEntryPaid(a.paid); break;
      case "cancel": await setEntryCancelled(a.key, a.cancelled); break;
      case "reset": await resetAdjustment(a.key); break;
      case "payment.add": return NextResponse.json({ ok: true, id: await addPayment(a.payment) });
      case "payment.update": await updatePayment(a.id, a.payment); break;
      case "payment.cancel": await cancelPayment(a.id, a.cancelled); break;
    }
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof ZodError) {
      return NextResponse.json({ ok: false, error: "invalid", fields: e.issues.map((i) => i.path.join(".")) }, { status: 400 });
    }
    if (e instanceof RevenueError) return NextResponse.json({ ok: false, error: e.code }, { status: e.code === "not_found" ? 404 : 409 });
    console.error("[nivex] geste revenus impossible :", e);
    return NextResponse.json({ ok: false, error: "server_error" }, { status: 500 });
  }
}
