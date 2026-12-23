/**
 * GET /covers/<name>: a picture from the cover library ("library:<name>" on an
 * event), at an address that never changes. The pictures themselves are
 * built by Next.js under /_next/static/media/<name>.<hash>.jpg, whose hash
 * changes when the file does, so this redirects there.
 *
 * Used when the extension puts an event's cover on another platform (the
 * listing source's coverUrl, services/extension.ts): the backend can't know
 * the built file's hashed name, but it knows this address.
 */
import { COVER_LIBRARY } from "@/lib/covers";

export async function GET(request: Request, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  const image = Object.hasOwn(COVER_LIBRARY, name) ? COVER_LIBRARY[name] : undefined;
  if (!image) return new Response("Not found", { status: 404 });
  return new Response(null, {
    status: 307,
    headers: { location: new URL(image.src, request.url).toString(), "cache-control": "public, max-age=3600" },
  });
}
