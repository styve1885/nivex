"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { parseDollars, dollarsText } from "./inputs";
import {
  CATEGORY_LABELS, METHOD_LABELS_FR, PROVENANCE_LABELS, REVENUE_METHODS, REVENUE_SERVICES, SERVICE_LABELS, STATUS_LABELS_FR,
  monthLabel, monthlyHistory, money, needsCompletion, netCents,
  type ClientRow, type Entry, type RevenueCategory, type RevenueData, type RevenueMethod, type RevenueService,
} from "@/lib/revenue-shared";

/**
 * L'onglet « Revenus par client » (27 décembre 2026) : ce que chaque client a
 * rapporté depuis le début, les totaux, la provenance, la fiche de chaque
 * client mois par mois, les séances à compléter, les paiements ajoutés à la
 * main, l'export du mois. Tout se lit sur /api/admin/revenue, derrière la
 * session de l'artisan.
 */

type Data = RevenueData & { tz: string };
type Filter = "all" | RevenueCategory | "partenaires";
type SortKey = "name" | "category" | "totalCents" | "monthCents" | "yearCents" | "sessions" | "firstAt" | "lastAt" | "avgPerMonthCents" | "formula" | "upcomingCents";

const ERRORS: Record<string, string> = {
  unauthorized: "Votre session a expiré : reconnectez-vous.",
  invalid: "Un champ est mal rempli.",
  not_found: "Introuvable : rechargez la page.",
  source_paid: "Ce paiement vient de sa facture ou de sa commande : retirez-le dans l'onglet Factures ou Collectes.",
  bonus_paid: "La prime de ce client est versée : retirez d'abord le versement dans l'onglet Partenaires.",
};

const input = "mt-1 block w-full border border-gold-300 bg-linen-50 px-3 py-2 text-[0.9rem] normal-case tracking-normal text-ink-800";
const label = "block text-[10px] uppercase tracking-[0.16em] text-ink-400";
const small = "border px-3 py-1.5 text-[10px] uppercase tracking-[0.14em] transition-colors disabled:opacity-40";
const dateFr = (iso: string | null) => (iso ? new Intl.DateTimeFormat("fr-CA", { timeZone: "America/Toronto", day: "numeric", month: "short", year: "numeric" }).format(new Date(iso)) : "—");
const pct = (part: number, all: number) => (all > 0 ? `${Math.round((part / all) * 100)} %` : "—");

async function post(body: unknown): Promise<string | null> {
  try {
    const res = await fetch("/api/admin/revenue", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (res.ok) return null;
    const d = await res.json().catch(() => null);
    return res.status === 401 ? ERRORS.unauthorized : ERRORS[String(d?.error ?? "")] ?? "Le geste n'a pas abouti. Réessayez.";
  } catch {
    return "Le serveur ne répond pas. Réessayez.";
  }
}

async function readRevenue(): Promise<Data | null> {
  try {
    const res = await fetch("/api/admin/revenue", { cache: "no-store" });
    const d = await res.json();
    return res.ok && d.ok ? (d.data as Data) : null;
  } catch {
    return null;
  }
}

export function RevenuePanel() {
  const [data, setData] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    const d = await readRevenue();
    if (d) setData(d);
    setFailed(!d);
  }, []);
  useEffect(() => {
    let abandoned = false;
    readRevenue().then((d) => {
      if (abandoned) return;
      if (d) setData(d);
      setFailed(!d);
    });
    return () => { abandoned = true; };
  }, []);

  if (failed && !data) return <p className="py-16 text-center text-[0.9rem] text-[#8E332C]">Les revenus n&apos;ont pas pu être lus. Rechargez la page.</p>;
  if (!data) return <p className="py-16 text-center text-[0.9rem] text-ink-400">Lecture des revenus…</p>;
  return <Revenue data={data} reload={load} />;
}

