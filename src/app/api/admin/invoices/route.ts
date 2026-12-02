import { NextRequest, NextResponse } from "next/server";
import { z, ZodError } from "zod";
import { requireOwner } from "@/lib/session";
import {
  CompleteInput, DraftUpdate, InvoiceError, SettingsInput, SourceInput,
  cancelInvoice, completeBooking, draftFor, draftForProWeek, findInvoice, issueInvoice, markPaid, markUnpaid,
  refillDraft, saveInvoiceSettings, sendInvoice, sendPaymentReceipt, setBookingInvoiceAuto, setNextNumber, setProInvoicePrefs,
  setSubscriptionInvoiceAuto, uncompleteBooking, updateDraft, type Invoice,
} from "@/lib/invoices";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Ce que l'éditeur lit d'une facture. */
function out(i: Invoice) {
  return {
    ...i,
    sentAt: i.sentAt?.toISOString() ?? null, paidAt: i.paidAt?.toISOString() ?? null,
    receiptSentAt: i.receiptSentAt?.toISOString() ?? null,
    cancelledAt: i.cancelledAt?.toISOString() ?? null, createdAt: i.createdAt.toISOString(),
  };
}

/** GET /api/admin/invoices?id=… — une facture, pour l'éditeur. */
export async function GET(req: NextRequest) {
  if (!(await requireOwner())) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  const id = new URL(req.url).searchParams.get("id") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ ok: false, error: "missing_id" }, { status: 400 });
  const inv = await findInvoice(id);
  if (!inv) return NextResponse.json({ ok: false, error: "not_found" }, { status: 404 });
  return NextResponse.json({ ok: true, invoice: out(inv) });
}

const Id = z.string().uuid();
const Action = z.discriminatedUnion("action", [
  z.object({ action: z.literal("draft"), source: SourceInput }),
  z.object({ action: z.literal("week"), clientId: Id, week: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }),
  z.object({ action: z.literal("update"), invoice: DraftUpdate }),
  z.object({ action: z.literal("refill"), id: Id }),
  z.object({ action: z.literal("issue"), id: Id }),
  z.object({ action: z.literal("send"), id: Id }),
  z.object({
    action: z.literal("paid"), id: Id, method: z.enum(["cash", "interac", "card", "other"]).nullable(),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    /** Envoyer aussitôt la confirmation de paiement au client. */
    notify: z.boolean().optional(),
  }),
  z.object({ action: z.literal("receipt"), id: Id }),
  z.object({ action: z.literal("unpaid"), id: Id }),
  z.object({ action: z.literal("cancel"), id: Id }),
  z.object({ action: z.literal("complete"), input: CompleteInput }),
  z.object({ action: z.literal("uncomplete"), bookingId: Id }),
  z.object({ action: z.literal("auto.booking"), bookingId: Id, on: z.boolean() }),
  z.object({ action: z.literal("auto.subscription"), id: Id, on: z.boolean() }),
  z.object({ action: z.literal("auto.pro"), clientId: Id, on: z.boolean(), grouping: z.enum(["session", "week"]) }),
  z.object({ action: z.literal("settings"), settings: SettingsInput }),
  z.object({ action: z.literal("next"), year: z.number().int(), next: z.number().int() }),
]);

/**
 * POST /api/admin/invoices — les gestes de l'onglet Factures et des boutons
 * « Voir la facture », « Envoyer la facture », « Marquer comme payée »,
 * « Séance terminée » (lib/invoices.ts).
 */
export async function POST(req: NextRequest) {
  if (!(await requireOwner())) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  try {
    const a = Action.parse(await req.json().catch(() => null));
    switch (a.action) {
      case "draft":
        return NextResponse.json({ ok: true, invoice: out(await draftFor(a.source)) });
      case "week":
        return NextResponse.json({ ok: true, invoice: out(await draftForProWeek(a.clientId, a.week)) });
      case "update":
        return NextResponse.json({ ok: true, invoice: out(await updateDraft(a.invoice)) });
      case "refill":
        return NextResponse.json({ ok: true, invoice: out(await refillDraft(a.id)) });
      case "issue":
        return NextResponse.json({ ok: true, invoice: out(await issueInvoice(a.id)) });
      case "send": {
        const r = await sendInvoice(a.id);
        return NextResponse.json({ ok: r.ok, error: r.error, invoice: out(r.invoice) }, { status: r.ok ? 200 : 502 });
      }
      case "paid": {
        const at = a.date ? new Date(`${a.date}T17:00:00Z`) : new Date();
        const paid = await markPaid(a.id, a.method, at);
        if (!a.notify) return NextResponse.json({ ok: true, invoice: out(paid) });
        /* Payée, quoi qu'il arrive au courriel ; l'onglet dit s'il est parti. */
        const r = await sendPaymentReceipt(a.id);
        return NextResponse.json({ ok: true, receipt: r.ok, receiptError: r.error ?? null, invoice: out(r.invoice) });
      }
      case "receipt": {
        const r = await sendPaymentReceipt(a.id);
        return NextResponse.json({ ok: r.ok, error: r.error, invoice: out(r.invoice) }, { status: r.ok ? 200 : 502 });
      }
      case "unpaid":
        return NextResponse.json({ ok: true, invoice: out(await markUnpaid(a.id)) });
      case "cancel": {
        const r = await cancelInvoice(a.id);
        return NextResponse.json({ ok: true, deleted: r.deleted, invoice: r.invoice ? out(r.invoice) : null });
      }
      case "complete": {
        const r = await completeBooking(a.input);
        return NextResponse.json({ ok: true, sent: r.sent, error: r.error, invoice: r.invoice ? out(r.invoice) : null });
      }
      case "uncomplete":
        await uncompleteBooking(a.bookingId);
        return NextResponse.json({ ok: true });
      case "auto.booking":
        await setBookingInvoiceAuto(a.bookingId, a.on);
        return NextResponse.json({ ok: true });
      case "auto.subscription":
        await setSubscriptionInvoiceAuto(a.id, a.on);
        return NextResponse.json({ ok: true });
      case "auto.pro":
        await setProInvoicePrefs(a.clientId, a.on, a.grouping);
        return NextResponse.json({ ok: true });
      case "settings":
        return NextResponse.json({ ok: true, settings: await saveInvoiceSettings(a.settings) });
      case "next":
        return NextResponse.json({ ok: true, next: await setNextNumber(a.year, a.next) });
    }
  } catch (e) {
    if (e instanceof ZodError) {
      return NextResponse.json({ ok: false, error: "invalid", fields: e.issues.map((i) => i.path.join(".")) }, { status: 400 });
    }
    if (e instanceof InvoiceError) {
      return NextResponse.json({ ok: false, error: e.code, detail: e.detail ?? null },
        { status: e.code === "not_found" ? 404 : 409 });
    }
    console.error("[nivex] geste de facturation impossible :", e);
    return NextResponse.json({ ok: false, error: "server_error" }, { status: 500 });
  }
}
