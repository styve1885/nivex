import { after, NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { notePublicContent } from "@/lib/freshness";
import { submitIfProduction } from "@/lib/indexnow";
import { z, ZodError } from "zod";
import { requireOwner } from "@/lib/session";
import {
  CancelInput, DeliveryInput, DetailsInput, PickupError, StatusInput,
  cancelPickup, moveDelivery, resendToClient, savePickupConfig, savePickupDetails, setPickupStatus,
} from "@/lib/pickups";
import { draftFor, InvoiceError } from "@/lib/invoices";
import { getPickupConfig, listPickups, PHOTO_BYTES, PHOTO_MAX } from "@/lib/pickups";
import { getSettings } from "@/lib/settings";
import { listManualCleaning, ManualCleaningInput, saveManualCleaning } from "@/lib/cleaning";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Id = z.string().uuid();
const Action = z.discriminatedUnion("action", [
  z.object({ action: z.literal("settings"), config: z.unknown() }),
  z.object({ action: z.literal("details"), details: DetailsInput }),
  z.object({ action: z.literal("status"), status: StatusInput }),
  z.object({ action: z.literal("delivery"), delivery: DeliveryInput }),
  z.object({ action: z.literal("cancel"), cancel: CancelInput }),
  z.object({ action: z.literal("resend"), id: Id }),
  z.object({ action: z.literal("invoice"), id: Id }),
  z.object({ action: z.literal("manualCleaning"), manual: ManualCleaningInput }),
]);

/**
 * GET /api/admin/pickups — l'onglet Collectes : les réglages, les commandes
 * des treize derniers mois, et le fuseau de la maison.
 */
export async function GET(req: NextRequest) {
  if (!(await requireOwner())) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  /* La vue « Nettoyage des visites » : les visites ajoutées à la main et leur nettoyage. */
  if (req.nextUrl.searchParams.get("vue") === "nettoyage") {
    try {
      return NextResponse.json({ ok: true, visits: await listManualCleaning() }, { headers: { "cache-control": "no-store" } });
    } catch (e) {
      console.error("[nivex] nettoyage des visites illisible :", e);
      return NextResponse.json({ ok: false, error: "unavailable" }, { status: 503 });
    }
  }
  try {
    const [config, pickups, settings] = await Promise.all([getPickupConfig(), listPickups(), getSettings()]);
    return NextResponse.json({
      ok: true, config, pickups, timezone: settings.timezone, currency: settings.currency,
      photoMax: PHOTO_MAX, photoBytes: PHOTO_BYTES,
    }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    console.error("[nivex] collectes illisibles :", e);
    return NextResponse.json({ ok: false, error: "unavailable" }, { status: 503 });
  }
}

/**
 * POST /api/admin/pickups — les gestes de l'onglet Collectes (6 décembre
 * 2026, lib/pickups.ts) : réglages, bordereau et pièces reçues, statuts,
 * livraison déplacée, annulation, confirmation renvoyée, facture.
 */
export async function POST(req: NextRequest) {
  if (!(await requireOwner())) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  try {
    const a = Action.parse(await req.json().catch(() => null));
    switch (a.action) {
      case "manualCleaning": {
        const cleaning = await saveManualCleaning(a.manual);
        return NextResponse.json({ ok: true, cleaning });
      }
      case "settings": {
        /* Comme un tarif : la page de la collecte, l'accueil (délais) et le
           plan du site se refont tout de suite, et IndexNow est prévenu si le
           contenu public a changé. */
        await notePublicContent();
        const config = await savePickupConfig(a.config);
        revalidatePath("/[locale]", "layout");
        await notePublicContent();
        revalidatePath("/sitemap.xml");
        after(() => submitIfProduction());
        return NextResponse.json({ ok: true, config });
      }
      case "details":
        await savePickupDetails(a.details);
        return NextResponse.json({ ok: true });
      case "status": {
        const r = await setPickupStatus(a.status);
        return NextResponse.json({ ok: true, notified: r.notified ?? null, invoice: r.invoice ?? null });
      }
      case "delivery": {
        const r = await moveDelivery(a.delivery);
        return NextResponse.json({ ok: true, notified: r.notified ?? null });
      }
      case "cancel": {
        const r = await cancelPickup(a.cancel);
        return NextResponse.json({ ok: true, notified: r.notified ?? null });
      }
      case "resend":
        return NextResponse.json({ ok: true, ...(await resendToClient(a.id)) });
      case "invoice":
        return NextResponse.json({ ok: true, id: (await draftFor({ kind: "pickup", pickupId: a.id })).id });
    }
  } catch (e) {
    if (e instanceof ZodError) {
      return NextResponse.json({ ok: false, error: "invalid", fields: e.issues.map((i) => i.path.join(".")) }, { status: 400 });
    }
    if (e instanceof PickupError) {
      return NextResponse.json({ ok: false, error: e.code, detail: e.detail ?? null }, { status: e.code === "not_found" ? 404 : 409 });
    }
    if (e instanceof InvoiceError) return NextResponse.json({ ok: false, error: e.message }, { status: 409 });
    console.error("[nivex] geste de collecte impossible :", e);
    return NextResponse.json({ ok: false, error: "server_error" }, { status: 500 });
  }
}
