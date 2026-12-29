import { createHash } from "node:crypto";
import { ensureSchema, isDbConfigured, logEvent, sql } from "./db";
import { getSettingsStrict, type Settings } from "./settings";
import { sectorsByRegion } from "./travel";
import { cleanPickupConfig, servedPlaces, type PickupConfig } from "./pickup-shared";

/**
 * La date à laquelle les réglages qui paraissent sur les pages publiques ont
 * changé pour la dernière fois.
 *
 * Les pages publiques se réécrivent sans déploiement : un tarif, un horaire
 * ou une zone enregistrés depuis /admin changent les prix affichés, le texte
 * de la zone desservie, les conditions et la fiche des moteurs de toutes les
 * pages. La date de lib/pages.ts n'en sait rien. On garde donc l'empreinte de
 * ces réglages, et le jour où elle a changé ; le plan du site et IndexNow
 * prennent, page par page, la plus récente des deux dates (`pageDate`).
 *
 * L'empreinte ne porte que sur les valeurs des réglages qui se voient, jamais
 * sur les textes du code : une virgule corrigée dans un dictionnaire ne fait
 * pas avancer la date de toutes les pages. Ce que change le code se date dans
 * PUBLIC_PAGES, page par page. Un réglage sans effet visible (le lien d'avis,
 * la pause, l'agenda, les prestations des sections retirées) n'y entre pas.
 *
 * La date est un jour, à l'heure de Montréal : deux enregistrements le même
 * jour ne font qu'un changement, et IndexNow ne renvoie pas une adresse plus
 * d'une fois par jour pour cette raison.
 */

/**
 * Ce que les pages publiques montrent des réglages, sous une forme fixe :
 * prix et durée, pas des créneaux, préavis et horizon (conditions), offre de
 * la première heure, jours et heures d'ouverture (pied de page, fiche), et
 * les secteurs actifs dans l'ordre de l'affichage, avec les zones qui en ont
 * et leurs frais. Les préfixes ne se lisent nulle part ; seul compte ce
 * qu'ils décident, Rive-Sud ou Montréal.
 */
export function publicSettings(s: Settings) {
  const { south, montreal } = sectorsByRegion(s.zonePolicy);
  const sectors = [...south, ...montreal];
  return {
    hourlyRate: s.hourlyRate,
    currency: s.currency,
    minMinutes: s.minMinutes,
    slotStep: s.slotStep,
    leadHours: s.leadHours,
    horizonDays: s.horizonDays,
    firstHourFree: s.firstHourFree,
    /* Le prix de la première séance paraît sur l'accueil, Tarifs et les conditions. */
    ...(s.firstHourFree ? { firstSessionCents: s.firstSessionCents } : {}),
    hours: s.hours.filter((h) => h.enabled).map((h) => [h.day, h.open, h.close]),
    /* Un changement d'horaire daté s'annonce sur les pages dès qu'il est posé
       (lib/hours.ts). Absent de l'empreinte quand il n'y en a pas : elle reste
       celle d'avant. */
    ...(s.hoursChange ? {
      hoursChange: [s.hoursChange.from, s.hoursChange.days.map((d) => [d.day, d.enabled, d.open, d.close])],
    } : {}),
    zones: s.zonePolicy.zones
      .filter((z) => sectors.some((x) => x.zoneKey === z.key))
      .map((z) => [z.key, z.nameFr, z.nameEn, z.shortFeeCents, z.longFeeCents, z.thresholdMinutes]),
    sectors: sectors.map((x) => [x.nameFr, x.nameEn, x.zoneKey, montreal.includes(x)]),
  };
}

/**
 * Ce que les pages publiques montrent des réglages de la collecte (6 décembre
 * 2026, onglet Collectes) : les produits actifs et leurs prix, les options,
 * les frais, le seuil de gratuité, les délais et les lieux nommés. Ni les
 * créneaux ni les codes postaux ne se lisent sur une page.
 */
