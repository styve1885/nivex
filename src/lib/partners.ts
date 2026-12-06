import { z } from "zod";
import { ensureSchema, logEvent, sql } from "./db";
import { PLANS } from "./pricing";
import {
  bonusOf, normalizeCode, DEFAULT_PARTNER_RATES,
  type Bonus, type BonusFacts, type PartnerRates,
} from "./partners-shared";

/**
 * Les partenaires (5 décembre 2026, demande de l'artisan).
 *
 * - Un partenaire a un code (« DIAMO »), unique sans tenir compte des
 *   majuscules, et un barème de primes. Inactif, son code n'est plus reconnu.
 * - Le code se saisit, facultatif, dans les deux tunnels (séance et
 *   abonnement), ou arrive par le lien partenaire (`/fr/reserver?code=…`). Il
 *   ne change aucun prix et ne fait jamais échouer une réservation : un code
 *   inconnu est seulement ignoré, et le client le lit en un mot.
 * - Un client (son courriel) reste lié au **premier** partenaire qui l'a
 *   recommandé (`nivex_partner_clients`, unique sur le courriel). L'artisan
 *   peut ajouter ou corriger ce lien depuis l'admin, tant que la prime n'est
 *   pas versée.
 * - La prime, une fois par client (`bonusOf`) : un abonnement la rend due au
 *   deuxième cycle payé ; un Forfait Cortège, que l'artisan inscrit sur la
 *   fiche du client, quand sa séance est marquée faite ; une séance d'essai
 *   n'en vaut pas. Versée, elle se fige : montant, service et date.
 */

export class PartnerError extends Error {
  constructor(public code: string) { super(code); this.name = "PartnerError"; }
}

type Row = Record<string, unknown>;

export type Partner = {
  id: string;
  name: string;
  code: string;
  contactName: string | null;
  phone: string | null;
  email: string | null;
  active: boolean;
  rates: PartnerRates;
  createdAt: Date;
};

function ratesOf(v: unknown): PartnerRates {
  const r = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const n = (k: keyof PartnerRates) => {
    const x = Math.round(Number(r[k]));
    return Number.isFinite(x) && x >= 0 ? x : DEFAULT_PARTNER_RATES[k];
  };
  return { cortege: n("cortege"), standard: n("standard"), vip: n("vip"), prestige: n("prestige") };
}

function hydrate(r: Row): Partner {
  return {
    id: String(r.id), name: String(r.name), code: String(r.code),
    contactName: (r.contact_name as string) ?? null, phone: (r.phone as string) ?? null, email: (r.email as string) ?? null,
    active: r.active !== false, rates: ratesOf(r.rates), createdAt: new Date(r.created_at as string),
  };
}

export async function listPartners(): Promise<Partner[]> {
  await ensureSchema();
  return ((await sql()`SELECT * FROM nivex_partners ORDER BY lower(name)`) as Row[]).map(hydrate);
}

/** Le partenaire actif d'un code, sans tenir compte des majuscules ; `null` sinon. */
export async function activePartnerByCode(raw: unknown): Promise<Partner | null> {
  const code = normalizeCode(raw);
  if (!code) return null;
  await ensureSchema();
  const rows = (await sql()`SELECT * FROM nivex_partners WHERE upper(code) = ${code} AND active LIMIT 1`) as Row[];
  return rows[0] ? hydrate(rows[0]) : null;
}

const Money = z.number().int().min(0).max(1_000_000);
export const PartnerInput = z.object({
  name: z.string().trim().min(2).max(120),
  code: z.string().transform((v, ctx) => {
    const c = normalizeCode(v);
    if (!c) { ctx.addIssue({ code: "custom", message: "code" }); return z.NEVER; }
    return c;
  }),
  contactName: z.string().trim().max(120).optional().nullable(),
  phone: z.string().trim().max(40).optional().nullable(),
  email: z.string().trim().toLowerCase().email().max(160).optional().nullable().or(z.literal("")),
  active: z.boolean().default(true),
  rates: z.object({ cortege: Money, standard: Money, vip: Money, prestige: Money }).default(DEFAULT_PARTNER_RATES),
});

