import { allowed, readCapture } from "@/lib/db/files";
export async function GET(request: Request) {
  const q = new URL(request.url).searchParams;
  const path = q.get("path") || "";
  if (!allowed(path, q.get("expires") || "", q.get("signature") || ""))
    return new Response(null, { status: 403 });
  const image = await readCapture(path);
  if (!image || !["image/png", "image/jpeg", "image/webp"].includes(image.mime))
    return new Response(null, { status: 404 });
  return new Response(image.bytes, {
    headers: {
      "content-type": image.mime,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
