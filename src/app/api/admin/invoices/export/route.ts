import { NextRequest, NextResponse } from "next/server";
import { requireOwner } from "@/lib/session";
import { getSettings } from "@/lib/settings";
import { filterInvoices, invoicesCsv, listInvoices } from "@/lib/invoices";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/admin/invoices/export?kind=&status=&month= — la liste filtrée, en CSV. */
export async function GET(req: NextRequest) {
  if (!(await requireOwner())) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  const p = new URL(req.url).searchParams;
  const tz = (await getSettings()).timezone;
  const list = filterInvoices(await listInvoices(), { kind: p.get("kind"), status: p.get("status"), month: p.get("month") }, tz);
  const name = `factures-nivex${p.get("month") ? `-${p.get("month")}` : ""}.csv`.replace(/[^\w.-]/g, "");
  return new NextResponse(invoicesCsv(list, tz), {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${name}"`,
      "cache-control": "private, no-store",
    },
  });
}