export async function savePartner(raw: z.input<typeof PartnerInput>, id?: string): Promise<Partner> {
  const p = PartnerInput.parse(raw);
  await ensureSchema();
  const vals = {
    contact: p.contactName?.trim() || null, phone: p.phone?.trim() || null, email: p.email || null,
    rates: JSON.stringify(p.rates),
  };
  try {
    const rows = (id
      ? await sql()`
          UPDATE nivex_partners SET name = ${p.name}, code = ${p.code}, contact_name = ${vals.contact}, phone = ${vals.phone},
            email = ${vals.email}, active = ${p.active}, rates = ${vals.rates}::jsonb, updated_at = now()
          WHERE id = ${id} RETURNING *`
      : await sql()`
          INSERT INTO nivex_partners (name, code, contact_name, phone, email, active, rates)
          VALUES (${p.name}, ${p.code}, ${vals.contact}, ${vals.phone}, ${vals.email}, ${p.active}, ${vals.rates}::jsonb)
          RETURNING *`) as Row[];
    if (!rows[0]) throw new PartnerError("not_found");
    await logEvent("partner_saved", { code: p.code, active: p.active });
    return hydrate(rows[0]);
  } catch (e) {
    if ((e as { code?: string })?.code === "23505") throw new PartnerError("code_taken");
    throw e;
  }
}

/** Un partenaire sans client s'efface ; avec des clients, il se désactive. */
export async function deletePartner(id: string): Promise<void> {
  await ensureSchema();
  const used = (await sql()`SELECT 1 FROM nivex_partner_clients WHERE partner_id = ${id} LIMIT 1`) as Row[];
  if (used.length) throw new PartnerError("has_clients");
  await sql()`DELETE FROM nivex_partners WHERE id = ${id}`;
}

/* ============================ Le lien client ↔ partenaire ============================ */

/**
 * Le code saisi au tunnel, après la création de la réservation ou de
 * l'abonnement : noté sur la ligne, et le client lié au partenaire s'il ne
 * l'est pas déjà. Un code inconnu ou inactif ne fait rien. Ne lève jamais :
 * la réservation est déjà faite, et un renseignement de partenaire ne doit
 * pas pouvoir la défaire.
 */
export async function linkFromCode(o: {
  code: unknown; email: string; name: string; bookingId?: string | null; subscriptionId?: string | null;
  /** Une collecte (6 décembre 2026) : le client se lie, sans prime, comme une séance d'essai. */
  pickupId?: string | null;
}): Promise<{ linked: boolean; code: string | null }> {
  try {
    const partner = await activePartnerByCode(o.code);
    if (!partner) {
      if (normalizeCode(o.code)) await logEvent("partner_code_unknown", {});
      return { linked: false, code: null };
    }
    if (o.bookingId) await sql()`UPDATE nivex_bookings SET partner_code = ${partner.code} WHERE id = ${o.bookingId}`;
    if (o.subscriptionId) await sql()`UPDATE nivex_subscriptions SET partner_code = ${partner.code} WHERE id = ${o.subscriptionId}`;
    if (o.pickupId) await sql()`UPDATE nivex_pickups SET partner_code = ${partner.code} WHERE id = ${o.pickupId}`;
    const rows = (await sql()`
      INSERT INTO nivex_partner_clients (client_email, client_name, partner_id, source, booking_id, subscription_id)
      VALUES (${o.email.trim().toLowerCase()}, ${o.name.trim()}, ${partner.id},
        ${o.subscriptionId ? "subscription" : o.pickupId ? "pickup" : "booking"}, ${o.bookingId ?? null}, ${o.subscriptionId ?? null})
      ON CONFLICT ((lower(client_email))) DO NOTHING
      RETURNING id`) as Row[];
    await logEvent("partner_code_used", { code: partner.code, linked: rows.length > 0 });
    return { linked: rows.length > 0, code: partner.code };
  } catch (e) {
    console.error("[nivex] code partenaire non noté :", e);
    return { linked: false, code: null };
  }
}

export const ClientLinkInput = z.object({
  email: z.string().trim().toLowerCase().email().max(160),
  name: z.string().trim().min(1).max(160),
  partnerId: z.string().uuid().nullable(),
});

/**
 * L'artisan ajoute, corrige ou retire le partenaire d'un client (une
 * réservation par téléphone, un code oublié). Une prime déjà versée fige le
 * lien : il faut d'abord retirer le versement.
 */
