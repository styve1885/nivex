export type AdminBooking = {
  id: string; ref: string; status: string;
  clientName: string; clientEmail: string; clientPhone: string;
  address: string; city: string; postalCode: string; notes: string | null;
  /* La séance et ses pièces à l'unité, ou le panier d'un rendez-vous d'avant (voir items.ts). */
  items: { key: string; label: string; qty: number; cents?: number; toCents?: number }[];
  startsAt: string; endsAt: string; durationMinutes: number;
  /* Minutes passées sur place hors de la séance : 0 aujourd'hui, 15 pour l'ancien déroulement. */
  setupMinutes: number;
  estimateCents: number; currency: string; firstHourFree: boolean; createdAt: string;
  /* Frais de route, hors estimation : zéro pour la plupart des adresses. */
  travelFeeCents: number; travelZone: string | null;
  /* Ce qui a suivi la réservation — ou ce qui a manqué. */
  emailSent: boolean; inCalendar: boolean;
  /* Une visite d'abonnement : son montant se règle avec le cycle, pas ici. */
  subscription: boolean;
  /* Les rappels de séance d'une séance à la carte (le rappel de la veille).
     Une visite d'abonné suit sa fiche, dans l'onglet Abonnés. */
  reminders: boolean;
  /* « Avez-vous une planche à repasser en bon état ? » : la réponse du client
     au tunnel. Nulle pour une visite d'abonné et une séance d'avant la
     question. « no » et « unsure » : à contacter avant la séance. */
  ironingBoard: "yes" | "no" | "unsure" | null;
  /* Zone C (30 décembre 2026) : la séance attend l'appel de l'artisan ;
     « Client appelé, séance confirmée » envoie la confirmation. */
  awaitingCall: boolean;
  /* Une visite d'abonné marquée effectuée : elle ne s'annule plus, sauf à
     retirer d'abord la mention depuis l'onglet Abonnés. */
  done: boolean;
  /* Le dernier courriel parti au client pour ce rendez-vous : quand, pourquoi
     (« legacy » : une confirmation d'avant la note, sans date), et l'heure de
     séance qu'il annonçait. `clientBehind` : le client n'a pas l'horaire
     actuel (déplacé ou annulé sans l'avertir, ou rien reçu). */
  clientEmailedAt: string | null;
  clientEmailKind: string | null;
  clientEmailedFor: string | null;
  clientBehind: boolean;
  /* D'où vient ce client. Tout y est nul pour les rendez-vous pris avant
     que la provenance ne soit mesurée : « inconnu » n'est pas une erreur. */
  origin: {
    heardFrom: string | null;
    heardFromLabel: string | null;
    /** La réservation suit un clic sur une annonce Google Ads (`gclid`). */
    googleAds?: boolean;
    /** Le prénom du lien de recommandation suivi (?ref=). */
    referral: string | null;
    source: string | null;
    campaign: string | null;
    referrer: string | null;
    landing: string | null;
    firstSeenAt: string | null;
    visits: number | null;
  };
};

/** L'état réel du lien avec Google, mesuré en s'en servant. */
export type GoogleLink = { usable: boolean; reason: string | null };

export type AdminStats = {
  upcoming: number; thisMonth: number; cancelled: number;
  total: number; monthCents: number; clients: number;
};

/** Une fiche d'entreprise NIVEX Pro (onglet Entreprises, 1er décembre 2026). */
export type AdminProClient = {
  id: string; business: string; address: string; contactName: string; phone: string; email: string;
  rateKind: "ponctuel" | "contrat" | "autre"; rateCents: number; notes: string | null;
  locale: "fr" | "en"; reminders: boolean;
};

