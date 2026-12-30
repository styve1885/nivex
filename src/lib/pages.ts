/**
 * Les pages publiques que les moteurs doivent trouver, chacune avec la date
 * de sa dernière modification significative : son contenu, ses données
 * structurées ou son en-tête (titre, description). Une retouche de
 * ponctuation ne compte pas.
 *
 * Le plan du site écrit ces dates, et IndexNow les compare à celles qu'il a
 * déjà envoyées (lib/indexnow.ts) : modifier une page sans avancer sa date,
 * c'est la laisser invisible aux deux. La date vaut pour les deux langues.
 *
 * Ce que l'artisan change depuis /admin (tarif, horaire, zones) ne passe pas
 * par ici : lib/freshness.ts en garde le jour, et `pageDate` prend le plus
 * récent des deux.
 *
 * Les tunnels, /reserver et /abonnement, n'y sont pas : ils ne servent qu'à
 * réserver, depuis les autres pages. Les liens personnels de réservation et
 * d'abonnement, que robots.txt écarte, encore moins.
 *
 * Sans dépendance : le plan du site, IndexNow et les tests la lisent tels
 * quels.
 */

export type PublicPage = {
  /** Le chemin après la langue : "" pour l'accueil, "/tarifs"… */
  path: string;
  /** « AAAA-MM-JJ », à l'heure de Montréal. */
  updated: string;
  changeFrequency: "weekly" | "monthly" | "yearly";
  priority: number;
  /** La page dont la vidéo de présentation est le sujet : le plan du site la déclare. */
  video?: true;
  /** Le chemin anglais, quand il n'est pas le même : /fr/nettoyage, /en/cleaning (29 décembre 2026). */
  enPath?: string;
};

/* Le 1er novembre 2026, les formules changent de nom et l'Essentiel à 2 h
   s'ajoute : l'accueil et Tarifs les affichent, les descriptions portent le
   nouveau « dès », et le catalogue de la fiche LocalBusiness, posée sur
   toutes les pages, les nomme. Toutes datent de ce jour-là, à l'heure de
   Montréal. Le 2 novembre, la ligne d'horaire du bloc « Nous écrire » se
   dit autrement (« du lundi au jeudi et le samedi ») : l'accueil seul
   avance. Le même jour, la vidéo de présentation entre sur l'accueil et sur
   sa page, et les lectures entrent au journal des visites, ce que la
   politique de confidentialité dit désormais (sa date, que les conditions
   affichent aussi, avance avec elle). Le 13 novembre, les secteurs
   desservis entrent sur l'accueil et sur Tarifs, et la description de
   l'accueil, que reprend la fiche LocalBusiness de toutes les pages, nomme
   des quartiers : toutes avancent. Le 14 novembre, le texto de deux heures
   avant est retiré : les conditions et la politique de confidentialité ne le
   promettent plus, et leur date avance. Le même jour, la politique de
   confidentialité nomme la réponse à la question de la planche à repasser.
   Le 25 novembre, ce que contient une séance (installation, rangement,
   1 h 50 de repassage) quitte l'accueil (« Déroulement »), Tarifs, Montréal,
   les conditions et la fiche LocalBusiness de toutes les pages : toutes
   avancent, et la date des conditions, que la politique affiche aussi. Le
   nouvel horaire du samedi, lui, vient des réglages : il se date seul. Le
   30 novembre, NIVEX Pro, le pressage en atelier pour les nettoyeurs, entre
   au plan du site ; les autres pages ne gagnent qu'un lien de pied de page,
   et gardent leur date. Le 6 décembre, la collecte et livraison entre au plan
   du site (`/collecte`) ; toutes les pages avancent : le menu l'ouvre et la
   fiche de la maison l'offre partout, l'accueil change de héros, Montréal de
   description, les conditions et la politique la décrivent. Le 10 décembre,
   la politique décrit le tag Google Ads et ses témoins : elle avance, et les
   conditions avec elle, qui affichent la même date ; les autres pages ne
   gagnent qu'une bannière et un lien de pied de page, et gardent leur date.
   Le 11 décembre, la politique dit que l'adresse et l'heure de chaque visite
   vont à une personne-ressource (suivi de sécurité) : elle avance, et les
   conditions avec elle. Le 27 décembre, la politique décrit le registre des
   paiements de l'admin (revenus par client) et sa durée : elle avance, et
   les conditions avec elle. Le 29 décembre, le nettoyage entre au plan du
   site, sous deux adresses (/fr/nettoyage, /en/cleaning) ; Tarifs et la
   collecte y mènent (la collecte perd son option lavage à 2,50 $), et
   avancent, comme les conditions (l'option lavage y devient le nettoyage)
   et la politique, qui affiche la même date ; les autres pages ne gagnent
   qu'un lien de pied de page. */
