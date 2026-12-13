// Corpus row projectors for the source/entity group (plan/11 P09; GC:163, GC:179, GC:348).
import { createHash } from "node:crypto";
import { canonicalBytes } from "../ontology-guardian/canonical.js";
import { digestFor } from "./identity.js";
import type { AdmittedCommittedPlan, ClosedSourceInput, SourceByteView } from "./sources.js";
import { DERIVATION, PRODUCER, type VersionedFragment } from "./fragment-input.js";
export class SourceRowsError extends Error {
  constructor(readonly code: string, detail: string) { super(`${detail} [${code}]`); this.name = "SourceRowsError"; }
}
/** The producer-declared shapes: a mapping target and a mention candidate join a declared entity, never a name match. */
export interface ProducerEntity { scope_ref: unknown; entity_id: unknown; display_name: unknown; }
export interface ProducerMapping { mapping_id: unknown; scope_ref: unknown; producer_entity_id: unknown; kind: unknown; canonical_id: unknown; surface: unknown; mapping_version: unknown; fragment_id: unknown; }
export interface ProducerMention { mention_id: unknown; scope_ref: unknown; status: unknown; candidates: unknown; evidence_id: unknown; fragment_id: unknown; }
/** Plan facts the rows carry: a conversion is data the producer publishes, never the media digest. */
export interface ProjectionExtras { conversions?: Record<string, { tool: string; sha256: string }>; permitted_use?: string; exclusions?: readonly string[]; }
export type SourceRowsPlan = Pick<AdmittedCommittedPlan, "inputs" | "sources" | "familyId" | "planSplit" | "cutoffUtc"> & ProjectionExtras;
export type EntityTable = { scope_ref: string; entity_id: string }[];
export interface ProjectionInputs { entities?: readonly ProducerEntity[]; mappings?: readonly ProducerMapping[]; mentions?: readonly ProducerMention[]; }
export interface SourceRowProjection { fragments: readonly VersionedFragment[]; all(): SourceRowTables; }
/** The frozen witness of one fragment: its digests, its one producer, its scope and the bytes it covers. */
interface Witness { fragment_id: string; fragment_digest: string; scope_ref: string; producer: string; derivation_version: string; ranges: Map<string, string>; }
export interface SourceRowTables { sources: Record<string, unknown>[]; renditions: Record<string, unknown>[]; entities: Record<string, unknown>[]; entity_mappings: Record<string, unknown>[]; mentions: Record<string, unknown>[]; witnesses: readonly Witness[]; visible: EntityTable; }
const byBytes = (a: string, b: string): number => Buffer.compare(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));
const sha = (data: Uint8Array | string): string => `sha256:${createHash("sha256").update(data).digest("hex")}`;
export const sortedRows = <T>(rows: readonly T[], key: (row: T) => string): T[] => [...rows].sort((a, b) => byBytes(key(a), key(b)));
export const rangeKey = (range: { sourceRef: string; startUtf8: number; endUtf8: number }): string => canonicalBytes([range.sourceRef, range.startUtf8, range.endUtf8]);
const DIGEST = /^sha256:[0-9a-f]{64}$/, KINDS = ["alias", "redirect", "unlinked"] as const, STATUSES = ["resolved", "ambiguous", "unresolved"] as const;
const isDigest = (value: unknown): value is string => typeof value === "string" && DIGEST.test(value);
const isId = (value: unknown): value is string => typeof value === "string" && value !== "";
const fail = (code: string, detail: string): never => { throw new SourceRowsError(code, detail); };
const text = (value: unknown, field: string): string =>
  (typeof value === "string" && value !== "" && Buffer.from(value, "utf8").toString("utf8") === value) ? value : fail("corpus-rows-invalid", `${field} must be a nonempty well-formed string`);
const only = <T>(kept: readonly (T | null | false)[], what: string, code = "corpus-rows-invalid"): void => { if (kept.filter((v) => v !== null && v !== false).length !== 1) fail(code, `${what} is refused or duplicated`); };
const scopeOf = (sourceRef: string): string => { const at = sourceRef.indexOf(":");
  return at > 0 && at < sourceRef.length - 1 ? sourceRef.slice(0, at) : fail("corpus-rows-invalid", `${sourceRef} names no scope`); };
const inScope = (entities: EntityTable, scope_ref: string, entity_id: string): boolean => entities.some((e) => e.scope_ref === scope_ref && e.entity_id === entity_id);
const witnessOf = (witnesses: readonly Witness[], fragment_id: unknown, what: string): void =>
  only(witnesses.filter((w) => w.fragment_id === fragment_id), `the admitted fragment of a ${what}`, "corpus-rows-missing-fragment");
