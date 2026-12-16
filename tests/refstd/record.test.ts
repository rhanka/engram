import { describe, expect, it } from "vitest";
import {
  canonicalBytes,
  recordDigest,
  type DeclarationRecord,
} from "../../src/refstd/record.js";

const NS = "urn:example:std-a";

function baseOrderRecords(): DeclarationRecord[] {
  return [
    { kind: "type", path: `T{${NS}}Order`, content: "element-only", datatype: "" },
    { kind: "compositor", path: `T{${NS}}Order/1`, model: "sequence", min: 1, max: 1 },
    { kind: "element", path: `T{${NS}}Order/1/1`, name: `{${NS}}id`, min: 1, max: 1, type: `T{${NS}}IdType`, nillable: false, default: null, fixed: null },
    { kind: "element", path: `T{${NS}}Order/1/2`, name: `{${NS}}note`, min: 0, max: 1, type: "string", nillable: false, default: null, fixed: null },
    { kind: "attribute", path: `T{${NS}}Order/@{${NS}}version`, name: `{${NS}}version`, use: "required", type: "token", default: null, fixed: null },
    { kind: "type", path: `T{${NS}}IdType`, content: "simple", datatype: "token|maxLength=10" },
  ];
}

function mustDigest(records: readonly DeclarationRecord[]): string {
  const res = recordDigest(records);
  expect(res.ok).toBe(true);
  if (!res.ok) throw new Error(res.message);
  return res.value;
}

