// Generates the browser data of `@sentropic/engram/sheet-ontology/browser`, which may read no file and
// may hold no ambient hash (H3, B2):
//
//  - `src/bpmn-profile/descriptor-inline.generated.ts`: the vendored bpmn-moddle descriptor as an inlined
//    module. The text is stored with every forward slash replaced by U+0000 and restored at load: the
//    served bundle must hold no comment-like text, and `http://www.omg.org/...` inside JSON is exactly
//    that. Digests of the restored text are pinned here and re-proved against the vendored file by
//    tests/sheet-ontology-bpmn-inline.test.ts.
//  - `src/ontology-guardian/constant-digests.generated.ts`: every digest the browser graph computes while
//    its modules evaluate, precomputed by ./gen-sheet-browser-digests.mjs. The shipped bundle carries no
//    SHA-256; the seam serves these constants and refuses anything else for the host port.
//
//   node scripts/gen-sheet-browser-data.mjs           rewrite both modules
//   node scripts/gen-sheet-browser-data.mjs --check   fail if either is stale
//
// `build:bundles` calls `generateSheetBrowserData` before tsup: a clean checkout has neither module, and
// every path that builds a bundle must produce them (M1).
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { constantDigestsModule } from "./gen-sheet-browser-digests.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SOURCE = join(ROOT, "src/bpmn-profile/vendor/bpmn-moddle-10.3.1/resources/bpmn/json/bpmn.json");
const DESCRIPTOR_TARGET = join(ROOT, "src/bpmn-profile/descriptor-inline.generated.ts");
const DIGESTS_TARGET = join(ROOT, "src/ontology-guardian/constant-digests.generated.ts");

/** The inlined descriptor module (one JSON literal, every slash marked). */
function descriptorModule() {
  const text = readFileSync(SOURCE, "utf8");
  const sha256 = createHash("sha256").update(text, "utf8").digest("hex");
  const bytes = Buffer.byteLength(text, "utf8");
  const marked = JSON.stringify(text.split("/").join("\u0000"));
  const module = `// GENERATED FILE — do not edit. \`node scripts/gen-sheet-browser-data.mjs\` rewrites it.
// The vendored resources/bpmn/json/bpmn.json of bpmn-moddle 10.3.1, inlined for the
// browser entry. Every forward slash is stored as U+0000 and restored at load, so this
// module's emitted text never holds two adjacent slashes (H3: the Sheets host strips
// comment-like text, string literals included). tests/sheet-ontology-bpmn-inline.test.ts
// proves the restored text byte-identical to the vendored file by digest.
import { fwdSlash } from "../comment-safe.js";

const SLASH_MARK = String.fromCharCode(0);

/** The vendored bpmn.json text, byte for byte (${bytes} UTF-8 bytes). */
export const BPMN_DESCRIPTOR_JSON: string = ${marked}.split(SLASH_MARK).join(fwdSlash());

/** SHA-256 of BPMN_DESCRIPTOR_JSON, equal to BPMN_RESOURCE_SHA256["resources/bpmn/json/bpmn.json"]. */
export const BPMN_DESCRIPTOR_SHA256 = "${sha256}";
export const BPMN_DESCRIPTOR_BYTES = ${bytes};
`;
  return { module, summary: `sha256 ${sha256}, ${bytes} bytes` };
}

const readOrNull = (target) => {
  try {
    return readFileSync(target, "utf8");
  } catch {
    return null;
  }
};

/**
 * Rewrites both generated modules, or — with `check` — throws if either differs from what it would be.
 * The descriptor comes first and is written before the harvest: `bundle-inline.ts` imports it, so a clean
 * checkout cannot load the graph the harvest runs.
 */
export async function generateSheetBrowserData({ check = false } = {}) {
  const descriptor = descriptorModule();
  const staleDescriptor = `stale: ${DESCRIPTOR_TARGET} does not match the vendored descriptor; run node scripts/gen-sheet-browser-data.mjs`;
  if (readOrNull(DESCRIPTOR_TARGET) !== descriptor.module) {
    if (check) throw new Error(staleDescriptor);
    writeFileSync(DESCRIPTOR_TARGET, descriptor.module);
  }
  const digests = await constantDigestsModule();
  const staleDigests = `stale: ${DIGESTS_TARGET} does not match the Node computation; run node scripts/gen-sheet-browser-data.mjs`;
  if (readOrNull(DIGESTS_TARGET) !== digests.module) {
    if (check) throw new Error(staleDigests);
    writeFileSync(DIGESTS_TARGET, digests.module);
  }
  const summary = `inlined descriptor (${descriptor.summary}) and ${digests.count} constant digests`;
  return check ? `${summary} up to date` : `${summary} written`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  generateSheetBrowserData({ check: process.argv.includes("--check") }).then(
    (message) => console.log(message),
    (error) => {
      console.error(error.message);
      process.exitCode = 1;
    },
  );
}
