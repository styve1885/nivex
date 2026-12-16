import bcrypt from "bcryptjs";
import { ensureSchema, logEvent, sql } from "./db";
import { ownerAccessToken, sendGmail, siteOrigin } from "./google";
import { SAFETY_INBOX } from "./brand";
import { dateKey, fromWall, parseDateKey, toWall, addDaysToKey } from "./time";
import {
  safetyAdded, safetyAlert, safetyAlertEnd, safetyCodeReset, safetyNewDevice, safetyProgramme, type SafetyMailVisit,
} from "./email";
import {
  EXTEND_MINUTES, LOCK_MINUTES, MANUAL_KINDS, MAX_FAILURES, TEST_ALERT_MINUTES, ALERT_AFTER_MINUTES,
  codeProblem, needsEndAlert, needsFirstAlert, needsSecondAlert, plannedEnd, visitStatus,
  type ManualKind, type SafetyKind, type SafetyStatus, type SafetyVisit,
} from "./safety-shared";

/**
 * Le suivi de sécurité (11 décembre 2026, demande de l'artisan) : où il est,
 * quand, et une alerte à la personne-ressource s'il ne donne pas de
 * nouvelles. Tout ce qui écrit au suivi part à SAFETY_INBOX, fixée dans le
 * code.
 *
 * Les visites ne sont pas recopiées : elles se lisent dans leurs tables à
 * chaque fois (`loadVisits`), si bien qu'une réservation nouvelle, déplacée
 * ou annulée paraît d'elle-même. Les gestes de l'artisan et les alertes
 * envoyées vivent à part (`nivex_safety_marks`), rattachés par la clé de la
 * visite. Chaque envoi est réservé en base avant de partir : deux passages
 * de la vérification en même temps n'envoient rien deux fois.
 */

export const SAFETY_TZ = "America/Toronto";

const MIN = 60_000;

/* ============================ Lecture ============================ */

type MarkRow = {
  key: string; staff_id: string; arrived_at: Date | null; extended_minutes: number; done_at: Date | null;
  alert1_at: Date | null; alert2_at: Date | null; end_alert_at: Date | null; announced_at: Date | null;
};

type Base = Omit<SafetyVisit, "staffId" | "staffName" | "arrivedAt" | "extendedMinutes" | "alert1At" | "alert2At" | "endAlertAt" | "announcedAt" | "doneAt"> & {
  /** Une fin déjà connue par la source : « Ramassée », « Livrée », « Visite effectuée », départ réel d'une séance Pro. */
  sourceDone: Date | null;
  sourceArrived: Date | null;
  staffId: string;
};

const addr = (...parts: (string | null | undefined)[]) => parts.map((p) => (p ?? "").trim()).filter(Boolean).join(", ");

