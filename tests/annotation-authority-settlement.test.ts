import { expect, it } from "vitest";
import { groundedPositions, referenceOutcome } from "../src/annotation-authority/settlement.js";
import type { Area, Grant } from "../src/annotation-authority/scope.js";

const areas: Area[] = [{ id: "harbour", parent: null, name: "Harbour" }, { id: "north", parent: "harbour", name: "North" }];
const grant = (id: string, area: string, via: string | null = null): Grant => ({
  id, area, via, source: id, claimKind: "limit", period: { from: null, to: null }, replaces: null, basis: null,
});
const broad = grant("broad", "harbour");
const local = grant("local", "north", "broad");

it("keeps tied areas and independent delegations undecided", () => {
  const independent = grant("independent", "north");
  const grants = [broad, local, independent];
  expect(referenceOutcome([[local], [broad, independent]], "narrowest", areas, grants)).toBeNull();
  expect(referenceOutcome([[broad], [local, independent]], "delegator", areas, grants)).toBeNull();
});

it("uses the configured scope or delegation rule between references", () => {
  expect(referenceOutcome([[broad], [local]], "narrowest", areas, [local, broad])).toBe(1);
  expect(referenceOutcome([[broad], [local]], "widest", areas, [local, broad])).toBe(0);
  expect(referenceOutcome([[broad], [local]], "delegator", areas, [local, broad])).toBe(0);
  expect(referenceOutcome([[broad], [local]], "none", areas, [local, broad])).toBeNull();
});

it("does not select a value in a cycle and gives the same grounded result in any order", () => {
  expect(groundedPositions(["a", "b", "c"], [["a", "b"], ["b", "c"], ["c", "a"]])).toEqual([]);
  const attacks = [["a", "b"], ["b", "c"]] as const;
  expect(groundedPositions(["c", "b", "a"], attacks)).toEqual(["a", "c"]);
  expect(groundedPositions(["b", "a", "c"], [...attacks].reverse())).toEqual(["a", "c"]);
});
