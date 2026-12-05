/**
 * Les partenaires (5 décembre 2026, demande de l'artisan) : ce que l'admin,
 * le tunnel et le serveur partagent, sans dépendance. La logique qui écrit
 * vit dans `lib/partners.ts`.
 *
 * Un partenaire (une boutique, par exemple) recommande des clients sous un
 * code (« DIAMO »). Le code ne change aucun prix : il relie le client au
 * premier partenaire qui l'a recommandé, et ce lien vaut une prime, une seule
 * fois par client, selon le barème du partenaire.
 */

/** Les quatre lignes du barème, en cents. */
export type PartnerRates = {
  /** Forfait Cortège, inscrit par l'artisan sur la fiche du client. */
  cortege: number;
  /** Abonnement Essentiel, Premium ou Premium Plus. */
  standard: number;
  vip: number;
  prestige: number;
};

export const DEFAULT_PARTNER_RATES: PartnerRates = { cortege: 5000, standard: 10000, vip: 20000, prestige: 30000 };

export const RATE_LABELS: Record<keyof PartnerRates, string> = {
  cortege: "Forfait Cortège",
  standard: "Abonnement Essentiel, Premium ou Premium Plus",
  vip: "Abonnement VIP",
  prestige: "Abonnement Prestige",
};

/**
 * La ligne du barème d'une formule, par sa clé (jamais par son nom) :
 * `essentiel-2h` est l'Essentiel, `essentiel` le Premium, `confort` le
 * Premium Plus, `executif` le VIP, `grande-famille` le Prestige.
 */
export function rateKeyOfPlan(planKey: string): keyof PartnerRates | null {
  switch (planKey) {
    case "essentiel-2h": case "essentiel": case "confort": return "standard";
    case "executif": return "vip";
    case "grande-famille": return "prestige";
    default: return null;
  }
}

/** Un code lu d'un formulaire : majuscules, lettres, chiffres et tirets, 2 à 20 signes ; sinon `null`. */
export function normalizeCode(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const s = v.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toUpperCase().replace(/\s+/g, "");
  return /^[A-Z0-9-]{2,20}$/.test(s) ? s : null;
}

/** « Julie E. » : le prénom et l'initiale du nom, tout ce que le partenaire apprend d'un client. */
export function firstNameInitial(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "";
  const firstName = parts[0];
  const last = parts.length > 1 ? parts[parts.length - 1] : "";
  return last ? `${firstName} ${last[0].toUpperCase()}.` : firstName;
}

/** Le lien partenaire : la page de réservation, le code déjà rempli. */
export function partnerLink(origin: string, code: string, locale: "fr" | "en" = "fr"): string {
  return `${origin.replace(/\/$/, "")}/${locale}/reserver?code=${encodeURIComponent(code)}`;
}

/* ============================ Les primes ============================ */

export type BonusStatus = "none" | "pending" | "due" | "paid";

export const BONUS_STATUS_LABELS: Record<BonusStatus, string> = {
  none: "Sans prime",
  pending: "En attente",
  due: "À verser",
  paid: "Versée",
};

/** Ce qu'il faut savoir d'un client recommandé pour décider de sa prime. */
export type BonusFacts = {
  /** Les abonnements du client : formule et dates des cycles payés, dans l'ordre. */
  subscriptions: { planKey: string; planName: string; paidAt: string[] }[];
  /** Une séance d'essai (ou une séance à la carte) réservée. */
  hasSession: boolean;
  /** Forfait Cortège inscrit par l'artisan, et la séance marquée faite. */
  cortegeDate: string | null;
  cortegeDoneAt: string | null;
  /** La prime déjà versée : figée, quoi que disent les faits. */
  paid: { at: string; cents: number; service: string } | null;
};

export type Bonus = {
  status: BonusStatus;
  /** Le service qui vaut la prime : « Abonnement VIP », « Forfait Cortège », « Séance d'essai ». */
  service: string;
  cents: number;
  /** Depuis quand elle est due (le 2ᵉ cycle payé, la séance du Cortège faite). */
  dueAt: string | null;
  /** Ce qui manque encore : « 1 paiement sur 2 », « séance du Cortège à faire ». */
  detail: string | null;
};

/**
 * La prime d'un client, une seule fois : un abonnement la rend due à son
 * deuxième cycle payé ; un Forfait Cortège, quand sa séance est marquée faite ;
 * une séance d'essai seule n'en vaut pas. Un abonnement l'emporte sur le
 * Cortège tant que rien n'est dû ; ce qui est dû le premier l'emporte ensuite.
 * Une prime versée reste ce qu'elle était.
 */
export function bonusOf(f: BonusFacts, rates: PartnerRates): Bonus {
  if (f.paid) return { status: "paid", service: f.paid.service, cents: f.paid.cents, dueAt: null, detail: null };

  const subs = f.subscriptions
    .map((s) => {
      const key = rateKeyOfPlan(s.planKey);
      const paid = [...s.paidAt].sort();
      return { ...s, key, paid, dueAt: paid.length >= 2 ? paid[1] : null };
    })
    .filter((s) => s.key);
  const cortege = f.cortegeDate
    ? { service: "Forfait Cortège", cents: rates.cortege, dueAt: f.cortegeDoneAt }
    : null;

  const candidates = [
    ...subs.filter((s) => s.dueAt).map((s) => ({ service: `Abonnement ${s.planName}`, cents: rates[s.key!], dueAt: s.dueAt! })),
    ...(cortege?.dueAt ? [{ service: cortege.service, cents: cortege.cents, dueAt: cortege.dueAt }] : []),
  ].sort((a, b) => a.dueAt.localeCompare(b.dueAt));
  if (candidates[0]) return { status: "due", ...candidates[0], detail: null };

  const best = [...subs].sort((a, b) => b.paid.length - a.paid.length)[0];
  if (best) {
    return {
      status: "pending", service: `Abonnement ${best.planName}`, cents: rates[best.key!], dueAt: null,
      detail: `${best.paid.length} paiement${best.paid.length > 1 ? "s" : ""} sur 2`,
    };
  }
  if (cortege) return { status: "pending", service: cortege.service, cents: cortege.cents, dueAt: null, detail: "séance du Cortège à marquer faite" };
  return { status: "none", service: f.hasSession ? "Séance d'essai" : "Aucun service encore", cents: 0, dueAt: null, detail: null };
}

/** « 50 $ » / « 150,50 $ ». */
export function bonusMoney(cents: number): string {
  return new Intl.NumberFormat("fr-CA", {
    style: "currency", currency: "CAD", minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
  }).format(cents / 100);
}
