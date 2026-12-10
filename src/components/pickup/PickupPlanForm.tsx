"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ArrowIcon, CheckIcon } from "../Icons";
import { EMAIL_RE, formatPhone, isPhoneValid } from "../booking/Stepper.helpers";
import { PartnerCodeField, partnerHint } from "../booking/PartnerCodeField";
import { readAttribution } from "../SiteMeasurement";
import { reportConversion } from "@/lib/google-ads";
import type { PickupFormText, PlanFormText } from "@/lib/i18n/pickup";
import {
  DROPOFFS, DROPOFF_LABELS, hmText, normalizePostal, passageDates, pickupZone, planMonthPieces, quotePlan, slotDay, slotText,
  type Dropoff, type PickupPlan, type PickupSlot, type PlanPrices,
} from "@/lib/pickup-shared";
import { formatMoney } from "@/lib/time";

/**
 * Le formulaire d'abonnement collecte (`/collecte/abonnement`, 7 décembre
 * 2026) : la formule, les options, l'adresse, le premier passage (les
 * suivants s'affichent dessous), les coordonnées. Le montant du mois se
 * calcule ici pour l'afficher ; le serveur refait tout
 * (`createPickupSubscription`).
 */

export type PlanFormConfig = {
  locale: "fr" | "en";
  currency: string;
  plans: Pick<PickupPlan, "key" | "fr" | "en" | "shirts" | "sheets" | "everyWeeks" | "monthCents" | "active">[];
  prices: PlanPrices;
  zoneA: string[];
  zoneB: string[];
  phone: string;
  initialPlan: string | null;
  /** « chaque lundi », « un lundi sur deux » : écrit ici depuis le jour choisi. */
  weekdays: string[];
};

type Contact = "name" | "phone" | "email" | "address";

