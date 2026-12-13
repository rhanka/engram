// Generates src/bpmn-profile/descriptor-inline.generated.ts: the vendored
// bpmn-moddle descriptor as an inlined module, for the browser entry
// (`@sentropic/engram/sheet-ontology/browser`), which may read no file (H3).
//
// The descriptor text is stored with every forward slash replaced by U+0000 and
// restored at load: the served bundle must hold no comment-like text, and
// `http://www.omg.org/...` inside JSON is exactly that. Digests of the restored
// text are pinned here and re-proved against the vendored file by
// tests/sheet-ontology-bpmn-inline.test.ts.
//
//   node scripts/gen-sheet-browser-data.mjs           rewrite the module
//   node scripts/gen-sheet-browser-data.mjs --check   fail if it is stale
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SOURCE = join(ROOT, "src/bpmn-profile/vendor/bpmn-moddle-10.3.1/resources/bpmn/json/bpmn.json");
const TARGET = join(ROOT, "src/bpmn-profile/descriptor-inline.generated.ts");
const MARK = "\\u0000";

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

const current = (() => {
  try {
    return readFileSync(TARGET, "utf8");
  } catch {
    return null;
  }
})();

if (process.argv.includes("--check")) {
  if (current !== module) {
    console.error(`stale: ${TARGET} does not match ${SOURCE}; run node scripts/gen-sheet-browser-data.mjs`);
    process.exitCode = 1;
  } else {
    console.log(`inlined descriptor up to date (sha256 ${sha256}, ${bytes} bytes)`);
  }
} else if (current === module) {
  console.log(`inlined descriptor unchanged (sha256 ${sha256}, ${bytes} bytes)`);
} else {
  writeFileSync(TARGET, module);
  console.log(`wrote ${TARGET} (sha256 ${sha256}, ${bytes} bytes, ${MARK} marks)`);
}
