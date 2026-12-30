/**
 * Tests des secteurs, des zones et des frais de déplacement.
 * Exécution : npx tsx tests/travel.test.mjs
 *
 * Ce qui compte ici : que chaque code postal tombe dans le bon secteur et la
 * bonne zone, que le seuil soit inclusif et propre à chaque zone, qu'un
 * préfixe ne puisse jamais appartenir à deux zones, que l'ancienne grille ne
 * revienne pas par la lecture, et que l'offre « première heure offerte »
 * n'ait aucune prise sur la route.
 */
import assert from "node:assert/strict";

const {
  evaluateZone, zoneFor, bookable, feeTable, postalHead, servedText, googleList, sectorNames,
  activePrefixes, thresholdText, policyProblems, describeChanges, orderedSectors, joinList,
  isMontrealSector, montrealNames, montrealFees, sectorsByRegion, servedRegions,
  montrealTravelFree, feeZones, mergeZonesAB, addAreaSectors, zoneFeeCents, DEFAULT_ZONE_POLICY,
  isPostalCode, threeZones2026, threeZones2026Problems, googleAreas, islandFallback, canadaZone,
} = await import("../src/lib/travel.ts");
const { faqFill } = await import("../src/components/home/faq-fill.ts");
const { cycleTravel, cycleTravelText } = await import("../src/lib/pricing.ts");
const { legalValues, legalSections, fill } = await import("../src/components/LegalDocument.tsx");
const { openingLine, openDays } = await import("../src/components/home/opening-line.ts");
const { readZonePolicy, FALLBACK_SETTINGS, UNREAD_SETTINGS, adminHours } = await import("../src/lib/settings.ts");
const {
  phoneSchema, pageDescription, localBusinessJsonLd, websiteJsonLd, faqJsonLd, jsonLdHtml, BUSINESS_NAME,
  presentationVideoJsonLd, delayFill, pickupServiceJsonLd,
} = await import("../src/lib/seo.ts");
const { seoFr, seoEn, seoAdmin, getSeo } = await import("../src/lib/i18n/seo.ts");
const { llmsText, llmsFullText } = await import("../src/lib/llms.ts");
const { PRESENTATION, isoDuration, minutesLabel, uploadDateTime } = await import("../src/lib/video.ts");
const { presentationTranscript, presentationVideoText } = await import("../src/lib/i18n/video.ts");
const { pickPoster } = await import("../src/components/video/PresentationPlayer.tsx");
const { PUBLIC_PAGES, publicUrls, pageDate } = await import("../src/lib/pages.ts");
const { publicFingerprint, todayInMontreal } = await import("../src/lib/freshness.ts");
/* Un jour postérieur à toute date de PUBLIC_PAGES, présente ou future. */
const PLUS_TARD = "2999-01-01";
const {
  SITE_URL, INDEXNOW_KEY, CONTACT_EMAIL, FOUNDER, FOUNDER_PROFILES, SOCIAL_PROFILES, GOOGLE_SITE_VERIFICATION, GOOGLE_MAPS_URL,
} = await import("../src/lib/brand.ts");
const { indexNowBody, changedStamps, currentStamps, keyLocation } = await import("../src/lib/indexnow.ts");
const { siteOrigin } = await import("../src/lib/google.ts");
const { readFileSync, readdirSync, statSync } = await import("node:fs");
const { createHash } = await import("node:crypto");
const { retiredFr, retiredEn } = await import("../src/lib/i18n/retired.ts");
const {
  AREAS, DESCRIPTION_AREAS, areaBookable, areaLabel, areasSentence, descriptionAreasServed, servedAreas,
} = await import("../src/lib/areas.ts");
const { default: robots } = await import("../src/app/robots.ts");
const { default: sitemap } = await import("../src/app/sitemap.ts");
const { middleware } = await import("../src/middleware.ts");
const { NextRequest } = await import("next/server");
const { estimateCents } = await import("../src/lib/availability.ts");
const { ownerNotification, clientConfirmation } = await import("../src/lib/email.ts");
const { fr } = await import("../src/lib/i18n/fr.ts");
const { en } = await import("../src/lib/i18n/en.ts");
const { proFr, proEn } = await import("../src/lib/i18n/pro.ts");
const { DEFAULT_PICKUP_CONFIG } = await import("../src/lib/pickup-shared.ts");
/* Les pages dont le titre est celui de l'artisan, hors des règles des autres. */
const OWN_TITLES = ["pro", "collecte", "collecteReserver", "collecteAbonnement"];

let n = 0;
const test = (name, fn) => { fn(); n++; console.log(`  ✓ ${name}`); };
const flat = (x) => x.replace(/[\u00a0\u202f\u2009]/g, " ");

/* L'horaire réglé par l'artisan le 2 novembre 2026 : les soirs en semaine et
   le samedi, la journée entière le vendredi et le dimanche. */
const SOIRS = [
  { day: 0, enabled: true, open: "07:00", close: "22:00" },
  { day: 1, enabled: true, open: "18:00", close: "22:00" },
  { day: 2, enabled: true, open: "18:00", close: "22:00" },
  { day: 3, enabled: true, open: "18:00", close: "22:00" },
  { day: 4, enabled: true, open: "18:00", close: "22:00" },
  { day: 5, enabled: true, open: "07:00", close: "22:00" },
  { day: 6, enabled: true, open: "18:00", close: "22:00" },
];
const clone = (x) => JSON.parse(JSON.stringify(x));

const P = DEFAULT_ZONE_POLICY;
/* La grille du code d'avant le 30 décembre 2026 : deux zones, vingt-trois
   secteurs, aucun repli. Les migrations d'avant partent d'elle. */
const AVANT_DEC = (() => {
  const keys = ["saint-lambert", "vieux-longueuil", "longueuil", "greenfield-park", "saint-hubert", "brossard", "boucherville",
    "saint-bruno", "sainte-julie", "varennes", "chambly", "candiac", "la-prairie", "ile-des-soeurs", "verdun", "vieux-montreal",
    "westmount", "outremont", "centre-ville", "plateau", "saint-jean", "griffintown", "ville-mont-royal"];
  return {
    version: 2,
    zones: P.zones.slice(0, 2).map(({ fallback, callFirst, summaryFr, summaryEn, ...z }) => z),
    sectors: keys.map((k) => {
      const { google, ...x } = clone(P.sectors.find((y) => y.key === k));
      return { ...x, zoneKey: k === "saint-jean" ? "b" : "a" };
    }),
  };
})();
const COURT = 120;   // 2 h
const LONG = 180;    // 3 h pile

/* La grille à trois zones que la production portait jusqu'au 23 octobre
   2026, dans l'ordre de son tableau : la zone A sans frais, la zone B
   (Montréal, Chambly, Candiac, La Prairie) à 15 $ et 10 $, la zone C
   (Saint-Jean) à 25 $ et 20 $. Elle sert de départ à la migration, et à
   éprouver le moteur avec plus de deux zones. */
const ORDRE_AVANT = ["saint-lambert", "vieux-longueuil", "longueuil", "greenfield-park", "saint-hubert", "brossard",
  "boucherville", "saint-bruno", "sainte-julie", "varennes", "ile-des-soeurs", "verdun", "vieux-montreal", "westmount",
  "outremont", "centre-ville", "plateau", "chambly", "candiac", "la-prairie", "saint-jean"];
const ZONE_AVANT = (key, ile) => (key === "saint-jean" ? "c" : ile || ["chambly", "candiac", "la-prairie"].includes(key) ? "b" : "a");
const TROIS = {
  version: 2,
  zones: [
    { key: "a", nameFr: "Zone A", nameEn: "Zone A", shortFeeCents: 0, longFeeCents: 0, thresholdMinutes: 180 },
    { key: "b", nameFr: "Zone B", nameEn: "Zone B", shortFeeCents: 1500, longFeeCents: 1000, thresholdMinutes: 180 },
    { key: "c", nameFr: "Zone C", nameEn: "Zone C", shortFeeCents: 2500, longFeeCents: 2000, thresholdMinutes: 180 },
  ],
  sectors: ORDRE_AVANT.map((k) => {
    const s = AVANT_DEC.sectors.find((x) => x.key === k);
    return { ...s, prefixes: [...s.prefixes], zoneKey: ZONE_AVANT(k, isMontrealSector(s)) };
  }),
};

console.log("\nLes secteurs, Rive-Sud d'abord, Montréal ensuite");

test("quarante secteurs : Saint-Lambert en tête, puis la Rive-Sud, puis Montréal", () => {
  assert.deepEqual(sectorNames(P, "fr"), [
    "Saint-Lambert", "Vieux-Longueuil", "Longueuil", "Greenfield Park", "Saint-Hubert",
    "Brossard", "Boucherville", "Saint-Bruno-de-Montarville", "Varennes",
    "Chambly", "Candiac", "La Prairie", "Saint-Jean-sur-Richelieu", "Sainte-Julie",
    "Châteauguay", "Belœil", "Mont-Saint-Hilaire", "Saint-Constant", "Saint-Basile-le-Grand",
    "Sainte-Catherine", "Delson", "McMasterville",
    "L'Île-des-Sœurs", "Verdun", "Vieux-Montréal", "Westmount", "Outremont",
    "Centre-ville de Montréal", "Le Plateau-Mont-Royal", "Griffintown", "Ville de Mont-Royal",
    "Hochelaga-Maisonneuve", "Rosemont–La Petite-Patrie", "Villeray et Parc-Extension", "Centre-Sud",
    "Côte-des-Neiges", "Petite-Bourgogne et Pointe-Saint-Charles", "Saint-Henri", "Tours du centre-ville",
    "Montréal-Nord",
  ]);
  const parZone = (k) => P.sectors.filter((s) => s.zoneKey === k).length;
  assert.equal(parZone("a"), 29);
  assert.equal(parZone("b"), 11);
  assert.equal(parZone("c"), 0, "la zone C n'a aucune liste : elle reçoit tout le reste du Canada");
  assert.deepEqual(P.zones.map((z) => [z.key, z.fallback ?? "", Boolean(z.callFirst)]),
    [["a", "", false], ["b", "H", false], ["c", "*", true]]);
});

test("chaque préfixe tombe dans sa zone", () => {
  const attendu = {
    a: ["J4G", "J4H", "J4J", "J4K", "J4L", "J4M", "J4N", "J3Y", "J3Z", "J4T", "J4V", "J4P", "J4R", "J4S",
        "J4W", "J4X", "J4Y", "J4Z", "J4B", "J3V", "J3X",
        "H3E", "H4G", "H4H", "H2Y", "H3Y", "H3Z", "H2V", "H3A", "H3B", "H3G", "H3H",
        "H3C", "H2Z", "H2L", "H2X", "H2J", "H2T", "H2W", "H2H", "J3L", "J5R", "H3P", "H3R",
        /* 30 décembre 2026 */
        "H1V", "H1W", "H1T", "H1X", "H1Y", "H2G", "H2S", "H2E", "H2P", "H2R", "H3N", "H2K",
        "H3S", "H3T", "H3V", "H3W", "H3X", "H3J", "H3K", "H4C", "H4Z", "H5A", "H5B"],
    b: ["J2W", "J2X", "J2Y", "J3A", "J3B", "J3E", "J6J", "J6K", "J3G", "J3H", "J5A", "J3N", "J5C", "J5B", "H1G", "H1H",
        /* Le reste de l'île et Laval, par le repli en H. */
        "H1A", "H4P", "H8N", "H9W", "H7N", "H7A"],
    c: ["J6A", "G1R", "K1A", "J8X", "J0J", "T2P", "V6B", "J3M"],
  };
  for (const [zone, codes] of Object.entries(attendu)) {
    for (const code of codes) assert.equal(evaluateZone(`${code} 1A1`, COURT, P).zoneKey, zone, `${code} devrait être en zone ${zone.toUpperCase()}`);
  }
  assert.equal(activePrefixes(P).length, 21 + 23 + 23 + 16, "aucun préfixe en trop, aucun oublié");
});

test("la grille par défaut ne pose aucun problème, et aucun préfixe dans deux zones", () => {
  assert.deepEqual(policyProblems(P), []);
});

test("J3L — Chambly, et Carignan avec elle — est en zone A, sans frais", () => {
  assert.equal(evaluateZone("J3L 1A1", COURT, P).zoneKey, "a");
  assert.equal(evaluateZone("J3L 1A1", COURT, P).feeCents, 0);
  assert.equal(evaluateZone("J3L 1A1", LONG, P).feeCents, 0);
});

test("J5R, partagé par Candiac et La Prairie, est en zone A, sans frais", () => {
  assert.equal(evaluateZone("J5R 1A1", COURT, P).zoneKey, "a");
  assert.equal(evaluateZone("J5R 1A1", COURT, P).feeCents, 0);
  assert.equal(evaluateZone("J5R 1A1", LONG, P).feeCents, 0);
  const deux = P.sectors.filter((s) => s.prefixes.includes("J5R")).map((s) => s.nameFr);
  assert.deepEqual(deux, ["Candiac", "La Prairie"]);
});

console.log("\nLes codes de la vérification, en 2 h et en 3 h");

const VERIF = [
  ["J4J 1A1", "a", 0, 0],
  ["J5R 1A1", "a", 0, 0],
  ["H3E 1A1", "a", 0, 0],
  ["H3B 1A1", "a", 0, 0],
  ["J2W 1A1", "b", 1500, 1000],
  /* Les essais demandés par l'artisan, le 30 décembre 2026. */
  ["J4K 2B3", "a", 0, 0],
  ["H2S 1A1", "a", 0, 0],
  ["H1G 3K5", "b", 1500, 1000],
  ["H7N 1A1", "b", 1500, 1000],
  ["J6A 1A1", "c", 2500, 2000],
  ["G1R 4P5", "c", 2500, 2000],
];

test("frais de la zone selon la durée réservée", () => {
  for (const [code, zone, court, long] of VERIF) {
    const a = evaluateZone(code, COURT, P);
    const b = evaluateZone(code, LONG, P);
    assert.equal(a.zoneKey, zone, code);
    assert.equal(a.feeCents, court, `${code} en 2 h`);
    assert.equal(b.feeCents, long, `${code} en 3 h`);
    assert.equal(a.status, court > 0 ? "fee" : "free");
    assert.equal(a.shortFeeCents, court, "le verdict porte les deux tarifs");
    assert.equal(a.longFeeCents, long);
    assert.equal(a.thresholdMinutes, 180);
    /* Seule la zone C fait appeler le client avant la confirmation. */
    assert.equal(a.callFirst, zone === "c", `${code} : appel`);
    assert.equal(bookable(a), true, `${code} se réserve en ligne`);
  }
});

test("Montréal-Nord n'existe qu'une fois, en zone B ; un code n'est jamais dans deux zones", () => {
  assert.deepEqual(P.sectors.filter((s) => s.prefixes.includes("H1G") || s.prefixes.includes("H1H")).map((s) => s.key), ["montreal-nord"]);
  const zonesDe = new Map();
  for (const s of P.sectors) for (const x of s.prefixes) zonesDe.set(x, new Set([...(zonesDe.get(x) ?? []), s.zoneKey]));
  for (const [x, z] of zonesDe) assert.equal(z.size, 1, x);
});

console.log("\nLe seuil est atteint, non dépassé, et propre à chaque zone");

test("trois heures tout rond paient déjà le tarif réduit", () => {
  assert.equal(evaluateZone("J2W 1A1", 179, P).feeCents, 1500, "179 min : tarif plein");
  assert.equal(evaluateZone("J2W 1A1", 180, P).feeCents, 1000, "180 min : tarif réduit");
  assert.equal(evaluateZone("J2W 1A1", 179, TROIS).feeCents, 2500, "l'ancienne zone C suivait la même règle");
  assert.equal(evaluateZone("J2W 1A1", 180, TROIS).feeCents, 2000);
});

test("un seuil changé sur une zone ne touche pas les autres", () => {
  const p = clone(TROIS);
  p.zones.find((z) => z.key === "c").thresholdMinutes = 240;
  assert.equal(evaluateZone("J2W 1A1", 180, p).feeCents, 2500, "3 h est court en zone C");
  assert.equal(evaluateZone("J2W 1A1", 240, p).feeCents, 2000);
  assert.equal(evaluateZone("H3E 1A1", 180, p).feeCents, 1000, "la zone B garde 3 h");
});

console.log("\nSeul un code mal écrit est refusé");

test("tout code canadien valide se réserve : la zone C reçoit ce que les autres ne prennent pas", () => {
  for (const code of ["G1A 1A1", "J0J 1R0", "K1A 0A6", "J8X 1A1", "J3M 1A1", "T2P 1J9", "A1A 1A1"]) {
    const v = evaluateZone(code, COURT, P);
    assert.equal(v.zoneKey, "c", code);
    assert.equal(bookable(v), true, code);
  }
});

test("un code mal écrit est refusé, jamais deviné : le serveur et le vérificateur appliquent la même règle", () => {
  for (const code of ["J4", "", "ZZZ 999", "D1A 1A1", "J4K 1A", "J4K1A1X", "123 456", "W1A 1A1", "J4K 1D1"]) {
    const v = evaluateZone(code, COURT, P);
    assert.equal(v.status, "out", `« ${code} » devrait être refusé`);
    assert.equal(bookable(v), false);
    assert.equal(v.feeCents, 0, "on ne facture pas ce qu'on refuse");
    assert.equal(isPostalCode(code), false, code);
  }
  assert.equal(zoneFor("J4", P), null);
  for (const code of ["J4K 2B3", "h2s1a1", "G1R-4P5"]) assert.equal(isPostalCode(code), true, code);
  /* Le tunnel, le serveur et l'admin lisent la même expression. */
  for (const f of ["src/components/booking/Stepper.helpers.ts", "src/lib/bookings.ts", "src/lib/subscriptions.ts", "src/app/api/zone/route.ts"]) {
    assert.match(readFileSync(new URL(`../${f}`, import.meta.url), "utf8"), /POSTAL_CODE_RE|isPostalCode/, f);
  }
});

test("l'espacement et la casse n'y changent rien", () => {
  for (const code of ["h3e1a1", "H3E 1A1", "h3e-1a1", " H3E1A1 "]) {
    assert.equal(evaluateZone(code, COURT, P).zoneKey, "a", `${code} devrait être reconnu`);
    assert.equal(postalHead(code), "H3E");
  }
});

console.log("\nLe prix de la première séance n'a aucune prise sur la route");

test("il escompte la séance, jamais la route", () => {
  const s = { ...FALLBACK_SETTINGS };
  const avec = estimateCents(120, s, true);
  const sans = estimateCents(120, s, false);
  assert.equal(sans, 11000, "deux heures à 55 $");
  assert.equal(avec, 5000, "la première séance de 2 h revient à 50 $");
  const frais = evaluateZone("J2W 1A1", 120, P).feeCents;
  assert.equal(frais, 1500, "la route ne se raccourcit pas");
  assert.equal(avec + frais, 6500, "le total additionne, il ne compense pas");
});

console.log("\nCe que l'onglet « Zones et frais » peut faire");