/** Toutes les visites dont la plage croise [from, to). */
export async function loadVisits(from: Date, to: Date): Promise<SafetyVisit[]> {
  await ensureSchema();
  const q = sql();
  const [bookings, pickups, pros, manual, staff] = await Promise.all([
    q`SELECT id, ref, status, client_name, client_phone, address, city, postal_code, starts_at, ends_at,
             subscription_id, done_at, completed_at
      FROM nivex_bookings WHERE starts_at < ${to} AND ends_at >= ${from}`,
    q`SELECT id, ref, status, client_name, client_phone, address, postal_code, pickup_start, pickup_end,
             delivery_start, delivery_end, subscription_id, picked_at, delivered_at
      FROM nivex_pickups
      WHERE (pickup_start < ${to} AND pickup_end >= ${from}) OR (delivery_start < ${to} AND delivery_end >= ${from})`,
    q`SELECT s.id, s.status, s.starts_at, s.ends_at, s.actual_start, s.actual_end,
             c.business, c.address, c.contact_name, c.phone
      FROM nivex_pro_sessions s JOIN nivex_pro_clients c ON c.id = s.client_id
      WHERE s.starts_at < ${to} AND s.ends_at >= ${from}`,
    q`SELECT * FROM nivex_safety_visits WHERE starts_at < ${to} AND ends_at >= ${from}`,
    q`SELECT id, name FROM nivex_staff`,
  ]);

  const out: Base[] = [];
  for (const b of bookings) {
    const sub = Boolean(b.subscription_id);
    out.push({
      key: `b:${b.id}`, kind: sub ? "subscription" : "home", kindLabel: sub ? "Visite d'abonné" : "Séance à domicile",
      ref: b.ref, startsAt: new Date(b.starts_at), endsAt: new Date(b.ends_at),
      address: addr(b.address, b.city, b.postal_code), clientName: b.client_name, clientPhone: b.client_phone,
      cancelled: b.status === "cancelled", note: null, staffId: "owner",
      sourceDone: b.done_at ? new Date(b.done_at) : b.completed_at ? new Date(b.completed_at) : null, sourceArrived: null,
    });
  }
  for (const p of pickups) {
    const plan = Boolean(p.subscription_id);
    const cancelled = p.status === "cancelled";
    const pStart = new Date(p.pickup_start), pEnd = new Date(p.pickup_end);
    if (pStart < to && pEnd >= from) out.push({
      key: `pk:${p.id}`, kind: plan ? "pickup_plan" : "pickup", kindLabel: plan ? "Passage d'abonnement collecte" : "Collecte",
      ref: p.ref, startsAt: pStart, endsAt: pEnd, address: addr(p.address, p.postal_code),
      clientName: p.client_name, clientPhone: p.client_phone, cancelled, note: null, staffId: "owner",
      sourceDone: p.picked_at ? new Date(p.picked_at) : null, sourceArrived: null,
    });
    /* Un passage d'abonnement rapporte les vêtements du précédent au même
       moment : sa « livraison » n'est pas un déplacement de plus. */
    const dStart = new Date(p.delivery_start), dEnd = new Date(p.delivery_end);
    if (!plan && dStart < to && dEnd >= from) out.push({
      key: `pd:${p.id}`, kind: "delivery", kindLabel: "Livraison", ref: p.ref, startsAt: dStart, endsAt: dEnd,
      address: addr(p.address, p.postal_code), clientName: p.client_name, clientPhone: p.client_phone,
      cancelled, note: null, staffId: "owner",
      sourceDone: p.delivered_at ? new Date(p.delivered_at) : null, sourceArrived: null,
    });
  }
  for (const s of pros) {
    out.push({
      key: `pro:${s.id}`, kind: "pro", kindLabel: `NIVEX Pro · ${s.business}`, ref: null,
      startsAt: new Date(s.starts_at), endsAt: new Date(s.ends_at), address: s.address,
      clientName: s.contact_name, clientPhone: s.phone, cancelled: s.status === "cancelled", note: null, staffId: "owner",
      sourceDone: s.actual_end ? new Date(s.actual_end) : null, sourceArrived: s.actual_start ? new Date(s.actual_start) : null,
    });
  }
  for (const m of manual) {
    const kind: SafetyKind = m.is_test ? "test" : "manual";
    out.push({
      key: `m:${m.id}`, kind, ref: null,
      kindLabel: m.is_test ? "Essai de l'alerte" : MANUAL_KINDS[m.kind as ManualKind] ?? "Autre",
      startsAt: new Date(m.starts_at), endsAt: new Date(m.ends_at), address: m.address,
      clientName: m.client_name, clientPhone: m.client_phone, cancelled: Boolean(m.cancelled_at), note: m.note ?? null,
      staffId: m.staff_id, sourceDone: null, sourceArrived: null,
    });
  }

  const keys = out.map((v) => v.key);
  const marks = keys.length
    ? (await q`SELECT * FROM nivex_safety_marks WHERE key = ANY(${keys})`) as MarkRow[]
    : [];
  const byKey = new Map(marks.map((m) => [m.key, m]));
  const names = new Map(staff.map((s) => [s.id as string, s.name as string]));

  return out.map(({ sourceDone, sourceArrived, ...v }) => {
    const m = byKey.get(v.key);
    const staffId = m?.staff_id && m.staff_id !== "owner" ? m.staff_id : v.staffId;
    return {
      ...v,
      staffId, staffName: names.get(staffId) ?? "Styve",
      arrivedAt: m?.arrived_at ? new Date(m.arrived_at) : sourceArrived,
      extendedMinutes: m?.extended_minutes ?? 0,
      doneAt: m?.done_at ? new Date(m.done_at) : sourceDone,
      alert1At: m?.alert1_at ? new Date(m.alert1_at) : null,
      alert2At: m?.alert2_at ? new Date(m.alert2_at) : null,
      endAlertAt: m?.end_alert_at ? new Date(m.end_alert_at) : null,
      announcedAt: m?.announced_at ? new Date(m.announced_at) : null,
    };
  }).sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
}

