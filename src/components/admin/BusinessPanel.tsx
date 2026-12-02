"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { AdminInvoice, AdminInvoices, AdminPro, AdminProClient } from "./types";
import { InvoiceEditor, SavedAutoSwitch, StatusChip, invoiceError, invoicePost } from "./invoices";
import { dollarsText, parseDollars } from "./inputs";
import { PRO_RATE_LABELS, hoursText, weekOf, type ProRateKind, type ProWeek } from "@/lib/pro-shared";
import { PRO_RATES } from "@/lib/brand";
import { Line, ProSessionCard, ProSessionForm, errorText, money, post } from "./ProSessions";

/**
 * L'onglet Entreprises (1er décembre 2026) : les fiches des nettoyeurs pour
 * qui l'artisan presse en atelier (NIVEX Pro), leurs séances et le total des
 * heures par semaine, pour préparer les factures. Les séances se créent ici
 * ou depuis l'onglet Rendez-vous, où elles paraissent à côté des séances à
 * domicile.
 */
export function BusinessPanel({ pro, timezone, invoices }: { pro: AdminPro; timezone: string; invoices: AdminInvoices }) {
  const [creating, setCreating] = useState(false);

  if (pro.failed) {
    return <p className="py-20 text-center text-[0.9rem] text-ink-400">Les entreprises n&apos;ont pas pu être lues. Rechargez la page dans un instant.</p>;
  }

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="max-w-xl text-[0.88rem] font-light leading-relaxed text-ink-500">
          Les nettoyeurs pour qui vous pressez en atelier. Leurs séances bloquent votre horaire en ligne, la marge de trajet comprise avant et après.
        </p>
        {!creating && (
          <button type="button" onClick={() => setCreating(true)}
            className="bg-ink-800 px-5 py-2.5 text-[10px] uppercase tracking-[0.16em] text-linen-50 transition-colors hover:bg-ink-700">
            Nouvelle entreprise
          </button>
        )}
      </div>

      <TravelSetting minutes={pro.travelMinutes} />

      {creating && <div className="mt-6"><ClientForm onClose={() => setCreating(false)} /></div>}

      {pro.clients.length === 0 && !creating ? (
        <p className="py-20 text-center text-[0.9rem] text-ink-400">Aucune entreprise pour le moment.</p>
      ) : (
        <ul className="mt-8 space-y-4">
          {pro.clients.map((c) => (
            <ClientCard key={c.id} c={c} pro={pro} tz={timezone} invoices={invoices} />
          ))}
        </ul>
      )}
    </div>
  );
}