/** Une séance NIVEX Pro en atelier, telle que l'admin l'affiche. */
export type AdminProSession = {
  id: string; clientId: string; business: string; address: string;
  seriesId: string | null;
  /* Les séances confirmées de la série, et la dernière date : « série de 8, jusqu'au 26 janv. ». */
  seriesCount: number; seriesLast: string | null;
  status: "confirmed" | "cancelled";
  startsAt: string; endsAt: string; rateCents: number; notes: string | null;
  actualStart: string | null; actualEnd: string | null;
  /** Les pièces repassées, par catégorie, inscrites avec les heures réelles. */
  pieces: import("@/lib/invoice-shared").Pieces | null;
  inCalendar: boolean; calendarOk: boolean;
  clientEmailedAt: string | null; clientEmailKind: string | null;
  clientEmailedFor: string | null; clientEmailedEnd: string | null;
  /* Le contact n'a pas l'horaire actuel (`proBehind`), décidé par le serveur. */
  behind: boolean;
  /* Pas encore commencée : on peut la modifier, l'annuler, l'annoncer. */
  upcoming: boolean;
};

/** Tout ce que l'admin reçoit de NIVEX Pro ; `failed` : la base n'a pas répondu. */
export type AdminPro = {
  failed: boolean;
  clients: AdminProClient[];
  sessions: AdminProSession[];
  weeks: Record<string, import("@/lib/pro-shared").ProWeek[]>;
  /** La marge de trajet avant et après chaque séance, en minutes. */
  travelMinutes: number;
};

/** Une facture, telle que la liste de l'onglet Factures et les boutons des séances la lisent. */
export type AdminInvoice = {
  id: string;
  number: string | null;
  status: "draft" | "issued" | "sent" | "paid" | "cancelled";
  kind: "pro" | "home" | "subscription" | "pickup";
  name: string;
  email: string;
  issueDate: string | null;
  dueDate: string | null;
  totalCents: number;
  sentAt: string | null;
  paidAt: string | null;
  method: "cash" | "interac" | "card" | "other" | null;
  /** AAAA-MM : le mois d'émission, ou de création pour un brouillon. */
  month: string;
  createdAt: string;
  bookingId: string | null;
  subscriptionId: string | null;
  subCycle: number | null;
  proClientId: string | null;
  proSessionIds: string[];
  /** La collecte facturée (6 décembre 2026). */
  pickupId: string | null;
};

/** Les factures et leurs réglages (1er décembre 2026). */
export type AdminInvoices = {
  failed: boolean;
  list: AdminInvoice[];
  settings: { taxesEnabled: boolean; gstNumber: string; qstNumber: string; outsidePaidCents: number; homeAuto: boolean };
  next: { year: number; next: number; min: number };
  summary: {
    year: number; paidYearCents: number; outsideCents: number; paid12Cents: number;
    billed12Cents: number; unpaidCents: number; unpaidCount: number;
  };
  /** « Séance terminée » et « Envoyer la facture » de chaque rendez-vous à domicile qui en dit quelque chose. */
  bookings: Record<string, { completedAt: string | null; auto: boolean | null }>;
  /** « Envoyer la facture » de chaque abonné. */
  subscriptions: Record<string, boolean>;
  /** « Envoyer la facture » et le regroupement de chaque entreprise. */
  proClients: Record<string, { auto: boolean; grouping: "session" | "week" }>;
  /** Les séances en atelier déjà sur une facture en cours, et laquelle. */
  proInvoiced: Record<string, string>;
};

/** Les partenaires, leurs clients recommandés et leurs primes (5 décembre 2026). */
export type AdminPartners = {
  failed: boolean;
  /** L'adresse du site, pour écrire les liens partenaires. */
  origin: string;
  partners: {
    id: string; name: string; code: string; contactName: string | null; phone: string | null; email: string | null;
    active: boolean; rates: import("@/lib/partners-shared").PartnerRates;
  }[];
  clients: {
    id: string; partnerId: string; email: string; name: string; source: string; createdAt: string;
    cortegeDate: string | null; cortegeDone: boolean; bonusPaidAt: string | null;
    bonus: import("@/lib/partners-shared").Bonus;
  }[];
};
