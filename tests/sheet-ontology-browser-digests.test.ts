import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { BPMN_V2 } from "../src/bpmn-profile/bundle.js";
import { ARCHI_V1 } from "../src/ontology-guardian/archi-profile.js";
import { sha256Hex as browserSha256Hex } from "../src/ontology-guardian/canonical-browser.js";
import { canonicalBytes } from "../src/ontology-guardian/canonical-core.js";
import { GENERIC_V1_DECLARATION, ARCHIMATE_V1_DECLARATION, UML_V1_DECLARATION } from "../src/ontology-guardian/diagram-skeletons.js";
import { ARCHIMATE_V2, GENERIC_V2, UML_V2 } from "../src/ontology-guardian/diagram-profiles.js";
import { BROWSER_CONSTANT_DIGESTS } from "../src/ontology-guardian/constant-digests.generated.js";
import { NATIVE_DIAGRAM_PROFILE_PINS } from "../src/sheet-ontology/metamodel-pins.js";

// S9b (B2): the browser half of the digest seam holds NO SHA-256. Every digest the bundle needs at module
// load is a library constant, produced by `scripts/gen-sheet-browser-data.mjs` with `node:crypto` and
// carried as data; a preimage the graph never hashes at load is a runtime input, which only the host port
// may hash. This test proves the precomputed data equal to the Node computation, preimage by preimage.

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const node = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex");

/** Preimages whose digest the browser graph computes while it evaluates. */
const CONSTANTS: readonly (readonly [string, unknown])[] = [
  ["generic@1 skeleton", GENERIC_V1_DECLARATION],
  ["archimate@1 skeleton", ARCHIMATE_V1_DECLARATION],
  ["uml@1 skeleton", UML_V1_DECLARATION],
  ["generic@2", GENERIC_V2.declaration],
  ["archimate@2", ARCHIMATE_V2.declaration],
  ["uml@2", UML_V2.declaration],
  ["archi@1", ARCHI_V1.declaration],
  ["bpmn@2", BPMN_V2.declaration],
];

describe("browser constant digests (B2)", () => {
  it("precomputes every module-load digest, equal to the Node computation", () => {
    expect(BROWSER_CONSTANT_DIGESTS.length).toBeGreaterThan(30);
    for (const [name, value] of CONSTANTS) {
      const preimage = canonicalBytes(value);
      expect(browserSha256Hex(preimage), `${name} digest diverges from node:crypto`).toBe(node(preimage));
    }
  });

  it("refuses any preimage the module-load graph never hashes: runtime hashing is the host port", () => {
    expect(() => browserSha256Hex("")).toThrow(/sheet-crypto-port-missing/);
    const altered = canonicalBytes(GENERIC_V1_DECLARATION).replace("generic", "generix");
    expect(() => browserSha256Hex(altered)).toThrow(/sheet-crypto-port-missing/);
  });

  it("publishes the precomputed artefact digests through the sheet pins", () => {
    for (const pin of NATIVE_DIAGRAM_PROFILE_PINS) expect(pin.artifactDigest).toMatch(/^[0-9a-f]{64}$/);
    // The three skeleton artefact digests are the ones `metamodel-pins.ts` computes at module load.
    const skeletons = { "generic@1": GENERIC_V1_DECLARATION, "archimate@1": ARCHIMATE_V1_DECLARATION, "uml@1": UML_V1_DECLARATION };
    const pinned = NATIVE_DIAGRAM_PROFILE_PINS.filter((pin) => pin.profileId in skeletons);
    expect(pinned).toHaveLength(3);
    for (const pin of pinned) {
      expect(browserSha256Hex(canonicalBytes(skeletons[pin.profileId as keyof typeof skeletons]))).toBe(pin.artifactDigest);
    }
    expect(browserSha256Hex(canonicalBytes(BPMN_V2.declaration))).toBe(BPMN_V2.artifactDigest);
  });

  it("ships no portable SHA-256 of its own", () => {
    // The one implementation the review found is gone: no source module may carry it back.
    expect(existsSync(join(ROOT, "src/ontology-guardian/sha256.ts"))).toBe(false);
  });
});
