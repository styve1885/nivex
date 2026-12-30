/**
 * Zones desservies et frais de déplacement.
 *
 * Deux étages. Des **secteurs** — Longueuil, Verdun, Candiac… —, chacun
 * reconnu aux trois premiers caractères du code postal, et rattaché à une
 * **zone** qui porte les frais. Le secteur est ce que le client lit et ce que
 * Google affiche ; la zone est ce qu'il paie. Un secteur change de zone d'un
 * clic, une zone change de tarif sans toucher à ses secteurs.
 *
 * Deux principes gouvernent ces frais, et ils tiennent ensemble dans une
 * seule décision : ils vivent dans leur propre colonne, jamais fondus dans
 * l'estimation.
 *
 *  — Ils ne sont pas du temps de repassage. L'offre « première heure
 *    offerte » escompte des heures de travail ; elle n'a donc aucune prise
 *    sur eux, ni pour les effacer ni pour les réduire.
 *
 *  — Ils se règlent depuis l'espace artisan. Secteurs, préfixes, zones et
 *    montants sont des décisions commerciales : elles ne doivent pas
 *    demander une mise en production.
 *
 * Ce module ne parle à personne : il reçoit un code postal et une durée, et
 * rend un verdict. C'est ce qui le rend vérifiable sans réseau ni base.
 */

export type Zone = {
  key: string;
  nameFr: string;
  nameEn: string;
  /** Frais d'une séance plus courte que le seuil, en cents. */
  shortFeeCents: number;
  /** Frais d'une séance qui atteint le seuil, en cents. */
  longFeeCents: number;
  /**
   * Ce qu'on appelle une longue séance, propre à chaque zone.
   *
   * Le seuil est atteint, non dépassé : trois heures tout rond paient déjà
   * le tarif réduit. C'est la lecture qui favorise le client, et celle qu'on
   * a annoncée.
   */
  thresholdMinutes: number;
  /**
   * Ce que la zone reconnaît en plus de ses secteurs (30 décembre 2026) :
   * rien (`""`), tout autre code postal en H — le reste de l'île de Montréal
   * et Laval (`"H"`) —, ou tout autre code postal canadien valide (`"*"`).
   * Un secteur l'emporte toujours, puis la zone du H, puis celle du Canada :
   * plus aucune adresse canadienne n'est refusée.
   */
  fallback?: ZoneFallback;
  /**
   * La réservation s'enregistre et le créneau est retenu, mais le client lit
   * qu'on l'appellera pour confirmer la séance et le déplacement ; l'artisan
   * confirme ensuite depuis l'admin (« Client appelé, séance confirmée »).
   */
  callFirst?: boolean;
  /** La version courte de la zone, pour la page Tarifs. Vide : la liste de ses secteurs. */
  summaryFr?: string;
  summaryEn?: string;
};

export type ZoneFallback = "" | "H" | "*";

export type Sector = {
  key: string;
  nameFr: string;
  nameEn: string;
  /** Les trois premiers caractères des codes postaux couverts. */
  prefixes: string[];
  zoneKey: string;
  enabled: boolean;
  /**
   * Le secteur paraît dans la liste « Copier pour Google » (vrai par défaut).
   * La fiche Google n'accepte que 20 zones desservies : un arrondissement que
   * sa ville couvre déjà s'en retire sans quitter la grille.
   */
  google?: boolean;
};

/**
 * La grille complète. L'ordre des tableaux est celui de l'affichage : les
 * zones dans l'ordre où elles sont rangées, et dans chaque zone ses secteurs
 * dans l'ordre du tableau.
 *
 * `version` n'est pas décoratif : c'est lui qui distingue cette forme de
 * celles que la colonne a portées avant (voir `readZonePolicy`).
 */
export type ZonePolicy = { version: 2; zones: Zone[]; sectors: Sector[] };

export const POLICY_VERSION = 2 as const;
export const PREFIX_RE = /^[A-Z]\d[A-Z]$/;

const sector = (key: string, nameFr: string, nameEn: string, zoneKey: string, prefixes: string[]): Sector =>
  ({ key, nameFr, nameEn, prefixes, zoneKey, enabled: true });

/*
 * Trois zones depuis le 30 décembre 2026 (décision de l'artisan : « je me
 * déplace maintenant partout »). La zone A, sans frais : la Rive-Sud proche,
 * Chambly, Candiac, La Prairie et le centre de Montréal, élargi ce jour-là à
 * Hochelaga, Rosemont, Villeray, Côte-des-Neiges et au sud-ouest. La zone B,
 * à 15 $ sous trois heures et 10 $ à partir de trois heures :
 * Saint-Jean-sur-Richelieu, Sainte-Julie, la Rive-Sud plus éloignée, et tout
 * autre code en H, le reste de l'île et Laval (`fallback: "H"`). La zone C, à
 * 25 $ et 20 $ : tout autre code postal canadien (`fallback: "*"`), le client
 * appelé avant la confirmation (`callFirst`). La production y est passée par
 * la migration `zones-2026-12-abc` (db.ts, `threeZones2026`), à partir de la
 * grille enregistrée.
 */

/** Les textes courts des trois zones, posés par la migration quand ils manquent. */
export const ZONE_SUMMARIES = {
  a: { fr: "Le centre de Montréal et la Rive-Sud proche.", en: "Central Montreal and the nearby South Shore." },
  b: { fr: "Le reste de l'île de Montréal, Laval et la Rive-Sud plus éloignée.", en: "The rest of the island of Montreal, Laval and the outer South Shore." },
  c: { fr: "Partout ailleurs au Canada.", en: "Anywhere else in Canada." },
} as const;

/** La zone C du 30 décembre 2026 : tout autre code canadien, client appelé avant la confirmation. */
export const ZONE_C: Zone = {
  key: "c", nameFr: "Zone C", nameEn: "Zone C", shortFeeCents: 2500, longFeeCents: 2000, thresholdMinutes: 180,
  fallback: "*", callFirst: true, summaryFr: ZONE_SUMMARIES.c.fr, summaryEn: ZONE_SUMMARIES.c.en,
};

/** Les quartiers de l'île qui entrent en zone A le 30 décembre 2026. */
export const ZONE_A_2026_12: Sector[] = [
  sector("hochelaga-maisonneuve", "Hochelaga-Maisonneuve", "Hochelaga-Maisonneuve", "a", ["H1V", "H1W"]),
  sector("rosemont", "Rosemont–La Petite-Patrie", "Rosemont–La Petite-Patrie", "a", ["H1T", "H1X", "H1Y", "H2G", "H2S"]),
  sector("villeray", "Villeray et Parc-Extension", "Villeray and Parc-Extension", "a", ["H2E", "H2P", "H2R", "H3N"]),
  sector("centre-sud", "Centre-Sud", "Centre-Sud", "a", ["H2K"]),
  sector("cote-des-neiges", "Côte-des-Neiges", "Côte-des-Neiges", "a", ["H3S", "H3T", "H3V", "H3W", "H3X"]),
  sector("petite-bourgogne", "Petite-Bourgogne et Pointe-Saint-Charles", "Little Burgundy and Pointe-Saint-Charles", "a", ["H3J", "H3K"]),
  sector("saint-henri", "Saint-Henri", "Saint-Henri", "a", ["H4C"]),
  sector("tours-centre-ville", "Tours du centre-ville", "Downtown towers", "a", ["H4Z", "H5A", "H5B"]),
];