/** Le début et la fin du jour de `at`, à Montréal. */
export function dayBounds(at: Date): { key: string; start: Date; end: Date } {
  const key = dateKey(at, SAFETY_TZ);
  const d = parseDateKey(key);
  const n = parseDateKey(addDaysToKey(key, 1));
  return { key, start: fromWall({ ...d, hour: 0, minute: 0 }, SAFETY_TZ), end: fromWall({ ...n, hour: 0, minute: 0 }, SAFETY_TZ) };
}

/** Une visite par sa clé, si elle existe (dans un an autour d'aujourd'hui). */
export async function visitByKey(key: string): Promise<SafetyVisit | null> {
  if (!/^(b|pk|pd|pro|m):[0-9a-f-]{36}$/.test(key)) return null;
  const now = Date.now();
  const list = await loadVisits(new Date(now - 400 * 86_400_000), new Date(now + 400 * 86_400_000));
  return list.find((v) => v.key === key) ?? null;
}

/* ============================ État ============================ */

export type SafetyState = {
  codeSet: boolean; codeSetAt: Date | null; failedCount: number; lockedUntil: Date | null;
  adminVersion: number; suiviVersion: number; programmeOn: string | null; startedAt: Date;
};

export async function safetyState(): Promise<SafetyState> {
  await ensureSchema();
  const [r] = await sql()`SELECT * FROM nivex_safety WHERE id = 1`;
  return {
    codeSet: Boolean(r.code_hash), codeSetAt: r.code_set_at ? new Date(r.code_set_at) : null,
    failedCount: r.failed_count, lockedUntil: r.locked_until ? new Date(r.locked_until) : null,
    adminVersion: r.admin_version, suiviVersion: r.suivi_version,
    programmeOn: r.programme_on ? (r.programme_on instanceof Date ? r.programme_on.toISOString().slice(0, 10) : String(r.programme_on).slice(0, 10)) : null,
    startedAt: new Date(r.started_at),
  };
}

/** Les versions des sessions, lues à chaque requête : « Déconnecter tous les appareils » les avance. */
export async function sessionVersions(): Promise<{ admin: number; suivi: number }> {
  await ensureSchema();
  const [r] = await sql()`SELECT admin_version, suivi_version FROM nivex_safety WHERE id = 1`;
  return { admin: r?.admin_version ?? 1, suivi: r?.suivi_version ?? 1 };
}

/** Déconnecte tous les appareils : admin et page de suivi. */
export async function revokeAll(): Promise<void> {
  await ensureSchema();
  await sql()`UPDATE nivex_safety SET admin_version = admin_version + 1, suivi_version = suivi_version + 1 WHERE id = 1`;
  await logEvent("safety_revoke_all");
}

/* ============================ Le code ============================ */

export type CodeResult = { ok: true } | { ok: false; reason: "locked" | "wrong" | "not_set"; until?: Date };

/**
 * Vérifie un code, verrou compris : 5 codes faux ferment la page 15 minutes
 * (pour tous, puisqu'aucune adresse IP n'est gardée). Le compteur se réserve
 * avant la comparaison : des essais lancés d'un coup comptent tous.
 */
