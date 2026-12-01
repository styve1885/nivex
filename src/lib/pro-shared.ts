import { addDaysToKey, dateKey, weekdayOfKey } from "./time";

/**
 * NIVEX Pro en atelier (1er décembre 2026) : ce que l'onglet Entreprises et
 * le serveur partagent, sans dépendance — l'admin l'importe dans le
 * navigateur sans tirer le pilote de base. La logique qui écrit vit dans
 * `lib/pro-sessions.ts`.
 */

/** Le tarif convenu d'une fiche : un des deux du texte de l'artisan, ou un autre montant. */
export type ProRateKind = "ponctuel" | "contrat" | "autre";

export const PRO_RATE_LABELS: Record<ProRateKind, string> = {
  ponctuel: "Ponctuel",
  contrat: "Contrat",
  autre: "Autre montant",
};

/** Le motif du dernier courriel au contact, en clair. */
export const PRO_EMAIL_KIND: Record<string, string> = {
  confirmation: "confirmation",
  update: "horaire mis à jour",
  cancelled: "annulation",
  reminder: "rappel de la veille",
};

/** Ce qu'il faut d'une séance pour savoir si son contact a l'horaire actuel. */
export type ProEmailState = {
  status: string;
  startsAt: Date;
  endsAt: Date;
  clientEmailedAt: Date | null;
  clientEmailKind: string | null;
  clientEmailedFor: Date | null;
  clientEmailedEnd: Date | null;
};

const same = (a: Date | null, b: Date) => Boolean(a) && a!.getTime() === b.getTime();

/**
 * Le contact n'a pas l'horaire actuel de cette séance à venir : il n'en a
 * rien reçu, son dernier courriel annonçait d'autres heures, ou la séance
 * est annulée sans qu'il le sache. Une séance passée n'est jamais en retard.
 */
export function proBehind(s: ProEmailState, now = new Date()): boolean {
  if (s.startsAt.getTime() <= now.getTime()) return false;
  if (s.status === "cancelled") return Boolean(s.clientEmailedAt) && s.clientEmailKind !== "cancelled";
  return !s.clientEmailedAt || s.clientEmailKind === "cancelled"
    || !same(s.clientEmailedFor, s.startsAt) || !same(s.clientEmailedEnd, s.endsAt);
}

/** Les minutes réellement faites, ou `null` tant que l'arrivée et le départ ne sont pas inscrits. */
export function actualMinutes(s: { actualStart: Date | null; actualEnd: Date | null }): number | null {
  if (!s.actualStart || !s.actualEnd) return null;
  const m = Math.round((s.actualEnd.getTime() - s.actualStart.getTime()) / 60_000);
  return m > 0 ? m : null;
}

/** Le montant de tant de minutes à tant de cents de l'heure, au cent près. */
export function amountCents(minutes: number, rateCents: number): number {
  return Math.round((minutes * rateCents) / 60);
}

/** Le lundi de la semaine d'une date, à l'heure de la maison (« 2026-12-07 »). */
export function weekOf(d: Date, tz: string): string {
  const key = dateKey(d, tz);
  return addDaysToKey(key, -((weekdayOfKey(key) + 6) % 7));
}

export type ProWeek = {
  /** Le lundi de la semaine. */
  week: string;
  /** Séances confirmées commencées dans la semaine. */
  sessions: number;
  /** Heures réellement faites, en minutes, et leur montant. */
  minutes: number;
  cents: number;
  /** Séances déjà commencées dont l'arrivée et le départ ne sont pas inscrits. */
  missing: number;
  /** Les minutes prévues de ces séances-là, pour savoir ce qui manque. */
  missingMinutes: number;
};

/**
 * Le total par semaine d'une entreprise, du lundi au dimanche, pour préparer
 * les factures : les heures réelles et leur montant, chaque séance à son
 * tarif. Seules comptent les séances confirmées déjà commencées, ou dont les
 * heures sont inscrites. Une séance sans heures réelles n'entre pas dans le
 * total : elle est comptée à part, « à inscrire ». Aucune taxe.
 */
export function weeklyTotals(
  sessions: {
    status: string; startsAt: Date; endsAt: Date; rateCents: number;
    actualStart: Date | null; actualEnd: Date | null;
  }[],
  tz: string,
  now = new Date(),
): ProWeek[] {
  const weeks = new Map<string, ProWeek>();
  for (const s of sessions) {
    if (s.status !== "confirmed") continue;
    const done = actualMinutes(s);
    if (done === null && s.startsAt.getTime() > now.getTime()) continue;
    const week = weekOf(s.startsAt, tz);
    const w = weeks.get(week) ?? { week, sessions: 0, minutes: 0, cents: 0, missing: 0, missingMinutes: 0 };
    w.sessions++;
    if (done === null) {
      w.missing++;
      w.missingMinutes += Math.round((s.endsAt.getTime() - s.startsAt.getTime()) / 60_000);
    } else {
      w.minutes += done;
      w.cents += amountCents(done, s.rateCents);
    }
    weeks.set(week, w);
  }
  return [...weeks.values()].sort((a, b) => b.week.localeCompare(a.week));
}

/** « 4 h », « 4 h 15 », « 45 min ». */
export function hoursText(min: number): string {
  const h = Math.floor(min / 60), m = min % 60;
  return h && m ? `${h} h ${String(m).padStart(2, "0")}` : h ? `${h} h` : `${m} min`;
}