export function publicPickup(c: PickupConfig) {
  return {
    products: c.products.filter((p) => p.active).map((p) => [p.key, p.fr, p.en, p.priceCents]),
    hanger: [c.hangerCents, c.hangerMax],
    fees: [c.feeACents, c.feeBCents, c.freeFromCents],
    /* Le délai avec nettoyage vient de la grille (lib/cleaning-shared.ts), plus de `washDays`. */
    delays: [c.readyHours],
    places: servedPlaces(c),
  };
}

/**
 * L'empreinte de ce que les pages publiques montrent des réglages. Les
 * réglages de la collecte s'y ajoutent quand on les donne ; sans eux,
 * l'empreinte reste celle d'avant le 6 décembre 2026.
 */
export function publicFingerprint(s: Settings, pickup?: PickupConfig): string {
  const content = pickup ? { ...publicSettings(s), pickup: publicPickup(pickup) } : publicSettings(s);
  return createHash("sha256").update(JSON.stringify(content)).digest("hex");
}

/** Les réglages de la collecte, lus strictement : une base muette lève, comme `getSettingsStrict`. */
export async function pickupConfigStrict(): Promise<PickupConfig> {
  await ensureSchema();
  const rows = (await sql()`SELECT config FROM nivex_pickup_settings WHERE id = 1`) as { config: unknown }[];
  return cleanPickupConfig(rows[0]?.config ?? null);
}

/** Aujourd'hui, « AAAA-MM-JJ », à l'heure de Montréal : le serveur vit en UTC. */
export function todayInMontreal(now = new Date()): string {
  return now.toLocaleDateString("en-CA", { timeZone: "America/Toronto" });
}

/**
 * Inscrit l'empreinte du contenu tiré de ces réglages, et rend le jour du
 * dernier changement. La toute première inscription sert de référence et
 * n'avance aucune date (« » : aucun changement relevé depuis). Une seule
 * instruction : deux appels simultanés ne se marchent pas dessus.
 */
export async function recordPublicContent(s: Settings, pickup?: PickupConfig): Promise<string> {
  if (!isDbConfigured()) return "";
  await ensureSchema();
  const print = publicFingerprint(s, pickup ?? await pickupConfigStrict());
  const rows = (await sql()`
    INSERT INTO nivex_public_content (id, fingerprint, changed_on)
    VALUES (1, ${print}, '')
    ON CONFLICT (id) DO UPDATE SET
      changed_on = CASE WHEN nivex_public_content.fingerprint <> EXCLUDED.fingerprint
                        THEN ${todayInMontreal()} ELSE nivex_public_content.changed_on END,
      fingerprint = EXCLUDED.fingerprint,
      checked_at = now()
    RETURNING changed_on`) as { changed_on: string }[];
  return rows[0]?.changed_on ?? "";
}

/** Le jour du dernier changement relevé, ou « » s'il n'y en a pas encore. */
export async function publicChangedOn(): Promise<string> {
  if (!isDbConfigured()) return "";
  await ensureSchema();
  const rows = (await sql()`SELECT changed_on FROM nivex_public_content WHERE id = 1`) as { changed_on: string }[];
  return rows[0]?.changed_on ?? "";
}

/**
 * Pour les routes qui enregistrent des réglages : inscrire le contenu tiré
 * des réglages en base, avant l'enregistrement (la référence, pour que le
 * tout premier changement compte) puis après. La lecture est stricte : des
 * valeurs par défaut prises pour les vraies feraient avancer la date à tort.
 * Jamais en erreur : un enregistrement réussi ne doit pas échouer pour une
 * date de plan du site.
 */
export async function notePublicContent(): Promise<void> {
  try {
    await recordPublicContent(await getSettingsStrict());
  } catch (e) {
    await logEvent("freshness_failed", { message: e instanceof Error ? e.message : String(e) });
  }
}
