import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { closeSuivi } from "@/lib/suivi-session";

export const runtime = "nodejs";

export async function POST() {
  closeSuivi(await cookies());
  return NextResponse.json({ ok: true }, { headers: { "cache-control": "no-store" } });
}
