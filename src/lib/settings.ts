import { cache } from "react";
import { ensureSchema, logEvent, sql, isDbConfigured } from "./db";
import { decrypt, encrypt } from "./crypto";
import {
  DEFAULT_ZONE_POLICY, POLICY_VERSION, PREFIX_RE, describeChanges,
  type Sector, type Zone, type ZonePolicy,
} from "./travel";
import { DEFAULT_SERVICES, type DayHours, type ServiceItem } from "./services";
import { FIRST_SESSION_CENTS, MIN_SESSION_MINUTES, PRO_TRAVEL_MINUTES, firstSessionOf, proTravelOf } from "./brand";
import { readHoursChange, shownHours, type HoursChange } from "./hours";

/* Les prestations du code et la forme d'un horaire vivent dans `services.ts`,
   qui n'importe rien : un composant client peut les lire sans emporter la
   base dans le navigateur. Elles restent lisibles d'ici. */
export { DEFAULT_SERVICES, type DayHours, type ServiceItem, type HoursChange };

export type Settings = {
  ownerEmail: string | null;
  ownerName: string | null;
  ownerPicture: string | null;
  connected: boolean;
  calendarId: string;
  timezone: string;
  businessName: string;
  hourlyRate: number;      // en cents
  currency: string;
  minMinutes: number;
  bufferMinutes: number;
  leadHours: number;
  horizonDays: number;
  slotStep: number;
  /** L'offre de la première séance est-elle proposée ? (colonne `first_hour_free`, nom d'origine) */
  firstHourFree: boolean;
  /** Le prix de la première séance d'un nouveau client, en cents (50 $ par défaut). */
  firstSessionCents: number;
  paused: boolean;
  hours: DayHours[];
  /** Un changement d'horaire daté, pour les jours qu'il touche (lib/hours.ts). */
  hoursChange: HoursChange | null;
  zonePolicy: ZonePolicy;
  services: ServiceItem[];
  connectedAt: string | null;
  /**
   * La marge de trajet avant et après chaque séance NIVEX Pro, en minutes
   * (1 h par défaut ; réglée dans l'onglet Entreprises, 2 décembre 2026).
   */
  proTravelMinutes: number;
  /** Le lien « Demander des avis » de la fiche Google. Vide : aucun remerciement ne part. */
  reviewUrl: string | null;
};

/**
 * Taux horaire par défaut, en cents.
 *
 * Le taux réel vit en base et se règle depuis /admin ; celui-ci ne sert que
 * lorsque la base est absente ou muette. Les deux doivent dire la même chose :
 * sinon, une base injoignable fait afficher au site — et à ses conditions
 * d'utilisation — un tarif que l'entreprise ne pratique plus.
 *
 * La valeur par défaut de la colonne `hourly_rate`, dans db.ts, suit celle-ci,
 * et la bascule de 50 $ à 55 $ du 22 octobre 2026 s'y écrit une seule fois
 * (`tarif-2026-55`, dans `bootstrap()`).
 */
export const DEFAULT_HOURLY_RATE = 5500;

export const DEFAULT_HOURS: DayHours[] = [
  { day: 0, enabled: false, open: "07:00", close: "22:00" }, // dimanche — fermé par défaut
  { day: 1, enabled: true,  open: "07:00", close: "22:00" },
  { day: 2, enabled: true,  open: "07:00", close: "22:00" },
  { day: 3, enabled: true,  open: "07:00", close: "22:00" },
  { day: 4, enabled: true,  open: "07:00", close: "22:00" },
  { day: 5, enabled: true,  open: "07:00", close: "22:00" },
  { day: 6, enabled: true,  open: "07:00", close: "22:00" }, // samedi
];

export const FALLBACK_SETTINGS: Settings = {
  ownerEmail: null, ownerName: null, ownerPicture: null, connected: false,
  calendarId: "primary", timezone: "America/Toronto", businessName: "NIVEX",
  hourlyRate: DEFAULT_HOURLY_RATE, currency: "CAD", minMinutes: 120, bufferMinutes: 30,
  leadHours: 24, horizonDays: 90, slotStep: 30, firstHourFree: true, firstSessionCents: FIRST_SESSION_CENTS, paused: false,
  hours: DEFAULT_HOURS, hoursChange: null, zonePolicy: DEFAULT_ZONE_POLICY,
  services: DEFAULT_SERVICES,
  connectedAt: null,
  reviewUrl: null,
  proTravelMinutes: PRO_TRAVEL_MINUTES,
};

