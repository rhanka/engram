import { expect, it } from "vitest";
import { collectClaims } from "../src/annotation-authority/claims.js";
import { parseAnnotationAuthority } from "../src/annotation-authority/profile.js";
import { buildAuthorityTables } from "../src/annotation-authority/tables.js";
import type { GraphNode } from "../src/types.js";

const profile = parseAnnotationAuthority({
  metamodel_version: "engram.metamodel/v1", node_types: { Basin: {} },
  annotation_authority: {
    requires: { id: "annotation-trust-feedback", version: "0.2.3" },
    root: { area: "harbour", function: "editor" },
    claim_kinds: { depth: { on: "Basin", value: "depth", compare: "decimal", unit: "m",
      fields: { unit: "unit", area: "area", from: "since" }, period_from: "document-date" } },
  },
})!;
const tables = buildAuthorityTables(profile.root, { sources: [
  { id: "1", source: "register", file: "old.md", doc_sha: "1234", dated: "2026-02-01" },
] });

function node(file: string, attributes: Record<string, unknown>): GraphNode {
  return { id: "basin", label: "North basin", node_type: "Basin", file_type: "document",
    source_file: file, attributes, citations: [{ source_file: file, quote: "Basin depth" }] };
}

it("keeps independently cited values and finds renamed editions by digest", () => {
  const claims = collectClaims([
    { file: "new.md", docSha: "1234", nodes: [node("new.md", { depth: 8.2, area: "harbour", unit: "m" })], edges: [] },
    { file: "pilot.md", nodes: [node("pilot.md", { depth: 7.6, area: "harbour", unit: "m", since: "2026-03-01" })], edges: [] },
  ], profile, tables);
  expect(claims).toMatchObject([
    { value: 8.2, source: "register", period: { from: "2026-02-01" }, incomplete: [],
      citations: [{ source_file: "new.md" }] },
    { value: 7.6, source: "pilot.md", period: { from: "2026-03-01" }, incomplete: [],
      citations: [{ source_file: "pilot.md" }] },
  ]);
});

it("identifies incomplete claims without filling their values", () => {
  const claims = collectClaims([{ file: "pilot.md", edges: [],
    nodes: [node("pilot.md", { depth: 7.6, area: "unknown", since: "2026-02-30" })],
  }], profile, tables);
  expect(claims[0]?.incomplete).toEqual(["area", "period", "unit"]);
});

it("keeps the explicit registry binding of each node with the same local ID", () => {
  const shared = { area: "harbour", unit: "m", since: "2026-02-01" };
  const claims = collectClaims([{ file: "pilot.md", edges: [], nodes: [
    { ...node("pilot.md", { ...shared, depth: 8.2 }), registry_id: "basins", registry_record_id: "north" },
    { ...node("pilot.md", { ...shared, depth: 7.6 }), registry_id: "basins", registry_record_id: "south" },
    node("pilot.md", { ...shared, depth: 7.9 }),
  ] }], profile, tables);
  expect(claims).toMatchObject([
    { subject: "registry_basins_north", incomplete: [] },
    { subject: "registry_basins_south", incomplete: [] },
    { subject: "basin", incomplete: ["ambiguous-record"] },
  ]);
});
