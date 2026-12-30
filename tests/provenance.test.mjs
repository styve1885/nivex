/**
 * Tests de la provenance et de la zone desservie.
 * Exécution : npx tsx tests/provenance.test.mjs
 *
 * Ce qui n'est pas vérifiable ici : l'écriture en base et la lecture de
 * l'en-tête de l'hébergeur, qui demandent une requête réelle. Ce qui l'est,
 * et qui compte : que la phrase de la zone suive les secteurs réglés plutôt
 * qu'une ancienne liste, et qu'aucune adresse IP ne puisse se glisser dans
 * le journal.
 */
import assert from "node:assert/strict";

const { readZonePolicy } = await import("../src/lib/settings.ts");
const { servedText, DEFAULT_ZONE_POLICY } = await import("../src/lib/travel.ts");
const { fr } = await import("../src/lib/i18n/fr.ts");
const { en } = await import("../src/lib/i18n/en.ts");
const {
  visitSource, referrerHost, deviceType, clip, isHeardFrom, isStoredHeardFrom, HEARD_FROM, HEARD_FROM_FR,
  groupOfSource, visitGroup, bookingGroup, heardFromHint, heardFromText, refName, robotReason,
  isDatacenterVisit, isPrivatePath, PERSONAL_PATH, SOURCE_GROUPS,
} = await import("../src/lib/attribution.ts");
const { isCounted, digestSummary, visitBilan, sourcesOf, playSpot, tallyPlays } = await import("../src/lib/visits.ts");
const { ownerNotification } = await import("../src/lib/email.ts");
const { BookingInput, cleanOrigin } = await import("../src/lib/bookings.ts");

let n = 0;
const test = (name, fn) => { fn(); n++; console.log(`  ✓ ${name}`); };
const flat = (x) => x.replace(/[   ]/g, " ");

console.log("\nZone desservie : une phrase écrite depuis les secteurs");

/* Les secteurs, les zones et les frais vivent dans travel.test.mjs. Ce qui
   reste à vérifier ici, c'est que la phrase affichée suit la grille, et que
   l'ancienne liste `service_area` — préfixes et libellé écrits à la main —
   ne peut plus revenir par la lecture. */

test("avec une zone pour tout le Canada, la phrase annonce les régions entières", () => {
  assert.equal(servedText(DEFAULT_ZONE_POLICY, "fr", fr.zoneText),
    "Partout à Montréal et sur la Rive-Sud. Plus loin, réservez en ligne et nous vous appelons.");
  assert.equal(servedText(DEFAULT_ZONE_POLICY, "en", en.zoneText),
    "Everywhere in Montreal and on the South Shore. Farther away, book online and we will call you.");
});

