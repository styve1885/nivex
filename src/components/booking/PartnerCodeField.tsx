"use client";

import { useEffect, useState } from "react";
import { normalizeCode } from "@/lib/partners-shared";

const KEY = "nivex.partner";

/**
 * Le code partenaire déjà connu : celui du lien partenaire (`?code=DIAMO`),
 * gardé pour la visite (de /reserver à /abonnement), ou celui d'un passage
 * précédent dans la même session. Lu seulement à l'étape des coordonnées :
 * le rendu du serveur ne le montre jamais.
 */
export function partnerHint(): string {
  if (typeof window === "undefined") return "";
  try {
    const fromUrl = normalizeCode(new URLSearchParams(window.location.search).get("code"));
    if (fromUrl) { window.sessionStorage.setItem(KEY, fromUrl); return fromUrl; }
    return normalizeCode(window.sessionStorage.getItem(KEY)) ?? "";
  } catch {
    return "";
  }
}

/**
 * « Code partenaire » (5 décembre 2026), facultatif. Il se vérifie à la
 * saisie, sans rien bloquer : un code inconnu ou inactif le dit en un mot, et
 * la réservation passe quand même ; le serveur le relit à la création. Il ne
 * change aucun prix.
 */
export type PartnerCodeLabels = { partnerCode: string; partnerCodeUnknown: string; partnerCodeOk: string };

/* Il ne reçoit que ses trois libellés : `t.booking.step2` dans les tunnels,
   ceux de la collecte sur `/collecte/reserver`. */
export function PartnerCodeField({ t: s, id, value, onChange }: {
  t: PartnerCodeLabels; id: string; value: string; onChange: (v: string) => void;
}) {
  const [verdict, setVerdict] = useState<{ code: string; valid: boolean } | null>(null);
  const code = normalizeCode(value);

  useEffect(() => {
    if (!code) return;
    let alive = true;
    const timer = setTimeout(() => {
      fetch(`/api/partner-code?code=${encodeURIComponent(code)}`, { cache: "no-store" })
        .then((r) => r.json())
        .then((d) => { if (alive) setVerdict({ code, valid: d?.valid === true }); })
        .catch(() => {});
    }, 350);
    return () => { alive = false; clearTimeout(timer); };
  }, [code]);

  const shown = value.trim() !== "" && (!code || (verdict?.code === code && !verdict.valid))
    ? "unknown"
    : code && verdict?.code === code && verdict.valid ? "ok" : null;

  return (
    <div className="mt-6">
      <label className="label" htmlFor={id}>{s.partnerCode}</label>
      <input id={id} type="text" value={value} maxLength={20} autoComplete="off" autoCapitalize="characters" spellCheck={false}
        onChange={(e) => onChange(e.target.value)} className="field uppercase" aria-describedby={shown ? `${id}-note` : undefined} />
      {shown === "unknown" && <p id={`${id}-note`} className="mt-2 text-[0.82rem] text-ink-500">{s.partnerCodeUnknown}</p>}
      {shown === "ok" && <p id={`${id}-note`} className="mt-2 text-[0.82rem] text-gold-600">{s.partnerCodeOk}</p>}
    </div>
  );
}
