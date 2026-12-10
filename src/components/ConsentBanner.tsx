"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CONSENT_OPEN_EVENT, readConsent, saveConsent, tagLoaded, type ConsentChoice } from "@/lib/google-ads";
import type { Dict } from "@/lib/i18n";

/**
 * La bannière des témoins publicitaires de Google (Loi 25, 10 décembre 2026).
 *
 * Discrète, en bas de l'écran, tant que le visiteur n'a pas choisi : Accepter
 * ou Refuser, de même poids. Le choix se garde dans son navigateur et passe au
 * mode de consentement de Google (`saveConsent`) ; il se modifie par le lien
 * « Témoins » du pied de page (`ConsentLink`), qui rouvre la bannière.
 *
 * Elle ne paraît que là où le tag est chargé : ni sur une page privée, ni sur
 * l'appareil de l'artisan, où il n'y a rien à accepter. Rendue après le
 * chargement seulement : la page préparée reste la même pour tous.
 */
export function ConsentBanner({ t, policyHref }: { t: Dict["consent"]; policyHref: string }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    /* L'état se lit après le premier rendu : la page servie est la même
       pour tous, le choix n'existe que dans le navigateur. */
    // eslint-disable-next-line react-hooks/set-state-in-effect -- lecture unique du navigateur au montage
    if (tagLoaded() && readConsent() === null) setOpen(true);
    const reopen = () => { if (tagLoaded()) setOpen(true); };
    window.addEventListener(CONSENT_OPEN_EVENT, reopen);
    return () => window.removeEventListener(CONSENT_OPEN_EVENT, reopen);
  }, []);

  if (!open) return null;

  const choose = (c: ConsentChoice) => {
    saveConsent(c);
    setOpen(false);
  };

  return (
    <div role="region" aria-label={t.label}
      className="fixed inset-x-0 bottom-0 z-50 border-t border-gold-300/60 bg-linen-50/95 px-4 py-4 shadow-[0_-8px_24px_rgba(31,27,22,0.06)] backdrop-blur sm:px-6">
      <div className="mx-auto flex max-w-5xl flex-col gap-3 sm:flex-row sm:items-center sm:gap-6">
        <p className="flex-1 text-[0.82rem] leading-relaxed text-ink-700">
          {t.text}{" "}
          <Link href={policyHref} className="text-gold-600 underline underline-offset-4">{t.policy}</Link>
        </p>
        <div className="flex flex-none gap-2">
          <button type="button" onClick={() => choose("denied")}
            className="min-h-11 flex-1 border border-ink-800/40 px-5 text-[11px] uppercase tracking-[0.18em] text-ink-800 transition-colors hover:bg-linen-100 sm:flex-none">
            {t.refuse}
          </button>
          <button type="button" onClick={() => choose("granted")}
            className="min-h-11 flex-1 border border-ink-800 bg-ink-800 px-5 text-[11px] uppercase tracking-[0.18em] text-linen-100 transition-colors hover:bg-ink-700 sm:flex-none">
            {t.accept}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Le lien du pied de page qui rouvre la bannière, pour changer d'avis. */
export function ConsentLink({ label }: { label: string }) {
  return (
    <button type="button" onClick={() => window.dispatchEvent(new Event(CONSENT_OPEN_EVENT))}
      className="transition-colors hover:text-gold-300">
      {label}
    </button>
  );
}
