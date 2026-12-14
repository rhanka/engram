import { describe, expect, it } from "vitest";
import { recordDigest, type DeclarationRecord } from "../../src/refstd/record.js";
import {
  compareCoreRederivation,
  sameRecords,
} from "../../src/refstd/rederive.js";

const NS = "urn:example:std-a";

function sampleExtraction(): DeclarationRecord[] {
  return [
    { kind: "type", path: `T{${NS}}Order`, content: "element-only", datatype: "" },
    { kind: "compositor", path: `T{${NS}}Order/1`, model: "sequence", min: 1, max: 1 },
    { kind: "element", path: `T{${NS}}Order/1/1`, name: `{${NS}}id`, min: 1, max: 1, type: "token", nillable: false, default: null, fixed: null },
    { kind: "type", path: `T{${NS}}Code`, content: "simple", datatype: "token" },
    { kind: "enum-value", path: `T{${NS}}Code/#1`, value: "ACTIVE" },
  ];
}

describe("refstd N3 rederive sameRecords and core rederivation (RED)", () => {
  it("fails with refstd-rederivation-diverges when one record differs", () => {
    const extA = sampleExtraction();
    const extB = extA.map((r) =>
      r.kind === "element" && r.path === `T{${NS}}Order/1/1` ? { ...r, max: 2 } : r,
    );
    const res = sameRecords(extA, extB);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe("refstd-rederivation-diverges");
      expect(res.receipt?.verdict).toBe("fail");
      expect(res.receipt?.counts.onlyInA).toBe(1);
      expect(res.receipt?.counts.onlyInB).toBe(1);
      expect(JSON.stringify(res.receipt)).not.toContain("ACTIVE");
    }

    const extraB: DeclarationRecord[] = [
      ...extA,
      { kind: "enum-value", path: `T{${NS}}Code/#2`, value: "CLOSED" },
    ];
    const resExtra = sameRecords(extA, extraB);
    expect(resExtra.ok).toBe(false);
    if (!resExtra.ok) {
      expect(resExtra.code).toBe("refstd-rederivation-diverges");
      expect(resExtra.receipt?.counts.onlyInB).toBe(1);
    }
  });

  it("passes when two extractions yield canonical byte-equal records in any order", () => {
    const extA = sampleExtraction();
    const extB = [...extA].reverse();
    const expectedDigest = recordDigest(extA);
    expect(expectedDigest.ok).toBe(true);
    const res = sameRecords(extA, extB);
    expect(res.ok).toBe(true);
    if (res.ok && expectedDigest.ok) {
      expect(res.value.equal).toBe(true);
      expect(res.value.digest).toBe(expectedDigest.value);
      expect(res.value.receipt.verdict).toBe("pass");
      expect(res.value.receipt.counts.onlyInA).toBe(0);
      expect(res.value.receipt.counts.onlyInB).toBe(0);
    }
  });

  it("propagates closed N5a errors for duplicate paths or invalid records", () => {
    const dup: DeclarationRecord[] = [
      { kind: "enum-value", path: `T{${NS}}Code/#1`, value: "A" },
      { kind: "enum-value", path: `T{${NS}}Code/#1`, value: "A" },
    ];
    const res = sameRecords(sampleExtraction(), dup);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("refstd-record-duplicate");

    const bad = sameRecords(null as unknown as DeclarationRecord[], sampleExtraction());
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.code).toBe("refstd-record-invalid");
  });

  it("flags one-writer standard matches and same-family writers in core rederivation", () => {
    const oneWriterOnly = compareCoreRederivation(
      { writerId: "w1", modelFamily: "FamilyAlpha", matchedRefIds: ["stdIdOne"] },
      { writerId: "w2", modelFamily: "FamilyBeta", matchedRefIds: [] },
    );
    expect(oneWriterOnly.ok).toBe(false);
    if (!oneWriterOnly.ok) {
      expect(oneWriterOnly.code).toBe("refstd-rederivation-diverges");
      expect(oneWriterOnly.receipt?.counts.onlyInA).toBe(1);
    }

    const sameFamily = compareCoreRederivation(
      { writerId: "w1", modelFamily: "FamilyAlpha", matchedRefIds: [] },
      { writerId: "w2", modelFamily: "familyalpha", matchedRefIds: [] },
    );
    expect(sameFamily.ok).toBe(false);
    if (!sameFamily.ok) expect(sameFamily.code).toBe("refstd-rederivation-diverges");

    const agreed = compareCoreRederivation(
      { writerId: "w1", modelFamily: "FamilyAlpha", matchedRefIds: ["sharedRef"] },
      { writerId: "w2", modelFamily: "FamilyBeta", matchedRefIds: ["sharedRef"] },
    );
    expect(agreed.ok).toBe(true);
    if (agreed.ok) {
      expect(agreed.value.receipt.verdict).toBe("pass");
      expect(agreed.value.sharedMatches).toEqual(["sharedref"]);
    }
  });
});