/**
 * Les secteurs nommés de la zone B, ajoutés le 30 décembre 2026. Le reste de
 * l'île et Laval y entrent sans liste, par la zone du H ; Montréal-Nord y est
 * nommé parce qu'une cliente de Montréal-Nord n'avait pas pu réserver.
 */
export const ZONE_B_2026_12: Sector[] = [
  /* Dans l'ordre de la liste « Copier pour Google », qui s'arrête à 20
     lignes : les villes les plus peuplées d'abord. */
  sector("chateauguay", "Châteauguay", "Châteauguay", "b", ["J6J", "J6K"]),
  sector("beloeil", "Belœil", "Belœil", "b", ["J3G"]),
  sector("mont-saint-hilaire", "Mont-Saint-Hilaire", "Mont-Saint-Hilaire", "b", ["J3H"]),
  sector("saint-constant", "Saint-Constant", "Saint-Constant", "b", ["J5A"]),
  sector("saint-basile-le-grand", "Saint-Basile-le-Grand", "Saint-Basile-le-Grand", "b", ["J3N"]),
  sector("sainte-catherine", "Sainte-Catherine", "Sainte-Catherine", "b", ["J5C"]),
  sector("delson", "Delson", "Delson", "b", ["J5B"]),
  sector("mcmasterville", "McMasterville", "McMasterville", "b", ["J3G"]),
  sector("montreal-nord", "Montréal-Nord", "Montréal-Nord", "b", ["H1G", "H1H"]),
];

export const DEFAULT_ZONE_POLICY: ZonePolicy = {
  version: POLICY_VERSION,
  zones: [
    { key: "a", nameFr: "Zone A", nameEn: "Zone A", shortFeeCents: 0, longFeeCents: 0, thresholdMinutes: 180,
      summaryFr: ZONE_SUMMARIES.a.fr, summaryEn: ZONE_SUMMARIES.a.en },
    { key: "b", nameFr: "Zone B", nameEn: "Zone B", shortFeeCents: 1500, longFeeCents: 1000, thresholdMinutes: 180,
      fallback: "H", summaryFr: ZONE_SUMMARIES.b.fr, summaryEn: ZONE_SUMMARIES.b.en },
    ZONE_C,
  ],
  sectors: [
    /* Saint-Lambert d'abord, toujours : c'est le secteur que la maison met en
       avant. Vieux-Longueuil et Longueuil partagent leurs préfixes, dans la
       même zone : le premier nomme l'arrondissement qu'on cherche, le second
       la ville. */
    sector("saint-lambert", "Saint-Lambert", "Saint-Lambert", "a", ["J4P", "J4R", "J4S"]),
    { ...sector("vieux-longueuil", "Vieux-Longueuil", "Vieux-Longueuil", "a", ["J4G", "J4H", "J4J", "J4K", "J4L", "J4M", "J4N"]), google: false },
    sector("longueuil", "Longueuil", "Longueuil", "a", ["J4G", "J4H", "J4J", "J4K", "J4L", "J4M", "J4N"]),
    /* Greenfield Park, Saint-Hubert et le Vieux-Longueuil sont des
       arrondissements de Longueuil : la fiche Google, limitée à 20 zones, les
       a par Longueuil. */
    { ...sector("greenfield-park", "Greenfield Park", "Greenfield Park", "a", ["J4V"]), google: false },
    { ...sector("saint-hubert", "Saint-Hubert", "Saint-Hubert", "a", ["J3Y", "J3Z", "J4T"]), google: false },
    sector("brossard", "Brossard", "Brossard", "a", ["J4W", "J4X", "J4Y", "J4Z"]),
    sector("boucherville", "Boucherville", "Boucherville", "a", ["J4B"]),
    sector("saint-bruno", "Saint-Bruno-de-Montarville", "Saint-Bruno-de-Montarville", "a", ["J3V"]),
    sector("varennes", "Varennes", "Varennes", "a", ["J3X"]),
    /* J3L couvre aussi Carignan, et J5R à la fois Candiac et La Prairie : le
       code postal ne sépare pas ces villes, qui restent donc dans la même
       zone. */
    sector("chambly", "Chambly", "Chambly", "a", ["J3L"]),
    sector("candiac", "Candiac", "Candiac", "a", ["J5R"]),
    sector("la-prairie", "La Prairie", "La Prairie", "a", ["J5R"]),
    sector("ile-des-soeurs", "L'Île-des-Sœurs", "Nuns' Island", "a", ["H3E"]),
    sector("verdun", "Verdun", "Verdun", "a", ["H4G", "H4H"]),
    sector("vieux-montreal", "Vieux-Montréal", "Old Montreal", "a", ["H2Y"]),
    sector("westmount", "Westmount", "Westmount", "a", ["H3Y", "H3Z"]),
    sector("outremont", "Outremont", "Outremont", "a", ["H2V"]),
    sector("centre-ville", "Centre-ville de Montréal", "Downtown Montreal", "a",
      ["H3A", "H3B", "H3G", "H3H", "H3C", "H2Z", "H2L", "H2X"]),
    sector("plateau", "Le Plateau-Mont-Royal", "Plateau-Mont-Royal", "a", ["H2J", "H2T", "H2W", "H2H"]),
    sector("saint-jean", "Saint-Jean-sur-Richelieu", "Saint-Jean-sur-Richelieu", "b", ["J2W", "J2X", "J2Y", "J3A", "J3B"]),
    /* Sainte-Julie est passée en zone B chez l'artisan avant le 30 décembre
       2026 : la grille par défaut la range de même. */
    sector("sainte-julie", "Sainte-Julie", "Sainte-Julie", "b", ["J3E"]),
    /* Griffintown et Ville de Mont-Royal depuis le 13 novembre 2026, pour la
       liste de quartiers de l'artisan (lib/areas.ts), à la suite, comme la
       migration `secteurs-2026-11` les a posés en production
       (`addAreaSectors`) : la zone A les range après ses autres quartiers de
       l'île. H3C reste aussi au centre-ville : deux secteurs de la même
       zone peuvent partager un préfixe. */
    sector("griffintown", "Griffintown", "Griffintown", "a", ["H3C"]),
    sector("ville-mont-royal", "Ville de Mont-Royal", "Town of Mount Royal", "a", ["H3P", "H3R"]),
    ...ZONE_A_2026_12,
    ...ZONE_B_2026_12,
  ],
};

