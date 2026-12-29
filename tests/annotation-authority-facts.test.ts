import { expect, it } from "vitest";
import { readAnnotationFact } from "../src/annotation-authority/facts.js";
import type { Claim } from "../src/annotation-authority/claims.js";
import { parseAnnotationAuthority } from "../src/annotation-authority/profile.js";
import { buildAuthorityTables } from "../src/annotation-authority/tables.js";

const profile = parseAnnotationAuthority({
  metamodel_version: "engram.metamodel/v1", node_types: { Document: {} },
  annotation_authority: {
    requires: { id: "annotation-trust-feedback", version: "0.2.3" },
    root: { area: "harbour", function: "editor" },
    claim_kinds: { limit: { on: "Document", value: "days", compare: "exact" } },
  },
})!;
const tables = buildAuthorityTables(profile.root, {});
const at = { subject: "permit", kind: "limit", area: "harbour", date: "2026-04-01" };
const claim = (source: string, value: string, from: string): Claim => ({
  id: source, subject: at.subject, kind: at.kind, value, source, file: `${source}.md`,
  citations: [{ source_file: `${source}.md`, quote: value }], area: at.area,
  period: { from, to: null }, qualifiers: {}, unit: null,
  incomplete: [], replacedBy: null, edition: null, assumedPeriod: false,
});

it("shows both sides and the deciding function when a later text disagrees", () => {
  const claims = [claim("register", "30 days", "2026-01-01"), claim("notes", "45 days", "2026-03-01")];
  const result = readAnnotationFact(at, { profile, tables, claims, scopeRef: "repo", records: [] });
  expect(result).toMatchObject({ state: "awaiting-decision", values: [],
    conflicts: [{ answer: { deciders: ["editor"] } }] });
  expect(result.positions.map(position => position.value).sort()).toEqual(["30 days", "45 days"]);
});
