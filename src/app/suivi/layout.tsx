import type { Metadata, Viewport } from "next";
import { cormorant, jost } from "@/lib/fonts";
import { siteViewport } from "@/lib/seo";
import "../globals.css";

/*
 * La page de suivi de sécurité (11 décembre 2026) : une racine à part, comme
 * l'espace artisan. Rien de la vitrine n'y est chargé — ni mesure, ni tag
 * Google —, et aucun moteur ne l'indexe.
 */

export const metadata: Metadata = {
  title: { absolute: "Suivi de sécurité · NIVEX" },
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
  referrer: "no-referrer",
};

export const viewport: Viewport = siteViewport;

export default function SuiviLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr-CA" className={`${cormorant.variable} ${jost.variable}`}>
      <body>
        <div className="min-h-screen bg-linen-100">{children}</div>
      </body>
    </html>
  );
}
