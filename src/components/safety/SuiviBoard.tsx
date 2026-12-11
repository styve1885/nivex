"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { VisitView } from "@/lib/safety";
import { IDLE_MINUTES } from "@/lib/safety-shared";
import { VisitCard } from "./VisitCard";

type Board = { now: string; today: VisitView[]; upcoming: VisitView[]; history: VisitView[] };

const REFRESH_MS = 60_000;

/**
 * La page de suivi, en lecture seule (11 décembre 2026). Le code d'abord ;
 * ensuite les visites du jour et à venir, puis l'historique, relues chaque
 * minute. Dix minutes sans toucher la page la reverrouillent.
 */
export function SuiviBoard() {
  const [board, setBoard] = useState<Board | null>(null);
  const [locked, setLocked] = useState<boolean | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const lastActivity = useRef(0);
  const touched = useRef(false);

  const lock = useCallback(async () => {
    setBoard(null);
    setLocked(true);
    await fetch("/api/suivi/logout", { method: "POST" }).catch(() => undefined);
  }, []);

  const load = useCallback(async (active: boolean) => {
    const res = await fetch(`/api/suivi/data${active ? "?active=1" : ""}`, { cache: "no-store" }).catch(() => null);
    if (!res) { setError("Connexion perdue. La page réessaie toute seule."); return; }
    if (res.status === 401) { setBoard(null); setLocked(true); return; }
    if (!res.ok) { setError("Le serveur ne répond pas. La page réessaie toute seule."); return; }
    setError(null);
    setLocked(false);
    setBoard(await res.json());
  }, []);

  /* Première lecture : une session encore ouverte montre la page tout de suite. */
  useEffect(() => {
    lastActivity.current = Date.now();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- lecture unique au montage
    void load(false);
  }, [load]);

  /* L'activité de la personne prolonge la session ; le rafraîchissement, non. */
  useEffect(() => {
    if (locked !== false) return;
    const mark = () => { lastActivity.current = Date.now(); touched.current = true; };
    const events = ["pointerdown", "keydown", "scroll", "touchstart"] as const;
    events.forEach((e) => window.addEventListener(e, mark, { passive: true }));
    const timer = window.setInterval(() => {
      if (Date.now() - lastActivity.current >= IDLE_MINUTES * 60_000) { void lock(); return; }
      const active = touched.current;
      touched.current = false;
      void load(active);
    }, REFRESH_MS);
    return () => {
      events.forEach((e) => window.removeEventListener(e, mark));
      window.clearInterval(timer);
    };
  }, [locked, load, lock]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await fetch("/api/suivi/login", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code }),
    }).catch(() => null);
    setBusy(false);
    setCode("");
    if (!res) { setError("Connexion impossible. Réessayez."); return; }
    if (res.ok) { lastActivity.current = Date.now(); await load(true); return; }
    const data = await res.json().catch(() => ({}));
    if (data.error === "locked") {
      const until = data.until ? new Intl.DateTimeFormat("fr-CA", { timeZone: "America/Toronto", hour: "numeric", minute: "2-digit" }).format(new Date(data.until)) : null;
      setError(`Trop de codes inexacts. La page est fermée${until ? ` jusqu'à ${until}` : " pour 15 minutes"}.`);
    } else if (data.error === "not_set") {
      setError("Le code n'a pas encore été créé dans l'espace artisan.");
    } else {
      setError("Code inexact.");
    }
  }

  if (locked === null) {
    return <main className="mx-auto max-w-3xl px-4 py-16 text-center text-ink-500 sm:px-6">Chargement…</main>;
  }

  if (locked) {
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-4 py-16 sm:px-6">
        <div className="paper border border-gold-300/50 bg-linen-50 p-8">
          <p className="text-[10px] uppercase tracking-[0.26em] text-gold-600">NIVEX</p>
          <h1 className="mt-2 font-display text-3xl font-normal text-ink-800">Suivi de sécurité</h1>
          <p className="mt-3 text-[0.88rem] leading-relaxed text-ink-500">Entrez le code pour voir les visites. La page se reverrouille après {IDLE_MINUTES} minutes sans activité.</p>
          <form onSubmit={submit} className="mt-6 flex flex-col gap-3">
            <label htmlFor="code" className="text-[0.8rem] text-ink-700">Code</label>
            <input id="code" type="password" autoComplete="current-password" value={code} onChange={(e) => setCode(e.target.value)}
              className="min-h-12 border border-ink-800/30 bg-white px-3 text-base text-ink-800 outline-none focus:border-gold-500" required />
            <button type="submit" disabled={busy || !code}
              className="min-h-12 border border-ink-800 bg-ink-800 text-[11px] uppercase tracking-[0.18em] text-linen-100 disabled:opacity-50">
              {busy ? "Vérification…" : "Ouvrir"}
            </button>
            {error && <p role="alert" className="text-[0.85rem] text-ink-800">{error}</p>}
          </form>
        </div>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-gold-300/40 pb-6">
        <div>
          <p className="text-[10px] uppercase tracking-[0.26em] text-gold-600">NIVEX</p>
          <h1 className="font-display text-3xl font-normal text-ink-800">Suivi de sécurité</h1>
          {board && <p className="mt-1 text-[0.8rem] text-ink-500">Mis à jour à {new Intl.DateTimeFormat("fr-CA", { timeZone: "America/Toronto", hour: "numeric", minute: "2-digit" }).format(new Date(board.now))}, relu chaque minute.</p>}
        </div>
        <button type="button" onClick={() => void lock()}
          className="min-h-11 border border-ink-800/40 px-4 text-[11px] uppercase tracking-[0.18em] text-ink-800">Verrouiller</button>
      </header>
      {error && <p role="alert" className="mt-4 text-[0.85rem] text-ink-800">{error}</p>}
      {board && (
        <>
          <Section title="Aujourd'hui" empty="Aucune visite aujourd'hui." list={board.today} withDate={false} />
          <Section title="À venir" empty="Aucune visite prévue dans les 60 prochains jours." list={board.upcoming} />
          <Section title="Historique" empty="Aucune visite passée." list={board.history} />
        </>
      )}
    </main>
  );
}

function Section({ title, list, empty, withDate = true }: { title: string; list: VisitView[]; empty: string; withDate?: boolean }) {
  return (
    <section className="mt-10">
      <h2 className="font-display text-2xl font-normal text-ink-800">{title}</h2>
      <div className="mt-4 flex flex-col gap-3">
        {list.length ? list.map((v) => <VisitCard key={v.key} v={v} withDate={withDate} />)
          : <p className="text-[0.88rem] text-ink-500">{empty}</p>}
      </div>
    </section>
  );
}