type Row = Record<string, unknown>;

function hydrate(row: Row | undefined): Settings {
  if (!row) return FALLBACK_SETTINGS;
  return {
    ownerEmail: (row.owner_email as string) ?? null,
    ownerName: (row.owner_name as string) ?? null,
    ownerPicture: (row.owner_picture as string) ?? null,
    connected: Boolean(row.refresh_token),
    calendarId: (row.calendar_id as string) || "primary",
    timezone: (row.timezone as string) || "America/Toronto",
    businessName: (row.business_name as string) || "NIVEX",
    hourlyRate: Number(row.hourly_rate ?? DEFAULT_HOURLY_RATE),
    currency: (row.currency as string) || "CAD",
    minMinutes: Math.max(MIN_SESSION_MINUTES, Number(row.min_minutes ?? MIN_SESSION_MINUTES)),
    bufferMinutes: Number(row.buffer_minutes ?? 30),
    leadHours: Number(row.lead_hours ?? 24),
    horizonDays: Number(row.horizon_days ?? 90),
    slotStep: Number(row.slot_step ?? 30),
    firstHourFree: row.first_hour_free !== false,
    firstSessionCents: firstSessionOf(row.first_session_cents),
    paused: row.paused === true,
    hours: (row.hours as DayHours[]) ?? DEFAULT_HOURS,
    hoursChange: readHoursChange(row.hours_change),
    zonePolicy: readZonePolicy(row.travel_policy),
    services: mergeServices(row.services as ServiceItem[] | null),
    connectedAt: row.connected_at ? new Date(row.connected_at as string).toISOString() : null,
    reviewUrl: (row.review_url as string) || null,
    proTravelMinutes: proTravelOf(row.pro_travel_minutes),
  };
}

/**
 * Les prestations enregistrées l'emportent — l'artisan a réglé ses minutes,
 * on ne les écrase pas. Mais une prestation ajoutée au code depuis doit
 * quand même apparaître, sinon elle reste invisible pour toujours : la
 * colonne de la base gagne, et personne ne peut ajouter ce qu'il ne voit
 * pas. Les nouvelles clés viennent donc s'ajouter à la suite, avec leurs
 * valeurs par défaut, jusqu'à ce que l'artisan les enregistre à son tour.
 */
function mergeServices(stored: ServiceItem[] | null): ServiceItem[] {
  if (!stored?.length) return DEFAULT_SERVICES;
  const known = new Set(stored.map((x) => x.key));
  return [...stored, ...DEFAULT_SERVICES.filter((d) => !known.has(d.key))];
}

/**
 * Les zones et les secteurs, et la bascule depuis les grilles d'avant.
 *
 * La colonne `travel_policy` a porté successivement une liste de zones à
 * frais, une politique de temps de trajet, puis trois cercles de préfixes.
 * Elle porte maintenant des secteurs rattachés à des zones, marqués
 * `version: 2`. Plutôt que de deviner laquelle de ces formes on relit, on
 * exige celle d'aujourd'hui : tout le reste — null, un tableau, les trois
 * cercles — se lit comme « jamais réglé », et la grille par défaut
 * s'applique. `bootstrap()` l'écrit d'ailleurs en base une fois pour toutes.
 *
 * C'est délibérément brutal, et c'est le bon choix ici : une grille à moitié
 * relue facturerait des montants que personne n'a décidés.
 *
 * L'ancienne colonne `service_area` n'est plus lue du tout, ni pour les
 * préfixes ni pour le texte : le COALESCE de `saveConnection` peut bien la
 * conserver, elle ne décide plus de rien.
 */
export function readZonePolicy(stored: unknown): ZonePolicy {
  if (!isRecord(stored) || stored.version !== POLICY_VERSION) return DEFAULT_ZONE_POLICY;
  if (!Array.isArray(stored.zones) || !Array.isArray(stored.sectors)) return DEFAULT_ZONE_POLICY;

  const zones: Zone[] = [];
  for (const z of stored.zones.filter(isRecord).map(hydrateZone)) {
    if (z && !zones.some((x) => x.key === z.key)) zones.push(z);
  }
  if (zones.length === 0) return DEFAULT_ZONE_POLICY;

  /* Un secteur rattaché à une zone disparue ne reconnaît plus rien : on le
     laisse de côté plutôt que de l'afficher sans tarif. */
  const known = new Set(zones.map((z) => z.key));
  const sectors: Sector[] = [];
  for (const s of stored.sectors.filter(isRecord).map(hydrateSector)) {
    if (s && known.has(s.zoneKey) && !sectors.some((x) => x.key === s.key)) sectors.push(s);
  }

  return { version: POLICY_VERSION, zones, sectors };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === "object" && !Array.isArray(v);
}

