import { z } from "zod";
import { ensureSchema, logEvent, sql } from "./db";
import { cleanCleaning, freezeCleaning, hasCleaning, type Cleaning } from "./cleaning-shared";
import { MANUAL_KINDS, type ManualKind } from "./safety-shared";
import { PickupError } from "./pickups";

/*
 * Le nettoyage des visites ajoutées à la main (29 décembre 2026) : l'artisan y
 * inscrit, depuis l'onglet Collectes, les pièces de la grille qu'il emporte
 * chez le nettoyeur, l'express et le coût du nettoyeur.
 *
 * La colonne `cleaning` vit sur `nivex_safety_visits`, mais le suivi de
 * sécurité ne la lit jamais (lib/safety.ts, la page /suivi) : un montant n'a
 * rien à faire chez la personne-ressource. Un test y veille.
 */

type Row = Record<string, unknown>;

export type ManualCleaningVisit = {
  id: string;
  kind: ManualKind;
  kindLabel: string;
  clientName: string;
  address: string;
  startsAt: string;
  endsAt: string;
  cancelled: boolean;
  cleaning: Cleaning | null;
};

/** Les visites ajoutées des 120 derniers jours et des 30 prochains, la plus récente d'abord. Jamais l'essai de l'alerte. */
export async function listManualCleaning(now = new Date()): Promise<ManualCleaningVisit[]> {
  await ensureSchema();
  const from = new Date(now.getTime() - 120 * 86_400_000).toISOString();
  const to = new Date(now.getTime() + 30 * 86_400_000).toISOString();
  const rows = (await sql()`
    SELECT id, kind, client_name, address, starts_at, ends_at, cancelled_at, cleaning
    FROM nivex_safety_visits
    WHERE NOT is_test AND starts_at >= ${from} AND starts_at <= ${to}
    ORDER BY starts_at DESC LIMIT 200`) as Row[];
  return rows.map((r) => {
    const kind = (String(r.kind) in MANUAL_KINDS ? String(r.kind) : "autre") as ManualKind;
    return {
      id: String(r.id), kind, kindLabel: MANUAL_KINDS[kind],
      clientName: String(r.client_name ?? ""), address: String(r.address ?? ""),
      startsAt: new Date(r.starts_at as string).toISOString(), endsAt: new Date(r.ends_at as string).toISOString(),
      cancelled: r.cancelled_at != null,
      cleaning: r.cleaning ? cleanCleaning(r.cleaning) : null,
    };
  });
}

export const ManualCleaningInput = z.object({
  id: z.string().uuid(),
  cleaning: z.object({
    counts: z.record(z.string(), z.number().int().min(0).max(500)),
    express: z.boolean().optional(),
    costCents: z.number().int().min(0).max(10_000_000).nullable().optional(),
  }),
});

/** Inscrit le nettoyage d'une visite ajoutée ; vide, il s'efface. Le prix de chaque pièce garde celui de sa première saisie. */
export async function saveManualCleaning(input: z.infer<typeof ManualCleaningInput>): Promise<Cleaning | null> {
  await ensureSchema();
  const q = sql();
  const rows = (await q`SELECT cleaning FROM nivex_safety_visits WHERE id = ${input.id} AND NOT is_test`) as Row[];
  if (!rows[0]) throw new PickupError("not_found");
  const previous = rows[0].cleaning ? cleanCleaning(rows[0].cleaning) : null;
  const next = freezeCleaning(input.cleaning, previous);
  const value = hasCleaning(next) ? next : null;
  await q`UPDATE nivex_safety_visits SET cleaning = ${value ? JSON.stringify(value) : null}::jsonb WHERE id = ${input.id}`;
  await logEvent("cleaning_saved", { source: "manual", pieces: value ? value.lines.length : 0 });
  return value;
}