function Revenue({ data, reload }: { data: Data; reload: () => Promise<void> }) {
  const [adding, setAdding] = useState(false);
  const [csvMonth, setCsvMonth] = useState(data.month);
  const t = data.totals;
  const todo = useMemo(() => data.entries.filter((e) => needsCompletion(e)).sort((a, b) => a.date.localeCompare(b.date)), [data.entries]);
  const months = useMemo(() => {
    const out: string[] = [];
    const start = (data.since ?? `${data.month}-01`).slice(0, 7);
    let [y, m] = data.month.split("-").map(Number);
    for (let i = 0; i < 36; i++) {
      const k = `${y}-${String(m).padStart(2, "0")}`;
      out.push(k);
      if (k <= start) break;
      m -= 1;
      if (m === 0) { m = 12; y -= 1; }
    }
    return out;
  }, [data.since, data.month]);

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <p className="max-w-xl text-[0.88rem] font-light leading-relaxed text-ink-500">
          Ce que chaque client a rapporté depuis le début. Le total ne compte que l&apos;argent encaissé ; ce qui est prévu ou à encaisser se lit à part, dans « À venir ». Les pourboires sont comptés à part. Montants avant taxes.
        </p>
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-[10px] uppercase tracking-[0.16em] text-ink-400">
            Export du mois
            <select value={csvMonth} onChange={(e) => setCsvMonth(e.target.value)} className="mt-1 block border border-gold-300 bg-linen-50 px-2 py-2 text-[0.85rem] normal-case tracking-normal text-ink-800">
              {months.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}
            </select>
          </label>
          <a href={`/api/admin/revenue?csv=${csvMonth}`} className={`${small} border-gold-300 py-2.5 text-ink-600 hover:border-gold-500`}>CSV</a>
          {!adding && (
            <button type="button" onClick={() => setAdding(true)}
              className="bg-ink-800 px-5 py-2.5 text-[10px] uppercase tracking-[0.16em] text-linen-50 hover:bg-ink-700">Ajouter un paiement</button>
          )}
        </div>
      </div>

      {adding && <div className="mt-6"><PaymentForm data={data} onClose={() => setAdding(false)} onSaved={reload} /></div>}

      {/* — Les totaux — */}
      <div className="mt-8 grid gap-px border border-gold-300/60 bg-gold-300/60 sm:grid-cols-3">
        <Tile title="Depuis le début" cents={t.allCents} hint={data.since ? `depuis ${monthLabel(data.since.slice(0, 7))}` : undefined} />
        <Tile title="Ce mois-ci" cents={t.monthCents} hint={monthLabel(data.month)} />
        <Tile title="Cette année" cents={t.yearCents} hint={data.year} />
      </div>
      <dl className="mt-4 grid gap-x-8 gap-y-2 text-[0.85rem] text-ink-600 sm:grid-cols-2 lg:grid-cols-4">
        <Fact k="À venir" v={money(t.upcomingCents)} sub={`dont ${money(t.dueCents)} à encaisser`} />
        <Fact k="Pourboires" v={money(t.tipsCents)} sub="à part du total" />
        <Fact k="Net après Square" v={money(t.netCents)} sub="frais de 1,5 % déduits" />
        <Fact k="Clients" v={String(data.clients.length)} />
      </dl>

      <div className="mt-8 grid gap-8 lg:grid-cols-2">
        <section>
          <h3 className="font-display text-xl text-ink-800">Par catégorie</h3>
          <ul className="mt-3 divide-y divide-gold-300/50 border-y border-gold-300/50 text-[0.88rem]">
            {(Object.keys(CATEGORY_LABELS) as RevenueCategory[]).map((c) => (
              <li key={c} className="flex justify-between gap-4 py-2">
                <span className="text-ink-600">{CATEGORY_LABELS[c]}</span>
                <span className="tabular-nums text-ink-800">{money(t.byCategory[c])} <span className="text-ink-400">· {pct(t.byCategory[c], t.allCents)}</span></span>
              </li>
            ))}
            <li className="flex justify-between gap-4 py-2">
              <span className="text-ink-600">Dont apportés par un partenaire</span>
              <span className="tabular-nums text-ink-800">{money(t.partnerCents)} <span className="text-ink-400">· {pct(t.partnerCents, t.allCents)}</span></span>
            </li>
          </ul>
        </section>
        <section>
          <h3 className="font-display text-xl text-ink-800">Par provenance</h3>
          {t.byProvenance.length === 0 ? <p className="mt-3 text-[0.88rem] text-ink-400">Rien d&apos;encaissé pour le moment.</p> : (
            <ul className="mt-3 divide-y divide-gold-300/50 border-y border-gold-300/50 text-[0.88rem]">
              {t.byProvenance.map((p) => (
                <li key={p.key} className="flex justify-between gap-4 py-2">
                  <span className="text-ink-600">{PROVENANCE_LABELS[p.key]} <span className="text-ink-400">· {p.clients} client{p.clients > 1 ? "s" : ""}</span></span>
                  <span className="tabular-nums text-ink-800">{money(p.cents)} <span className="text-ink-400">· {pct(p.cents, t.allCents)}</span></span>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-2 text-[0.78rem] font-light text-ink-400">D&apos;après le lien de recommandation, la réponse « Comment avez-vous connu NIVEX ? », puis la mesure du navigateur ; un client lié à un partenaire compte pour le partenaire.</p>
        </section>
      </div>

      {todo.length > 0 && <ToComplete entries={todo} clients={data.clients} reload={reload} />}

      <ClientsTable data={data} reload={reload} />

      {data.partners.length > 0 && (
        <section className="mt-12">
          <h3 className="font-display text-xl text-ink-800">Partenaires</h3>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-[0.85rem]">
              <thead className="text-[10px] uppercase tracking-[0.14em] text-ink-400">
                <tr><th className="py-2 pr-3 font-normal">Partenaire</th><th className="py-2 pr-3 font-normal">Clients apportés</th><th className="py-2 pr-3 text-right font-normal">Encaissé</th><th className="py-2 pr-3 text-right font-normal">Primes à verser</th><th className="py-2 pr-3 text-right font-normal">Primes versées</th><th className="py-2 text-right font-normal">Net</th></tr>
              </thead>
              <tbody className="divide-y divide-gold-300/50 border-y border-gold-300/50">
                {data.partners.map((p) => (
                  <tr key={p.partnerId}>
                    <td className="py-2 pr-3 text-ink-800">{p.name}</td>
                    <td className="py-2 pr-3 tabular-nums">{p.clients}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{money(p.collectedCents)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{money(p.bonusDueCents)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{money(p.bonusPaidCents)}</td>
                    <td className="py-2 text-right tabular-nums text-ink-800">{money(p.netCents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-[0.78rem] font-light text-ink-400">Net : l&apos;encaissé des clients apportés, moins les primes à verser et versées.</p>
        </section>
      )}

      <Journal />
    </div>
  );
}

function Tile({ title, cents, hint }: { title: string; cents: number; hint?: string }) {
  return (
    <div className="bg-linen-50 px-5 py-5">
      <p className={label}>{title}</p>
      <p className="mt-2 font-display text-3xl tabular-nums text-ink-800">{money(cents)}</p>
      {hint && <p className="mt-1 text-[0.78rem] text-ink-400">{hint}</p>}
    </div>
  );
}

function Fact({ k, v, sub }: { k: string; v: string; sub?: string }) {
  return (
    <div>
      <dt className={label}>{k}</dt>
      <dd className="mt-1 tabular-nums text-ink-800">{v}{sub && <span className="ml-2 text-[0.78rem] text-ink-400">{sub}</span>}</dd>
    </div>
  );
}

/* ============================ À compléter ============================ */

function ToComplete({ entries, clients, reload }: { entries: Entry[]; clients: ClientRow[]; reload: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const names = new Map(clients.map((c) => [c.key, c.name]));
  const shown = open ? entries : entries.slice(0, 5);
  return (
    <section className="mt-12 border border-gold-300 bg-linen-50 px-5 py-5">
      <h3 className="font-display text-xl text-ink-800">À compléter <span className="text-ink-400">· {entries.length}</span></h3>
      <p className="mt-1 text-[0.85rem] font-light text-ink-500">Les séances passées dont le paiement n&apos;est pas noté, ou qui n&apos;ont pas de montant. Notez-les payées, corrigez le montant, ou retirez celles qui ne seront pas payées.</p>
      <ul className="mt-4 divide-y divide-gold-300/50 border-y border-gold-300/50">
        {shown.map((e) => <EntryLine key={e.key} e={e} who={names.get(e.clientKey) ?? e.clientName} reload={reload} />)}
      </ul>
      {entries.length > 5 && (
        <button type="button" onClick={() => setOpen(!open)} className="mt-3 text-[0.8rem] text-gold-600 underline underline-offset-4">
          {open ? "Replier" : `Voir les ${entries.length}`}
        </button>
      )}
    </section>
  );
}

/* ============================ Les clients ============================ */

const COLUMNS: { key: SortKey; label: string; right?: boolean }[] = [
  { key: "name", label: "Client" },
  { key: "category", label: "Catégorie" },
  { key: "totalCents", label: "Total", right: true },
  { key: "monthCents", label: "Ce mois", right: true },
  { key: "yearCents", label: "Cette année", right: true },
  { key: "sessions", label: "Séances", right: true },
  { key: "firstAt", label: "Première" },
  { key: "lastAt", label: "Dernière" },
  { key: "avgPerMonthCents", label: "Moy. / mois", right: true },
  { key: "formula", label: "Formule" },
  { key: "upcomingCents", label: "À venir", right: true },
];

function ClientsTable({ data, reload }: { data: Data; reload: () => Promise<void> }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: "totalCents", desc: true });
  const [openKey, setOpenKey] = useState<string | null>(null);
  const rows = useMemo(() => {
    const s = search.trim().toLowerCase();
    const list = data.clients.filter((c) =>
      (filter === "all" || (filter === "partenaires" ? Boolean(c.partnerId) : c.category === filter))
      && (!s || c.name.toLowerCase().includes(s) || (c.email ?? "").includes(s) || c.formula.toLowerCase().includes(s)));
    const val = (c: ClientRow) => (sort.key === "category" ? CATEGORY_LABELS[c.category] : c[sort.key]);
    return [...list].sort((a, b) => {
      const x = val(a) ?? "", y = val(b) ?? "";
      const r = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "fr");
      return sort.desc ? -r : r;
    });
  }, [data.clients, filter, search, sort]);
  const FILTERS: [Filter, string][] = [["all", "Tous"], ["particulier", "Particuliers"], ["abonne", "Abonnés"], ["entreprise", "Entreprises"], ["partenaires", "Partenaires"]];

  return (
    <section className="mt-12">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h3 className="font-display text-2xl text-ink-800">Revenus par client</h3>
        <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Chercher un client"
          aria-label="Chercher un client" className="w-full max-w-xs border border-gold-300 bg-linen-50 px-3 py-2 text-[0.88rem] text-ink-800 sm:w-64" />
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {FILTERS.map(([k, l]) => (
          <button key={k} type="button" onClick={() => setFilter(k)} aria-pressed={filter === k}
            className={`${small} ${filter === k ? "border-ink-800 bg-ink-800 text-linen-50" : "border-gold-300 text-ink-500 hover:border-gold-500"}`}>{l}</button>
        ))}
      </div>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[1040px] text-left text-[0.85rem]">
          <thead className="text-[10px] uppercase tracking-[0.14em] text-ink-400">
            <tr>
              {COLUMNS.map((c) => (
                <th key={c.key} className={`py-2 pr-3 font-normal ${c.right ? "text-right" : ""}`}
                  aria-sort={sort.key === c.key ? (sort.desc ? "descending" : "ascending") : "none"}>
                  <button type="button" onClick={() => setSort({ key: c.key, desc: sort.key === c.key ? !sort.desc : c.right === true })}
                    className={`uppercase tracking-[0.14em] hover:text-ink-700 ${sort.key === c.key ? "text-ink-800" : ""}`}>
                    {c.label}{sort.key === c.key ? (sort.desc ? " ↓" : " ↑") : ""}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-gold-300/50 border-y border-gold-300/50">
            {rows.map((c) => (
              <ClientRowView key={c.key} c={c} data={data} open={openKey === c.key} onToggle={() => setOpenKey(openKey === c.key ? null : c.key)} reload={reload} />
            ))}
          </tbody>
        </table>
      </div>
      {rows.length === 0 && <p className="py-8 text-center text-[0.9rem] text-ink-400">Aucun client ne correspond.</p>}
    </section>
  );
}

function ClientRowView({ c, data, open, onToggle, reload }: { c: ClientRow; data: Data; open: boolean; onToggle: () => void; reload: () => Promise<void> }) {
  return (
    <>
      <tr className={`cursor-pointer hover:bg-linen-50 ${open ? "bg-linen-50" : ""}`} onClick={onToggle}>
        <td className="py-2 pr-3">
          <button type="button" aria-expanded={open} className="text-left text-ink-800 underline-offset-4 hover:underline">{c.name}</button>
          {c.partnerName && <span className="block text-[0.75rem] text-ink-400">par {c.partnerName}</span>}
        </td>
        <td className="py-2 pr-3 text-ink-600">{CATEGORY_LABELS[c.category]}</td>
        <td className="py-2 pr-3 text-right tabular-nums text-ink-800">{money(c.totalCents)}</td>
        <td className="py-2 pr-3 text-right tabular-nums">{money(c.monthCents)}</td>
        <td className="py-2 pr-3 text-right tabular-nums">{money(c.yearCents)}</td>
        <td className="py-2 pr-3 text-right tabular-nums">{c.sessions}</td>
        <td className="py-2 pr-3 whitespace-nowrap">{dateFr(c.firstAt)}</td>
        <td className="py-2 pr-3 whitespace-nowrap">{dateFr(c.lastAt)}</td>
        <td className="py-2 pr-3 text-right tabular-nums">{money(c.avgPerMonthCents)}</td>
        <td className="py-2 pr-3 text-ink-600">{c.formula}</td>
        <td className="py-2 text-right tabular-nums text-ink-500">{c.upcomingCents ? money(c.upcomingCents) : "—"}</td>
      </tr>
      {open && (
        <tr>
          <td colSpan={COLUMNS.length} className="bg-linen-50 pb-6 pt-2">
            {/* Collée à gauche et à la largeur de l'écran : au téléphone, le tableau défile, pas la fiche. */}
            <div className="sticky left-0 w-[min(100%,calc(100vw-3rem))] px-4">
              <ClientSheet c={c} data={data} reload={reload} />
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

/* ============================ La fiche d'un client ============================ */

function ClientSheet({ c, data, reload }: { c: ClientRow; data: Data; reload: () => Promise<void> }) {
  const entries = data.entries.filter((e) => e.clientKey === c.key);
  const history = monthlyHistory(entries, data.tz);
  return (
    <div className="grid gap-8 lg:grid-cols-[18rem_1fr]">
      <div>
        <dl className="space-y-3 text-[0.85rem]">
          {c.email && <Fact k="Courriel" v={c.email} />}
          <Fact k="Provenance" v={PROVENANCE_LABELS[c.provenance]} />
          {c.tipsCents > 0 && <Fact k="Pourboires" v={money(c.tipsCents)} />}
        </dl>
        {c.email && c.category !== "entreprise" && <BroughtBy c={c} choices={data.partnerChoices} reload={reload} />}
        <h4 className={`${label} mt-6`}>Mois par mois</h4>
        {history.length === 0 ? <p className="mt-2 text-[0.85rem] text-ink-400">Rien d&apos;encaissé pour le moment.</p> : (
          <ul className="mt-2 divide-y divide-gold-300/50 border-y border-gold-300/50 text-[0.85rem]">
            {history.map((h) => (
              <li key={h.month} className="flex justify-between gap-3 py-1.5">
                <span className="text-ink-600">{monthLabel(h.month)}</span>
                <span className="tabular-nums text-ink-800">{money(h.cents)}{h.tipsCents > 0 && <span className="text-ink-400"> + {money(h.tipsCents)}</span>}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div>
        <h4 className={label}>Paiements et séances</h4>
        <ul className="mt-2 divide-y divide-gold-300/50 border-y border-gold-300/50">
          {entries.map((e) => <EntryLine key={e.key} e={e} reload={reload} />)}
        </ul>
      </div>
    </div>
  );
}

function BroughtBy({ c, choices, reload }: { c: ClientRow; choices: { id: string; name: string }[]; reload: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function change(partnerId: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/partners", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "client.set", client: { email: c.email, name: c.name, partnerId: partnerId || null } }),
      });
      const d = await res.json().catch(() => null);
      if (!res.ok) setError(ERRORS[String(d?.error ?? "")] ?? "Le lien n'a pas pu être enregistré.");
      else await reload();
    } finally {
      setBusy(false);
    }
  }
  const options = c.partnerId && !choices.some((p) => p.id === c.partnerId) ? [...choices, { id: c.partnerId, name: c.partnerName ?? "Partenaire inactif" }] : choices;
  return (
    <label className={`${label} mt-4`}>
      Apporté par
      <select value={c.partnerId ?? ""} disabled={busy} onChange={(e) => change(e.target.value)} className={input}>
        <option value="">Aucun partenaire</option>
        {options.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
      {error && <span className="mt-1 block normal-case tracking-normal text-[#8E332C]">{error}</span>}
    </label>
  );
}

/* ============================ Une entrée ============================ */

const ACTIONS_FR: Record<string, string> = {
  create: "créé", update: "modifié", cancel: "retiré", restore: "remis", paid: "noté payé", unpaid: "noté non payé", reset: "correction retirée",
};

function EntryLine({ e, who, reload }: { e: Entry; who?: string; reload: () => Promise<void> }) {
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [log, setLog] = useState<{ at: string; action: string }[] | null>(null);
  async function act(body: unknown) {
    setBusy(true);
    setError(null);
    const err = await post(body);
    setBusy(false);
    if (err) setError(err);
    else await reload();
  }
  async function showLog() {
    if (log) { setLog(null); return; }
    const res = await fetch(`/api/admin/revenue?log=${encodeURIComponent(e.key)}`, { cache: "no-store" }).catch(() => null);
    const d = await res?.json().catch(() => null);
    setLog(d?.ok ? d.log : []);
  }
  const tone = e.status === "paid" ? "text-ink-800" : e.status === "cancelled" ? "text-ink-400 line-through" : "text-ink-500";
  const paymentId = e.manual ? e.key.slice(2) : null;
  return (
    <li className="py-3 text-[0.85rem]">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <div className="min-w-0">
          {who && <p className="text-ink-800">{who}</p>}
          <p className={who ? "text-ink-500" : "text-ink-800"}>{e.label}</p>
          <p className="text-[0.75rem] text-ink-400">
            {dateFr(e.date)} · {STATUS_LABELS_FR[e.status]}{e.status === "paid" && e.paidAt ? ` le ${dateFr(e.paidAt)}` : ""}
            {e.method ? ` · ${METHOD_LABELS_FR[e.method]}` : ""}{e.adjusted ? " · corrigé" : ""}{e.note && !e.manual ? ` · ${e.note}` : ""}
          </p>
        </div>
        <div className="text-right">
          <p className={`tabular-nums ${tone}`}>{money(e.amountCents)}</p>
          {e.taxCents > 0 && <p className="text-[0.75rem] text-ink-400">taxes {money(e.taxCents)}</p>}
          {e.tipCents > 0 && <p className="text-[0.75rem] text-ink-400">pourboire {money(e.tipCents)}</p>}
          {e.method === "square" && <p className="text-[0.75rem] text-ink-400">net {money(netCents(e.amountCents, e.method))}</p>}
        </div>
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        {!e.manual && e.status !== "cancelled" && (e.status !== "paid" ? (
          <button type="button" disabled={busy} onClick={() => act({ action: "paid", paid: { key: e.key, paid: true } })}
            className={`${small} border-ink-800 bg-ink-800 text-linen-50 hover:bg-ink-700`}>Payé</button>
        ) : e.payVia !== "source" || e.adjusted ? (
          <button type="button" disabled={busy} onClick={() => act({ action: "paid", paid: { key: e.key, paid: false } })}
            className={`${small} border-gold-300 text-ink-500 hover:border-gold-500`}>Pas encore payé</button>
        ) : null)}
        {!e.manual && (
          <button type="button" disabled={busy} onClick={() => setEditing(!editing)} className={`${small} border-gold-300 text-ink-500 hover:border-gold-500`}>
            {editing ? "Fermer" : "Corriger"}
          </button>
        )}
        {e.manual && (
          <button type="button" disabled={busy} onClick={() => setEditing(!editing)} className={`${small} border-gold-300 text-ink-500 hover:border-gold-500`}>
            {editing ? "Fermer" : "Modifier"}
          </button>
        )}
        {e.status !== "paid" || e.manual ? (
          <button type="button" disabled={busy}
            onClick={() => act(e.manual ? { action: "payment.cancel", id: paymentId, cancelled: e.status !== "cancelled" } : { action: "cancel", key: e.key, cancelled: e.status !== "cancelled" })}
            className={`${small} border-gold-300 text-ink-500 hover:border-gold-500`}>
            {e.status === "cancelled" ? "Remettre" : e.manual ? "Annuler" : "Retirer"}
          </button>
        ) : null}
        <button type="button" onClick={showLog} className={`${small} border-transparent text-ink-400 hover:text-ink-700`}>Journal</button>
      </div>
      {error && <p className="mt-2 text-[0.8rem] text-[#8E332C]">{error}</p>}
      {log && (
        <ul className="mt-2 space-y-0.5 text-[0.75rem] text-ink-400">
          {log.length === 0 ? <li>Aucune modification notée.</li> : log.map((l, i) => (
            <li key={i}>{new Intl.DateTimeFormat("fr-CA", { timeZone: "America/Toronto", dateStyle: "medium", timeStyle: "short" }).format(new Date(l.at))} · {ACTIONS_FR[l.action] ?? l.action}</li>
          ))}
        </ul>
      )}
      {editing && !e.manual && <AdjustForm e={e} onDone={async () => { setEditing(false); await reload(); }} />}
      {editing && e.manual && paymentId && <ManualEdit e={e} id={paymentId} onDone={async () => { setEditing(false); await reload(); }} />}
    </li>
  );
}

function AdjustForm({ e, onDone }: { e: Entry; onDone: () => Promise<void> }) {
  const [amount, setAmount] = useState(dollarsText(e.amountCents));
  const [tax, setTax] = useState(e.taxCents ? dollarsText(e.taxCents) : "");
  const [tip, setTip] = useState(e.tipCents ? dollarsText(e.tipCents) : "");
  const [method, setMethod] = useState<RevenueMethod | "">(e.method ?? "");
  const [paidOn, setPaidOn] = useState(e.paidAt ? e.paidAt.slice(0, 10) : "");
  const [note, setNote] = useState(e.note ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function save() {
    const a = parseDollars(amount), tx = parseDollars(tax), tp = parseDollars(tip);
    if (a == null || tx == null || tp == null) { setError("Un montant ne se lit pas : écrivez par exemple 60 ou 60,50."); return; }
    setBusy(true);
    const err = await post({
      action: "adjust",
      adjust: {
        key: e.key, amountCents: a === e.sourceAmountCents ? null : a, taxCents: tax.trim() ? tx : null, tipCents: tp,
        method: method || null, paidOn: paidOn || null, note: note.trim() || null,
      },
    });
    setBusy(false);
    if (err) setError(err);
    else await onDone();
  }
  async function reset() {
    setBusy(true);
    const err = await post({ action: "reset", key: e.key });
    setBusy(false);
    if (err) setError(err);
    else await onDone();
  }
  return (
    <div className="mt-3 grid gap-3 border border-gold-300 bg-linen-100 p-4 sm:grid-cols-3">
      <label className={label}>Montant avant taxes<input value={amount} onChange={(x) => setAmount(x.target.value)} inputMode="decimal" className={input} /></label>
      <label className={label}>Taxes<input value={tax} onChange={(x) => setTax(x.target.value)} inputMode="decimal" placeholder="aucune" className={input} /></label>
      <label className={label}>Pourboire<input value={tip} onChange={(x) => setTip(x.target.value)} inputMode="decimal" placeholder="0" className={input} /></label>
      <label className={label}>Mode de paiement
        <select value={method} onChange={(x) => setMethod(x.target.value as RevenueMethod | "")} className={input}>
          <option value="">Celui de la source</option>
          {REVENUE_METHODS.map((m) => <option key={m} value={m}>{METHOD_LABELS_FR[m]}</option>)}
        </select>
      </label>
      <label className={label}>Payé le<input type="date" value={paidOn} onChange={(x) => setPaidOn(x.target.value)} className={input} /></label>
      <label className={label}>Note<input value={note} onChange={(x) => setNote(x.target.value)} maxLength={300} className={input} /></label>
      <p className="text-[0.78rem] text-ink-400 sm:col-span-3">Prix de la source : {money(e.sourceAmountCents)}. La date ne vaut que pour un paiement noté.</p>
      {error && <p className="text-[0.8rem] text-[#8E332C] sm:col-span-3">{error}</p>}
      <div className="flex flex-wrap gap-2 sm:col-span-3">
        <button type="button" disabled={busy} onClick={save} className={`${small} border-ink-800 bg-ink-800 text-linen-50 hover:bg-ink-700`}>Enregistrer</button>
        {e.adjusted && <button type="button" disabled={busy} onClick={reset} className={`${small} border-gold-300 text-ink-500 hover:border-gold-500`}>Revenir à la source</button>}
      </div>
    </div>
  );
}

/* ============================ Ajouter un paiement ============================ */

type PaymentDraft = {
  clientKey: string; clientName: string; clientEmail: string; category: RevenueCategory; service: RevenueService;
  amount: string; tax: string; tip: string; method: RevenueMethod; paidOn: string; note: string;
};

function PaymentFields({ d, set, data }: { d: PaymentDraft; set: (p: Partial<PaymentDraft>) => void; data?: Data }) {
  return (
    <>
      {data && (
        <label className={`${label} sm:col-span-3`}>Client
          <select value={d.clientKey} onChange={(x) => {
            const c = data.clients.find((y) => y.key === x.target.value);
            set(c ? { clientKey: c.key, clientName: c.name, clientEmail: c.email ?? "", category: c.category } : { clientKey: "", clientName: "", clientEmail: "" });
          }} className={input}>
            <option value="">Un autre client (nom à écrire)</option>
            {[...data.clients].sort((a, b) => a.name.localeCompare(b.name, "fr")).map((c) => <option key={c.key} value={c.key}>{c.name}{c.email ? ` · ${c.email}` : ""}</option>)}
          </select>
        </label>
      )}
      {!d.clientKey && (
        <>
          <label className={label}>Nom<input value={d.clientName} onChange={(x) => set({ clientName: x.target.value })} maxLength={160} className={input} /></label>
          <label className={label}>Courriel (facultatif)<input type="email" value={d.clientEmail} onChange={(x) => set({ clientEmail: x.target.value })} className={input} /></label>
          <label className={label}>Catégorie
            <select value={d.category} onChange={(x) => set({ category: x.target.value as RevenueCategory })} className={input}>
              {(Object.keys(CATEGORY_LABELS) as RevenueCategory[]).map((c) => <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>)}
            </select>
          </label>
        </>
      )}
      <label className={label}>Date<input type="date" value={d.paidOn} onChange={(x) => set({ paidOn: x.target.value })} className={input} /></label>
      <label className={label}>Montant avant taxes<input value={d.amount} onChange={(x) => set({ amount: x.target.value })} inputMode="decimal" className={input} /></label>
      <label className={label}>Mode
        <select value={d.method} onChange={(x) => set({ method: x.target.value as RevenueMethod })} className={input}>
          {REVENUE_METHODS.map((m) => <option key={m} value={m}>{METHOD_LABELS_FR[m]}</option>)}
        </select>
      </label>
      <label className={label}>Service
        <select value={d.service} onChange={(x) => set({ service: x.target.value as RevenueService })} className={input}>
          {REVENUE_SERVICES.map((s) => <option key={s} value={s}>{SERVICE_LABELS[s]}</option>)}
        </select>
      </label>
      <label className={label}>Taxes<input value={d.tax} onChange={(x) => set({ tax: x.target.value })} inputMode="decimal" placeholder="aucune" className={input} /></label>
      <label className={label}>Pourboire<input value={d.tip} onChange={(x) => set({ tip: x.target.value })} inputMode="decimal" placeholder="0" className={input} /></label>
      <label className={`${label} sm:col-span-3`}>Note<input value={d.note} onChange={(x) => set({ note: x.target.value })} maxLength={300} placeholder="Séance du 4 octobre, payée par Square" className={input} /></label>
    </>
  );
}

function draftBody(d: PaymentDraft): { body: Record<string, unknown> } | { error: string } {
  const amount = parseDollars(d.amount), tax = parseDollars(d.tax), tip = parseDollars(d.tip);
  if (amount == null || tax == null || tip == null || amount <= 0) return { error: "Écrivez un montant, par exemple 60 ou 60,50." };
  if (!d.clientName.trim()) return { error: "Choisissez un client ou écrivez son nom." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.paidOn)) return { error: "Choisissez la date du paiement." };
  return {
    body: {
      clientKey: d.clientKey || null, clientName: d.clientName.trim(), clientEmail: d.clientEmail.trim() || null,
      category: d.category, service: d.service, amountCents: amount, taxCents: d.tax.trim() ? tax : null, tipCents: tip,
      method: d.method, paidOn: d.paidOn, note: d.note.trim() || null,
    },
  };
}

function PaymentForm({ data, onClose, onSaved }: { data: Data; onClose: () => void; onSaved: () => Promise<void> }) {
  const [d, setD] = useState<PaymentDraft>({
    clientKey: "", clientName: "", clientEmail: "", category: "particulier", service: "seance",
    amount: "", tax: "", tip: "", method: "square", paidOn: data.today, note: "",
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function save() {
    const b = draftBody(d);
    if ("error" in b) { setError(b.error); return; }
    setBusy(true);
    const err = await post({ action: "payment.add", payment: b.body });
    setBusy(false);
    if (err) { setError(err); return; }
    onClose();
    await onSaved();
  }
  return (
    <div className="border border-gold-300 bg-linen-50 p-5">
      <h3 className="font-display text-xl text-ink-800">Ajouter un paiement</h3>
      <p className="mt-1 text-[0.85rem] font-light text-ink-500">Pour ce que le site ne sait pas : un paiement Square, Interac ou comptant, une séance prise par téléphone, un service fait hors du site.</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <PaymentFields d={d} set={(p) => setD({ ...d, ...p })} data={data} />
      </div>
      {error && <p className="mt-3 text-[0.8rem] text-[#8E332C]">{error}</p>}
      <div className="mt-4 flex gap-2">
        <button type="button" disabled={busy} onClick={save} className={`${small} border-ink-800 bg-ink-800 text-linen-50 hover:bg-ink-700`}>Enregistrer</button>
        <button type="button" disabled={busy} onClick={onClose} className={`${small} border-gold-300 text-ink-500 hover:border-gold-500`}>Fermer</button>
      </div>
    </div>
  );
}

function ManualEdit({ e, id, onDone }: { e: Entry; id: string; onDone: () => Promise<void> }) {
  const [d, setD] = useState<PaymentDraft>({
    clientKey: e.clientKey, clientName: e.clientName, clientEmail: e.clientKey.startsWith("e:") ? e.clientKey.slice(2) : "",
    category: "particulier", service: e.service, amount: dollarsText(e.amountCents), tax: e.taxCents ? dollarsText(e.taxCents) : "",
    tip: e.tipCents ? dollarsText(e.tipCents) : "", method: e.method ?? "square", paidOn: e.date.slice(0, 10), note: e.note ?? "",
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function save() {
    const b = draftBody(d);
    if ("error" in b) { setError(b.error); return; }
    setBusy(true);
    const err = await post({ action: "payment.update", id, payment: b.body });
    setBusy(false);
    if (err) setError(err);
    else await onDone();
  }
  return (
    <div className="mt-3 grid gap-3 border border-gold-300 bg-linen-100 p-4 sm:grid-cols-3">
      <PaymentFields d={{ ...d, clientKey: d.clientKey }} set={(p) => setD({ ...d, ...p })} />
      {error && <p className="text-[0.8rem] text-[#8E332C] sm:col-span-3">{error}</p>}
      <div className="sm:col-span-3">
        <button type="button" disabled={busy} onClick={save} className={`${small} border-ink-800 bg-ink-800 text-linen-50 hover:bg-ink-700`}>Enregistrer</button>
      </div>
    </div>
  );
}

/* ============================ Le journal ============================ */

function Journal() {
  const [lines, setLines] = useState<{ key: string; at: string; action: string }[] | null>(null);
  async function toggle() {
    if (lines) { setLines(null); return; }
    const res = await fetch("/api/admin/revenue?log=all", { cache: "no-store" }).catch(() => null);
    const d = await res?.json().catch(() => null);
    setLines(d?.ok ? d.log : []);
  }
  const KIND: Record<string, string> = { b: "Séance", sub: "Cycle d'abonné", pk: "Collecte", pps: "Abonnement collecte", pro: "Séance en atelier", m: "Paiement ajouté" };
  return (
    <section className="mt-12">
      <button type="button" onClick={toggle} className="text-[0.85rem] text-gold-600 underline underline-offset-4">
        {lines ? "Replier le journal" : "Journal des modifications"}
      </button>
      {lines && (
        <ul className="mt-3 space-y-1 text-[0.8rem] text-ink-500">
          {lines.length === 0 ? <li>Aucune modification pour le moment.</li> : lines.map((l, i) => (
            <li key={i}>
              {new Intl.DateTimeFormat("fr-CA", { timeZone: "America/Toronto", dateStyle: "medium", timeStyle: "short" }).format(new Date(l.at))}
              {" · "}{KIND[l.key.split(":")[0]] ?? "Entrée"} {ACTIONS_FR[l.action] ?? l.action}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
