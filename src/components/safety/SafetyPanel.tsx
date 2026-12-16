"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { VisitView } from "@/lib/safety";
import { CODE_MIN, MANUAL_KINDS, TEST_ALERT_MINUTES, type ManualKind } from "@/lib/safety-shared";
import { VisitCard, day, hour } from "./VisitCard";

type Data = {
  now: string;
  today: VisitView[];
  upcoming: VisitView[];
  code: { set: boolean; setAt: string | null; lockedUntil: string | null; resetUntil: string | null };
  devices: { area: string; label: string; firstSeen: string; lastSeen: string }[];
  access: { at: string; area: string; outcome: string; device: string }[];
  test: { dueAt: string } | null;
  mail: { from: string | null; to: string; google: boolean };
};

const BTN = "min-h-12 flex-1 border px-4 text-[11px] uppercase tracking-[0.16em] transition-colors disabled:opacity-40";
const BTN_DARK = `${BTN} border-ink-800 bg-ink-800 text-linen-100`;
const BTN_LIGHT = `${BTN} border-ink-800/40 text-ink-800 hover:bg-linen-100`;
const INPUT = "min-h-11 w-full border border-ink-800/25 bg-white px-3 text-[0.95rem] text-ink-800 outline-none focus:border-gold-500";

const OUTCOMES: Record<string, string> = {
  ok: "Ouverture", bad: "Code inexact", locked: "Refusé (verrou)", new_device: "Nouvel appareil", not_set: "Code non créé",
  code_reset: "Code oublié : nouveau code",
};

/**
 * L'onglet Sécurité (11 décembre 2026) : « J'arrive », « Prolonger de
 * 30 min » et « Terminé » sur chaque visite du jour, « Ajouter une visite »,
 * le code de la page de suivi, les appareils, le journal des accès et
 * « Tester l'alerte ». Pensé pour le téléphone : /admin/securite l'ouvre
 * seul.
 */