/**
 * La grille du 30 décembre 2026, à partir de celle que la production porte
 * (`zones-2026-12-abc`, db.ts).
 *
 * La zone A garde ses secteurs et reçoit les quartiers de l'île nommés par
 * l'artisan ; la zone B garde ses frais, reçoit la Rive-Sud plus éloignée et
 * Montréal-Nord, et couvre désormais tout autre code en H ; une zone C, à
 * 25 $ et 20 $, couvre tout autre code postal canadien, le client appelé
 * avant la confirmation. Rien n'est retiré, renommé ni déplacé : un secteur
 * qui porte déjà la clé ou le nom d'un ajout l'emporte (Montréal-Nord ajouté
 * par l'artisan ne se double pas), et un préfixe déjà tenu par un secteur
 * reste où il est (un préfixe, une zone). Une grille qui a déjà une zone pour
 * tout le Canada, ou qui n'a pas ses zones a et b, ne se touche pas. Elle lit
 * la colonne telle quelle, comme `mergeZonesAB`.
 */
export function threeZones2026(stored: unknown): ZonePolicy | null {
  const r = threeZonesPlan(stored);
  return r && !r.problems.length ? r.after : null;
}

/**
 * Pourquoi la grille enregistrée ne peut pas passer à trois zones, si elle
 * devait y passer : vide quand elle y passe, ou n'a rien à faire. La
 * migration ne s'inscrit alors pas comme faite : elle repasse au démarrage
 * suivant, une fois la grille corrigée dans l'onglet.
 */
export function threeZones2026Problems(stored: unknown): string[] {
  return threeZonesPlan(stored)?.problems ?? [];
}

function threeZonesPlan(stored: unknown): { after: ZonePolicy; problems: string[] } | null {
  if (!stored || typeof stored !== "object") return null;
  const p = stored as Partial<ZonePolicy>;
  if (p.version !== POLICY_VERSION || !Array.isArray(p.zones) || !Array.isArray(p.sectors)) return null;
  if (p.zones.some((z) => !z || typeof z !== "object")) return null;
  const sectors = p.sectors.filter((s): s is Sector => Boolean(s) && typeof s === "object" && Array.isArray(s.prefixes));
  if (sectors.length !== p.sectors.length) return null;
  if (p.zones.some((z) => z.fallback === "*")) return null;
  const za = p.zones.find((z) => z.key === "a");
  const zb = p.zones.find((z) => z.key === "b");
  if (!za || !zb) return null;
  const hTaken = p.zones.some((z) => z.fallback === "H" && z.key !== "b");

  let cKey = "c";
  for (let n = 2; p.zones.some((z) => z.key === cKey); n++) cKey = `c${n}`;
  const zones: Zone[] = [
    ...p.zones.map((z) => z.key === "a"
      ? { ...z, summaryFr: z.summaryFr || ZONE_SUMMARIES.a.fr, summaryEn: z.summaryEn || ZONE_SUMMARIES.a.en }
      : z.key === "b"
        ? { ...z, ...(hTaken ? {} : { fallback: "H" as const }),
            summaryFr: z.summaryFr || ZONE_SUMMARIES.b.fr, summaryEn: z.summaryEn || ZONE_SUMMARIES.b.en }
        : z),
    { ...ZONE_C, key: cKey },
  ];

  /* Les arrondissements de Longueuil quittent la liste pour Google, que
     Longueuil couvre déjà : la fiche n'accepte que 20 zones desservies. */
  const borough = (name: unknown) => typeof name === "string"
    && /^(vieux[- ]longueuil|greenfield park|saint-hubert)$/i.test(name.trim());
  /* Sainte-Julie, nommée en zone B par l'artisan : la production l'y avait
     déjà mise ; une grille qui la porte encore en zone A l'y fait passer. */
  const julie = (x: Sector) => x.key === "sainte-julie"
    || (typeof x.nameFr === "string" && x.nameFr.trim().toLowerCase() === "sainte-julie");
  const kept = sectors
    .map((s) => (julie(s) && s.zoneKey === za.key ? { ...s, zoneKey: zb.key } : s))
    .map((s) => (borough(s.nameFr) && s.google === undefined ? { ...s, google: false } : s));

  const used = new Set(sectors.flatMap((s) => s.prefixes));
  const named = (x: Sector) => sectors.some((s) => s.key === x.key
    || (typeof s.nameFr === "string" && s.nameFr.trim().toLowerCase() === x.nameFr.toLowerCase()));
  const added: Sector[] = [];
  for (const x of [...ZONE_A_2026_12, ...ZONE_B_2026_12]) {
    if (named(x)) continue;
    const prefixes = x.prefixes.filter((pre) => !used.has(pre));
    if (!prefixes.length) continue;
    added.push({ ...x, prefixes });
  }

  const after: ZonePolicy = { version: POLICY_VERSION, zones, sectors: [...kept, ...added] };
  try {
    return { after, problems: policyProblems(after) };
  } catch {
    return { after, problems: ["grille illisible"] };
  }
}

/**
 * La grille du 23 octobre 2026, à partir de celle que la production portait.
 *
 * La zone A absorbe la zone B et ne facture plus de déplacement ; la zone C
 * devient la zone B, à 15 $ sous trois heures et 10 $ à partir de trois
 * heures. Elle s'écrit pour les clés que la bascule du 17 octobre a posées
 * (a, b, c) et ne touche à rien d'autre : les noms, les secteurs inactifs et
 * l'ordre de chaque groupe restent ceux de l'artisan. Dans la zone A réunie,
 * l'ancienne B vient après l'ancienne A, la Rive-Sud avant les quartiers de
 * l'île. Sans zone c — grille déjà changée, à la main ou par un passage
 * précédent —, elle ne rend rien.
 *
 * Elle lit la colonne telle quelle, sans `readZonePolicy` : `db.ts` ne peut
 * pas importer les réglages, qui l'importent.
 */
export function mergeZonesAB(stored: unknown): ZonePolicy | null {
  if (!stored || typeof stored !== "object") return null;
  const p = stored as Partial<ZonePolicy>;
  if (p.version !== POLICY_VERSION || !Array.isArray(p.zones) || !Array.isArray(p.sectors)) return null;
  const keys = new Set(p.zones.map((z) => z?.key));
  if (!keys.has("a") || !keys.has("b") || !keys.has("c")) return null;
  /* La grille à trois zones du 30 décembre 2026 porte aussi a, b et c :
     une zone de repli la signe, et cette migration-ci n'y touche jamais. */
  if (p.zones.some((z) => z?.fallback)) return null;

  const zones = p.zones
    .filter((z) => z.key !== "c")
    .map((z) => (z.key === "a" ? { ...z, shortFeeCents: 0, longFeeCents: 0 }
      : z.key === "b" ? { ...z, shortFeeCents: 1500, longFeeCents: 1000, thresholdMinutes: 180 }
        : z));
  const ile = (s: Sector) => Array.isArray(s.prefixes) && isMontrealSector(s);
  const rang = (s: Sector) => (s.zoneKey === "a" ? 0 : s.zoneKey === "b" ? (ile(s) ? 2 : 1) : 3);
  const sectors = p.sectors
    .map((s, i) => ({ s, i, r: rang(s) }))
    .sort((x, y) => x.r - y.r || x.i - y.i)
    .map(({ s }) => (s.zoneKey === "b" ? { ...s, zoneKey: "a" } : s.zoneKey === "c" ? { ...s, zoneKey: "b" } : s));
  return { version: POLICY_VERSION, zones, sectors };
}

