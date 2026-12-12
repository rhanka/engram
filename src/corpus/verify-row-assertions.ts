import { assertionPreimage, digestFor, factPreimage, slotKeyFor } from "./identity.js";
import type { Row } from "./membership-rows.js";
import { joinedRow, requireRow } from "./verify-row-tables.js";

type Index = ReadonlyMap<unknown, Row>;
interface AssertionJoins {
  assertions: Index;
  sources: Index;
  evidence: Index;
  fragments: Index;
  entities: Index;
}

function typedObject(row: Row, entities: Index): unknown[] {
  const { assertion_id, object_kind, object_entity_id, literal_bytes, literal_datatype, literal_unit, literal_language } = row;
  if (object_kind === "entity") {
    joinedRow(entities, object_entity_id, "assertion object entity");
    const literal = [literal_bytes, literal_datatype, literal_unit, literal_language];
    requireRow(literal.every((part) => part === null), `entity object union: ${String(assertion_id)}`);
    return ["entity", object_entity_id];
  }
  requireRow(object_kind === "literal" && object_entity_id === null && literal_bytes !== null && literal_datatype,
    `literal object union: ${String(assertion_id)}`);
  return ["literal", ["base64url", literal_bytes], literal_datatype, literal_unit, literal_language];
}

function orderedQualifiers(qualifiers: unknown[]): boolean {
  return qualifiers.every((pair, index) => Array.isArray(pair) && pair.length === 2 && typeof pair[0] === "string" && Array.isArray(pair[1])
    && (index === 0 || (qualifiers[index - 1] as [string, unknown[]])[0] < pair[0]));
}

function verifyValidity(row: Row, source: Row): void {
  const { validity_kind, source_version, valid_from_ms, valid_to_ms, assertion_id } = row;
  if (validity_kind === "source_revision") {
    requireRow(source_version === source.source_version && valid_from_ms === null && valid_to_ms === null,
      `revision membership: ${String(assertion_id)}`);
    return;
  }
  const interval = valid_from_ms !== null && (valid_to_ms === null || BigInt(valid_from_ms as string) <= BigInt(valid_to_ms as string));
  requireRow(validity_kind === "interval_ms" && source_version === null && interval, `invalid time interval: ${String(assertion_id)}`);
}

function collectCitations(citations: readonly Row[], joins: AssertionJoins): Map<unknown, { ordinal: number; span: Row }[]> {
  const byAssertion = new Map<unknown, { ordinal: number; span: Row }[]>();
  for (const { assertion_id, evidence_id, ordinal } of citations) {
    joinedRow(joins.assertions, assertion_id, "citation assertion");
    const span = joinedRow(joins.evidence, evidence_id, "citation evidence");
    const group = byAssertion.get(assertion_id) ?? [];
    group.push({ ordinal: ordinal as number, span });
    byAssertion.set(assertion_id, group);
  }
  return byAssertion;
}

export function verifyAssertions(joins: AssertionJoins, citations: readonly Row[], singleValued: string[]): Map<unknown, number> {
  const byAssertion = collectCitations(citations, joins);
  const counts = new Map<unknown, number>();
  for (const row of joins.assertions.values()) {
    const { assertion_id, source_ref, fragment_id, evidence_version, subject_id, scope_ref, predicate, qualifiers, occurrence } = row;
    const source = joinedRow(joins.sources, source_ref, "assertion source");
    const fragment = joinedRow(joins.fragments, fragment_id, "assertion fragment");
    requireRow(fragment.source_ref === source_ref && row.direction === "forward" && Array.isArray(qualifiers) && Array.isArray(row.origin_refs),
      `assertion lineage or orientation: ${String(assertion_id)}`);
    requireRow(orderedQualifiers(qualifiers), `assertion qualifiers: ${String(assertion_id)}`);
    joinedRow(joins.entities, subject_id, "assertion subject");
    const object = typedObject(row, joins.entities);
    const fact = factPreimage(scope_ref as string, subject_id as string, predicate as string, object, qualifiers);
    requireRow(row.fact_key === digestFor("engram-corpus/fact/v1", fact), `fact key: ${String(assertion_id)}`);
    const slot = slotKeyFor(predicate as string, singleValued, scope_ref as string, subject_id as string, qualifiers);
    requireRow(row.slot_key === slot, `slot key: ${String(assertion_id)}`);
    const spans = (byAssertion.get(assertion_id) ?? []).sort((a, b) => a.ordinal - b.ordinal);
    requireRow(spans.every(({ ordinal }, index) => ordinal === index), `citation order: ${String(assertion_id)}`);
    const primary = spans[0]?.span;
    requireRow(primary !== undefined && primary.evidence_id === evidence_version && primary.source_ref === source_ref,
      `primary assertion evidence: ${String(assertion_id)}`);
    const preimage = assertionPreimage(row.fact_key as string, source_ref as string, evidence_version as string,
      fragment.producer as string, fragment.derivation_version as string, occurrence as string);
    requireRow(assertion_id === digestFor("engram-corpus/assertion/v1", preimage), `assertion ID: ${String(assertion_id)}`);
    verifyValidity(row, source);
    requireRow(row.calibration === "none" && ["producer", "default", "aggregate", "unknown"].includes(row.score_origin as string),
      `invalid score basis: ${String(assertion_id)}`);
    counts.set(fragment_id, (counts.get(fragment_id) ?? 0) + 1);
  }
  return counts;
}