export async function setClientPartner(raw: z.input<typeof ClientLinkInput>): Promise<void> {
  const input = ClientLinkInput.parse(raw);
  await ensureSchema();
  const current = ((await sql()`SELECT * FROM nivex_partner_clients WHERE lower(client_email) = ${input.email}`) as Row[])[0];
  if (current?.bonus_paid_at && current.partner_id !== input.partnerId) throw new PartnerError("bonus_paid");
  if (!input.partnerId) {
    if (current) await sql()`DELETE FROM nivex_partner_clients WHERE id = ${current.id as string}`;
  } else {
    await sql()`
      INSERT INTO nivex_partner_clients (client_email, client_name, partner_id, source)
      VALUES (${input.email}, ${input.name}, ${input.partnerId}, 'owner')
      ON CONFLICT ((lower(client_email))) DO UPDATE SET partner_id = EXCLUDED.partner_id, updated_at = now()`;
  }
  await logEvent("partner_client_set", { set: Boolean(input.partnerId) });
}

export const CortegeInput = z.object({
  id: z.string().uuid(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  done: z.boolean(),
});

/** Le Forfait Cortège d'un client recommandé : sa date, et la séance faite. */
export async function setCortege(raw: z.input<typeof CortegeInput>): Promise<void> {
  const input = CortegeInput.parse(raw);
  await ensureSchema();
  await sql()`
    UPDATE nivex_partner_clients SET cortege_date = ${input.date}::date,
      cortege_done_at = CASE WHEN ${input.date}::date IS NULL OR NOT ${input.done} THEN NULL ELSE coalesce(cortege_done_at, now()) END,
      updated_at = now()
    WHERE id = ${input.id}`;
}

/* ============================ Les primes ============================ */

export type PartnerClient = {
  id: string;
  partnerId: string;
  email: string;
  name: string;
  source: string;
  cortegeDate: string | null;
  cortegeDoneAt: Date | null;
  bonusPaidAt: Date | null;
  createdAt: Date;
  bonus: Bonus;
};

const day = (v: unknown) => (v ? (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10)) : null);
const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);

/** Les clients recommandés, chacun avec sa prime, d'un partenaire ou de tous. */
export async function listPartnerClients(partnerId?: string): Promise<PartnerClient[]> {
  await ensureSchema();
  const links = (partnerId
    ? await sql()`SELECT * FROM nivex_partner_clients WHERE partner_id = ${partnerId} ORDER BY created_at DESC`
    : await sql()`SELECT * FROM nivex_partner_clients ORDER BY created_at DESC LIMIT 5000`) as Row[];
  if (links.length === 0) return [];
  const emails = links.map((l) => String(l.client_email).toLowerCase());
  const [subs, sessions, partners] = await Promise.all([
    sql()`SELECT lower(client_email) AS email, plan_key, paid_cycles FROM nivex_subscriptions
          WHERE lower(client_email) = ANY(${emails}::text[])` as Promise<Row[]>,
    sql()`SELECT DISTINCT lower(client_email) AS email FROM nivex_bookings
          WHERE lower(client_email) = ANY(${emails}::text[]) AND subscription_id IS NULL AND status <> 'cancelled'` as Promise<Row[]>,
    listPartners(),
  ]);
  const rates = new Map(partners.map((p) => [p.id, p.rates]));
  const withSession = new Set(sessions.map((r) => String(r.email)));
  return links.map((l) => {
    const email = String(l.client_email).toLowerCase();
    const facts: BonusFacts = {
      subscriptions: subs.filter((s) => s.email === email).map((s) => ({
        planKey: String(s.plan_key),
        planName: PLANS.find((p) => p.key === s.plan_key)?.fr.name ?? String(s.plan_key),
        paidAt: Object.values((s.paid_cycles as Record<string, string>) ?? {}).map(String),
      })),
      hasSession: withSession.has(email),
      cortegeDate: day(l.cortege_date),
      cortegeDoneAt: iso(l.cortege_done_at),
      paid: l.bonus_paid_at ? { at: iso(l.bonus_paid_at)!, cents: Number(l.bonus_cents ?? 0), service: String(l.bonus_service ?? "") } : null,
    };
    return {
      id: String(l.id), partnerId: String(l.partner_id), email, name: String(l.client_name), source: String(l.source),
      cortegeDate: facts.cortegeDate, cortegeDoneAt: l.cortege_done_at ? new Date(l.cortege_done_at as string) : null,
      bonusPaidAt: l.bonus_paid_at ? new Date(l.bonus_paid_at as string) : null, createdAt: new Date(l.created_at as string),
      bonus: bonusOf(facts, rates.get(String(l.partner_id)) ?? DEFAULT_PARTNER_RATES),
    };
  });
}

