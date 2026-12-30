import { expect, it } from "vitest";
import { mergeRefusals } from "../src/annotation-authority/refusals.js";

it.each([["A", "C"], ["C", "A"]])("keeps a distinct pair after either record survives a merge", (a, b) => {
  const guard = mergeRefusals([["A", "B"]], [
    { id: "merge", operation: "accept_match", status: "applied", target: { candidate_id: a, canonical_id: b } },
    { id: "reject", operation: "reject_match", status: "rejected", target: { candidate_id: "C", canonical_id: "D" } },
  ]);
  expect(guard.blocked("C", "B")).toBe(true);
  expect(guard.blocked("B", "C")).toBe(true);
  expect(guard.blocked("C", "D")).toBe(true);
  expect(guard.blocked("A", "D")).toBe(false);
});

it("reports a merge already applied when a distinct pair later appears", () => {
  const guard = mergeRefusals([["A", "B"]], [
    { id: "prior", operation: "accept_match", status: "applied", target: { candidate_id: "B", canonical_id: "A" } },
  ]);
  expect(guard.conflictingMerges).toEqual(["prior"]);
});

it("scopes a mapping refusal to the named queue item", () => {
  const guard = mergeRefusals([], [
    { id: "item", operation: "reject_match", status: "rejected", target: { candidate_id: "A", mapping_id: "cand-1" } },
    { id: "candidate", operation: "reject_match", status: "applied", target: { candidate_id: "C" } },
  ]);
  expect(guard.blocked("A", "B", "cand-1")).toBe(true);
  expect(guard.blocked("A", "B", "cand-2")).toBe(false);
  expect(guard.blocked("C", "D")).toBe(true);
});