describe("refstd N5a record canonical bytes and digest", () => {
  it("changes digest when element max, type facet, or particle position changes (r3)", () => {
    const base = baseOrderRecords();
    const baseDigest = mustDigest(base);

    const maxChanged = base.map((r) =>
      r.kind === "element" && r.path === `T{${NS}}Order/1/2` ? { ...r, max: "unbounded" as const } : r,
    );
    expect(mustDigest(maxChanged)).not.toBe(baseDigest);

    const facetChanged = base.map((r) =>
      r.kind === "type" && r.path === `T{${NS}}IdType` ? { ...r, datatype: "token|maxLength=20" } : r,
    );
    expect(mustDigest(facetChanged)).not.toBe(baseDigest);

    const swapped = base.map((r) => {
      if (r.path === `T{${NS}}Order/1/1`) return { ...r, path: `T{${NS}}Order/1/2` };
      if (r.path === `T{${NS}}Order/1/2`) return { ...r, path: `T{${NS}}Order/1/1` };
      return r;
    });
    expect(mustDigest(swapped)).not.toBe(baseDigest);
  });

  it("changes digest when compositor min/max changes or nested compositor merges (r4 §6)", () => {
    const nested: DeclarationRecord[] = [
      { kind: "type", path: `T{${NS}}Grp`, content: "element-only", datatype: "" },
      { kind: "compositor", path: `T{${NS}}Grp/1`, model: "sequence", min: 1, max: 1 },
      { kind: "compositor", path: `T{${NS}}Grp/1/1`, model: "sequence", min: 1, max: 1 },
      { kind: "element", path: `T{${NS}}Grp/1/1/1`, name: `{${NS}}a`, min: 1, max: 1, type: "string", nillable: false, default: null, fixed: null },
      { kind: "element", path: `T{${NS}}Grp/1/1/2`, name: `{${NS}}b`, min: 1, max: 1, type: "string", nillable: false, default: null, fixed: null },
    ];
    const dNested = mustDigest(nested);

    const minChanged = nested.map((r) => (r.path === `T{${NS}}Grp/1/1` && r.kind === "compositor" ? { ...r, min: 0 } : r));
    expect(mustDigest(minChanged)).not.toBe(dNested);

    const maxChanged = nested.map((r) => (r.path === `T{${NS}}Grp/1/1` && r.kind === "compositor" ? { ...r, max: 3 } : r));
    expect(mustDigest(maxChanged)).not.toBe(dNested);

    const merged: DeclarationRecord[] = [
      { kind: "type", path: `T{${NS}}Grp`, content: "element-only", datatype: "" },
      { kind: "compositor", path: `T{${NS}}Grp/1`, model: "sequence", min: 1, max: 1 },
      { kind: "element", path: `T{${NS}}Grp/1/1`, name: `{${NS}}a`, min: 1, max: 1, type: "string", nillable: false, default: null, fixed: null },
      { kind: "element", path: `T{${NS}}Grp/1/2`, name: `{${NS}}b`, min: 1, max: 1, type: "string", nillable: false, default: null, fixed: null },
    ];
    expect(mustDigest(merged)).not.toBe(dNested);
  });

  it("keeps two records for one name appearing twice in nested compositors (r4 §6)", () => {
    const records: DeclarationRecord[] = [
      { kind: "type", path: `T{${NS}}ChoiceDup`, content: "element-only", datatype: "" },
      { kind: "compositor", path: `T{${NS}}ChoiceDup/1`, model: "choice", min: 1, max: 1 },
      { kind: "compositor", path: `T{${NS}}ChoiceDup/1/1`, model: "sequence", min: 1, max: 1 },
      { kind: "element", path: `T{${NS}}ChoiceDup/1/1/1`, name: `{${NS}}item`, min: 1, max: 1, type: "string", nillable: false, default: null, fixed: null },
      { kind: "compositor", path: `T{${NS}}ChoiceDup/1/2`, model: "sequence", min: 1, max: 1 },
      { kind: "element", path: `T{${NS}}ChoiceDup/1/2/1`, name: `{${NS}}item`, min: 0, max: 2, type: "integer", nillable: false, default: null, fixed: null },
    ];
    const bytesRes = canonicalBytes(records);
    expect(bytesRes.ok).toBe(true);
    if (!bytesRes.ok) return;
    const lines = Buffer.from(bytesRes.value).toString("utf8").split("\n");
    expect(lines.filter((l) => l.startsWith("element\t"))).toHaveLength(2);
  });

  it("r1_ pairwise digest discriminators for every serialized field", () => {
    const base = baseOrderRecords();
    const baseDigest = mustDigest(base);
    const EL2 = `T{${NS}}Order/1/2`;
    const mut = (fn: (r: DeclarationRecord) => DeclarationRecord): DeclarationRecord[] => base.map(fn);
    const variants: DeclarationRecord[][] = [
      mut((r) => (r.path === EL2 && r.kind === "element" ? { ...r, min: 1 } : r)),
      mut((r) => (r.path === EL2 && r.kind === "element" ? { ...r, name: `{${NS}}memo` } : r)),
      mut((r) => (r.path === EL2 && r.kind === "element" ? { ...r, type: "integer" } : r)),
      mut((r) => (r.path === EL2 && r.kind === "element" ? { ...r, nillable: true } : r)),
      mut((r) => (r.path === `T{${NS}}IdType` && r.kind === "type" ? { ...r, path: `T{${NS}}OtherType` } : r)),
      mut((r) => (r.path === EL2 ? { ...r, path: `T{${NS}}Order/1/3` } : r)),
      mut((r) => (r.kind === "attribute" ? { ...r, name: `{${NS}}ver` } : r)),
      mut((r) => (r.kind === "attribute" ? { ...r, type: "string" } : r)),
      mut((r) => (r.kind === "attribute" ? { ...r, use: "optional" as const } : r)),
      mut((r) => (r.path === `T{${NS}}Order/1` && r.kind === "compositor" ? { ...r, model: "choice" as const } : r)),
      mut((r) => (r.path === `T{${NS}}Order` && r.kind === "type" ? { ...r, content: "empty" as const } : r)),
    ];
    for (const variant of variants) expect(mustDigest(variant)).not.toBe(baseDigest);

    const presence: Array<[string | null, string | null]> = [["", null], [null, ""], ["x", null], [null, "x"]];
    const presenceDigests = new Set(
      presence.map(([d, f]) =>
        mustDigest(mut((r) => (r.path === EL2 && r.kind === "element" ? { ...r, default: d, fixed: f } : r))),
      ),
    );
    expect(presenceDigests.size).toBe(presence.length);
    expect(presenceDigests.has(baseDigest)).toBe(false);
    const attrDefaultEmpty = mut((r) => (r.kind === "attribute" ? { ...r, default: "" } : r));
    const attrFixedEmpty = mut((r) => (r.kind === "attribute" ? { ...r, fixed: "" } : r));
    expect(mustDigest(attrDefaultEmpty)).not.toBe(baseDigest);
    expect(mustDigest(attrFixedEmpty)).not.toBe(baseDigest);
    expect(mustDigest(attrDefaultEmpty)).not.toBe(mustDigest(attrFixedEmpty));
    const undefAbsent = mut((r) => (r.path === EL2 && r.kind === "element" ? { ...r, default: undefined } : r));
    expect(mustDigest(undefAbsent)).toBe(baseDigest);
  });

  it("refuses duplicate path even when records are identical as sets (r4 §6)", () => {
    const rec: DeclarationRecord = { kind: "enum-value", path: `T{${NS}}Status/#1`, value: "OPEN" };
    const bytesRes = canonicalBytes([rec, { ...rec }]);
    expect(bytesRes.ok).toBe(false);
    if (!bytesRes.ok) {
      expect(bytesRes.code).toBe("refstd-record-duplicate");
      expect(bytesRes.path).toBe(rec.path);
    }
    const digestRes = recordDigest([rec, { ...rec }]);
    expect(digestRes.ok).toBe(false);
    if (!digestRes.ok) expect(digestRes.code).toBe("refstd-record-duplicate");
  });
});
