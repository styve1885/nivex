/**
 * Le suivi de sécurité, sans dépendance : ce que l'admin, la page /suivi et
 * le serveur partagent (11 décembre 2026, demande de l'artisan).
 *
 * Une visite est n'importe quel déplacement chez quelqu'un : séance à
 * domicile, visite d'abonné, collecte, livraison, passage d'abonnement
 * collecte, séance NIVEX Pro, ou visite ajoutée à la main. Elle se reconnaît
 * à sa clé (`b:<id>`, `pk:<id>`, `pd:<id>`, `pro:<id>`, `m:<id>`), à laquelle
 * se rattachent les gestes de l'artisan (`nivex_safety_marks`).
 */

/** Une alerte part une heure après la fin prévue, prolongations comprises. */
export const ALERT_AFTER_MINUTES = 60;
/** La seconde alerte, une heure après la première. */
export const SECOND_ALERT_MINUTES = 60;
/** « Prolonger » ajoute une demi-heure. */
export const EXTEND_MINUTES = 30;
/** Le code de la page de suivi : au moins 10 caractères (et 72 octets au plus, la limite de bcrypt). */
export const CODE_MIN = 10;
export const CODE_MAX_BYTES = 72;
/** 5 codes faux ferment la page 15 minutes. */
export const MAX_FAILURES = 5;
export const LOCK_MINUTES = 15;
/** La page de suivi se reverrouille après 10 minutes sans activité. */
export const IDLE_MINUTES = 10;
/** L'essai de l'alerte part au bout de 5 minutes. */
export const TEST_ALERT_MINUTES = 5;

export type SafetyKind = "home" | "subscription" | "pickup" | "delivery" | "pickup_plan" | "pro" | "manual" | "test";
export type SafetyStatus = "planned" | "ongoing" | "done" | "alert" | "cancelled";

/** Les visites ajoutées à la main. */
export const MANUAL_KINDS = { prospect: "Prospect", boutique: "Boutique", nettoyeur: "Nettoyeur", autre: "Autre" } as const;
export type ManualKind = keyof typeof MANUAL_KINDS;

export const STATUS_LABELS: Record<SafetyStatus, string> = {
  planned: "Prévue", ongoing: "En cours", done: "Terminée", alert: "En alerte", cancelled: "Annulée",
};

export type SafetyVisit = {
  key: string;
  kind: SafetyKind;
  /** « Séance à domicile », « Collecte », « Prospect »… */
  kindLabel: string;
  ref: string | null;
  startsAt: Date;
  endsAt: Date;
  extendedMinutes: number;
  address: string;
  clientName: string;
  clientPhone: string;
  staffId: string;
  staffName: string;
  arrivedAt: Date | null;
  doneAt: Date | null;
  cancelled: boolean;
  alert1At: Date | null;
  alert2At: Date | null;
  endAlertAt: Date | null;
  announcedAt: Date | null;
  note: string | null;
};

const MIN = 60_000;

/** La fin prévue, prolongations comprises. */
export function plannedEnd(v: Pick<SafetyVisit, "endsAt" | "extendedMinutes">): Date {
  return new Date(v.endsAt.getTime() + v.extendedMinutes * MIN);
}

/** L'heure où l'alerte part si « Terminé » n'a pas été touché. */
export function alertDueAt(v: Pick<SafetyVisit, "endsAt" | "extendedMinutes">): Date {
  return new Date(plannedEnd(v).getTime() + ALERT_AFTER_MINUTES * MIN);
}

/**
 * Le statut d'une visite. `since` est la mise en service du suivi : une
 * visite finie avant n'a jamais pu être validée, elle se lit « terminée »
 * et n'alerte personne.
 */
export function visitStatus(v: SafetyVisit, now: Date, since: Date): SafetyStatus {
  if (v.cancelled) return "cancelled";
  if (v.doneAt) return "done";
  if (v.alert1At) return "alert";
  const due = alertDueAt(v);
  if (now >= due) return v.kind === "test" || plannedEnd(v) >= since ? "alert" : "done";
  if (v.arrivedAt || now >= v.startsAt) return "ongoing";
  return "planned";
}

/** La première alerte est-elle due ? */
export function needsFirstAlert(v: SafetyVisit, now: Date, since: Date): boolean {
  return !v.cancelled && !v.doneAt && !v.alert1At && (v.kind === "test" || plannedEnd(v) >= since) && now >= alertDueAt(v);
}

/** La seconde ? */
export function needsSecondAlert(v: SafetyVisit, now: Date): boolean {
  return !v.cancelled && !v.doneAt && Boolean(v.alert1At) && !v.alert2At
    && now.getTime() >= v.alert1At!.getTime() + SECOND_ALERT_MINUTES * MIN;
}

/** La fin d'alerte : validée après une alerte, pas encore annoncée. */
export function needsEndAlert(v: SafetyVisit): boolean {
  return Boolean(v.alert1At) && Boolean(v.doneAt) && !v.endAlertAt;
}

/** Le code proposé est-il acceptable ? Rend le motif du refus, ou null. */
export function codeProblem(code: unknown): string | null {
  if (typeof code !== "string") return "Le code est requis.";
  if (code.length < CODE_MIN) return `Le code doit compter au moins ${CODE_MIN} caractères.`;
  if (new TextEncoder().encode(code).length > CODE_MAX_BYTES) return "Le code est trop long (72 octets au plus).";
  return null;
}

/** Le nom lisible d'un appareil, tiré de son agent : « iPhone · Safari », « Windows · Edge ». */
export function deviceLabel(ua: string | null | undefined): string {
  const s = ua ?? "";
  const os = /iPhone/.test(s) ? "iPhone" : /iPad/.test(s) ? "iPad" : /Android/.test(s) ? "Android"
    : /Windows/.test(s) ? "Windows" : /Mac OS X|Macintosh/.test(s) ? "Mac" : /Linux/.test(s) ? "Linux" : "Appareil inconnu";
  const browser = /Edg\//.test(s) ? "Edge" : /OPR\/|Opera/.test(s) ? "Opera" : /SamsungBrowser/.test(s) ? "Samsung Internet"
    : /Firefox\//.test(s) ? "Firefox" : /CriOS|Chrome\//.test(s) ? "Chrome" : /Safari\//.test(s) ? "Safari" : null;
  return browser ? `${os} · ${browser}` : os;
}
