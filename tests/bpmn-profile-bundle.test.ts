import { createHash } from "node:crypto";
import { canonicalise, contentDiagramDigest, validateProfile } from "@sentropic/diagram-core";
import { describe, expect, it, vi } from "vitest";
import { BPMN_V2, BPMN_V2_PIN, RECORD_BPMN_V2 } from "../src/bpmn-profile/bundle.js";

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
  });
});