export async function checkCode(code: unknown): Promise<CodeResult> {
  await ensureSchema();
  const q = sql();
  const [r] = await q`SELECT code_hash, locked_until FROM nivex_safety WHERE id = 1`;
  if (!r?.code_hash) return { ok: false, reason: "not_set" };
  if (r.locked_until && new Date(r.locked_until) > new Date()) return { ok: false, reason: "locked", until: new Date(r.locked_until) };
  const good = typeof code === "string" && code.length > 0 && await bcrypt.compare(code, r.code_hash);
  if (good) {
    await q`UPDATE nivex_safety SET failed_count = 0, locked_until = NULL WHERE id = 1`;
    return { ok: true };
  }
  const [u] = await q`
    UPDATE nivex_safety SET
      failed_count = CASE WHEN failed_count + 1 >= ${MAX_FAILURES} THEN 0 ELSE failed_count + 1 END,
      locked_until = CASE WHEN failed_count + 1 >= ${MAX_FAILURES} THEN now() + make_interval(mins => ${LOCK_MINUTES}) ELSE locked_until END
    WHERE id = 1 RETURNING locked_until`;
  const until = u?.locked_until ? new Date(u.locked_until) : null;
  return until && until > new Date() ? { ok: false, reason: "locked", until } : { ok: false, reason: "wrong" };
}

/**
 * Crée ou change le code. Le premier se crée sans ancien code ; ensuite,
 * l'ancien est exigé, et compte dans le verrou. Changer le code ferme les
 * pages de suivi ouvertes.
 */
export async function setCode(current: unknown, next: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
  const problem = codeProblem(next);
  if (problem) return { ok: false, error: problem };
  const state = await safetyState();
  if (state.codeSet) {
    const check = await checkCode(current);
    if (!check.ok) {
      return { ok: false, error: check.reason === "locked"
        ? "Trop de codes faux : réessayez dans 15 minutes." : "L'ancien code est inexact." };
    }
  }
  const hash = await bcrypt.hash(next as string, 12);
  await sql()`UPDATE nivex_safety SET code_hash = ${hash}, code_set_at = now(), suivi_version = suivi_version + 1,
    failed_count = 0, locked_until = NULL WHERE id = 1`;
  await logEvent("safety_code_set", { first: !state.codeSet });
  return { ok: true };
}

/**
 * « Code oublié » (16 décembre 2026) : l'artisan a repassé la connexion
 * Google, l'ancien code n'est pas demandé. L'ancien cesse de valoir, les
 * pages de suivi ouvertes se referment (version avancée), le verrou retombe
 * (il gardait l'ancien code), le journal des accès le note, et un courriel
 * part à SAFETY_INBOX, sans le code.
 */
export async function resetCode(next: unknown, again: unknown, device: string): Promise<{ ok: true; at: Date } | { ok: false; error: string }> {
  const problem = codeProblem(next);
  if (problem) return { ok: false, error: problem };
  if (next !== again) return { ok: false, error: "Les deux nouveaux codes ne sont pas identiques." };
  await ensureSchema();
  const hash = await bcrypt.hash(next as string, 12);
  const [r] = await sql()`UPDATE nivex_safety SET code_hash = ${hash}, code_set_at = now(), suivi_version = suivi_version + 1,
    failed_count = 0, locked_until = NULL WHERE id = 1 RETURNING code_set_at`;
  if (!r) return { ok: false, error: "Le réglage du suivi est introuvable." };
  const at = new Date(r.code_set_at);
  await logEvent("safety_code_reset");
  await logAccess("suivi", "code_reset", device);
  await mailSafety(safetyCodeReset({ at, device, url: `${siteOrigin()}/admin/securite` }), "code_reset");
  return { ok: true, at };
}

/* ============================ Appareils et journal ============================ */

/**
 * Un appareil se présente. Vrai s'il est nouveau pour cet espace : le
 * courriel « Nouvel appareil » part alors à SAFETY_INBOX.
 */
export async function seenDevice(area: "admin" | "suivi", id: string, label: string): Promise<boolean> {
  await ensureSchema();
  const rows = await sql()`
    INSERT INTO nivex_devices (id, area, label) VALUES (${id}, ${area}, ${label})
    ON CONFLICT (id, area) DO UPDATE SET last_seen = now()
    RETURNING (xmax = 0) AS inserted`;
  const fresh = Boolean(rows[0]?.inserted);
  if (fresh) {
    await logAccess(area, "new_device", label);
    await mailSafety(safetyNewDevice({ area, device: label, at: new Date(), url: `${siteOrigin()}/admin/securite` }), "new_device");
  }
  return fresh;
}