function ClientCard({ c, pro, tz, invoices }: { c: AdminProClient; pro: AdminPro; tz: string; invoices: AdminInvoices }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [showPast, setShowPast] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sessions = pro.sessions.filter((s) => s.clientId === c.id);
  const upcoming = sessions.filter((s) => s.upcoming);
  const past = sessions.filter((s) => !s.upcoming).reverse();
  const weeks = pro.weeks[c.id] ?? [];
  const next = upcoming.find((s) => s.status === "confirmed");
  const invoiceOf = (id: string) => invoices.list.find((i) => i.id === invoices.proInvoiced[id]);
  const prefs = invoices.proClients[c.id] ?? { auto: false, grouping: "session" as const };

  async function remove() {
    setBusy(true);
    setError(null);
    const r = await post({ action: "client.delete", id: c.id });
    setBusy(false);
    if (r.status === 200 && r.d?.ok) { router.refresh(); return; }
    setError(errorText(r));
  }

  return (
    <li className="border border-ink-800/25 border-l-[3px] border-l-ink-800 bg-linen-50">
      <button onClick={() => setOpen((v) => !v)} aria-expanded={open}
        className="flex w-full items-center gap-4 px-5 py-4 text-left transition-colors hover:bg-linen-100">
        <div className="min-w-0 flex-1">
          <p className="text-[1rem] text-ink-800">{c.business}</p>
          <p className="mt-0.5 text-[0.82rem] text-ink-500">
            {c.contactName} · {PRO_RATE_LABELS[c.rateKind]}, {money(c.rateCents)} / h
            {next && <> · prochaine séance {new Intl.DateTimeFormat("fr-CA", { timeZone: tz, weekday: "short", day: "numeric", month: "short" }).format(new Date(next.startsAt))}</>}
          </p>
        </div>
        <span className="hidden text-[10px] uppercase tracking-[0.14em] text-ink-500 sm:block">
          {upcoming.filter((s) => s.status === "confirmed").length} à venir
        </span>
        <span aria-hidden="true" className={`text-ink-600 transition-transform duration-500 ${open ? "rotate-180" : ""}`}>⌄</span>
      </button>

      {open && (
        <div className="space-y-6 border-t border-ink-800/15 px-5 py-5 text-[0.85rem]">
          {editing ? (
            <ClientForm c={c} onClose={() => setEditing(false)} />
          ) : (
            <div className="space-y-3">
              <Line label="Atelier">{c.address}</Line>
              <Line label="Contact">{c.contactName}</Line>
              <Line label="Téléphone"><a href={`tel:${c.phone.replace(/[^\d+]/g, "")}`} className="text-gold-700 hover:underline">{c.phone}</a></Line>
              <Line label="Courriel"><a href={`mailto:${c.email}`} className="break-all text-gold-700 hover:underline">{c.email}</a></Line>
              <Line label="Tarif convenu">{PRO_RATE_LABELS[c.rateKind]} · {money(c.rateCents)} de l&apos;heure</Line>
              <Line label="Courriels">{c.locale === "en" ? "En anglais" : "En français"}</Line>
              <Line label="Rappel la veille">{c.reminders ? "Oui, par courriel et par texto" : "Non"}</Line>
              {c.notes && <Line label="Notes"><span className="whitespace-pre-line italic">{c.notes}</span></Line>}
              <Line label="Facturation"><InvoicePrefs clientId={c.id} prefs={prefs} /></Line>
              <div className="flex flex-wrap gap-3 pt-1">
                <button type="button" onClick={() => setEditing(true)}
                  className="border border-gold-300/70 px-3 py-2 text-[10px] uppercase tracking-[0.14em] text-ink-600 hover:border-gold-500 hover:text-gold-700">
                  Modifier la fiche
                </button>
                <button type="button" onClick={() => setAdding(true)}
                  className="bg-ink-800 px-4 py-2 text-[10px] uppercase tracking-[0.14em] text-linen-50 hover:bg-ink-700">
                  Nouvelle séance
                </button>
              </div>
            </div>
          )}

          {adding && <ProSessionForm clients={pro.clients} timezone={tz} clientId={c.id} onClose={() => setAdding(false)} />}

          <Weeks weeks={weeks} clientId={c.id} tz={tz}
            sessions={sessions.filter((s) => s.status === "confirmed" && !s.upcoming)} invoiceOf={invoiceOf} />

          <section>
            <p className="mb-3 text-[10px] uppercase tracking-[0.2em] text-ink-800">Séances à venir ({upcoming.length})</p>
            {upcoming.length === 0 ? (
              <p className="text-ink-400">Aucune séance à venir.</p>
            ) : (
              <ul className="space-y-2">{upcoming.map((s) => <ProSessionCard key={s.id} s={s} client={c} tz={tz} invoice={invoiceOf(s.id)} />)}</ul>
            )}
          </section>

          {past.length > 0 && (
            <section>
              <button type="button" onClick={() => setShowPast((v) => !v)} aria-expanded={showPast}
                className="text-[10px] uppercase tracking-[0.2em] text-ink-500 hover:text-ink-800">
                Séances passées ({past.length}) {showPast ? "−" : "+"}
              </button>
              {showPast && <ul className="mt-3 space-y-2">{past.map((s) => <ProSessionCard key={s.id} s={s} client={c} tz={tz} invoice={invoiceOf(s.id)} />)}</ul>}
            </section>
          )}

          <div className="border-t border-ink-800/15 pt-4">
            {deleting ? (
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-[0.82rem] text-ink-600">Supprimer la fiche et toutes ses séances passées ?</span>
                <button type="button" onClick={remove} disabled={busy}
                  className="border border-[#B4453C]/50 px-4 py-2 text-[10px] uppercase tracking-[0.16em] text-[#8E332C] hover:bg-[#B4453C]/5 disabled:opacity-40">
                  {busy ? "Suppression…" : "Supprimer"}
                </button>
                <button type="button" onClick={() => { setDeleting(false); setError(null); }}
                  className="text-[10px] uppercase tracking-[0.16em] text-ink-400 hover:text-ink-700">Garder</button>
              </div>
            ) : (
              <button type="button" onClick={() => setDeleting(true)}
                className="text-[10px] uppercase tracking-[0.16em] text-ink-400 underline decoration-gold-300 underline-offset-4 hover:text-[#8E332C]">
                Supprimer la fiche
              </button>
            )}
            {error && <p role="alert" className="mt-2 text-[0.82rem] text-[#8E332C]">{error}</p>}
          </div>
        </div>
      )}
    </li>
  );
}