test("un secteur désactivé cesse d'être nommé, et ses codes passent à la zone de repli", () => {
  const p = clone(P);
  p.sectors.find((s) => s.key === "saint-jean").enabled = false;
  assert.equal(evaluateZone("J2W 1A1", COURT, p).zoneKey, "c", "hors de la Rive-Sud nommée : tout le Canada");
  p.sectors.find((s) => s.key === "outremont").enabled = false;
  assert.equal(evaluateZone("H2V 1A1", COURT, p).zoneKey, "b", "un code de l'île : le reste de l'île");
  assert.equal(evaluateZone("J4K 1A1", COURT, p).status, "free");
  assert.ok(!sectorNames(p, "fr").includes("Saint-Jean-sur-Richelieu"), "il disparaît du texte public");
  /* Sans aucune zone de repli, un code hors des secteurs ne se réserve plus en ligne. */
  p.zones = p.zones.map((z) => ({ ...z, fallback: "" }));
  assert.equal(evaluateZone("J2W 1A1", COURT, p).status, "out");
});

test("une seule zone par repli, et un repli inconnu est refusé", () => {
  const p = clone(P);
  p.zones.find((z) => z.key === "a").fallback = "*";
  assert.match(policyProblems(p).join("\n"), /Zone A et Zone C couvrent chacune tout autre code postal canadien/);
  const q = clone(P);
  q.zones.find((z) => z.key === "a").fallback = "X";
  assert.ok(policyProblems(q).length > 0);
});

test("désactiver La Prairie laisse J5R desservi par Candiac", () => {
  const p = clone(P);
  p.sectors.find((s) => s.key === "la-prairie").enabled = false;
  assert.equal(evaluateZone("J5R 1A1", COURT, p).zoneKey, "a");
});

test("un secteur qui change de zone change de tarif", () => {
  const p = clone(P);
  p.sectors.find((s) => s.key === "verdun").zoneKey = "b";
  assert.equal(evaluateZone("H4G 1A1", COURT, p).feeCents, 1500);
  assert.equal(evaluateZone("H3E 1A1", COURT, p).feeCents, 0, "les voisins ne bougent pas");
});

test("une zone créée prend ses propres tarifs", () => {
  const p = clone(P);
  p.zones.push({ key: "d", nameFr: "Zone D", nameEn: "Zone D", shortFeeCents: 3500, longFeeCents: 3000, thresholdMinutes: 180 });
  p.sectors.push({ key: "laval", nameFr: "Laval", nameEn: "Laval", prefixes: ["H7A"], zoneKey: "d", enabled: true });
  assert.deepEqual(policyProblems(p), []);
  assert.equal(evaluateZone("H7A 1A1", COURT, p).feeCents, 3500);
  assert.equal(evaluateZone("H7A 1A1", LONG, p).feeCents, 3000);
});

test("un préfixe dans deux zones est refusé, en nommant les deux secteurs", () => {
  const p = clone(P);
  p.sectors.push({ key: "carignan", nameFr: "Carignan", nameEn: "Carignan", prefixes: ["J3L"], zoneKey: "b", enabled: true });
  const pb = policyProblems(p);
  assert.equal(pb.length, 1);
  assert.match(pb[0], /J3L est dans deux zones à la fois : Chambly \(Zone A\) et Carignan \(Zone B\)/);
});

test("le même conflit est toléré tant que l'un des deux secteurs est inactif", () => {
  const p = clone(P);
  p.sectors.push({ key: "carignan", nameFr: "Carignan", nameEn: "Carignan", prefixes: ["J3L"], zoneKey: "b", enabled: false });
  assert.deepEqual(policyProblems(p), []);
  assert.equal(evaluateZone("J3L 1A1", COURT, p).zoneKey, "a");
});

test("Carignan peut s'ajouter en zone A, à côté de Chambly", () => {
  const p = clone(P);
  p.sectors.push({ key: "carignan", nameFr: "Carignan", nameEn: "Carignan", prefixes: ["J3L"], zoneKey: "a", enabled: true });
  assert.deepEqual(policyProblems(p), [], "même préfixe, même zone : permis");
});