export async function logAccess(area: "admin" | "suivi", outcome: string, device: string): Promise<void> {
  try {
    await ensureSchema();
    await sql()`INSERT INTO nivex_safety_access (area, outcome, device) VALUES (${area}, ${outcome}, ${device.slice(0, 120)})`;
  } catch { /* le journal ne fait jamais échouer un accès */ }
}

export async function listAccess(limit = 60) {
  await ensureSchema();
  const rows = await sql()`SELECT at, area, outcome, device FROM nivex_safety_access ORDER BY at DESC LIMIT ${limit}`;
  return rows.map((r) => ({ at: new Date(r.at), area: r.area as string, outcome: r.outcome as string, device: r.device as string }));
}

export async function listDevices() {
  await ensureSchema();
  const rows = await sql()`SELECT area, label, first_seen, last_seen FROM nivex_devices ORDER BY last_seen DESC LIMIT 40`;
  return rows.map((r) => ({ area: r.area as string, label: r.label as string, firstSeen: new Date(r.first_seen), lastSeen: new Date(r.last_seen) }));
}

/* ============================ Courriels ============================ */

/** Envoie un courriel du suivi à SAFETY_INBOX, et à elle seule. Vrai s'il est parti. */
async function mailSafety(m: { subject: string; html: string; text: string }, what: string): Promise<boolean> {
  try {
    const at = await ownerAccessToken();
    if (!at) throw new Error("google_not_connected");
    await sendGmail(at, { to: SAFETY_INBOX, subject: m.subject, html: m.html, text: m.text, fromName: "NIVEX Sécurité" });
    await logEvent("safety_mail", { what });
    return true;
  } catch (e) {
    await logEvent("safety_mail_failed", { what, error: String((e as Error).message).slice(0, 300) });
    return false;
  }
}

const mailVisit = (v: SafetyVisit): SafetyMailVisit => ({
  kindLabel: v.kindLabel, startsAt: v.startsAt, endsAt: v.endsAt, extendedMinutes: v.extendedMinutes,
  address: v.address, clientName: v.clientName, clientPhone: v.clientPhone, staffName: v.staffName, arrivedAt: v.arrivedAt,
});

const suiviUrl = () => `${siteOrigin()}/suivi`;

async function ensureMark(key: string) {
  await sql()`INSERT INTO nivex_safety_marks (key) VALUES (${key}) ON CONFLICT (key) DO NOTHING`;
}

/* ============================ Les gestes de l'artisan ============================ */

export type Gesture = "arrive" | "extend" | "done";

/** « J'arrive », « Prolonger de 30 min », « Terminé » : l'heure s'enregistre. */
export async function gesture(key: string, g: Gesture): Promise<SafetyVisit | null> {
  const v = await visitByKey(key);
  if (!v || v.cancelled) return null;
  const q = sql();
  await ensureMark(key);
  if (g === "arrive") {
    await q`UPDATE nivex_safety_marks SET arrived_at = COALESCE(arrived_at, now()), updated_at = now() WHERE key = ${key}`;
  } else if (g === "extend") {
    await q`UPDATE nivex_safety_marks SET extended_minutes = extended_minutes + ${EXTEND_MINUTES}, updated_at = now() WHERE key = ${key}`;
  } else {
    await q`UPDATE nivex_safety_marks SET done_at = COALESCE(done_at, now()), arrived_at = COALESCE(arrived_at, ${v.arrivedAt}), updated_at = now() WHERE key = ${key}`;
  }
  await logEvent("safety_gesture", { g, kind: v.kind });
  const after = await visitByKey(key);
  if (after && g === "done") await endAlertIfDue(after);
  return after;
}

async function endAlertIfDue(v: SafetyVisit): Promise<void> {
  if (!needsEndAlert(v)) return;
  const [r] = await sql()`UPDATE nivex_safety_marks SET end_alert_at = now() WHERE key = ${v.key} AND end_alert_at IS NULL RETURNING key`;
  if (!r) return;
  const sent = await mailSafety(safetyAlertEnd({ visit: mailVisit(v), doneAt: v.doneAt!, test: v.kind === "test", url: suiviUrl() }), "end_alert");
  if (!sent) await sql()`UPDATE nivex_safety_marks SET end_alert_at = NULL WHERE key = ${v.key}`;
}

