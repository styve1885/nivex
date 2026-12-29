"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ArrowIcon, CheckIcon } from "../Icons";
import { EMAIL_RE, formatPhone, isPhoneValid } from "../booking/Stepper.helpers";
import { PartnerCodeField, partnerHint } from "../booking/PartnerCodeField";
import { readAttribution } from "../SiteMeasurement";
import { reportConversion } from "@/lib/google-ads";
import type { PickupFormText } from "@/lib/i18n/pickup";
import {
  DROPOFFS, DROPOFF_LABELS, hmText, normalizePostal, pickupZone, quotePickup, slotDay, slotText,
  type Dropoff, type PickupProduct, type PickupSlot,
} from "@/lib/pickup-shared";
import { formatMoney } from "@/lib/time";
import { cleaningFromPickup, quoteCleaning } from "@/lib/cleaning-shared";

/**
 * Le formulaire de collecte (`/collecte/reserver`, 6 décembre 2026).
 *
 * Une seule page : les pièces, les options, l'adresse, le créneau de
 * collecte (avec la livraison qu'il donne), les coordonnées. L'estimation se
 * calcule ici pour l'afficher ; le serveur refait tout (`createPickup`). Il ne
 * reçoit que ses libellés et les réglages qu'il affiche.
 */

export type PickupFormConfig = {
  locale: "fr" | "en";
  currency: string;
  products: Pick<PickupProduct, "key" | "fr" | "en" | "priceCents" | "washCents" | "linen">[];
  hangerCents: number;
  hangerMax: number;
  feeACents: number;
  feeBCents: number;
  freeFromCents: number;
  zoneA: string[];
  zoneB: string[];
  /** « 24 heures », « 3 jours » : les délais des réglages, déjà écrits. */
  hours: string;
  days: string;
  /** « 450-367-6231 ». */
  phone: string;
};

type Offered = PickupSlot & { delivery: PickupSlot };
type Contact = "name" | "phone" | "email" | "address";

