import { expect, it } from "vitest";
import { annotationsFor, checkAnnotations, checkFeatures } from "../../src/manufactured/annotations.js";
import { ann, feature, fixtureItems } from "./process-fixtures.js";

it("returns the annotations attached to a subject verbatim and in id order", () => {
  const rows = [
    ann("a-1", { operationId: "op-1", kind: "caution", text: "Center the part before tightening" }),
    ann("a-2", { operationId: "op-2" }),
    ann("a-3", { itemId: "part-b" }),
  ];
  expect(annotationsFor(rows, "Operation", "op-1")).toEqual([rows[0]]);
  expect(annotationsFor(rows, "Operation", "op-9")).toEqual([]);
  expect(annotationsFor(rows, "Item", "part-b")).toEqual([rows[2]]);
  expect(annotationsFor(rows, "Occurrence", "o1")).toEqual([]);
  const two = [ann("a-b", { operationId: "op-1" }), ann("a-a", { operationId: "op-1" })];
  expect(annotationsFor(two, "Operation", "op-1").map(a => a.id)).toEqual(["a-a", "a-b"]);
});

it("refuses an annotation whose target FK does not resolve", () => {
  const refs = {
    operationIds: ["op-1"], occurrenceIds: ["o1"], itemIds: ["part-b"], featureIds: ["f-1"],
  };
  expect(checkAnnotations([ann("a-ok", { operationId: "op-1" })], refs)).toEqual([]);
  expect(checkAnnotations([ann("a-bad", { operationId: "op-9" })], refs)).toEqual([
    expect.objectContaining({ severity: "refusal", code: "mfg-trace-unresolved", subjectRef: "Annotation[0]" }),
  ]);
  expect(checkAnnotations([ann("a-bad-occ", { occurrenceId: "o-9" })], refs)).toEqual([
    expect.objectContaining({ severity: "refusal", code: "mfg-trace-unresolved", subjectRef: "Annotation[0]" }),
  ]);
  // Without refs, only the arity rule is enforced (backward compatible).
  expect(checkAnnotations([ann("a-any", { operationId: "op-9" })])).toEqual([]);
});

it("refuses a feature with an unresolved item or a duplicate (itemId, code)", () => {
  expect(checkFeatures([feature("f-1", "part-b")], fixtureItems)).toEqual([]);
  expect(checkFeatures([feature("f-ghost", "part-9")], fixtureItems)).toEqual([
    expect.objectContaining({ severity: "refusal", code: "mfg-trace-unresolved", subjectRef: "Feature[0]" }),
  ]);
  const dup = [feature("f-1", "part-b"), { ...feature("f-2", "part-b"), code: "f-1" }];
  expect(checkFeatures(dup, fixtureItems)).toEqual([
    expect.objectContaining({ severity: "error", code: "mfg-identity-duplicate", subjectRef: "Feature[1]" }),
  ]);
  // Same code on different items is fine.
  const distinct = [feature("f-1", "part-b"), { ...feature("f-2", "part-c"), code: "f-1" }];
  expect(checkFeatures(distinct, fixtureItems)).toEqual([]);
});
