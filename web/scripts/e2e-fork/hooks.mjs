// Module resolution for running web/src TypeScript in Node with type stripping: the "@/" alias and
// extensionless relative imports inside web/src. Registered by loader.mjs.
import { statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const SRC = path.join(WEB, "src");

const isFile = (p) => {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
};
const probe = (base) => [base, `${base}.ts`, path.join(base, "index.ts")].find(isFile) ?? null;

export async function resolve(spec, ctx, next) {
  if (spec.startsWith("@/")) {
    const f = probe(path.join(SRC, spec.slice(2)));
    if (f) return { url: pathToFileURL(f).href, shortCircuit: true };
  }
  const parent = ctx.parentURL?.startsWith("file:") ? fileURLToPath(ctx.parentURL) : null;
  if (parent && (spec.startsWith("./") || spec.startsWith("../")) && !/\.(m?js|json|tsx?)$/.test(spec)) {
    const f = probe(path.resolve(path.dirname(parent), spec));
    if (f) return { url: pathToFileURL(f).href, shortCircuit: true };
  }
  return next(spec, ctx);
}