/**
 * La marge de trajet avant et après chaque séance entreprise (2 décembre
 * 2026) : elle ferme la réservation en ligne autour de la séance, et l'admin
 * avertit quand un rendez-vous à domicile y tombe.
 */
function TravelSetting({ minutes }: { minutes: number }) {
  const [value, setValue] = useState(minutes);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const router = useRouter();
  const choices = Array.from({ length: 17 }, (_, i) => i * 15);
  const label = (m: number) => (m === 0 ? "aucune" : hoursText(m));
  async function save() {
    setBusy(true); setMsg(null);
    const r = await post({ action: "settings.travel", minutes: value });
    setBusy(false);
    if (r.status === 200 && r.d?.ok) { setMsg({ ok: true, text: "Marge enregistrée : elle vaut aussitôt pour toutes les séances." }); router.refresh(); }
    else setMsg({ ok: false, text: errorText(r) });
  }
  return (
    <div className="mt-6 flex flex-wrap items-center gap-3 border border-ink-800/15 bg-linen-50 px-5 py-4 text-[0.85rem] text-ink-700">
      <label className="flex flex-wrap items-center gap-2">
        Marge de trajet avant et après chaque séance
        <select value={value} onChange={(e) => setValue(Number(e.target.value))}
          className="border border-gold-300 bg-linen-50 px-2 py-1 text-[0.85rem]">
          {choices.map((m) => <option key={m} value={m}>{label(m)}</option>)}
        </select>
      </label>
      <button type="button" onClick={save} disabled={busy || value === minutes}
        className="border border-gold-300/70 px-3 py-1.5 text-[10px] uppercase tracking-[0.14em] text-ink-600 hover:border-gold-500 hover:text-gold-700 disabled:opacity-40">
        {busy ? "…" : "Enregistrer"}
      </button>
      <span className="basis-full text-[0.76rem] text-ink-400">
        Ce temps, avant et après chaque séance entreprise, n&apos;est plus proposé aux clients en ligne. Un rendez-vous à domicile qui chevauche une séance la fait toujours refuser ; dans la marge, l&apos;admin vous avertit.
      </span>
      {msg && <span role={msg.ok ? "status" : "alert"} className={`basis-full text-[0.8rem] ${msg.ok ? "text-gold-700" : "text-[#8E332C]"}`}>{msg.text}</span>}
    </div>
  );
}

/**
 * « Envoyer la facture : oui / non » d'une entreprise, et son regroupement :
 * une facture par séance, ou une par semaine, qui part quand la dernière
 * séance de la semaine a ses heures réelles.
 */
