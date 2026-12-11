import { SignJWT, jwtVerify } from "jose";
import { IDLE_MINUTES } from "./safety-shared";
import { sessionVersions } from "./safety";

/**
 * La session de la page de suivi (11 décembre 2026) : un témoin signé, qui
 * expire après 10 minutes sans activité. Chaque geste de la personne qui
 * lit la page le reconduit ; le rafraîchissement automatique, non. Changer
 * le code ou « Déconnecter tous les appareils » avance la version (`sv`) et
 * ferme toutes les pages ouvertes.
 */

export const SUIVI_COOKIE = "nivex_suivi";

function secret(): Uint8Array {
  const s = process.env.SESSION_SECRET || process.env.ENCRYPTION_KEY;
  if (!s) throw new Error("SESSION_SECRET manquante");
  return new TextEncoder().encode(`${s}:suivi`);
}

type Jar = {
  get(name: string): { value: string } | undefined;
  set(name: string, value: string, opts: Record<string, unknown>): unknown;
};

export async function issueSuivi(jar: Jar): Promise<void> {
  const { suivi } = await sessionVersions();
  const token = await new SignJWT({ sv: suivi })
    .setProtectedHeader({ alg: "HS256" }).setIssuedAt().setIssuer("nivex").setAudience("nivex-suivi")
    .setExpirationTime(`${IDLE_MINUTES * 60}s`).sign(secret());
  jar.set(SUIVI_COOKIE, token, {
    httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", path: "/", maxAge: IDLE_MINUTES * 60,
  });
}

/** La page est-elle ouverte ? Une base muette la referme : elle n'aurait rien à montrer. */
export async function readSuivi(jar: Jar): Promise<boolean> {
  const raw = jar.get(SUIVI_COOKIE)?.value;
  if (!raw) return false;
  try {
    const { payload } = await jwtVerify(raw, secret(), { issuer: "nivex", audience: "nivex-suivi" });
    const { suivi } = await sessionVersions();
    return payload.sv === suivi;
  } catch {
    return false;
  }
}

export function closeSuivi(jar: Jar): void {
  jar.set(SUIVI_COOKIE, "", { httpOnly: true, path: "/", maxAge: 0 });
}