/** « Versée » : la prime due se fige — montant, service, date du versement. */
export async function markBonusPaid(linkId: string, at = new Date()): Promise<void> {
  const link = (await listPartnerClients()).find((c) => c.id === linkId);
  if (!link) throw new PartnerError("not_found");
  if (link.bonus.status !== "due") throw new PartnerError("not_due");
  await sql()`
    UPDATE nivex_partner_clients SET bonus_paid_at = ${at.toISOString()}, bonus_cents = ${link.bonus.cents},
      bonus_service = ${link.bonus.service}, updated_at = now()
    WHERE id = ${linkId} AND bonus_paid_at IS NULL`;
  await logEvent("partner_bonus_paid", { cents: link.bonus.cents });
}

export async function markBonusUnpaid(linkId: string): Promise<void> {
  await ensureSchema();
  await sql()`
    UPDATE nivex_partner_clients SET bonus_paid_at = NULL, bonus_cents = NULL, bonus_service = NULL, updated_at = now()
    WHERE id = ${linkId}`;
}

/* ============================ Le bilan mensuel ============================ */

export type PartnerReport = {
  partner: Partner;
  /** AAAA-MM. */
  month: string;
  /** Les clients recommandés ce mois-là : prénom et initiale seulement. */
  clients: { date: string; name: string; service: string; status: Bonus["status"]; cents: number; detail: string | null }[];
  /** Les primes à verser à la date du bilan, et celles versées ce mois-là. */
  outstanding: { name: string; service: string; cents: number; date: string }[];
  paidInMonth: { name: string; service: string; cents: number; date: string }[];
  /** Ce qui reste à verser, à la date du bilan. */
  outstandingCents: number;
  outstandingCount: number;
};

const monthOf = (isoOrDate: string | Date, tz: string) => new Intl.DateTimeFormat("en-CA", {
  timeZone: tz, year: "numeric", month: "2-digit",
}).format(new Date(isoOrDate)).slice(0, 7);
const dayOf = (isoOrDate: string | Date, tz: string) => new Intl.DateTimeFormat("en-CA", {
  timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit",
}).format(new Date(isoOrDate));

/**
 * Le bilan d'un partenaire pour un mois, remis au partenaire : de chaque
 * client, le prénom et l'initiale du nom, jamais l'adresse, le courriel ni le
 * téléphone (`firstNameInitial`, appliqué par le PDF).
 */
export async function partnerReport(partnerId: string, month: string, tz: string, initials: (n: string) => string): Promise<PartnerReport> {
  const partner = (await listPartners()).find((p) => p.id === partnerId);
  if (!partner) throw new PartnerError("not_found");
  const all = await listPartnerClients(partnerId);
  const clients = all.filter((c) => monthOf(c.createdAt, tz) === month)
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
    .map((c) => ({
      date: dayOf(c.createdAt, tz), name: initials(c.name), service: c.bonus.service,
      status: c.bonus.status, cents: c.bonus.cents, detail: c.bonus.detail,
    }));

  const paidInMonth = all.filter((c) => c.bonusPaidAt && monthOf(c.bonusPaidAt, tz) === month)
    .map((c) => ({ name: initials(c.name), service: c.bonus.service, cents: c.bonus.cents, date: dayOf(c.bonusPaidAt!, tz) }));
  const due = all.filter((c) => c.bonus.status === "due")
    .sort((a, b) => String(a.bonus.dueAt).localeCompare(String(b.bonus.dueAt)));
  return {
    partner, month, clients, paidInMonth,
    outstanding: due.map((c) => ({ name: initials(c.name), service: c.bonus.service, cents: c.bonus.cents, date: dayOf(c.bonus.dueAt ?? c.createdAt, tz) })),
    outstandingCents: due.reduce((s, c) => s + c.bonus.cents, 0), outstandingCount: due.length,
  };
}