export function SafetyPanel() {
  const router = useRouter();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/admin/safety", { cache: "no-store" }).catch(() => null);
    if (!res) { setError("Connexion perdue."); return; }
    if (res.status === 401) { router.push("/admin/login"); return; }
    if (!res.ok) { setError("Le serveur ne répond pas."); return; }
    setError(null);
    setData(await res.json());
  }, [router]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- lecture au montage
    void load();
    const t = window.setInterval(() => void load(), 60_000);
    return () => window.clearInterval(t);
  }, [load]);

  /* Pendant un essai, l'onglet fait tourner la vérification toutes les 20 secondes. */
  const testDue = data?.test?.dueAt ?? null;
  useEffect(() => {
    if (!testDue) return;
    const t = window.setInterval(async () => {
      await fetch("/api/admin/safety", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "tick" }) }).catch(() => null);
      await load();
    }, 20_000);
    return () => window.clearInterval(t);
  }, [testDue, load]);

  async function post(action: string, extra: Record<string, unknown> = {}, label = action): Promise<{ ok: boolean; error?: string; dueAt?: string }> {
    setBusy(label);
    setFlash(null);
    const res = await fetch("/api/admin/safety", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, ...extra }),
    }).catch(() => null);
    setBusy(null);
    if (!res) return { ok: false, error: "Connexion perdue. Réessayez." };
    const json = await res.json().catch(() => ({ ok: false }));
    if (res.ok) await load();
    return json;
  }

  if (!data) {
    return <p className="py-10 text-center text-ink-500">{error ?? "Chargement…"}</p>;
  }

  return (
    <div className="flex flex-col gap-12">
      {flash && <p role="status" className="border border-gold-300 bg-linen-50 px-4 py-3 text-[0.88rem] text-ink-800">{flash}</p>}
      {error && <p role="alert" className="text-[0.88rem] text-ink-800">{error}</p>}
      {!data.mail.google && (
        <p role="alert" className="border-l-4 border-ink-800 bg-linen-50 px-4 py-3 text-[0.9rem] text-ink-800">
          Le compte Google n&apos;est plus branché : aucun courriel du suivi ne peut partir, alertes comprises.
          Rebranchez-le dans l&apos;onglet Connexion.
        </p>
      )}

      <section>
        <h2 className="font-display text-3xl font-normal text-ink-800">Aujourd&apos;hui</h2>
        <p className="mt-1 text-[0.8rem] text-ink-500">{day(data.now)}</p>
        <div className="mt-5 flex flex-col gap-4">
          {data.today.length === 0 && <p className="text-[0.9rem] text-ink-500">Aucune visite aujourd&apos;hui.</p>}
          {data.today.map((v) => (
            <VisitCard key={v.key} v={v} withDate={false}>
              {v.status !== "cancelled" && !v.doneAt && (
                <div className="mt-5 flex flex-wrap gap-2">
                  <button type="button" className={BTN_LIGHT} disabled={Boolean(busy) || Boolean(v.arrivedAt)}
                    onClick={async () => { const r = await post("arrive", { key: v.key }, `arrive:${v.key}`); if (!r.ok) setFlash(r.error ?? "Échec."); }}>
                    {v.arrivedAt ? `Arrivé à ${hour(v.arrivedAt)}` : "J'arrive"}
                  </button>
                  <button type="button" className={BTN_LIGHT} disabled={Boolean(busy)}
                    onClick={async () => { const r = await post("extend", { key: v.key }, `extend:${v.key}`); if (!r.ok) setFlash(r.error ?? "Échec."); }}>
                    Prolonger de 30 min
                  </button>
                  <button type="button" className={BTN_DARK} disabled={Boolean(busy)}
                    onClick={async () => { const r = await post("done", { key: v.key }, `done:${v.key}`); if (!r.ok) setFlash(r.error ?? "Échec."); }}>
                    Terminé
                  </button>
                </div>
              )}
              {v.kind === "manual" && v.status !== "cancelled" && !v.doneAt && (
                <button type="button" className="mt-3 text-[0.78rem] text-ink-500 underline underline-offset-4" disabled={Boolean(busy)}
                  onClick={async () => { if (window.confirm("Annuler cette visite ?")) await post("cancel", { key: v.key }); }}>
                  Annuler cette visite
                </button>
              )}
            </VisitCard>
          ))}
        </div>
      </section>

      <AddVisit onAdd={async (visit) => {
        const r = await post("add", { visit }, "add");
        if (r.ok) setFlash("Visite ajoutée. Pour aujourd'hui, le courriel « Visite ajoutée aujourd'hui » part tout de suite.");
        return r;
      }} />

      {data.upcoming.length > 0 && (
        <section>
          <h2 className="font-display text-2xl font-normal text-ink-800">Les sept prochains jours</h2>
          <ul className="mt-4 divide-y divide-gold-300/40 border-y border-gold-300/40">
            {data.upcoming.map((v) => (
              <li key={v.key} className="py-3 text-[0.88rem] text-ink-700">
                <span>{day(v.startsAt)}</span>, {hour(v.startsAt)} – {hour(v.plannedEnd)} · {v.kindLabel}
                <span className="block text-ink-500">{v.clientName} · {v.address}{v.status === "cancelled" ? " · annulée" : ""}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <h2 className="font-display text-2xl font-normal text-ink-800">Tester l&apos;alerte</h2>
        <p className="mt-2 text-[0.88rem] leading-relaxed text-ink-500">
          Crée une fausse visite (« Client fictif », adresse fictive) dont l&apos;alerte part au bout de {TEST_ALERT_MINUTES} minutes
          à {data.mail.to}, sous l&apos;objet « [ESSAI] ALERTE NIVEX – séance non validée ». La fausse visite s&apos;efface dès l&apos;alerte partie.
          Gardez cet onglet ouvert pendant l&apos;essai.
        </p>
        {data.test ? (
          <p className="mt-4 text-[0.9rem] text-ink-800">Essai en cours : l&apos;alerte part vers {hour(data.test.dueAt)}.</p>
        ) : (
          <button type="button" className={`${BTN_LIGHT} mt-4 max-w-xs`} disabled={Boolean(busy)}
            onClick={async () => {
              const r = await post("test", {}, "test");
              setFlash(r.ok ? `Essai lancé : l'alerte part vers ${hour(r.dueAt ?? null)}.` : r.error ?? "Échec.");
            }}>
            Tester l&apos;alerte
          </button>
        )}
      </section>

      <CodeForm set={data.code.set} setAt={data.code.setAt} resetUntil={data.code.resetUntil}
        onSave={async (current, next) => post("code", { current, next }, "code")}
        onReset={async (next, again) => post("reset_code", { next, again }, "reset")} />

      <section>
        <h2 className="font-display text-2xl font-normal text-ink-800">Courriels du suivi</h2>
        <p className="mt-2 text-[0.88rem] leading-relaxed text-ink-500">
          Ils partent du compte Google branché{data.mail.from ? <> (<strong className="font-medium text-ink-800">{data.mail.from}</strong>)</> : null}, sous le nom
          « NIVEX Sécurité », vers <strong className="font-medium text-ink-800">{data.mail.to}</strong> seulement. Cette adresse est fixée dans le code
          et ne se règle pas ici.
        </p>
      </section>

      <section>
        <h2 className="font-display text-2xl font-normal text-ink-800">Appareils</h2>
        <ul className="mt-4 divide-y divide-gold-300/40 border-y border-gold-300/40 text-[0.86rem] text-ink-700">
          {data.devices.length === 0 && <li className="py-3 text-ink-500">Aucun appareil noté pour l&apos;instant.</li>}
          {data.devices.map((d, i) => (
            <li key={i} className="flex flex-wrap justify-between gap-2 py-3">
              <span>{d.label} · {d.area === "admin" ? "admin" : "page de suivi"}</span>
              <span className="text-ink-500">vu le {stamp(d.lastSeen)}</span>
            </li>
          ))}
        </ul>
        <button type="button" className={`${BTN_DARK} mt-4 max-w-sm`} disabled={Boolean(busy)}
          onClick={async () => {
            if (!window.confirm("Déconnecter tous les appareils, celui-ci compris ? L'admin et la page de suivi devront être rouverts.")) return;
            const r = await post("revoke_all", {}, "revoke");
            if (r.ok) router.push("/admin/login");
          }}>
          Déconnecter tous les appareils
        </button>
      </section>

      <section>
        <h2 className="font-display text-2xl font-normal text-ink-800">Journal des accès</h2>
        <ul className="mt-4 divide-y divide-gold-300/40 border-y border-gold-300/40 text-[0.84rem] text-ink-700">
          {data.access.length === 0 && <li className="py-3 text-ink-500">Aucun accès noté pour l&apos;instant.</li>}
          {data.access.map((a, i) => (
            <li key={i} className="flex flex-wrap justify-between gap-2 py-2.5">
              <span>{OUTCOMES[a.outcome] ?? a.outcome} · {a.area === "admin" ? "admin" : "page de suivi"}</span>
              <span className="text-ink-500">{a.device} · {stamp(a.at)}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function stamp(iso: string): string {
  return new Intl.DateTimeFormat("fr-CA", { timeZone: "America/Toronto", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })
    .format(new Date(iso));
}

function todayKey(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto" }).format(new Date());
}

function AddVisit({ onAdd }: { onAdd: (v: Record<string, string>) => Promise<{ ok: boolean; error?: string }> }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ kind: "prospect" as ManualKind | string, date: "", start: "", end: "", address: "", name: "", phone: "", note: "" });
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setF((x) => ({ ...x, [k]: e.target.value }));

  if (!open) {
    return (
      <section>
        <button type="button" className={`${BTN_DARK} max-w-xs`} onClick={() => { setOpen(true); setF((x) => ({ ...x, date: x.date || todayKey() })); }}>
          Ajouter une visite
        </button>
      </section>
    );
  }
  return (
    <section>
      <h2 className="font-display text-2xl font-normal text-ink-800">Ajouter une visite</h2>
      <p className="mt-1 text-[0.84rem] text-ink-500">Pour un rendez-vous qui ne passe pas par le site : prospect, boutique, nettoyeur.</p>
      <form className="mt-4 grid gap-3 sm:grid-cols-2" onSubmit={async (e) => {
        e.preventDefault();
        setError(null);
        const r = await onAdd(f);
        if (r.ok) { setOpen(false); setF({ kind: "prospect", date: "", start: "", end: "", address: "", name: "", phone: "", note: "" }); }
        else setError(r.error ?? "Échec.");
      }}>
        <label className="text-[0.8rem] text-ink-700">Type
          <select className={INPUT} value={f.kind} onChange={set("kind")}>
            {Object.entries(MANUAL_KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </label>
        <label className="text-[0.8rem] text-ink-700">Date<input type="date" className={INPUT} value={f.date} onChange={set("date")} required /></label>
        <label className="text-[0.8rem] text-ink-700">Début<input type="time" className={INPUT} value={f.start} onChange={set("start")} required /></label>
        <label className="text-[0.8rem] text-ink-700">Fin<input type="time" className={INPUT} value={f.end} onChange={set("end")} required /></label>
        <label className="text-[0.8rem] text-ink-700 sm:col-span-2">Adresse complète<input className={INPUT} value={f.address} onChange={set("address")} required /></label>
        <label className="text-[0.8rem] text-ink-700">Nom de la personne<input className={INPUT} value={f.name} onChange={set("name")} required /></label>
        <label className="text-[0.8rem] text-ink-700">Téléphone<input type="tel" className={INPUT} value={f.phone} onChange={set("phone")} required /></label>
        <label className="text-[0.8rem] text-ink-700 sm:col-span-2">Note (facultatif)<input className={INPUT} value={f.note} onChange={set("note")} /></label>
        {error && <p role="alert" className="text-[0.85rem] text-ink-800 sm:col-span-2">{error}</p>}
        <div className="flex gap-2 sm:col-span-2">
          <button type="submit" className={BTN_DARK}>Ajouter</button>
          <button type="button" className={BTN_LIGHT} onClick={() => setOpen(false)}>Fermer</button>
        </div>
      </form>
    </section>
  );
}

function CodeForm({ set, setAt, resetUntil, onSave, onReset }: {
  set: boolean; setAt: string | null; resetUntil: string | null;
  onSave: (current: string, next: string) => Promise<{ ok: boolean; error?: string }>;
  onReset: (next: string, again: string) => Promise<{ ok: boolean; error?: string }>;
}) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const ref = useRef<HTMLElement>(null);
  /* « Code oublié » : au retour de Google, le formulaire sans ancien code. */
  const resetting = Boolean(set && resetUntil);
  useEffect(() => { if (resetting) ref.current?.scrollIntoView({ block: "start" }); }, [resetting]);
  return (
    <section ref={ref} id="code-suivi">
      <h2 className="font-display text-2xl font-normal text-ink-800">Code de la page de suivi</h2>
      <p className="mt-2 text-[0.88rem] leading-relaxed text-ink-500">
        La page <a className="text-gold-600 underline underline-offset-4" href="/suivi" target="_blank" rel="noreferrer">/suivi</a> s&apos;ouvre avec ce code.
        {set ? ` Créé ou changé le ${setAt ? stamp(setAt) : "—"}.` : " Aucun code n'est encore créé."}
        {set && !resetting ? " Pour le changer, l'ancien est demandé." : ""}
        {" "}Au moins {CODE_MIN} caractères. Il n&apos;est gardé que sous forme d&apos;empreinte : personne ne peut le relire, pas même ici.
      </p>
      {resetting && (
        <p role="status" className="mt-4 max-w-md border-l-4 border-gold-500 bg-linen-50 px-4 py-3 text-[0.88rem] text-ink-800">
          Identité confirmée avec Google. Créez le nouveau code avant {hour(resetUntil!)} : l&apos;ancien cessera de fonctionner
          et les pages de suivi ouvertes se refermeront.
        </p>
      )}
      <form className="mt-4 grid max-w-md gap-3" onSubmit={async (e) => {
        e.preventDefault();
        setMsg(null);
        if (next !== again) { setMsg("Les deux nouveaux codes ne sont pas identiques."); return; }
        const r = resetting ? await onReset(next, again) : await onSave(current, next);
        setMsg(r.ok
          ? resetting
            ? "Nouveau code enregistré. L'ancien ne fonctionne plus, les pages de suivi ouvertes se sont refermées, et un courriel est parti à l'adresse du suivi."
            : "Code enregistré. Les pages de suivi ouvertes se sont refermées."
          : r.error ?? "Échec.");
        if (r.ok) { setCurrent(""); setNext(""); setAgain(""); }
      }}>
        {set && !resetting && <label className="text-[0.8rem] text-ink-700">Ancien code<input type="password" autoComplete="current-password" className={INPUT} value={current} onChange={(e) => setCurrent(e.target.value)} required /></label>}
        <label className="text-[0.8rem] text-ink-700">Nouveau code<input type="password" autoComplete="new-password" minLength={CODE_MIN} className={INPUT} value={next} onChange={(e) => setNext(e.target.value)} required /></label>
        <label className="text-[0.8rem] text-ink-700">Nouveau code, encore<input type="password" autoComplete="new-password" minLength={CODE_MIN} className={INPUT} value={again} onChange={(e) => setAgain(e.target.value)} required /></label>
        <button type="submit" className={`${BTN_DARK} max-w-xs`}>{resetting ? "Enregistrer le nouveau code" : set ? "Changer le code" : "Créer le code"}</button>
        {msg && <p role="status" className="text-[0.85rem] text-ink-800">{msg}</p>}
      </form>
      {set && !resetting && (
        <p className="mt-4 max-w-md text-[0.85rem] leading-relaxed text-ink-500">
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- le détour OAuth quitte l'application */}
          <a href="/api/auth/google?pour=code-suivi" className="text-gold-600 underline underline-offset-4">Code oublié</a>
          {" "}: vous confirmez votre identité avec Google, comme pour entrer dans l&apos;admin, puis vous créez un nouveau code.
        </p>
      )}
    </section>
  );
}
