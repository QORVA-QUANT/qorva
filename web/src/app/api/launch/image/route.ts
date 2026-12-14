// A new token's picture, passed on to Montra's metadata store (src/lib/launchUpload.ts).

import { forward, overLimit, refuse } from "@/lib/launchUpload";

const TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"];
const MAX = 2 * 1024 * 1024;

// The first bytes of each allowed format, so the declared type is what the file really is.
const MAGIC: Record<string, (b: Uint8Array) => boolean> = {
  "image/png": (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47,
  "image/jpeg": (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  "image/gif": (b) => b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38,
  "image/webp": (b) =>
    b[0] === 0x52 &&
    b[1] === 0x49 &&
    b[2] === 0x46 &&
    b[3] === 0x46 &&
    b[8] === 0x57 &&
    b[9] === 0x45 &&
    b[10] === 0x42,
};

export async function POST(request: Request) {
  const type = (request.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (!TYPES.includes(type)) return refuse("PNG, JPEG, WebP or GIF only", 415);
  if (Number(request.headers.get("content-length") ?? 0) > MAX) return refuse("2 MB at most", 413);
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.length === 0) return refuse("empty picture");
  if (bytes.length > MAX) return refuse("2 MB at most", 413);
  if (!MAGIC[type](bytes)) return refuse("the file is not the picture type it claims", 415);
  if (overLimit(request, "image")) return refuse("busy", 429);
  return forward("/image", bytes, type);
}