const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** Une zone enregistrée, ramenée à une forme sûre — ou rien si elle n'a pas de clé. */
function hydrateZone(z: Record<string, unknown>): Zone | null {
  const key = text(z.key, 60);
  if (!key) return null;
  const cents = (v: unknown) => {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? Math.min(50_000, Math.round(n)) : 0;
  };
  const seuil = Number(z.thresholdMinutes);
  return {
    key,
    nameFr: text(z.nameFr, 80) || key.toUpperCase(),
    nameEn: text(z.nameEn, 80),
    shortFeeCents: cents(z.shortFeeCents),
    longFeeCents: cents(z.longFeeCents),
    thresholdMinutes: Number.isFinite(seuil) && seuil >= 30 && seuil <= 960 ? Math.round(seuil) : 180,
    /* Ce que la zone couvre en plus de ses secteurs, et l'appel avant la
       confirmation (30 décembre 2026) : absents d'une grille d'avant. */
    ...(z.fallback === "H" || z.fallback === "*" ? { fallback: z.fallback } : {}),
    ...(z.callFirst === true ? { callFirst: true } : {}),
    ...(text(z.summaryFr, 200) ? { summaryFr: text(z.summaryFr, 200) } : {}),
    ...(text(z.summaryEn, 200) ? { summaryEn: text(z.summaryEn, 200) } : {}),
  };
}

/** Un secteur enregistré, ramené à une forme sûre. Les préfixes mal formés tombent. */
function hydrateSector(s: Record<string, unknown>): Sector | null {
  const key = text(s.key, 60);
  const nameFr = text(s.nameFr, 80);
  if (!key || !nameFr) return null;
  const prefixes = Array.isArray(s.prefixes)
    ? [...new Set((s.prefixes as unknown[])
        .filter((x): x is string => typeof x === "string")
        .map((x) => x.trim().toUpperCase())
        .filter((x) => PREFIX_RE.test(x)))]
    : [];
  return {
    key, nameFr,
    nameEn: text(s.nameEn, 80),
    prefixes,
    zoneKey: text(s.zoneKey, 60),
    enabled: s.enabled !== false,
    ...(s.google === false ? { google: false } : {}),
  };
}

/** La base n'a pas pu être lue : rien ne doit se décider sur des valeurs par défaut. */
export class SettingsUnavailableError extends Error {
  constructor(detail: string) {
    super(`Réglages illisibles : ${detail}`);
    this.name = "SettingsUnavailableError";
  }
}

/**
 * Lecture stricte : celle de tout ce qui décide.
 *
 * L'accès à l'espace artisan, l'écriture des réglages, le prix, la zone et
 * la pause au moment d'une réservation lisent ici. Une base qui répond mal
 * y lève une erreur au lieu de rendre les valeurs par défaut — celles-ci
 * portent `ownerEmail: null` et `paused: false`, et une décision prise sur
 * elles ouvrirait le compte au premier venu, rouvrirait une maison en pause
 * ou facturerait un tarif que l'artisan ne pratique plus. Les valeurs par
 * défaut ne valent ici que pour une base qui répond sans avoir encore de
 * ligne, ou quand aucune base n'est branchée du tout.
 *
 * Les pages de la vitrine mises en cache lisent ici aussi. Une régénération
 * qui lève une erreur laisse servir la dernière page réussie ; une lecture
 * tolérante y aurait figé les tarifs et l'horaire du code jusqu'à la
 * régénération suivante.
 *
 * Une seule lecture par rendu (`cache`) : la racine, ses métadonnées et la
 * page partagent la même ligne, ou la même panne, et une page ne mêle jamais
 * les valeurs de la base et celles du code. Hors rendu (routes d'API, tâche
 * quotidienne), `cache` ne retient rien et chaque appel relit la base.
 */