/** The frozen source of one admitted input: its git commit and tree, its bytes, raw digest and extent agree with the committed plan. */
function frozenSource(input: ClosedSourceInput, source: SourceByteView): { input: ClosedSourceInput; source: SourceByteView; commit: string } {
  const bytes = Buffer.from(source.bytes), ref = input.source_ref, uri = text(input.uri, "uri"), lead = uri.indexOf(":", "git:".length);
  only([lead > "git:".length ? uri.slice("git:".length, lead) : null], `${ref} uri commit`, "corpus-rows-invalid");
  only([bytes.length === 0 ? null : bytes], `${ref} frozen bytes`);
  only([isDigest(input.raw_sha256) ? bytes : null], `${ref}.raw_sha256`);
  only([sha(bytes) === input.raw_sha256 ? bytes : null], `${ref} committed raw_sha256`, "corpus-rows-digest-mismatch");
  only([source.start === 0 && source.end === bytes.length ? bytes : null], `${ref} whole frozen extent`, "corpus-rows-extent");
  return { input, source: { ...source, bytes }, commit: uri.slice("git:".length, lead) };
}
/** Both tables of the source group: one sources row and one renditions row per admitted input. */
export function projectSources(plan: SourceRowsPlan): { sources: Record<string, unknown>[]; renditions: Record<string, unknown>[] } {
  const byRef = new Map<string, SourceByteView>();
  for (const source of plan.sources ?? []) { only([byRef.has(source.source_ref) ? null : source], `${source.source_ref} admission`, "corpus-rows-duplicate"); byRef.set(source.source_ref, source); }
  only([byRef.size === (plan.inputs ?? []).length ? byRef : null], "the admitted input count", "corpus-rows-orphan");
  const rows = (plan.inputs ?? []).map((input) => frozenSource(input, byRef.get(input.source_ref) ?? fail("corpus-rows-missing-source", `${input.source_ref} has no frozen bytes`)));
  const sources = rows.map(({ input, source, commit }) => ({ source_ref: text(input.source_ref, "source_ref"), uri: text(input.uri, "uri"),
    source_version: commit, tree: text(input.tree, "tree"), blob: text(input.blob, "blob"), raw_sha256: input.raw_sha256,
    permitted_use: text(plan.permitted_use, "permitted_use"), family_id: text(plan.familyId, "family_id"),
    dedup_clusters: canonicalBytes([...input.dedup_clusters].sort(byBytes)), split: text(plan.planSplit, "split"),
    cutoff_ref: text(plan.cutoffUtc, "cutoff_ref"), derived_from: canonicalBytes([]), exclusion_refs: canonicalBytes([...(plan.exclusions ?? [])]) }));
  const renditions = rows.map(({ input, source }) => {
    const conversion = plan.conversions?.[input.source_ref], declared = conversion === undefined ? null : { tool: text(conversion.tool, "conversion") };
    const textSha = conversion === undefined ? sha(source.bytes) : (isDigest(conversion.sha256) ? conversion.sha256 : fail("corpus-rows-invalid", `${input.source_ref}.text_sha256 must be a sha256 digest`));
    return { rendition_id: digestFor("engram-corpus/rendition/v1", [input.source_ref, textSha, declared]), source_ref: input.source_ref, text_sha256: textSha,
      conversion: declared === null ? null : canonicalBytes(declared), byte_length: String(source.bytes.length), bytes: source.bytes.toString("base64url") }; });
  return { sources: sortedRows(sources, (row) => canonicalBytes([row.source_ref])), renditions: sortedRows(renditions, (row) => canonicalBytes([row.rendition_id])) };
}
function checkFragment(fragment: VersionedFragment): Witness {
  only([isId(fragment.fragment_id) ? fragment.fragment_id : null], "a producer-assigned fragment ID");
  only([isDigest(fragment.fragment_digest) ? fragment.fragment_digest : null], "the fragment sha256 digest");
  only([fragment.producer === PRODUCER ? PRODUCER : null], "the one producer");
  only([fragment.derivation_version === DERIVATION ? DERIVATION : null], "our derivation version");
  const covered = Array.isArray(fragment.covered_ranges) ? fragment.covered_ranges : [], spans = new Map<string, string>();
  let scope: string | null = null;
  for (const range of covered) {
    const here = scopeOf(text(range.sourceRef, "sourceRef"));
    only([Number.isSafeInteger(range.startUtf8) && Number.isSafeInteger(range.endUtf8) && range.startUtf8 >= 0 && range.startUtf8 <= range.endUtf8 ? range : null], "one half-open byte range");
    only([scope === null || scope === here ? here : null], `the scopes of ${fragment.fragment_id}`, "corpus-rows-scope");
    scope = here;
    spans.set(rangeKey(range), range.sourceRef);
  }
  only([scope], "a covered source");
  return { fragment_id: fragment.fragment_id, fragment_digest: fragment.fragment_digest, scope_ref: scope as string,
    producer: fragment.producer, derivation_version: fragment.derivation_version, ranges: spans };
}
export function projectMappings(rows: readonly ProducerMapping[], witnesses: readonly Witness[], entities: EntityTable): Record<string, unknown>[] {
  const seen = new Set<string>(), projected = rows.map((row) => {
    const mapping_id = text(row.mapping_id, "mapping_id"), scope = text(row.scope_ref, "scope_ref"), kind = row.kind, canonical = row.canonical_id;
    if (seen.has(mapping_id)) fail("corpus-rows-duplicate", `the mapping_id ${mapping_id}`);
    seen.add(mapping_id);
    if (typeof kind !== "string" || !(KINDS as readonly string[]).includes(kind)) fail("corpus-rows-mapping-kind", `${String(row.kind)} is not a mapping kind`);
    only([kind === "unlinked" ? canonical === null : isId(canonical)], `${mapping_id} needs ${kind === "unlinked" ? "no" : "one"} canonical_id`, "corpus-rows-mapping-target");
    if (canonical !== null && !inScope(entities, scope, canonical as string)) fail("corpus-rows-mapping-target", `${String(canonical)} joins no entity of scope ${scope}`);
    witnessOf(witnesses, row.fragment_id, "mapping");
    return { mapping_id, scope_ref: scope, producer_entity_id: text(row.producer_entity_id, "producer_entity_id"), kind, canonical_id: (canonical ?? null) as string | null,
      surface: text(row.surface, "surface"), mapping_version: text(row.mapping_version, "mapping_version"), fragment_id: String(row.fragment_id) };
  });
  return sortedRows(projected, (row) => canonicalBytes([row.mapping_id]));
}
export function projectMentions(rows: readonly ProducerMention[], witnesses: readonly Witness[], entities: EntityTable): Record<string, unknown>[] {
  const seen = new Set<string>(), projected = rows.map((row) => {
    const mention_id = text(row.mention_id, "mention_id"), scope = text(row.scope_ref, "scope_ref"), status = row.status, candidates = row.candidates;
    if (seen.has(mention_id)) fail("corpus-rows-duplicate", `the mention_id ${mention_id}`);
    seen.add(mention_id);
    only([typeof status === "string" && (STATUSES as readonly string[]).includes(status) ? status : null], `the status of ${mention_id}`, "corpus-rows-mention-status");
    only([Array.isArray(candidates) && candidates.length > 0 && candidates.every(isId) ? candidates : null], `the candidate set of ${mention_id}`);
    const candidate_ids = [...new Set(candidates as string[])].sort(byBytes);
    const counted = status === "resolved" ? candidate_ids.length === 1 : status === "ambiguous" ? candidate_ids.length > 1 : true;
    only([counted ? status : null], `the candidate count of a ${status} mention`, "corpus-rows-mention-status");
    for (const candidate of candidate_ids) if (!inScope(entities, scope, candidate)) fail("corpus-rows-mention-candidate", `${candidate} joins no entity of scope ${scope}`);
    witnessOf(witnesses, row.fragment_id, "mention");
    return { mention_id, scope_ref: scope, evidence_id: row.evidence_id, candidate_ids, status, fragment_id: row.fragment_id };
  });
  return sortedRows(projected, (row) => canonicalBytes([row.mention_id]));
}
/** The scoped entities a producer declares: every target and candidate joins one of these. */
export const entityTable = (rows: readonly ProducerEntity[], scopes: ReadonlySet<string>): EntityTable => {
  const seen = new Map<string, EntityTable[number] & { display_name: string }>();
  for (const row of rows) {
    const scope_ref = text(row.scope_ref, "scope_ref"), entity_id = text(row.entity_id, "entity_id"), key = canonicalBytes([scope_ref, entity_id]);
    if (!scopes.has(scope_ref)) fail("corpus-rows-missing-source", `entity ${entity_id} joins no admitted scope`);
    only([seen.has(key) ? null : row], `the entity ${scope_ref}:${entity_id}`, "corpus-rows-duplicate");
    seen.set(key, { scope_ref, entity_id, display_name: text(row.display_name, "display_name") });
  }
  return sortedRows([...seen.values()], (row) => canonicalBytes([row.scope_ref, row.entity_id]));
};
export const emptyTables = (): SourceRowTables => ({ sources: [], renditions: [], entities: [], entity_mappings: [], mentions: [], witnesses: [], visible: [] });
export const scopeRefsOf = (plan: SourceRowsPlan): Set<string> => new Set((plan.sources ?? []).map((s) => scopeOf(text(s.source_ref, "source_ref"))));
/** The whole group: two tables per admitted source, a witness per frozen fragment, and the joins that bind them. */
export function sourceRowTables(plan: SourceRowsPlan, fragments: readonly VersionedFragment[] = [], inputs: ProjectionInputs = {}): SourceRowProjection {
  const scopes = scopeRefsOf(plan), witnesses = fragments.map(checkFragment);
  for (const witness of witnesses) if (!scopes.has(witness.scope_ref)) fail("corpus-rows-missing-source", "a fragment covers a scope the plan does not admit");
  const entities = entityTable(inputs.entities ?? [], scopes);
  return { fragments, all: () => ({ ...emptyTables(), ...projectSources(plan), entities, visible: entities,
    entity_mappings: projectMappings(inputs.mappings ?? [], witnesses, entities), mentions: projectMentions(inputs.mentions ?? [], witnesses, entities), witnesses }) };
}