function InvoicePrefs({ clientId, prefs }: { clientId: string; prefs: { auto: boolean; grouping: "session" | "week" } }) {
  const [grouping, setGrouping] = useState(prefs.grouping);
  const [auto, setAuto] = useState(prefs.auto);
  const router = useRouter();
  const save = async (on: boolean, g = grouping) => {
    const r = await invoicePost({ action: "auto.pro", clientId, on, grouping: g });
    if (r.status === 200) setAuto(on);
    return r.status === 200;
  };
  return (
    <span className="block space-y-2">
      <SavedAutoSwitch initial={prefs.auto} save={(on) => save(on)}
        hint="À « oui », la facture part au contact dès que les heures réelles sont inscrites. À « non », rien ne part : « Voir la facture » la prépare." />
      <label className="flex flex-wrap items-center gap-2 text-[0.82rem] text-ink-700">
        Une facture
        <select value={grouping} onChange={async (e) => {
          const g = e.target.value as "session" | "week";
          setGrouping(g);
          if (await save(auto, g)) router.refresh(); else setGrouping(grouping);
        }} className="border border-gold-300 bg-linen-50 px-2 py-1 text-[0.85rem]">
          <option value="session">par séance</option>
          <option value="week">par semaine, toutes les séances ensemble</option>
        </select>
      </label>
    </span>
  );
}