export const getSettingsStrict = cache(readSettings);

async function readSettings(): Promise<Settings> {
  if (!isDbConfigured()) return FALLBACK_SETTINGS;
  try {
    await ensureSchema();
    const rows = (await sql()`SELECT * FROM nivex_settings WHERE id = 1`) as Row[];
    /* Une lecture réussie efface la panne d'avant : /api/health ne doit pas
       montrer, pour toute la vie de l'instance, une erreur déjà passée. */
    lastReadError = null;
    return hydrate(rows[0]);
  } catch (e) {
    lastReadError = String((e as Error)?.message ?? e).slice(0, 300);
    throw new SettingsUnavailableError(lastReadError);
  }
}

/**
 * Lecture tolérante, pour l'affichage seulement, dans les pages rendues à
 * chaque visite : si la base n'est pas branchée, on renvoie les valeurs par
 * défaut plutôt que de faire tomber la page. Les pages mises en cache lisent
 * la version stricte, pour ne pas figer ces valeurs-là.
 *
 * Cette tolérance a un prix, et il faut le connaître : les valeurs par
 * défaut portent `connected: false`. Une base qui répond mal se lit donc
 * exactement comme un compte Google absent, et l'espace artisan annonce
 * « Non connecté » alors que le jeton se porte bien. On consigne donc la
 * cause au passage — sans elle, le diagnostic part dans la mauvaise
 * direction. Rien de ce qui autorise, écrit ou engage la maison ne lit
 * ici : voir `getSettingsStrict`.
 */
export async function getSettings(): Promise<Settings> {
  try {
    return await getSettingsStrict();
  } catch {
    console.error("[nivex] réglages illisibles, retour aux valeurs par défaut :", lastReadError);
    return UNREAD_SETTINGS;
  }
}

/**
 * Ce que rend `getSettings` quand la base n'a pas répondu : les valeurs du
 * code, dans un objet à part, reconnaissable à son identité.
 *
 * L'horaire du code n'est pas celui de l'artisan. Ce qui l'affiche — le pied
 * de page et la fiche de la maison, que la racine de la vitrine écrit aussi
 * sur les pages rendues à chaque visite — le lit donc par `adminHours`, qui
 * se tait plutôt que d'en réciter un autre : l'horaire affiché est celui de
 * l'onglet Réglages, ou rien. Les pages préparées n'en ont pas besoin : leur
 * lecture stricte fait échouer la régénération, et la dernière page réussie
 * reste servie.
 */
export const UNREAD_SETTINGS: Settings = { ...FALLBACK_SETTINGS };

/**
 * L'horaire que les pages annoncent : celui de l'onglet Réglages, changement
 * daté compris (lib/hours.ts), ou `null` si la base n'a pas pu le dire.
 */
export function adminHours(s: Settings): DayHours[] | null {
  return s === UNREAD_SETTINGS ? null : shownHours(s.hours, s.hoursChange);
}

/**
 * Le changement d'horaire daté rejoint l'horaire de l'onglet Réglages, une
 * fois sa date venue (« AAAA-MM-JJ », à l'heure de Montréal), et s'efface.
 * La tâche du matin l'appelle. Rien ne s'écrit si l'onglet a enregistré
 * l'horaire entre la lecture et l'écriture : le passage du lendemain
 * reprend. Jusque-là, rien n'attend : le moteur et les pages lisent déjà
 * le changement.
 */
export async function applyHoursChange(today: string): Promise<boolean> {
  if (!isDbConfigured()) return false;
  await ensureSchema();
  const row = (await sql()`SELECT hours, hours_change FROM nivex_settings WHERE id = 1`)[0] as Row | undefined;
  const change = readHoursChange(row?.hours_change);
  if (!row || !change || change.from > today) return false;
  const before = row.hours == null ? null : JSON.stringify(row.hours);
  const next = shownHours((row.hours as DayHours[] | null) ?? DEFAULT_HOURS, change);
  const done = (await sql()`
    UPDATE nivex_settings SET hours = ${JSON.stringify(next)}::jsonb, hours_change = NULL, updated_at = now()
    WHERE id = 1
      AND hours_change = ${JSON.stringify(row.hours_change)}::jsonb
      AND hours IS NOT DISTINCT FROM ${before}::jsonb
    RETURNING 1`) as Row[];
  if (done.length) await logEvent("hours_change_applied", { from: change.from, days: change.days.map((d) => d.day) });
  return done.length > 0;
}

