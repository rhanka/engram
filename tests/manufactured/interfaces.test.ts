import { expect, it } from "vitest";
import { checkInterfaces } from "../../src/manufactured/interfaces.js";
import {
  assembly, feature, fixtureItems, fixtureLines, fixtureOccs, iface, item, line, occ,
} from "./process-fixtures.js";

it("refuses self-joins, non-assembly scopes, and features owned by another item", () => {
  const self = iface("i-self", { bOccurrenceId: "o1" });
  expect(checkInterfaces([self], fixtureOccs, fixtureLines, fixtureItems)).toEqual([
    expect.objectContaining({ code: "mfg-interface-scope-invalid", subjectRef: "Interface[0]" }),
  ]);
  const notAssembly = iface("i-kind", { assemblyItemId: "part-b" });
  expect(checkInterfaces([notAssembly], fixtureOccs, fixtureLines, fixtureItems)).toEqual([
    expect.objectContaining({ code: "mfg-interface-scope-invalid", subjectRef: "Interface[0]" }),
  ]);
  const features = [feature("f-b", "part-b"), feature("f-c", "part-c")];
  // o1's line component is part-b: f-b is a valid viaA feature, f-c is not.
  expect(checkInterfaces([iface("i-f1", { aFeatureId: "f-b" })], fixtureOccs, fixtureLines, fixtureItems, features)).toEqual([]);
  expect(checkInterfaces([iface("i-f2", { aFeatureId: "f-c" })], fixtureOccs, fixtureLines, fixtureItems, features)).toEqual([
    expect.objectContaining({ code: "mfg-interface-scope-invalid", subjectRef: "Interface[0]" }),
  ]);
});

it("accepts occurrences nested in a sub-assembly of the interface scope", () => {
  const items = [...fixtureItems, assembly("asm-sub"), item("part-d")];
  const lines = [
    ...fixtureLines,
    line("l-sub", { parentItemId: "asm-a", componentItemId: "asm-sub" }),
    line("l-d", { parentItemId: "asm-sub", componentItemId: "part-d" }),
  ];
  const occs = [...fixtureOccs, occ("o4", "l-d")];
  expect(checkInterfaces([iface("i-nested", { bOccurrenceId: "o4" })], occs, lines, items)).toEqual([]);
});

it("refuses unresolved interface references", () => {
  const ghostOcc = iface("i-ghost", { bOccurrenceId: "o-9" });
  expect(checkInterfaces([ghostOcc], fixtureOccs, fixtureLines, fixtureItems)).toEqual([
    expect.objectContaining({ severity: "refusal", code: "mfg-trace-unresolved", subjectRef: "Interface[0]" }),
  ]);
  const ghostAsm = iface("i-ghost-asm", { assemblyItemId: "asm-9" });
  expect(checkInterfaces([ghostAsm], fixtureOccs, fixtureLines, fixtureItems)).toEqual([
    expect.objectContaining({ severity: "refusal", code: "mfg-trace-unresolved", subjectRef: "Interface[0]" }),
  ]);
});

it("refuses unresolved feature and fastener references", () => {
  const ghostFeat = iface("i-gf", { aFeatureId: "f-9" });
  expect(checkInterfaces([ghostFeat], fixtureOccs, fixtureLines, fixtureItems, [])).toEqual([
    expect.objectContaining({ severity: "refusal", code: "mfg-trace-unresolved", subjectRef: "Interface[0]" }),
  ]);
  const ghostFastener = iface("i-gfast", { fastenerLineId: "l-9" });
  expect(checkInterfaces([ghostFastener], fixtureOccs, fixtureLines, fixtureItems)).toEqual([
    expect.objectContaining({ severity: "refusal", code: "mfg-trace-unresolved", subjectRef: "Interface[0]" }),
  ]);
  const okFastener = iface("i-fast", { fastenerLineId: "l1" });
  expect(checkInterfaces([okFastener], fixtureOccs, fixtureLines, fixtureItems)).toEqual([]);
});

it("surfaces a refusal alongside an error instead of masking it", () => {
  // aOccurrenceId is out of scope (error) while bOccurrenceId is dangling (refusal):
  // both diagnostics must appear; the error must not hide the refusal.
  const mixed = iface("i-mixed", { aOccurrenceId: "o3", bOccurrenceId: "o-ghost" });
  expect(checkInterfaces([mixed], fixtureOccs, fixtureLines, fixtureItems)).toEqual([
    expect.objectContaining({ severity: "refusal", code: "mfg-trace-unresolved", subjectRef: "Interface[0]" }),
    expect.objectContaining({ severity: "error", code: "mfg-interface-scope-invalid", subjectRef: "Interface[0]" }),
  ]);
  // An unresolved assembly ref does not mask a dangling occurrence ref either.
  const mixedAsm = iface("i-mixed-asm", { assemblyItemId: "asm-9", bOccurrenceId: "o-ghost" });
  const diags = checkInterfaces([mixedAsm], fixtureOccs, fixtureLines, fixtureItems);
  expect(diags.filter(d => d.severity === "refusal")).toHaveLength(2);
});
