import { redirect } from "next/navigation";
import { getSession } from "@/lib/session";
import { getSettingsStrict } from "@/lib/settings";
import { awaitingCall, clientBehind, listBookings, queuedSoonTexts, stats } from "@/lib/bookings";
import { isDbConfigured } from "@/lib/db";
import { GoogleError, googleConfigured, ownerAccessToken, siteOrigin } from "@/lib/google";
import { heardFromText } from "@/lib/attribution";
import { Dashboard } from "@/components/admin/Dashboard";
import { ownerSmsNumber, smsConfigured, smsWhen } from "@/lib/sms";
import { getDict } from "@/lib/i18n";
import { listProClients, listProSessions } from "@/lib/pro-sessions";
import { proBehind, weeklyTotals } from "@/lib/pro-shared";
import type { AdminInvoices, AdminPartners, AdminPro } from "@/components/admin/types";
import { listPartnerClients, listPartners } from "@/lib/partners";
import { getInvoiceSettings, invoiceMonth, listInvoices, nextNumber, summarize } from "@/lib/invoices";
import { sql } from "@/lib/db";
import { dateKey } from "@/lib/time";

export const dynamic = "force-dynamic";

export default async function AdminPage({
  searchParams,
}: {
  searchParams: Promise<{ connected?: string; warn?: string; scopes?: string }>;
}) {
  const sp = await searchParams;
  const session = await getSession();
  if (!session) redirect("/admin/login");

  /* Lus strictement : l'onglet Réglages part de ces valeurs et les renvoie
     presque toutes à l'enregistrement. Des valeurs par défaut affichées
     pendant une panne remplaceraient, au clic suivant, ce que l'artisan a
     réglé. Sans base lisible, on le dit, et rien ne s'affiche à modifier. */
  const settings = await getSettingsStrict().catch(() => null);
  if (!settings) return <Unreadable />;

  /* La propriété se décide sur les réglages qu'on vient de lire : une seconde
     lecture qui échouerait se lisait comme « ce compte n'est pas celui de
     l'artisan ». Un compte encore sans propriétaire s'ouvre, comme dans
     requireOwner. */
  if (settings.ownerEmail && settings.ownerEmail.toLowerCase() !== session.email.toLowerCase()) {
    redirect("/admin/login?error=not_owner");
  }

  /* « Branché » ne veut pas dire « fonctionne » : un jeton révoqué laisse
     le réglage intact pendant que plus rien ne part. On essaie donc, et
     c'est le résultat de l'essai que le tableau de bord affiche. */
  const link = await probeGoogle(settings.connected);

  const [upcoming, past, counts, soonQueued, pro, invoices, partners] = await Promise.all([
    listBookings({ scope: "upcoming" }).catch(() => []),
    listBookings({ scope: "past", limit: 60 }).catch(() => []),
    stats().catch(() => ({ upcoming: 0, thisMonth: 0, cancelled: 0, total: 0, monthCents: 0, clients: 0 })),
    queuedSoonTexts().catch(() => null),
    loadPro(settings.timezone, settings.proTravelMinutes),
    loadInvoices(settings.timezone),
    loadPartners(),
  ]);

  const serialise = (list: Awaited<ReturnType<typeof listBookings>>) =>
    list.map((b) => ({
      id: b.id, ref: b.ref, status: b.status, clientName: b.clientName,
      clientEmail: b.clientEmail, clientPhone: b.clientPhone,
      address: b.address, city: b.city, postalCode: b.postalCode, notes: b.notes,
      items: b.items, startsAt: b.startsAt.toISOString(), endsAt: b.endsAt.toISOString(),
      durationMinutes: b.durationMinutes, setupMinutes: b.setupMinutes, estimateCents: b.estimateCents,
      currency: b.currency, firstHourFree: b.firstHourFree, createdAt: b.createdAt.toISOString(),
      travelFeeCents: b.travelFeeCents, travelZone: b.travelZone,
      emailSent: b.emailSent, inCalendar: Boolean(b.googleEventId),
      subscription: Boolean(b.subscriptionId), done: Boolean(b.doneAt), reminders: b.reminders,
      ironingBoard: b.ironingBoard, awaitingCall: awaitingCall(b),
      clientEmailedAt: b.clientEmailedAt?.toISOString() ?? null, clientEmailKind: b.clientEmailKind,
      clientEmailedFor: b.clientEmailedFor?.toISOString() ?? null, clientBehind: clientBehind(b),
      origin: {
        heardFrom: b.origin.heardFrom,
        heardFromLabel: heardFromText(b.origin),
        referral: b.origin.referral,
        source: b.origin.source,
        campaign: b.origin.campaign,
        referrer: b.origin.referrer,
        landing: b.origin.landing,
        firstSeenAt: b.origin.firstSeenAt?.toISOString() ?? null,
        visits: b.origin.visits,
        googleAds: Boolean(b.origin.gclid),
      },
    }));

  return (
    <Dashboard
      session={session}
      settings={settings}
      upcoming={serialise(upcoming)}
      past={serialise(past)}
      stats={counts}
      env={{
        database: isDbConfigured(),
        google: googleConfigured(),
        sms: smsConfigured(),
        /* Les quatre derniers chiffres seulement : de quoi reconnaître son
           cellulaire sans l'écrire en entier dans la page. */
        ownerCell: ownerSmsNumber()?.slice(-4) ?? null,
        origin: siteOrigin(),
        /* Les textos de deux heures avant encore programmés chez Twilio, à
           annuler depuis leur retrait : combien, et quand part le prochain,
           déjà mis en mots (« samedi 15 novembre à 16 h 00 »). Nul si la base
           n'a pas répondu. */
        soonQueued: soonQueued && {
          count: soonQueued.count,
          next: soonQueued.next ? smsWhen(soonQueued.next, settings.timezone, "fr") : null,
        },
      }}
      link={link}
      flash={{
        connected: sp.connected === "1",
        missingScopes: sp.warn === "missing_scopes" ? (sp.scopes ?? "").split(",").filter(Boolean) : [],
      }}
      greeting={greetingAt(new Date(), settings.timezone)}
      zoneText={getDict("fr").zoneText}
      pro={pro}
      invoices={invoices}
      partners={partners}
    />
  );
}

