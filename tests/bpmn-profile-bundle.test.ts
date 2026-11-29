import { createHash } from "node:crypto";
import { canonicalise, contentDiagramDigest, validateProfile } from "@sentropic/diagram-core";
import { describe, expect, it, vi } from "vitest";
import { BPMN_V2, BPMN_V2_PIN, ENVELOPE_BPMN_V2, PAYLOAD_BPMN_V2, RECORD_BPMN_V2 } from "../src/bpmn-profile/bundle.js";
import { checkAdmission, deriveRequirements, type AdmissionEntry } from "../src/ontology-guardian/admission.js";

function isDeepFrozen(value: unknown): boolean {
  if (value === null || typeof value !== "object") return true;
  if (!Object.isFrozen(value)) return false;
  for (const child of Object.values(value as Record<string, unknown>)) {
    if (!isDeepFrozen(child)) return false;
  }
  return true;
}

// The content vector is §3.11. The full asset also covers the name, major and notes.
const CONTENT = "c03a1571360e3bc5502b3569a644412fbb6469e92eaa70ccad50b29873a22547";
const ASSET = "9401e96fc5fb7d59efa3b85c8934e89cc9ee246c91bad68361025e1aa973d694";
const PIN = { id: "bpmn", version: "2.0.0", contentDigest: CONTENT };
const DIGESTS = {
  contentDigest: CONTENT,
  pinsDigest: "9d85221eb686aa4917b385221594116cff92f352932ab241b144f5e4671cd2f7",
  resultEvidence: { evidenceState: "unresolved" },
};
const CORPUS = {
  ref: "engram:bpmn-neutral-corpus/1",
  digest: "b3c671c56f2e81d9b18dac409568c0b7fc1c9fbe31b25866ca69b73178136c5c",
};
const LINEAGE = { parents: [], mappings: [], migrations: [] };
const PAYLOAD = {
  canonicalRef: "engram:bpmn@2", namespace: "diagram", owner: "engram",
  profileShape: "diagram-profile", artifactKind: "base", profilePin: PIN, stack: [PIN],
  digests: DIGESTS, ruleSheets: [], lifecycle: "draft",
  provenance: {
    sourceRef: "spec/SPEC_ENGRAM_BPMN_PROFILE.md", sourceRevision: "d722426ef7d3e0620255ab65545a50b28d104aec",
  },
  lineage: LINEAGE, conflictPolicy: "engram:g0-conflicts@1", completeness: "complete",
  corpusRef: CORPUS, receipts: [], migrations: [], consumers: [],
  compatibility: {
    renderer: "transitional:ds-diagram-core-executor-unqualified",
    adapter: "transitional:ds-schema-adapter-unqualified",
  },
  visibility: "public", linkedTools: [],
  artifactBinding: { artifactKind: "base", basePin: PIN, bijectionEvidence: { evidenceState: "unresolved" } },
};

