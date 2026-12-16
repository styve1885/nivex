import { createHmac } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { safeEqual } from "./crypto";

const COOKIE = "nivex_session";
const STATE_COOKIE = "nivex_oauth_state";
/* 180 jours depuis le suivi de sécurité (11 décembre 2026) : les boutons
   « J'arrive » et « Terminé » marchent du téléphone sans se reconnecter.
   « Déconnecter tous les appareils » les annule tous d'un coup, en avançant
   la version (`sv`) que chaque session porte. */
const MAX_AGE = 60 * 60 * 24 * 180;
/** Le témoin qui reconnaît un appareil (nouvel appareil → courriel). */
export const DEVICE_COOKIE = "nivex_device";

export type Session = { email: string; name: string | null; picture: string | null };

function secret(): Uint8Array {
  const s = process.env.SESSION_SECRET || process.env.ENCRYPTION_KEY;
  if (!s) throw new Error("SESSION_SECRET manquante");
  return new TextEncoder().encode(s);
}

export async function sign(session: Session, sv = 1): Promise<string> {
  return new SignJWT({ ...session, sv })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setIssuer("nivex")
    .setAudience("nivex-admin")
    .setExpirationTime(`${MAX_AGE}s`)
    .sign(secret());
}

export async function verify(token: string): Promise<(Session & { sv: number }) | null> {
  try {
    const { payload } = await jwtVerify(token, secret(), { issuer: "nivex", audience: "nivex-admin" });
    if (typeof payload.email !== "string") return null;
    return {
      sv: typeof payload.sv === "number" ? payload.sv : 1,
      email: payload.email,
      name: (payload.name as string) ?? null,
      picture: (payload.picture as string) ?? null,
    };
  } catch {
    return null;
  }
}

export async function setSession(session: Session) {
  const jar = await cookies();
  const { sessionVersions } = await import("./safety");
  const sv = (await sessionVersions().catch(() => ({ admin: 1 }))).admin;
  jar.set(COOKIE, await sign(session, sv), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: MAX_AGE,
  });
}

export async function getSession(): Promise<Session | null> {
  const jar = await cookies();
  const raw = jar.get(COOKIE)?.value;
  const v = raw ? await verify(raw) : null;
  if (!v) return null;
  /* « Déconnecter tous les appareils » avance la version : une session
     d'avant ne vaut plus rien. Une base muette ne ferme pas la porte pour
     autant : rien de l'admin ne marche sans elle de toute façon. */
  const { sessionVersions } = await import("./safety");
  const current = await sessionVersions().then((x) => x.admin, () => v.sv);
  if (v.sv !== current) return null;
  const { sv: _sv, ...session } = v;
  void _sv;
  return session;
}

export async function clearSession() {
  (await cookies()).set(COOKIE, "", { httpOnly: true, path: "/", maxAge: 0 });
}

/* — État OAuth (anti-CSRF) — */

export async function setOAuthState(state: string) {
  (await cookies()).set(STATE_COOKIE, state, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 600,
  });
}

export async function takeOAuthState(): Promise<string | null> {
  const jar = await cookies();
  const v = jar.get(STATE_COOKIE)?.value ?? null;
  if (v) jar.set(STATE_COOKIE, "", { httpOnly: true, path: "/", maxAge: 0 });
  return v;
}

/**
 * Le compte connecté est-il bien celui de l'artisan ?
 * Premier arrivé, premier servi — mais la toute première connexion peut
 * exiger ADMIN_SETUP_CODE si la variable est définie.
 */
export async function requireOwner(): Promise<Session | null> {
  const session = await getSession();
  if (!session) return null;
  /* Lecture stricte : les valeurs par défaut portent un propriétaire absent,
     qui ouvrirait la porte à toute session. Une base illisible lève donc
     l'erreur au lieu de répondre « pas le bon compte » : la route répond 500,
     et l'onglet dit que le serveur ne répond pas, plutôt qu'une session
     expirée qui enverrait l'artisan se reconnecter pour rien. */
  const { getSettingsStrict } = await import("./settings");
  const s = await getSettingsStrict();
  if (!s.ownerEmail) return session;                       // pas encore revendiqué
  return s.ownerEmail.toLowerCase() === session.email.toLowerCase() ? session : null;
}