/**
 * NIVEX Pro en atelier (1er décembre 2026) : les fiches, les séances, et le
 * total des heures par semaine de chaque entreprise. Ce qui dépend de
 * l'heure (à venir, contact non averti, semaines) se décide ici, une fois :
 * le navigateur ne le recalcule pas. Une base muette laisse l'onglet le dire,
 * sans fermer les autres.
 */
async function loadPro(tz: string, travelMinutes: number): Promise<AdminPro> {
  try {
    const [clients, sessions] = await Promise.all([listProClients(), listProSessions()]);
    const now = new Date();
    const names = new Map(clients.map((c) => [c.id, c]));
    const series = new Map<string, { count: number; last: Date }>();
    for (const s of sessions) {
      if (!s.seriesId || s.status !== "confirmed") continue;
      const x = series.get(s.seriesId) ?? { count: 0, last: s.startsAt };
      x.count++;
      if (s.startsAt > x.last) x.last = s.startsAt;
      series.set(s.seriesId, x);
    }
    const weeks: AdminPro["weeks"] = {};
    for (const c of clients) weeks[c.id] = weeklyTotals(sessions.filter((s) => s.clientId === c.id), tz, now);
    return {
      failed: false,
      clients: clients.map((c) => ({
        id: c.id, business: c.business, address: c.address, contactName: c.contactName, phone: c.phone,
        email: c.email, rateKind: c.rateKind, rateCents: c.rateCents, notes: c.notes, locale: c.locale, reminders: c.reminders,
      })),
      sessions: sessions.filter((s) => names.has(s.clientId)).map((s) => {
        const sr = s.seriesId ? series.get(s.seriesId) : undefined;
        return {
          id: s.id, clientId: s.clientId, business: names.get(s.clientId)!.business, address: names.get(s.clientId)!.address,
          seriesId: s.seriesId, seriesCount: sr?.count ?? 0, seriesLast: sr?.last.toISOString() ?? null,
          status: s.status, startsAt: s.startsAt.toISOString(), endsAt: s.endsAt.toISOString(),
          rateCents: s.rateCents, notes: s.notes,
          actualStart: s.actualStart?.toISOString() ?? null, actualEnd: s.actualEnd?.toISOString() ?? null,
          pieces: s.pieces,
          inCalendar: Boolean(s.googleEventId), calendarOk: s.calendarOk,
          clientEmailedAt: s.clientEmailedAt?.toISOString() ?? null, clientEmailKind: s.clientEmailKind,
          clientEmailedFor: s.clientEmailedFor?.toISOString() ?? null, clientEmailedEnd: s.clientEmailedEnd?.toISOString() ?? null,
          behind: proBehind(s, now),
          upcoming: s.endsAt.getTime() > now.getTime(),
        };
      }),
      weeks,
      travelMinutes,
    };
  } catch (e) {
    console.error("[nivex] entreprises illisibles :", e);
    return { failed: true, clients: [], sessions: [], weeks: {}, travelMinutes };
  }
}

