import { NextRequest, NextResponse } from "next/server";
import { requireOwner } from "@/lib/session";
import { addPhoto, deletePhoto, listPhotos, PickupError, readPhoto } from "@/lib/pickups";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f-]{36}$/i;

/**
 * Les photos de défauts d'une collecte (6 décembre 2026), gardées en base
 * et réduites dans le navigateur avant l'envoi.
 * - GET ?pickup=<id> : la liste ; GET ?id=<photo> : l'image.
 * - POST (multipart : pickup, photo) : une photo de plus.
 * - DELETE ?id=<photo>.
 */
export async function GET(req: NextRequest) {
  if (!(await requireOwner())) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  const p = new URL(req.url).searchParams;
  const id = p.get("id"), pickup = p.get("pickup");
  if (id && UUID.test(id)) {
    const photo = await readPhoto(id);
    if (!photo) return NextResponse.json({ ok: false, error: "not_found" }, { status: 404 });
    return new NextResponse(new Uint8Array(photo.data), {
      headers: { "content-type": photo.mime, "cache-control": "private, max-age=3600", "x-content-type-options": "nosniff" },
    });
  }
  if (pickup && UUID.test(pickup)) {
    return NextResponse.json({ ok: true, photos: (await listPhotos(pickup)).map((x) => x.id) });
  }
  return NextResponse.json({ ok: false, error: "invalid" }, { status: 400 });
}

export async function POST(req: NextRequest) {
  if (!(await requireOwner())) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  const form = await req.formData().catch(() => null);
  const pickup = String(form?.get("pickup") ?? "");
  const file = form?.get("photo");
  if (!UUID.test(pickup) || !(file instanceof Blob)) return NextResponse.json({ ok: false, error: "invalid" }, { status: 400 });
  try {
    const id = await addPhoto(pickup, file.type, new Uint8Array(await file.arrayBuffer()));
    return NextResponse.json({ ok: true, id });
  } catch (e) {
    if (e instanceof PickupError) return NextResponse.json({ ok: false, error: e.code }, { status: 409 });
    console.error("[nivex] photo refusée :", e);
    return NextResponse.json({ ok: false, error: "server_error" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  if (!(await requireOwner())) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  const id = new URL(req.url).searchParams.get("id") ?? "";
  if (!UUID.test(id)) return NextResponse.json({ ok: false, error: "invalid" }, { status: 400 });
  await deletePhoto(id);
  return NextResponse.json({ ok: true });
}