/** Les deux secteurs que la liste de quartiers du 13 novembre 2026 fait entrer dans la grille. */
const AREA_SECTORS = [
  /* Déjà desservi par le centre-ville, qui garde H3C : Griffintown le nomme. */
  { key: "griffintown", nameFr: "Griffintown", nameEn: "Griffintown", prefixes: ["H3C"], shares: true },
  /* Refusé jusqu'ici : aucun secteur ne portait H3P ni H3R. */
  { key: "ville-mont-royal", nameFr: "Ville de Mont-Royal", nameEn: "Town of Mount Royal", prefixes: ["H3P", "H3R"], shares: false },
] as const;

/**
 * La grille du 13 novembre 2026, à partir de celle que la production porte
 * (`secteurs-2026-11`, db.ts).
 *
 * La liste de quartiers de l'artisan (lib/areas.ts) nomme Ville de
 * Mont-Royal, que la réservation refusait (H3P, H3R), et Griffintown, que le
 * secteur du centre-ville couvrait sans le nommer (H3C). Les deux entrent,
 * actifs, à la suite des secteurs de leur zone : Griffintown dans celle qui
 * reconnaît déjà H3C, pour qu'aucun préfixe ne tienne à deux zones ; Ville
 * de Mont-Royal dans celle des quartiers de l'île — sans frais aujourd'hui,
 * comme tout Montréal. Rien n'est retiré, renommé ni déplacé.
 *
 * La grille reste celle de l'artisan partout ailleurs : un secteur qui
 * porte déjà la clé ou le nom l'emporte ; Ville de Mont-Royal n'entre pas si
 * un secteur, actif ou non, porte déjà H3P ou H3R ; Griffintown n'entre pas
 * si H3C n'est porté que par des secteurs désactivés, ce qui serait le
 * choix de l'artisan. Une grille qui n'est pas à la forme 2, ou que l'ajout
 * rendrait invalide, ne se touche pas. Sans rien à ajouter, la fonction ne
 * rend rien. Elle lit la colonne telle quelle, comme `mergeZonesAB`.
 */
export function addAreaSectors(stored: unknown): ZonePolicy | null {
  if (!stored || typeof stored !== "object") return null;
  const p = stored as Partial<ZonePolicy>;
  if (p.version !== POLICY_VERSION || !Array.isArray(p.zones) || !Array.isArray(p.sectors) || p.zones.length === 0) return null;
  const zones = p.zones;
  const sectors = p.sectors.filter((s): s is Sector => Boolean(s) && typeof s === "object" && Array.isArray(s.prefixes));
  if (sectors.length !== p.sectors.length) return null;

  const zoneExists = (key: string) => zones.some((z) => z?.key === key);
  const active = (s: Sector) => s.enabled && zoneExists(s.zoneKey);
  /* La zone des quartiers de l'île : celle du premier secteur de Montréal actif. */
  const island = sectors.find((s) => active(s) && isMontrealSector(s))?.zoneKey
    ?? (zoneExists("a") ? "a" : zones[0].key);

  const added: Sector[] = [];
  for (const x of AREA_SECTORS) {
    const named = sectors.some((s) => s.key === x.key
      || (typeof s.nameFr === "string" && s.nameFr.trim().toLowerCase() === x.nameFr.toLowerCase()));
    if (named) continue;
    const users = sectors.filter((s) => x.prefixes.some((pre) => s.prefixes.includes(pre)));
    const owner = users.find(active);
    if (x.shares ? !owner && users.length > 0 : users.length > 0) continue;
    /* Griffintown rejoint la zone qui reconnaît déjà H3C : un préfixe, une zone. */
    added.push(sector(x.key, x.nameFr, x.nameEn, owner?.zoneKey ?? island, [...x.prefixes]));
  }
  if (!added.length) return null;

  const after: ZonePolicy = { version: POLICY_VERSION, zones, sectors: [...sectors, ...added] };
  /* Une grille enregistrée hors de la forme attendue (un nom absent) ferait
     lever le contrôle : on n'y touche pas, plutôt que d'arrêter bootstrap(). */
  try {
    return policyProblems(after).length ? null : after;
  } catch {
    return null;
  }
}

/* ============================ Verdict ============================ */

export type ZoneStatus =
  /** Desservi, déplacement compris dans le prix. */
  | "free"
  /** Desservi, avec des frais de route. */
  | "fee"
  /**
   * Aucune zone : un code impossible, ou une grille sans zone de repli.
   * Depuis le 30 décembre 2026, aucun code canadien bien écrit n'y tombe
   * tant que la zone du Canada existe.
   */
  | "out";

export type ZoneVerdict = {
  status: ZoneStatus;
  zoneKey: string | null;
  /** Le nom de la zone, recopié sur la réservation avec ses frais. */
  labelFr: string | null;
  labelEn: string | null;
  /** Les frais pour la durée demandée. */
  feeCents: number;
  /** Les deux tarifs de la zone et son seuil, pour les annoncer ensemble. */
  shortFeeCents: number;
  longFeeCents: number;
  thresholdMinutes: number;
  /** La zone demande d'appeler le client avant de confirmer (zone C). */
  callFirst: boolean;
};

export const OUT_OF_ZONE: ZoneVerdict = {
  status: "out", zoneKey: null, labelFr: null, labelEn: null,
  feeCents: 0, shortFeeCents: 0, longFeeCents: 0, thresholdMinutes: 0, callFirst: false,
};

/** Les trois premiers caractères, sans espace ni casse. */
export function postalHead(postal: string): string {
  return postal.replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 3);
}

/**
 * Un code postal canadien bien écrit : lettre, chiffre, lettre, puis
 * chiffre, lettre, chiffre, espace ou trait d'union facultatif. Les lettres
 * que Postes Canada n'emploie pas (D, F, I, O, Q, U, et W ou Z en tête) n'y
 * passent pas. C'est la seule chose qui bloque encore une réservation à
 * cause de l'adresse (30 décembre 2026) : le tunnel, le vérificateur et le
 * serveur lisent cette même règle.
 */
export const POSTAL_CODE_RE = /^[ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z][ -]?\d[ABCEGHJ-NPRSTV-Z]\d$/i;

/** Le code postal est-il bien écrit ? */
export function isPostalCode(postal: string): boolean {
  return POSTAL_CODE_RE.test(postal.trim());
}

/** Un début de code postal possible : la règle de `POSTAL_CODE_RE`, sur trois caractères. */
const HEAD_RE = /^[ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z]$/;

/**
 * La zone qui reconnaît ce code postal, ou rien.
 *
 * Les secteurs actifs d'abord, rattachés à une zone qui existe. Un préfixe
 * partagé par deux secteurs de la même zone — J5R, La Prairie et Candiac —
 * donne la même réponse par l'un ou l'autre ; deux zones pour un même
 * préfixe, l'enregistrement le refuse (`policyProblems`). Puis, depuis le
 * 30 décembre 2026, la zone qui couvre tout autre code en H (le reste de
 * l'île et Laval), puis celle qui couvre tout autre code canadien. Rien
 * seulement pour un début de code impossible, ou une grille sans zone de
 * repli.
 */