test("sans zone pour tout le Canada, la phrase nomme encore les secteurs desservis", () => {
  const sans = { ...DEFAULT_ZONE_POLICY, zones: DEFAULT_ZONE_POLICY.zones.filter((z) => z.fallback !== "*") };
  const f = servedText(sans, "fr", fr.zoneText);
  for (const lieu of ["Saint-Jean-sur-Richelieu", "Outremont", "L'Île-des-Sœurs", "Candiac"]) assert.ok(f.includes(lieu), lieu);
  assert.match(servedText(sans, "en", en.zoneText), /Nuns' Island/);
});

test("l'ancienne liste, même enregistrée, ne décide plus rien", () => {
  const ancienne = { prefixes: ["J4K"], labelFr: "Longueuil et Brossard", labelEn: "Longueuil and Brossard" };
  const lu = readZonePolicy(ancienne);
  assert.deepEqual(lu, DEFAULT_ZONE_POLICY, "une forme qui n'est pas la 2 se lit comme jamais réglée");
  assert.doesNotMatch(servedText(lu, "fr", fr.zoneText), /Longueuil et Brossard/);
});

console.log("\nSource d'une visite");

test("l'étiquette de campagne l'emporte sur le référent", () => {
  assert.equal(visitSource("accroche-porte", "https://www.facebook.com/x"), "accroche-porte");
});

test("sans campagne, le domaine du référent fait la source", () => {
  assert.equal(visitSource(null, "https://www.facebook.com/nivex/posts/1"), "facebook.com");
  assert.equal(visitSource(null, "https://www.google.com/search?q=repassage"), "google.com");
});

test("sans rien, la visite est directe", () => {
  assert.equal(visitSource(null, null), "direct");
  assert.equal(visitSource("", ""), "direct");
});

test("un référent illisible ne fait pas tomber la lecture", () => {
  assert.equal(referrerHost("pas une url"), null);
  assert.equal(visitSource(null, "pas une url"), "direct");
});

console.log("\nType d'appareil");

test("les trois catégories, et rien de plus fin", () => {
  const iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148";
  const ipad = "Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148";
  const mac = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/120 Safari/537.36";
  assert.equal(deviceType(iphone), "mobile");
  assert.equal(deviceType(ipad), "tablette");
  assert.equal(deviceType(mac), "ordinateur");
  assert.equal(deviceType(null), "ordinateur");
});

console.log("\nCe que le journal refuse");

test("les pages de l'espace artisan ne se comptent jamais", () => {
  for (const p of ["/admin", "/admin/", "/admin/login", "/api/visit", "/api/bookings"]) {
    assert.equal(isCounted(p), false, `${p} ne devrait pas être compté`);
  }
});

test("la page qui retire un navigateur ne se compte pas non plus", () => {
  for (const p of ["/fr/ne-pas-compter", "/en/ne-pas-compter", "/fr/ne-pas-compter/"]) {
    assert.equal(isCounted(p), false, `${p} ne devrait pas être compté`);
    assert.equal(isPrivatePath(p), true);
  }
  assert.equal(isPrivatePath("/fr/ne-pas-compter-du-tout"), false);
});

/* Le dernier segment d'un lien « Gérer ma réservation » ou « Gérer mes
   visites » est un jeton qui vaut une clé : ni le journal, ni l'hébergeur
   ne doivent le recevoir. */
test("les liens personnels ne se comptent pas : leur adresse porte un jeton", () => {
  for (const p of [
    "/fr/reservation/iOPlq7Mww7M7FyenRM7TENEvOLBQFXGN", "/en/reservation/abcDEF123",
    "/fr/abonnement/iOPlq7Mww7M7FyenRM7TENEvOLBQFXGN", "/en/abonnement/x_y-z",
  ]) {
    assert.equal(isPrivatePath(p), true, `${p} devrait être privé`);
    assert.equal(isCounted(p), false, `${p} ne devrait pas être compté`);
  }
});

test("la page d'abonnement elle-même, sans jeton, reste publique", () => {
  for (const p of ["/fr/abonnement", "/en/abonnement", "/fr/abonnement/", "/fr/reserver", "/fr/abonnement?formule=confort"]) {
    assert.equal(isPrivatePath(p), false, `${p} n'est pas un lien personnel`);
  }
});

test("le motif des liens personnels, celui que Postgres relit, dit la même chose", () => {
  /* bootstrap() efface du journal, par ce motif, les lignes d'avant le
     filtre. Rien de propre à JavaScript : il doit se lire tel quel en SQL. */
  assert.doesNotMatch(PERSONAL_PATH, /\\|\(\?/, "ni échappement ni groupe spécial");
  const re = new RegExp(PERSONAL_PATH);
  assert.equal(re.test("/fr/reservation/abc"), true);
  assert.equal(re.test("/fr/abonnement"), false);
});

test("les pages publiques se comptent", () => {
  for (const p of ["/", "/fr", "/fr/tarifs", "/en/reserver", "/fr/confidentialite", "/fr/abonnement", "/en/montreal"]) {
    assert.equal(isCounted(p), true, `${p} devrait être compté`);
  }
});

test("une valeur hors bornes est coupée, jamais devinée", () => {
  assert.equal(clip("x".repeat(500), 60).length, 60);
  assert.equal(clip("   ", 60), null);
  assert.equal(clip(42, 60), null, "un nombre n'est pas une chaîne");
  assert.equal(clip(null, 60), null);
});

console.log("\nQuestion « Comment avez-vous connu NIVEX ? »");

test("la liste est fermée, dans l'ordre du formulaire", () => {
  assert.deepEqual([...HEARD_FROM], [
    "porte-a-porte", "recommandation", "facebook", "instagram", "linkedin", "google", "assistant-ia", "autre",
  ]);
  for (const k of HEARD_FROM) assert.equal(isHeardFrom(k), true, `${k} devrait être accepté`);
  for (const k of ["<script>", "", "PORTE-A-PORTE", null, 7]) {
    assert.equal(isHeardFrom(k), false, `${JSON.stringify(k)} ne devrait pas être accepté`);
  }
});

test("les deux libellés suivent la liste, en français et en anglais", () => {
  for (const k of HEARD_FROM) {
    assert.ok(fr.booking.step2.heardFromOptions[k], `fr : ${k}`);
    assert.ok(en.booking.step2.heardFromOptions[k], `en : ${k}`);
  }
  assert.equal(fr.booking.step2.heardFromOptions["porte-a-porte"], "Une visite à ma porte ou une carte de NIVEX");
  assert.equal(fr.booking.step2.heardFromOptions["assistant-ia"], "Un assistant IA (ChatGPT ou autre)");
  assert.match(flat(fr.booking.step2.heardFrom), /^Comment avez-vous connu NIVEX \?/);
  assert.match(flat(fr.booking.step2.referredBy), /^Qui vous a recommandé \?/);
});

test("les anciennes réponses se lisent encore, mais ne s'envoient plus", () => {
  for (const k of ["carte", "accroche-porte"]) {
    assert.equal(isHeardFrom(k), false, `${k} ne se propose plus`);
    assert.equal(isStoredHeardFrom(k), true, `${k} se relit en base`);
    assert.ok(HEARD_FROM_FR[k]);
  }
});

test("la recommandation se lit avec le nom de la personne", () => {
  assert.equal(heardFromText({ heardFrom: "recommandation", referredBy: "Marie Tremblay", referral: "Marie" }),
    "Recommandation d'un proche (Marie Tremblay)");
  assert.equal(heardFromText({ heardFrom: "recommandation", referredBy: null, referral: "Marie" }),
    "Recommandation d'un proche (Marie)");
  assert.equal(heardFromText({ heardFrom: "facebook", referredBy: "Marie", referral: null }), "Facebook");
  assert.equal(heardFromText({ heardFrom: null }), null);
});

test("le nom écrit à la main n'est gardé qu'avec la recommandation", () => {
  const a = cleanOrigin({ heardFrom: "recommandation", referredBy: "  Marie\nTremblay  ", attribution: { ref: "marie" } });
  assert.equal(a.referredBy, "Marie Tremblay");
  assert.equal(a.referral, "Marie");
  const b = cleanOrigin({ heardFrom: "google", referredBy: "Marie", attribution: {} });
  assert.equal(b.referredBy, null);
  assert.equal(cleanOrigin({ heardFrom: "recommandation", referredBy: "x".repeat(300) }).referredBy.length, 80);
  assert.equal(cleanOrigin({ heardFrom: "recommandation", referredBy: 42 }).referredBy, null);
});

test("le formulaire se pré-remplit sur un lien de recommandation ou une carte", () => {
  assert.equal(heardFromHint({ source: null, ref: "Marie" }), "recommandation");
  assert.equal(heardFromHint({ source: "porte-a-porte", ref: null }), "porte-a-porte");
  assert.equal(heardFromHint({ source: "Porte-a-Porte", ref: null }), "porte-a-porte");
  assert.equal(heardFromHint({ source: "facebook", ref: null }), null, "seuls la recommandation et la carte se devinent");
  assert.equal(heardFromHint({ source: null, ref: null }), null);
});

console.log("\nLien de recommandation");

test("le prénom est mis au propre", () => {
  assert.equal(refName("marie"), "Marie");
  assert.equal(refName("MARIE"), "Marie");
  assert.equal(refName("jean-luc"), "Jean-Luc");
  assert.equal(refName("éloïse"), "Éloïse");
  assert.equal(refName("  d'arcy  o'neil "), "D'Arcy O'Neil");
  assert.equal(refName("<script>alert(1)</script>"), "Scriptalert1script");
  assert.equal(refName("x".repeat(90)).length, 40);
  assert.equal(refName(""), null);
  assert.equal(refName("<>"), null);
  assert.equal(refName(null), null);
  assert.equal(refName(["marie"]), null);
});

console.log("\nFamilles de sources");

test("chaque famille reconnaît les sources demandées", () => {
  const cas = {
    facebook: ["facebook.com", "m.facebook.com", "l.facebook.com", "facebook", "Facebook", "fb"],
    instagram: ["instagram.com", "l.instagram.com", "instagram"],
    linkedin: ["linkedin.com", "lnkd.in", "linkedin", "fr.linkedin.com"],
    ia: ["chatgpt.com", "perplexity.ai", "gemini.google.com", "copilot.microsoft.com", "claude.ai", "chat.openai.com"],
    google: ["google.com", "google.ca", "google.fr", "google.co.uk", "google"],
    "porte-a-porte": ["porte-a-porte"],
    direct: ["direct", "", null, "vercel.com", "bing.com", "mail.google.com", "news.google.com", "nivexrepassage.ca"],
  };
  for (const [g, sources] of Object.entries(cas)) {
    for (const src of sources) assert.equal(groupOfSource(src), g, `${src} → ${g}`);
  }
});

test("la source enregistrée d'un vrai référent tombe dans sa famille", () => {
  assert.equal(groupOfSource(visitSource(null, "https://www.google.ca/")), "google");
  assert.equal(groupOfSource(visitSource(null, "https://l.facebook.com/l.php?u=x")), "facebook");
  assert.equal(groupOfSource(visitSource("chatgpt.com", null)), "ia");
  assert.equal(groupOfSource(visitSource(null, "android-app://com.google.android.googlequicksearchbox/")), "google");
});

test("un lien de recommandation l'emporte sur la source", () => {
  assert.equal(visitGroup({ source: "facebook.com", referral: "Marie" }), "recommandation");
  assert.equal(visitGroup({ source: "facebook.com", referral: null }), "facebook");
});

test("une réservation : la recommandation, puis la réponse, puis le navigateur", () => {
  const o = (x) => ({ heardFrom: null, referral: null, source: null, referrer: null, ...x });
  assert.equal(bookingGroup(o({ referral: "Marie", heardFrom: "facebook" })), "recommandation");
  assert.equal(bookingGroup(o({ heardFrom: "porte-a-porte", source: "google" })), "porte-a-porte",
    "une carte reçue puis une recherche, c'est la carte");
  assert.equal(bookingGroup(o({ heardFrom: "carte" })), "porte-a-porte", "l'ancienne réponse se range aussi");
  assert.equal(bookingGroup(o({ heardFrom: "assistant-ia" })), "ia");
  assert.equal(bookingGroup(o({ heardFrom: "autre", source: "instagram" })), "instagram", "« Autre » laisse parler la mesure");
  assert.equal(bookingGroup(o({ referrer: "https://www.linkedin.com/feed" })), "linkedin");
  assert.equal(bookingGroup(o({})), "direct");
});

console.log("\nRobots");

const humain = {
  userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
  webdriver: false, timeZone: "America/Toronto",
  country: "CA", city: "Longueuil", source: "direct", device: "mobile", referral: null,
};

test("un visiteur ordinaire n'est pas un robot", () => {
  assert.equal(robotReason(humain), null);
  const fb = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/480.0]";
  assert.equal(robotReason({ ...humain, userAgent: fb }), null, "le navigateur intégré de Facebook est un humain");
  const ig = "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0 Mobile Safari/537.36 Instagram 350.0";
  assert.equal(robotReason({ ...humain, userAgent: ig }), null, "celui d'Instagram aussi");
});

test("un agent qui se déclare robot, aperçu ou navigateur sans écran", () => {
  for (const ua of [
    "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/129.0 Safari/537.36",
    "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ClaudeBot/1.0; +claudebot@anthropic.com)",
    "Mozilla/5.0 (compatible; Chrome-Lighthouse)",
    "WhatsApp/2.23.20.0", "curl/8.4.0", "python-requests/2.31", "",
  ]) {
    assert.equal(robotReason({ ...humain, userAgent: ua }), "agent", ua || "(vide)");
  }
});

test("un navigateur piloté, une horloge de serveur", () => {
  assert.equal(robotReason({ ...humain, webdriver: true }), "pilote");
  assert.equal(robotReason({ ...humain, webdriver: "true" }), null, "seul le vrai booléen compte");
  assert.equal(robotReason({ ...humain, timeZone: "UTC" }), "fuseau");
  assert.equal(robotReason({ ...humain, timeZone: "Etc/UTC" }), "fuseau");
  assert.equal(robotReason({ ...humain, timeZone: "Europe/Paris" }), null, "un voyageur n'est pas un robot");
});

test("un centre de données : américain, direct, sur ordinateur, d'une ville connue", () => {
  const dc = { ...humain, country: "US", city: "San Jose", device: "ordinateur",
    userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0 Safari/537.36" };
  assert.equal(robotReason(dc), "centre");
  for (const city of ["Seattle", "Charlotte", "Ashburn", "Council Bluffs"]) {
    assert.equal(isDatacenterVisit({ ...dc, city }), true, city);
  }
  assert.equal(isDatacenterVisit({ ...dc, device: "mobile" }), false, "un téléphone n'est pas un serveur");
  assert.equal(isDatacenterVisit({ ...dc, source: "google.com" }), false, "une visite avec référent reste humaine");
  assert.equal(isDatacenterVisit({ ...dc, referral: "Marie" }), false);
  assert.equal(isDatacenterVisit({ ...dc, country: "CA", city: "Montréal" }), false);
  assert.equal(isDatacenterVisit({ ...dc, city: "Burlington" }), false, "une ville hors liste reste humaine");
});

console.log("\nBilan et filtres de l'onglet Visites");

const ligne = (source, n, x = {}) => ({
  source, hasRef: false, robot: false, city: "Longueuil",
  counts: { 7: n[0], 30: n[1], 90: n[2], 0: n[3] }, ...x,
});
const journal = [
  ligne("porte-a-porte", [2, 5, 5, 5]),
  ligne("l.facebook.com", [1, 3, 4, 4]),
  ligne("facebook", [0, 1, 1, 1], { city: "Brossard" }),
  ligne("direct", [1, 2, 6, 9], { hasRef: true }),
  ligne("direct", [3, 4, 4, 4], { robot: true, city: "San Jose" }),
  ligne("vercel.com", [0, 1, 1, 1]),
];

test("les robots sont écartés du total par défaut, et comptés à part", () => {
  const s = digestSummary(journal, 30, "hide", null);
  assert.equal(s.views, 5 + 3 + 1 + 2 + 1);
  assert.equal(s.robots, 4);
  assert.equal(s.cities, 2, "San Jose ne compte pas parmi les villes");
  assert.equal(digestSummary(journal, 30, "only", null).views, 4);
  assert.equal(digestSummary(journal, 30, "all", null).views, 16);
});

test("le filtre de source se fait par famille", () => {
  const s = digestSummary(journal, 30, "hide", "facebook");
  assert.equal(s.views, 4, "facebook.com et l'étiquette facebook se rejoignent");
  assert.equal(s.robots, 0, "les robots comptés sont ceux de la famille choisie");
  assert.equal(digestSummary(journal, 30, "hide", "direct").robots, 4);
  assert.deepEqual(s.groups.map((g) => g.group), ["facebook", "porte-a-porte", "recommandation", "direct"]);
  assert.deepEqual(sourcesOf(journal, "facebook").sort(), ["facebook", "l.facebook.com"]);
  assert.deepEqual(sourcesOf(journal, "direct").sort(), ["direct", "vercel.com"], "la ligne recommandée n'est pas directe");
});

test("le bilan range chaque famille sur les quatre périodes, sans les robots", () => {
  const b = visitBilan(journal);
  assert.deepEqual(Object.keys(b), [...SOURCE_GROUPS]);
  assert.deepEqual(b["porte-a-porte"], { 7: 2, 30: 5, 90: 5, 0: 5 });
  assert.deepEqual(b.facebook, { 7: 1, 30: 4, 90: 5, 0: 5 });
  assert.deepEqual(b.recommandation, { 7: 1, 30: 2, 90: 6, 0: 9 });
  assert.deepEqual(b.direct, { 7: 0, 30: 1, 90: 1, 0: 1 }, "le robot de San Jose n'y est pas");
});

console.log("\nLectures de la vidéo de présentation");

test("une lecture se range selon l'endroit d'où on l'a lancée", () => {
  for (const p of ["/fr", "/en", "/fr/", "/en/"]) assert.equal(playSpot(p), "accueil", p);
  for (const p of ["/fr/presentation", "/en/presentation", "/en/presentation/"]) assert.equal(playSpot(p), "page", p);
  for (const p of ["/fr/tarifs", "/fr/presentations", "/presentation", "/fr/montreal"]) assert.equal(playSpot(p), "autre", p);
  assert.ok(isCounted("/fr/presentation") && isCounted("/en/presentation"), "la page de présentation se compte");
  assert.ok(!isCounted("/admin") && !isCounted("/api/visit"), "jamais l'espace artisan ni l'API");
});

test("le décompte additionne les lectures par endroit, sur les quatre périodes", () => {
  const c = (a, b, d, e) => ({ 7: a, 30: b, 90: d, 0: e });
  const t = tallyPlays([
    { path: "/fr", counts: c(1, 3, 4, 4) },
    { path: "/en", counts: c(0, 1, 1, 2) },
    { path: "/fr/presentation", counts: c(2, 2, 2, 2) },
    { path: "/en/presentation", counts: c(0, 0, 1, 1) },
  ]);
  assert.deepEqual(t.accueil, c(1, 4, 5, 6));
  assert.deepEqual(t.page, c(2, 2, 3, 3));
  assert.deepEqual(t.autre, c(0, 0, 0, 0));
  assert.deepEqual(tallyPlays([]).accueil, c(0, 0, 0, 0), "rien de lu, des zéros");
});

console.log("\nUne provenance abîmée ne coûte jamais une réservation");

test("aucune provenance, même absurde, ne fait échouer le formulaire", () => {
  /* L'invariant qui compte. La provenance est un renseignement de marketing :
     un référent à rallonge ou un compteur abîmé par une extension de
     navigateur ne doit jamais valoir à un client de perdre sa séance. Tout
     est donc accepté puis nettoyé, jamais refusé. */
  const base = {
    locale: "fr", items: [{ key: "shirt", qty: 10 }],
    name: "Claire Dubois", email: "claire@example.com", phone: "450 555-0199",
    address: "12 rue Principale", city: "Verdun", postalCode: "H4G 1A1",
    startsAt: new Date(Date.now() + 5 * 86400_000).toISOString(), consent: true,
  };
  const absurdes = [
    { attribution: { referrer: "https://x.com/?" + "a".repeat(800) } },
    { attribution: { visits: -5 } },
    { attribution: { visits: Number.NaN } },
    { attribution: { firstSeen: "2099-01-01T00:00:00Z" } },
    { attribution: "n'importe quoi" },
    { attribution: null },
    { heardFrom: "<script>alert(1)</script>".repeat(20) },
    { heardFrom: 42 },
    { heardFrom: "recommandation", referredBy: { nom: "Marie" } },
    { referredBy: "x".repeat(5000) },
    { attribution: { ref: ["marie"], source: 12 } },
    {},
  ];
  for (const extra of absurdes) {
    const r = BookingInput.safeParse({ ...base, ...extra });
    assert.equal(r.success, true, `devrait passer : ${JSON.stringify(extra).slice(0, 60)}`);
  }
});

test("ce que Postgres refuserait n'atteint jamais la base : caractère nul, an zéro, moitié d'emoji", () => {
  /* Un `?utm_source=%00x` passé par le navigateur, une date de première visite
     à l'an zéro : Postgres refusait la ligne entière, et la séance avec. */
  const o = cleanOrigin({
    attribution: {
      source: "\u0000x", medium: "a\u0001b", campaign: "ok 😀".slice(0, 4) + "\ud83d",
      firstSeen: "0000-01-01T00:00:00Z", landing: "/fr\u0000",
    },
  });
  assert.equal(o.source, "x");
  assert.equal(o.medium, "a b");
  assert.equal(o.campaign, "ok");
  assert.equal(o.landing, "/fr");
  assert.equal(o.firstSeenAt, null);
  assert.equal(cleanOrigin({ attribution: { firstSeen: "2026-10-01T12:00:00Z" } }).firstSeenAt, "2026-10-01T12:00:00.000Z");
});

console.log("\nProvenance dans le courriel de l'artisan");

const base = {
  ref: "NVX-123456", locale: "fr", clientName: "Claire Dubois",
  clientEmail: "claire@example.com", clientPhone: "450 555-0199",
  address: "12 rue des Sœurs", city: "Montréal", postalCode: "H3E 1A1",
  notes: null, items: [{ label: "Chemises", qty: 6 }],
  startsAt: new Date("2026-11-04T18:00:00Z"), durationMinutes: 120,
  estimateCents: 5000, currency: "CAD", firstHourFree: true,
  timezone: "America/Toronto", manageUrl: "https://x/fr/reservation/t",
  siteUrl: "https://nivexrepassage.ca", businessPhone: "+1 514 555 0142",
  businessEmail: "nivexrepassage@gmail.com",
};

test("la fiche de mission porte la provenance", () => {
  const mail = ownerNotification({
    ...base,
    origin: {
      heardFromLabel: "Accroche-porte", source: "accroche-porte",
      campaign: "verdun-octobre", firstSeenAt: new Date("2026-10-28T14:30:00Z"), visits: 3,
    },
  });
  const text = flat(mail.text);
  assert.match(text, /Provenance/, "le bloc Provenance devrait figurer");
  assert.match(text, /Nous a connus par: Accroche-porte/);
  assert.match(text, /accroche-porte · verdun-octobre/);
  assert.match(text, /Visites avant de réserver: 3/);
  assert.match(text, /Première visite: /);
  assert.match(flat(mail.html), /Provenance/);
});

test("un rendez-vous sans provenance n'affiche pas de bloc vide", () => {
  const mail = ownerNotification({ ...base, origin: null });
  assert.doesNotMatch(flat(mail.text), /Provenance/, "rien ne devrait s'afficher");
  assert.doesNotMatch(flat(mail.html), /Provenance/);
});

test("le courriel du client ne parle pas de provenance", async () => {
  const { clientConfirmation } = await import("../src/lib/email.ts");
  const mail = clientConfirmation({
    ...base,
    origin: { heardFromLabel: "Accroche-porte", source: "accroche-porte", campaign: null, firstSeenAt: null, visits: 3 },
  });
  assert.doesNotMatch(flat(mail.text), /Provenance|Accroche-porte/, "cela ne regarde que l'artisan");
  assert.doesNotMatch(flat(mail.html), /Accroche-porte/);
});

console.log("\nGoogle Ads : le tag, le consentement, la conversion et le gclid");

const ads = await import("../src/lib/google-ads.ts");
const { cleanGclid, shortOrigin, PRIVATE_PATH } = await import("../src/lib/attribution.ts");
const { readFileSync } = await import("node:fs");

test("le gclid n'est retenu que s'il en a la forme", () => {
  assert.equal(cleanGclid("Cj0KCQiA_abc-123XYZ"), "Cj0KCQiA_abc-123XYZ");
  assert.equal(cleanGclid("  Cj0KCQiA_abc-123XYZ "), "Cj0KCQiA_abc-123XYZ");
  for (const bad of [null, 42, "", "court", "a b c d e f g h", "<script>alert(1)</script>", "x".repeat(300)]) {
    assert.equal(cleanGclid(bad), null, String(bad));
  }
});

test("la provenance d'une réservation garde le gclid, sans jamais échouer", () => {
  const o = cleanOrigin({ attribution: { source: "google", campaign: "hiver", gclid: "Cj0KCQiA_abc-123XYZ" } });
  assert.equal(o.gclid, "Cj0KCQiA_abc-123XYZ");
  assert.equal(o.source, "google");
  assert.equal(o.campaign, "hiver");
  assert.equal(cleanOrigin({ attribution: { gclid: "pas un gclid !" } }).gclid, null);
  assert.equal(cleanOrigin({ attribution: "saleté" }).gclid, null);
});

test("la collecte garde source, campagne et gclid ; le référent remplace une source absente", () => {
  assert.deepEqual(shortOrigin({ source: "google", campaign: "collecte-hiver", gclid: "Cj0KCQiA_abc-123XYZ" }),
    { source: "google", campaign: "collecte-hiver", gclid: "Cj0KCQiA_abc-123XYZ" });
  assert.deepEqual(shortOrigin({ referrer: "https://www.google.com/" }), { source: "google.com", campaign: null, gclid: null });
  assert.deepEqual(shortOrigin(null), { source: null, campaign: null, gclid: null });
  assert.deepEqual(shortOrigin({ source: 7, gclid: ["x"] }), { source: null, campaign: null, gclid: null });
});

test("le gclid ne part jamais dans le journal des visites", () => {
  const src = readFileSync("src/components/SiteMeasurement.tsx", "utf8");
  const body = src.slice(src.indexOf('fetch("/api/visit"', src.indexOf("export function SiteMeasurement")));
  assert.doesNotMatch(body.slice(0, body.indexOf("}).catch")), /gclid/);
});

test("le script du head : consentement refusé d'abord, puis la configuration, puis gtag.js", () => {
  const js = ads.headScript(PRIVATE_PATH);
  const at = (x) => { const i = js.indexOf(x); assert.ok(i >= 0, x); return i; };
  assert.ok(at('"consent","default"') < at('"config","AW-18571050575"'));
  assert.ok(at('"config","AW-18571050575"') < at("googletagmanager.com/gtag/js?id=AW-18571050575"));
  for (const k of ["ad_storage", "ad_user_data", "ad_personalization", "analytics_storage"]) {
    assert.match(js, new RegExp(`"${k}":"denied"`));
    assert.match(js, new RegExp(`"${k}":"granted"`));
  }
  assert.ok(at('"nivex.optout"') < at('"consent","default"'), "l'appareil de l'artisan s'arrête avant tout");
  assert.ok(at("ads_data_redaction") > 0);
  assert.doesNotMatch(js, /GTM-/);
});

test("le script s'arrête sur les pages privées, l'appareil retiré, et suit le choix gardé", () => {
  const run = (path, store) => {
    const pushed = [];
    const appended = [];
    const window = {
      location: { pathname: path },
      localStorage: { getItem: (k) => store[k] ?? null },
      dataLayer: pushed,
    };
    const document = { createElement: () => ({}), head: { appendChild: (x) => appended.push(x) } };
    new Function("window", "document", ads.headScript(PRIVATE_PATH))(window, document);
    return { calls: pushed.map((a) => [...a]), appended, gtag: typeof window.gtag };
  };
  const pub = run("/fr/collecte", {});
  assert.equal(pub.gtag, "function");
  assert.equal(pub.appended.length, 1);
  assert.match(pub.appended[0].src, /gtag\/js\?id=AW-18571050575$/);
  assert.equal(pub.calls.some((c) => c[0] === "consent" && c[1] === "update"), false, "rien d'accordé sans choix");
  const ok = run("/en", { "nivex.consent": "granted" });
  assert.deepEqual(ok.calls.find((c) => c[1] === "update")?.[2]?.ad_storage, "granted");
  const no = run("/fr", { "nivex.consent": "denied" });
  assert.equal(no.calls.some((c) => c[1] === "update"), false);
  for (const p of ["/fr/reservation/abc123", "/en/abonnement/xyz789", "/fr/ne-pas-compter", "/admin"]) {
    const r = run(p, {});
    assert.equal(r.gtag, "undefined", p);
    assert.equal(r.appended.length, 0, p);
  }
  const me = run("/fr", { "nivex.optout": "1" });
  assert.equal(me.appended.length, 0);
});

test("la conversion part une seule fois par numéro, avec son montant, sinon 1", () => {
  const store = {};
  const sent = [];
  globalThis.window = {
    gtag: (...a) => sent.push(a),
    localStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); } },
  };
  try {
    assert.equal(ads.reportConversion("NVX-ABC123", 16500), true);
    assert.equal(ads.reportConversion("NVX-ABC123", 16500), false, "un rechargement ne la renvoie pas");
    assert.equal(ads.reportConversion("CLA-XYZ", null), true);
    assert.equal(ads.reportConversion("", 100), false);
    assert.equal(sent.length, 2);
    assert.deepEqual(sent[0], ["event", "conversion", {
      send_to: "AW-18571050575/dxcZCNOizbwdEM_8rpdF", value: 165, currency: "CAD", transaction_id: "NVX-ABC123",
    }]);
    assert.equal(sent[1][2].value, 1);
    delete globalThis.window.gtag;
    assert.equal(ads.reportConversion("ABO-NEW", 40000), false, "sans tag chargé, rien ne part");
  } finally {
    delete globalThis.window;
  }
  assert.equal(ads.conversionValue(21850), 218.5);
  assert.equal(ads.conversionValue(0), 1);
  assert.equal(ads.conversionValue(undefined), 1);
});

