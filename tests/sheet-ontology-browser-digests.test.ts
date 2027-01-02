import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";

// S9b (B2): the browser half of the digest seam holds NO SHA-256. Every digest the bundle needs at module
// load is a library constant, produced by `scripts/gen-sheet-browser-data.mjs` with `node:crypto` and
// carried as data; a preimage the graph never hashes at load is a runtime input, which only the host port
// may hash. This test proves the precomputed data equal to the Node computation, preimage by preimage.
//
// NB1: the graph below is loaded with `./canonical.js` resolved to `./canonical-browser.js` — the
// substitution `tsup.config.ts` applies to the shipped bundle, replayed here by a factory that returns the
// real module. These assertions therefore describe the page, not the Node twin: a digest is served only
// after the constant its row names is re-serialized and found exactly equal to the supplied preimage.
vi.mock("../src/ontology-guardian/canonical.js", () => import("../src/ontology-guardian/canonical-browser.js"));

import { BPMN_V2, BPMN_BUNDLE_0_3_0 } from "../src/bpmn-profile/bundle.js";
import { ARCHI_V1 } from "../src/ontology-guardian/archi-profile.js";
import { BROWSER_CONSTANT_DIGESTS } from "../src/ontology-guardian/constant-digests.generated.js";
import { constantFingerprint } from "../src/ontology-guardian/constant-fingerprint.js";
import { canonicalBytes, constantDigest, plantConstantDigestRow, sha256Hex as browserSha256Hex } from "../src/ontology-guardian/canonical-browser.js";
import { GENERIC_V1_DECLARATION, ARCHIMATE_V1_DECLARATION, UML_V1_DECLARATION } from "../src/ontology-guardian/diagram-skeletons.js";
import { ARCHIMATE_V2, GENERIC_V2, UML_V2, ARCHIMATE_0_3_0, GENERIC_0_3_0, UML_0_3_0 } from "../src/ontology-guardian/diagram-profiles.js";
import { DIAGRAM_SCHEMAS_0XY } from "../src/ontology-guardian/diagram-schemas.js";
import { NATIVE_DIAGRAM_PROFILE_PINS } from "../src/sheet-ontology/metamodel-pins.js";
import { createSheetOntologyBrowser } from "../src/sheet-ontology-browser.js";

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
  ["generic@0.3.0", GENERIC_0_3_0.declaration],
  ["archimate@0.3.0", ARCHIMATE_0_3_0.declaration],
  ["uml@0.3.0", UML_0_3_0.declaration],
  ["bpmn@0.3.0", BPMN_BUNDLE_0_3_0.profile.declaration],
  ...DIAGRAM_SCHEMAS_0XY.map(({ pin, schema }) => [`${pin.id}@${pin.version}`, schema] as const),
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

  it("ships no preimage: every row is an index, a constant name and a digest", () => {
    for (const row of BROWSER_CONSTANT_DIGESTS) {
      expect(row).toHaveLength(4);
      const [fingerprint, bytes, id, digest] = row;
      expect(fingerprint).toMatch(/^[0-9a-f]{16}$/);
      expect(Number.isInteger(bytes) && bytes > 0).toBe(true);
      // A name, never bytes: the longest value a row may carry is a digest.
      expect(typeof id).toBe("string");
      expect(id.length).toBeGreaterThan(0);
      expect(id.length).toBeLessThanOrEqual(64);
      expect(digest).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  // NB1, the ruling made executable: the 64-bit fingerprint is an INDEX, never a proof. The collision is
  // forced here — no real second preimage of the same fingerprint is searched for — by planting the row a
  // colliding preimage would need, pointing at a real constant id. The seam must still refuse it.
  it("serves a digest only for the exact library constant its row names (NB1)", () => {
    // Positive control first: a planted row, a constant declared through the seam, and the digest comes
    // back. The index-hit path is therefore live, so the refusals below are the equality proof rather than
    // an absent row.
    const witness = { witness: "constant" };
    const witnessBytes = canonicalBytes(witness);
    const witnessDigest = node(witnessBytes);
    const witnessRow = plantConstantDigestRow(constantFingerprint(witnessBytes), witnessBytes.length, "test:witness", witnessDigest);
    try {
      expect(constantDigest("test:witness", witness)).toBe(witnessDigest);
      expect(browserSha256Hex(witnessBytes)).toBe(witnessDigest);
      // Same length, same id, one character different: the index hit is forced on the same row.
      const near = witnessBytes.replace("constant", "constanT");
      expect(near).not.toBe(witnessBytes);
      expect(near.length).toBe(witnessBytes.length);
      const nearRow = plantConstantDigestRow(constantFingerprint(near), near.length, "test:witness", witnessDigest);
      try {
        expect(() => browserSha256Hex(near)).toThrow(/sheet-crypto-port-missing/);
        expect(browserSha256Hex(witnessBytes)).toBe(witnessDigest);
        // An index hit naming no registered constant is refused as well.
        const ghost = plantConstantDigestRow(constantFingerprint(near), near.length, "test:unregistered", witnessDigest);
        try {
          expect(() => browserSha256Hex(near)).toThrow(/sheet-crypto-port-missing/);
        } finally {
          ghost();
        }
      } finally {
        nearRow();
      }
    } finally {
      witnessRow();
    }

    // The same proof on a real constant of the shipped table.
    const constant = canonicalBytes(GENERIC_V1_DECLARATION);
    const altered = constant.replace("generic", "generix");
    expect(altered).not.toBe(constant);
    expect(altered.length).toBe(constant.length);
    expect(constantFingerprint(altered)).not.toBe(constantFingerprint(constant));

    const row = BROWSER_CONSTANT_DIGESTS.find(([, , id]) => id === "declaration:generic@1");
    expect(row, "the generic@1 declaration is not a row of the table").toBeDefined();
    const [fingerprint, bytes, id, digest] = row!;
    expect(bytes).toBe(constant.length);
    expect(fingerprint).toBe(constantFingerprint(constant));
    expect(digest).toBe(node(constant));
    expect(browserSha256Hex(constant)).toBe(digest);

    // The index hit now answers for the altered preimage, with that real constant id and its real digest.
    const restore = plantConstantDigestRow(constantFingerprint(altered), altered.length, id, digest);
    try {
      expect(() => browserSha256Hex(altered)).toThrow(/sheet-crypto-port-missing/);
      // The row still answers for the preimage it does describe: planting is scoped, not disarming.
      expect(browserSha256Hex(constant)).toBe(digest);
      // Refused by the seam means hashed by the host port, which is the only hashing a page may do.
      expect(createSheetOntologyBrowser({ sha256Hex: node }).crypto.sha256Hex(altered)).toBe(node(altered));
    } finally {
      restore();
    }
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