export function PickupForm({ t, c }: { t: PickupFormText; c: PickupFormConfig }) {
  const L = c.locale;
  const money = (x: number) => formatMoney(x, c.currency, L);

  const [counts, setCounts] = useState<Record<string, number>>({});
  const [wash, setWash] = useState<boolean | null>(null);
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

  const [slots, setSlots] = useState<Offered[] | null>(null);
  const [slotsState, setSlotsState] = useState<"idle" | "loading" | "error">("idle");
  const [slot, setSlot] = useState<Offered | null>(null);
  const [days, setDays] = useState(7);

  const [tried, setTried] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ ref: string; pickup: string; delivery: string } | null>(null);

  /* Les créneaux dépendent du lavage : la livraison n'est pas la même. */
  useEffect(() => {
    if (wash === null) return;
    let alive = true;
    fetch(`/api/pickups/slots?wash=${wash ? 1 : 0}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (!alive) return;
        if (d?.ok && Array.isArray(d.slots)) { setSlots(d.slots); setSlotsState("idle"); }
        else setSlotsState("error");
      })
      .catch(() => { if (alive) setSlotsState("error"); });
    return () => { alive = false; };
  }, [wash]);

  const code = normalizePostal(postal);
  const zone = code.length >= 3 ? pickupZone(code, c) : null;
  const outOfZone = code.length >= 3 && !zone;

  /* Avec nettoyage (29 décembre 2026), les pièces de la grille du nettoyage
     suivent ses prix, avant taxes ; les autres restent au prix du repassage.
     Le serveur refait le même partage (`createPickup`). */
  const split = useMemo(() => (wash === true ? cleaningFromPickup(counts) : null), [counts, wash]);
  const cq = useMemo(() => (split ? quoteCleaning(split.cleaning, L) : null), [split, L]);
  const quote = useMemo(
    () => quotePickup(split ? split.unmatched : counts, c.products.map((p) => ({ ...p, active: true })),
      { wash: false, hanger, zone, extraCents: cq?.subtotalCents ?? 0 }, c, L),
    [split, counts, hanger, zone, c, L, cq],
  );
  const pieces = quote.pieces + (cq?.pieces ?? 0);
  const preTax = quote.totalCents + (cq?.subtotalCents ?? 0);
  const taxes = (cq?.gstCents ?? 0) + (cq?.qstCents ?? 0);
  const [noteBefore, noteAfter] = t.cleaningNote.split("{link}");

  const errors = {
    pieces: pieces === 0 ? t.errors.pieces : null,
    wash: wash === null ? t.chooseFirst : null,
    postal: code.length < 6 || !zone ? t.errors.postal : null,
    address: v.address.trim().length < 5 ? t.errors.address : null,
    slot: !slot ? t.errors.slot : null,
    name: v.name.trim().length < 2 ? t.errors.name : null,
    phone: !isPhoneValid(v.phone) ? t.errors.phone : null,
    email: !EMAIL_RE.test(v.email.trim()) ? t.errors.email : null,
    cleanDry: wash === false && !cleanDry ? t.errors.cleanDry : null,
    accept: !accept ? t.errors.accept : null,
  };
  const firstError = Object.values(errors).find(Boolean) ?? null;
  const show = (k: keyof typeof errors) => (tried ? errors[k] : null);

  const setCount = (key: string, n: number) =>
    setCounts((o) => ({ ...o, [key]: Math.max(0, Math.min(500, Number.isFinite(n) ? Math.round(n) : 0)) }));

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setTried(true);
    setError(null);
    if (firstError || sending || !slot || wash === null) return;
    setSending(true);
    try {
      const res = await fetch("/api/pickups", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          locale: L, name: v.name.trim(), email: v.email.trim().toLowerCase(), phone: v.phone.trim(),
          address: v.address.trim(), postalCode: code, dropoff, dropoffNote: dropoffNote.trim(),
          counts: Object.fromEntries(Object.entries(counts).filter(([, n]) => n > 0)),
          wash, hanger, perfume, starch, cleanDry: wash ? true : cleanDry, accept: true,
          partnerCode: partnerCode.trim(), comment: comment.trim(),
          slot: { date: slot.date, start: slot.start, end: slot.end }, hp,
          /* La provenance quitte le navigateur ici, avec la commande. */
          attribution: readAttribution(),
        }),
      });
      const d = await res.json().catch(() => null);
      if (!res.ok || !d?.ok) {
        const code = d?.error;
        if (code === "slot_taken" || code === "invalid_slot") {
          setError(t.errors.taken);
          setSlot(null);
          fetch(`/api/pickups/slots?wash=${wash ? 1 : 0}`, { cache: "no-store" })
            .then((r) => r.json()).then((x) => { if (x?.ok) setSlots(x.slots); }).catch(() => {});
        } else if (code === "rate_limited") setError(t.errors.rate);
        else if (code === "paused") setError(t.errors.paused);
        else if (code === "out_of_area") setError(t.outOfZone.replace("{phone}", c.phone));
        else if (code === "clean_dry") setError(t.errors.cleanDry);
        else if (code === "no_pieces") setError(t.errors.pieces);
        else setError(t.errors.generic);
        return;
      }
      /* La commande est enregistrée : la conversion Google Ads part, une
         fois pour ce numéro, au montant estimé (frais compris, sans taxe). */
      reportConversion(d.ref, typeof d.estimateCents === "number" ? d.estimateCents : null);
      setDone({ ref: d.ref, pickup: slotText(slot, L), delivery: slotText(slot.delivery, L) });
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch {
      setError(t.errors.generic);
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
        <h2 className="mt-7 font-display text-3xl font-light text-ink-800">{t.doneTitle}</h2>
        <p className="mt-5 max-w-lg text-[1rem] leading-[1.8] text-ink-700">
          {t.doneBody.replace("{pickup}", done.pickup).replace("{delivery}", done.delivery)}
        </p>
        <p className="mt-6 text-[11px] uppercase tracking-[0.22em] text-gold-600">
          {t.doneRef} <span className="ml-1 font-sans text-[0.95rem] normal-case tracking-normal text-ink-800">{done.ref}</span>
        </p>
      </div>
    );
  }

  /* Les créneaux par jour, les premiers jours d'abord. */
  const byDay: { date: string; list: Offered[] }[] = [];
  for (const s of slots ?? []) {
    const last = byDay[byDay.length - 1];
    if (last?.date === s.date) last.list.push(s); else byDay.push({ date: s.date, list: [s] });
  }
  const garments = c.products.filter((p) => !p.linen);
  const linen = c.products.filter((p) => p.linen);
  const radio = "flex cursor-pointer items-start gap-3 border px-4 py-3.5 text-[0.93rem] leading-snug transition-colors";
  const on = "border-gold-500 bg-linen-100 text-ink-800";
  const off = "border-gold-300/60 bg-linen-50 text-ink-700 hover:border-gold-400";

  return (
    <form onSubmit={send} noValidate className="grid gap-10 lg:grid-cols-[1fr_20rem] lg:items-start">
      <div className="space-y-10">
        {/* — Les pièces — */}
        <fieldset className="paper p-6 sm:p-8">
          <legend className="sr-only">{t.stepPieces}</legend>
          <h2 className="font-display text-2xl font-light text-ink-800">{t.stepPieces}</h2>
          <p className="mt-2 text-[0.88rem] leading-relaxed text-ink-600">{t.piecesHelp}</p>
          {[garments, linen].filter((g) => g.length).map((group, gi) => (
            <ul key={gi} className="mt-6 border-t border-gold-300/40">
              {group.map((p) => {
                const n = counts[p.key] ?? 0;
                const label = L === "en" ? p.en : p.fr;
                return (
                  <li key={p.key} className="flex items-center justify-between gap-4 border-b border-gold-300/40 py-3">
                    <span className="min-w-0">
                      <span className="block text-[0.95rem] text-ink-800">{label}</span>
                      <span className="block text-[0.8rem] text-ink-500">
                        {money(p.priceCents)}
                      </span>
                    </span>
                    <span className="flex flex-none items-center gap-2">
                      <button type="button" onClick={() => setCount(p.key, n - 1)} disabled={n === 0}
                        aria-label={`${L === "en" ? "Fewer" : "Moins de"} ${label}`}
                        className="h-9 w-9 border border-gold-300/70 text-lg leading-none text-ink-700 disabled:opacity-30">−</button>
                      <input type="number" inputMode="numeric" min={0} max={500} value={n || ""} placeholder="0"
                        aria-label={label} onChange={(e) => setCount(p.key, Number(e.target.value))}
                        className="field h-9 w-14 px-1 py-0 text-center" />
                      <button type="button" onClick={() => setCount(p.key, n + 1)}
                        aria-label={`${L === "en" ? "More" : "Plus de"} ${label}`}
                        className="h-9 w-9 border border-gold-300/70 text-lg leading-none text-ink-700">+</button>
                    </span>
                  </li>
                );
              })}
            </ul>
          ))}
          {show("pieces") && <p className="mt-3 text-[0.82rem] text-[#8E332C]">{show("pieces")}</p>}
        </fieldset>

        {/* — Les options — */}
        <fieldset className="paper p-6 sm:p-8">
          <legend className="sr-only">{t.stepOptions}</legend>
          <h2 className="font-display text-2xl font-light text-ink-800">{t.stepOptions}</h2>
          <div className="mt-6 grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label={t.wash}>
            {[false, true].map((w) => (
              <label key={String(w)} className={`${radio} ${wash === w ? on : off}`}>
                <input type="radio" name="wash" checked={wash === w} onChange={() => { if (w !== wash) { setWash(w); setSlotsState("loading"); setSlot(null); } }} className="mt-1 accent-[#866836]" />
                <span>
                  <span className="block">{w ? t.wash : t.noWash}</span>
                  <span className="mt-0.5 block text-[0.8rem] text-ink-500">
                    {t.washHelp.replace("{days}", w ? c.days : c.hours)}
                  </span>
                </span>
              </label>
            ))}
          </div>
          {show("wash") && <p className="mt-3 text-[0.82rem] text-[#8E332C]">{show("wash")}</p>}
          {wash === true && (
            <p className="mt-3 text-[0.85rem] leading-relaxed text-ink-600">
              {noteBefore}
              <Link href={`/${L}/${L === "en" ? "cleaning" : "nettoyage"}`} target="_blank"
                className="text-gold-700 underline decoration-gold-400 underline-offset-2">{t.cleaningGrid}</Link>
              {noteAfter}
            </p>
          )}

          {c.hangerMax > 0 && (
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
                          {t.hangerHelp.replace("{max}", String(c.hangerMax)).replace("{price}", money(c.hangerCents))}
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

          {wash === false && (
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
            <label className="label" htmlFor="pk-postal">{t.postal}</label>
            <input id="pk-postal" type="text" value={postal} maxLength={7} autoComplete="postal-code" autoCapitalize="characters"
              spellCheck={false} onChange={(e) => setPostal(e.target.value)} className="field uppercase"
              aria-invalid={show("postal") || outOfZone ? "true" : undefined} aria-describedby="pk-postal-note" />
            <p id="pk-postal-note" role="status" className="mt-2 text-[0.84rem] leading-relaxed text-ink-600">
              {outOfZone ? t.outOfZone.replace("{phone}", c.phone) : zone ? t.inZone.replace("{zone}", zone) : t.postalHelp}
            </p>
          </div>
          <div className="mt-5">
            <label className="label" htmlFor="pk-address">{t.address}</label>
            <input id="pk-address" type="text" value={v.address} maxLength={200} autoComplete="street-address"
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
            <label className="label mt-4" htmlFor="pk-dropoff-note">{t.dropoffNote}</label>
            <input id="pk-dropoff-note" type="text" value={dropoffNote} maxLength={200} placeholder={t.dropoffNotePlaceholder}
              onChange={(e) => setDropoffNote(e.target.value)} className="field" />
          </div>
        </fieldset>

        {/* — Le créneau — */}
        <fieldset className="paper p-6 sm:p-8">
          <legend className="sr-only">{t.stepSlot}</legend>
          <h2 className="font-display text-2xl font-light text-ink-800">{t.stepSlot}</h2>
          <p className="mt-2 text-[0.88rem] leading-relaxed text-ink-600">{t.slotHelp}</p>
          {wash === null ? (
            <p className="mt-5 text-[0.9rem] text-ink-600">{t.chooseFirst}</p>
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
          {slot && (
            <dl className="mt-6 grid gap-3 border-t border-gold-300/50 pt-5 text-[0.93rem] sm:grid-cols-2">
              <div><dt className="text-[10px] uppercase tracking-[0.22em] text-gold-600">{t.pickupOn}</dt><dd className="mt-1 text-ink-800">{slotText(slot, L)}</dd></div>
              <div><dt className="text-[10px] uppercase tracking-[0.22em] text-gold-600">{t.deliveryOn}</dt><dd className="mt-1 text-ink-800">{slotText(slot.delivery, L)}</dd></div>
            </dl>
          )}
          {show("slot") && wash !== null && <p className="mt-3 text-[0.82rem] text-[#8E332C]">{show("slot")}</p>}
        </fieldset>

        {/* — Les coordonnées — */}
        <fieldset className="paper p-6 sm:p-8">
          <legend className="sr-only">{t.stepContact}</legend>
          <h2 className="font-display text-2xl font-light text-ink-800">{t.stepContact}</h2>
          <div className="mt-6 grid gap-5 sm:grid-cols-2">
            {([["name", t.name, "text", "name"], ["phone", t.phone, "tel", "tel"], ["email", t.email, "email", "email"]] as const).map(([k, label, type, ac]) => (
              <div key={k} className={k === "email" ? "sm:col-span-2" : undefined}>
                <label className="label" htmlFor={`pk-${k}`}>{label}</label>
                <input id={`pk-${k}`} type={type} value={v[k]} autoComplete={ac} maxLength={k === "email" ? 160 : 120}
                  onChange={(e) => setV((o) => ({ ...o, [k]: k === "phone" ? formatPhone(e.target.value) : e.target.value }))}
                  className="field" aria-invalid={show(k) ? "true" : undefined} />
                {show(k) && <p className="mt-1.5 text-[0.82rem] text-[#8E332C]">{show(k)}</p>}
              </div>
            ))}
          </div>
          <PartnerCodeField t={t} id="pk-partner" value={partnerCode} onChange={setPartnerCode} />
          <div className="mt-6">
            <label className="label" htmlFor="pk-comment">{t.comment}</label>
            <textarea id="pk-comment" rows={3} value={comment} maxLength={1000} placeholder={t.commentPlaceholder}
              onChange={(e) => setComment(e.target.value)} className="field resize-y" />
          </div>
        </fieldset>

        {/* pot de miel. En lecture seule : dans une vraie balise <form>, Edge remplissait
            ce champ avec le reste, et un vrai client recevait « Trop de demandes ».
            Le remplissage automatique de Chromium saute les champs en lecture seule. */}
        <input type="text" name="nivex_hp" value={hp} onChange={(e) => setHp(e.target.value)}
          tabIndex={-1} readOnly autoComplete="off" aria-hidden="true" className="absolute h-0 w-0 overflow-hidden opacity-0" />
      </div>

      {/* — L'estimation, puis l'envoi — */}
      <aside className="paper p-6 sm:p-8 lg:sticky lg:top-28">
        <h2 className="font-display text-2xl font-light text-ink-800">{t.estimate}</h2>
        {pieces === 0 ? (
          <p className="mt-4 text-[0.88rem] leading-relaxed text-ink-600">{t.estimateEmpty}</p>
        ) : (
          <dl className="mt-5 space-y-2 text-[0.9rem]">
            {quote.lines.filter((l) => l.kind !== "fee").map((l) => (
              <div key={l.key} className="flex justify-between gap-3">
                <dt className="text-ink-700">{l.label}{l.qty > 1 || l.kind !== "product" ? ` × ${l.qty}` : ""}</dt>
                <dd className="text-ink-800">{money(l.amountCents)}</dd>
              </div>
            ))}
            {cq?.lines.map((l) => (
              <div key={`cl-${l.key}`} className="flex justify-between gap-3">
                <dt className="text-ink-700">{t.cleaningLine} · {l.label}{l.qty > 1 ? ` × ${l.qty}` : ""}</dt>
                <dd className="whitespace-nowrap text-ink-800">{money(l.amountCents)} <span className="text-[0.75rem] text-ink-500">{t.plusTax}</span></dd>
              </div>
            ))}
            <div className="flex justify-between gap-3 border-t border-gold-300/50 pt-2">
              <dt className="text-ink-700">{t.fee}</dt>
              <dd className="text-ink-800">
                {quote.subtotalCents + (cq?.subtotalCents ?? 0) >= c.freeFromCents ? t.feeFree : zone ? money(quote.feeCents) : t.feeUnknown}
              </dd>
            </div>
            {cq && taxes > 0 && (
              <>
                <div className="flex justify-between gap-3">
                  <dt className="text-ink-700">{t.gst}</dt>
                  <dd className="text-ink-800">{money(cq.gstCents)}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-ink-700">{t.qst}</dt>
                  <dd className="text-ink-800">{money(cq.qstCents)}</dd>
                </div>
              </>
            )}
            <div className="flex justify-between gap-3 border-t border-gold-400/60 pt-3">
              <dt className="text-ink-800">{t.total}</dt>
              <dd className="font-display text-[1.4rem] leading-none text-ink-800">{money(preTax + taxes)}</dd>
            </div>
          </dl>
        )}
        {quote.subtotalCents + (cq?.subtotalCents ?? 0) < c.freeFromCents && (
          <p className="mt-4 text-[0.82rem] text-gold-700">{t.freeFrom.replace("{amount}", money(c.freeFromCents))}</p>
        )}
        <p className="mt-4 text-[0.82rem] leading-relaxed text-ink-600">{t.finalNote}</p>

        <label className="mt-6 flex cursor-pointer items-start gap-3 text-[0.88rem] leading-snug text-ink-800">
          <input type="checkbox" checked={accept} onChange={(e) => setAccept(e.target.checked)}
            aria-invalid={show("accept") ? "true" : undefined} className="mt-0.5 accent-[#866836]" />
          <span>
            {t.accept.split("{terms}")[0]}
            <Link href={`/${L}/collecte#conditions`} target="_blank" className="text-gold-700 underline decoration-gold-400 underline-offset-2">
              {t.terms}
            </Link>
            {t.accept.split("{terms}")[1]}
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
          {sending ? t.submitting : t.submit}
          {!sending && <ArrowIcon />}
        </button>
      </aside>
    </form>
  );
}