test("la conversion n'est appelée qu'après une réponse acceptée, dans les quatre tunnels", () => {
  for (const f of ["src/components/booking/BookingWizard.tsx", "src/components/booking/SubscriptionWizard.tsx",
    "src/components/pickup/PickupForm.tsx", "src/components/pickup/PickupPlanForm.tsx"]) {
    const src = readFileSync(f, "utf8");
    assert.equal(src.split("reportConversion(").length - 1, 1, `${f} : un seul appel`);
    const call = src.indexOf("reportConversion(");
    const guard = src.lastIndexOf("!res.ok", call);
    assert.ok(guard > 0 && call - guard < 4000, `${f} : l'appel suit le contrôle de la réponse`);
    assert.match(src.slice(guard, call), /return;/, `${f} : un échec sort avant`);
  }
});

test("le tag vit dans la racine de la vitrine, jamais dans l'espace artisan", () => {
  assert.match(readFileSync("src/app/[locale]/layout.tsx", "utf8"), /headScript\(PRIVATE_PATH\)/);
  assert.match(readFileSync("src/app/[locale]/layout.tsx", "utf8"), /<ConsentBanner/);
  assert.doesNotMatch(readFileSync("src/app/admin/layout.tsx", "utf8"), /google-ads|gtag|ConsentBanner/);
});

test("la bannière et la politique, dans les deux langues", () => {
  assert.equal(fr.consent.accept, "Accepter");
  assert.equal(fr.consent.refuse, "Refuser");
  assert.equal(en.consent.accept, "Accept");
  for (const d of [fr, en]) {
    for (const v of Object.values(d.consent)) assert.doesNotMatch(v, /!|\bje\b|\bmon\b|\bma\b/i);
  }
  const pf = JSON.stringify(fr.legal.privacy), pe = JSON.stringify(en.legal.privacy);
  assert.match(pf, /Témoins publicitaires de Google/);
  assert.match(pf, /gclid/);
  assert.doesNotMatch(pf, /ne dépose aucun témoin publicitaire/);
  assert.doesNotMatch(pf, /n'appelle aucun serveur tiers/);
  assert.match(pe, /Google advertising cookies/);
  assert.match(pe, /gclid/);
  assert.doesNotMatch(pe, /drops no advertising cookie/);
});

console.log(`\n${n} réussis, 0 échoués\n`);
