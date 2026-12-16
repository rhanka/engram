import { describe, expect, it } from "vitest";
import type { DeclarationRecord } from "../../src/refstd/record.js";
import {
  checkStructSimilarity,
  type CoreStructElement,
  type StructEdge,
} from "../../src/refstd/sim-struct.js";

const NS = "urn:example:std-a";

function refRecords(): DeclarationRecord[] {
  return [
    { kind: "type", path: `T{${NS}}Dossier`, content: "element-only", datatype: "" },
    { kind: "compositor", path: `T{${NS}}Dossier/1`, model: "sequence", min: 1, max: 1 },
    { kind: "element", path: `T{${NS}}Dossier/1/1`, name: `{${NS}}id`, min: 1, max: 1, type: "token", nillable: false, default: null, fixed: null },
    { kind: "element", path: `T{${NS}}Dossier/1/2`, name: `{${NS}}quorumLedger`, min: 0, max: 1, type: `T{${NS}}Dossier/1/2/type`, nillable: false, default: null, fixed: null },
    { kind: "type", path: `T{${NS}}Dossier/1/2/type`, content: "element-only", datatype: "" },
    { kind: "compositor", path: `T{${NS}}Dossier/1/2/type/1`, model: "sequence", min: 1, max: 1 },
    { kind: "element", path: `T{${NS}}Dossier/1/2/type/1/1`, name: `{${NS}}syndicateShare`, min: 1, max: 1, type: "decimal", nillable: false, default: null, fixed: null },
    { kind: "attribute", path: `T{${NS}}Dossier/@{}status`, name: "{}status", use: "optional", type: "token", default: null, fixed: null },
  ];
}

describe("refstd N3 sim-struct rare tokens, containment edges, id match (RED)", () => {
  it("flags rare-token overlap while ignoring frequent common tokens", () => {
    const core: readonly CoreStructElement[] = [
      { id: "c1", name: "CoreRecord", tokens: ["id", "status", "syndicate"] },
      { id: "c2", name: "CoreOther", tokens: ["id", "status"] },
    ];
    const res = checkStructSimilarity(core, [], refRecords(), {
      maxRareTokenOverlap: 0,
      maxEdgeOverlap: 0,
      commonTokens: ["id", "status"],
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe("refstd-similarity-unexplained");
      expect(res.receipt?.counts.rareTokenOverlaps).toBe(1);
    }
  });

  it("flags containment-edge overlap derived from N5a records", () => {
    const core: readonly CoreStructElement[] = [
      { id: "c1", name: "CoreFolder" },
      { id: "c2", name: "CoreShare" },
    ];
    const edges: readonly StructEdge[] = [
      { parent: "quorumLedger", child: "syndicateShare" },
    ];
    const res = checkStructSimilarity(core, edges, refRecords(), {
      maxRareTokenOverlap: 5,
      maxEdgeOverlap: 0,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe("refstd-similarity-unexplained");
      expect(res.receipt?.counts.edgeOverlaps).toBe(1);
    }
  });

  it("flags uncited core name equal to a standard id, and passes when independently cited", () => {
    const uncitedCore: readonly CoreStructElement[] = [
      { id: "c1", name: "Dossier" },
    ];
    const uncited = checkStructSimilarity(uncitedCore, [], refRecords(), {
      maxRareTokenOverlap: 5,
      maxEdgeOverlap: 0,
    });
    expect(uncited.ok).toBe(false);
    if (!uncited.ok) {
      expect(uncited.code).toBe("refstd-similarity-unexplained");
      expect(uncited.receipt?.counts.uncitedIdMatches).toBe(1);
    }

    const citedCore: readonly CoreStructElement[] = [
      { id: "c1", name: "Dossier", independentCitations: ["SRC-STATUTE-01"] },
    ];
    const cited = checkStructSimilarity(citedCore, [], refRecords(), {
      maxRareTokenOverlap: 5,
      maxEdgeOverlap: 0,
    });
    expect(cited.ok).toBe(true);
    if (cited.ok) {
      expect(cited.value.receipt.verdict).toBe("pass");
      expect(cited.value.receipt.counts.uncitedIdMatches).toBe(0);
    }
  });

  it("keeps standard text out of receipts and returns closed N5a/input errors", () => {
    const clean = checkStructSimilarity(
      [{ id: "c1", name: "IndependentConcept" }],
      [{ parent: "IndependentConcept", child: "OwnField" }],
      refRecords(),
      { maxRareTokenOverlap: 0, maxEdgeOverlap: 0 },
    );
    expect(clean.ok).toBe(true);
    if (clean.ok) {
      const json = JSON.stringify(clean.value.receipt).toLowerCase();
      expect(json).not.toContain("quorumledger");
      expect(json).not.toContain("syndicateshare");
      expect(clean.value.receipt.inputDigests.reference).toMatch(/^[0-9a-f]{64}$/);
    }

    const dupRef: DeclarationRecord[] = [
      { kind: "type", path: `T{${NS}}Dup`, content: "empty", datatype: "" },
      { kind: "type", path: `T{${NS}}Dup`, content: "empty", datatype: "" },
    ];
    const dupRes = checkStructSimilarity([], [], dupRef, { maxRareTokenOverlap: 0, maxEdgeOverlap: 0 });
    expect(dupRes.ok).toBe(false);
    if (!dupRes.ok) expect(dupRes.code).toBe("refstd-record-duplicate");

    const badLim = checkStructSimilarity([], [], refRecords(), { maxRareTokenOverlap: -1, maxEdgeOverlap: 0 });
    expect(badLim.ok).toBe(false);
    if (!badLim.ok) expect(badLim.code).toBe("refstd-input-invalid");
  });
});