export function zoneFor(postal: string, policy: ZonePolicy): Zone | null {
  const p = postalHead(postal);
  if (!HEAD_RE.test(p)) return null;
  for (const s of policy.sectors) {
    if (!s.enabled || !s.prefixes.includes(p)) continue;
    const z = policy.zones.find((x) => x.key === s.zoneKey);
    if (z) return z;
  }
  return (p.startsWith("H") ? policy.zones.find((z) => z.fallback === "H") : undefined)
    ?? policy.zones.find((z) => z.fallback === "*")
    ?? null;
}

/** Le premier préfixe de l'adresse est-il nommé par un secteur actif, d'une zone qui existe ? */
export function namedSector(postal: string, policy: ZonePolicy): Sector | null {
  const p = postalHead(postal);
  if (!HEAD_RE.test(p)) return null;
  return policy.sectors.find((s) => s.enabled && s.prefixes.includes(p) && policy.zones.some((z) => z.key === s.zoneKey)) ?? null;
}

/** La zone qui reçoit les codes en H qu'aucun secteur ne nomme : celle du H, sinon celle du Canada. */
export function islandFallback(policy: ZonePolicy): Zone | null {
  return policy.zones.find((z) => z.fallback === "H") ?? policy.zones.find((z) => z.fallback === "*") ?? null;
}

/** La zone de tout le reste du Canada, s'il y en a une. */
export function canadaZone(policy: ZonePolicy): Zone | null {
  return policy.zones.find((z) => z.fallback === "*") ?? null;
}

/**
 * Le verdict pour une adresse et une séance.
 *
 * La durée est celle de la séance réservée, pas le temps facturé : une
 * première heure offerte ne raccourcit pas la route, et ne doit donc pas
 * faire basculer les frais du côté du tarif plein.
 */
export function evaluateZone(
  postal: string,
  durationMinutes: number,
  policy: ZonePolicy,
): ZoneVerdict {
  /* Seul un code mal écrit est refusé (30 décembre 2026) : le code entier
     doit être un code canadien bien formé, la même règle que le tunnel,
     le vérificateur et le serveur (`POSTAL_CODE_RE`). */
  if (!isPostalCode(postal)) return OUT_OF_ZONE;
  const z = zoneFor(postal, policy);
  if (!z) return OUT_OF_ZONE;

  const cents = zoneFeeCents(z, durationMinutes);

  return {
    status: cents > 0 ? "fee" : "free",
    zoneKey: z.key,
    labelFr: z.nameFr,
    /* Un nom anglais laissé vide suit le français, comme partout ailleurs. */
    labelEn: z.nameEn || z.nameFr,
    feeCents: cents,
    shortFeeCents: z.shortFeeCents,
    longFeeCents: z.longFeeCents,
    thresholdMinutes: z.thresholdMinutes,
    callFirst: Boolean(z.callFirst),
  };
}

/** Les frais d'une zone pour une durée : le tarif court sous le seuil, le long dès qu'il est atteint. */
export function zoneFeeCents(z: Zone, durationMinutes: number): number {
  return Math.max(0, Math.round(durationMinutes >= z.thresholdMinutes ? z.longFeeCents : z.shortFeeCents));
}

/** La réservation en ligne peut-elle aboutir ? */
export function bookable(v: ZoneVerdict): boolean {
  return v.status !== "out";
}

/* ============================ Ordre et listes ============================ */

/** Les secteurs dans l'ordre d'affichage : zone par zone, puis dans l'ordre du tableau. */
export function orderedSectors(policy: ZonePolicy): Sector[] {
  const rang = new Map(policy.zones.map((z, i) => [z.key, i]));
  return policy.sectors
    .map((s, i) => ({ s, i }))
    .sort((a, b) => (rang.get(a.s.zoneKey) ?? 1e6) - (rang.get(b.s.zoneKey) ?? 1e6) || a.i - b.i)
    .map((x) => x.s);
}

/** Les secteurs qui comptent : actifs, et rattachés à une zone qui existe. */
export function activeSectors(policy: ZonePolicy): Sector[] {
  const zones = new Set(policy.zones.map((z) => z.key));
  return orderedSectors(policy).filter((s) => s.enabled && zones.has(s.zoneKey));
}

/** « A, B et C » / « A, B and C ». */
export function joinList(names: string[], locale: "fr" | "en"): string {
  if (names.length <= 1) return names.join("");
  const last = names[names.length - 1];
  return `${names.slice(0, -1).join(", ")} ${locale === "en" ? "and" : "et"} ${last}`;
}

/**
 * Un secteur de l'île de Montréal.
 *
 * Reconnu à ses préfixes, pas à son nom ni à sa zone : une zone peut mêler
 * Verdun et Chambly, et un nom se retouche. Les codes postaux de l'île
 * commencent par H ; Laval aussi, mais par H7, et Laval n'est pas Montréal.
 */
export function isMontrealSector(s: Sector): boolean {
  return s.prefixes.length > 0 && s.prefixes.every((p) => p.startsWith("H") && !p.startsWith("H7"));
}

/**
 * Les secteurs actifs, la Rive-Sud et les environs d'abord, Montréal ensuite.
 *
 * Dans chaque groupe, l'ordre est celui de l'onglet « Zones et frais ». Les
 * deux groupes ne se mélangent pas : une liste qui intercale Verdun entre
 * Brossard et Chambly ne se lit pas, ni par un client ni par un moteur.
 */
export function sectorsByRegion(policy: ZonePolicy): { south: Sector[]; montreal: Sector[] } {
  const actifs = activeSectors(policy);
  return {
    south: actifs.filter((s) => !isMontrealSector(s)),
    montreal: actifs.filter(isMontrealSector),
  };
}

const nameOf = (s: Sector, locale: "fr" | "en") => (locale === "en" ? s.nameEn || s.nameFr : s.nameFr);

/** Les noms des secteurs actifs : Rive-Sud et environs, puis Montréal. */
export function sectorNames(policy: ZonePolicy, locale: "fr" | "en"): string[] {
  const { south, montreal } = sectorsByRegion(policy);
  return [...south, ...montreal].map((s) => nameOf(s, locale));
}

/**
 * Les régions qui ont au moins un secteur actif — la Rive-Sud, puis
 * Montréal —, pour les phrases trop courtes pour nommer chaque secteur.
 */
export function servedRegions(policy: ZonePolicy, labels: { south: string; montreal: string }): string[] {
  const { south, montreal } = sectorsByRegion(policy);
  return [...(south.length ? [labels.south] : []), ...(montreal.length ? [labels.montreal] : [])];
}

/** Les noms des quartiers de Montréal desservis, dans l'ordre. */
export function montrealNames(policy: ZonePolicy, locale: "fr" | "en"): string[] {
  return sectorsByRegion(policy).montreal.map((s) => nameOf(s, locale));
}

/**
 * La phrase de la zone desservie, écrite depuis les secteurs actifs.
 *
 * Elle remplace le texte saisi à la main : une phrase qu'on retouche à part
 * finit toujours par oublier le quartier qu'on vient d'ajouter, et le site
 * annonce alors moins — ou plus — qu'il n'accepte.
 */
