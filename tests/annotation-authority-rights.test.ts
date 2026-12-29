import { expect, it } from "vitest";
import { listDeciders, coveringRight } from "../src/annotation-authority/rights.js";
import { buildAuthorityTables } from "../src/annotation-authority/tables.js";

const { snapshot } = buildAuthorityTables({ area: "harbour", function: "editor" }, {
  areas: [{ id: "north", parent: "harbour" }],
  rights: [{ id: "lead", function: "lead", area: "north", questions: "conflict",
    about: "depth", to: "2026-06-30" }],
});
const question = { kind: "conflict", area: "north", about: "depth" } as const;

it("lists every covering function in area order through the last day of the right", () => {
  expect(listDeciders(question, snapshot, "2026-06-30")).toEqual(["lead", "editor"]);
  expect(listDeciders(question, snapshot, "2026-07-01")).toEqual(["editor"]);
  expect(listDeciders({ ...question, area: "removed" }, snapshot, "2026-06-30")).toEqual(["editor"]);
});

it("requires a right at least as wide as the last covered one", () => {
  const root = snapshot.rights.find(right => right.id === "root")!;
  expect(coveringRight(question, snapshot, "2026-06-30", ["lead"], root)).toBeNull();
  expect(coveringRight(question, snapshot, "2026-06-30", ["lead", "editor"], root)?.id).toBe("root");
});
