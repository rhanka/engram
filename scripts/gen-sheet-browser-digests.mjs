// B2: the precomputed constant digests of the browser entry, as generated data.
//
// The browser graph of `@sentropic/engram/sheet-ontology/browser` hashes ~2.4 M code units of library
// constants while its modules evaluate. A bundle served inside a Sheets page may hold no ambient hash, so
// those digests are computed here, once, with `node:crypto`, and shipped as a table keyed by the
// hash-free identity of `src/ontology-guardian/constant-fingerprint.ts`.
//
// The graph is bundled with the digest seam replaced by a recorder, then run in this process: the table
// IS the Node computation, not a second implementation, and the shipped bundle carries no SHA-256.
// tests/sheet-ontology-browser-digests.test.ts proves the rows equal the Node computation preimage by
// preimage, and that a preimage the graph never hashes is refused for the host port.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** The recorder substituted for `src/ontology-guardian/canonical.js` while the graph is harvested. */
const RECORDER = `
import { createHash } from "node:crypto";
import { canonicalBytes } from "./canonical-core.js";
export { canonicalBytes, tryCanonicalBytes, parseCanonicalJsonObject } from "./canonical-core.js";
const rows = (globalThis.__ENGRAM_CONSTANT_ROWS__ ??= []);
const loose = (globalThis.__ENGRAM_LOOSE_HASHES__ ??= []);
const hash = (text) => createHash("sha256").update(text, "utf8").digest("hex");
export function sha256Hex(text) {
  loose.push(text);
  return hash(text);
}
export function constantDigest(id, preimage) {
  const bytes = canonicalBytes(preimage);
  const digest = hash(bytes);
  rows.push([id, bytes, digest]);
  return digest;
}
export function digestOfPreimage(preimage) {
  return sha256Hex(canonicalBytes(preimage));
}
`;

/** Loads the browser entry with the recorder live, then keys every declared constant by its index. */
const HARVEST = `
import { constantFingerprint } from "./src/ontology-guardian/constant-fingerprint.js";
import "./src/sheet-ontology-browser.js";
const rows = globalThis.__ENGRAM_CONSTANT_ROWS__ ?? [];
const table = rows.map(([id, bytes, digest]) => [constantFingerprint(bytes), bytes.length, id, digest]);
table.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] - b[1]));
globalThis.__ENGRAM_CONSTANT_TABLE__ = table;
globalThis.__ENGRAM_UNDECLARED__ = globalThis.__ENGRAM_LOOSE_HASHES__ ?? [];
`;

/** The browser build's substitutions, so the harvest sees the graph the shipped bundle evaluates. */
function substitutions() {
  const through = {
    "src/ontology-guardian/canonical.js": { path: "recorder", namespace: "engram-digest-recorder" },
    "src/bpmn-profile/descriptor.js": { path: resolve(ROOT, "src/bpmn-profile/bundle-inline.ts") },
    "src/bpmn-profile/bundle.js": { path: resolve(ROOT, "src/bpmn-profile/bundle-inline.ts") },
    "src/sheet-ontology/node-crypto.js": { path: resolve(ROOT, "src/sheet-ontology/node-crypto-absent.ts") },
  };
  return {
    name: "engram-harvest-substitutions",
    setup(build) {
      build.onResolve({ filter: /\.js$/ }, (args) => {
        if (!args.path.startsWith(".")) return null;
        const source = resolve(args.resolveDir, args.path);
        for (const [from, to] of Object.entries(through)) if (resolve(ROOT, from) === source) return to;
        return null;
      });
      build.onResolve({ filter: /^\.\.\/\.\.\/package\.json$/ }, () => ({ path: "manifest", namespace: "engram-version" }));
      build.onLoad({ filter: /.*/, namespace: "engram-version" }, () => ({
        contents: JSON.stringify({ version: JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).version }),
        loader: "json",
      }));
      build.onLoad({ filter: /.*/, namespace: "engram-digest-recorder" }, () => ({
        contents: RECORDER,
        loader: "js",
        resolveDir: join(ROOT, "src/ontology-guardian"),
      }));
    },
  };
}

