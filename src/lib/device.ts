import { randomBytes } from "node:crypto";
import { DEVICE_COOKIE } from "./session";
import { deviceLabel } from "./safety-shared";
import { logAccess, seenDevice } from "./safety";

type Jar = {
  get(name: string): { value: string } | undefined;
  set(name: string, value: string, opts: { httpOnly: boolean; secure: boolean; sameSite: "lax"; path: string; maxAge: number }): unknown;
};

/**
 * L'appareil qui se présente à l'admin ou à la page de suivi (suivi de
 * sécurité, 11 décembre 2026) : un témoin aléatoire, sans rien de personnel,
 * le reconnaît. Un appareil jamais vu pour cet espace vaut un courriel
 * « Nouvel appareil » à SAFETY_INBOX ; chaque présentation s'inscrit au
 * journal des accès. Ne lève jamais : un accès ne tombe pas pour un journal.
 */
export async function deviceCookie(jar: Jar, ua: string | null, area: "admin" | "suivi", outcome = "ok"): Promise<string> {
  const label = deviceLabel(ua);
  try {
    let id = jar.get(DEVICE_COOKIE)?.value;
    if (!id || !/^[A-Za-z0-9_-]{16,64}$/.test(id)) {
      id = randomBytes(18).toString("base64url");
    }
    jar.set(DEVICE_COOKIE, id, {
      httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 400,
    });
    await seenDevice(area, id, label);
    await logAccess(area, outcome, label);
  } catch { /* journal seulement */ }
  return label;
}
