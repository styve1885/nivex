/**
 * Google Ads : le tag, le consentement et la conversion « Book appointment »
 * (10 décembre 2026, demande de l'artisan).
 *
 * Trois règles tiennent ensemble :
 *
 *  — Le tag ne vit que sur la vitrine (`app/[locale]/layout.tsx`), jamais dans
 *    l'espace artisan, ni sur une page privée : un lien personnel porte un
 *    jeton dans son adresse, et cette adresse ne part pas chez Google. Un
 *    appareil marqué « ne pas compter » (celui de l'artisan) ne le charge pas.
 *
 *  — Le mode de consentement de Google part refusé (`denied`) pour les quatre
 *    signaux. Il ne passe à `granted` que si le visiteur clique « Accepter »
 *    dans la bannière (`ConsentBanner`) ; le choix se garde dans son
 *    navigateur (`CONSENT_KEY`) et se modifie au pied de page. Tant qu'il n'a
 *    pas accepté, Google ne dépose aucun témoin et ne reçoit que des signaux
 *    sans témoin, l'identifiant de clic masqué (`ads_data_redaction`).
 *
 *  — La conversion part une seule fois par réservation, quand le serveur l'a
 *    enregistrée (réponse `ok`), avec son numéro pour `transaction_id` : ni à
 *    l'ouverture du formulaire, ni sur un échec, ni au rechargement de la page
 *    (l'écran de confirmation ne survit pas à un rechargement, et le numéro
 *    envoyé se garde dans le navigateur, `SENT_KEY`). Google, de son côté,
 *    écarte un second envoi du même `transaction_id`.
 *
 * Ce module ne dépend de rien : la racine le lit au serveur, les tunnels dans
 * le navigateur.
 */

/** Le compte Google Ads de la maison. */
export const ADS_ID = "AW-18571050575";

/** L'action de conversion « Book appointment ». */
export const ADS_CONVERSION = "AW-18571050575/dxcZCNOizbwdEM_8rpdF";

/** Le choix du visiteur dans la bannière : « granted » ou « denied ». */
export const CONSENT_KEY = "nivex.consent";

/** Les numéros de réservation déjà envoyés à Google Ads, dans ce navigateur. */
const SENT_KEY = "nivex.conversions";

/** Prévient la bannière qu'on veut revoir son choix (lien du pied de page). */
export const CONSENT_OPEN_EVENT = "nivex:consent-open";

export type ConsentChoice = "granted" | "denied";

const SIGNALS = ["ad_storage", "ad_user_data", "ad_personalization", "analytics_storage"] as const;

/** Les quatre signaux du mode de consentement, tous au même état. */
export function consentState(choice: ConsentChoice): Record<(typeof SIGNALS)[number], ConsentChoice> {
  return Object.fromEntries(SIGNALS.map((k) => [k, choice])) as Record<(typeof SIGNALS)[number], ConsentChoice>;
}

/**
 * Le script du `<head>` de la vitrine, écrit tel quel dans la page.
 *
 * Il pose d'abord le consentement refusé, puis le choix déjà fait, puis la
 * configuration, et ajoute seulement ensuite gtag.js au `<head>` : ainsi rien
 * ne part chez Google avant que l'état du consentement soit connu. Les pages
 * privées et l'appareil de l'artisan s'arrêtent avant tout cela ; `gtag`
 * n'existe alors pas, et la bannière comme les tunnels n'envoient rien.
 */
export function headScript(privatePath: string): string {
  const denied = JSON.stringify(consentState("denied"));
  const granted = JSON.stringify(consentState("granted"));
  return `(function(){try{
var w=window,d=document,s=null;try{s=w.localStorage}catch(e){}
function g(k){try{return s?s.getItem(k):null}catch(e){return null}}
if(g("nivex.optout")==="1")return;
if(new RegExp(${JSON.stringify(privatePath)}).test(w.location.pathname))return;
w.dataLayer=w.dataLayer||[];w.gtag=function(){w.dataLayer.push(arguments)};
w.gtag("consent","default",${denied});
w.gtag("set","ads_data_redaction",true);
if(g(${JSON.stringify(CONSENT_KEY)})==="granted")w.gtag("consent","update",${granted});
w.gtag("js",new Date());
w.gtag("config",${JSON.stringify(ADS_ID)});
var t=d.createElement("script");t.async=true;t.src="https://www.googletagmanager.com/gtag/js?id=${ADS_ID}";d.head.appendChild(t);
}catch(e){}})();`;
}

type Gtag = (...args: unknown[]) => void;
const gtag = (): Gtag | null => {
  if (typeof window === "undefined") return null;
  const f = (window as unknown as { gtag?: unknown }).gtag;
  return typeof f === "function" ? (f as Gtag) : null;
};

/** Le choix retenu, s'il y en a un. */
export function readConsent(): ConsentChoice | null {
  try {
    const v = window.localStorage.getItem(CONSENT_KEY);
    return v === "granted" || v === "denied" ? v : null;
  } catch {
    return null;
  }
}

/** Retient le choix du visiteur et le transmet au tag, s'il est chargé. */
export function saveConsent(choice: ConsentChoice): void {
  try { window.localStorage.setItem(CONSENT_KEY, choice); } catch { /* le choix vaut pour la page */ }
  gtag()?.("consent", "update", consentState(choice));
}

/** Le tag est-il chargé sur cette page ? (Ni page privée, ni appareil retiré.) */
export function tagLoaded(): boolean {
  return gtag() !== null;
}

/** La valeur d'une conversion, en dollars : le montant connu, sinon 1. */
export function conversionValue(cents: number | null | undefined): number {
  return typeof cents === "number" && Number.isFinite(cents) && cents > 0 ? Math.round(cents) / 100 : 1;
}

/**
 * Envoie la conversion « Book appointment » d'une réservation confirmée par
 * le serveur. Une fois par numéro, quoi qu'il arrive ensuite : le numéro se
 * garde avant l'envoi. Rend vrai si elle est partie.
 */
export function reportConversion(ref: unknown, cents: number | null | undefined): boolean {
  const send = gtag();
  if (!send || typeof ref !== "string" || !ref) return false;
  let sent: string[] = [];
  try {
    const raw = JSON.parse(window.localStorage.getItem(SENT_KEY) ?? "[]");
    if (Array.isArray(raw)) sent = raw.filter((x): x is string => typeof x === "string");
  } catch { /* une liste abîmée se lit vide */ }
  if (sent.includes(ref)) return false;
  try {
    window.localStorage.setItem(SENT_KEY, JSON.stringify([...sent, ref].slice(-50)));
  } catch { /* sans stockage, Google écarte encore le doublon par transaction_id */ }
  send("event", "conversion", {
    send_to: ADS_CONVERSION,
    value: conversionValue(cents),
    currency: "CAD",
    transaction_id: ref,
  });
  return true;
}
