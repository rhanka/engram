import { describe, expect, it } from "vitest";
import { contentModel } from "../../src/refstd/grammar.js";
import type { DeclarationRecord } from "../../src/refstd/record.js";

const NS = "urn:example:std-a";

describe("refstd N5a grammar contentModel (RED)", () => {
  it("builds nested compositor tree with same element name in two branches (r4 §6)", () => {
    const records: DeclarationRecord[] = [
      { kind: "type", path: `T{${NS}}Doc`, content: "element-only", datatype: "" },
      { kind: "compositor", path: `T{${NS}}Doc/1`, model: "choice", min: 1, max: 1 },
      { kind: "compositor", path: `T{${NS}}Doc/1/1`, model: "sequence", min: 1, max: 1 },
      { kind: "element", path: `T{${NS}}Doc/1/1/1`, name: `{${NS}}party`, min: 1, max: 1, type: `T{${NS}}Doc/1/1/1/type`, nillable: false, default: null, fixed: null },
      { kind: "type", path: `T{${NS}}Doc/1/1/1/type`, content: "simple-content", datatype: "string" },
      { kind: "attribute", path: `T{${NS}}Doc/1/1/1/type/@{}role`, name: "{}role", use: "optional", type: "token", default: "primary", fixed: null },
      { kind: "compositor", path: `T{${NS}}Doc/1/2`, model: "sequence", min: 0, max: 1 },
      { kind: "element", path: `T{${NS}}Doc/1/2/1`, name: `{${NS}}party`, min: 1, max: "unbounded", type: "string", nillable: true, default: null, fixed: null },
      { kind: "attribute", path: `T{${NS}}Doc/@{${NS}}id`, name: `{${NS}}id`, use: "required", type: "token", default: null, fixed: null },
    ];

    const res = contentModel(records, `T{${NS}}Doc`);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.content).toBe("element-only");
    expect(res.value.attributes).toHaveLength(1);
    expect(res.value.root?.kind).toBe("compositor");
    if (res.value.root?.kind !== "compositor") return;
    expect(res.value.root.model).toBe("choice");
    expect(res.value.root.children).toHaveLength(2);
    const b1 = res.value.root.children[0];
    const b2 = res.value.root.children[1];
    expect(b1?.kind).toBe("compositor");
    expect(b2?.kind).toBe("compositor");
    if (b1?.kind !== "compositor" || b2?.kind !== "compositor") return;
    expect({ path: b1.path, model: b1.model, min: b1.min, max: b1.max }).toEqual({ path: `T{${NS}}Doc/1/1`, model: "sequence", min: 1, max: 1 });
    expect({ path: b2.path, model: b2.model, min: b2.min, max: b2.max }).toEqual({ path: `T{${NS}}Doc/1/2`, model: "sequence", min: 0, max: 1 });
    const e1 = b1.children[0];
    const e2 = b2.children[0];
    expect(e1?.kind).toBe("element");
    expect(e2?.kind).toBe("element");
    if (e1?.kind !== "element" || e2?.kind !== "element") return;
    expect({ path: e1.path, min: e1.min, max: e1.max, type: e1.type, nillable: e1.nillable }).toEqual({
      path: `T{${NS}}Doc/1/1/1`, min: 1, max: 1, type: `T{${NS}}Doc/1/1/1/type`, nillable: false,
    });
    expect({ path: e2.path, min: e2.min, max: e2.max, type: e2.type, nillable: e2.nillable }).toEqual({
      path: `T{${NS}}Doc/1/2/1`, min: 1, max: "unbounded", type: "string", nillable: true,
    });

    const anon = contentModel(records, `T{${NS}}Doc/1/1/1/type`);
    expect(anon.ok).toBe(true);
    if (!anon.ok) return;
    expect(anon.value.content).toBe("simple-content");
    expect(anon.value.root).toBeNull();
    expect(anon.value.attributes.map((a) => a.name)).toEqual(["{}role"]);
  });

  it("orders >=10 particle children and enum values numerically, and allows recursive type refs", () => {
    const records: DeclarationRecord[] = [
      { kind: "type", path: `T{${NS}}Many`, content: "element-only", datatype: "" },
      { kind: "compositor", path: `T{${NS}}Many/1`, model: "sequence", min: 1, max: 1 },
      ...Array.from({ length: 10 }, (_, idx): DeclarationRecord => ({
        kind: "element",
        path: `T{${NS}}Many/1/${idx + 1}`,
        name: `{${NS}}f${idx + 1}`,
        min: 0,
        max: 1,
        type: idx === 9 ? `T{${NS}}Many` : "string",
        nillable: false,
        default: null,
        fixed: null,
      })),
      { kind: "type", path: `T{${NS}}Code`, content: "simple", datatype: "token" },
      ...Array.from({ length: 10 }, (_, idx): DeclarationRecord => ({
        kind: "enum-value",
        path: `T{${NS}}Code/#${idx + 1}`,
        value: `V${idx + 1}`,
      })),
    ];

    const shuffled = [...records].reverse();
    const many = contentModel(shuffled, `T{${NS}}Many`);
    expect(many.ok).toBe(true);
    if (!many.ok) return;
    expect(many.value.root?.kind).toBe("compositor");
    if (many.value.root?.kind !== "compositor") return;
    expect(many.value.root.children.map((c) => (c.kind === "element" ? c.name : ""))).toEqual(
      Array.from({ length: 10 }, (_, i) => `{${NS}}f${i + 1}`),
    );

    const code = contentModel([...records].reverse(), `T{${NS}}Code`);
    expect(code.ok).toBe(true);
    if (!code.ok) return;
    expect(code.value.enumValues).toEqual(Array.from({ length: 10 }, (_, i) => `V${i + 1}`));
  });

  it("returns closed failures for duplicate paths, missing type, gaps, or mismatched content", () => {
    const dup: DeclarationRecord[] = [
      { kind: "type", path: `T{${NS}}A`, content: "empty", datatype: "" },
      { kind: "type", path: `T{${NS}}A`, content: "empty", datatype: "" },
    ];
    const rDup = contentModel(dup, `T{${NS}}A`);
    expect(rDup.ok).toBe(false);
    if (!rDup.ok) expect(rDup.code).toBe("refstd-record-duplicate");

    const rMissing = contentModel([{ kind: "type", path: `T{${NS}}A`, content: "empty", datatype: "" }], `T{${NS}}B`);
    expect(rMissing.ok).toBe(false);
    if (!rMissing.ok) expect(rMissing.code).toBe("refstd-grammar-missing-type");

    const rNoRoot = contentModel([{ kind: "type", path: `T{${NS}}A`, content: "element-only", datatype: "" }], `T{${NS}}A`);
    expect(rNoRoot.ok).toBe(false);
    if (!rNoRoot.ok) expect(rNoRoot.code).toBe("refstd-grammar-invalid");

    const rGap = contentModel([
      { kind: "type", path: `T{${NS}}A`, content: "element-only", datatype: "" },
      { kind: "compositor", path: `T{${NS}}A/1`, model: "sequence", min: 1, max: 1 },
      { kind: "element", path: `T{${NS}}A/1/2`, name: `{${NS}}x`, min: 1, max: 1, type: "string", nillable: false, default: null, fixed: null },
    ], `T{${NS}}A`);
    expect(rGap.ok).toBe(false);
    if (!rGap.ok) expect(rGap.code).toBe("refstd-grammar-invalid");

    const rEmptyWithParticle = contentModel([
      { kind: "type", path: `T{${NS}}A`, content: "empty", datatype: "" },
      { kind: "compositor", path: `T{${NS}}A/1`, model: "sequence", min: 1, max: 1 },
    ], `T{${NS}}A`);
    expect(rEmptyWithParticle.ok).toBe(false);
    if (!rEmptyWithParticle.ok) expect(rEmptyWithParticle.code).toBe("refstd-grammar-invalid");

    const rSimpleWithAttr = contentModel([
      { kind: "type", path: `T{${NS}}A`, content: "simple", datatype: "string" },
      { kind: "attribute", path: `T{${NS}}A/@{}a`, name: "{}a", use: "optional", type: "string", default: null, fixed: null },
    ], `T{${NS}}A`);
    expect(rSimpleWithAttr.ok).toBe(false);
    if (!rSimpleWithAttr.ok) expect(rSimpleWithAttr.code).toBe("refstd-grammar-invalid");

    const rEnumGap = contentModel([
      { kind: "type", path: `T{${NS}}A`, content: "simple", datatype: "token" },
      { kind: "enum-value", path: `T{${NS}}A/#1`, value: "A" },
      { kind: "enum-value", path: `T{${NS}}A/#3`, value: "C" },
    ], `T{${NS}}A`);
    expect(rEnumGap.ok).toBe(false);
    if (!rEnumGap.ok) expect(rEnumGap.code).toBe("refstd-grammar-invalid");

    const rOrphan = contentModel([
      { kind: "type", path: `T{${NS}}A`, content: "element-only", datatype: "" },
      { kind: "compositor", path: `T{${NS}}A/1`, model: "sequence", min: 1, max: 1 },
      { kind: "element", path: `T{${NS}}A/1/1/1`, name: `{${NS}}y`, min: 1, max: 1, type: "string", nillable: false, default: null, fixed: null },
    ], `T{${NS}}A`);
    expect(rOrphan.ok).toBe(false);
    if (!rOrphan.ok) expect(rOrphan.code).toBe("refstd-grammar-invalid");
  });
});
