import { redirect } from "next/navigation";
import { getSession } from "@/lib/session";
import { getSettingsStrict } from "@/lib/settings";
import { clientBehind, listBookings, queuedSoonTexts, stats } from "@/lib/bookings";
import { isDbConfigured } from "@/lib/db";
import { GoogleError, googleConfigured, ownerAccessToken, siteOrigin } from "@/lib/google";
import { heardFromText } from "@/lib/attribution";
import { Dashboard } from "@/components/admin/Dashboard";
import { ownerSmsNumber, smsConfigured, smsWhen } from "@/lib/sms";
import { getDict } from "@/lib/i18n";
import { listProClients, listProSessions } from "@/lib/pro-sessions";
import { proBehind, weeklyTotals } from "@/lib/pro-shared";
import type { AdminPro } from "@/components/admin/types";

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

  const [upcoming, past, counts, soonQueued, pro] = await Promise.all([
    listBookings({ scope: "upcoming" }).catch(() => []),
    listBookings({ scope: "past", limit: 60 }).catch(() => []),
    stats().catch(() => ({ upcoming: 0, thisMonth: 0, cancelled: 0, total: 0, monthCents: 0, clients: 0 })),
    queuedSoonTexts().catch(() => null),
    loadPro(settings.timezone),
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
      ironingBoard: b.ironingBoard,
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
async function loadPro(tz: string): Promise<AdminPro> {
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
          inCalendar: Boolean(s.googleEventId), calendarOk: s.calendarOk,
          clientEmailedAt: s.clientEmailedAt?.toISOString() ?? null, clientEmailKind: s.clientEmailKind,
          clientEmailedFor: s.clientEmailedFor?.toISOString() ?? null, clientEmailedEnd: s.clientEmailedEnd?.toISOString() ?? null,
          behind: proBehind(s, now),
          upcoming: s.endsAt.getTime() > now.getTime(),
        };
      }),
      weeks,
    };
  } catch (e) {
    console.error("[nivex] entreprises illisibles :", e);
    return { failed: true, clients: [], sessions: [], weeks: {} };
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