export function servedText(
  policy: ZonePolicy,
  locale: "fr" | "en",
  tpl: { served: string; montreal: string; none: string; everywhere?: string },
): string {
  /* Depuis le 30 décembre 2026, une zone couvre tout le Canada : la phrase
     annonce des régions entières, plus aucune liste (décision de l'artisan). */
  if (tpl.everywhere && canadaZone(policy)) return tpl.everywhere;
  const { south, montreal } = sectorsByRegion(policy);
  const parts = [
    south.length ? tpl.served.replace("{list}", joinList(south.map((s) => nameOf(s, locale)), locale)) : "",
    montreal.length ? tpl.montreal.replace("{list}", joinList(montreal.map((s) => nameOf(s, locale)), locale)) : "",
  ].filter(Boolean);
  return parts.length ? parts.join(" ") : tpl.none;
}

/**
 * Les frais des quartiers de Montréal, zone par zone.
 *
 * Pour la page Montréal : les mêmes montants que le tableau de la page
 * Tarifs, restreints aux zones qui contiennent un quartier de l'île, avec les
 * quartiers concernés. Rien n'y est récité.
 */
export function montrealFees(
  policy: ZonePolicy,
  locale: "fr" | "en",
  money: (cents: number) => string,
): FeeRow[] {
  const { montreal } = sectorsByRegion(policy);
  /* La zone qui reçoit le reste de l'île figure même sans quartier nommé. */
  const rest = islandFallback(policy)?.key;
  return policy.zones
    .map((z) => ({ z, sectors: montreal.filter((s) => s.zoneKey === z.key) }))
    .filter(({ z, sectors }) => sectors.length > 0 || z.key === rest)
    .map(({ z, sectors }) => ({
      ...feeRow(z, sectors, locale, money),
      fallback: z.key === rest ? ("H" as const) : ("" as const),
    }));
}

/**
 * Montréal sans frais de déplacement : au moins un quartier de l'île est
 * desservi, et aucun ne paie la route, quelle que soit la durée.
 *
 * C'est la condition de la phrase « Aucuns frais de déplacement à Montréal »
 * (page Montréal, foire aux questions, /llms.txt) : si l'onglet « Zones et
 * frais » remet un quartier dans une zone payante, elle disparaît d'elle-même
 * au lieu de contredire le tunnel.
 */
export function montrealTravelFree(policy: ZonePolicy): boolean {
  /* Le reste de l'île, sans liste, paie ce que paie sa zone. */
  const rest = islandFallback(policy);
  if (rest && (rest.shortFeeCents > 0 || rest.longFeeCents > 0)) return false;
  const { montreal } = sectorsByRegion(policy);
  return montreal.length > 0 && montreal.every((s) => {
    const z = policy.zones.find((x) => x.key === s.zoneKey);
    return Boolean(z) && z!.shortFeeCents === 0 && z!.longFeeCents === 0;
  });
}

/**
 * Les zones qui facturent le déplacement et ont au moins un secteur actif,
 * dans l'ordre de l'onglet, chacune avec ses secteurs (la Rive-Sud d'abord).
 * Ce sont celles pour lesquelles la page Tarifs détaille le coût d'un cycle
 * d'abonnement.
 */
export function feeZones(policy: ZonePolicy): { zone: Zone; sectors: Sector[] }[] {
  const { south, montreal } = sectorsByRegion(policy);
  const actifs = [...south, ...montreal];
  return policy.zones
    .filter((z) => z.shortFeeCents > 0 || z.longFeeCents > 0)
    .map((zone) => ({ zone, sectors: actifs.filter((s) => s.zoneKey === zone.key) }))
    .filter(({ zone, sectors }) => sectors.length > 0 || Boolean(zone.fallback));
}

/** La fiche Google n'accepte que 20 zones desservies. */
export const GOOGLE_AREAS_MAX = 20;

/**
 * Ce que l'artisan colle dans sa fiche Google, 20 lignes au plus : Montréal
 * et Laval en entier dès qu'une zone couvre l'île (30 décembre 2026), puis
 * les secteurs actifs hors de l'île, dans l'ordre de l'onglet, sauf ceux que
 * l'artisan en retire (`google: false`). Ce qui dépasse est rendu à part,
 * pour que l'onglet le dise.
 */
export function googleAreas(policy: ZonePolicy): { lines: string[]; left: string[] } {
  const { south, montreal } = sectorsByRegion(policy);
  const island = islandFallback(policy);
  const all: string[] = [];
  const add = (n: string) => { if (n && !all.includes(n)) all.push(n); };
  if (island || montreal.length) add("Montréal");
  if (island) add("Laval");
  if (!island) montreal.filter((s) => s.google !== false).forEach((s) => add(s.nameFr));
  south.filter((s) => s.google !== false).forEach((s) => add(s.nameFr));
  return { lines: all.slice(0, GOOGLE_AREAS_MAX), left: all.slice(GOOGLE_AREAS_MAX) };
}

/** La liste « Copier pour Google », une zone par ligne. */
export function googleList(policy: ZonePolicy): string {
  return googleAreas(policy).lines.join("\n");
}

/** Les préfixes reconnus, sans doublon — pour les données structurées. */
export function activePrefixes(policy: ZonePolicy): string[] {
  return [...new Set(activeSectors(policy).flatMap((s) => s.prefixes))];
}

/* ============================ Textes ============================ */

/** Le seuil écrit comme on le dit : « 3 h », « 2 h 30 » ; « 3 hours ». */
export function thresholdText(minutes: number, locale: "fr" | "en"): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (locale === "en") {
    if (m === 0) return h === 1 ? "1 hour" : `${h} hours`;
    return `${h} h ${String(m).padStart(2, "0")}`;
  }
  return m === 0 ? `${h} h` : `${h} h ${String(m).padStart(2, "0")}`;
}

/**
 * Le tableau des frais, construit depuis la grille en vigueur.
 *
 * La page Tarifs ne récite pas « 15 $ » : elle lit ce qui est réglé. Changer
 * un montant depuis /admin change la page, sans quoi les conditions publiées
 * finiraient par contredire ce que le tunnel facture. Chaque zone y figure
 * avec ses secteurs, celles sans frais comprises : c'est là qu'un client
 * apprend qu'il n'en paie aucun. Une zone sans secteur actif n'apprend rien
 * et reste hors du tableau. Dans chaque zone, la Rive-Sud vient d'abord et
 * les quartiers de l'île ensuite, comme dans toute liste de secteurs.
 */
export type FeeRow = {
  key: string;
  zone: string;
  sectors: string[];
  free: boolean;
  short: string;
  long: string;
  threshold: string;
  /** Ce que la zone couvre en plus de ses secteurs (« tout autre code en H », « tout le Canada »). */
  fallback: ZoneFallback;
  /** Le client est appelé avant la confirmation. */
  callFirst: boolean;
  /** La version courte de la zone, réglée dans l'onglet ; vide sans réglage. */
  summary: string;
};

