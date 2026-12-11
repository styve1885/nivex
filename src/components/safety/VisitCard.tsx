"use client";

import type { VisitView } from "@/lib/safety";
import { STATUS_LABELS } from "@/lib/safety-shared";

const TZ = "America/Toronto";

export function hour(iso: string | null): string {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("fr-CA", { timeZone: TZ, hour: "numeric", minute: "2-digit" }).format(new Date(iso));
}

export function day(iso: string): string {
  return new Intl.DateTimeFormat("fr-CA", { timeZone: TZ, weekday: "long", day: "numeric", month: "long", year: "numeric" })
    .format(new Date(iso)).replace(/^./, (c) => c.toUpperCase());
}

const BADGE: Record<VisitView["status"], string> = {
  planned: "border-gold-300 text-gold-600",
  ongoing: "border-ink-800 text-ink-800",
  done: "border-ink-800/20 text-ink-500",
  alert: "border-ink-800 bg-ink-800 text-linen-100 font-medium",
  cancelled: "border-ink-800/20 text-ink-400 line-through",
};

/**
 * Une visite, telle que la page de suivi et l'admin la montrent : date,
 * heures prévues et réelles, adresse, client, type, statut. `children` porte
 * les boutons de l'artisan ; la page de suivi n'en a aucun.
 */
export function VisitCard({ v, children, withDate = true }: { v: VisitView; children?: React.ReactNode; withDate?: boolean }) {
  const alert = v.status === "alert";
  return (
    <article className={`border bg-linen-50 p-5 ${alert ? "border-ink-800 border-l-4" : "border-gold-300/50"}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          {withDate && <p className="text-[0.78rem] text-ink-500">{day(v.startsAt)}</p>}
          <p className="font-display text-xl text-ink-800">
            {hour(v.startsAt)} – {hour(v.plannedEnd)}
            {v.extendedMinutes > 0 && <span className="ml-2 text-[0.8rem] font-sans text-ink-500">(prolongée de {v.extendedMinutes} min)</span>}
          </p>
          <p className="text-[0.82rem] text-gold-600">{v.kindLabel}{v.ref ? ` · ${v.ref}` : ""}</p>
        </div>
        <span className={`border px-2.5 py-1 text-[10px] uppercase tracking-[0.16em] ${BADGE[v.status]}`}>
          {STATUS_LABELS[v.status]}
        </span>
      </div>
      <dl className="mt-4 grid gap-x-6 gap-y-1.5 text-[0.88rem] text-ink-700 sm:grid-cols-[9rem_1fr]">
        <dt className="text-ink-500">Adresse</dt><dd>{v.address}</dd>
        <dt className="text-ink-500">Client</dt>
        <dd>{v.clientName} · <a className="text-gold-600 underline underline-offset-4" href={`tel:${v.clientPhone.replace(/[^\d+]/g, "")}`}>{v.clientPhone}</a></dd>
        <dt className="text-ink-500">Arrivée réelle</dt><dd>{hour(v.arrivedAt)}</dd>
        <dt className="text-ink-500">Fin réelle</dt><dd>{hour(v.doneAt)}</dd>
        <dt className="text-ink-500">Sur place</dt><dd>{v.staffName}</dd>
        {v.alertAt && <><dt className="text-ink-500">Alerte envoyée</dt><dd>{hour(v.alertAt)}</dd></>}
        {v.note && <><dt className="text-ink-500">Note</dt><dd>{v.note}</dd></>}
      </dl>
      {children}
    </article>
  );
}