let lastReadError: string | null = null;

/** Pourquoi la dernière lecture des réglages a échoué, s'il y a lieu. */
export function settingsReadError(): string | null {
  return lastReadError;
}

/** Jeton de rafraîchissement déchiffré — usage serveur uniquement. */
export async function getRefreshToken(): Promise<string | null> {
  if (!isDbConfigured()) return null;
  await ensureSchema();
  const rows = (await sql()`SELECT refresh_token FROM nivex_settings WHERE id = 1`) as Row[];
  const enc = rows[0]?.refresh_token as string | undefined;
  if (!enc) return null;
  try { return decrypt(enc); } catch { return null; }
}

/**
 * Enregistre le compte Google qui vient de se connecter.
 *
 * Un propriétaire déjà inscrit n'est jamais remplacé : la mise à jour ne
 * retient la ligne que si elle n'a pas encore de propriétaire, ou si c'est
 * le même compte. La route de connexion le vérifie avant, mais sur une
 * lecture ; la base, elle, tranche au moment d'écrire. Rien d'écrit, et
 * c'est une erreur.
 */
export async function saveConnection(input: {
  email: string; name: string | null; picture: string | null; refreshToken?: string | null;
}) {
  await ensureSchema();
  const enc = input.refreshToken ? encrypt(input.refreshToken) : null;
  const rows = (await sql()`
    INSERT INTO nivex_settings (id, owner_email, owner_name, owner_picture, refresh_token,
                                hours, travel_policy, services, connected_at, updated_at)
    VALUES (1, ${input.email}, ${input.name}, ${input.picture}, ${enc},
            ${JSON.stringify(DEFAULT_HOURS)}::jsonb,
            ${JSON.stringify(DEFAULT_ZONE_POLICY)}::jsonb,
            ${JSON.stringify(DEFAULT_SERVICES)}::jsonb,
            now(), now())
    ON CONFLICT (id) DO UPDATE SET
      owner_email   = EXCLUDED.owner_email,
      owner_name    = EXCLUDED.owner_name,
      owner_picture = EXCLUDED.owner_picture,
      refresh_token = COALESCE(EXCLUDED.refresh_token, nivex_settings.refresh_token),
      hours         = COALESCE(nivex_settings.hours, EXCLUDED.hours),
      /* Une grille déjà migrée reste ; toute autre forme cède la place à la
         grille par défaut, jamais l'inverse. */
      travel_policy = CASE WHEN nivex_settings.travel_policy->>'version' = '2'
                           THEN nivex_settings.travel_policy ELSE EXCLUDED.travel_policy END,
      services      = COALESCE(nivex_settings.services, EXCLUDED.services),
      connected_at  = now(),
      updated_at    = now()
    WHERE nivex_settings.owner_email IS NULL
       OR lower(nivex_settings.owner_email) = lower(EXCLUDED.owner_email)
    RETURNING id`) as Row[];
  if (rows.length === 0) throw new NotOwnerError();
}

/** Un autre compte a revendiqué la maison entre la lecture et l'écriture. */
export class NotOwnerError extends Error {
  constructor() {
    super("Ce compte Google n'est pas celui du propriétaire enregistré.");
    this.name = "NotOwnerError";
  }
}

export async function disconnect() {
  await ensureSchema();
  await sql()`UPDATE nivex_settings
              SET refresh_token = NULL, connected_at = NULL, updated_at = now()
              WHERE id = 1`;
}

export type SettingsPatch = Partial<Pick<Settings,
  "calendarId" | "timezone" | "businessName" | "hourlyRate" | "currency" | "minMinutes" |
  "bufferMinutes" | "leadHours" | "horizonDays" | "slotStep" | "firstHourFree" | "firstSessionCents" | "paused" |
  "hours" | "services" | "reviewUrl">>;

/**
 * N'écrit que les colonnes envoyées.
 *
 * Plus de lecture avant l'écriture : une lecture qui échouait rendait les
 * valeurs par défaut, et l'enregistrement d'un seul champ — le choix de
 * l'agenda — remettait alors le tarif, l'horaire, la pause et les
 * prestations ajoutées à leurs valeurs d'usine. Une colonne absente du
 * correctif garde ce qu'elle a en base.
 */