/* ============================ Visites ajoutées à la main ============================ */

export type ManualInput = {
  kind: ManualKind; date: string; start: string; end: string; address: string; name: string; phone: string; note?: string | null;
};

export function manualProblem(i: Partial<ManualInput>): string | null {
  if (!i.kind || !(i.kind in MANUAL_KINDS)) return "Choisissez le type de visite.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(i.date ?? "")) return "La date est requise.";
  if (!/^\d{2}:\d{2}$/.test(i.start ?? "") || !/^\d{2}:\d{2}$/.test(i.end ?? "")) return "Les heures de début et de fin sont requises.";
  if (!i.address?.trim() || i.address.trim().length < 5) return "L'adresse complète est requise.";
  if (!i.name?.trim()) return "Le nom de la personne est requis.";
  if (!i.phone?.trim() || i.phone.replace(/\D/g, "").length < 7) return "Le téléphone de la personne est requis.";
  return null;
}

/** Ajoute une visite. Pour aujourd'hui, le programme déjà parti, « Visite ajoutée aujourd'hui » part tout de suite. */
export async function addManualVisit(i: ManualInput): Promise<{ ok: true; key: string } | { ok: false; error: string }> {
  const problem = manualProblem(i);
  if (problem) return { ok: false, error: problem };
  const d = parseDateKey(i.date);
  const [sh, sm] = i.start.split(":").map(Number);
  const [eh, em] = i.end.split(":").map(Number);
  const starts = fromWall({ ...d, hour: sh, minute: sm }, SAFETY_TZ);
  let ends = fromWall({ ...d, hour: eh, minute: em }, SAFETY_TZ);
  if (ends <= starts) ends = new Date(ends.getTime() + 86_400_000);       // passe minuit
  if (ends.getTime() - starts.getTime() > 16 * 3_600_000) return { ok: false, error: "Une visite dure 16 heures au plus." };
  await ensureSchema();
  const [r] = await sql()`
    INSERT INTO nivex_safety_visits (kind, starts_at, ends_at, address, client_name, client_phone, note)
    VALUES (${i.kind}, ${starts}, ${ends}, ${i.address.trim().slice(0, 300)}, ${i.name.trim().slice(0, 120)},
            ${i.phone.trim().slice(0, 40)}, ${i.note?.trim().slice(0, 500) || null})
    RETURNING id`;
  await logEvent("safety_manual_added", { kind: i.kind });
  await announceAdded(new Date());
  return { ok: true, key: `m:${r.id}` };
}

/** Annule une visite ajoutée à la main. */
export async function cancelManualVisit(key: string): Promise<boolean> {
  const id = /^m:([0-9a-f-]{36})$/.exec(key)?.[1];
  if (!id) return false;
  await ensureSchema();
  const rows = await sql()`UPDATE nivex_safety_visits SET cancelled_at = now() WHERE id = ${id} AND cancelled_at IS NULL AND NOT is_test RETURNING id`;
  return rows.length > 0;
}

/* ============================ L'essai de l'alerte ============================ */

/**
 * « Tester l'alerte » : une fausse visite, finie il y a 55 minutes, dont
 * l'alerte part donc au bout de 5 minutes. Une fois l'alerte partie, la
 * vérification la supprime. Une seule à la fois.
 */
export async function startTest(now = new Date()): Promise<{ ok: true; dueAt: Date } | { ok: false; error: string }> {
  await ensureSchema();
  const [open] = await sql()`SELECT id FROM nivex_safety_visits WHERE is_test LIMIT 1`;
  if (open) return { ok: false, error: "Un essai est déjà en cours." };
  const ends = new Date(now.getTime() - (ALERT_AFTER_MINUTES - TEST_ALERT_MINUTES) * MIN);
  const starts = new Date(ends.getTime() - 60 * MIN);
  await sql()`
    INSERT INTO nivex_safety_visits (kind, starts_at, ends_at, address, client_name, client_phone, note, is_test)
    VALUES ('autre', ${starts}, ${ends}, '123, rue Exemple, Longueuil (adresse fictive)', 'Client fictif (essai)',
            '514 555-0123', 'Essai de l''alerte', true)`;
  await logEvent("safety_test_started");
  return { ok: true, dueAt: new Date(now.getTime() + TEST_ALERT_MINUTES * MIN) };
}