/**
 * Bundles the browser entry with `./canonical.js` replaced by the recorder, runs it in this process and
 * returns `[fingerprint, length, id, digest]` rows sorted by index. This is the Node computation of every
 * module-load digest; it is the only place they are ever computed.
 *
 * NB1: the fingerprint is an index, so a row names the constant that owns its digest (`id`) and the browser
 * seam re-serializes that constant before answering. A module-load digest the graph computes outside
 * `constantDigest` is therefore undeclarable, and refuses here instead of shipping as an unproved row.
 */
async function harvestConstantDigests() {
  const { build } = createRequire(import.meta.url)("esbuild");
  const result = await build({
    stdin: { contents: HARVEST, resolveDir: ROOT, sourcefile: "harvest.ts", loader: "ts" },
    bundle: true,
    write: false,
    platform: "node",
    format: "cjs",
    target: "node20",
    logLevel: "silent",
    plugins: [substitutions()],
  });
  delete globalThis.__ENGRAM_CONSTANT_TABLE__;
  delete globalThis.__ENGRAM_UNDECLARED__;
  const executed = new Function("module", "exports", "require", "__dirname", "__filename", result.outputFiles[0].text);
  executed({ exports: {} }, {}, createRequire(join(ROOT, "package.json")), ROOT, join(ROOT, "harvest.cjs"));
  const undeclared = globalThis.__ENGRAM_UNDECLARED__ ?? [];
  if (undeclared.length > 0) {
    const heads = undeclared.map((text) => `${text.length}: ${JSON.stringify(text.slice(0, 40))}`);
    throw new Error(`harvest found a module-load digest no library constant declares (use constantDigest):\n${heads.join("\n")}`);
  }
  const table = globalThis.__ENGRAM_CONSTANT_TABLE__;
  if (!Array.isArray(table) || table.length === 0) throw new Error("harvest produced no constant digest");
  const keys = new Set();
  const constants = new Map();
  for (const [fingerprint, bytes, id, digest] of table) {
    const key = `${fingerprint}:${bytes}`;
    if (!/^[0-9a-f]{16}$/.test(fingerprint) || !/^[0-9a-f]{64}$/.test(digest)) throw new Error(`harvest produced a malformed row ${key}`);
    if (typeof id !== "string" || id.length === 0) throw new Error(`harvest produced a constant without id at ${key}`);
    // The ids ship inside the bundle, which the Sheets host serves after stripping comment-like text (H3).
    if (/\/\/|\/\*|<!--|-->/.test(id)) throw new Error(`harvest produced a constant id with comment-like text: ${id}`);
    const previous = constants.get(id);
    if (previous !== undefined && previous !== key) throw new Error(`harvest names two constants ${id}: ${previous} and ${key}`);
    if (previous !== undefined) continue;
    if (keys.has(key)) throw new Error(`harvest collision: two library constants share the key ${key}`);
    constants.set(id, key);
    keys.add(key);
  }
  return table.filter(([, bytes, id], at) => table.findIndex(([, other, otherId]) => other === bytes && otherId === id) === at);
}

/** The generated module: one row per constant, `[fingerprint, length, id, digest]`. */
export async function constantDigestsModule() {
  const table = await harvestConstantDigests();
  const rows = table.map(([fingerprint, bytes, id, digest]) => `  ["${fingerprint}", ${bytes}, "${id}", "${digest}"],`).join("\n");
  const module = `// GENERATED FILE — do not edit. \`node scripts/gen-sheet-browser-data.mjs\` rewrites it.
// B2: every digest the browser graph of \`@sentropic/engram/sheet-ontology/browser\` computes while its
// modules evaluate, precomputed with \`node:crypto\`. The browser seam (ontology-guardian/canonical-browser.ts)
// holds this table instead of a SHA-256, so the shipped bundle carries no unbound hash: a preimage that is
// not a library constant here is a runtime input, and only the validated host port may hash it.
// Rows are [64-bit FNV-1a fingerprint of the canonical preimage, its length, the id of the constant, the
// digest]. NB1: the fingerprint only locates the row; the seam re-serializes that constant and serves the
// digest only when the supplied preimage is exactly equal to it.
export const BROWSER_CONSTANT_DIGESTS: readonly (readonly [string, number, string, string])[] = [
${rows}
];
`;
  return { module, count: table.length };
}
