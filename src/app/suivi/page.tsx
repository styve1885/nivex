import { SuiviBoard } from "@/components/safety/SuiviBoard";

export const dynamic = "force-dynamic";

/** La page de suivi : le code d'abord, puis les visites, en lecture seule. */
export default function SuiviPage() {
  return <SuiviBoard />;
}
