import { NextRequest, NextResponse } from "next/server";
import { requireOwner } from "@/lib/session";
import { getSettings } from "@/lib/settings";
import { PartnerError, partnerReport } from "@/lib/partners";
import { firstNameInitial } from "@/lib/partners-shared";
import { renderPartnerReport } from "@/lib/partner-pdf";
import { dateKey } from "@/lib/time";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/admin/partners/report?id=…&month=AAAA-MM — le bilan mensuel d'un
 * partenaire, en PDF, à lui remettre : prénom et initiale des clients
 * seulement.
 */
export async function GET(req: NextRequest) {
  if (!(await requireOwner())) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  const p = new URL(req.url).searchParams;
  const id = p.get("id") ?? "";
  const month = p.get("month") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(id) || !/^\d{4}-\d{2}$/.test(month)) {
    return NextResponse.json({ ok: false, error: "invalid" }, { status: 400 });
  }
  try {
    const tz = (await getSettings()).timezone;
    const report = await partnerReport(id, month, tz, firstNameInitial);
    const pdf = await renderPartnerReport(report, dateKey(new Date(), tz));
    return new NextResponse(Buffer.from(pdf), {
      headers: {
        "content-type": "application/pdf",
        "content-disposition": `attachment; filename="NIVEX-bilan-${report.partner.code}-${month}.pdf"`,
        "cache-control": "private, no-store",
      },
    });
  } catch (e) {
    if (e instanceof PartnerError) return NextResponse.json({ ok: false, error: e.code }, { status: 404 });
    console.error("[nivex] bilan partenaire impossible :", e);
    return NextResponse.json({ ok: false, error: "server_error" }, { status: 500 });
  }
}
