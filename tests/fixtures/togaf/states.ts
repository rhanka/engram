import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect } from "vitest";
import { normalizeOntologyProfile, parseOntologyProfile } from "../../../src/ontology-profile.js";
import { LinkedRefusal } from "../../../src/retrieval/linked/refusal.js";
import { createTogafComparison, type Comparison } from "../../../src/togaf/compare.js";
import type { Extraction, GraphNode } from "../../../src/types.js";
import { coordinates, decisions } from "./reviews.json";
import states from "./states.json";

const read = (file: string) => readFileSync("profiles/togaf/0.1.0/" + file, "utf8");
const profile = normalizeOntologyProfile(parseOntologyProfile(read("profile.yaml")));
export const semantics = JSON.parse(read("semantics.json"));
export const comparator = (policy = semantics.policy) =>
  createTogafComparison({ profile, semantics: { ...semantics, policy } });
const compare = comparator();
export const sample = () => JSON.parse(readFileSync("tests/fixtures/togaf/blocks.json", "utf8")) as Extraction;
export function gap(d: Extraction, patch: Partial<GraphNode>) {
  const g = Object.assign(d.nodes[7]!, patch);
  d.edges = d.edges.filter(e => e.source !== g.id);
  for (const relation of ["baseline", "target", "beforeAbb", "beforeSbb", "afterAbb", "afterSbb"]) {
    const target = g[relation + "Id"] as string | null;
    if (target) d.edges.push({ ...d.edges[0]!, id: relation, source: g.id, relation, target });
  }
}
const digest = (b: Buffer) => createHash("sha256").update(b).digest("hex");
export function snapshot(d: Extraction, records: unknown[] = decisions) {
  const citation = { source_file: "inventory", citationId: "row" };
  const evidence = { ...citation, evidence_refs: ["e1"] };
  const nodes = d.nodes.map(({ id }) => ({ id, observations: [evidence] }));
  const relations = d.edges.map(({ id, status, confidence, confidence_score, evidence_refs }) => ({
    id, observations: [{ ...citation, status, confidence, confidence_score, evidence_refs }],
  }));
  const left = Buffer.from(JSON.stringify(records));
  const right = Buffer.from(JSON.stringify({ citations: [citation], evidenceIds: ["e1", "e2", "e3"], nodes, relations }));
  return { data: d, header: { coordinates, decisionDigest: digest(left), evidenceDigest: digest(right) },
    read: (_: unknown, path: string) => ({ coordinates, bytes: path === "review/decisions.json" ? left : right }) };
}
export const run = (d = sample(), query: Partial<Comparison> = {}, records?: unknown[]) =>
  compare(snapshot(d, records), { ...states.query, ...query });
export const diagnostic = (code: string, i = 7, path = "nodes") =>
  ({ severity: "error", code, path, subjectRef: path + "[" + i + "]" });
export function fails(result: ReturnType<typeof run>, ...diagnostics: unknown[]) {
  expect(result.refusal).toBeInstanceOf(LinkedRefusal);
  expect(result.refusal).toMatchObject({ code: "invalid_input", diagnostics });
  expect(result.report).toStrictEqual({ ok: false, diagnostics });
  expect(result.ledger).toBeUndefined();
}
