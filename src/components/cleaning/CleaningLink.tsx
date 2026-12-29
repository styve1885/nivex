import Link from "next/link";
import { cleaningPath, getCleaningText } from "@/lib/i18n/cleaning";

/** « Nous nettoyons aussi vos vêtements… » : le lien de Tarifs et de la collecte vers la grille du nettoyage. */
export function CleaningLink({ locale, className = "" }: { locale: "fr" | "en"; className?: string }) {
  const t = getCleaningText(locale);
  const [before, after] = t.elsewhere.split("{link}");
  return (
    <p className={className}>
      {before}
      <Link href={cleaningPath(locale)} className="text-gold-700 underline decoration-gold-400 underline-offset-2 hover:text-gold-600">
        {t.linkText}
      </Link>
      {after}
    </p>
  );
}
