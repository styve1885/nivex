import { getSettingsStrict } from "@/lib/settings";
import { llmsFullText } from "@/lib/llms";
import { getPickupConfig } from "@/lib/pickups";

/**
 * /llms-full.txt : le détail que /llms.txt résume — pièces à l'unité, frais
 * par zone, conditions, questions et réponses —, écrit depuis les réglages
 * comme les pages (voir lib/llms.ts). Mêmes règles que /llms.txt : préparé à
 * la construction, relu toutes les cinq minutes, lecture stricte.
 */
export const revalidate = 300;

export async function GET() {
  const [s, pickup] = await Promise.all([getSettingsStrict(), getPickupConfig()]);
  return new Response(llmsFullText(s, pickup), {
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
}
