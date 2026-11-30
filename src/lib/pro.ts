import { z } from "zod";
import { ensureSchema, sql, logEvent, isDbConfigured } from "./db";
import { getSettings } from "./settings";
import { ownerAccessToken, sendGmail, siteOrigin } from "./google";
import { PRO_SUBJECT, proRequestNotification } from "./email";
import { contactEmail, REQUEST_INBOX } from "./brand";

/**
 * Les demandes NIVEX Pro : le formulaire de la page `/pro`, pour les
 * nettoyeurs qui cherchent un presseur en atelier (30 novembre 2026).
 *
 * Elles ne créent aucune réservation : ni ligne de `nivex_bookings`, ni
 * agenda, ni texto. Chacune part par courriel à contact@nivexrepassage.ca,
 * l'adresse que l'artisan a demandée, sous l'objet « Demande NIVEX Pro », en
 * copie cachée à la boîte de la maison (`REQUEST_INBOX`), celle de tous les
 * avis du site : un courriel que Gmail s'envoie à lui-même par un renvoi
 * peut ne jamais paraître dans la boîte de réception. Elle se garde aussi
 * parmi les messages (onglet Messages, sous le même objet), pour qu'une
 * panne de Google ne la perde pas : mêmes limites, même durée de
 * conservation que le formulaire de contact. Aucun accusé de réception : la
 * page dit que l'artisan rappelle dans les 24 heures.
 */

export const ProInput = z.object({
  locale: z.enum(["fr", "en"]).default("fr"),
  business: z.string().trim().min(2).max(160),
  name: z.string().trim().min(2).max(120),
  phone: z.string().trim().min(7).max(40).refine((v) => v.replace(/\D/g, "").length >= 10, "phone"),
  email: z.string().trim().toLowerCase().email().max(160),
  message: z.string().trim().min(10).max(4000),
  /* Pot de miel, comme le formulaire de contact : accepté rempli, puis refusé
     par la route sans nommer le champ. */
  hp: z.string().max(2000).optional(),
});

export type ProInputType = z.infer<typeof ProInput>;

export class ProError extends Error {
  constructor(public code: "rate_limited" | "unavailable") { super(code); this.name = "ProError"; }
}

/* Au-delà, l'avis ne part plus : la demande attend dans l'onglet Messages.
   Le même plafond que le formulaire de contact, sur la même table : une
   rafale de robots n'épuise pas le quota d'envoi du compte Google, dont
   dépendent les confirmations et les rappels. */
const NOTIFY_DAILY_CAP = 60;

/** Enregistre la demande, puis l'envoie. Vrai pour `sent` quand le courriel est parti. */
export async function submitProRequest(input: ProInputType): Promise<{ stored: boolean; sent: boolean }> {
  const settings = await getSettings();
  let stored = false;
  let id: string | null = null;
  let notifyAllowed = true;

  if (isDbConfigured()) {
    try {
      await ensureSchema();
      const recent = (await sql()`
        SELECT count(*)::int AS mine FROM nivex_messages
        WHERE lower(email) = ${input.email} AND created_at > now() - interval '10 minutes'`) as { mine: number }[];
      if ((recent[0]?.mine ?? 0) >= 3) throw new ProError("rate_limited");

      const body = `Commerce\u00a0: ${input.business}\n\n${input.message}`;
      const rows = (await sql()`
        INSERT INTO nivex_messages (locale, name, email, phone, subject, body)
        VALUES (${input.locale}, ${input.name}, ${input.email}, ${input.phone}, ${PRO_SUBJECT}, ${body})
        RETURNING id`) as { id: string }[];
      id = rows[0]?.id ?? null;
      stored = true;
      const after = (await sql()`
        SELECT count(*)::int AS day FROM nivex_messages WHERE created_at > now() - interval '24 hours'`) as { day: number }[];
      notifyAllowed = (after[0]?.day ?? Number.POSITIVE_INFINITY) <= NOTIFY_DAILY_CAP;
    } catch (e) {
      if (e instanceof ProError) throw e;
      await logEvent("pro_store_failed", { error: String((e as Error).message).slice(0, 300) });
    }
  }

  let sent = false;
  const at = await ownerAccessToken().catch(() => null);
  if (at && notifyAllowed) {
    const m = proRequestNotification({ ...input, siteUrl: siteOrigin(), businessEmail: contactEmail() });
    try {
      await sendGmail(at, {
        to: contactEmail(), bcc: REQUEST_INBOX, subject: m.subject, html: m.html, text: m.text,
        fromName: settings.businessName || "NIVEX", replyTo: input.email,
      });
      sent = true;
      if (id) await sql()`UPDATE nivex_messages SET email_sent = true WHERE id = ${id}`.catch(() => {});
    } catch (e) {
      await logEvent("pro_email_failed", { error: String((e as Error).message).slice(0, 300) });
    }
  }
  if (stored && !notifyAllowed) await logEvent("pro_notify_capped", { cap: NOTIFY_DAILY_CAP });

  // Ni base ni courriel : la demande n'existerait nulle part.
  if (!stored && !sent) throw new ProError("unavailable");

  await logEvent("pro_request_received", { stored, sent });
  return { stored, sent };
}