/** « Facturer la semaine » : les séances commencées de la semaine, pas encore facturées, sur une facture. */
function WeekInvoice({ clientId, week, invoices, pending }: {
  clientId: string; week: string; invoices: AdminInvoice[]; pending: number;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function create() {
    setBusy(true); setError(null);
    const r = await invoicePost({ action: "week", clientId, week });
    setBusy(false);
    const inv = r.d?.invoice as { id: string } | undefined;
    if (r.status === 200 && inv) setOpenId(inv.id);
    else setError(invoiceError(r.status === 401 ? "unauthorized" : (r.d?.error as string), r.d?.detail as string));
  }
  return (
    <span className="block space-y-1">
      {invoices.map((i) => (
        <button key={i.id} type="button" onClick={() => setOpenId(i.id)} className="flex items-center gap-2 text-left text-[0.8rem] text-ink-700 hover:text-gold-700">
          {i.number ?? "Brouillon"} <StatusChip status={i.status} />
        </button>
      ))}
      {pending > 0 && (
        <button type="button" onClick={create} disabled={busy}
          className="border border-gold-500 px-2.5 py-1 text-[9px] uppercase tracking-[0.14em] text-gold-700 hover:bg-gold-300/10 disabled:opacity-40">
          {busy ? "…" : pending > 1 ? `Facturer la semaine (${pending})` : "Facturer la semaine"}
        </button>
      )}
      {error && <span role="alert" className="block text-[0.74rem] text-[#8E332C]">{error}</span>}
      {openId && <InvoiceEditor id={openId} onClose={() => setOpenId(null)} />}
    </span>
  );
}

/** Le total des heures réelles par semaine, du lundi au dimanche, et leur montant. */
function Weeks({ weeks, clientId, tz, sessions, invoiceOf }: {
  weeks: ProWeek[]; clientId: string; tz: string;
  /** Les séances confirmées déjà commencées : celles qu'une facture de semaine peut porter. */
  sessions: AdminPro["sessions"];
  invoiceOf: (sessionId: string) => AdminInvoice | undefined;
}) {
  const [all, setAll] = useState(false);
  const inWeek = (week: string) => sessions.filter((s) => weekOf(new Date(s.startsAt), tz) === week);
  if (weeks.length === 0) {
    return (
      <section>
        <p className="mb-2 text-[10px] uppercase tracking-[0.2em] text-ink-800">Heures par semaine</p>
        <p className="text-ink-400">Rien encore : le total paraît dès la première séance commencée.</p>
      </section>
    );
  }
  const shown = all ? weeks : weeks.slice(0, 8);
  const label = (key: string) => {
    const [y, m, d] = key.split("-").map(Number);
    return `Semaine du ${new Intl.DateTimeFormat("fr-CA", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" }).format(new Date(Date.UTC(y, m - 1, d)))}`;
  };
  return (
    <section>
      <p className="mb-3 text-[10px] uppercase tracking-[0.2em] text-ink-800">Heures par semaine</p>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[36rem] text-left text-[0.84rem]">
          <thead>
            <tr className="border-b border-ink-800/20 text-[10px] uppercase tracking-[0.14em] text-ink-400">
              <th className="py-2 pr-4 font-normal">Semaine</th>
              <th className="py-2 pr-4 font-normal">Séances</th>
              <th className="py-2 pr-4 font-normal">Heures réelles</th>
              <th className="py-2 pr-4 text-right font-normal">Montant</th>
              <th className="py-2 pr-4 font-normal">Facture</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((w) => (
              <tr key={w.week} className="border-b border-ink-800/10 align-top">
                <td className="py-2.5 pr-4 text-ink-700">{label(w.week)}</td>
                <td className="py-2.5 pr-4 tabular-nums text-ink-700">{w.sessions}</td>
                <td className="py-2.5 pr-4 tabular-nums text-ink-700">
                  {w.minutes > 0 ? hoursText(w.minutes) : "—"}
                  {w.missing > 0 && (
                    <span className="mt-0.5 block text-[0.74rem] text-[#8E332C]">
                      {w.missing === 1 ? "1 séance" : `${w.missing} séances`} à inscrire ({hoursText(w.missingMinutes)} prévues)
                    </span>
                  )}
                </td>
                <td className="py-2.5 pr-4 text-right tabular-nums text-ink-800">{money(w.cents)}</td>
                <td className="py-2.5 pr-4">
                  {(() => {
                    const list = inWeek(w.week);
                    const found = [...new Map(list.map((x) => invoiceOf(x.id)).filter((i): i is AdminInvoice => Boolean(i)).map((i) => [i.id, i])).values()];
                    return <WeekInvoice clientId={clientId} week={w.week} invoices={found} pending={list.filter((x) => !invoiceOf(x.id)).length} />;
                  })()}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-[0.74rem] text-ink-400">
        Les heures réelles de chaque séance, à son tarif, avant taxes. Une séance sans arrivée ni départ inscrits n&apos;entre pas dans le montant.
      </p>
      {weeks.length > 8 && (
        <button type="button" onClick={() => setAll((v) => !v)} className="mt-2 text-[10px] uppercase tracking-[0.16em] text-ink-500 hover:text-ink-800">
          {all ? "Les 8 dernières semaines" : `Toutes les semaines (${weeks.length})`}
        </button>
      )}
    </section>
  );
}

/** Créer ou modifier une fiche. */
function ClientForm({ c, onClose }: { c?: AdminProClient; onClose: () => void }) {
  const router = useRouter();
  const [business, setBusiness] = useState(c?.business ?? "");
  const [address, setAddress] = useState(c?.address ?? "");
  const [contactName, setContactName] = useState(c?.contactName ?? "");
  const [phone, setPhone] = useState(c?.phone ?? "");
  const [email, setEmail] = useState(c?.email ?? "");
  const [rateKind, setRateKind] = useState<ProRateKind>(c?.rateKind ?? "ponctuel");
  const [other, setOther] = useState(c?.rateKind === "autre" ? dollarsText(c.rateCents) : "");
  const [notes, setNotes] = useState(c?.notes ?? "");
  const [locale, setLocale] = useState<"fr" | "en">(c?.locale ?? "fr");
  const [reminders, setReminders] = useState(c?.reminders ?? true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const rateCents = rateKind === "autre" ? parseDollars(other) : undefined;
    if (rateKind === "autre" && !rateCents) { setError("Indiquez le montant convenu, par exemple 34 ou 33,50."); return; }
    setBusy(true);
    const r = await post({
      action: "client.save", id: c?.id, business, address, contactName, phone, email, rateKind,
      rateCents: rateCents ?? undefined, notes: notes.trim() || null, locale, reminders,
    });
    setBusy(false);
    if (r.status === 200 && r.d?.ok) { router.refresh(); onClose(); return; }
    const fields = Array.isArray(r.d?.fields) ? (r.d!.fields as string[]) : [];
    const names: Record<string, string> = {
      business: "nom du commerce", address: "adresse de l'atelier", contactName: "nom du contact",
      phone: "téléphone (dix chiffres)", email: "courriel", rateCents: "tarif",
    };
    setError(fields.length > 0
      ? `Vérifiez : ${fields.map((f) => names[f] ?? f).join(", ")}.`
      : errorText(r));
  }

  return (
    <form onSubmit={submit} className="space-y-4 border border-ink-800/20 bg-linen-50 px-5 py-6">
      <p className="text-[10px] uppercase tracking-[0.2em] text-ink-800">{c ? "Modifier la fiche" : "Nouvelle entreprise"}</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className="label">Nom du commerce</span>
          <input required minLength={2} maxLength={160} value={business} onChange={(e) => setBusiness(e.target.value)} className="field" />
        </label>
        <label className="block">
          <span className="label">Adresse de l&apos;atelier</span>
          <input required minLength={5} maxLength={300} value={address} onChange={(e) => setAddress(e.target.value)} className="field" />
        </label>
        <label className="block">
          <span className="label">Nom du contact</span>
          <input required minLength={2} maxLength={120} value={contactName} onChange={(e) => setContactName(e.target.value)} className="field" />
        </label>
        <label className="block">
          <span className="label">Téléphone</span>
          <input required type="tel" maxLength={40} value={phone} onChange={(e) => setPhone(e.target.value)} className="field" />
        </label>
        <label className="block sm:col-span-2">
          <span className="label">Courriel</span>
          <input required type="email" maxLength={160} value={email} onChange={(e) => setEmail(e.target.value)} className="field" />
        </label>
      </div>
      <fieldset>
        <legend className="label">Tarif convenu</legend>
        <div className="mt-1 flex flex-wrap items-center gap-5 text-[0.85rem] text-ink-700">
          {(["ponctuel", "contrat", "autre"] as const).map((k) => (
            <label key={k} className="flex items-center gap-2">
              <input type="radio" name={`rate-${c?.id ?? "new"}`} checked={rateKind === k} onChange={() => setRateKind(k)} className="accent-[#1F1B16]" />
              {k === "autre" ? PRO_RATE_LABELS.autre : `${PRO_RATE_LABELS[k]}, ${money(PRO_RATES[k])} / h`}
            </label>
          ))}
          {rateKind === "autre" && (
            <input inputMode="decimal" aria-label="Montant convenu, en dollars de l'heure" placeholder="$ de l'heure"
              value={other} onChange={(e) => setOther(e.target.value)} className="field !w-32 !py-1.5" />
          )}
        </div>
        <p className="mt-1.5 text-[0.74rem] text-ink-400">Il préremplit le tarif de chaque nouvelle séance, qui reste modifiable.</p>
      </fieldset>
      <label className="block">
        <span className="label">Notes</span>
        <textarea rows={3} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} className="field" />
      </label>
      <div className="flex flex-wrap gap-6 text-[0.85rem] text-ink-700">
        <label className="flex items-center gap-2">
          Langue des courriels
          <select value={locale} onChange={(e) => setLocale(e.target.value === "en" ? "en" : "fr")} className="field !w-auto !py-1.5">
            <option value="fr">Français</option>
            <option value="en">Anglais</option>
          </select>
        </label>
        <label className="flex items-center gap-2.5">
          <input type="checkbox" checked={reminders} onChange={(e) => setReminders(e.target.checked)} className="h-4 w-4 accent-[#866836]" />
          Rappel la veille (courriel et texto)
        </label>
      </div>
      {error && <p role="alert" className="text-[0.82rem] text-[#8E332C]">{error}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={busy}
          className="bg-ink-800 px-5 py-2.5 text-[10px] uppercase tracking-[0.16em] text-linen-50 hover:bg-ink-700 disabled:opacity-40">
          {busy ? "Enregistrement…" : "Enregistrer"}
        </button>
        <button type="button" onClick={onClose} className="text-[10px] uppercase tracking-[0.16em] text-ink-400 hover:text-ink-700">Fermer</button>
      </div>
    </form>
  );
}