/* — Reconfirmer son identité (code oublié, 16 décembre 2026) — */

const REAUTH_COOKIE = "nivex_reauth";
const REAUTH_INTENT = "nivex_reauth_for";
/** Les gestes qui exigent de repasser par Google, même avec une session ouverte. */
export const REAUTH_PURPOSES = ["code-suivi"] as const;
export type ReauthPurpose = (typeof REAUTH_PURPOSES)[number];
/** Le temps laissé, après la connexion Google, pour faire le geste. */
export const REAUTH_MINUTES = 10;

export function isReauthPurpose(v: unknown): v is ReauthPurpose {
  return typeof v === "string" && (REAUTH_PURPOSES as readonly string[]).includes(v);
}

/** Avant le détour par Google : ce que la connexion doit permettre au retour. */
export async function setReauthIntent(purpose: ReauthPurpose) {
  (await cookies()).set(REAUTH_INTENT, purpose, {
    httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 600,
  });
}

export async function takeReauthIntent(): Promise<ReauthPurpose | null> {
  const jar = await cookies();
  const v = jar.get(REAUTH_INTENT)?.value ?? null;
  if (v) jar.set(REAUTH_INTENT, "", { httpOnly: true, path: "/", maxAge: 0 });
  return isReauthPurpose(v) ? v : null;
}

/**
 * Au retour de Google, le compte de l'artisan vérifié : une preuve signée,
 * valable REAUTH_MINUTES, pour ce seul geste et ce seul compte. Une session
 * de 180 jours ne suffit pas à changer le code oublié : il faut avoir repassé
 * la connexion Google à l'instant.
 */
export async function setReauth(email: string, purpose: ReauthPurpose) {
  const token = await new SignJWT({ email, purpose })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setIssuer("nivex")
    .setAudience("nivex-reauth")
    .setExpirationTime(`${REAUTH_MINUTES * 60}s`)
    .sign(secret());
  (await cookies()).set(REAUTH_COOKIE, token, {
    httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", path: "/", maxAge: REAUTH_MINUTES * 60,
  });
}

/** La preuve, si elle vaut encore pour ce geste et pour ce compte. */
export async function readReauth(purpose: ReauthPurpose, email: string): Promise<{ until: Date } | null> {
  const raw = (await cookies()).get(REAUTH_COOKIE)?.value;
  if (!raw) return null;
  try {
    const { payload } = await jwtVerify(raw, secret(), { issuer: "nivex", audience: "nivex-reauth" });
    if (payload.purpose !== purpose || typeof payload.email !== "string") return null;
    if (payload.email.toLowerCase() !== email.toLowerCase() || typeof payload.exp !== "number") return null;
    return { until: new Date(payload.exp * 1000) };
  } catch {
    return null;
  }
}

/** La preuve ne sert qu'une fois. */
export async function clearReauth() {
  (await cookies()).set(REAUTH_COOKIE, "", { httpOnly: true, path: "/", maxAge: 0 });
}

/* — Le lien « ne pas compter » — */

/**
 * La clé du lien personnel qui retire un navigateur du décompte des visites.
 *
 * Elle se déduit du secret de session, et ne se stocke donc nulle part :
 * changer `SESSION_SECRET` change la clé, et les anciens liens cessent
 * d'ouvrir la page. Les navigateurs déjà retirés le restent — leur marqueur
 * vit chez eux.
 */
export function optOutKey(): string | null {
  const s = process.env.SESSION_SECRET || process.env.ENCRYPTION_KEY;
  if (!s) return null;
  return createHmac("sha256", s).update("nivex:ne-pas-compter").digest("base64url").slice(0, 22);
}

export function isOptOutKey(candidate: unknown): boolean {
  const key = optOutKey();
  return Boolean(key) && typeof candidate === "string" && safeEqual(candidate, key!);
}
