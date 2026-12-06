"use client";

import { useState } from "react";
import { normalizePostal, pickupZone } from "@/lib/pickup-shared";

/**
 * La vérification du code postal de la page `/collecte` : la zone (A ou B) et
 * ses frais, ou la phrase hors zone. Elle ne reçoit que les préfixes des deux
 * zones et ses phrases déjà remplies ; rien ne part au serveur.
 */
export function PickupZoneCheck({ zoneA, zoneB, labels }: {
  zoneA: string[]; zoneB: string[];
  labels: { postal: string; inA: string; inB: string; out: string };
}) {
  const [v, setV] = useState("");
  const postal = normalizePostal(v);
  const zone = postal.length >= 3 ? pickupZone(postal, { zoneA, zoneB }) : null;
  const shown = postal.length >= 3 ? (zone === "A" ? labels.inA : zone === "B" ? labels.inB : labels.out) : null;
  return (
    <div className="mt-6 max-w-sm">
      <label className="label" htmlFor="pickup-zone-check">{labels.postal}</label>
      <input id="pickup-zone-check" type="text" value={v} maxLength={7} autoComplete="postal-code"
        autoCapitalize="characters" spellCheck={false} onChange={(e) => setV(e.target.value)}
        className="field uppercase" aria-describedby={shown ? "pickup-zone-note" : undefined} />
      <p id="pickup-zone-note" role="status" className="mt-2 min-h-[1.4em] text-[0.88rem] leading-relaxed text-ink-700">
        {shown}
      </p>
    </div>
  );
}