/**
 * Les factures (1er décembre 2026) : la liste, les réglages, les totaux pour
 * le seuil de 30 000 $, et ce que les cartes des séances en montrent. Une base
 * muette laisse l'onglet le dire, sans fermer les autres.
 */
async function loadInvoices(tz: string): Promise<AdminInvoices> {
  const now = new Date();
  const year = Number(dateKey(now, tz).slice(0, 4));
  try {
    const [list, settings, next] = await Promise.all([listInvoices(), getInvoiceSettings(), nextNumber(year)]);
    const q = sql();
    const [bookings, subs, clients] = await Promise.all([
      q`SELECT id, completed_at, invoice_auto FROM nivex_bookings
        WHERE subscription_id IS NULL AND (completed_at IS NOT NULL OR invoice_auto IS NOT NULL)` as Promise<Record<string, unknown>[]>,
      q`SELECT id, invoice_auto FROM nivex_subscriptions WHERE invoice_auto` as Promise<Record<string, unknown>[]>,
      q`SELECT id, invoice_auto, invoice_grouping FROM nivex_pro_clients` as Promise<Record<string, unknown>[]>,
    ]);
    const proInvoiced: Record<string, string> = {};
    for (const i of list) if (i.status !== "cancelled") for (const sid of i.proSessionIds) proInvoiced[sid] = i.id;
    return {
      failed: false,
      list: list.map((i) => ({
        id: i.id, number: i.number, status: i.status, kind: i.kind, name: i.billTo.name, email: i.billTo.email,
        issueDate: i.issueDate, dueDate: i.dueDate, totalCents: i.totalCents,
        sentAt: i.sentAt?.toISOString() ?? null, paidAt: i.paidAt?.toISOString() ?? null, method: i.paymentMethod,
        month: invoiceMonth(i, tz), createdAt: i.createdAt.toISOString(),
        bookingId: i.bookingId, subscriptionId: i.subscriptionId, subCycle: i.subCycle,
        proClientId: i.proClientId, proSessionIds: i.proSessionIds, pickupId: i.pickupId,
      })),
      settings: {
        taxesEnabled: settings.taxesEnabled, gstNumber: settings.gstNumber, qstNumber: settings.qstNumber,
        outsidePaidCents: Number(settings.outsidePaid[String(year)] ?? 0), homeAuto: settings.homeAuto,
      },
      next: { year, ...next },
      summary: summarize(list, settings, tz, now),
      bookings: Object.fromEntries(bookings.map((r) => [String(r.id), {
        completedAt: r.completed_at ? new Date(r.completed_at as string).toISOString() : null,
        auto: r.invoice_auto == null ? null : r.invoice_auto === true,
      }])),
      subscriptions: Object.fromEntries(subs.map((r) => [String(r.id), true])),
      proClients: Object.fromEntries(clients.map((r) => [String(r.id), {
        auto: r.invoice_auto === true, grouping: r.invoice_grouping === "week" ? "week" as const : "session" as const,
      }])),
      proInvoiced,
    };
  } catch (e) {
    console.error("[nivex] factures illisibles :", e);
    return {
      failed: true, list: [], next: { year, next: 1, min: 1 },
      settings: { taxesEnabled: false, gstNumber: "", qstNumber: "", outsidePaidCents: 0, homeAuto: false },
      summary: { year, paidYearCents: 0, outsideCents: 0, paid12Cents: 0, billed12Cents: 0, unpaidCents: 0, unpaidCount: 0 },
      bookings: {}, subscriptions: {}, proClients: {}, proInvoiced: {},
    };
  }
}