export function PickupPlanForm({ t, tp, c }: { t: PickupFormText; tp: PlanFormText; c: PlanFormConfig }) {
  const L = c.locale;
  const money = (x: number) => formatMoney(x, c.currency, L);

  const [planKey, setPlanKey] = useState<string | null>(c.initialPlan && c.plans.some((p) => p.key === c.initialPlan) ? c.initialPlan : null);
  const plan = c.plans.find((p) => p.key === planKey) ?? null;
  const [pants, setPants] = useState(0);
  const [wash, setWash] = useState(false);
  const [hanger, setHanger] = useState(false);
  const [perfume, setPerfume] = useState(true);
  const [starch, setStarch] = useState(false);
  const [cleanDry, setCleanDry] = useState(false);
  const [postal, setPostal] = useState("");
  const [v, setV] = useState<Record<Contact, string>>({ name: "", phone: "", email: "", address: "" });
  const [dropoff, setDropoff] = useState<Dropoff>("door");
  const [dropoffNote, setDropoffNote] = useState("");
  const [partnerCode, setPartnerCode] = useState(partnerHint);
  const [comment, setComment] = useState("");
  const [accept, setAccept] = useState(false);
  const [hp, setHp] = useState("");

  const [slots, setSlots] = useState<PickupSlot[] | null>(null);
  const [slotsState, setSlotsState] = useState<"idle" | "loading" | "error">("idle");
  const [slot, setSlot] = useState<PickupSlot | null>(null);
  const [days, setDays] = useState(7);

  const [tried, setTried] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ plan: string; first: string; rhythm: string } | null>(null);

  /* Les premiers passages possibles dépendent du rythme de la formule. */
  const load = (key: string) => {
    setSlotsState("loading");
    return fetch(`/api/pickups/plans/slots?plan=${encodeURIComponent(key)}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (d?.ok && Array.isArray(d.slots)) { setSlots(d.slots); setSlotsState("idle"); }
        else setSlotsState("error");
      })
      .catch(() => setSlotsState("error"));
  };
  useEffect(() => {
    if (!planKey) return;
    let alive = true;
    fetch(`/api/pickups/plans/slots?plan=${encodeURIComponent(planKey)}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (!alive) return;
        if (d?.ok && Array.isArray(d.slots)) { setSlots(d.slots); setSlotsState("idle"); }
        else setSlotsState("error");
      })
      .catch(() => { if (alive) setSlotsState("error"); });
    return () => { alive = false; };
  }, [planKey]);

  const code = normalizePostal(postal);
  const zone = code.length >= 3 ? pickupZone(code, c) : null;
  const outOfZone = code.length >= 3 && !zone;

  const quote = useMemo(
    () => (plan ? quotePlan({ ...plan, active: true }, { pants, wash, hanger }, zone, c.prices, L) : null),
    [plan, pants, wash, hanger, zone, c.prices, L],
  );

  const rhythm = (s: PickupSlot) => {
    if (!plan) return "";
    const day = c.weekdays[new Date(`${s.date}T12:00:00Z`).getUTCDay()] ?? "";
    const every = L === "en" ? (plan.everyWeeks === 2 ? `every other ${day}` : `every ${day}`)
      : (plan.everyWeeks === 2 ? `un ${day} sur deux` : `chaque ${day}`);
    const span = L === "en" ? `between ${hmText(s.start, L)} and ${hmText(s.end, L)}` : `entre ${hmText(s.start, L)} et ${hmText(s.end, L)}`;
    return `${every}, ${span}`;
  };

  const errors = {
    plan: !plan ? tp.errors.plan : null,
    postal: code.length < 6 || !zone ? t.errors.postal : null,
    address: v.address.trim().length < 5 ? t.errors.address : null,
    slot: !slot ? tp.errors.slot : null,
    name: v.name.trim().length < 2 ? t.errors.name : null,
    phone: !isPhoneValid(v.phone) ? t.errors.phone : null,
    email: !EMAIL_RE.test(v.email.trim()) ? t.errors.email : null,
    cleanDry: !wash && !cleanDry ? t.errors.cleanDry : null,
    accept: !accept ? t.errors.accept : null,
  };
  const firstError = Object.values(errors).find(Boolean) ?? null;
  const show = (k: keyof typeof errors) => (tried ? errors[k] : null);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setTried(true);
    setError(null);
    if (firstError || sending || !slot || !plan) return;
    setSending(true);
    try {
      const res = await fetch("/api/pickups/plans", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          locale: L, plan: plan.key, name: v.name.trim(), email: v.email.trim().toLowerCase(), phone: v.phone.trim(),
          address: v.address.trim(), postalCode: code, dropoff, dropoffNote: dropoffNote.trim(),
          pants, wash, hanger, perfume, starch, cleanDry: wash ? true : cleanDry, accept: true,
          partnerCode: partnerCode.trim(), comment: comment.trim(),
          slot: { date: slot.date, start: slot.start, end: slot.end }, hp,
          /* La provenance quitte le navigateur ici, avec la commande. */
          attribution: readAttribution(),
        }),
      });
      const d = await res.json().catch(() => null);
      if (!res.ok || !d?.ok) {
        const err = d?.error;
        if (err === "slot_taken" || err === "invalid_slot") {
          setError(t.errors.taken);
          setSlot(null);
          load(plan.key);
        } else if (err === "rate_limited") setError(t.errors.rate);
        else if (err === "paused") setError(t.errors.paused);
        else if (err === "out_of_area") setError(t.outOfZone.replace("{phone}", c.phone));
        else if (err === "clean_dry") setError(t.errors.cleanDry);
        else if (err === "invalid_plan") setError(tp.errors.plan);
        else setError(tp.errors.generic);
        return;
      }
      /* L'abonnement est enregistré : la conversion Google Ads part, une
         fois pour ce numéro, au montant du premier mois. */
      reportConversion(d.ref, typeof d.cycleCents === "number" ? d.cycleCents : null);
      setDone({ plan: L === "en" ? plan.en : plan.fr, first: slotText(slot, L), rhythm: rhythm(slot) });
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch {
      setError(tp.errors.generic);
    } finally {
      setSending(false);
    }
  }

  if (done) {
    return (
      <div role="status" className="paper flex flex-col items-center px-8 py-14 text-center">
        <span className="flex h-14 w-14 items-center justify-center rounded-full border border-gold-400 text-gold-600">
          <CheckIcon className="h-6 w-6" />
        </span>
        <h2 className="mt-7 font-display text-3xl font-light text-ink-800">{tp.doneTitle}</h2>
        <p className="mt-5 max-w-lg text-[1rem] leading-[1.8] text-ink-700">
          {tp.doneBody.replace("{plan}", done.plan).replace("{first}", done.first).replace("{rhythm}", done.rhythm)}
        </p>
      </div>
    );
  }

  const byDay: { date: string; list: PickupSlot[] }[] = [];
  for (const s of slots ?? []) {
    const last = byDay[byDay.length - 1];
    if (last?.date === s.date) last.list.push(s); else byDay.push({ date: s.date, list: [s] });
  }
  const radio = "flex cursor-pointer items-start gap-3 border px-4 py-3.5 text-[0.93rem] leading-snug transition-colors";
  const on = "border-gold-500 bg-linen-100 text-ink-800";
  const off = "border-gold-300/60 bg-linen-50 text-ink-700 hover:border-gold-400";
  const following = slot && plan ? passageDates(slot.date, plan.everyWeeks, 4).slice(1) : [];

  return (
    <form onSubmit={send} noValidate className="grid gap-10 lg:grid-cols-[1fr_20rem] lg:items-start">
      <div className="space-y-10">
        {/* — La formule — */}
        <fieldset className="paper p-6 sm:p-8">
          <legend className="sr-only">{tp.stepPlan}</legend>
          <h2 className="font-display text-2xl font-light text-ink-800">{tp.stepPlan}</h2>
          <div className="mt-6 grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label={tp.stepPlan}>
            {c.plans.map((p) => {
              const m = planMonthPieces(p);
              return (
                <label key={p.key} className={`${radio} ${planKey === p.key ? on : off}`}>
                  <input type="radio" name="plan" checked={planKey === p.key} className="mt-1 accent-[#866836]"
                    onChange={() => { if (p.key !== planKey) { setPlanKey(p.key); setSlot(null); setSlotsState("loading"); setPants((x) => Math.min(x, p.shirts)); } }} />
                  <span>
                    <span className="block font-display text-[1.2rem] text-ink-800">{L === "en" ? p.en : p.fr} · {money(p.monthCents)}</span>
                    <span className="mt-0.5 block text-[0.8rem] text-ink-500">
                      {L === "en"
                        ? `${m.shirts} shirts${m.sheets ? ` and ${m.sheets} sheet sets` : ""} per month, ${p.everyWeeks === 2 ? "every two weeks" : "every week"}`
                        : `${m.shirts} chemises${m.sheets ? ` et ${m.sheets} parures` : ""} par mois, ${p.everyWeeks === 2 ? "aux deux semaines" : "chaque semaine"}`}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>
          {show("plan") && <p className="mt-3 text-[0.82rem] text-[#8E332C]">{show("plan")}</p>}
        </fieldset>

        {/* — Les options — */}
        <fieldset className="paper p-6 sm:p-8">
          <legend className="sr-only">{t.stepOptions}</legend>
          <h2 className="font-display text-2xl font-light text-ink-800">{t.stepOptions}</h2>
          {plan && plan.shirts > 0 && (
            <div className="flex items-center justify-between gap-4 border-b border-gold-300/40 pb-5 pt-6">
              <span className="min-w-0">
                <span className="block text-[0.95rem] text-ink-800">{tp.pants}</span>
                <span className="block text-[0.8rem] text-ink-500">{tp.pantsHelp.replace("{price}", money(c.prices.planPantsCents))}</span>
              </span>
              <span className="flex flex-none items-center gap-2">
                <button type="button" onClick={() => setPants((n) => Math.max(0, n - 1))} disabled={pants === 0}
                  aria-label={L === "en" ? "Fewer trousers" : "Moins de pantalons"}
                  className="h-9 w-9 border border-gold-300/70 text-lg leading-none text-ink-700 disabled:opacity-30">−</button>
                <span className="w-8 text-center tabular-nums text-ink-800" aria-live="polite">{pants}</span>
                <button type="button" onClick={() => setPants((n) => Math.min(plan.shirts, n + 1))} disabled={pants >= plan.shirts}
                  aria-label={L === "en" ? "More trousers" : "Plus de pantalons"}
                  className="h-9 w-9 border border-gold-300/70 text-lg leading-none text-ink-700 disabled:opacity-30">+</button>
              </span>
            </div>
          )}
          <div className="mt-6 grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label={t.wash}>
            {[false, true].map((w) => (
              <label key={String(w)} className={`${radio} ${wash === w ? on : off}`}>
                <input type="radio" name="wash" checked={wash === w} onChange={() => setWash(w)} className="mt-1 accent-[#866836]" />
                <span>
                  <span className="block">{w ? t.wash : t.noWash}</span>
                  {w && (
                    <span className="mt-0.5 block text-[0.8rem] text-ink-500">
                      {tp.washPlanHelp.replace("{wash}", money(c.prices.planWashCents)).replace("{sheetWash}", money(c.prices.planSheetWashCents))}
                    </span>
                  )}
                </span>
              </label>
            ))}
          </div>
          {c.prices.hangerMax > 0 && (
            <div className="mt-6">
              <p className="label">{t.finish}</p>
              <div className="grid gap-3 sm:grid-cols-2">
                {[false, true].map((h) => (
                  <label key={String(h)} className={`${radio} ${hanger === h ? on : off}`}>
                    <input type="radio" name="finish" checked={hanger === h} onChange={() => setHanger(h)} className="mt-1 accent-[#866836]" />
                    <span>
                      <span className="block">{h ? t.hanger : t.folded}</span>
                      {h && (
                        <span className="mt-0.5 block text-[0.8rem] text-ink-500">
                          {tp.hangerPlanHelp.replace("{max}", String(c.prices.hangerMax)).replace("{price}", money(c.prices.hangerCents))}
                        </span>
                      )}
                    </span>
                  </label>
                ))}
              </div>
            </div>
          )}
          <div className="mt-6">
            <p className="label">{t.perfumeLabel}</p>
            <div className="grid gap-3 sm:grid-cols-2">
              {[true, false].map((x) => (
                <label key={String(x)} className={`${radio} ${perfume === x ? on : off}`}>
                  <input type="radio" name="perfume" checked={perfume === x} onChange={() => setPerfume(x)} className="mt-1 accent-[#866836]" />
                  <span>{x ? t.perfume : t.noPerfume}</span>
                </label>
              ))}
            </div>
          </div>
          <label className="mt-6 flex cursor-pointer items-start gap-3 text-[0.93rem] text-ink-800">
            <input type="checkbox" checked={starch} onChange={(e) => setStarch(e.target.checked)} className="mt-1 accent-[#866836]" />
            {t.starch}
          </label>
          {!wash && (
            <label className="mt-4 flex cursor-pointer items-start gap-3 text-[0.93rem] text-ink-800">
              <input type="checkbox" checked={cleanDry} onChange={(e) => setCleanDry(e.target.checked)}
                aria-invalid={show("cleanDry") ? "true" : undefined} className="mt-1 accent-[#866836]" />
              {t.cleanDry}
            </label>
          )}
          {show("cleanDry") && <p className="mt-2 text-[0.82rem] text-[#8E332C]">{show("cleanDry")}</p>}
        </fieldset>

        {/* — L'adresse — */}
        <fieldset className="paper p-6 sm:p-8">
          <legend className="sr-only">{t.stepAddress}</legend>
          <h2 className="font-display text-2xl font-light text-ink-800">{t.stepAddress}</h2>
          <div className="mt-6 max-w-xs">
            <label className="label" htmlFor="pp-postal">{t.postal}</label>
            <input id="pp-postal" type="text" value={postal} maxLength={7} autoComplete="postal-code" autoCapitalize="characters"
              spellCheck={false} onChange={(e) => setPostal(e.target.value)} className="field uppercase"
              aria-invalid={show("postal") || outOfZone ? "true" : undefined} aria-describedby="pp-postal-note" />
            <p id="pp-postal-note" role="status" className="mt-2 text-[0.84rem] leading-relaxed text-ink-600">
              {outOfZone ? t.outOfZone.replace("{phone}", c.phone) : zone ? t.inZone.replace("{zone}", zone) : t.postalHelp}
            </p>
          </div>
          <div className="mt-5">
            <label className="label" htmlFor="pp-address">{t.address}</label>
            <input id="pp-address" type="text" value={v.address} maxLength={200} autoComplete="street-address"
              onChange={(e) => setV((o) => ({ ...o, address: e.target.value }))} className="field"
              aria-invalid={show("address") ? "true" : undefined} />
            {show("address") && <p className="mt-1.5 text-[0.82rem] text-[#8E332C]">{show("address")}</p>}
          </div>
          <div className="mt-6">
            <p className="label">{t.dropoff}</p>
            <div className="grid gap-3 sm:grid-cols-3">
              {DROPOFFS.map((d) => (
                <label key={d} className={`${radio} ${dropoff === d ? on : off}`}>
                  <input type="radio" name="dropoff" checked={dropoff === d} onChange={() => setDropoff(d)} className="mt-1 accent-[#866836]" />
                  <span>{DROPOFF_LABELS[L][d]}</span>
                </label>
              ))}
            </div>
            <label className="label mt-4" htmlFor="pp-dropoff-note">{t.dropoffNote}</label>
            <input id="pp-dropoff-note" type="text" value={dropoffNote} maxLength={200} placeholder={t.dropoffNotePlaceholder}
              onChange={(e) => setDropoffNote(e.target.value)} className="field" />
          </div>
        </fieldset>

        {/* — Le jour et le créneau — */}
        <fieldset className="paper p-6 sm:p-8">
          <legend className="sr-only">{tp.stepDay}</legend>
          <h2 className="font-display text-2xl font-light text-ink-800">{tp.stepDay}</h2>
          <p className="mt-2 text-[0.88rem] leading-relaxed text-ink-600">{tp.dayHelp}</p>
          {!plan ? (
            <p className="mt-5 text-[0.9rem] text-ink-600">{tp.errors.plan}</p>
          ) : slotsState === "loading" ? (
            <p className="mt-5 text-[0.9rem] text-ink-600" role="status">{t.slotLoading}</p>
          ) : slotsState === "error" ? (
            <p className="mt-5 text-[0.9rem] text-[#8E332C]" role="alert">{t.slotError}</p>
          ) : byDay.length === 0 ? (
            <p className="mt-5 text-[0.9rem] text-ink-600">{t.slotNone}</p>
          ) : (
            <div className="mt-6 space-y-5">
              {byDay.slice(0, days).map((d) => (
                <div key={d.date}>
                  <p className="text-[10px] uppercase tracking-[0.22em] text-gold-600">{slotDay(d.list[0], L)}</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {d.list.map((s) => {
                      const picked = slot?.date === s.date && slot.start === s.start;
                      return (
                        <button key={s.start} type="button" onClick={() => setSlot(s)} aria-pressed={picked}
                          className={`border px-3.5 py-2 text-[0.88rem] transition-colors ${picked ? on : off}`}>
                          {hmText(s.start, L)} – {hmText(s.end, L)}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
              {byDay.length > days && (
                <button type="button" onClick={() => setDays((n) => n + 7)}
                  className="text-[0.88rem] text-gold-700 underline decoration-gold-400 underline-offset-4">
                  {t.moreDates}
                </button>
              )}
            </div>
          )}
          {slot && plan && (
            <dl className="mt-6 grid gap-3 border-t border-gold-300/50 pt-5 text-[0.93rem]">
              <div><dt className="text-[10px] uppercase tracking-[0.22em] text-gold-600">{t.pickupOn}</dt><dd className="mt-1 text-ink-800">{slotText(slot, L)}</dd></div>
              <div>
                <dt className="text-[10px] uppercase tracking-[0.22em] text-gold-600">{tp.nextPassages}</dt>
                <dd className="mt-1 text-ink-800">
                  {rhythm(slot)} : {following.map((k) => slotDay({ ...slot, date: k }, L)).join(", ")}…
                </dd>
              </div>
            </dl>
          )}
          {show("slot") && plan && <p className="mt-3 text-[0.82rem] text-[#8E332C]">{show("slot")}</p>}
        </fieldset>

        {/* — Les coordonnées — */}
        <fieldset className="paper p-6 sm:p-8">
          <legend className="sr-only">{t.stepContact}</legend>
          <h2 className="font-display text-2xl font-light text-ink-800">{t.stepContact}</h2>
          <div className="mt-6 grid gap-5 sm:grid-cols-2">
            {([["name", t.name, "text", "name"], ["phone", t.phone, "tel", "tel"], ["email", t.email, "email", "email"]] as const).map(([k, label, type, ac]) => (
              <div key={k} className={k === "email" ? "sm:col-span-2" : undefined}>
                <label className="label" htmlFor={`pp-${k}`}>{label}</label>
                <input id={`pp-${k}`} type={type} value={v[k]} autoComplete={ac} maxLength={k === "email" ? 160 : 120}
                  onChange={(e) => setV((o) => ({ ...o, [k]: k === "phone" ? formatPhone(e.target.value) : e.target.value }))}
                  className="field" aria-invalid={show(k) ? "true" : undefined} />
                {show(k) && <p className="mt-1.5 text-[0.82rem] text-[#8E332C]">{show(k)}</p>}
              </div>
            ))}
          </div>
          <PartnerCodeField t={t} id="pp-partner" value={partnerCode} onChange={setPartnerCode} />
          <div className="mt-6">
            <label className="label" htmlFor="pp-comment">{t.comment}</label>
            <textarea id="pp-comment" rows={3} value={comment} maxLength={1000} placeholder={t.commentPlaceholder}
              onChange={(e) => setComment(e.target.value)} className="field resize-y" />
          </div>
        </fieldset>

        {/* pot de miel, en lecture seule comme dans les autres formulaires */}
        <input type="text" name="nivex_hp" value={hp} onChange={(e) => setHp(e.target.value)}
          tabIndex={-1} readOnly autoComplete="off" aria-hidden="true" className="absolute h-0 w-0 overflow-hidden opacity-0" />
      </div>

      {/* — Le montant du mois, puis l'envoi — */}
      <aside className="paper p-6 sm:p-8 lg:sticky lg:top-28">
        <h2 className="font-display text-2xl font-light text-ink-800">{tp.estimate}</h2>
        {!quote ? (
          <p className="mt-4 text-[0.88rem] leading-relaxed text-ink-600">{tp.estimateEmpty}</p>
        ) : (
          <dl className="mt-5 space-y-2 text-[0.9rem]">
            {quote.lines.filter((l) => l.kind !== "fee").map((l) => (
              <div key={l.key} className="flex justify-between gap-3">
                <dt className="text-ink-700">{l.label}{l.qty > 1 ? ` × ${l.qty}` : ""}</dt>
                <dd className="text-ink-800">{money(l.amountCents)}</dd>
              </div>
            ))}
            <div className="flex justify-between gap-3 border-t border-gold-300/50 pt-2">
              <dt className="text-ink-700">{t.fee}</dt>
              <dd className="text-ink-800">
                {!zone ? t.feeUnknown : (quote.lines.find((l) => l.kind === "fee")?.amountCents ?? 0) === 0 ? t.feeFree
                  : money(quote.lines.find((l) => l.kind === "fee")!.amountCents)}
              </dd>
            </div>
            <div className="flex justify-between gap-3 border-t border-gold-400/60 pt-3">
              <dt className="text-ink-800">{tp.total}</dt>
              <dd className="font-display text-[1.4rem] leading-none text-ink-800">{money(quote.cycleCents)}</dd>
            </div>
          </dl>
        )}
        <p className="mt-4 text-[0.82rem] leading-relaxed text-ink-600">{tp.payNote} {tp.firstNote}</p>

        <label className="mt-6 flex cursor-pointer items-start gap-3 text-[0.88rem] leading-snug text-ink-800">
          <input type="checkbox" checked={accept} onChange={(e) => setAccept(e.target.checked)}
            aria-invalid={show("accept") ? "true" : undefined} className="mt-0.5 accent-[#866836]" />
          <span>
            {tp.accept.split("{terms}")[0]}
            <Link href={`/${L}/collecte#conditions`} target="_blank" className="text-gold-700 underline decoration-gold-400 underline-offset-2">
              {tp.terms}
            </Link>
            {tp.accept.split("{terms}")[1]}
          </span>
        </label>

        {tried && firstError && !error && (
          <p role="alert" className="mt-5 text-[0.84rem] leading-relaxed text-[#8E332C]">{firstError}</p>
        )}
        {error && (
          <p role="alert" className="mt-5 border border-[#B4453C]/40 bg-[#B4453C]/5 px-4 py-3 text-[0.85rem] leading-relaxed text-[#8E332C]">
            {error}
          </p>
        )}
        <button type="submit" disabled={sending} className="btn mt-6 w-full">
          {sending ? t.submitting : tp.submit}
          {!sending && <ArrowIcon />}
        </button>
      </aside>
    </form>
  );
}
