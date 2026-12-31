import { expect, it } from "vitest";
import { buildAuthorityTables } from "../src/annotation-authority/tables.js";

const root = { area: "harbour", function: "editor" };

it("rejects missing area parents and cycles", () => {
  expect(() => buildAuthorityTables(root, { areas: [{ id: "north", parent: "missing" }] }))
    .toThrow(/area/);
  expect(() => buildAuthorityTables(root, { areas: [
    { id: "north", parent: "south" }, { id: "south", parent: "north" },
  ] })).toThrow(/area/);
});

it("rejects a broader delegated right", () => {
  expect(() => buildAuthorityTables(root, {
    areas: [{ id: "north", parent: "harbour" }],
    rights: [
      { id: "north", area: "north", function: "reviewer", about: "all", questions: "all" },
      { id: "delegate", area: "harbour", function: "delegate", via: "north",
        about: "all", questions: "all", basis_file: "order.md", basis_quote: "May delegate" },
    ],
  })).toThrow(/delegat/);
});
