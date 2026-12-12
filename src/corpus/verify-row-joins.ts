import { canonicalBytes } from "../ontology-guardian/canonical.js";
import type { SealedRelease } from "./manifest.js";
import type { Row } from "./membership-rows.js";
import { verifyAssertions } from "./verify-row-assertions.js";
import { verifyEvidence } from "./verify-row-evidence.js";
import { joinedRow, requireRow } from "./verify-row-tables.js";

const index = (rows: readonly Row[], key: string): Map<unknown, Row> => new Map(rows.map((row) => [row[key], row]));
type Index = ReadonlyMap<unknown, Row>;

function verifyMappingsAndMentions(mappings: readonly Row[], mentions: readonly Row[], fragments: Index, entities: Index, evidence: Index) {
  const unresolved = new Map<unknown, number>();
  const count = (key: unknown) => unresolved.set(key, (unresolved.get(key) ?? 0) + 1);
  for (const row of mappings) {
    const { kind, canonical_id, fragment_id, mapping_id } = row;
    joinedRow(fragments, fragment_id, "mapping fragment");
    requireRow(kind === "alias" || kind === "redirect" || kind === "unlinked", `mapping kind: ${String(mapping_id)}`);
    if (kind === "unlinked") {
      requireRow(canonical_id === null, `unlinked mapping target: ${String(mapping_id)}`);
      count(fragment_id);
    } else {
      joinedRow(entities, canonical_id, "canonical mapping entity");
    }
  }
  for (const row of mentions) {
    const anchor = joinedRow(evidence, row.evidence_id, "mention evidence");
    const fragment = joinedRow(fragments, row.fragment_id, "mention fragment");
    requireRow(anchor.source_ref === fragment.source_ref, `mention lineage: ${String(row.mention_id)}`);
    requireRow(Array.isArray(row.candidate_ids), `mention candidate list: ${String(row.mention_id)}`);
    for (const id of row.candidate_ids) {
      joinedRow(entities, id, "mention candidate entity");
    }
    if (row.status !== "resolved") {
      count(row.fragment_id);
    }
  }
  return unresolved;
}

function verifyMembers(hyperedges: Index, members: readonly Row[], fragments: Index, entities: Index, evidence: Index): void {
  for (const row of hyperedges.values()) {
    joinedRow(fragments, row.fragment_id, "hyperedge fragment");
  }
  for (const row of members) {
    joinedRow(hyperedges, row.hyperedge_id, "member hyperedge");
    joinedRow(entities, row.member_id, "member entity");
    if (row.evidence_id !== null) {
      joinedRow(evidence, row.evidence_id, "member evidence");
    }
  }
}

export function verifyRowJoins(tables: Record<string, Row[]>, release: SealedRelease): void {
  const { body, source_plan } = release;
  const sources = index(tables.sources!, "source_ref");
  const renditions = index(tables.renditions!, "rendition_id");
  const evidence = index(tables.evidence!, "evidence_id");
  const entities = index(tables.entities!, "entity_id");
  const fragments = index(tables.fragments!, "fragment_id");
  const assertions = index(tables.assertions!, "assertion_id");
  const hyperedges = index(tables.hyperedges!, "hyperedge_id");
  for (const name of ["entities", "entity_mappings", "mentions", "assertions", "hyperedges", "coverage"]) {
    for (const row of tables[name]!) {
      requireRow(row.scope_ref === body.scope_ref, `${name} scope: ${String(row.scope_ref)}`);
    }
  }
  for (const row of sources.values()) {
    const samePolicy = ["permitted_use", "family_id", "split", "cutoff_ref"].every((field) => row[field] === source_plan[field]);
    const sameExclusions = canonicalBytes(row.exclusion_refs) === canonicalBytes(source_plan.exclusions);
    requireRow(samePolicy && sameExclusions && Array.isArray(row.derived_from), `source split lineage: ${String(row.source_ref)}`);
  }
  for (const [id, row] of fragments) {
    const source = joinedRow(sources, row.source_ref, "fragment source");
    requireRow(row.producer === release.producer_versions.producer, `fragment producer: ${String(id)}`);
    requireRow(row.input_sha256 === source.raw_sha256, `fragment input: ${String(id)}`);
  }
  verifyEvidence(tables.evidence!, sources, renditions);
  const links = { assertions, sources, fragments, evidence, entities };
  const singleValued = (body.ontology as { single_valued: string[] }).single_valued;
  const assertionCounts = verifyAssertions(links, tables.assertion_evidence!, singleValued);
  const unresolvedCounts = verifyMappingsAndMentions(tables.entity_mappings!, tables.mentions!, fragments, entities, evidence);
  verifyMembers(hyperedges, tables.hyperedge_members!, fragments, entities, evidence);
  requireRow(tables.coverage!.length === fragments.size, "coverage inventory: expected one row per fragment");
  for (const row of tables.coverage!) {
    const fragment = joinedRow(fragments, row.fragment_id, "coverage fragment");
    const source = sources.get(fragment.source_ref)!;
    requireRow(fragment.source_ref === row.source_ref && source.family_id === row.split_component, `coverage lineage: ${String(row.fragment_id)}`);
    const assertionsMatch = row.assertion_count === (assertionCounts.get(row.fragment_id) ?? 0);
    const unresolvedMatch = row.unresolved_count === (unresolvedCounts.get(row.fragment_id) ?? 0);
    requireRow(assertionsMatch && unresolvedMatch, `coverage counts: ${String(row.fragment_id)}`);
  }
}