test("préfixe mal formé, secteur sans nom, zone disparue : refusés", () => {
  const p = clone(P);
  p.sectors[0].prefixes = ["J4K", "J4"];
  p.sectors[1].nameFr = " ";
  p.sectors[2].zoneKey = "z";
  const pb = policyProblems(p).join("\n");
  assert.match(pb, /préfixe invalide \(J4\)/);
  assert.match(pb, /nom en français/);
  assert.match(pb, /zone qui n'existe plus/);
});

test("plus aucun secteur actif : refusé, sauf si une zone reçoit les autres codes", () => {
  const p = clone(P);
  for (const s of p.sectors) s.enabled = false;
  assert.deepEqual(policyProblems(p), [], "la zone de repli dessert encore tout le monde");
  p.zones = p.zones.map((z) => ({ ...z, fallback: "" }));
  assert.match(policyProblems(p).join("\n"), /Au moins un secteur doit rester actif/);
});

/* Les bornes que le serveur refuse se signalent pendant la saisie, en
   nommant le secteur ou la zone : un refus en bloc, à l'enregistrement, ne
   disait pas où chercher. */
const { POLICY_LIMITS } = await import("../src/lib/travel.ts");

test("les bornes du serveur se signalent pendant la saisie, avec le nom en cause", () => {
  assert.deepEqual(policyProblems(P), [], "la grille par défaut les respecte");

  const p = clone(P);
  const lettres = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  const trop = Array.from({ length: POLICY_LIMITS.prefixesPerSector + 1 }, (_, i) => `H${Math.floor(i / 26)}${lettres[i % 26]}`);
  p.sectors.push({ key: "ile", nameFr: "Île de Montréal", nameEn: "", prefixes: trop, zoneKey: "b", enabled: false });
  assert.deepEqual(policyProblems(p), ["Île de Montréal : 61 préfixes, pour 60 au plus. Répartissez-les entre plusieurs secteurs."]);

  const q = clone(P);
  q.zones[1].longFeeCents = POLICY_LIMITS.feeCents + 1;
  q.sectors[0].nameEn = "x".repeat(POLICY_LIMITS.nameLength + 1);
  const pb = policyProblems(q).join("\n");
  assert.match(pb, /Zone B : les frais vont de 0 à 500 \$ par visite/);
  assert.match(pb, /Saint-Lambert : un nom compte 80 caractères au plus/);
});

test("un nom anglais laissé vide suit le français, jusque dans le tunnel", () => {
  const p = clone(P);
  p.zones[0].nameFr = "Zone Montréal";
  p.zones[0].nameEn = "";
  p.sectors.find((s) => s.key === "verdun").nameEn = "";
  assert.equal(evaluateZone("H4G 1A1", COURT, p).labelEn, "Zone Montréal", "le libellé anglais des frais");
  assert.ok(sectorNames(p, "en").includes("Verdun"));
  assert.equal(feeTable(p, "en", (c) => `$${c / 100}`)[0].zone, "Zone Montréal");
});

/* Ce que l'artisan tape dans l'onglet : virgule ou point, et rien de deviné.
   Un champ numérique réécrit à chaque touche changeait « 12,50 » en 130 $. */
const { parseDollars, parseHours, dollarsText, hoursText } = await import("../src/components/admin/inputs.ts");

test("les montants se lisent comme on les tape, au cent près", () => {
  assert.equal(parseDollars("12,50"), 1250);
  assert.equal(parseDollars("12.5"), 1250);
  assert.equal(parseDollars("12 $"), 1200);
  assert.equal(parseDollars("12,"), 1200, "une saisie en cours reste lisible");
  assert.equal(parseDollars(""), 0, "un champ vidé vaut zéro, comme avant");
  assert.equal(parseDollars("12,505"), null, "trois décimales ne se devinent pas");
  assert.equal(parseDollars("abc"), null);
  assert.equal(parseDollars("-5"), null);
  for (const c of [0, 1500, 1250, 99, POLICY_LIMITS.feeCents]) assert.equal(parseDollars(dollarsText(c)), c);
  assert.equal(dollarsText(1250), "12,50");
});

test("les seuils se lisent en heures, décimales ou « 2 h 30 »", () => {
  assert.equal(parseHours("3"), 180);
  assert.equal(parseHours("2,5"), 150);
  assert.equal(parseHours("2.5"), 150, "et non 5 h");
  assert.equal(parseHours("2 h 30"), 150);
  assert.equal(parseHours("2:30"), 150);
  assert.equal(parseHours("2."), 120, "une saisie en cours reste lisible");
  assert.equal(parseHours(""), null, "un seuil vide ne vaut pas zéro");
  assert.equal(parseHours("2 h 75"), null);
  for (const m of [30, 150, 180, 135, 960]) assert.equal(parseHours(hoursText(m)), m);
});

test("l'ordre suit les zones, puis le tableau", () => {
  const p = clone(P);
  const i = p.sectors.findIndex((x) => x.key === "saint-jean");
  const [sj] = p.sectors.splice(i, 1);
  p.sectors.unshift(sj);                 // Saint-Jean en tête du tableau…
  const ordre = orderedSectors(p).map((x) => x.key);
  assert.ok(ordre.indexOf("saint-jean") > ordre.lastIndexOf(ordre.find((k) => p.sectors.find((x) => x.key === k).zoneKey === "a")),
    "…mais toujours après la zone A");
  assert.equal(ordre.filter((k) => p.sectors.find((x) => x.key === k).zoneKey === "b")[0], "saint-jean", "en tête de la zone B");
});

console.log("\nLecture de ce qui est enregistré");

test("jamais réglé, ou l'ancienne grille : les vingt secteurs s'appliquent", () => {
  const ancienne = {
    longSessionMinutes: 180,
    zones: [{ key: "a", labelFr: "Longueuil et la Rive-Sud", labelEn: "x", prefixes: ["J4K"], shortFeeCents: 0, longFeeCents: 0, enabled: true }],
  };
  for (const vide of [null, undefined, [], "n'importe quoi", 42, {}, { zones: [] }, ancienne, { ...ancienne, version: 1 }]) {
    assert.deepEqual(readZonePolicy(vide), P, `${JSON.stringify(vide)} devrait retomber sur la grille par défaut`);
  }
});

test("une grille enregistrée à la forme 2 fait foi", () => {
  const lu = readZonePolicy({
    version: 2,
    zones: [{ key: "x", nameFr: "Chez moi", nameEn: "Home", shortFeeCents: 500, longFeeCents: 100, thresholdMinutes: 240 }],
    sectors: [{ key: "k", nameFr: "Longueuil", nameEn: "", prefixes: ["j4k", "pas un code"], zoneKey: "x", enabled: true }],
  });
  assert.equal(lu.zones.length, 1, "aucune zone du code ne se rajoute");
  assert.deepEqual(lu.sectors[0].prefixes, ["J4K"], "les préfixes mal formés tombent");
  assert.equal(evaluateZone("H3E 1A1", COURT, lu).status, "out");
  assert.equal(evaluateZone("J4K 1A1", 200, lu).feeCents, 500, "le seuil de 4 h est respecté");
});

test("un secteur rattaché à une zone disparue est écarté", () => {
  const lu = readZonePolicy({
    version: 2,
    zones: [{ key: "a", nameFr: "Zone A", shortFeeCents: 0, longFeeCents: 0, thresholdMinutes: 180 }],
    sectors: [
      { key: "ok", nameFr: "Longueuil", prefixes: ["J4K"], zoneKey: "a", enabled: true },
      { key: "orphelin", nameFr: "Ailleurs", prefixes: ["H1A"], zoneKey: "q", enabled: true },
    ],
  });
  assert.deepEqual(lu.sectors.map((s) => s.key), ["ok"]);
});

test("des montants ou un seuil absurdes retombent sur des valeurs sûres", () => {
  const lu = readZonePolicy({
    version: 2,
    zones: [{ key: "x", nameFr: "X", shortFeeCents: -500, longFeeCents: "beaucoup", thresholdMinutes: 5 }],
    sectors: [{ key: "k", nameFr: "K", prefixes: ["J4K"], zoneKey: "x", enabled: true }],
  });
  assert.equal(lu.zones[0].shortFeeCents, 0);
  assert.equal(lu.zones[0].longFeeCents, 0);
  assert.equal(lu.zones[0].thresholdMinutes, 180);
});

console.log("\nLe texte public, la liste pour Google, le tableau des frais");

test("la phrase de la zone : la Rive-Sud, puis Montréal, en français et en anglais (sans zone pour tout le Canada)", () => {
  /* Avec la zone C, la phrase dit les régions entières (provenance.test.mjs).
     Sans elle, elle nomme encore les secteurs, Rive-Sud d'abord. */
  const sansC = { ...P, zones: P.zones.filter((z) => z.fallback !== "*") };
  const f = flat(servedText(sansC, "fr", fr.zoneText));
  assert.ok(f.startsWith("Secteurs desservis : Saint-Lambert, Vieux-Longueuil, Longueuil, Greenfield Park, Saint-Hubert, Brossard,"));
  assert.ok(f.includes("Delson et McMasterville. À Montréal : L'Île-des-Sœurs, Verdun,"));
  assert.ok(f.endsWith("Saint-Henri, Tours du centre-ville et Montréal-Nord."), f);
  const e = servedText(sansC, "en", en.zoneText);
  assert.match(e, /^Areas served: Saint-Lambert, Vieux-Longueuil, /);
  assert.ok(e.includes(". In Montreal: Nuns' Island, Verdun, Old Montreal,"));
  assert.equal(flat(servedText(P, "fr", fr.zoneText)), fr.zoneText.everywhere);
});

test("sans quartier de Montréal, la phrase s'arrête à la Rive-Sud ; sans Rive-Sud, elle ne dit que Montréal", () => {
  const p = { ...clone(P), zones: P.zones.filter((z) => z.fallback !== "*") };
  for (const x of p.sectors) if (isMontrealSector(x)) x.enabled = false;
  assert.doesNotMatch(flat(servedText(p, "fr", fr.zoneText)), /Montréal :/);
  const q = { ...clone(P), zones: P.zones.filter((z) => z.fallback !== "*") };
  for (const x of q.sectors) if (!isMontrealSector(x)) x.enabled = false;
  assert.match(flat(servedText(q, "fr", fr.zoneText)), /^À Montréal : L'Île-des-Sœurs/);
});

test("aucun point d'exclamation dans les textes générés", () => {
  for (const t of [servedText(P, "fr", fr.zoneText), servedText(P, "en", en.zoneText), fr.zoneText.none, en.zoneText.none,
                   fr.zoneText.everywhere, en.zoneText.everywhere, fr.zoneText.callFirst, en.zoneText.callFirst,
                   fr.zoneCheck.served, fr.zoneCheck.servedWithFee, fr.zoneCheck.unknown, fr.zoneCheck.callFirst,
                   en.zoneCheck.served, en.zoneCheck.servedWithFee, en.zoneCheck.unknown, en.zoneCheck.callFirst,
                   ...P.zones.flatMap((z) => [z.summaryFr ?? "", z.summaryEn ?? ""])]) {
    assert.equal(typeof t, "string");
    assert.doesNotMatch(t, /!/);
  }
});

test("la liste pour Google : vingt lignes au plus, les régions d'abord, puis la Rive-Sud dans l'ordre", () => {
  const g = googleAreas(P);
  const l = googleList(P).split("\n");
  assert.equal(l.length, 20, "Google n'en accepte pas davantage");
  assert.deepEqual(l, g.lines);
  assert.deepEqual(l.slice(0, 2), ["Montréal", "Laval"], "l'île et Laval, desservies en entier, tiennent en deux lignes");
  assert.deepEqual(l.slice(2, 5), ["Saint-Lambert", "Longueuil", "Brossard"]);
  assert.ok(!l.includes("Verdun") && !l.includes("Montréal-Nord"), "les quartiers de l'île sont dans « Montréal »");
  assert.ok(!l.includes("Vieux-Longueuil") && !l.includes("Greenfield Park") && !l.includes("Saint-Hubert"), "ni les quartiers de Longueuil");
  assert.deepEqual(g.left, ["McMasterville"], "ce qui dépasse est dit, jamais tu");
  /* Un secteur retiré de la liste fait de la place. */
  const p = clone(P);
  p.sectors.find((s) => s.key === "candiac").google = false;
  assert.ok(!googleList(p).includes("Candiac"));
  assert.ok(googleList(p).includes("McMasterville"));
  assert.deepEqual(googleAreas(p).left, []);
});

test("le tableau des frais montre chaque zone, ses secteurs et ses deux tarifs", () => {
  const money = (c) => `${Math.round(c / 100)} $`;
  const rows = feeTable(P, "fr", money);
  assert.deepEqual(rows.map((r) => r.zone), ["Zone A", "Zone B", "Zone C"]);
  assert.equal(rows[0].free, true);
  assert.equal(rows[0].sectors.length, 29);
  assert.deepEqual(rows[0].sectors.slice(0, 5), ["Saint-Lambert", "Vieux-Longueuil", "Longueuil", "Greenfield Park", "Saint-Hubert"]);
  assert.deepEqual(rows[0].sectors.slice(9, 12), ["Chambly", "Candiac", "La Prairie"], "la Rive-Sud d'abord, dans la zone aussi");
  assert.equal(rows[0].sectors[12], "L'Île-des-Sœurs", "les quartiers de l'île ensuite");
  assert.equal(rows[0].sectors.at(-1), "Tours du centre-ville");
  assert.equal(rows[1].free, false);
  assert.equal(rows[1].sectors[0], "Saint-Jean-sur-Richelieu");
  assert.equal(rows[1].sectors.at(-1), "Montréal-Nord");
  assert.equal(rows[1].fallback, "H");
  assert.deepEqual({ short: rows[1].short, long: rows[1].long, threshold: rows[1].threshold }, { short: "15 $", long: "10 $", threshold: "3 h" });
  assert.deepEqual({ short: rows[2].short, long: rows[2].long, fallback: rows[2].fallback, callFirst: rows[2].callFirst, n: rows[2].sectors.length },
    { short: "25 $", long: "20 $", fallback: "*", callFirst: true, n: 0 });
  for (const r of rows) assert.ok(r.summary.length > 10, r.zone);
  assert.equal(feeTable(P, "en", money)[1].threshold, "3 hours");
  assert.ok(feeTable(P, "en", money)[0].sectors.includes("Old Montreal"));
});

test("le seuil s'écrit comme on le dit", () => {
  assert.equal(thresholdText(180, "fr"), "3 h");
  assert.equal(thresholdText(150, "fr"), "2 h 30");
  assert.equal(thresholdText(180, "en"), "3 hours");
  assert.equal(joinList(["A", "B", "C"], "fr"), "A, B et C");
  assert.equal(joinList(["A", "B"], "en"), "A and B");
});

console.log("\nMontréal");

test("un quartier de Montréal se reconnaît à ses préfixes en H, Laval à part", () => {
  const s = (prefixes) => ({ key: "x", nameFr: "x", nameEn: "", prefixes, zoneKey: "b", enabled: true });
  assert.equal(isMontrealSector(s(["H3E"])), true);
  assert.equal(isMontrealSector(s(["H4G", "H4H"])), true);
  assert.equal(isMontrealSector(s(["J4K"])), false);
  assert.equal(isMontrealSector(s(["H7A"])), false, "Laval n'est pas Montréal");
  assert.equal(isMontrealSector(s([])), false);
});

test("les quartiers de Montréal : les dix-huit secteurs de l'île, et eux seuls", () => {
  assert.deepEqual(montrealNames(P, "fr"), [
    "L'Île-des-Sœurs", "Verdun", "Vieux-Montréal", "Westmount", "Outremont",
    "Centre-ville de Montréal", "Le Plateau-Mont-Royal", "Griffintown", "Ville de Mont-Royal",
    "Hochelaga-Maisonneuve", "Rosemont–La Petite-Patrie", "Villeray et Parc-Extension", "Centre-Sud",
    "Côte-des-Neiges", "Petite-Bourgogne et Pointe-Saint-Charles", "Saint-Henri", "Tours du centre-ville",
    "Montréal-Nord",
  ]);
  assert.equal(montrealNames(P, "en")[0], "Nuns' Island");
  assert.equal(sectorsByRegion(P).south.some(isMontrealSector), false);
});

test("les frais de Montréal : la zone A et ses quartiers, puis la zone B pour le reste de l'île", () => {
  const money = (c) => `${Math.round(c / 100)} $`;
  const rows = montrealFees(P, "fr", money);
  assert.deepEqual(rows.map((r) => r.zone), ["Zone A", "Zone B"]);
  assert.equal(rows[0].free, true);
  assert.equal(rows[0].sectors.length, 17);
  assert.ok(!rows[0].sectors.includes("Chambly"));
  assert.deepEqual(rows[1].sectors, ["Montréal-Nord"], "ses seuls quartiers de l'île");
  assert.equal(rows[1].fallback, "H", "et tout le reste de l'île");
  const p = clone(P);
  p.zones.find((z) => z.key === "b").fallback = "";
  p.sectors.find((x) => x.key === "montreal-nord").zoneKey = "a";
  assert.deepEqual(montrealFees(p, "fr", money).map((r) => r.zone), ["Zone A", "Zone C"], "le reste de l'île passe alors à la zone C");
});

test("« Aucuns frais de déplacement à Montréal » tient tant que la grille le dit", () => {
  assert.equal(montrealTravelFree(P), false, "le reste de l'île paie, en zone B");
  assert.equal(montrealTravelFree(TROIS), false, "l'ancienne zone B facturait Montréal");
  /* La grille d'avant le 30 décembre 2026 : l'île nommée en zone A, sans repli. */
  const deux = clone(P);
  deux.zones = deux.zones.map((z) => ({ ...z, fallback: "" }));
  deux.sectors.find((x) => x.key === "montreal-nord").enabled = false;
  assert.equal(montrealTravelFree(deux), true);
  const p = clone(deux);
  p.sectors.find((x) => x.key === "verdun").zoneKey = "b";
  assert.equal(montrealTravelFree(p), false, "un seul quartier payant suffit à la retirer");
  const q = clone(deux);
  for (const x of q.sectors) if (isMontrealSector(x)) x.enabled = false;
  assert.equal(montrealTravelFree(q), false, "sans quartier desservi, rien à annoncer");
  const r = clone(deux);
  r.zones[0].longFeeCents = 500;
  assert.equal(montrealTravelFree(r), false, "des frais à partir du seuil sont des frais");
  /* Et la phrase ne paraît plus nulle part tant que la grille ne la permet pas. */
  assert.doesNotMatch(llmsText(FALLBACK_SETTINGS), /Aucuns frais de déplacement à Montréal/);
});

test("« Venez-vous dans mon quartier ? » : partout à Montréal et sur la Rive-Sud, puis les frais selon la zone", () => {
  const item = (t) => t.faq.items.find((f) => f.a.includes("{everywhere}"));
  const s = { ...FALLBACK_SETTINGS, zonePolicy: P };
  assert.equal(flat(item(fr).q), "Venez-vous dans mon quartier ?");
  assert.equal(item(en).q, "Do you come to my neighbourhood?");
  assert.equal(flat(faqFill(item(fr).a, fr, s, "fr")),
    "Partout à Montréal et sur la Rive-Sud. Plus loin, réservez en ligne et nous vous appelons. "
    + "Les frais de déplacement dépendent de la zone : la page Tarifs les donne, et votre code postal vous dit tout de suite dans quelle zone vous êtes.");
  assert.match(faqFill(item(en).a, en, s, "en"), /^Everywhere in Montreal and on the South Shore\. Farther away, book online and we will call you\. /);
  /* Plus aucune réponse ne promet Montréal sans frais, ni ne parle de hors zone. */
  for (const t of [fr, en]) for (const f of t.faq.items) assert.doesNotMatch(f.a, /hors zone|outside our area|\{areas\}|\{missing\}/i, f.q);
});

console.log("\nCe que lisent les moteurs et les assistants");

test("le numéro des fiches est celui de la maison, +1-450-367-6231", () => {
  assert.equal(phoneSchema(), "+1-450-367-6231");
});

test("chaque page a son titre, qui commence par le nom de la maison, dans chaque langue", () => {
  assert.equal(seoFr.home.title, "NIVEX Repassage à domicile — Montréal et Rive-Sud");
  assert.equal(seoEn.home.title, "NIVEX In-Home Ironing — Montreal and South Shore");
  assert.deepEqual(Object.keys(seoEn), Object.keys(seoFr), "le français a son anglais");
  /* NIVEX Pro, pour les nettoyeurs, et la collecte et livraison ont le titre
     de l'artisan, mot pour mot. */
  const home = (o) => Object.entries(o).filter(([k]) => !OWN_TITLES.includes(k)).map(([, v]) => v);
  for (const v of home(seoFr)) assert.ok(v.title.startsWith("NIVEX Repassage"), v.title);
  for (const v of home(seoEn)) assert.ok(v.title.startsWith("NIVEX In-Home Ironing"), v.title);
  for (const t of [seoAdmin.title, seoAdmin.login]) assert.ok(t.startsWith("NIVEX Repassage"), t);
  const titres = [...Object.values(seoFr), ...Object.values(seoEn)].map((v) => v.title).concat(seoAdmin.title, seoAdmin.login);
  assert.equal(new Set(titres).size, titres.length, "aucun titre n'appartient à deux pages");
  for (const t of titres) assert.doesNotMatch(t, /!/);
  assert.equal(getSeo("de"), seoFr, "une langue inconnue retombe sur le français");
});

/* Une grille qui refuse Outremont, l'un des quartiers que nomme la description de l'accueil. */
const sansOutremont = (s) => {
  const zonePolicy = clone(s.zonePolicy);
  zonePolicy.sectors.find((x) => x.key === "outremont").enabled = false;
  return { ...s, zonePolicy };
};

test("chaque description tient en 150 à 160 caractères et nomme le service, Montréal et la Rive-Sud", () => {
  const reglages = [FALLBACK_SETTINGS, { ...FALLBACK_SETTINGS, hourlyRate: 6000 }, { ...FALLBACK_SETTINGS, hourlyRate: 5000 }];
  for (const s of reglages) {
    for (const page of Object.keys(seoFr).filter((k) => !OWN_TITLES.includes(k))) {
      /* L'accueil : la description dictée par l'artisan, plus courte, puis
         celle d'avant, qui la remplace si un quartier nommé est refusé et
         suit, elle, la règle. */
      const cas = page === "home" ? [s, sansOutremont(s)] : [s];
      for (const r of cas) {
        const fr_ = pageDescription(page, "fr", r);
        const en_ = pageDescription(page, "en", r);
        const dictee = page === "home" && r === s;
        for (const d of [fr_, en_]) {
          /* La dictée gagne la collecte en tête le 6 décembre 2026. */
          assert.ok(dictee ? d.length >= 120 && d.length <= 170 : d.length >= 150 && d.length <= 160,
            `${page} (${s.hourlyRate}) : ${d.length} caractères — ${d}`);
          assert.doesNotMatch(d, /[{}!]/, d);
        }
        assert.match(fr_, /repassage à domicile/i, fr_);
        assert.ok(fr_.includes("Montréal") && fr_.includes("Rive-Sud"), fr_);
        assert.match(en_, /in-home ironing/i, en_);
        assert.ok(en_.includes("Montreal") && en_.includes("South Shore"), en_);
      }
    }
  }
  assert.equal(pageDescription("home", "fr", FALLBACK_SETTINGS).length, flat(pageDescription("home", "fr", FALLBACK_SETTINGS)).length);
});

test("la collecte et livraison : les titres de l'artisan, la description reprend le sous-titre, délais remplis", () => {
  assert.equal(seoFr.collecte.title, "Collecte et livraison de repassage à Montréal et sur la Rive-Sud | NIVEX");
  assert.equal(seoEn.collecte.title, "Ironing pickup and delivery in Montreal and the South Shore | NIVEX");
  for (const lang of ["fr", "en"]) {
    for (const page of ["collecte", "collecteReserver"]) {
      for (const c of [DEFAULT_PICKUP_CONFIG, { ...DEFAULT_PICKUP_CONFIG, readyHours: 48, washDays: 4 }]) {
        const d = flat(pageDescription(page, lang, undefined, delayFill(c, lang)));
        assert.ok(d.length >= 140 && d.length <= 165, `${page} ${lang} : ${d.length} — ${d}`);
        assert.doesNotMatch(d, /[{}!]/, d);
        assert.ok(d.includes(String(c.readyHours)) && d.includes("3") && d.includes("4"), d);
        assert.match(d, /nettoyage|cleaning/, "le lavage est devenu le nettoyage (29 décembre 2026)");
      }
    }
  }
  assert.ok(flat(pageDescription("collecte", "fr", undefined, delayFill(DEFAULT_PICKUP_CONFIG, "fr")))
    .startsWith("Repassage professionnel et pliage sur carton. Prêts à ranger en 24 heures, ou en 3 à 4 jours ouvrables avec nettoyage."));
  assert.ok(pageDescription("home", "fr").startsWith("Collecte et livraison"), "l'accueil nomme la collecte");
  assert.ok(pageDescription("home", "en").startsWith("Pickup and delivery"));
});

test("NIVEX Pro : le titre et la description de l'artisan, mot pour mot, dans les deux langues", () => {
  assert.equal(seoFr.pro.title, "Presseur en renfort pour nettoyeurs à Montréal | NIVEX Pro");
  assert.equal(flat(pageDescription("pro", "fr", FALLBACK_SETTINGS)),
    "Presseur expérimenté en atelier, le soir, le vendredi et le dimanche. 30 $/h ponctuel, 28 $/h en contrat, 1re séance à 25 $/h. Montréal et Rive-Sud.");
  assert.equal(seoEn.pro.title, "Pressing staff for dry cleaners in Montreal | NIVEX Pro");
  assert.equal(pageDescription("pro", "en", FALLBACK_SETTINGS),
    "Experienced presser in your plant, evenings, Fridays and Sundays. $30/h on demand, $28/h on contract, first session at $25/h. Montreal and South Shore.");
  const pro = PUBLIC_PAGES.find((x) => x.path === "/pro");
  assert.ok(pro, "au plan du site, dans les deux langues");
  assert.equal(publicUrls("https://www.nivexrepassage.ca").filter((u) => u.page === pro).map((u) => u.url).join(" "),
    "https://www.nivexrepassage.ca/fr/pro https://www.nivexrepassage.ca/en/pro");
});

/* Le texte de la page NIVEX Pro, tel que l'artisan l'a donné le 30 novembre
   2026, mis au « nous » de la maison le 6 décembre 2026, nouvelle offre le
   13 décembre 2026 : la page le rend mot pour mot (les tarifs en cartes :
   « libellé : valeur » ; la cadence, une ligne par rangée du tableau). */
const PRO_TEXT = {
  fr: `NIVEX Pro · Pressage en atelier pour les nettoyeurs
Un presseur expérimenté, quand votre volume déborde.
Nous venons dans votre atelier le soir, ou toute la journée le vendredi et le dimanche, pour absorber vos surplus : fêtes, ouverture d'un comptoir, absence d'un employé. Vous payez seulement les heures dont vous avez besoin, sans embauche ni charges sociales.
Pourquoi faire appel à nous
Six ans d'expérience en nettoyage à sec : nous connaissons vos machines, vos tissus et vos standards.
Chemises, complets, pantalons, robes, linge de maison : nous sommes efficaces dès la première heure.
Une facture NIVEX chaque semaine, simple à comptabiliser.
Nous travaillons pour vous, jamais auprès de vos clients : nous ne sollicitons aucun client de votre commerce.
Tarifs
Première séance : 25 $ de l'heure, une seule fois, pour un nouvel atelier.
Besoin ponctuel : 30 $ de l'heure, visite de 4 heures minimum.
Contrat : 28 $ de l'heure, à partir de 10 heures confirmées par semaine.
Facturation : Au nom de NIVEX.
Notre cadence
Ce que représente une heure de notre travail, en pièces et en coût par pièce.
Équipement · Cadence · 1re séance · Ponctuel · Contrat
Système de presse industriel · 50 pièces à l'heure · 0,50 $ · 0,60 $ · 0,56 $
Presse simple, chemises · 16 à l'heure · 1,56 $ · 1,88 $ · 1,75 $
Presse simple, pantalons · 20 à l'heure · 1,25 $ · 1,50 $ · 1,40 $
Presse simple, autres vêtements · Jusqu'à 25 à l'heure, selon le type · dès 1,00 $ · dès 1,20 $ · dès 1,12 $
Cadences moyennes : elles varient selon le tissu et l'état des vêtements.
Disponibilités
Les soirs, de 18 h à 22 h.
Le vendredi et le dimanche, toute la journée.
À partir de janvier 2027, aussi en semaine, de jour.
Les horaires sont fixés avec chaque atelier, d'un commun accord.
Idéalement 48 heures à l'avance ; nous faisons notre possible pour les urgences.
Comment ça marche
Vous nous appelez ou nous écrivez avec votre besoin : volume, jours, type de pièces.
Nous venons visiter votre atelier une première fois, sans frais.
Nous fixons les visites, et nous vous facturons chaque semaine.
Questions fréquentes
Utilisez-vous votre propre matériel ?
En atelier, nous travaillons avec vos presses et vos tables, pour respecter vos standards de finition.
Et si mon besoin baisse en janvier ?
Le service est flexible : en ponctuel, vous ne réservez que les heures nécessaires.
Où vous déplacez-vous ?
Montréal et la Rive-Sud.
Parlons de votre besoin
450-367-6231 · contact@nivexrepassage.ca`,
  en: `NIVEX Pro · In-plant pressing for dry cleaners
An experienced presser, when your volume overflows.
We come to your plant in the evening, or all day on Fridays and Sundays, to handle your overflow: the holidays, a new counter opening, a staff absence. You only pay for the hours you need, with no hiring and no payroll costs.
Why work with us
Six years of dry-cleaning experience: we know your equipment, your fabrics and your standards.
Shirts, suits, trousers, dresses, household linen: we are efficient from the very first hour.
One NIVEX invoice per week, easy to process.
We work for you, never with your customers: we never solicit any of your clients.
Rates
First session: $25 per hour, once, for a new plant.
On-demand: $30 per hour, 4-hour minimum per visit.
Contract: $28 per hour, with at least 10 confirmed hours per week.
Invoicing: Issued in the name of NIVEX.
Our pace
What one hour of our work represents, in pieces and in cost per piece.
Equipment · Pace · First session · On-demand · Contract
Industrial pressing system · 50 pieces per hour · $0.50 · $0.60 · $0.56
Single press, shirts · 16 per hour · $1.56 · $1.88 · $1.75
Single press, trousers · 20 per hour · $1.25 · $1.50 · $1.40
Single press, other garments · Up to 25 per hour, depending on the type · from $1.00 · from $1.20 · from $1.12
Average pace: it varies with the fabric and the condition of the garments.
Availability
Evenings, from 6 pm to 10 pm.
Fridays and Sundays, all day.
Starting in January 2027, also on weekdays, during the day.
Schedules are set with each plant, by mutual agreement.
Ideally 48 hours in advance; we do our best for urgent needs.
How it works
Call or write to us with your needs: volume, days, type of garments.
We visit your plant once, free of charge.
We set the visits, and we invoice you every week.
FAQ
Do you use your own equipment?
In your plant, we work with your presses and tables, to match your finishing standards.
What if my needs drop in January?
The service is flexible: on demand, you only book the hours you need.
Where do you work?
Montreal and the South Shore.
Let's talk about your needs
450-367-6231 · contact@nivexrepassage.ca`,
};

test("NIVEX Pro : la page dit le texte de l'artisan, mot pour mot, en français et en anglais", () => {
  for (const [lang, p] of [["fr", proFr], ["en", proEn]]) {
    const sep = lang === "fr" ? " : " : ": ";
    const lines = [
      p.eyebrow, p.title, p.lede,
      p.why.title, ...p.why.items,
      p.rates.title, ...p.rates.items.map((r) => `${r.label}${sep}${r.value}`),
      p.cadence.title, p.cadence.intro, p.cadence.headers.join(" · "),
      ...p.cadence.rows.map((r) => [r.label, r.pace, ...r.prices].join(" · ")),
      p.cadence.note,
      p.availability.title, ...p.availability.items,
      p.how.title, ...p.how.steps,
      p.faq.title, ...p.faq.items.flatMap((f) => [f.q, f.a]),
      p.contact.title, `${p.contact.phone} · ${p.contact.email}`,
    ];
    assert.deepEqual(lines.map(flat), PRO_TEXT[lang].split("\n"), lang);
    assert.equal(p.contact.phoneHref, "tel:+14503676231");
  }
  assert.equal(flat(proFr.form.success), "Merci, nous vous rappelons dans les 24 heures.");
  assert.equal(proEn.form.success, "Thank you, we will call you back within 24 hours.");
  assert.equal(fr.footer.pro, "Pour les nettoyeurs");
  assert.equal(en.footer.pro, "For dry cleaners");
  for (const p of [proFr, proEn]) assert.doesNotMatch(JSON.stringify(p), /!/);
});

test("la description de l'accueil : celle de l'artisan, mot pour mot, tant que la réservation accepte ses quartiers", () => {
  assert.equal(flat(pageDescription("home", "fr", FALLBACK_SETTINGS)),
    "Collecte et livraison ou repassage à domicile à Montréal (Westmount, Outremont, L'Île-des-Sœurs, centre-ville) et sur la Rive-Sud (Saint-Lambert, Brossard, Longueuil).");
  assert.equal(pageDescription("home", "en", FALLBACK_SETTINGS),
    "Pickup and delivery or in-home ironing in Montreal (Westmount, Outremont, Nuns' Island, Downtown) and on the South Shore (Saint-Lambert, Brossard, Longueuil).");
  /* Chaque quartier qu'elle nomme est l'un de ceux de la liste, que la garde surveille. */
  assert.equal(DESCRIPTION_AREAS.length, 7);
  for (const key of DESCRIPTION_AREAS) {
    const a = AREAS.find((x) => x.key === key);
    assert.ok(a, key);
    assert.ok(seoFr.home.description.includes(a.fr.split(" (")[0]), a.fr);
    assert.ok(seoEn.home.description.includes(a.en.split(" (")[0]), a.en);
  }
  assert.equal(descriptionAreasServed(P), true);
  assert.equal(descriptionAreasServed(sansOutremont(FALLBACK_SETTINGS).zonePolicy), false);
  /* Un quartier refusé : l'ancienne, sans quartier, avec son prix. Sans
     réglages, le texte tel quel. */
  assert.match(flat(pageDescription("home", "fr", sansOutremont(FALLBACK_SETTINGS))), /^NIVEX, repassage à domicile à Montréal et sur la Rive-Sud, ou collecte et livraison/);
  assert.equal(pageDescription("home", "fr"), seoFr.home.description);
});

test("les descriptions disent les prix de la page, tirés des réglages", () => {
  /* L'accueil ne cite un prix que dans sa description de repli. */
  assert.match(flat(pageDescription("home", "fr", sansOutremont(FALLBACK_SETTINGS))), /Abonnements dès 100 \$ par cycle, réservation en ligne\.$/);
  assert.match(pageDescription("home", "en", sansOutremont(FALLBACK_SETTINGS)), /Subscriptions from \$100 per cycle, all booked online\.$/);
  assert.match(flat(pageDescription("tarifs", "fr", FALLBACK_SETTINGS)),
    /abonnements de 100 \$ à 600 \$ par cycle, séance de 2 heures à 110 \$, prix des pièces à l'unité\.$/);
  assert.match(pageDescription("tarifs", "en", FALLBACK_SETTINGS), /from \$100 to \$600 per cycle, a session of 2 hours for \$110, and single pieces\.$/);
  assert.match(flat(pageDescription("tarifs", "fr", { ...FALLBACK_SETTINGS, hourlyRate: 6000 })),
    /de 110 \$ à 660 \$ par cycle, séance de 2 heures à 120 \$/, "un autre taux change tout d'un coup");
});

test("la fiche de la maison : un DryCleaningOrLaundry, son identité, ses lieux et ses réseaux", () => {
  const ld = localBusinessJsonLd(fr, FALLBACK_SETTINGS, "fr");
  const o = siteOrigin();
  assert.equal(ld["@type"], "DryCleaningOrLaundry");
  assert.equal(ld["@id"], `${o}/#nivex`, "le même identifiant sur toutes les pages");
  assert.equal(ld.name, "NIVEX Repassage à domicile");
  assert.equal(ld.name, BUSINESS_NAME);
  assert.equal(ld.alternateName, "NIVEX");
  assert.equal(ld.url, `${o}/fr`);
  assert.equal(ld.logo, `${o}/logo-nivex.png`);
  assert.equal(ld.image, `${o}/opengraph-image.jpg`);
  assert.equal(ld.telephone, "+1-450-367-6231");
  assert.equal(ld.email, CONTACT_EMAIL, "le courriel affiché sur le site");
  assert.deepEqual(ld.founder, {
    "@type": "Person", name: FOUNDER, sameAs: ["https://www.linkedin.com/in/styve-ketchandji-ngaleu-70a765362"],
  });
  assert.equal(FOUNDER, "Styve Ketchandji Ngaleu");
  assert.equal(flat(ld.priceRange), "100 $ – 600 $", "du plus bas montant affiché, l'Essentiel, au plus haut cycle");
  /* Pas de rue ni de code postal : l'artisan se déplace. La ville seule, que
     Google exige pour une fiche locale. */
  assert.deepEqual(ld.address, { "@type": "PostalAddress", addressLocality: "Longueuil", addressRegion: "QC", addressCountry: "CA" });
  /* Les pages de la maison sur la maison, le profil personnel sur le
     fondateur ; l'adresse de chaque page, sans les paramètres de suivi des
     liens de partage. */
  assert.deepEqual(ld.sameAs, SOCIAL_PROFILES);
  assert.deepEqual(ld.sameAs, [
    "https://www.facebook.com/profile.php?id=61592622475613",
    "https://www.instagram.com/nivexrepassage_a_domicile/",
  ]);
  assert.ok(!ld.sameAs.some((u) => u.includes("linkedin.com/in/")), "un profil personnel ne désigne pas la maison");
  for (const u of [...SOCIAL_PROFILES, ...FOUNDER_PROFILES]) {
    assert.match(u, /^https:\/\/www\.(instagram|facebook|linkedin)\.com\/./, u);
    assert.doesNotMatch(u, /[?&](utm_[a-z]+|mibextid|mdxt|igsh|si|rdid|share_url)=|#/, `${u} : un paramètre de suivi`);
    assert.doesNotMatch(u, /\/share\//, `${u} : un lien de partage n'est pas l'adresse de la page`);
  }
  /* La fiche Google par son identifiant seul : ni lien de partage, ni
     coordonnées, qui situeraient le domicile. */
  assert.equal(ld.hasMap, "https://maps.google.com/?cid=5396462017230912861");
  assert.equal(ld.hasMap, GOOGLE_MAPS_URL);
  assert.match(GOOGLE_MAPS_URL, /^https:\/\/maps\.google\.com\/\?cid=\d+$/);
  assert.equal(ld.geo, undefined, "aucune coordonnée publiée");
  assert.equal(ld.description, pageDescription("home", "fr", FALLBACK_SETTINGS), "la description de l'accueil");
  const lieux = ld.areaServed.map((x) => x.name);
  /* Depuis le 30 décembre 2026, une zone reçoit toute l'île : Montréal et
     Laval en villes entières, puis les secteurs de la Rive-Sud. */
  assert.deepEqual(ld.areaServed.slice(0, 2).map((x) => [x["@type"], x.name]), [["City", "Montréal"], ["City", "Laval"]]);
  assert.equal(lieux[2], "Saint-Lambert");
  assert.equal(lieux.length, 2 + 22);
  for (const a of AREAS.filter((x) => x.region === "south")) {
    const nom = a.fr.split(" (")[0].toLowerCase();
    assert.ok(lieux.some((l) => l.toLowerCase().startsWith(nom)), `${a.fr} absent de areaServed`);
  }
  assert.ok(!lieux.includes("Verdun"), "les quartiers de l'île sont dans Montréal");
  /* Sans zone pour l'île, les quartiers reviennent, Montréal en dernier, d'un bloc. */
  const sansIle = { ...FALLBACK_SETTINGS, zonePolicy: { ...P, zones: P.zones.map((z) => ({ ...z, fallback: "" })) } };
  const ld2 = localBusinessJsonLd(fr, sansIle, "fr");
  const premierMontreal = ld2.areaServed.findIndex((x) => x.address.addressLocality === "Montréal");
  assert.equal(ld2.areaServed[0].name, "Saint-Lambert");
  assert.equal(ld2.areaServed[premierMontreal].name, "L'Île-des-Sœurs");
  assert.ok(ld2.areaServed.slice(premierMontreal).every((x) => x.address.addressLocality === "Montréal"), "Montréal en dernier, d'un bloc");
  assert.equal(localBusinessJsonLd(en, FALLBACK_SETTINGS, "en").url, `${o}/en`);
});

test("la fiche : le catalogue des cinq abonnements et de la séance d'essai, chaque offre portant un Service", () => {
  const ld = localBusinessJsonLd(fr, FALLBACK_SETTINGS, "fr");
  const provider = { "@id": ld["@id"] };
  const [catalogue, pieces] = ld.hasOfferCatalog;
  assert.equal(catalogue["@type"], "OfferCatalog");
  assert.equal(catalogue.name, "Abonnements et séance d'essai");
  assert.deepEqual(catalogue.itemListElement.map((x) => [flat(x.name), x.price, x.priceCurrency]), [
    ["Abonnement Essentiel", 100, "CAD"], ["Abonnement Premium", 150, "CAD"], ["Abonnement Premium Plus", 200, "CAD"],
    ["Abonnement VIP", 400, "CAD"], ["Abonnement Prestige", 600, "CAD"], ["Repassage à domicile · 2 heures", 110, "CAD"],
  ]);
  assert.match(flat(catalogue.itemListElement[0].description), /^1 visite de 2 h toutes les quatre semaines — les chemises et les pantalons du mois\. Jusqu'à 18 pièces par cycle\./);
  assert.match(flat(catalogue.itemListElement[3].description), /Jusqu'à 72 pièces par cycle\. Le nombre de pièces varie/);
  /* La capacité et sa précision, et plus ce que contient la séance (25 novembre 2026). */
  assert.equal(flat(catalogue.itemListElement[5].description), "Jusqu'à 18 pièces. Le nombre de pièces varie selon la taille, le type et la matière des vêtements.");
  assert.equal(pieces.itemListElement.length, 14);
  assert.deepEqual([pieces.itemListElement[0].itemOffered.name, pieces.itemListElement[0].price], ["Parure Queen ou King complète", 28]);
  const nappe = pieces.itemListElement.find((x) => x.itemOffered.name === "Nappe de réception");
  assert.deepEqual([nappe.priceSpecification.price, nappe.priceSpecification.minPrice, nappe.priceSpecification.maxPrice], [12, 12, 18]);
  assert.equal(ld.openingHoursSpecification[0].dayOfWeek, "https://schema.org/Monday");
  const [heure, ...reste] = ld.makesOffer;
  assert.equal(heure.name, "Une heure de plus, décidée sur place");
  assert.equal(heure.priceSpecification.price, FALLBACK_SETTINGS.hourlyRate / 100, "le prix vient des réglages");
  assert.equal(heure.priceSpecification.unitCode, "HUR");
  /* Toutes les offres, partout : un Service fourni par la maison, jamais un Product. */
  const offres = [...catalogue.itemListElement, ...pieces.itemListElement, ...ld.makesOffer];
  for (const x of offres) {
    assert.equal(x["@type"], "Offer");
    assert.equal(x.itemOffered["@type"], "Service", JSON.stringify(x));
    assert.deepEqual(x.itemOffered.provider, provider);
  }
  assert.doesNotMatch(JSON.stringify(ld), /Product|AggregateOffer|165/);
  assert.deepEqual(reste.slice(0, 5).map((x) => x.itemOffered.name),
    ["Chemises", "Complets et vestons", "Robes et pièces délicates", "Uniformes scolaires et de travail", "Draps et linge de maison"]);
  const route = reste.slice(5, -1);
  assert.deepEqual(route.map((x) => x.name), ["Frais de déplacement · Zone A", "Frais de déplacement · Zone B", "Frais de déplacement · Zone C"]);
  /* La collecte et livraison, en dernier : sa page porte le détail. */
  const collecte = reste[reste.length - 1];
  assert.equal(collecte.itemOffered.name, "Collecte et livraison de repassage");
  assert.equal(collecte.url, `${siteOrigin()}/fr/collecte`);
  assert.equal(route[0].price, 0, "la zone A ne facture rien");
  assert.equal(route[0].areaServed.length, 29);
  assert.ok(route[0].areaServed.some((x) => x.name === "Verdun" && x.address.addressLocality === "Montréal"), "Montréal en zone A");
  assert.deepEqual(route[1].areaServed.map((x) => x.name).slice(0, 2), ["Saint-Jean-sur-Richelieu", "Sainte-Julie"]);
  assert.deepEqual(route[1].areaServed.slice(-2).map((x) => [x["@type"], x.name]), [["City", "Montréal"], ["City", "Laval"]],
    "le reste de l'île et Laval");
  assert.deepEqual(route[2].areaServed.map((x) => [x["@type"], x.name]), [["Country", "Canada"]]);
  assert.deepEqual(route[2].priceSpecification.map((x) => x.price), [25, 20]);
  assert.deepEqual(route[1].priceSpecification.map((x) => [x.price, flat(x.description)]),
    [[15, "15 $ pour une séance de moins de 3 h"], [10, "10 $ pour une séance de 3 h ou plus"]], "un prix chiffré par durée");
  assert.equal(flat(route[1].description), "15 $ pour une séance de moins de 3 h, 10 $ pour une séance de 3 h ou plus.");
});

test("un bloc de données structurées ne peut pas fermer sa balise", () => {
  assert.equal(jsonLdHtml({ name: "</script><b>" }), '{"name":"\\u003c/script>\\u003cb>"}');
  assert.deepEqual(JSON.parse(jsonLdHtml({ name: "</script>" })), { name: "</script>" }, "le JSON reste le même");
});

test("le site, sur l'accueil : le même nom que la fiche, et le nom court", () => {
  const o = siteOrigin();
  const ld = websiteJsonLd("en");
  assert.equal(ld["@type"], "WebSite");
  assert.equal(ld.name, BUSINESS_NAME);
  assert.equal(ld.alternateName, "NIVEX");
  assert.equal(ld.url, `${o}/`);
  assert.equal(ld.inLanguage, "en-CA");
  assert.deepEqual(ld.publisher, { "@id": `${o}/#nivex` });
});

test("la foire aux questions structurée reprend le texte affiché", () => {
  const ld = faqJsonLd([{ q: "Q ?", a: "R." }]);
  assert.equal(ld["@type"], "FAQPage");
  assert.equal(ld.mainEntity[0].acceptedAnswer.text, "R.");
});

const { pageMeta, privateMeta, notFoundMeta, siteMetadata, siteViewport } = await import("../src/lib/seo.ts");

test("chaque page publique : son titre complet, son adresse canonique, ses trois hreflang, sa carte de partage", () => {
  const m = pageMeta(en, "en", "/tarifs", "tarifs", FALLBACK_SETTINGS);
  assert.deepEqual(m.title, { absolute: seoEn.tarifs.title }, "la racine n'y ajoute rien");
  assert.equal(m.description, pageDescription("tarifs", "en", FALLBACK_SETTINGS));
  assert.equal(m.alternates.canonical, "/en/tarifs");
  assert.deepEqual(m.alternates.languages, { "fr-CA": "/fr/tarifs", "en-CA": "/en/tarifs", "x-default": "/fr/tarifs" });
  assert.equal(m.openGraph.url, "/en/tarifs", "og:url est la page partagée, pas l'accueil");
  assert.equal(m.openGraph.type, "website");
  assert.equal(m.openGraph.siteName, "NIVEX");
  assert.equal(m.openGraph.title, seoEn.tarifs.title);
  assert.equal(m.openGraph.description, m.description);
  assert.equal(m.openGraph.locale, "en_CA");
  assert.deepEqual(m.openGraph.alternateLocale, ["fr_CA"]);
  assert.equal(m.openGraph.images[0].url, "/opengraph-image.jpg", "l'image ne se perd pas avec le bloc");
  assert.equal(m.twitter, undefined, "la carte Twitter de la racine survit si personne ne la redéclare");

  const accueil = pageMeta(fr, "fr", "", "home", FALLBACK_SETTINGS);
  assert.equal(accueil.title.absolute, "NIVEX Repassage à domicile — Montréal et Rive-Sud");
  assert.equal(accueil.alternates.canonical, "/fr");
  assert.deepEqual(accueil.alternates.languages, { "fr-CA": "/fr", "en-CA": "/en", "x-default": "/fr" });
  assert.equal(pageMeta(fr, "de", "", "home").alternates.canonical, "/fr", "une langue inconnue retombe sur le français");
});

test("les pages personnelles : leur titre, jamais indexées, sans adresse canonique ni langues", () => {
  for (const page of ["reservation", "subscription", "optOut"]) {
    const m = privateMeta("fr", page);
    assert.deepEqual(m.title, { absolute: seoFr[page].title });
    assert.deepEqual(m.robots, { index: false, follow: false });
    assert.deepEqual(m.alternates, {}, "ni canonique ni hreflang hérités de la racine");
  }
  assert.equal(privateMeta("en", "reservation").title.absolute, "NIVEX In-Home Ironing — Manage my booking");
});

test("chaque page de la vitrine déclare son en-tête, et la racine ne pose ni canonique ni hreflang", () => {
  const racine = readFileSync("src/app/[locale]/layout.tsx", "utf8");
  assert.doesNotMatch(racine, /alternates|canonical/, "posés par la racine, ils passaient aux pages personnelles");
  const pages = [];
  const visit = (dir) => {
    for (const f of readdirSync(dir)) {
      const p = `${dir}/${f}`;
      if (statSync(p).isDirectory()) visit(p);
      else if (f === "page.tsx" || f === "not-found.tsx") pages.push(p);
    }
  };
  visit("src/app/[locale]");
  assert.ok(pages.length >= 12, pages.join(", "));
  for (const p of pages) {
    const src = readFileSync(p, "utf8");
    assert.match(src, /export (async function generateMetadata|const metadata)/, `${p} n'a pas d'en-tête`);
    assert.match(src, /pageMeta\(|privateMeta\(|notFoundMeta\(/, `${p} n'écrit pas son titre depuis lib/seo.ts`);
  }
});

test("la page introuvable : un titre dans chaque langue, sans adresse canonique ni point d'exclamation", () => {
  assert.deepEqual(notFoundMeta("fr").title, { absolute: "NIVEX Repassage — Page introuvable" });
  assert.deepEqual(notFoundMeta("en").title, { absolute: "NIVEX In-Home Ironing — Page not found" });
  assert.deepEqual(notFoundMeta("fr").alternates, {});
  assert.deepEqual(Object.keys(en.notFound), Object.keys(fr.notFound));
  for (const t of [fr, en]) for (const v of Object.values(t.notFound)) assert.doesNotMatch(v, /!/, v);
});

test("l'en-tête commun aux deux racines : clair seulement, et sans « index, follow »", () => {
  assert.equal(siteViewport.colorScheme, "only light", "« light » seul laisserait Chrome inverser les couleurs");
  assert.ok(siteMetadata.metadataBase instanceof URL);
  assert.equal(siteMetadata.robots, undefined, "il contredisait le noindex des pages 404");
});

test("robots.txt : les cinq robots nommés, chacun avec les mêmes interdits", () => {
  const r = robots();
  const agents = r.rules.map((x) => x.userAgent);
  for (const bot of ["Googlebot", "Bingbot", "OAI-SearchBot", "PerplexityBot", "Claude-SearchBot", "*"]) {
    const rule = r.rules.find((x) => x.userAgent === bot);
    assert.ok(rule, `${bot} devrait être nommé`);
    assert.equal(rule.allow, "/");
    assert.ok(rule.disallow.includes("/admin") && rule.disallow.includes("/api/"), `${bot} ne doit pas lire l'espace artisan`);
    assert.ok(rule.disallow.includes("/fr/ne-pas-compter") && rule.disallow.includes("/en/ne-pas-compter"),
      `${bot} ne doit pas lire la page de retrait`);
  }
  assert.equal(agents.length, 6);
});

/* Le plan du site lit la date du contenu en base : sans base, aucune, et
   chaque page garde la date du code. */
const BASES = ["DATABASE_URL", "POSTGRES_URL", "DATABASE_URL_UNPOOLED", "POSTGRES_URL_NON_POOLING"];
/* La même chose pour un calcul sans attente : les fiches et llms.txt. */
function avecEnvSync(vars, fn) {
  const avant = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]));
  Object.assign(process.env, vars);
  try {
    return fn();
  } finally {
    for (const [k, v] of Object.entries(avant)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
}
async function avecEnv(vars, fn) {
  const avant = Object.fromEntries([...BASES, ...Object.keys(vars)].map((k) => [k, process.env[k]]));
  for (const k of BASES) delete process.env[k];
  Object.assign(process.env, vars);
  try {
    return await fn();
  } finally {
    for (const [k, v] of Object.entries(avant)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
}
const plan = await avecEnv({}, () => sitemap());
const planProduction = await avecEnv({ VERCEL_ENV: "production", NEXT_PUBLIC_SITE_URL: "https://nivexrepassage.ca" }, () => sitemap());

test("le plan du site : les pages publiques, deux langues, leur vraie date, sans les tunnels", () => {
  const o = siteOrigin();
  assert.equal(plan.length, PUBLIC_PAGES.length * 2);
  assert.deepEqual(plan.map((x) => x.url), publicUrls(o).map((x) => x.url));
  for (const u of ["/fr/montreal", "/en/montreal", "/fr", "/en/tarifs", "/fr/confidentialite", "/fr/presentation", "/en/presentation"]) {
    assert.ok(plan.some((x) => x.url === `${o}${u}`), u);
  }
  assert.ok(!plan.some((x) => /reserver|abonnement|reservation|ne-pas-compter/.test(x.url)), "ni tunnels ni liens personnels");
  for (const x of plan) {
    assert.match(x.lastModified, /^\d{4}-\d{2}-\d{2}$/, "une date, pas l'heure de la construction");
    const page = publicUrls(o).find((u) => u.url === x.url).page;
    assert.equal(x.lastModified, page.updated);
    assert.deepEqual(Object.keys(x.alternates.languages), ["fr-CA", "en-CA", "x-default"]);
    assert.ok(Object.values(x.alternates.languages).every((u) => u.startsWith(`${o}/`)), "des adresses absolues");
  }
});

test("la date d'une page suit aussi ce que l'artisan change depuis l'admin", () => {
  const accueil = PUBLIC_PAGES[0];
  assert.equal(pageDate(accueil, ""), accueil.updated, "aucun changement relevé : la date du code");
  assert.equal(pageDate(accueil, "2026-01-01"), accueil.updated, "un changement plus ancien ne recule pas la date");
  assert.equal(pageDate(accueil, PLUS_TARD), PLUS_TARD);
  assert.equal(todayInMontreal(new Date("2026-11-03T03:30:00Z")), "2026-11-02", "à 22 h 30 à Montréal, c'est encore la veille");
  assert.equal(todayInMontreal(new Date("2026-11-03T05:30:00Z")), "2026-11-03");
});

test("l'empreinte du contenu public change avec ce qui se voit, et seulement avec cela", () => {
  const base = publicFingerprint(FALLBACK_SETTINGS);
  assert.match(base, /^[a-f0-9]{64}$/);
  assert.equal(publicFingerprint(clone(FALLBACK_SETTINGS)), base, "les mêmes réglages, la même empreinte");
  const zones = clone(FALLBACK_SETTINGS.zonePolicy);
  zones.zones.find((z) => z.key === "b").shortFeeCents += 500;
  const heures = clone(FALLBACK_SETTINGS.hours);
  heures[1].close = "21:00";
  for (const [quoi, s] of [
    ["le taux", { ...FALLBACK_SETTINGS, hourlyRate: 6000 }],
    ["les frais d'une zone", { ...FALLBACK_SETTINGS, zonePolicy: zones }],
    ["l'horaire", { ...FALLBACK_SETTINGS, hours: heures }],
    ["le pas des créneaux", { ...FALLBACK_SETTINGS, slotStep: 60 }],
    ["le préavis", { ...FALLBACK_SETTINGS, leadHours: FALLBACK_SETTINGS.leadHours + 24 }],
    ["l'offre de la première heure", { ...FALLBACK_SETTINGS, firstHourFree: !FALLBACK_SETTINGS.firstHourFree }],
  ]) assert.notEqual(publicFingerprint(s), base, `${quoi} se voit sur les pages`);
  for (const [quoi, s] of [
    ["le lien d'avis", { ...FALLBACK_SETTINGS, reviewUrl: "https://g.page/r/x/review" }],
    ["la pause", { ...FALLBACK_SETTINGS, paused: !FALLBACK_SETTINGS.paused }],
    ["l'agenda", { ...FALLBACK_SETTINGS, calendarId: "autre@group.calendar.google.com" }],
    ["la connexion Google", { ...FALLBACK_SETTINGS, connected: true, ownerEmail: "x@example.com" }],
  ]) assert.equal(publicFingerprint(s), base, `${quoi} ne se voit sur aucune page publique`);
  /* Un texte du code ne compte pas : c'est le rôle de PUBLIC_PAGES. */
  const reponse = fr.faq.items[0].a;
  fr.faq.items[0].a = `${reponse},`;
  try {
    assert.equal(publicFingerprint(FALLBACK_SETTINGS), base, "une virgule dans une réponse ne date pas toutes les pages");
  } finally {
    fr.faq.items[0].a = reponse;
  }
  const renomme = clone(FALLBACK_SETTINGS.zonePolicy);
  renomme.sectors.find((x) => x.enabled).nameFr += " (Centre)";
  assert.notEqual(publicFingerprint({ ...FALLBACK_SETTINGS, zonePolicy: renomme }), base, "un secteur renommé se lit partout");
  const prefixe = clone(FALLBACK_SETTINGS.zonePolicy);
  const sl = prefixe.sectors.find((x) => x.key === "saint-lambert") ?? prefixe.sectors.find((x) => x.enabled && !x.prefixes.some((p) => p.startsWith("H")));
  sl.prefixes = [...sl.prefixes, "J4Z"];
  assert.equal(publicFingerprint({ ...FALLBACK_SETTINGS, zonePolicy: prefixe }), base, "un préfixe de plus ne change aucun texte");
  const inactif = clone(FALLBACK_SETTINGS.zonePolicy);
  const off = inactif.sectors.find((x) => !x.enabled);
  if (off) {
    off.nameFr += " bis";
    assert.equal(publicFingerprint({ ...FALLBACK_SETTINGS, zonePolicy: inactif }), base, "un secteur inactif ne paraît nulle part");
  }
});

test("en production, toutes les adresses partent du www", () => {
  const avant = { ...process.env };
  try {
    process.env.VERCEL_ENV = "production";
    process.env.NEXT_PUBLIC_SITE_URL = "https://nivexrepassage.ca";
    assert.equal(siteOrigin(), "https://www.nivexrepassage.ca", "une variable restée sur l'ancien domaine ne compte plus");
    assert.equal(SITE_URL, "https://www.nivexrepassage.ca");
    assert.ok(planProduction.every((x) => x.url.startsWith("https://www.nivexrepassage.ca/")));
    process.env.VERCEL_ENV = "preview";
    process.env.NEXT_PUBLIC_SITE_URL = "https://essai.example";
    assert.equal(siteOrigin(), "https://essai.example", "une version d'essai garde sa propre adresse");
  } finally {
    for (const k of ["VERCEL_ENV", "NEXT_PUBLIC_SITE_URL"]) {
      if (avant[k] === undefined) delete process.env[k]; else process.env[k] = avant[k];
    }
  }
});

test("la balise de la Search Console : le jeton seul, posé par la racine sur toutes les pages", () => {
  assert.equal(GOOGLE_SITE_VERIFICATION, "qr9tWTjQLrKWeKSnXhvDQWGpP0_zqSdxksUIWVSg3w8");
  assert.match(GOOGLE_SITE_VERIFICATION, /^[A-Za-z0-9_-]{20,}$/, "la valeur de content= seule, jamais la balise entière");
  const racine = readFileSync("src/app/[locale]/layout.tsx", "utf8");
  assert.match(racine, /verification: \{ google: GOOGLE_SITE_VERIFICATION \}/);
});

test("le favicon est le fer de la maison, jamais le triangle du gabarit de Next.js", () => {
  /* Google montre le favicon à côté du nom, dans ses résultats, et il retient
     app/favicon.ico, que Next déclare le premier. Resté celui de Create Next
     App jusqu'au 27 octobre 2026, il y affichait le triangle de Vercel. */
  const ico = readFileSync("src/app/favicon.ico");
  assert.notEqual(createHash("md5").update(ico).digest("hex"), "c30c7d42707a47a3f4591831641e50dc",
    "le favicon du gabarit Create Next App");
  assert.deepEqual([ico.readUInt16LE(0), ico.readUInt16LE(2)], [0, 1], "un fichier .ico");
  const tailles = Array.from({ length: ico.readUInt16LE(4) }, (_, i) => ico[6 + 16 * i] || 256);
  for (const t of [16, 32, 48, 256]) assert.ok(tailles.includes(t), `l'entrée de ${t} px`);
});

test("IndexNow : la clé publiée à la racine, un seul hôte, et seulement ce qui a changé", () => {
  assert.match(INDEXNOW_KEY, /^[a-f0-9]{32}$/);
  assert.equal(readFileSync(`public/${INDEXNOW_KEY}.txt`, "utf8"), INDEXNOW_KEY, "le fichier ne contient que la clé");
  const urls = currentStamps().map((x) => x.url);
  assert.equal(urls.length, PUBLIC_PAGES.length * 2);
  assert.equal(urls.length, 18, "neuf pages (NIVEX Pro, la collecte et le nettoyage comprises), deux langues");
  assert.ok(urls.includes("https://www.nivexrepassage.ca/fr/nettoyage") && urls.includes("https://www.nivexrepassage.ca/en/cleaning"),
    "le nettoyage, une adresse par langue");
  assert.ok(urls.every((u) => u.startsWith("https://www.nivexrepassage.ca/")), "jamais d'adresse sans www");
  assert.ok(!urls.some((u) => /reserver|abonnement/.test(u)));
  assert.deepEqual(indexNowBody(urls.slice(0, 2)), {
    host: "www.nivexrepassage.ca",
    key: INDEXNOW_KEY,
    keyLocation: `https://www.nivexrepassage.ca/${INDEXNOW_KEY}.txt`,
    urlList: urls.slice(0, 2),
  });
  assert.equal(keyLocation(), `https://www.nivexrepassage.ca/${INDEXNOW_KEY}.txt`);
  const now = currentStamps();
  assert.equal(changedStamps(now, new Map()).length, 18, "tout part au premier envoi");
  const sent = new Map(now.map((x) => [x.url, x.updated]));
  assert.deepEqual(changedStamps(now, sent), [], "un déploiement qui n'avance aucune date n'envoie rien");
  sent.set(now[1].url, "2026-01-01");
  assert.deepEqual(changedStamps(now, sent).map((x) => x.url), [now[1].url]);
  sent.set(now[1].url, now[1].updated);
  const apresAdmin = currentStamps(SITE_URL, PLUS_TARD);
  assert.ok(apresAdmin.every((x) => x.updated === PLUS_TARD), "un tarif changé depuis l'admin date toutes les pages");
  assert.equal(changedStamps(apresAdmin, sent).length, 18, "et les renvoie toutes, une fois");
  const wf = readFileSync(".github/workflows/indexnow.yml", "utf8");
  assert.match(wf, /deployment_status/);
  assert.match(wf, /startsWith\(github\.event\.deployment\.environment, 'Production'\)/);
  assert.match(wf, /vercel\.deployment\.success/);
  assert.match(wf, /https:\/\/www\.nivexrepassage\.ca\/api\/indexnow\?sha=/);
});

console.log("\nLa présentation en vidéo");

test("la durée, la date et l'aperçu de la vidéo ne s'écrivent qu'une fois", () => {
  assert.equal(isoDuration(PRESENTATION.seconds), "PT1M11S");
  assert.equal(isoDuration(60), "PT1M");
  assert.equal(isoDuration(45), "PT45S");
  assert.equal(flat(minutesLabel(PRESENTATION.seconds)), "1 min");
  assert.equal(minutesLabel(PRESENTATION.seconds), "1 min", "1 et min ne se séparent pas");
  assert.equal(uploadDateTime(PRESENTATION.uploaded), "2026-11-02T00:00:00-05:00", "minuit à Montréal, heure normale");
  assert.equal(uploadDateTime("2026-07-15"), "2026-07-15T00:00:00-04:00", "heure avancée l'été");
  assert.equal(pickPoster("a 640w, b 1080w, c 1920w", 1074), "b", "un téléphone prend l'aperçu à sa mesure");
  assert.equal(pickPoster("c 1920w, a 640w", 500), "a", "l'ordre de la liste n'y fait rien");
  assert.equal(pickPoster("a 640w, b 1080w", 3000), "b", "à défaut, la plus grande");
  assert.equal(pickPoster("", 800), "");
});

test("le fichier vidéo se lit pendant qu'il se télécharge, et dure ce que disent les moteurs", () => {
  const buf = readFileSync(`public${PRESENTATION.src}`);
  /* Les boîtes de premier niveau du MP4 : l'index (moov) doit précéder les données (mdat). */
  const boxes = [];
  for (let off = 0; off + 8 <= buf.length && boxes.length < 12;) {
    let size = buf.readUInt32BE(off);
    const type = buf.toString("latin1", off + 4, off + 8);
    if (size === 1) size = Number(buf.readBigUInt64BE(off + 8));
    boxes.push({ type, off });
    if (size < 8) break;
    off += size;
  }
  const types = boxes.map((b) => b.type);
  assert.ok(types.indexOf("moov") >= 0 && types.indexOf("moov") < types.indexOf("mdat"), `moov avant mdat : ${types.join(", ")}`);
  /* La durée de l'en-tête de film (mvhd), en secondes. */
  const mvhd = buf.indexOf(Buffer.from("mvhd"), boxes.find((b) => b.type === "moov").off);
  const version = buf[mvhd + 4];
  const scale = buf.readUInt32BE(mvhd + (version === 1 ? 24 : 16));
  const units = version === 1 ? Number(buf.readBigUInt64BE(mvhd + 28)) : buf.readUInt32BE(mvhd + 20);
  assert.equal(Math.round(units / scale), PRESENTATION.seconds);
  assert.ok(buf.length < 40 * 1024 * 1024, "un fichier raisonnable");
  /* L'aperçu : un JPEG de 1920 × 1080, lu dans son en-tête SOF. */
  const jpg = readFileSync(`public${PRESENTATION.poster}`);
  assert.deepEqual([jpg[0], jpg[1]], [0xff, 0xd8], "un JPEG");
  let at = 2, dims = null;
  while (at < jpg.length && !dims) {
    const marker = jpg[at + 1], len = jpg.readUInt16BE(at + 2);
    if (marker >= 0xc0 && marker <= 0xc3) dims = [jpg.readUInt16BE(at + 7), jpg.readUInt16BE(at + 5)];
    at += 2 + len;
  }
  assert.deepEqual(dims, [PRESENTATION.width, PRESENTATION.height]);
});

test("la vidéo traverse le middleware, au lieu d'être renvoyée vers /fr/videos", () => {
  const r = middleware(new NextRequest(`https://www.nivexrepassage.ca${PRESENTATION.src}`));
  assert.equal(r.headers.get("x-middleware-next"), "1");
  assert.equal(r.headers.get("location"), null);
  const img = middleware(new NextRequest(`https://www.nivexrepassage.ca${PRESENTATION.poster}`));
  assert.equal(img.headers.get("x-middleware-next"), "1");
});

test("la transcription : la bande son mot pour mot, sa traduction en anglais, sans point d'exclamation", () => {
  const frT = presentationTranscript.fr.join(" "), enT = presentationTranscript.en.join(" ");
  assert.equal(presentationTranscript.en.length, presentationTranscript.fr.length, "un paragraphe anglais par paragraphe français");
  assert.ok(frT.startsWith("Bonjour, je m'appelle Styve, je suis le fondateur de NIVEX, repassage de vêtements à domicile."));
  assert.ok(frT.endsWith("ou alors nous appeler au 450 943-1217. Merci."));
  assert.ok(frT.includes("en deux heures, on peut repasser jusqu'à 18 pièces de vêtements"));
  assert.ok(enT.startsWith("Hello, my name is Styve, and I'm the founder of NIVEX, in-home clothes ironing."));
  assert.ok(enT.endsWith("or call us at 450 943-1217. Thank you."));
  for (const t of [frT, enT]) assert.doesNotMatch(t, /!/);
  for (const d of [fr, en]) {
    assert.doesNotMatch(JSON.stringify(d), /Bonjour, je m'appelle Styve|Hello, my name is Styve/, "la transcription vit hors des dictionnaires");
  }
});

test("la fiche VideoObject : ce que Google demande, sur le www, en heure de Montréal", () => {
  const prod = avecEnvSync({ VERCEL_ENV: "production", NEXT_PUBLIC_SITE_URL: "https://nivexrepassage.ca" }, () => ({
    fr: presentationVideoJsonLd("fr"), en: presentationVideoJsonLd("en"),
  }));
  const v = prod.fr;
  assert.equal(v["@context"], "https://schema.org");
  assert.equal(v["@type"], "VideoObject");
  assert.equal(v["@id"], "https://www.nivexrepassage.ca/#presentation-video");
  assert.equal(v.name, "NIVEX Repassage à domicile — présentation");
  assert.equal(v.thumbnailUrl, "https://www.nivexrepassage.ca/images/nivex-presentation-apercu.jpg");
  assert.equal(v.contentUrl, "https://www.nivexrepassage.ca/videos/nivex-presentation.mp4");
  assert.equal(v.uploadDate, "2026-11-02T00:00:00-05:00");
  assert.equal(v.duration, "PT1M11S");
  assert.equal(v.inLanguage, "fr-CA");
  assert.deepEqual(v.publisher, { "@id": "https://www.nivexrepassage.ca/#nivex" }, "la maison, par son identifiant");
  assert.equal(flat(v.description),
    "Repassage à domicile à Montréal et sur la Rive-Sud : NIVEX apporte son équipement professionnel chez vous et repasse jusqu'à 18 pièces en 2 h, selon la taille, le type et la matière des vêtements, à la séance ou par abonnement.");
  assert.equal(v.transcript, presentationTranscript.fr.join(" "), "la transcription française, d'un bloc");
  /* Une seule phrase, et rien de non rempli. */
  assert.equal((flat(v.description).match(/\. |\.$/g) ?? []).length, 1);
  for (const x of [prod.fr, prod.en]) assert.doesNotMatch(JSON.stringify(x), /[{}]\w|\{n\}|\{duration\}|!/);
  /* L'anglais : son nom, sa description, la traduction affichée ; la langue entendue reste le français. */
  assert.equal(prod.en.name, presentationVideoText.en.name);
  assert.match(prod.en.description, /^In-home ironing in Montreal and on the South Shore: .* up to 18 pieces in 2 hours, depending on the size, type and fabric of the clothes/);
  assert.equal(prod.en.transcript, presentationTranscript.en.join(" "));
  assert.equal(prod.en.inLanguage, "fr-CA");
  assert.equal(prod.en["@id"], v["@id"], "la même vidéo, le même identifiant");
  assert.doesNotMatch(jsonLdHtml(v), /</, "aucun chevron brut dans le bloc");
});

test("la page de présentation : son titre, au plan du site avec sa vidéo, dans llms.txt", () => {
  assert.equal(seoFr.presentation.title, "NIVEX Repassage — La présentation en vidéo");
  assert.equal(seoEn.presentation.title, "NIVEX In-Home Ironing — Video introduction");
  const page = PUBLIC_PAGES.find((p) => p.path === "/presentation");
  assert.ok(page && page.video === true, "au plan du site, avec sa vidéo");
  assert.equal(PUBLIC_PAGES.filter((p) => p.video).length, 1, "la vidéo n'est déclarée que pour sa page");
  const avecVideo = planProduction.filter((x) => x.videos);
  assert.deepEqual(avecVideo.map((x) => x.url), ["https://www.nivexrepassage.ca/fr/presentation", "https://www.nivexrepassage.ca/en/presentation"]);
  const [vf, ve] = avecVideo.map((x) => x.videos[0]);
  assert.equal(vf.title, "NIVEX Repassage à domicile — présentation");
  assert.equal(ve.title, "NIVEX In-Home Ironing — introduction");
  assert.equal(vf.thumbnail_loc, "https://www.nivexrepassage.ca/images/nivex-presentation-apercu.jpg");
  assert.equal(vf.content_loc, "https://www.nivexrepassage.ca/videos/nivex-presentation.mp4");
  assert.equal(vf.duration, 71);
  assert.equal(vf.publication_date, "2026-11-02T00:00:00-05:00");
  assert.doesNotMatch(vf.description + ve.description, /[<>&]/, "rien que Next écrirait sans l'échapper");
  for (const make of [llmsText, llmsFullText]) {
    const txt = flat(avecEnvSync({ VERCEL_ENV: "production", NEXT_PUBLIC_SITE_URL: "https://nivexrepassage.ca" },
      () => make({ ...FALLBACK_SETTINGS, zonePolicy: P })));
    assert.ok(txt.includes("- [La présentation en vidéo](https://www.nivexrepassage.ca/fr/presentation)"), make.name);
    assert.ok(txt.includes("- [Video introduction](https://www.nivexrepassage.ca/en/presentation)"), make.name);
  }
});

test("le lien court /avis traverse le middleware, les autres adresses gardent leur langue", () => {
  const avis = middleware(new NextRequest("https://nivexrepassage.ca/avis"));
  assert.equal(avis.headers.get("location"), null, "envoyé vers /fr/avis, il tombait sur la page introuvable");
  assert.equal(avis.headers.get("x-middleware-next"), "1");
  const tarifs = middleware(new NextRequest("https://nivexrepassage.ca/tarifs"));
  assert.equal(new URL(tarifs.headers.get("location")).pathname, "/fr/tarifs");
  const deeper = middleware(new NextRequest("https://nivexrepassage.ca/avis/autre"));
  assert.equal(new URL(deeper.headers.get("location")).pathname, "/fr/avis/autre", "seule l'adresse exacte passe");
});

test("la racine : redirection permanente vers /fr, quelle que soit la langue du navigateur", () => {
  /* Le 25 novembre 2026, Bing tenait « / » pour un double de /fr : la
     redirection était temporaire (307) et suivait la langue. */
  const at = (r) => new URL(r.headers.get("location"), "https://www.nivexrepassage.ca").href;
  for (const lang of [null, "fr-CA,fr;q=0.9", "en-US,en;q=0.9"]) {
    const r = middleware(new NextRequest("https://www.nivexrepassage.ca/", lang ? { headers: { "accept-language": lang } } : undefined));
    assert.equal(r.status, 308, `Accept-Language : ${lang}`);
    assert.equal(at(r), "https://www.nivexrepassage.ca/fr");
  }
  /* Le reste de l'adresse suit : un lien marqué garde sa provenance. */
  assert.equal(at(middleware(new NextRequest("https://www.nivexrepassage.ca/?utm_source=facebook"))),
    "https://www.nivexrepassage.ca/fr?utm_source=facebook");
  /* Les autres adresses sans langue ne changent pas : temporaires, selon la langue. */
  const en = middleware(new NextRequest("https://www.nivexrepassage.ca/tarifs", { headers: { "accept-language": "en-US,en;q=0.9" } }));
  assert.equal(en.status, 307);
  assert.equal(new URL(at(en)).pathname, "/en/tarifs");
  for (const p of ["/fr", "/en", "/fr/tarifs"]) {
    assert.equal(middleware(new NextRequest(`https://www.nivexrepassage.ca${p}`)).headers.get("x-middleware-next"), "1", p);
  }
});

test("les nouveaux textes : aucun point d'exclamation, et le français a son anglais", () => {
  const textes = [fr.hero.onSite, en.hero.onSite, fr.faq.items[0].q, fr.faq.items[0].a, en.faq.items[0].q, en.faq.items[0].a,
    ...Object.values(fr.montreal).flatMap((v) => (Array.isArray(v) ? v.flatMap((x) => [x.q, x.a]) : [v])),
    ...Object.values(en.montreal).flatMap((v) => (Array.isArray(v) ? v.flatMap((x) => [x.q, x.a]) : [v]))];
  for (const t of textes) assert.doesNotMatch(t, /!/, t);
  assert.equal(flat(fr.faq.items[0].q), "Est-ce que vous ramassez les vêtements ?");
  assert.equal(seoFr.montreal.title, "NIVEX Repassage à domicile à Montréal");
});

test("le français garde ses espaces insécables : avant : ; ? et dans les guillemets", () => {
  /* Une espace ordinaire laisse le navigateur rejeter un « ? » seul en début
     de ligne, au téléphone surtout. Le dictionnaire les écrit en échappements. */
  const chaines = [];
  const lire = (v) => (typeof v === "string" ? chaines.push(v) : v && typeof v === "object" && Object.values(v).forEach(lire));
  lire(fr);
  lire(retiredFr);
  assert.deepEqual(chaines.filter((s) => / [:;?!»]|« /.test(s)), []);
  assert.ok(chaines.length > 300, "tout le dictionnaire est relu");
});

console.log("\nCe que la vitrine écrit depuis les réglages");

test("llms.txt, version courte : le service, les zones, les prix, le contact et les pages, dans les deux langues", () => {
  const txt = flat(llmsText({ ...FALLBACK_SETTINGS, zonePolicy: P }));
  for (const bit of [
    "# NIVEX Repassage à domicile",
    "> Collecte et livraison ou repassage à domicile à Montréal (Westmount, Outremont, L'Île-des-Sœurs, centre-ville) et sur la Rive-Sud (Saint-Lambert, Brossard, Longueuil).",
    /* La collecte et livraison, depuis les réglages de l'onglet Collectes. */
    "## Collecte et livraison\n\nNous ramassons, nous repassons, nous vous rapportons. Repassage professionnel, pliage sur carton et emballage. Prêts à ranger en 24 heures, ou en 3 à 4 jours ouvrables avec nettoyage.",
    /* Le nettoyage (29 décembre 2026) : son délai, ses taxes, sa page. */
    "## Nettoyage", "- Délai : 3 à 4 jours ouvrables. Express en 24 à 48 h : +20 %.", "- Prix avant taxes (TPS et TVQ en sus).", "/fr/nettoyage)",
    "## Cleaning", "- Prices before taxes (GST and QST extra).", "/en/cleaning)",
    "- Zone A : 8 $", "- Zone B : 20 $", "- Gratuites dès 100 $ de commande.", "/fr/collecte)",
    "## Pickup and delivery\n\nWe pick up, we press, we bring it back.", "- Free from $100 per order.",
    "## Zones desservies\n\nPartout à Montréal et sur la Rive-Sud. Plus loin, réservez en ligne et nous vous appelons.\n\n- Zone A : Sans frais de déplacement. Le centre de Montréal et la Rive-Sud proche.\n",
    "- Zone B : 15 $ pour une séance de moins de 3 h ; 10 $ pour une séance de 3 h ou plus. Le reste de l'île de Montréal, Laval et la Rive-Sud plus éloignée.\n",
    "- Zone C : 25 $ pour une séance de moins de 3 h ; 20 $ pour une séance de 3 h ou plus. Partout ailleurs au Canada. "
      + "Votre adresse est plus éloignée. Nous vous appellerons pour confirmer la séance et les détails du déplacement.",
    "- Essentiel : 100 $ / cycle, 1 visite de 2 h", "- Premium : 150 $ / cycle, 1 visite de 3 h", "- Premium Plus : 200 $ / cycle",
    "- VIP : 400 $ / cycle", "- Prestige : 600 $ / cycle", "- Essential: $100 / cycle, one 2-hour visit",
    "## Séance d'essai", "Pour un premier essai : la séance de 2 heures, 50 $ la première fois (110 $ ensuite).",
    "- Téléphone : +1 450 367 6231", "- Courriel : contact@nivexrepassage.ca",
    "/fr/tarifs)", "/fr/montreal)", "/fr/reserver)", "/fr/abonnement)", "/llms-full.txt)",
    "# NIVEX In-Home Ironing",
    "> Pickup and delivery or in-home ironing in Montreal (Westmount, Outremont, Nuns' Island, Downtown) and on the South Shore (Saint-Lambert, Brossard, Longueuil).",
    "Everywhere in Montreal and on the South Shore. Farther away, book online and we will call you.",
    "- Zone C: ", "Anywhere else in Canada.", "- VIP: $400 / cycle, four 2-hour visits", "## Trial session",
    "For a first try: a session of 2 hours, $50 the first time ($110 after that).", "- Phone: +1 450 367 6231", "/en/tarifs)",
    "- Horaire : 7 h – 22 h, du lundi au samedi", "- Hours: 7 am – 10 pm, Monday to Saturday",
  ]) assert.ok(txt.includes(bit), `« ${bit} » manquant`);
  /* Deux langues, l'horaire, la présentation en vidéo, la liste de quartiers
     et la collecte compris : moins de 6 Ko. */
  assert.ok(txt.length < 6000, `la version courte reste courte : ${txt.length}`);
  assert.doesNotMatch(txt, /###|\{|!|Découverte|velours|Corduroy|Aucuns frais de déplacement à Montréal|No travel fees in Montreal|hors zone|Votre secteur n'y est pas/);
  assert.doesNotMatch(txt, /Confort|Comfort|Exécutif|Executive|Grande Famille|Large Family/, "plus aucun ancien nom");
});

test("llms.txt et llms-full.txt donnent l'horaire de l'onglet Réglages, la ligne du bloc « Nous écrire »", () => {
  for (const make of [llmsText, llmsFullText]) {
    const txt = flat(make({ ...FALLBACK_SETTINGS, zonePolicy: P, hours: SOIRS }));
    assert.ok(txt.includes("- Horaire : 18 h – 22 h, du lundi au jeudi et le samedi ; 7 h – 22 h, vendredi et dimanche\n"), make.name);
    assert.ok(txt.endsWith("- Hours: 6 pm – 10 pm, Monday to Thursday and Saturday; 7 am – 10 pm, Friday and Sunday")
      || txt.includes("- Hours: 6 pm – 10 pm, Monday to Thursday and Saturday; 7 am – 10 pm, Friday and Sunday\n"), make.name);
    /* Aucun jour ouvert : aucune ligne, plutôt qu'un horaire vide. */
    const ferme = flat(make({ ...FALLBACK_SETTINGS, zonePolicy: P, hours: SOIRS.map((h) => ({ ...h, enabled: false })) }));
    assert.doesNotMatch(ferme, /Horaire :|Hours:/, make.name);
  }
});

test("llms-full.txt : les mêmes prix, zones et questions que les pages, dans les deux langues", () => {
  const txt = flat(llmsFullText({ ...FALLBACK_SETTINGS, zonePolicy: P }));
  for (const bit of [
    "# NIVEX — Repassage à domicile", "Abonnement VIP : 400 $ / cycle (au lieu de 440 $)",
    "Abonnement Essentiel : 100 $ / cycle (au lieu de 110 $)",
    "Pour un premier essai : la séance de 2 heures, 50 $ la première fois (110 $ ensuite).", "Première séance à 50 $ : Sur toute première réservation d'une séance de 2 heures ou plus, au lieu de 110 $.", "Une heure de plus, décidée sur place : 55 $.",
    "Nappe de réception : 12 $ – 18 $", "- Zone A : Sans frais de déplacement. Le centre de Montréal et la Rive-Sud proche. (Saint-Lambert,",
    "### Faut-il fournir la planche et le fer ?", "### Puis-je annuler ou déplacer mon rendez-vous ?",
    "### Venez-vous dans mon quartier ?\n\nPartout à Montréal et sur la Rive-Sud. Plus loin, réservez en ligne et nous vous appelons. Les frais",
    "## Frais de déplacement\n\nPartout à Montréal et sur la Rive-Sud.",
    "- Zone B : 15 $ pour une séance de moins de 3 h ; 10 $ pour une séance de 3 h ou plus.",
    "### Abonnements en Zone C, par cycle", "- VIP : 400 $ + 100 $ de déplacement, soit 4 visites × 25 $",
    "### Abonnements en Zone B, par cycle", "- VIP : 400 $ + 60 $ de déplacement, soit 4 visites × 15 $",
    "- Essentiel : 100 $ + 15 $ de déplacement, soit 1 visite × 15 $",
    "- Premium : 150 $ + 10 $ de déplacement, soit 1 visite × 10 $",
    "# NIVEX — In-home ironing", "VIP subscription: $400 / cycle (instead of $440)",
    "For a first try: a session of 2 hours, $50 the first time ($110 after that).", "### Can I cancel or reschedule?",
    "### Do you come to my neighbourhood?\n\nEverywhere in Montreal and on the South Shore.",
    "### Subscriptions in Zone C, per cycle", "### Subscriptions in Zone B, per cycle", "- VIP: $400 + $60 travel, i.e. 4 visits × $15",
  ]) assert.ok(txt.includes(bit), `« ${bit} » manquant`);
  /* Par langue : sept questions, une zone payante, et la collecte (abonnements, prix, refus, conditions). */
  assert.equal((txt.match(/^### /gm) ?? []).length, 42, "sept questions, deux zones payantes, quatre rubriques de collecte et les huit familles du nettoyage, par langue");
  for (const bit of ["## Nettoyage", "### Hauts", "- Chemise : 6,95 $ + taxes", "- Manteau d'hiver : 62,95 $ + taxes", "- Imperméabilisation : 10 $ + taxes",
    "## Cleaning", "### Tops", "- Shirt: $6.95 + taxes"]) assert.ok(txt.includes(bit), `« ${bit} » manquant`);
  for (const bit of ["### Abonnements collecte", "- Collecte 20 : 100 $ par mois, 20 chemises par mois, un passage par semaine",
    "- Collecte Maison : 260 $ par mois, 40 chemises par mois et 4 parures de draps", "Collecte et livraison comprises en zone",
    "### Pickup subscriptions", "- Pickup 10: $50 per month, 10 shirts per month, one pickup every two weeks"]) {
    assert.ok(txt.includes(bit), `« ${bit} » manquant`);
  }
  for (const bit of ["### Les prix\n\nÀ la pièce, sans taxe.", "- Chemise : 4 $\n", "### Ce que nous ne prenons pas",
    "- En cas de perte ou de dommage causé par notre faute, nous vous indemnisons entièrement.", "### Terms"]) {
    assert.ok(txt.includes(bit), `« ${bit} » manquant`);
  }
  assert.doesNotMatch(txt, /réduits de|reduced by|Aucuns frais de déplacement à Montréal|hors zone/);
  assert.doesNotMatch(txt, /lavage : \+|washing: \+/, "un seul prix pour une chemise nettoyée : celui de la grille (29 décembre 2026)");
  assert.doesNotMatch(txt, /\{|!|Découverte|Grand Foyer|Douce Nuit|Prolongation|velours|Corduroy/);
  assert.doesNotMatch(txt, /Confort|Comfort|Exécutif|Executive|Grande Famille|Large Family/, "plus aucun ancien nom");
});

test("les conditions ne nomment l'offre, pour l'écarter des abonnements, que si elle existe", () => {
  const abonnements = (s) => fr.legal.terms.sections.find((x) => x.title === "Les abonnements").body
    .map((p) => fill(p, legalValues("fr", s)).map((x) => (typeof x === "string" ? x : "·")).join("")).join(" ");
  assert.match(abonnements(FALLBACK_SETTINGS), /ne s'applique pas aux abonnements/);
  assert.doesNotMatch(abonnements({ ...FALLBACK_SETTINGS, firstHourFree: false }), /première séance/);
});

test("les documents légaux : aucune accolade ne reste, en français comme en anglais", () => {
  const reglages = [FALLBACK_SETTINGS, { ...FALLBACK_SETTINGS, firstHourFree: false, minMinutes: 180 }];
  for (const [locale, d] of [["fr", fr], ["en", en]]) {
    for (const s of reglages) {
      const v = legalValues(locale, s);
      for (const doc of [d.legal.privacy, d.legal.terms]) {
        for (const section of legalSections(doc, s)) {
          for (const p of [...section.body, ...(section.list ?? [])]) {
            const texte = fill(p, v).map((x) => (typeof x === "string" ? x : "·")).join("");
            assert.doesNotMatch(texte, /[{}]/, `${locale} : ${texte.slice(0, 90)}`);
          }
        }
      }
    }
  }
});

test("le prix des conditions suit la durée minimale réglée", () => {
  const article = (d) => d.legal.terms.sections.flatMap((x) => x.body).find((p) => p.includes("{entry}"));
  const prix = (s, d = fr, locale = "fr") => flat(fill(article(d), legalValues(locale, s)).join(""));
  assert.match(prix(FALLBACK_SETTINGS), /au minimum 2 heures et se facture 110 \$\./);
  assert.match(prix(FALLBACK_SETTINGS), /tranche de 30 min, au même taux de 55 \$ l'heure/, "la demi-heure de plus : 27,50 $");
  assert.match(prix({ ...FALLBACK_SETTINGS, minMinutes: 180 }), /au minimum 3 heures et se facture 165 \$\./);
  assert.match(prix(FALLBACK_SETTINGS, en, "en"), /2 hours at the least and is billed \$110\./);
});

test("la section du prix de la première séance disparaît avec l'offre", () => {
  const sans = { ...FALLBACK_SETTINGS, firstHourFree: false };
  const titres = (doc, s) => legalSections(doc, s).map((x) => x.title);
  assert.ok(titres(fr.legal.terms, FALLBACK_SETTINGS).includes("Le prix de la première séance"));
  assert.ok(!titres(fr.legal.terms, sans).includes("Le prix de la première séance"));
  assert.equal(titres(fr.legal.terms, sans).length, fr.legal.terms.sections.length - 1);
  assert.equal(titres(en.legal.terms, sans).length, titres(fr.legal.terms, sans).length, "l'anglais suit le français");
  assert.equal(titres(fr.legal.privacy, sans).length, fr.legal.privacy.sections.length, "la confidentialité n'en dépend pas");
});

test("la dernière carte des prestations nomme les régions desservies", () => {
  assert.deepEqual(servedRegions(P, fr.services.regions), ["Rive-Sud", "Montréal"]);
  const p = clone(P);
  for (const s of p.sectors) if (isMontrealSector(s)) s.enabled = false;
  assert.deepEqual(servedRegions(p, fr.services.regions), ["Rive-Sud"], "sans quartier de l'île, Montréal se tait");
  assert.deepEqual(servedRegions(P, en.services.regions), ["South Shore", "Montreal"]);
});

test("l'horaire du bloc Contact garde ses heures, et la semaine commence le lundi", () => {
  const ligne = (hours, locale = "fr", d = fr) => flat(openingLine(d, { ...FALLBACK_SETTINGS, hours }, locale));
  const H = FALLBACK_SETTINGS.hours;
  assert.equal(ligne(H), "7 h – 22 h, du lundi au samedi");
  assert.equal(ligne(H, "en", en), "7 am – 10 pm, Monday to Saturday");
  const samediCourt = H.map((h) => (h.day === 6 ? { ...h, open: "09:00", close: "17:00" } : h));
  assert.equal(ligne(samediCourt), "7 h – 22 h, du lundi au vendredi ; 9 h – 17 h, samedi");
  assert.equal(ligne(samediCourt, "en", en), "7 am – 10 pm, Monday to Friday; 9 am – 5 pm, Saturday");
  assert.equal(ligne(H.map((h) => ({ ...h, enabled: h.day !== 1 }))), "7 h – 22 h, du mardi au dimanche");
  assert.equal(ligne(H.map((h) => ({ ...h, enabled: [5, 6, 0].includes(h.day) }))), "7 h – 22 h, du vendredi au dimanche");
  assert.equal(ligne(H.map((h) => ({ ...h, enabled: [1, 3, 5].includes(h.day) }))), "7 h – 22 h, lundi, mercredi et vendredi");
  assert.equal(ligne(H.map((h) => ({ ...h, enabled: false }))), "");
});

test("l'horaire du 2 novembre 2026, mot pour mot : « et le samedi », « vendredi et dimanche »", () => {
  const ligne = (hours, locale = "fr", d = fr) => openingLine(d, { ...FALLBACK_SETTINGS, hours }, locale);
  assert.equal(flat(ligne(SOIRS)), "18 h – 22 h, du lundi au jeudi et le samedi ; 7 h – 22 h, vendredi et dimanche");
  assert.equal(flat(ligne(SOIRS, "en", en)), "6 pm – 10 pm, Monday to Thursday and Saturday; 7 am – 10 pm, Friday and Sunday");
  /* Le bloc « Nous écrire » y met le point final. */
  assert.equal(flat(fr.contact.hoursValue.replace("{hours}", ligne(SOIRS))),
    "18 h – 22 h, du lundi au jeudi et le samedi ; 7 h – 22 h, vendredi et dimanche.");
  assert.equal(flat(en.contact.hoursValue.replace("{hours}", ligne(SOIRS, "en", en))),
    "6 pm – 10 pm, Monday to Thursday and Saturday; 7 am – 10 pm, Friday and Sunday.");
  /* L'heure ne se sépare jamais de son unité au bout d'une ligne. */
  assert.ok(ligne(SOIRS).startsWith("18\u00a0h – 22\u00a0h"));
  assert.ok(ligne(SOIRS, "en", en).startsWith("6\u00a0pm – 10\u00a0pm"));
  /* Deux suites, un jour seul, deux jours qui se suivent. */
  const ouverts = (days) => SOIRS.map((h) => ({ ...h, open: "18:00", close: "22:00", enabled: days.includes(h.day) }));
  assert.equal(flat(ligne(ouverts([1, 2, 3, 5, 0]))), "18 h – 22 h, du lundi au mercredi, le vendredi et le dimanche");
  assert.equal(flat(ligne(ouverts([1, 2, 3, 5, 0]), "en", en)), "6 pm – 10 pm, Monday to Wednesday, Friday and Sunday");
  assert.equal(flat(ligne(ouverts([6, 0]))), "18 h – 22 h, samedi et dimanche");
  assert.equal(flat(ligne(ouverts([6]))), "18 h – 22 h, samedi");
  assert.equal(flat(ligne([{ day: 2, enabled: true, open: "09:30", close: "12:00" }], "en", en)), "9:30 am – 12 pm, Tuesday");
  assert.equal(flat(ligne([{ day: 2, enabled: true, open: "09:30", close: "12:00" }])), "9 h 30 – 12 h, mardi");
});

/* Le 25 novembre 2026 : le samedi passe à 7 h – 22 h à partir du samedi
   5 décembre ; les samedis d'ici là restent à 18 h – 22 h (lib/hours.ts). */
const SAMEDI = { from: "2026-12-05", days: [{ day: 6, enabled: true, open: "07:00", close: "22:00" }] };

test("le samedi à 7 h dès le 5 décembre 2026 : la ligne l'annonce avec sa date, puis sans", () => {
  const s = { ...FALLBACK_SETTINGS, hours: SOIRS, hoursChange: SAMEDI };
  const avant = new Date("2026-11-25T15:00:00Z");
  assert.equal(flat(openingLine(fr, s, "fr", avant)),
    "18 h – 22 h, du lundi au jeudi ; 7 h – 22 h, du vendredi au dimanche (le samedi à partir du 5 décembre)");
  assert.equal(flat(openingLine(en, s, "en", avant)),
    "6 pm – 10 pm, Monday to Thursday; 7 am – 10 pm, Friday to Sunday (Saturdays from December 5)");
  assert.equal(flat(fr.contact.hoursValue.replace("{hours}", openingLine(fr, s, "fr", avant))),
    "18 h – 22 h, du lundi au jeudi ; 7 h – 22 h, du vendredi au dimanche (le samedi à partir du 5 décembre).");
  /* Le jour venu, à minuit et demi à Montréal, la date se tait. La veille au
     soir, le serveur est déjà le 5 en UTC : elle se lit à Montréal. */
  assert.equal(flat(openingLine(fr, s, "fr", new Date("2026-12-05T05:30:00Z"))),
    "18 h – 22 h, du lundi au jeudi ; 7 h – 22 h, du vendredi au dimanche");
  assert.match(flat(openingLine(fr, s, "fr", new Date("2026-12-05T03:00:00Z"))), /à partir du 5 décembre\)$/);
  /* Sans changement, la ligne d'avant, mot pour mot. */
  assert.equal(flat(openingLine(fr, { ...s, hoursChange: null }, "fr", avant)),
    "18 h – 22 h, du lundi au jeudi et le samedi ; 7 h – 22 h, vendredi et dimanche");
  /* Le pied de page et la fiche lisent l'horaire annoncé ; une base muette, rien. */
  assert.deepEqual(adminHours(s).find((h) => h.day === 6), SAMEDI.days[0]);
  assert.equal(adminHours(UNREAD_SETTINGS), null);
});

test("la fiche de la maison date le changement du samedi : jusqu'au 4 décembre, puis dès le 5", () => {
  const s = { ...FALLBACK_SETTINGS, hours: SOIRS, hoursChange: SAMEDI };
  const specs = (now) => localBusinessJsonLd(fr, s, "fr", now).openingHoursSpecification.map((h) =>
    `${h.dayOfWeek.replace("https://schema.org/", "")} ${h.opens}–${h.closes}${h.validFrom ? ` dès ${h.validFrom}` : ""}${h.validThrough ? ` jusqu'au ${h.validThrough}` : ""}`);
  assert.deepEqual(specs(new Date("2026-11-25T15:00:00Z")), [
    "Monday 18:00–22:00", "Tuesday 18:00–22:00", "Wednesday 18:00–22:00", "Thursday 18:00–22:00", "Friday 07:00–22:00",
    "Saturday 18:00–22:00 jusqu'au 2026-12-04", "Saturday 07:00–22:00 dès 2026-12-05", "Sunday 07:00–22:00",
  ]);
  assert.deepEqual(specs(new Date("2026-12-05T15:00:00Z")), [
    "Monday 18:00–22:00", "Tuesday 18:00–22:00", "Wednesday 18:00–22:00", "Thursday 18:00–22:00", "Friday 07:00–22:00",
    "Saturday 07:00–22:00", "Sunday 07:00–22:00",
  ]);
});

test("/llms.txt annonce le nouvel horaire, avec sa date tant qu'elle est à venir ; l'empreinte des pages le suit", () => {
  const avec = (from) => flat(llmsText({ ...FALLBACK_SETTINGS, hours: SOIRS, hoursChange: { ...SAMEDI, from } }));
  assert.ok(avec("2099-12-05").includes("- Horaire : 18 h – 22 h, du lundi au jeudi ; 7 h – 22 h, du vendredi au dimanche (le samedi à partir du 5 décembre)\n"));
  assert.ok(avec("2020-12-05").includes("- Horaire : 18 h – 22 h, du lundi au jeudi ; 7 h – 22 h, du vendredi au dimanche\n"));
  const sans = { ...FALLBACK_SETTINGS, hours: SOIRS };
  assert.equal(publicFingerprint({ ...sans, hoursChange: null }), publicFingerprint(sans), "sans changement, l'empreinte d'avant");
  assert.notEqual(publicFingerprint({ ...sans, hoursChange: SAMEDI }), publicFingerprint(sans));
});

test("le pied de page et la fiche de la maison lisent l'horaire de l'onglet Réglages, ou rien", () => {
  /* Le pied de page : du lundi au dimanche, le samedi entre le vendredi et le dimanche. */
  assert.deepEqual(openDays(SOIRS).map((h) => `${fr.daysShort[h.day]} ${h.open} – ${h.close}`), [
    "Lun 18:00 – 22:00", "Mar 18:00 – 22:00", "Mer 18:00 – 22:00", "Jeu 18:00 – 22:00",
    "Ven 07:00 – 22:00", "Sam 18:00 – 22:00", "Dim 07:00 – 22:00",
  ]);
  assert.deepEqual(openDays(SOIRS).map((h) => en.daysShort[h.day]), ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]);
  /* La fiche de la maison, dans le même ordre. */
  const reglages = { ...FALLBACK_SETTINGS, hours: SOIRS };
  assert.equal(adminHours(reglages), SOIRS);
  assert.deepEqual(localBusinessJsonLd(fr, reglages, "fr").openingHoursSpecification
    .map((h) => [h["@type"], h.dayOfWeek.replace("https://schema.org/", ""), h.opens, h.closes]), [
    ["OpeningHoursSpecification", "Monday", "18:00", "22:00"], ["OpeningHoursSpecification", "Tuesday", "18:00", "22:00"],
    ["OpeningHoursSpecification", "Wednesday", "18:00", "22:00"], ["OpeningHoursSpecification", "Thursday", "18:00", "22:00"],
    ["OpeningHoursSpecification", "Friday", "07:00", "22:00"], ["OpeningHoursSpecification", "Saturday", "18:00", "22:00"],
    ["OpeningHoursSpecification", "Sunday", "07:00", "22:00"],
  ]);
  /* Une base muette : ni l'horaire du code dans le pied de page, ni dans la fiche. */
  assert.equal(adminHours(UNREAD_SETTINGS), null);
  assert.equal("openingHoursSpecification" in localBusinessJsonLd(fr, UNREAD_SETTINGS, "fr"), false);
  assert.equal("openingHoursSpecification" in localBusinessJsonLd(en, UNREAD_SETTINGS, "en"), false);
  /* Le reste de la fiche ne change pas pour autant. */
  assert.equal(localBusinessJsonLd(fr, UNREAD_SETTINGS, "fr").name, BUSINESS_NAME);
});

console.log("\nL'historique");

test("chaque changement s'écrit en une ligne lisible", () => {
  const p = clone(TROIS);
  p.zones.find((z) => z.key === "b").shortFeeCents = 2000;
  p.zones.find((z) => z.key === "c").thresholdMinutes = 240;
  p.sectors.find((s) => s.key === "verdun").zoneKey = "c";
  p.sectors.find((s) => s.key === "chambly").prefixes.push("J3M");
  p.sectors.find((s) => s.key === "outremont").enabled = false;
  p.sectors = p.sectors.filter((s) => s.key !== "candiac");
  p.sectors.push({ key: "laval", nameFr: "Laval", nameEn: "Laval", prefixes: ["H7A"], zoneKey: "c", enabled: true });
  const l = describeChanges(TROIS, p);
  assert.ok(l.includes("Zone « Zone B » : frais sous le seuil 15 $ → 20 $."));
  assert.ok(l.includes("Zone « Zone C » : seuil 3 h → 4 h."));
  assert.ok(l.includes("Secteur « Verdun » : Zone B → Zone C."));
  assert.ok(l.includes("Secteur « Chambly » : J3M ajouté."));
  assert.ok(l.includes("Secteur « Outremont » désactivé."));
  assert.ok(l.includes("Secteur « Candiac » supprimé."));
  assert.ok(l.includes("Secteur « Laval » ajouté en Zone C (H7A)."));
  assert.ok(!l.includes("Ordre des secteurs modifié."), "un ajout ou un changement de zone n'est pas un réordonnancement");
});

test("monter un secteur se note comme un changement d'ordre, et rien d'autre", () => {
  const p = clone(P);
  [p.sectors[0], p.sectors[1]] = [p.sectors[1], p.sectors[0]];
  assert.deepEqual(describeChanges(P, p), ["Ordre des secteurs modifié."]);
});

test("rien de changé, rien de noté", () => {
  assert.deepEqual(describeChanges(P, clone(P)), []);
});

console.log("\nDeux zones au lieu de trois (23 octobre 2026)");

test("la migration donne exactement la grille du code : zone A réunie et sans frais, Saint-Jean en zone B", () => {
  /* Les deux migrations, dans l'ordre de bootstrap() : les zones du
     23 octobre, puis les quartiers du 13 novembre. */
  const apres = addAreaSectors(mergeZonesAB(clone(TROIS)));
  assert.deepEqual(apres, AVANT_DEC, "même zones, mêmes secteurs, même ordre");
  /* Puis les trois zones du 30 décembre : la grille du code, à l'ordre du tableau près. */
  const abc = threeZones2026(apres);
  assert.deepEqual(abc.zones, P.zones);
  const parCle = (q) => Object.fromEntries(q.sectors.map((x) => [x.key, x]));
  assert.deepEqual(parCle(abc), parCle(P));
  assert.deepEqual(apres.zones.map((z) => [z.key, z.shortFeeCents, z.longFeeCents, z.thresholdMinutes]),
    [["a", 0, 0, 180], ["b", 1500, 1000, 180]]);
  assert.deepEqual(policyProblems(apres), [], "aucun préfixe dans deux zones");
});

test("la migration note chaque secteur déplacé, et la zone C supprimée", () => {
  const l = describeChanges(TROIS, mergeZonesAB(clone(TROIS)));
  assert.equal(l.length, 12);
  assert.ok(l.includes("Zone « Zone C » supprimée."));
  assert.ok(l.includes("Secteur « Verdun » : Zone B → Zone A."));
  assert.ok(l.includes("Secteur « La Prairie » : Zone B → Zone A."));
  assert.ok(l.includes("Secteur « Saint-Jean-sur-Richelieu » : Zone C → Zone B."));
  assert.ok(!l.includes("Ordre des secteurs modifié."));
});

test("la migration ne repasse pas, et ne touche à rien d'autre qu'aux trois zones", () => {
  assert.equal(mergeZonesAB(AVANT_DEC), null, "sans zone C, rien à faire");
  assert.equal(mergeZonesAB(P), null, "la zone C du 30 décembre, qui reçoit tout le Canada, n'est pas l'ancienne");
  assert.equal(mergeZonesAB(mergeZonesAB(clone(TROIS))), null, "un second passage ne fait rien");
  for (const rien of [null, undefined, 42, "x", {}, { version: 1, zones: [], sectors: [] }, { version: 2, zones: "a", sectors: [] }]) {
    assert.equal(mergeZonesAB(rien), null, JSON.stringify(rien));
  }
  /* Ce que l'artisan a réglé reste : les noms, un secteur inactif, une zone
     de plus, l'ordre de chaque groupe. */
  const p = clone(TROIS);
  p.zones[0].nameFr = "Rive-Sud et Montréal";
  p.sectors.find((s) => s.key === "westmount").enabled = false;
  p.zones.push({ key: "d", nameFr: "Laval", nameEn: "Laval", shortFeeCents: 3000, longFeeCents: 2500, thresholdMinutes: 180 });
  p.sectors.push({ key: "laval", nameFr: "Laval", nameEn: "Laval", prefixes: ["H7A"], zoneKey: "d", enabled: true });
  const q = mergeZonesAB(p);
  assert.equal(q.zones[0].nameFr, "Rive-Sud et Montréal");
  assert.equal(q.sectors.find((s) => s.key === "westmount").enabled, false);
  assert.equal(q.sectors.find((s) => s.key === "westmount").zoneKey, "a");
  assert.deepEqual(q.zones.find((z) => z.key === "d"), p.zones.find((z) => z.key === "d"));
  assert.equal(q.sectors.find((s) => s.key === "laval").zoneKey, "d");
  /* Des frais de l'ancienne zone B changés à la main ne survivent pas : la
     nouvelle zone B prend ceux qui ont été décidés. */
  const r = clone(TROIS);
  r.zones[1].shortFeeCents = 2000;
  r.zones[0].longFeeCents = 500;
  const s = mergeZonesAB(r);
  assert.deepEqual([s.zones[0].shortFeeCents, s.zones[0].longFeeCents], [0, 0]);
  assert.deepEqual([s.zones[1].shortFeeCents, s.zones[1].longFeeCents], [1500, 1000]);
});

test("les zones payantes : la zone B et ses secteurs, puis la zone C, qui n'en a pas", () => {
  const z = feeZones(P);
  assert.deepEqual(z.map((x) => [x.zone.key, x.sectors.length]), [["b", 11], ["c", 0]]);
  assert.equal(z[0].sectors[0].nameFr, "Saint-Jean-sur-Richelieu");
  assert.equal(zoneFeeCents(z[0].zone, 120), 1500);
  assert.equal(zoneFeeCents(z[0].zone, 180), 1000);
  assert.equal(zoneFeeCents(z[1].zone, 120), 2500);
  assert.equal(zoneFeeCents(z[1].zone, 180), 2000);
  const p = clone(AVANT_DEC);
  p.sectors.find((s) => s.key === "saint-jean").enabled = false;
  assert.deepEqual(feeZones(p), [], "une zone sans secteur actif ni repli ne se détaille pas");
});

test("le coût d'un cycle en zone B : chaque visite paie les frais de sa durée", () => {
  const zoneB = P.zones.find((z) => z.key === "b");
  const money = (c) => `${Math.round(c / 100)} $`;
  const lignes = cycleTravel(zoneB, FALLBACK_SETTINGS).map((c) => flat(cycleTravelText(c, fr, "fr", money)));
  assert.deepEqual(lignes, [
    "Essentiel : 100 $ + 15 $ de déplacement, soit 1 visite × 15 $",
    "Premium : 150 $ + 10 $ de déplacement, soit 1 visite × 10 $",
    "Premium Plus : 200 $ + 30 $ de déplacement, soit 2 visites × 15 $",
    "VIP : 400 $ + 60 $ de déplacement, soit 4 visites × 15 $",
    "Prestige : 600 $ + 40 $ de déplacement, soit 4 visites × 10 $",
  ]);
  const usd = (c) => `$${Math.round(c / 100)}`;
  assert.equal(flat(cycleTravelText(cycleTravel(zoneB, FALLBACK_SETTINGS)[3], en, "en", usd)),
    "VIP: $400 + $60 travel, i.e. 4 visits × $15");
  const gratuite = cycleTravel(P.zones.find((z) => z.key === "a"), FALLBACK_SETTINGS)[0];
  assert.equal(flat(cycleTravelText(gratuite, fr, "fr", money)), "Essentiel : 100 $, sans frais de déplacement");
});

console.log("\nDans les courriels");

const base = {
  ref: "NVX-123456", locale: "fr", clientName: "Claire Dubois",
  clientEmail: "claire@example.com", clientPhone: "450 555-0199",
  address: "12 rue Principale", city: "Montréal", postalCode: "H3E 1A1",
  notes: null, items: [{ label: "Chemises", qty: 12 }],
  startsAt: new Date("2026-11-04T18:00:00Z"), durationMinutes: 180,
  estimateCents: 10000, currency: "CAD", firstHourFree: true,
  timezone: "America/Toronto", manageUrl: "https://x/fr/reservation/t",
  siteUrl: "https://nivexrepassage.ca", businessPhone: "+1 450 367 6231",
  businessEmail: "nivexrepassage@gmail.com",
};
const avec = { ...base, travelFeeCents: 1000, travelZone: "Zone B" };

test("le client voit la zone, la ligne et le total", () => {
  const mail = clientConfirmation(avec);
  const txt = flat(mail.text);
  assert.match(txt, /Frais de déplacement \(Zone B\): 10 \$/);
  assert.match(txt, /Total estimé: 110 \$/);
  assert.match(flat(mail.html), /ne les couvre pas/, "la note doit expliquer l'exclusion");
});

test("l'artisan voit la même chose", () => {
  const mail = ownerNotification(avec);
  assert.match(flat(mail.text), /Frais de déplacement \(Zone B\): 10 \$/);
  assert.match(flat(mail.text), /Total estimé: 110 \$/);
});

test("sans frais, aucune ligne ni total ne s'affichent", () => {
  for (const mail of [clientConfirmation(base), ownerNotification(base)]) {
    assert.doesNotMatch(flat(mail.text), /Frais de déplacement/, "un 0 $ n'apprend rien");
    assert.doesNotMatch(flat(mail.text), /Total estimé/);
  }
});

test("le courriel anglais se lit en anglais", () => {
  const mail = clientConfirmation({ ...avec, locale: "en" });
  assert.match(flat(mail.text), /Travel fee \(Zone B\): \$10/);
  assert.match(flat(mail.text), /Estimated total: \$110/);
});

console.log("\nLes quartiers de l'artisan (13 novembre 2026)");

/* Les codes de sa liste, dans son ordre. */
const CODES_ARTISAN = [
  "H2Z", "H3A", "H3B", "H3G", "H3H", "H2Y", "H3C", "H3E", "H3Y", "H3Z", "H2V", "H3P", "H3R", "H4G", "H4H",
  "J4G", "J4H", "J4J", "J4K", "J4L", "J4M", "J4N", "J4P", "J4R", "J4S", "J4W", "J4X", "J4Y", "J4Z",
];

/* Une grille comme celle de la production, relevée le 13 novembre 2026 sur
   /llms.txt et /api/zone, à l'ordre près : ses noms (« Vieux Longueuil »),
   ses zones (Sainte-Julie en zone B, Carignan à part), et ce qu'elle
   accepte — tout sauf H3P et H3R parmi les codes de la liste. */
const PROD = (() => {
  const p = clone(AVANT_DEC);
  p.sectors = p.sectors.filter((s) => !["griffintown", "ville-mont-royal"].includes(s.key));
  p.sectors.find((s) => s.key === "vieux-longueuil").nameFr = "Vieux Longueuil";
  p.sectors.find((s) => s.key === "sainte-julie").zoneKey = "b";
  p.sectors.splice(13, 0, { key: "p-carignan", nameFr: "Carignan", nameEn: "Carignan", prefixes: ["J3L"], zoneKey: "a", enabled: true });
  return p;
})();

test("onze quartiers, dans l'ordre et avec les mots de l'artisan, et ses vingt-neuf codes, ni plus ni moins", () => {
  assert.deepEqual(AREAS.map((a) => a.fr), [
    "centre-ville", "Vieux-Montréal", "Griffintown", "L'Île-des-Sœurs", "Westmount", "Outremont", "Ville de Mont-Royal", "Verdun",
    "Saint-Lambert", "Brossard", "Longueuil (dont le Vieux-Longueuil)",
  ]);
  assert.deepEqual(AREAS.map((a) => a.en), [
    "Downtown", "Old Montreal", "Griffintown", "Nuns' Island", "Westmount", "Outremont", "Town of Mount Royal", "Verdun",
    "Saint-Lambert", "Brossard", "Longueuil (including Old Longueuil)",
  ]);
  assert.deepEqual(AREAS.map((a) => a.region), [...Array(8).fill("montreal"), ...Array(3).fill("south")], "Montréal, puis la Rive-Sud");
  const codes = AREAS.flatMap((a) => a.prefixes);
  assert.deepEqual([...codes].sort(), [...CODES_ARTISAN].sort());
  assert.equal(new Set(codes).size, codes.length, "un code, un quartier");
  assert.equal(new Set(AREAS.map((a) => a.key)).size, AREAS.length);
  for (const a of AREAS) assert.equal(isMontrealSector({ prefixes: a.prefixes }), a.region === "montreal", a.fr);
  assert.equal(areaLabel(AREAS[0], "fr"), "Centre-ville", "seul sur sa ligne, le nom prend sa majuscule");
  assert.equal(areaLabel(AREAS[0], "en"), "Downtown");
});

test("la grille du code accepte les vingt-neuf codes, en zone A, sans frais", () => {
  for (const c of CODES_ARTISAN) {
    const v = evaluateZone(`${c} 1A1`, COURT, P);
    assert.equal(v.zoneKey, "a", c);
    assert.equal(v.feeCents, 0, c);
  }
  assert.deepEqual(servedAreas(P).map((g) => [g.region, g.areas.length]), [["montreal", 8], ["south", 3]]);
});

test("un quartier ne paraît que si la réservation accepte chacun de ses codes", () => {
  /* La production d'avant la migration refuse H3P et H3R : Ville de Mont-Royal manque, le reste paraît. */
  for (const c of CODES_ARTISAN) {
    assert.equal(bookable(evaluateZone(`${c} 1A1`, COURT, PROD)), !["H3P", "H3R"].includes(c), c);
  }
  assert.deepEqual(servedAreas(PROD).flatMap((g) => g.areas.map((a) => a.key)),
    AREAS.map((a) => a.key).filter((k) => k !== "mont-royal"));
  assert.ok(!flat(areasSentence(PROD, "fr", retiredFr.areas)).includes("Mont-Royal"));
  /* Un seul code refusé suffit : le centre-ville sans H2Z ne s'annonce plus. */
  const p = clone(P);
  const cv = p.sectors.find((s) => s.key === "centre-ville");
  cv.prefixes = cv.prefixes.filter((x) => x !== "H2Z");
  assert.ok(!servedAreas(p)[0].areas.some((a) => a.key === "centre-ville"));
  assert.equal(areaBookable(AREAS.find((a) => a.key === "vieux-montreal"), p), true);
  /* Une région sans quartier disparaît ; sans aucun, la phrase est vide. */
  const q = clone(P);
  for (const s of q.sectors) if (!isMontrealSector(s)) s.enabled = false;
  assert.deepEqual(servedAreas(q).map((g) => g.region), ["montreal"]);
  assert.match(flat(areasSentence(q, "fr", retiredFr.areas)), /^À Montréal : centre-ville, .* et Verdun\.$/);
  assert.match(areasSentence(q, "en", retiredEn.areas), /^In Montreal: Downtown, .* and Verdun\.$/);
  const r = clone(P);
  for (const s of r.sectors) if (s.key !== "saint-jean") s.enabled = false;
  assert.equal(areasSentence(r, "fr", retiredFr.areas), "");
  assert.deepEqual(servedAreas(r), []);
});

test("la migration des quartiers : Ville de Mont-Royal entre, Griffintown est nommé, rien d'autre ne bouge", () => {
  const apres = addAreaSectors(clone(PROD));
  assert.ok(apres);
  assert.deepEqual(policyProblems(apres), []);
  /* Les deux à la suite, actifs, en zone A ; le reste tel quel, Sainte-Julie et Saint-Jean comprises. */
  assert.deepEqual(apres.sectors.slice(0, PROD.sectors.length), PROD.sectors);
  assert.deepEqual(apres.sectors.slice(PROD.sectors.length).map((s) => [s.key, s.nameFr, s.nameEn, s.zoneKey, s.prefixes.join(" "), s.enabled]), [
    ["griffintown", "Griffintown", "Griffintown", "a", "H3C", true],
    ["ville-mont-royal", "Ville de Mont-Royal", "Town of Mount Royal", "a", "H3P H3R", true],
  ]);
  assert.deepEqual(apres.zones, PROD.zones, "aucun tarif touché");
  for (const c of CODES_ARTISAN) assert.equal(evaluateZone(`${c} 1A1`, COURT, apres).feeCents, 0, c);
  assert.equal(evaluateZone("J3E 1A1", COURT, apres).feeCents, 1500, "Sainte-Julie garde ses frais");
  assert.equal(evaluateZone("J2W 1A1", LONG, apres).feeCents, 1000, "Saint-Jean aussi");
  assert.equal(montrealTravelFree(apres), true);
  assert.deepEqual(activePrefixes(apres).filter((x) => !activePrefixes(PROD).includes(x)), ["H3P", "H3R"], "deux codes de plus, aucun de moins");
  assert.deepEqual(servedAreas(apres).flatMap((g) => g.areas.map((a) => a.key)), AREAS.map((a) => a.key));
  /* L'historique de l'onglet le dit en deux lignes. */
  assert.deepEqual(describeChanges(PROD, apres), [
    "Secteur « Griffintown » ajouté en Zone A (H3C).",
    "Secteur « Ville de Mont-Royal » ajouté en Zone A (H3P, H3R).",
  ]);
  /* Un second passage n'a rien à ajouter. */
  assert.equal(addAreaSectors(apres), null);
  assert.equal(addAreaSectors(clone(P)), null, "la grille du code les porte déjà");
});

test("la migration des quartiers laisse sa grille à l'artisan", () => {
  /* Un secteur, même désactivé, qui porte déjà H3P : Ville de Mont-Royal n'entre pas. */
  const a = clone(PROD);
  a.sectors.push({ key: "p-tmr", nameFr: "Mont-Royal", nameEn: "Mount Royal", prefixes: ["H3P"], zoneKey: "a", enabled: false });
  assert.deepEqual(addAreaSectors(a).sectors.slice(a.sectors.length).map((s) => s.key), ["griffintown"]);
  /* H3C porté seulement par un secteur désactivé : Griffintown n'entre pas. */
  const b = clone(PROD);
  b.sectors.find((s) => s.key === "centre-ville").enabled = false;
  assert.deepEqual(addAreaSectors(b).sectors.slice(b.sectors.length).map((s) => s.key), ["ville-mont-royal"]);
  /* Le nom déjà pris, quelle que soit la clé. */
  const c = clone(PROD);
  c.sectors.push({ key: "p-griff", nameFr: "griffintown", nameEn: "", prefixes: ["H3J"], zoneKey: "a", enabled: true });
  assert.deepEqual(addAreaSectors(c).sectors.slice(c.sectors.length).map((s) => s.key), ["ville-mont-royal"]);
  /* Griffintown suit la zone qui reconnaît déjà H3C. */
  const d = clone(PROD);
  d.sectors.find((s) => s.key === "centre-ville").zoneKey = "b";
  const dd = addAreaSectors(d);
  assert.equal(dd.sectors.find((s) => s.key === "griffintown").zoneKey, "b", "un préfixe, une zone");
  assert.equal(dd.sectors.find((s) => s.key === "ville-mont-royal").zoneKey, "a", "l'île est en zone A");
  assert.deepEqual(policyProblems(dd), []);
  /* Une grille d'une autre forme, ou abîmée, ne se touche pas. */
  for (const bad of [null, [], { version: 1 }, { version: 2, zones: [], sectors: [] }, { ...clone(PROD), sectors: [null] }]) {
    assert.equal(addAreaSectors(bad), null);
  }
});

console.log("\nTrois zones, et plus aucun refus (30 décembre 2026)");

/* La grille de la production relevée le 30 décembre 2026 : celle de
   novembre, quartiers ajoutés, Carignan à part, Sainte-Julie en zone B,
   « Vieux Longueuil » sans trait d'union. */
const PROD_DEC = addAreaSectors(clone(PROD));

test("la migration part de la grille enregistrée, garde les réglages de l'artisan et ajoute les trois zones", () => {
  const apres = threeZones2026(clone(PROD_DEC));
  assert.ok(apres);
  assert.deepEqual(policyProblems(apres), [], "aucun code dans deux zones");
  assert.deepEqual(apres.zones.map((z) => [z.key, z.shortFeeCents, z.longFeeCents, z.thresholdMinutes, z.fallback ?? "", Boolean(z.callFirst)]),
    [["a", 0, 0, 180, "", false], ["b", 1500, 1000, 180, "H", false], ["c", 2500, 2000, 180, "*", true]]);
  /* Rien de ce qui était là ne bouge, sinon la liste pour Google des quartiers de Longueuil. */
  assert.deepEqual(apres.sectors.slice(0, PROD_DEC.sectors.length).map(({ google, ...x }) => x), PROD_DEC.sectors);
  assert.equal(apres.sectors.find((x) => x.key === "vieux-longueuil").nameFr, "Vieux Longueuil");
  assert.ok(apres.sectors.some((x) => x.key === "p-carignan"));
  /* Les essais de l'artisan. */
  for (const [code, zone, court, long] of [["J4K 2B3", "a", 0, 0], ["H2S 1A1", "a", 0, 0], ["H1G 3K5", "b", 1500, 1000],
    ["H7N 1A1", "b", 1500, 1000], ["J6A 1A1", "c", 2500, 2000], ["G1R 4P5", "c", 2500, 2000], ["J3E 1A1", "b", 1500, 1000]]) {
    const v = evaluateZone(code, COURT, apres);
    assert.deepEqual([v.zoneKey, v.feeCents, evaluateZone(code, LONG, apres).feeCents, v.callFirst], [zone, court, long, zone === "c"], code);
  }
  assert.equal(evaluateZone("J4K 1D1", COURT, apres).status, "out", "un code mal écrit reste refusé");
  /* Le reste de l'île et Laval en zone B, sans liste. */
  for (const c of ["H1A", "H4P", "H8N", "H9W", "H7A"]) assert.equal(evaluateZone(`${c} 1A1`, COURT, apres).zoneKey, "b", c);
  assert.ok(googleAreas(apres).lines.length <= 20);
  /* L'historique de l'onglet le dit. */
  const l = describeChanges(PROD_DEC, apres);
  assert.ok(l.some((x) => /Zone « Zone C » créée : 25 \$ sous 3 h, 20 \$ à partir de 3 h/.test(x)), l.join("\n"));
  assert.ok(l.some((x) => /Secteur « Montréal-Nord » ajouté en Zone B \(H1G, H1H\)/.test(x)), l.join("\n"));
  /* Un second passage n'a rien à faire, et l'ancienne migration non plus. */
  assert.equal(threeZones2026(apres), null);
  assert.equal(mergeZonesAB(apres), null);
  assert.deepEqual(threeZones2026Problems(apres), []);
});

test("Montréal-Nord déjà ajouté à la main n'est pas créé en double", () => {
  const p = clone(PROD_DEC);
  p.zones[1] = { ...p.zones[1] };
  p.sectors.push({ key: "p-montreal-nord", nameFr: "Montréal-Nord", nameEn: "", prefixes: ["H1G", "H1H"], zoneKey: "b", enabled: true });
  const apres = threeZones2026(p);
  assert.deepEqual(apres.sectors.filter((x) => /montr[ée]al-nord/i.test(x.nameFr)).map((x) => x.key), ["p-montreal-nord"]);
  assert.equal(apres.sectors.filter((x) => x.prefixes.includes("H1G")).length, 1);
  /* Ajouté sous un autre nom : ses codes ne sont pas repris. */
  const q = clone(PROD_DEC);
  q.sectors.push({ key: "p-nord", nameFr: "Nord de l'île", nameEn: "", prefixes: ["H1G"], zoneKey: "b", enabled: true });
  const qq = threeZones2026(q);
  assert.equal(qq.sectors.filter((x) => x.prefixes.includes("H1G")).length, 1);
  assert.deepEqual(qq.sectors.find((x) => x.key === "montreal-nord").prefixes, ["H1H"]);
  /* Un code de la liste que l'artisan avait mis ailleurs y reste : un code, une zone. */
  const r = clone(PROD_DEC);
  r.sectors.push({ key: "p-rosemont", nameFr: "Petite-Patrie", nameEn: "", prefixes: ["H2S"], zoneKey: "b", enabled: true });
  const rr = threeZones2026(r);
  assert.equal(evaluateZone("H2S 1A1", COURT, rr).zoneKey, "b");
  assert.deepEqual(policyProblems(rr), []);
});

test("une grille en conflit ne bascule pas, et la migration le dit au lieu de s'inscrire", () => {
  const p = clone(PROD_DEC);
  p.sectors.push({ key: "p-x", nameFr: "X", nameEn: "", prefixes: ["J4K"], zoneKey: "b", enabled: true });
  assert.equal(threeZones2026(p), null);
  assert.ok(threeZones2026Problems(p).some((x) => /J4K/.test(x)));
  for (const rien of [null, undefined, 42, "x", {}, { version: 1 }, { version: 2, zones: "a", sectors: [] }, P]) {
    assert.equal(threeZones2026(rien), null, JSON.stringify(rien)?.slice(0, 40));
    assert.deepEqual(threeZones2026Problems(rien), []);
  }
  /* bootstrap() : une grille en conflit ne s'inscrit pas comme faite. */
  const db = readFileSync(new URL("../src/lib/db.ts", import.meta.url), "utf8");
  assert.match(db, /zones_abc_blocked/);
});

test("le client à appeler : seul ce qui reste à confirmer le demande, et ni le rappel ni l'invitation ne partent avant", () => {
  const book = readFileSync(new URL("../src/lib/bookings.ts", import.meta.url), "utf8");
  const subs = readFileSync(new URL("../src/lib/subscriptions.ts", import.meta.url), "utf8");
  assert.match(book, /call_first AND call_confirmed_at IS NULL|callFirst && !b\.callConfirmedAt/);
  assert.match(subs, /call_first AND .*call_confirmed_at IS NULL/s);
  assert.match(book, /export async function confirmCall/);
  assert.match(subs, /export async function confirmSubscriptionCall/);
  /* La confirmation se prend en une instruction, une seule fois. */
  assert.match(book, /SET call_confirmed_at = now\(\)[\s\S]{0,200}call_confirmed_at IS NULL/);
  assert.match(subs, /SET call_confirmed_at = now\(\)[\s\S]{0,200}call_confirmed_at IS NULL/);
});

console.log(`\n${n} réussis, 0 échoués\n`);