export const PUBLIC_PAGES: PublicPage[] = [
  { path: "", updated: "2026-12-30", changeFrequency: "weekly", priority: 1 },
  { path: "/tarifs", updated: "2026-12-30", changeFrequency: "monthly", priority: 0.8 },
  { path: "/montreal", updated: "2026-12-30", changeFrequency: "monthly", priority: 0.7 },
  { path: "/presentation", updated: "2026-12-30", changeFrequency: "yearly", priority: 0.6, video: true },
  { path: "/conditions", updated: "2026-12-30", changeFrequency: "yearly", priority: 0.3 },
  { path: "/confidentialite", updated: "2026-12-30", changeFrequency: "yearly", priority: 0.3 },
  { path: "/pro", updated: "2026-12-30", changeFrequency: "monthly", priority: 0.5 },
  { path: "/collecte", updated: "2026-12-30", changeFrequency: "monthly", priority: 0.9 },
  { path: "/nettoyage", enPath: "/cleaning", updated: "2026-12-30", changeFrequency: "monthly", priority: 0.5 },
];

export const PAGE_LOCALES = ["fr", "en"] as const;

export type PublicUrl = { url: string; locale: (typeof PAGE_LOCALES)[number]; page: PublicPage };

/** Le chemin d'une page dans une langue : « /nettoyage » en français, « /cleaning » en anglais. */
export function localePath(page: Pick<PublicPage, "path" | "enPath">, locale: "fr" | "en"): string {
  return locale === "en" && page.enPath ? page.enPath : page.path;
}

/** Chaque page publique, dans chaque langue, en adresse absolue. */
export function publicUrls(origin: string): PublicUrl[] {
  return PAGE_LOCALES.flatMap((locale) =>
    PUBLIC_PAGES.map((page) => ({ url: `${origin}/${locale}${localePath(page, locale)}`, locale, page })));
}

/**
 * La même page dans l'autre langue, pour le sélecteur de l'en-tête :
 * « /fr/nettoyage » devient « /en/cleaning », le reste garde son chemin.
 */
export function swapLocalePath(pathname: string, to: "fr" | "en"): string {
  const m = pathname.match(/^\/(fr|en)(\/[^?#]*)?$/);
  if (!m) return pathname.replace(/^\/(fr|en)/, `/${to}`);
  const rest = m[2] ?? "";
  for (const page of PUBLIC_PAGES) {
    if (!page.enPath) continue;
    const from = localePath(page, m[1] as "fr" | "en");
    if (rest === from || rest.startsWith(`${from}/`)) return `/${to}${localePath(page, to)}${rest.slice(from.length)}`;
  }
  return `/${to}${rest}`;
}

/**
 * La date d'une page : la sienne, ou le dernier changement du contenu tiré
 * des réglages s'il est plus récent. Deux dates « AAAA-MM-JJ » se comparent
 * comme des chaînes ; « » (aucun changement relevé) ne l'emporte jamais.
 */
export function pageDate(page: PublicPage, settingsChangedOn: string): string {
  return settingsChangedOn > page.updated ? settingsChangedOn : page.updated;
}