export async function updateSettings(patch: SettingsPatch): Promise<Settings> {
  await ensureSchema();
  const p = patch;
  const int = (v: number | undefined) => (v == null ? null : Math.round(v));
  const rows = (await sql()`
    UPDATE nivex_settings SET
      calendar_id     = COALESCE(${p.calendarId ?? null}, calendar_id),
      timezone        = COALESCE(${p.timezone ?? null}, timezone),
      business_name   = COALESCE(${p.businessName ?? null}, business_name),
      hourly_rate     = COALESCE(${int(p.hourlyRate)}::integer, hourly_rate),
      currency        = COALESCE(${p.currency ?? null}, currency),
      min_minutes     = COALESCE(${int(p.minMinutes)}::integer, min_minutes),
      buffer_minutes  = COALESCE(${int(p.bufferMinutes)}::integer, buffer_minutes),
      lead_hours      = COALESCE(${int(p.leadHours)}::integer, lead_hours),
      horizon_days    = COALESCE(${int(p.horizonDays)}::integer, horizon_days),
      slot_step       = COALESCE(${int(p.slotStep)}::integer, slot_step),
      first_hour_free = COALESCE(${p.firstHourFree ?? null}::boolean, first_hour_free),
      first_session_cents = COALESCE(${p.firstSessionCents == null ? null : firstSessionOf(p.firstSessionCents)}::integer, first_session_cents),
      paused          = COALESCE(${p.paused ?? null}::boolean, paused),
      hours           = COALESCE(${p.hours ? JSON.stringify(p.hours) : null}::jsonb, hours),
      services        = COALESCE(${p.services ? JSON.stringify(p.services) : null}::jsonb, services),
      /* Un lien vidé doit pouvoir s'effacer : COALESCE le garderait. */
      review_url      = CASE WHEN ${p.reviewUrl !== undefined}::boolean
                             THEN NULLIF(${p.reviewUrl ?? ""}, '') ELSE review_url END,
      updated_at      = now()
    WHERE id = 1
    RETURNING *`) as Row[];
  return rows[0] ? hydrate(rows[0]) : getSettingsStrict();
}

/** Le site accepte-t-il des réservations en ligne en ce moment ? */
export function isBookable(s: Settings): boolean {
  return s.connected && !s.paused;
}

/* ============================ Zones et frais ============================ */

/**
 * Enregistre la grille des zones et note ce qui a changé.
 *
 * À part des autres réglages, et c'est voulu : l'onglet Réglages garde sa
 * propre copie de tout ce qu'il affiche, et l'enregistrer ne doit jamais
 * ramener une grille de zones lue avant qu'on la modifie ailleurs. La grille
 * ne s'écrit donc qu'ici, et seulement depuis l'onglet « Zones et frais ».
 */
export async function saveZonePolicy(next: ZonePolicy, author: string | null): Promise<string[]> {
  await ensureSchema();
  /* Lue strictement : comparée à la grille par défaut, une grille illisible
     inscrirait dans l'historique des changements que personne n'a faits. */
  const cur = (await getSettingsStrict()).zonePolicy;
  const changes = describeChanges(cur, next);
  await sql()`
    INSERT INTO nivex_settings (id, travel_policy, updated_at)
    VALUES (1, ${JSON.stringify(next)}::jsonb, now())
    ON CONFLICT (id) DO UPDATE SET travel_policy = EXCLUDED.travel_policy, updated_at = now()`;
  if (changes.length) {
    await sql()`
      INSERT INTO nivex_zone_history (summary, author)
      SELECT value, ${author}
      FROM jsonb_array_elements_text(${JSON.stringify(changes)}::jsonb) WITH ORDINALITY
      ORDER BY ordinality`;
  }
  return changes;
}

export type ZoneHistoryEntry = { at: string; summary: string; author: string | null };

export async function zoneHistory(limit = 150): Promise<ZoneHistoryEntry[]> {
  if (!isDbConfigured()) return [];
  await ensureSchema();
  const rows = (await sql()`
    SELECT created_at, summary, author FROM nivex_zone_history
    ORDER BY id DESC LIMIT ${limit}`) as Row[];
  return rows.map((r) => ({
    at: new Date(r.created_at as string).toISOString(),
    summary: r.summary as string,
    author: (r.author as string) ?? null,
  }));
}