export async function pendingTest(): Promise<{ dueAt: Date } | null> {
  await ensureSchema();
  const [r] = await sql()`SELECT ends_at FROM nivex_safety_visits WHERE is_test LIMIT 1`;
  return r ? { dueAt: new Date(new Date(r.ends_at).getTime() + ALERT_AFTER_MINUTES * MIN) } : null;
}

async function removeTest(id: string) {
  await sql()`DELETE FROM nivex_safety_marks WHERE key = ${`m:${id}`}`;
  await sql()`DELETE FROM nivex_safety_visits WHERE id = ${id} AND is_test`;
  await logEvent("safety_test_removed");
}

/* ============================ La vérification ============================ */

/** Le programme du jour, puis les visites ajoutées depuis. */
async function announceAdded(now: Date): Promise<void> {
  const state = await safetyState();
  const day = dayBounds(now);
  if (state.programmeOn !== day.key) return;                               // le programme n'est pas encore parti
  const visits = (await loadVisits(day.start, day.end))
    .filter((v) => !v.cancelled && v.kind !== "test" && !v.announcedAt && v.startsAt >= day.start);
  for (const v of visits) {
    await ensureMark(v.key);
    const [r] = await sql()`UPDATE nivex_safety_marks SET announced_at = now() WHERE key = ${v.key} AND announced_at IS NULL RETURNING key`;
    if (!r) continue;
    const sent = await mailSafety(safetyAdded({ visit: mailVisit(v), url: suiviUrl() }), "added");
    if (!sent) await sql()`UPDATE nivex_safety_marks SET announced_at = NULL WHERE key = ${v.key}`;
  }
}

/** À partir de 7 h, le programme du jour, une fois. */
async function sendProgramme(now: Date): Promise<void> {
  const w = toWall(now, SAFETY_TZ);
  if (w.hour < 7) return;
  const day = dayBounds(now);
  const [r] = await sql()`UPDATE nivex_safety SET programme_on = ${day.key}::date
    WHERE id = 1 AND programme_on IS DISTINCT FROM ${day.key}::date RETURNING id`;
  if (!r) return;
  const visits = (await loadVisits(day.start, day.end))
    .filter((v) => !v.cancelled && v.kind !== "test" && v.startsAt >= day.start);
  if (!visits.length) return;
  const sent = await mailSafety(safetyProgramme({ day: now, visits: visits.map(mailVisit), url: suiviUrl() }), "programme");
  if (!sent) {
    await sql()`UPDATE nivex_safety SET programme_on = NULL WHERE id = 1 AND programme_on = ${day.key}::date`;
    return;
  }
  for (const v of visits) {
    await ensureMark(v.key);
    await sql()`UPDATE nivex_safety_marks SET announced_at = COALESCE(announced_at, now()) WHERE key = ${v.key}`;
  }
}

export type TickResult = { ran: boolean; alerts: number; seconds: number; ends: number };

/**
 * La vérification : programme du jour, visites ajoutées, alertes, fins
 * d'alerte, essai. Appelée toutes les 5 minutes (workflow GitHub), chaque
 * jour par Vercel, et pendant que l'admin ou la page de suivi est ouverte.
 * Elle ne tourne qu'une fois par 50 secondes, quel que soit l'appelant
 * (`force` pour l'essai et les tests).
 */
