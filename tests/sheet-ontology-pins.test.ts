import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import pkg from "../package.json";
import { ARCHI_V1, ARCHI_V1_PIN } from "../src/ontology-guardian/archi-profile.js";
import { canonicalBytes, sha256Hex } from "../src/ontology-guardian/canonical.js";
import { contentDiagramDigest } from "../src/ontology-guardian/digests.js";
import {
  ARCHIMATE_V1_DECLARATION,
  GENERIC_V1_DECLARATION,
  UML_V1_DECLARATION,
} from "../src/ontology-guardian/diagram-skeletons.js";
import {
  ARCHIMATE_V2,
  GENERIC_V2,
  UML_V2,
  expandArchimateTuples,
} from "../src/ontology-guardian/diagram-profiles.js";
import {
  ARCHIMATE_CONCEPT_NAMES,
  ARCHIMATE_MATRIX_CELLS,
  RELATION_KEY,
} from "../src/ontology-guardian/diagram-matrix-data.js";
import {
  ARCHIMATE_V1_PIN,
  GENERIC_V1_PIN,
  UML_V1_PIN,
} from "../src/ontology-guardian/diagram-skeletons.js";
import {
  ARCHIMATE_V2_PIN,
  GENERIC_V2_PIN,
  UML_V2_PIN,
} from "../src/ontology-guardian/diagram-registry.js";
import { BPMN_V2, BPMN_V2_PIN } from "../src/bpmn-profile/bundle.js";
import {
  NATIVE_DIAGRAM_PROFILE_PINS,
  expandMatrixEncoding,
} from "../src/sheet-ontology/metamodel-pins.js";
import { NODE_SHEET_CRYPTO_PORT } from "../src/sheet-ontology/node-crypto.js";

// S3a RED: NATIVE_DIAGRAM_PROFILE_PINS (§2.2), NODE_SHEET_CRYPTO_PORT
// (§3.1) and parameterised expandMatrixEncoding (§2.1, D-07): parity with
// expandArchimateTuples(), ARCHIMATE_V2.contentDigest match, 1-letter flip
// changes the digest, square/known-letter refusal sheet-meta-field-invalid.

const NATIVE_ENCODING = {
  relationKey: RELATION_KEY,
  conceptNames: ARCHIMATE_CONCEPT_NAMES,
  rows: ARCHIMATE_MATRIX_CELLS,
} as const;

function archimateDigestWith(tuples: readonly unknown[]): string {
  const decl = ARCHIMATE_V2.declaration as Record<string, readonly unknown[]>;
  const constraints = (decl["constraints"] as readonly Record<string, unknown>[]).map((c) =>
    c["kind"] === "relationship-matrix" ? { ...c, tuples } : c,
  );
  return contentDiagramDigest({
    profile: "archimate@2",
    completeness: "complete",
    entityTypes: decl["entityTypes"] as readonly unknown[],
    portTypes: decl["portTypes"] as readonly unknown[],
    relationTypes: decl["relationTypes"] as readonly unknown[],
    constraints,
    limits: { maxEndpointsPerRelation: 2 },
  });
}