function feeRow(z: Zone, sectors: Sector[], locale: "fr" | "en", money: (cents: number) => string): FeeRow {
  return {
    key: z.key,
    zone: locale === "en" ? z.nameEn || z.nameFr : z.nameFr,
    sectors: sectors.map((s) => nameOf(s, locale)),
    free: z.shortFeeCents === 0 && z.longFeeCents === 0,
    short: money(z.shortFeeCents),
    long: money(z.longFeeCents),
    threshold: thresholdText(z.thresholdMinutes, locale),
    fallback: z.fallback ?? "",
    callFirst: Boolean(z.callFirst),
    summary: (locale === "en" ? z.summaryEn || z.summaryFr : z.summaryFr) ?? "",
  };
}

export function feeTable(
  policy: ZonePolicy,
  locale: "fr" | "en",
  money: (cents: number) => string,
): FeeRow[] {
  const { south, montreal } = sectorsByRegion(policy);
  const actifs = [...south, ...montreal];
  return policy.zones
    .map((z) => ({ z, sectors: actifs.filter((s) => s.zoneKey === z.key) }))
    .filter(({ z, sectors }) => sectors.length > 0 || Boolean(z.fallback))
    .map(({ z, sectors }) => feeRow(z, sectors, locale, money));
}

/* ============================ Contrôles ============================ */

export type PrefixUse = { prefix: string; sectorKey: string; sectorName: string; zoneKey: string };

/**
 * Où chaque préfixe est déjà employé, secteurs inactifs compris.
 *
 * L'espace artisan s'en sert pour prévenir dès la saisie ; l'enregistrement,
 * pour refuser ce qui ne peut pas tenir.
 */
export function prefixUses(policy: ZonePolicy): Map<string, PrefixUse[]> {
  const out = new Map<string, PrefixUse[]>();
  for (const s of policy.sectors) {
    for (const p of new Set(s.prefixes)) {
      const list = out.get(p) ?? [];
      list.push({ prefix: p, sectorKey: s.key, sectorName: s.nameFr, zoneKey: s.zoneKey });
      out.set(p, list);
    }
  }
  return out;
}

/**
 * Les bornes d'une grille. Le serveur les refuse ; `policyProblems` les
 * signale pendant la saisie, pour qu'aucune ne se découvre seulement au
 * moment d'enregistrer, derrière un refus qui ne dit pas où chercher.
 */
export const POLICY_LIMITS = {
  zones: 30,
  sectors: 200,
  prefixesPerSector: 60,
  nameLength: 80,
  feeCents: 50_000,
  summaryLength: 200,
} as const;

/**
 * Ce qui empêche d'enregistrer une grille, en phrases lisibles par l'artisan.
 *
 * La règle qui compte le plus : **un préfixe, une zone**. Deux zones pour un
 * même code rendraient le tarif dépendant de l'ordre du tableau, donc
 * imprévisible. On ne tranche pas à la place de l'artisan : on refuse, et on
 * nomme les deux secteurs. Deux secteurs de la même zone peuvent, eux,
 * partager un préfixe — La Prairie et Candiac partagent J5R.
 */
export function policyProblems(policy: ZonePolicy): string[] {
  const out: string[] = [];
  const zones = new Map<string, Zone>();
  const L = POLICY_LIMITS;
  const tooLong = (x: { nameFr: string; nameEn: string }) =>
    x.nameFr.trim().length > L.nameLength || x.nameEn.trim().length > L.nameLength;

  if (policy.zones.length === 0) out.push("Il faut au moins une zone.");
  if (policy.zones.length > L.zones) out.push(`${L.zones} zones au plus.`);
  for (const z of policy.zones) {
    if (zones.has(z.key)) out.push(`Deux zones portent la même clé (${z.key}).`);
    zones.set(z.key, z);
    if (!z.nameFr.trim()) out.push("Chaque zone doit porter un nom.");
    if (z.thresholdMinutes < 30 || z.thresholdMinutes > 960) {
      out.push(`${z.nameFr || z.key} : le seuil doit se situer entre 30 minutes et 16 heures.`);
    }
    if ([z.shortFeeCents, z.longFeeCents].some((c) => !Number.isInteger(c) || c < 0 || c > L.feeCents)) {
      out.push(`${z.nameFr || z.key} : les frais vont de 0 à ${L.feeCents / 100} $ par visite.`);
    }
    if (tooLong(z)) out.push(`${z.nameFr.trim().slice(0, 40) || z.key} : un nom compte ${L.nameLength} caractères au plus.`);
    if ((z.summaryFr ?? "").length > L.summaryLength || (z.summaryEn ?? "").length > L.summaryLength) {
      out.push(`${z.nameFr || z.key} : le texte court compte ${L.summaryLength} caractères au plus.`);
    }
    if (z.fallback && z.fallback !== "H" && z.fallback !== "*") out.push(`${z.nameFr || z.key} : couverture inconnue.`);
  }
  /* Une seule zone reçoit le reste des codes en H, une seule le reste du Canada. */
  for (const [f, quoi] of [["H", "tout autre code en H"], ["*", "tout autre code postal canadien"]] as const) {
    const qui = policy.zones.filter((z) => z.fallback === f);
    if (qui.length > 1) out.push(`${joinList(qui.map((z) => z.nameFr || z.key), "fr")} couvrent chacune ${quoi} : une seule zone le peut.`);
  }

  if (policy.sectors.length > L.sectors) out.push(`${L.sectors} secteurs au plus.`);
  const keys = new Set<string>();
  for (const s of policy.sectors) {
    const nom = s.nameFr.trim() || "Un secteur sans nom";
    if (keys.has(s.key)) out.push(`Deux secteurs portent la même clé (${s.key}).`);
    keys.add(s.key);
    if (!s.nameFr.trim()) out.push("Chaque secteur doit porter un nom en français.");
    if (!zones.has(s.zoneKey)) out.push(`${nom} est rattaché à une zone qui n'existe plus.`);
    const bad = s.prefixes.filter((p) => !PREFIX_RE.test(p));
    if (bad.length) out.push(`${nom} : préfixe invalide (${bad.join(", ")}). Format attendu : lettre, chiffre, lettre.`);
    if (s.enabled && s.prefixes.length === 0) out.push(`${nom} est actif mais n'a aucun préfixe.`);
    if (s.prefixes.length > L.prefixesPerSector) {
      out.push(`${nom} : ${s.prefixes.length} préfixes, pour ${L.prefixesPerSector} au plus. Répartissez-les entre plusieurs secteurs.`);
    }
    if (tooLong(s)) out.push(`${nom.slice(0, 40)} : un nom compte ${L.nameLength} caractères au plus.`);
  }

  if (!policy.zones.some((z) => z.fallback)
    && !policy.sectors.some((s) => s.enabled && s.prefixes.length > 0 && zones.has(s.zoneKey))) {
    out.push("Au moins un secteur doit rester actif, sinon plus personne ne peut réserver en ligne.");
  }

  for (const [p, uses] of prefixUses(policy)) {
    const actifs = uses.filter((u) => policy.sectors.find((s) => s.key === u.sectorKey)?.enabled);
    const zonesDuPrefixe = [...new Set(actifs.map((u) => u.zoneKey))];
    if (zonesDuPrefixe.length > 1) {
      const qui = actifs.map((u) => `${u.sectorName} (${zones.get(u.zoneKey)?.nameFr ?? u.zoneKey})`);
      out.push(`${p} est dans deux zones à la fois : ${joinList(qui, "fr")}. Un préfixe ne peut appartenir qu'à une seule zone.`);
    }
  }

  return [...new Set(out)];
}

