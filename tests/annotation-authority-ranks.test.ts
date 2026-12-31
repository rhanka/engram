import { expect, it } from "vitest";
import { rankSource, rankQuestion } from "../src/annotation-authority/ranks.js";
import { buildAuthorityTables } from "../src/annotation-authority/tables.js";

const tables = buildAuthorityTables({ area: "harbour", function: "editor" }, { grants: [
  { id: "parent", source: "register", claimKind: "depth", area: "harbour",
    basis_file: "order.md", basis_quote: "Register controls", reading: "stated", to: "2026-06-30" },
  { id: "child", source: "log", claimKind: "depth", area: "harbour", via: "parent",
    basis_file: "order.md", basis_quote: "Log controls", reading: "stated", to: "2026-06-29" },
  { id: "suggested", source: "notes", claimKind: "depth", area: "harbour",
    basis_file: "notes.md", basis_quote: "Suggested", reading: "interpreted" },
] });

it("requires a cited mandate and a current parent grant", () => {
  const context = { tables, kind: "depth", area: "harbour", source: "log" };
  expect(rankQuestion(tables.grants.find(grant => grant.id === "suggested")!, "project").answers).not.toContain("reference");
  expect(rankSource({ ...context, date: "2026-06-28" }, () => null).rank).toBe("unknown");
  expect(rankSource({ ...context, date: "2026-06-29" }, () => "reference").rank).toBe("reference");
  expect(rankSource({ ...context, date: "2026-06-30" }, () => "reference").rank).toBe("unknown");
  expect(rankSource({ ...context, date: "2026-06-28" }, grant => grant.id === "parent" ? null : "reference").rank).toBe("unknown");
});

it("applies an approved replacement whose start is unbounded", () => {
  const tables = buildAuthorityTables({ area: "harbour", function: "editor" }, { grants: [
    { id: "original", source: "register", claimKind: "depth", area: "harbour",
      basis_file: "order.md", basis_quote: "The register controls", reading: "stated" },
    { id: "revision", source: "notice", claimKind: "depth", area: "harbour", replaces: "original",
      basis_file: "order.md", basis_quote: "The notice replaces the register", reading: "stated" },
  ] });
  const at = { tables, kind: "depth", area: "harbour", source: "register", date: "2026-01-01" };
  expect(rankSource(at, grant => grant.id === "original" ? "reference" : null).rank).toBe("reference");
  expect(rankSource(at, () => "reference").rank).toBe("unknown");
});
