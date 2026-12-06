"use client";

import { useState } from "react";
import { ArrowIcon, CheckIcon } from "./Icons";
import { EMAIL_RE, formatPhone } from "./booking/Stepper.helpers";
import type { ProFormText } from "@/lib/i18n/pro";

type Key = "business" | "name" | "phone" | "email" | "message";

/**
 * Le formulaire NIVEX Pro (page `/pro`) : nom du commerce, personne,
 * téléphone, courriel, message. Il part à `/api/pro`, qui envoie un courriel
 * « Demande NIVEX Pro » et ne crée aucune réservation. Il ne reçoit que ses
 * libellés.
 */
export function ProForm({ t, locale }: { t: ProFormText; locale: "fr" | "en" }) {
  const [v, setV] = useState<Record<Key, string>>({ business: "", name: "", phone: "", email: "", message: "" });
  const [hp, setHp] = useState("");
  const [touched, setTouched] = useState<Partial<Record<Key, boolean>>>({});
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const errors: Record<Key, string | null> = {
    business: v.business.trim().length < 2 ? t.errors.required : null,
    name: v.name.trim().length < 2 ? t.errors.required : null,
    phone: v.phone.replace(/\D/g, "").length < 10 ? t.errors.phone : null,
    email: !EMAIL_RE.test(v.email.trim()) ? t.errors.email : null,
    message: v.message.trim().length < 10 ? t.errors.short : null,
  };
  const valid = Object.values(errors).every((e) => !e);
  const set = (k: Key) => (x: string) => setV((o) => ({ ...o, [k]: k === "phone" ? formatPhone(x) : x }));
  const blur = (k: Key) => () => setTouched((o) => ({ ...o, [k]: true }));
  const shown = (k: Key) => (touched[k] ? errors[k] : null);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setTouched({ business: true, name: true, phone: true, email: true, message: true });
    if (!valid || sending) return;
    setSending(true);
    setError(null);
    try {
      const res = await fetch("/api/pro", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          locale, business: v.business.trim(), name: v.name.trim(), phone: v.phone.trim(),
          email: v.email.trim().toLowerCase(), message: v.message.trim(), hp,
        }),
      });
      const d = await res.json().catch(() => null);
      if (!res.ok || !d?.ok) {
        setError(d?.error === "rate_limited" ? t.errors.rate : t.errors.generic);
        return;
      }
      setSent(true);
    } catch {
      setError(t.errors.generic);
    } finally {
      setSending(false);
    }
  }

  if (sent) {
    return (
      <div role="status" className="paper flex flex-col items-center px-8 py-14 text-center">
        <span className="flex h-14 w-14 items-center justify-center rounded-full border border-gold-400 text-gold-600">
          <CheckIcon className="h-6 w-6" />
        </span>
        <p className="mt-7 font-display text-2xl font-normal leading-snug text-ink-800">{t.success}</p>
      </div>
    );
  }

  return (
    <form onSubmit={send} className="paper p-7 sm:p-10" noValidate>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field id="p-business" label={t.business} value={v.business} onChange={set("business")} onBlur={blur("business")}
          error={shown("business")} autoComplete="organization" />
        <Field id="p-name" label={t.name} value={v.name} onChange={set("name")} onBlur={blur("name")}
          error={shown("name")} autoComplete="name" />
        <Field id="p-phone" label={t.phone} value={v.phone} onChange={set("phone")} onBlur={blur("phone")}
          error={shown("phone")} type="tel" autoComplete="tel" />
        <Field id="p-email" label={t.email} value={v.email} onChange={set("email")} onBlur={blur("email")}
          error={shown("email")} type="email" autoComplete="email" />
      </div>
      <div className="mt-5">
        <label className="label" htmlFor="p-message">{t.message}</label>
        <textarea id="p-message" rows={5} value={v.message} maxLength={4000} placeholder={t.messagePlaceholder}
          onChange={(e) => set("message")(e.target.value)} onBlur={blur("message")}
          aria-invalid={shown("message") ? "true" : undefined}
          aria-describedby={shown("message") ? "p-message-err" : undefined}
          className="field resize-y" />
        {shown("message") && <p id="p-message-err" className="mt-1.5 text-[11px] text-[#8E332C]">{shown("message")}</p>}
      </div>

      {/* pot de miel, sous un nom que le remplissage automatique ignore */}
      <input type="text" name="nivex_hp" value={hp} onChange={(e) => setHp(e.target.value)}
        tabIndex={-1} readOnly autoComplete="off" aria-hidden="true"
        className="absolute h-0 w-0 overflow-hidden opacity-0" />

      {error && (
        <p role="alert" className="mt-6 border border-[#B4453C]/40 bg-[#B4453C]/5 px-4 py-3 text-[0.85rem] leading-relaxed text-[#8E332C]">
          {error}
        </p>
      )}

      <button type="submit" disabled={sending} className="btn mt-8 w-full sm:w-auto">
        {sending ? t.submitting : t.submit}
        {!sending && <ArrowIcon />}
      </button>
    </form>
  );
}

function Field({ id, label, value, onChange, onBlur, error, type = "text", autoComplete }: {
  id: string; label: string; value: string; onChange: (v: string) => void; onBlur: () => void;
  error: string | null; type?: string; autoComplete?: string;
}) {
  return (
    <div>
      <label className="label" htmlFor={id}>{label}</label>
      <input id={id} type={type} value={value} autoComplete={autoComplete}
        onChange={(e) => onChange(e.target.value)} onBlur={onBlur}
        aria-invalid={error ? "true" : undefined}
        aria-describedby={error ? `${id}-err` : undefined}
        className="field" />
      {error && <p id={`${id}-err`} className="mt-1.5 text-[11px] text-[#8E332C]">{error}</p>}
    </div>
  );
}