/**
 * Les partenaires (5 décembre 2026) : les fiches, les clients recommandés et
 * leurs primes, décidées ici. Une base muette laisse l'onglet le dire.
 */
async function loadPartners(): Promise<AdminPartners> {
  const origin = siteOrigin();
  try {
    const [partners, clients] = await Promise.all([listPartners(), listPartnerClients()]);
    return {
      failed: false, origin,
      partners: partners.map((p) => ({
        id: p.id, name: p.name, code: p.code, contactName: p.contactName, phone: p.phone, email: p.email,
        active: p.active, rates: p.rates,
      })),
      clients: clients.map((c) => ({
        id: c.id, partnerId: c.partnerId, email: c.email, name: c.name, source: c.source, createdAt: c.createdAt.toISOString(),
        cortegeDate: c.cortegeDate, cortegeDone: Boolean(c.cortegeDoneAt), bonusPaidAt: c.bonusPaidAt?.toISOString() ?? null,
        bonus: c.bonus,
      })),
    };
  } catch (e) {
    console.error("[nivex] partenaires illisibles :", e);
    return { failed: true, origin, partners: [], clients: [] };
  }
}

/** La base ne répond pas : un message, et rien à enregistrer par-dessus. */
function Unreadable() {
  return (
    <div className="flex min-h-screen items-center justify-center px-6 py-16">
      <div className="paper w-full max-w-md p-9">
        <h1 className="font-display text-2xl font-normal text-ink-800">Réglages momentanément illisibles.</h1>
        <p className="mt-3 text-[0.88rem] font-light leading-[1.85] text-ink-500">
          La base de données ne répond pas. Rien n&apos;a été modifié. Rechargez la page dans un instant ;
          si cela dure, /api/health en donne la raison.
        </p>
      </div>
    </div>
  );
}

/** Le lien avec Google tient-il encore ? On le sait en s'en servant. */
async function probeGoogle(connected: boolean): Promise<{ usable: boolean; reason: string | null }> {
  if (!connected || !googleConfigured()) return { usable: false, reason: null };
  try {
    return { usable: Boolean(await ownerAccessToken()), reason: null };
  } catch (e) {
    const code = e instanceof GoogleError ? /"error"\s*:\s*"([a-z_]+)"/i.exec(e.body)?.[1] ?? null : null;
    return { usable: false, reason: code ?? "unknown" };
  }
}

/**
 * Le mot d'accueil, à l'heure de la maison.
 *
 * Décidé ici, une seule fois : calculé dans le navigateur, il suivait
 * l'horloge de l'appareil pendant que le serveur, en UTC, en rendait un
 * autre, et React jetait la page reçue pour la refaire. Un fuseau illisible
 * retombe sur celui de Montréal plutôt que de faire tomber la page.
 */
function greetingAt(now: Date, timeZone: string): string {
  const hourIn = (tz: string) => Number(new Intl.DateTimeFormat("fr-CA", { hour: "numeric", hourCycle: "h23", timeZone: tz })
    .formatToParts(now).find((p) => p.type === "hour")?.value);
  let hour: number;
  try { hour = hourIn(timeZone || "America/Toronto"); } catch { hour = hourIn("America/Toronto"); }
  return hour < 12 ? "Bonjour" : hour < 18 ? "Bon après-midi" : "Bonsoir";
}
