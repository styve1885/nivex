import Link from "next/link";
import { redirect } from "next/navigation";
import { requireOwner, getSession } from "@/lib/session";
import { SafetyPanel } from "@/components/safety/SafetyPanel";

export const dynamic = "force-dynamic";

/**
 * L'onglet Sécurité, seul, pour le téléphone (11 décembre 2026) : un favori
 * sur cette adresse, et « J'arrive », « Prolonger », « Terminé » sont à un
 * toucher, sans recharger tout l'espace artisan.
 */
export default async function SecuritePage() {
  if (!(await getSession())) redirect("/admin/login");
  const owner = await requireOwner().catch(() => null);
  if (!owner) redirect("/admin/login?error=not_owner");
  return (
    <main className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
      <header className="mb-8 flex items-center justify-between border-b border-gold-300/40 pb-5">
        <div>
          <p className="text-[9px] uppercase tracking-[0.26em] text-gold-600">Espace artisan</p>
          <h1 className="font-display text-2xl font-normal text-ink-800">Sécurité</h1>
        </div>
        <Link href="/admin" className="text-[10px] uppercase tracking-[0.18em] text-ink-500 hover:text-gold-600">Tout l&apos;admin</Link>
      </header>
      <SafetyPanel />
    </main>
  );
}
