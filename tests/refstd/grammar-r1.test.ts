import { describe, expect, it } from "vitest";
import { contentModel, contentModelsEqual, type ContentModel } from "../../src/refstd/grammar.js";
import type { DeclarationRecord } from "../../src/refstd/record.js";

const NS = "urn:example:std-a";

function mustModel(records: readonly DeclarationRecord[], typePath: string): ContentModel {
  const res = contentModel(records, typePath);
  expect(res.ok).toBe(true);
  if (!res.ok) throw new Error(res.message);
  return res.value;
}

function simpleTypeRecords(path: string, datatype: string): DeclarationRecord[] {
  return [
    { kind: "type", path, content: "simple", datatype },
    { kind: "enum-value", path: `${path}/#2`, value: "B" },
    { kind: "enum-value", path: `${path}/#1`, value: "A" },
  ];
}

function docTypeRecords(path: string, childMin: number): DeclarationRecord[] {
  return [
    { kind: "type", path, content: "element-only", datatype: "" },
    { kind: "compositor", path: `${path}/1`, model: "sequence", min: 1, max: 1 },
    { kind: "element", path: `${path}/1/1`, name: `{${NS}}party`, min: childMin, max: 1, type: "string", nillable: false, default: null, fixed: null },
    { kind: "attribute", path: `${path}/@{${NS}}id`, name: `{${NS}}id`, use: "required", type: "token", default: null, fixed: null },
  ];
}

describe("refstd N5a grammar r1", () => {
  it("r1_ handles a deeply nested compositor chain without recursion", () => {
    const depth = 10000;
    const records: DeclarationRecord[] = [
      { kind: "type", path: `T{${NS}}Deep`, content: "element-only", datatype: "" },
    ];
    for (let d = 1; d < depth; d++) {
      records.push({ kind: "compositor", path: `T{${NS}}Deep/${"1/".repeat(d - 1)}1`, model: "sequence", min: 1, max: 1 });
    }
    records.push({
      kind: "element", path: `T{${NS}}Deep/${"1/".repeat(depth - 1)}1`, name: `{${NS}}leaf`,
      min: 1, max: 1, type: "string", nillable: false, default: null, fixed: null,
    });
    const model = mustModel(records, `T{${NS}}Deep`);
    let node = model.root;
    let seen = 0;
    while (node?.kind === "compositor") {
      seen++;
      expect(node.children).toHaveLength(1);
      node = node.children[0];
    }
    expect(seen).toBe(depth - 1);
    expect(node?.kind).toBe("element");
    if (node?.kind === "element") expect(node.name).toBe(`{${NS}}leaf`);
  }, 60000);

  it("r1_ named and anonymous types of one chain are structurally equal regardless of site path", () => {
    const namedPath = `T{${NS}}NamedCode`;
    const anonPath = `E{${NS}}code/type`;
    const named = mustModel(simpleTypeRecords(namedPath, "token|maxLength=10"), namedPath);
    const anon = mustModel(simpleTypeRecords(anonPath, "token|maxLength=10"), anonPath);
    expect(anon.typePath).not.toBe(named.typePath);
    expect(contentModelsEqual(named, anon)).toBe(true);
    expect(contentModelsEqual(anon, named)).toBe(true);

    const facetDiffers = mustModel(simpleTypeRecords(anonPath, "token|maxLength=20"), anonPath);
    expect(contentModelsEqual(named, facetDiffers)).toBe(false);

    const namedDocPath = `T{${NS}}NamedDoc`;
    const anonDocPath = `E{${NS}}doc/type`;
    const namedDoc = mustModel(docTypeRecords(namedDocPath, 1), namedDocPath);
    const anonDoc = mustModel(docTypeRecords(anonDocPath, 1), anonDocPath);
    expect(contentModelsEqual(namedDoc, anonDoc)).toBe(true);

    const boundDiffers = mustModel(docTypeRecords(anonDocPath, 0), anonDocPath);
    expect(contentModelsEqual(namedDoc, boundDiffers)).toBe(false);
  });
});
