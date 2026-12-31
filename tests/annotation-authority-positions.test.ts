import { expect, it } from "vitest";
import type { Claim } from "../src/annotation-authority/claims.js";
import { comparePositions, formPositions } from "../src/annotation-authority/positions.js";

const claim = (id: string, value: Claim["value"], from: string | null, to: string | null): Claim => ({
  id, subject: "basin", kind: "depth", value, qualifiers: {}, area: "harbour", period: { from, to },
  unit: "m", file: `${id}.md`, source: id, edition: null, citations: [],
  incomplete: [], assumedPeriod: false, replacedBy: null,
});

it("groups equal decimal forms and detects a one-day overlap with a missing qualifier", () => {
  const first = claim("first", "8.20", null, "2026-04-01");
  const second = claim("second", 8.2, null, "2026-04-01");
  const third = { ...claim("third", 7.6, "2026-04-01", null), qualifiers: { tide: "low" } };
  const { positions } = formPositions([first, second, third], "decimal");
  expect(positions.map(position => position.claims.length).sort()).toEqual([1, 2]);
  expect(comparePositions(positions[0]!, positions[1]!, [
    { id: "harbour", parent: null, name: "Harbour" },
  ])?.types).toEqual(["period"]);
});
