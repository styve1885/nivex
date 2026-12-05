import { NextRequest, NextResponse } from "next/server";
import QRCode from "qrcode";
import { requireOwner } from "@/lib/session";
import { siteOrigin } from "@/lib/google";
import { normalizeCode, partnerLink } from "@/lib/partners-shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/admin/partners/qr?code=DIAMO&locale=fr — le code QR du lien
 * partenaire, en PNG (`&download=1` le fait télécharger). Le lien mène à la
 * page de réservation, le code déjà rempli. Noir chaud sur blanc : un code QR
 * se lit mieux contrasté.
 */
export async function GET(req: NextRequest) {
  if (!(await requireOwner())) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  const p = new URL(req.url).searchParams;
  const code = normalizeCode(p.get("code"));
  if (!code) return NextResponse.json({ ok: false, error: "invalid" }, { status: 400 });
  const locale = p.get("locale") === "en" ? "en" : "fr";
  const png = await QRCode.toBuffer(partnerLink(siteOrigin(req.headers.get("host")), code, locale), {
    type: "png", errorCorrectionLevel: "M", margin: 2, width: 1024, color: { dark: "#1F1B16", light: "#FFFFFF" },
  });
  return new NextResponse(new Uint8Array(png), {
    headers: {
      "content-type": "image/png",
      "content-disposition": `${p.get("download") === "1" ? "attachment" : "inline"}; filename="NIVEX-${code}-${locale}.png"`,
      "cache-control": "private, no-store",
    },
  });
}
