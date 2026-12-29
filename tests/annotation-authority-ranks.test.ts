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