/* ============================ Historique ============================ */

/** Ce qu'une zone couvre en plus de ses secteurs, en mots. */
export function fallbackText(f: ZoneFallback | undefined): string {
  return f === "H" ? "couvre tout autre code en H (île de Montréal et Laval)"
    : f === "*" ? "couvre tout autre code postal canadien"
      : "ses secteurs seulement";
}

const dollars = (cents: number) => {
  const v = cents / 100;
  return `${Number.isInteger(v) ? v : v.toFixed(2).replace(".", ",")} $`;
};

/**
 * Ce qui a changé entre deux grilles, une ligne par changement.
 *
 * C'est l'historique de l'onglet « Zones et frais » : de quoi retrouver,
 * des mois plus tard, quand Verdun est passé en zone A et à quel tarif.
 */
export function describeChanges(before: ZonePolicy, after: ZonePolicy): string[] {
  const out: string[] = [];
  const zoneName = (p: ZonePolicy, key: string) => p.zones.find((z) => z.key === key)?.nameFr ?? key;

  for (const z of after.zones) {
    const old = before.zones.find((x) => x.key === z.key);
    if (!old) {
      out.push(`Zone « ${z.nameFr} » créée : ${dollars(z.shortFeeCents)} sous ${thresholdText(z.thresholdMinutes, "fr")}, ${dollars(z.longFeeCents)} à partir de ${thresholdText(z.thresholdMinutes, "fr")}${z.fallback ? `, ${fallbackText(z.fallback)}` : ""}${z.callFirst ? ", client appelé avant la confirmation" : ""}.`);
      continue;
    }
    if (old.nameFr !== z.nameFr) out.push(`Zone « ${old.nameFr} » renommée « ${z.nameFr} ».`);
    else if (old.nameEn !== z.nameEn) out.push(`Zone « ${z.nameFr} » : nom anglais « ${old.nameEn} » devenu « ${z.nameEn} ».`);
    if (old.shortFeeCents !== z.shortFeeCents) {
      out.push(`Zone « ${z.nameFr} » : frais sous le seuil ${dollars(old.shortFeeCents)} → ${dollars(z.shortFeeCents)}.`);
    }
    if (old.longFeeCents !== z.longFeeCents) {
      out.push(`Zone « ${z.nameFr} » : frais à partir du seuil ${dollars(old.longFeeCents)} → ${dollars(z.longFeeCents)}.`);
    }
    if (old.thresholdMinutes !== z.thresholdMinutes) {
      out.push(`Zone « ${z.nameFr} » : seuil ${thresholdText(old.thresholdMinutes, "fr")} → ${thresholdText(z.thresholdMinutes, "fr")}.`);
    }
    if ((old.fallback ?? "") !== (z.fallback ?? "")) out.push(`Zone « ${z.nameFr} » : ${fallbackText(z.fallback)}.`);
    if (Boolean(old.callFirst) !== Boolean(z.callFirst)) {
      out.push(`Zone « ${z.nameFr} » : ${z.callFirst ? "client appelé avant la confirmation" : "confirmation immédiate"}.`);
    }
    if ((old.summaryFr ?? "") !== (z.summaryFr ?? "") || (old.summaryEn ?? "") !== (z.summaryEn ?? "")) {
      out.push(`Zone « ${z.nameFr} » : texte court modifié.`);
    }
  }
  for (const z of before.zones) {
    if (!after.zones.some((x) => x.key === z.key)) out.push(`Zone « ${z.nameFr} » supprimée.`);
  }

  for (const s of after.sectors) {
    const old = before.sectors.find((x) => x.key === s.key);
    if (!old) {
      out.push(`Secteur « ${s.nameFr} » ajouté en ${zoneName(after, s.zoneKey)} (${s.prefixes.join(", ") || "aucun préfixe"})${s.enabled ? "" : ", inactif"}.`);
      continue;
    }
    if (old.nameFr !== s.nameFr) out.push(`Secteur « ${old.nameFr} » renommé « ${s.nameFr} ».`);
    if (old.nameEn !== s.nameEn) out.push(`Secteur « ${s.nameFr} » : nom anglais « ${old.nameEn} » devenu « ${s.nameEn} ».`);
    if (old.zoneKey !== s.zoneKey) {
      out.push(`Secteur « ${s.nameFr} » : ${zoneName(before, old.zoneKey)} → ${zoneName(after, s.zoneKey)}.`);
    }
    const added = s.prefixes.filter((p) => !old.prefixes.includes(p));
    const removed = old.prefixes.filter((p) => !s.prefixes.includes(p));
    if (added.length) out.push(`Secteur « ${s.nameFr} » : ${added.join(", ")} ajouté${added.length > 1 ? "s" : ""}.`);
    if (removed.length) out.push(`Secteur « ${s.nameFr} » : ${removed.join(", ")} retiré${removed.length > 1 ? "s" : ""}.`);
    if (old.enabled !== s.enabled) out.push(`Secteur « ${s.nameFr} » ${s.enabled ? "activé" : "désactivé"}.`);
    if ((old.google !== false) !== (s.google !== false)) {
      out.push(`Secteur « ${s.nameFr} » ${s.google === false ? "retiré de" : "remis dans"} la liste pour Google.`);
    }
  }
  for (const s of before.sectors) {
    if (!after.sectors.some((x) => x.key === s.key)) out.push(`Secteur « ${s.nameFr} » supprimé.`);
  }

  /* L'ordre ne se compare qu'entre secteurs restés dans la même zone : un
     ajout, une suppression ou un changement de zone est déjà noté, et ne
     doit pas se lire en plus comme un réordonnancement. */
  const restes = (p: ZonePolicy) => p.sectors
    .filter((s) => before.sectors.find((x) => x.key === s.key)?.zoneKey === s.zoneKey
      && after.sectors.find((x) => x.key === s.key)?.zoneKey === s.zoneKey)
    .map((s) => `${s.zoneKey}/${s.key}`)
    /* Tri stable sur la zone seule : dans une zone, l'ordre du tableau reste. */
    .sort((a, b) => a.split("/")[0].localeCompare(b.split("/")[0]))
    .join("|");
  if (restes(before) !== restes(after)) out.push("Ordre des secteurs modifié.");

  const zonesCommunes = (p: ZonePolicy) => p.zones
    .filter((z) => before.zones.some((x) => x.key === z.key) && after.zones.some((x) => x.key === z.key))
    .map((z) => z.key).join("|");
  if (zonesCommunes(before) !== zonesCommunes(after)) out.push("Ordre des zones modifié.");

  return out;
}
