import { NextRequest, NextResponse } from "next/server";
import { requireOwner } from "@/lib/session";
import { InvoiceError, invoicePdf } from "@/lib/invoices";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/admin/invoices/<id>/pdf — le PDF d'une facture, tel qu'il est :
 * l'aperçu d'un brouillon (sans numéro, en filigrane), ou la facture émise.
 * `?download=1` le fait télécharger sous son numéro. Lire ne change rien :
 * l'émission passe par POST (`issue`).
 */
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  if (!(await requireOwner())) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ ok: false, error: "missing_id" }, { status: 400 });
  try {
    const { invoice, pdf } = await invoicePdf(id);
    const name = invoice.number ? `${invoice.number}.pdf` : "NIVEX-brouillon.pdf";
    const download = new URL(req.url).searchParams.get("download") === "1";
    return new NextResponse(Buffer.from(pdf), {
      headers: {
        "content-type": "application/pdf",
        "content-disposition": `${download ? "attachment" : "inline"}; filename="${name}"`,
        "cache-control": "private, no-store",
      },
    });
  } catch (e) {
    if (e instanceof InvoiceError) return NextResponse.json({ ok: false, error: e.code }, { status: 404 });
    console.error("[nivex] PDF de facture impossible :", e);
    return NextResponse.json({ ok: false, error: "server_error" }, { status: 500 });
  }
}
