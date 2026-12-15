import { expect, it } from "vitest";
import {
  checkReferenceStandard, checkReferenceStandardCsv, issueReferenceReceipt, type RefstdCheckInput,
} from "../../src/refstd/check.js";
import { snapshotRefstdInput } from "../../src/refstd/check-snapshot.js";
import { REFSTD_RULES_PIN } from "../../src/refstd/rules.js";
import type { RelationRow, StandardRow } from "../../src/refstd/row-types.js";

const standard: StandardRow = {
  id: "std-birch", kind: "external", sector: "sector-b", label: "Birch", version: "1",
  source_access: "public", license_status: "open", evidence: "read", source_ref: "doc:birch", definition: "",
};
const clean: RefstdCheckInput = { standards: [standard], layers: [], nodes: [], relations: [] };
const dangling: RelationRow = {
  id: "r-missing", type: "has_layer", source: standard.id, target: "missing-layer",
  version: "1", evidence: "read", source_ref: "doc:edge",
};
const cleanCsv = { standardsCsv: "id\n", layersCsv: "id\n", nodesCsv: "id\n", relationsCsv: "id,type,source,target\n" };
const entryPoints = [
  { name: "check", diagnostics: checkReferenceStandard },
  { name: "receipt", diagnostics: (input: RefstdCheckInput) => issueReferenceReceipt(input).diagnostics },
];

it.each(entryPoints)("r3_proto_column_cannot_supply_inherited_fields ($name)", ({ diagnostics }) => {
  const forged = { id: standard.id } as StandardRow;
  Object.defineProperty(forged, "__proto__", { value: standard, enumerable: true });
  expect(diagnostics({ ...clean, standards: [forged] })).toContainEqual(expect.objectContaining({
    code: "refstd-column-invalid", path: "/standards/0/__proto__",
  }));
});

it.each(entryPoints)("r3_relation_iterator_cannot_hide_an_indexed_edge ($name)", ({ diagnostics }) => {
  let iterations = 0;
  class SkippingRelations extends Array<RelationRow> {
    override [Symbol.iterator]() {
      iterations++;
      return new Array<RelationRow>()[Symbol.iterator]();
    }
  }
  const relations = new SkippingRelations(dangling);
  expect(diagnostics({ ...clean, relations })).toEqual([expect.objectContaining({
    code: "refstd-input-invalid", path: "/relations/0", subjectRef: dangling.id,
  })]);
  expect(iterations).toBe(0);
});

it("r3_array_snapshot_uses_descriptors_without_get_traps_and_returns_copies", () => {
  const multiplicity = { raw: "1", min: 1, max: 1 };
  const edge = { ...dangling, type: "associates", source_multiplicity: multiplicity };
  const relations = new Proxy([edge], { get() { throw new Error("Unexpected array read"); } });
  const rulesPin = { ...REFSTD_RULES_PIN };
  const result = snapshotRefstdInput({ ...clean, relations, rulesPin });
  expect(result.ok).toBe(true);
  if (!result.ok) return;
  expect(result.input).toEqual({ ...clean, relations: [edge], rulesPin });
  expect(result.input.standards).not.toBe(clean.standards);
  expect(result.input.standards[0]).not.toBe(standard);
  expect(result.input.relations[0]).not.toBe(edge);
  expect(result.input.relations[0]?.source_multiplicity).not.toBe(multiplicity);
  expect(result.input.rulesPin).not.toBe(rulesPin);
});

it.each([
  { name: "hole", sliceNodeIds: Array<string>(1) },
  { name: "named property", sliceNodeIds: Object.assign(["n-birch"], { extra: "ignored" }) },
])("r3_array_snapshot_refuses_non_dense_indexed_data ($name)", ({ sliceNodeIds }) => {
  if (!Object.hasOwn(sliceNodeIds, "0")) Object.setPrototypeOf(sliceNodeIds, ["inherited-id"]);
  expect(checkReferenceStandard({ ...clean, sliceNodeIds })).toEqual([
    expect.objectContaining({ code: "refstd-input-invalid" }),
  ]);
});

it.each([
  { name: "input", input: clean, check: checkReferenceStandard },
  { name: "CSV input", input: cleanCsv, check: checkReferenceStandardCsv },
] as const)("r3_input_checks_once_for_hidden_or_symbol_properties ($name)", ({ input, check }) => {
  for (const key of ["hidden", Symbol("extra")]) {
    const target = { ...input };
    Object.defineProperty(target, key, { value: true, enumerable: typeof key === "symbol", configurable: true });
    let keyReads = 0;
    const proxy = new Proxy(target, {
      ownKeys(object) {
        keyReads++;
        return Reflect.ownKeys(object).filter((k) => keyReads === 1 || k !== key);
      },
    });
    expect(check(proxy as typeof clean & typeof cleanCsv)).toEqual([
      expect.objectContaining({ code: "refstd-input-invalid" }),
    ]);
    expect(keyReads).toBe(1);
  }
});

it("r3_row_snapshot_reads_own_keys_once", () => {
  let keyReads = 0;
  const row = new Proxy(standard, {
    ownKeys(target) {
      keyReads++;
      return keyReads === 1 ? Reflect.ownKeys(target) : ["id"];
    },
  });
  expect(checkReferenceStandard({ ...clean, standards: [row] })).toEqual([]);
  expect(keyReads).toBe(1);
});

it("r3_boundary_refuses_thrown_values_without_inspecting_them", () => {
  const thrown = new Proxy(new Error("untrusted"), { get() { throw new Error("Unexpected error read"); } });
  const fail = { ownKeys() { throw thrown; } };
  for (const { diagnostics } of entryPoints) {
    expect(diagnostics(new Proxy(clean, fail))).toEqual([expect.objectContaining({ code: "refstd-input-invalid" })]);
  }
  expect(checkReferenceStandardCsv(new Proxy(cleanCsv, fail))).toEqual([
    expect.objectContaining({ code: "refstd-input-invalid" }),
  ]);
});

it("r3_snapshot_refuses_nested_objects_in_scalar_fields", () => {
  const label = Object.defineProperty({}, "hidden", { value: "ignored" });
  const row = { ...standard, label: label as unknown as string };
  expect(checkReferenceStandard({ ...clean, standards: [row] })).toEqual([
    expect.objectContaining({ code: "refstd-input-invalid" }),
  ]);
});