describe("bpmn@2 draft profile bundle (§8.1)", () => {
  it("binds the generated declaration by its diagram-core content and canonical asset digests", () => {
    const { declaration, contentDigest, artifactDigest } = BPMN_V2;
    expect(validateProfile(declaration, "scoped-constraints@1")).toStrictEqual([]);
    expect(contentDiagramDigest(declaration)).toBe(CONTENT);
    expect(contentDigest).toBe(CONTENT);
    expect(createHash("sha256").update(canonicalise(declaration)).digest("hex")).toBe(ASSET);
    expect(artifactDigest).toBe(ASSET);
    expect(BPMN_V2_PIN).toStrictEqual(PIN);
  });

  it("loads the production bundle when the test-only executor is unavailable", async () => {
    vi.resetModules();
    vi.doMock("@sentropic/diagram-core", () => { throw new Error("diagram-core requested at runtime"); });
    try {
      const bundle = await import("../src/bpmn-profile/bundle.js");
      expect(bundle.BPMN_V2.contentDigest).toBe(CONTENT);
    } finally {
      vi.doUnmock("@sentropic/diagram-core");
      vi.resetModules();
    }
  });

  it("serializes the closed draft record and public base payload", () => {
    expect(RECORD_BPMN_V2).toStrictEqual({
      namespace: "diagram", id: "bpmn", version: "2.0.0", owner: "engram", lifecycle: "draft",
      completeness: "complete", visibility: "public", profileShape: "diagram-profile", artifactKind: "base",
      profileRef: { canonicalRef: "engram:bpmn@2", contentDigest: CONTENT },
      corpusRef: CORPUS, digests: DIGESTS, lineage: LINEAGE, consumers: [],
    });
    expect(PAYLOAD_BPMN_V2).toStrictEqual(PAYLOAD);
  });

  it("binds the ontology payload, semantic schema and full profile asset in the registry envelope", () => {
    expect(ENVELOPE_BPMN_V2).toStrictEqual({
      format: "sentropic.registry-entry/v1", contractVersion: "1.1.4", kind: "ontology",
      id: "engram-bpmn-2", name: "bpmn@2", description: "Generated BPMN 2.0 diagram profile (draft).",
      entryVersion: "1", publisher: { packageName: "engram-diagram-lot", packageVersion: "0.1.0" },
      compatibility: {
        entryContract: "1.1.4", packages: [], schemaProfiles: ["diagram-semantic-schema/1"],
        requiredHostFeatures: ["ontology-descriptors"], optionalHostFeatures: [],
      },
      parameters: { schemaVersion: "1", schema: { $ref: "engram:diagram-semantic-schema" }, defaults: {} },
      bindings: [{
        key: "profile", required: true,
        contract: "engram:diagram-profile/1#sha256=60e3997a1f67259219eb8a7a9aa5ab8da4c89b85fe19b96e67326bc7fd386a2a",
      }],
      assets: [{ role: "profile-data", path: "profiles/bpmn-2.json", mediaType: "application/json", sha256: ASSET }],
      ontology: PAYLOAD,
    });
  });

  it("keeps shared catalog bytes and their pins immutable", () => {
    expect(isDeepFrozen(BPMN_V2)).toBe(true);
    expect(isDeepFrozen(BPMN_V2_PIN)).toBe(true);
    expect(isDeepFrozen(RECORD_BPMN_V2)).toBe(true);
    expect(isDeepFrozen(PAYLOAD_BPMN_V2)).toBe(true);
    expect(isDeepFrozen(ENVELOPE_BPMN_V2)).toBe(true);
    expect(isDeepFrozen(Object.freeze({ nested: { mutable: true } }))).toBe(false);
  });

  it("refuses the actual draft and still requires a receipt with test-only resolved evidence", () => {
    const payload = ENVELOPE_BPMN_V2.ontology;
    expect(payload.ruleSheets).toStrictEqual([]);
    const entry: AdmissionEntry = {
      family: "DIA", generatedBpmn: true, artifactKind: payload.artifactKind, profileShape: payload.profileShape,
      // Qualification context for the existing G0 evaluator, outside the serialized §8.1 objects.
      qualificationScope: {
        libraries: [{ id: "canvas", version: "1.0.0" }, { id: "twin", version: "2.0.0" }],
        proofSets: ["published-corpus"], selections: [{ phase: "import", readinessPolicy: "draft" }],
        bijectionLibrary: { id: "bijection", version: "3.0.0" },
      },
      stack: payload.stack, pinsDigest: payload.digests.pinsDigest, resultEvidence: payload.digests.resultEvidence,
      profilePin: payload.profilePin, corpusDigest: payload.corpusRef.digest, visibility: payload.visibility,
      selections: [], ruleSheetPins: [], ruleSheetRuleIds: [],
    };
    expect(deriveRequirements(entry)).toStrictEqual([
      { receiptKind: "bpmn-parity", libraryId: "canvas", libraryVersion: "1.0.0", proofSet: "published-corpus" },
      { receiptKind: "bpmn-parity", libraryId: "twin", libraryVersion: "2.0.0", proofSet: "published-corpus" },
      { receiptKind: "bpmn-bijection", libraryId: "bijection", libraryVersion: "3.0.0" },
    ]);
    expect(checkAdmission({ entry, receipts: payload.receipts })).toStrictEqual({
      admitted: false, code: "missing-receipt", reason: "entry resultEvidence unresolved",
    });
    const resolved = { ...entry, resultEvidence: { evidenceState: "resolved" as const, digest: "a".repeat(64) } };
    expect(checkAdmission({ entry: resolved, receipts: payload.receipts })).toStrictEqual({
      admitted: false, code: "missing-receipt",
      reason: "required receipt bpmn-bijection from bijection@3.0.0 missing: no candidate",
    });
  });
});
