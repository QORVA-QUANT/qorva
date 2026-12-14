// A new token's details document (name, ticker, description, picture, links), passed on to Montra's
// metadata store (src/lib/launchUpload.ts). Only these fields, each checked, go through.

import { forward, overLimit, refuse } from "@/lib/launchUpload";

const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f]/;
const LINKS = ["website", "twitter", "telegram", "discord"] as const;

const text = (v: unknown, max: number) => (typeof v === "string" && v.length <= max && !CONTROL.test(v) ? v : null);

function https(v: unknown) {
  if (typeof v !== "string" || v.length > 200) return null;
  try {
    return new URL(v).protocol === "https:" ? v : null;
  } catch {
    return null;
  }
}

export async function POST(request: Request) {
  if (Number(request.headers.get("content-length") ?? 0) > 8_000) return refuse("too long", 413);
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return refuse("not JSON");
  }
  const name = text(body.name, 32)?.trim();
  const symbol = text(body.symbol, 12)?.trim();
  const description = text(body.description ?? "", 280)?.trim() ?? null;
  const image =
    typeof body.image === "string" && /^(ipfs:\/\/|https:\/\/)\S{4,300}$/.test(body.image) ? body.image : null;
  if (!name || !symbol || !/^[A-Za-z0-9]{1,12}$/.test(symbol)) return refuse("name and ticker");
  if (description == null) return refuse("description");
  if (!image) return refuse("picture");
  const doc: Record<string, string> = { name, symbol, description, image };
  for (const k of LINKS) {
    if (body[k] == null || body[k] === "") continue;
    const v = https(body[k]);
    if (!v) return refuse(`${k} must be an https:// link`);
    doc[k] = v;
  }
  if (overLimit(request, "metadata")) return refuse("busy", 429);
  return forward("", JSON.stringify(doc), "application/json");
}