export async function tick(now = new Date(), force = false): Promise<TickResult> {
  await ensureSchema();
  const q = sql();
  if (!force) {
    const [r] = await q`UPDATE nivex_safety SET last_tick_at = now()
      WHERE id = 1 AND (last_tick_at IS NULL OR last_tick_at < now() - interval '50 seconds') RETURNING id`;
    if (!r) return { ran: false, alerts: 0, seconds: 0, ends: 0 };
  }
  const result: TickResult = { ran: true, alerts: 0, seconds: 0, ends: 0 };
  try { await sendProgramme(now); } catch (e) { await logEvent("safety_programme_failed", { error: String(e).slice(0, 300) }); }
  try { await announceAdded(now); } catch (e) { await logEvent("safety_added_failed", { error: String(e).slice(0, 300) }); }

  const state = await safetyState();
  /* Les visites des trois derniers jours : une alerte manquée pendant une
     panne part au retour, sans remonter plus loin. */
  const visits = await loadVisits(new Date(now.getTime() - 3 * 86_400_000), new Date(now.getTime() + 86_400_000));
  for (const v of visits) {
    if (needsFirstAlert(v, now, state.startedAt)) {
      await ensureMark(v.key);
      const [r] = await q`UPDATE nivex_safety_marks SET alert1_at = ${now}
        WHERE key = ${v.key} AND alert1_at IS NULL AND done_at IS NULL RETURNING key`;
      if (!r) continue;
      const sent = await mailSafety(safetyAlert({ visit: mailVisit(v), second: false, test: v.kind === "test", url: suiviUrl() }), "alert");
      if (!sent) { await q`UPDATE nivex_safety_marks SET alert1_at = NULL WHERE key = ${v.key}`; continue; }
      result.alerts++;
      /* L'essai : l'alerte est partie, la fausse visite s'efface. */
      if (v.kind === "test") await removeTest(v.key.slice(2));
    } else if (needsSecondAlert(v, now) && v.kind !== "test") {
      const [r] = await q`UPDATE nivex_safety_marks SET alert2_at = ${now}
        WHERE key = ${v.key} AND alert2_at IS NULL AND done_at IS NULL RETURNING key`;
      if (!r) continue;
      const sent = await mailSafety(safetyAlert({ visit: mailVisit(v), second: true, test: false, url: suiviUrl() }), "alert2");
      if (!sent) { await q`UPDATE nivex_safety_marks SET alert2_at = NULL WHERE key = ${v.key}`; continue; }
      result.seconds++;
    } else if (needsEndAlert(v)) {
      await endAlertIfDue(v);
      result.ends++;
    }
  }
  return result;
}

/* ============================ Vues ============================ */

export type VisitView = {
  key: string; kind: SafetyKind; kindLabel: string; ref: string | null;
  startsAt: string; endsAt: string; plannedEnd: string; extendedMinutes: number;
  arrivedAt: string | null; doneAt: string | null;
  address: string; clientName: string; clientPhone: string; staffName: string;
  status: SafetyStatus; alertAt: string | null; note: string | null;
};

export async function viewVisits(from: Date, to: Date, now = new Date()): Promise<VisitView[]> {
  const state = await safetyState();
  const list = await loadVisits(from, to);
  return list.map((v) => ({
    key: v.key, kind: v.kind, kindLabel: v.kindLabel, ref: v.ref,
    startsAt: v.startsAt.toISOString(), endsAt: v.endsAt.toISOString(), plannedEnd: plannedEnd(v).toISOString(),
    extendedMinutes: v.extendedMinutes,
    arrivedAt: v.arrivedAt?.toISOString() ?? null, doneAt: v.doneAt?.toISOString() ?? null,
    address: v.address, clientName: v.clientName, clientPhone: v.clientPhone, staffName: v.staffName,
    status: visitStatus(v, now, state.startedAt), alertAt: v.alert1At?.toISOString() ?? null, note: v.note,
  }));
}

/** Le tableau de la page de suivi : aujourd'hui et à venir (60 jours), puis l'historique (180 jours, 300 visites au plus). */
export async function board(now = new Date()) {
  const today = dayBounds(now);
  const [upcoming, past] = await Promise.all([
    viewVisits(today.start, new Date(today.end.getTime() + 60 * 86_400_000), now),
    viewVisits(new Date(today.start.getTime() - 180 * 86_400_000), today.start, now),
  ]);
  return {
    today: upcoming.filter((v) => new Date(v.startsAt) < today.end && new Date(v.endsAt) >= today.start),
    upcoming: upcoming.filter((v) => new Date(v.startsAt) >= today.end),
    history: past.filter((v) => new Date(v.endsAt) < today.start).reverse().slice(0, 300),
  };
}