describe("sheet-ontology S3a node crypto port (§3.1)", () => {
  it("hashes UTF-8 via SHA-256 like node:crypto", () => {
    expect(NODE_SHEET_CRYPTO_PORT.sha256Hex("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
    for (const text of ["", "café", "𐀀"]) {
      expect(NODE_SHEET_CRYPTO_PORT.sha256Hex(text)).toBe(
        createHash("sha256").update(text, "utf8").digest("hex"),
      );
    }
    expect(NODE_SHEET_CRYPTO_PORT.sha256Hex("x")).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("sheet-ontology S3a native pins (§2.2)", () => {
  it("pins the 5 governed profiles plus the 3 superseded @1 pins", () => {
    expect(NATIVE_DIAGRAM_PROFILE_PINS.map((p) => p.profileId).sort()).toEqual(
      ["archi@1", "archimate@1", "archimate@2", "bpmn@2", "generic@1", "generic@2", "uml@1", "uml@2"].sort(),
    );
    const keys = NATIVE_DIAGRAM_PROFILE_PINS.map((p) => `${p.metamodel}\0${p.ref}`);
    expect(new Set(keys).size).toBe(NATIVE_DIAGRAM_PROFILE_PINS.length);
  });

  it("is deeply frozen at runtime", () => {
    expect(Object.isFrozen(NATIVE_DIAGRAM_PROFILE_PINS)).toBe(true);
    expect(NATIVE_DIAGRAM_PROFILE_PINS.every((p) => Object.isFrozen(p))).toBe(true);
  });

  it("derives every digest and lifecycle from governed code, never literals", () => {
    const byId = new Map(NATIVE_DIAGRAM_PROFILE_PINS.map((p) => [p.profileId, p]));
    const governed: Readonly<Record<string, { contentDigest: string; artifactDigest: string }>> = {
      "generic@2": GENERIC_V2,
      "archimate@2": ARCHIMATE_V2,
      "uml@2": UML_V2,
      "archi@1": ARCHI_V1,
      "bpmn@2": BPMN_V2,
    };
    const pins = {
      "generic@2": GENERIC_V2_PIN,
      "archimate@2": ARCHIMATE_V2_PIN,
      "uml@2": UML_V2_PIN,
      "archi@1": ARCHI_V1_PIN,
      "bpmn@2": BPMN_V2_PIN,
      "generic@1": GENERIC_V1_PIN,
      "archimate@1": ARCHIMATE_V1_PIN,
      "uml@1": UML_V1_PIN,
    } as const;
    for (const [profileId, pin] of Object.entries(pins)) {
      const entry = byId.get(profileId);
      expect(entry, profileId).toBeDefined();
      expect(entry!.metamodel).toBe(pin.id);
      expect(entry!.ref).toBe(pin.version);
      expect(entry!.contentDigest).toBe(pin.contentDigest);
      expect(entry!.engramPackageVersion).toBe(pkg.version);
    }
    for (const [profileId, g] of Object.entries(governed)) {
      expect(byId.get(profileId)!.contentDigest).toBe(g.contentDigest);
      expect(byId.get(profileId)!.artifactDigest).toBe(g.artifactDigest);
    }
    expect(byId.get("generic@1")!.artifactDigest).toBe(
      sha256Hex(canonicalBytes(GENERIC_V1_DECLARATION)),
    );
    expect(byId.get("archimate@1")!.artifactDigest).toBe(
      sha256Hex(canonicalBytes(ARCHIMATE_V1_DECLARATION)),
    );
    expect(byId.get("uml@1")!.artifactDigest).toBe(
      sha256Hex(canonicalBytes(UML_V1_DECLARATION)),
    );
    for (const profileId of ["generic@2", "archimate@2", "uml@2", "archi@1", "bpmn@2"]) {
      expect(byId.get(profileId)!.lifecycle).toBe("draft");
    }
    for (const profileId of ["generic@1", "archimate@1", "uml@1"]) {
      expect(byId.get(profileId)!.lifecycle).toBe("superseded");
    }
  });
});

describe("sheet-ontology S3a matrix expansion (§2.1, D-07)", () => {
  it("replicates expandArchimateTuples step-for-step (11,569 tuples)", () => {
    const expanded = expandMatrixEncoding(NATIVE_ENCODING);
    expect(expanded).toEqual(expandArchimateTuples());
    expect(expanded).toHaveLength(11_569);
  });

  it("matches ARCHIMATE_V2.contentDigest and flips on a 1-letter change", () => {
    expect(archimateDigestWith(expandMatrixEncoding(NATIVE_ENCODING))).toBe(
      ARCHIMATE_V2.contentDigest,
    );
    const flipped = [...ARCHIMATE_MATRIX_CELLS];
    flipped[0] = `a${flipped[0]!.slice(1)}`;
    const changed = expandMatrixEncoding({ ...NATIVE_ENCODING, rows: flipped });
    expect(changed).not.toEqual(expandArchimateTuples());
    expect(archimateDigestWith(changed)).not.toBe(ARCHIMATE_V2.contentDigest);
  });

  it("refuses non-square matrices and unknown key letters", () => {
    expect(() => expandMatrixEncoding({ ...NATIVE_ENCODING, rows: NATIVE_ENCODING.rows.slice(1) })).toThrow(
      /sheet-meta-field-invalid/,
    );
    expect(() =>
      expandMatrixEncoding({ ...NATIVE_ENCODING, rows: [`${NATIVE_ENCODING.rows[0]} o`, ...NATIVE_ENCODING.rows.slice(1)] }),
    ).toThrow(/sheet-meta-field-invalid/);
    const raggedMiddle = [...ARCHIMATE_MATRIX_CELLS];
    raggedMiddle[1] = raggedMiddle[1]!.split(" ").slice(0, -1).join(" ");
    expect(() => expandMatrixEncoding({ ...NATIVE_ENCODING, rows: raggedMiddle })).toThrow(
      /sheet-meta-field-invalid/,
    );
    const bad = [...ARCHIMATE_MATRIX_CELLS];
    bad[0] = `z${bad[0]!.slice(1)}`;
    expect(() => expandMatrixEncoding({ ...NATIVE_ENCODING, rows: bad })).toThrow(
      /sheet-meta-field-invalid/,
    );
  });

  it("refuses an empty matrix cell and an empty relation value", () => {
    const tiny = {
      relationKey: { e: "accesses" },
      conceptNames: ["Alpha", "Beta"],
      rows: ["e -", "- e"],
    } as const;
    expect(expandMatrixEncoding(tiny)).toHaveLength(2);
    expect(() =>
      expandMatrixEncoding({ ...tiny, rows: ["e ", "- e"] }),
    ).toThrow(/sheet-meta-field-invalid/);
    expect(() =>
      expandMatrixEncoding({ relationKey: { e: "" }, conceptNames: tiny.conceptNames, rows: tiny.rows }),
    ).toThrow(/sheet-meta-field-invalid/);
  });
});
