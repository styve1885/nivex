import { NextRequest, NextResponse, after } from "next/server";
import { requireOwner, clearSession, clearReauth, readReauth } from "@/lib/session";
import { deviceLabel } from "@/lib/safety-shared";
import { getSettingsStrict } from "@/lib/settings";
import { ownerAccessToken } from "@/lib/google";
import {
  addManualVisit, cancelManualVisit, dayBounds, gesture, listAccess, listDevices, pendingTest, revokeAll,
  resetCode, safetyState, setCode, startTest, tick, viewVisits, type Gesture, type ManualInput,
} from "@/lib/safety";
import { SAFETY_INBOX } from "@/lib/brand";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HEADERS = { "cache-control": "no-store" };

/** L'onglet Sécurité : les visites du jour et des sept jours suivants, le code, les appareils, le journal. */
export async function GET() {
  const owner = await requireOwner();
  if (!owner) return NextResponse.json({ ok: false }, { status: 401 });
  after(() => tick().catch(() => undefined));
  const now = new Date();
  const today = dayBounds(now);
  const [visits, state, devices, access, test, settings, google, reauth] = await Promise.all([
    viewVisits(today.start, new Date(today.end.getTime() + 7 * 86_400_000), now),
    safetyState(),
    listDevices(),
    listAccess(40),
    pendingTest(),
    getSettingsStrict(),
    ownerAccessToken().then((t) => Boolean(t), () => false),
    readReauth("code-suivi", owner.email),
  ]);
  return NextResponse.json({
    ok: true, now: now.toISOString(),
    today: visits.filter((v) => new Date(v.startsAt) < today.end),
    upcoming: visits.filter((v) => new Date(v.startsAt) >= today.end),
    code: { set: state.codeSet, setAt: state.codeSetAt?.toISOString() ?? null, lockedUntil: state.lockedUntil?.toISOString() ?? null,
      resetUntil: reauth?.until.toISOString() ?? null },
    devices: devices.map((d) => ({ ...d, firstSeen: d.firstSeen.toISOString(), lastSeen: d.lastSeen.toISOString() })),
    access: access.map((a) => ({ ...a, at: a.at.toISOString() })),
    test: test ? { dueAt: test.dueAt.toISOString() } : null,
    mail: { from: settings.ownerEmail, to: SAFETY_INBOX, google },
  }, { headers: HEADERS });
}

export async function POST(req: NextRequest) {
  const owner = await requireOwner();
  if (!owner) return NextResponse.json({ ok: false }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const action = String(body?.action ?? "");

  if (action === "arrive" || action === "extend" || action === "done") {
    const v = await gesture(String(body.key ?? ""), action as Gesture);
    return v ? NextResponse.json({ ok: true }) : NextResponse.json({ ok: false, error: "Visite introuvable ou annulée." }, { status: 404 });
  }
  if (action === "add") {
    const r = await addManualVisit(body.visit as ManualInput);
    return r.ok ? NextResponse.json(r) : NextResponse.json(r, { status: 400 });
  }
  if (action === "cancel") {
    return (await cancelManualVisit(String(body.key ?? "")))
      ? NextResponse.json({ ok: true }) : NextResponse.json({ ok: false, error: "Visite introuvable." }, { status: 404 });
  }
  if (action === "code") {
    const r = await setCode(body.current, body.next);
    return r.ok ? NextResponse.json(r) : NextResponse.json(r, { status: 400 });
  }
  if (action === "reset_code") {
    /* « Code oublié » : seulement dans les dix minutes qui suivent une
       connexion Google faite pour cela, par le compte de l'artisan. */
    if (!(await readReauth("code-suivi", owner.email))) {
      return NextResponse.json({ ok: false, error: "Confirmez d'abord votre identité avec Google (« Code oublié »)." }, { status: 403 });
    }
    const r = await resetCode(body.next, body.again, deviceLabel(req.headers.get("user-agent")));
    if (!r.ok) return NextResponse.json(r, { status: 400 });
    await clearReauth();
    return NextResponse.json({ ok: true, at: r.at.toISOString() });
  }
  if (action === "revoke_all") {
    await revokeAll();
    await clearSession();
    return NextResponse.json({ ok: true });
  }
  if (action === "test") {
    const r = await startTest();
    return r.ok ? NextResponse.json({ ok: true, dueAt: r.dueAt.toISOString() }) : NextResponse.json(r, { status: 409 });
  }
  if (action === "tick") {
    /* Pendant un essai, l'onglet ouvert fait tourner la vérification. */
    const r = await tick();
    return NextResponse.json({ ok: true, ...r });
  }
  return NextResponse.json({ ok: false, error: "Action inconnue." }, { status: 400 });
}
