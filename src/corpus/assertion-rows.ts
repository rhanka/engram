// Corpus assertion rows: supports, ordered evidence and their joins (plan/11 P10). No identity comes from a name.
import { createHash } from "node:crypto";
import { CITATIONS_SIDECAR_SCHEMA, citationKey, citationSignatureFromProjection } from "../citations.js";
import { canonicalBytes } from "../ontology-guardian/canonical.js";
import type { OntologyCitation } from "../types.js";
import type { VersionedFragment } from "./fragment-input.js";
import { assertionPreimage, digestFor, evidencePreimage, factPreimage, slotKeyFor, type ScoreOrigin } from "./identity.js";
import { exactByteSpan, unanchoredEvidencePreimage } from "./spans.js";
export class AssertionRowError extends Error { constructor(readonly code: string, detail: string) { super(`${detail} [${code}]`); this.name = "AssertionRowError"; } }
const refuse = (code: string, detail: string): never => { throw new AssertionRowError(`corpus-assertion-${code}`, detail); };
export type TypedObject = { kind: "entity"; id: string } | { kind: "literal"; bytes: string; datatype: string | null; unit: string | null; language: string | null };
/** A revision-bound origin (memory record, Live relation, typed occurrence, v2 edge key): kept, never hashed into the assertion. */
export interface OriginRef { kind: string; id: string; [member: string]: unknown }
/** One exact UTF-8 span when start and end are given, otherwise one locator-only evidence. */
export interface SpanEvidence { source_ref: string; role: string; conversion?: unknown; start?: number; end?: number; slice_sha256?: string; locator?: unknown; citation?: string | null; grounding_score?: number | null }
/** An entity citation (inline, or past K in the full sidecar) that this support attests as its own evidence. */
export interface CitedEvidence { cite: { entity_id: string; key: string }; role: string; grounding_score?: number | null }
export type EvidenceInput = SpanEvidence | CitedEvidence;
/** A legacy undirected edge: its preserved _src/_tgt orient it only when both match the unordered endpoints. */
export interface LegacyEndpoints { source: string; target: string; _src?: string; _tgt?: string }
export interface SupportInput {
  fragment_id: string; source_ref: string; occurrence: string; predicate: string; subject_id?: string; object?: TypedObject; legacy?: LegacyEndpoints;
  qualifiers?: Record<string, unknown[]>; edge_key?: string | null; origin_refs?: OriginRef[]; evidence: EvidenceInput[];
  basis_label: string | null; raw_score: number | null; score_origin: ScoreOrigin; review_status: string;
}
export interface SourceInput { source_ref: string; path?: string; raw_sha256: string; source_version: string; bytes: Buffer; renditions?: { conversion: unknown; bytes: Buffer }[] }
export interface AssertionContext { scope_ref: string; single_valued: string[]; sources: SourceInput[]; fragments: Pick<VersionedFragment, "fragment_id" | "producer" | "derivation_version">[];
  inline_citations?: Record<string, OntologyCitation[]>; sidecar?: unknown }
export interface SourceGap { status: "source-gap"; reason: string; source_ref: string; occurrence: string }
export type Row = Record<string, unknown>;
export interface AssertionLink { assertion_id: string; evidence_id: string; ordinal: number }
export interface AssertionTables { assertions: Row[]; evidence: Row[]; assertion_evidence: AssertionLink[]; gaps: SourceGap[] }
const sha = (bytes: Uint8Array) => `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
const text = (v: unknown): v is string => typeof v === "string" && v.length > 0;
const score = (v: unknown) => v === null || (typeof v === "number" && Number.isFinite(v));
const own = <T>(r: Record<string, T>, key: string): T | undefined => Object.hasOwn(r, key) ? r[key] : undefined;
const LOCATOR = ["page", "section", "paragraph_id", "figure_id", "bbox", "quoteSpan"] as const;
const ORIGINS = new Set<unknown>(["producer", "default", "aggregate", "unknown"]);
const typed = (o: TypedObject) => o.kind === "entity" ? ["entity", o.id] : ["literal", ["base64url", o.bytes], o.datatype, o.unit, o.language];
const goodObject = (o: TypedObject | undefined) => o?.kind === "entity" ? text(o.id) : o?.kind === "literal" && /^[A-Za-z0-9_-]*$/.test(o.bytes);
function orient(s: SupportInput): [string | undefined, TypedObject | undefined] | null {
  if (s.legacy === undefined) return [s.subject_id, s.object];
  if (s.subject_id !== undefined || s.object !== undefined) refuse("bad-support", `support ${s.occurrence} is both directed and legacy`);
  const { source, target, _src, _tgt } = s.legacy;
  const matches = (_src === source && _tgt === target) || (_src === target && _tgt === source);
  return matches && text(_src) && text(_tgt) ? [_src, { kind: "entity", id: _tgt }] : null;
}
/** First sight stores the row; a replay must be byte-identical, so a primary key never carries two contents. */
function put(seen: Map<string, string>, id: string, value: unknown): boolean {
  const bytes = canonicalBytes(value), known = seen.get(id);
  if (known !== undefined && known !== bytes) refuse("duplicate-key", `${id} is projected with different content`);
  seen.set(id, bytes); return known === undefined;
}
/** Entity citations: the inline K-bounded set, or the full sidecar once its signature matches that inline set. */
function citationLookup(context: AssertionContext): (entity: string) => OntologyCitation[] {
  const inline = Object.fromEntries(Object.entries(context.inline_citations ?? {}).filter(([, list]) => list.length > 0));
  if (context.sidecar === undefined) return (id) => own(inline, id) ?? [];
  const store = context.sidecar as { schema?: unknown; graph_signature?: unknown; nodes?: Record<string, { citations?: OntologyCitation[] }> } | null;
  const nodes = store?.nodes;
  if (store?.schema !== CITATIONS_SIDECAR_SCHEMA || typeof nodes !== "object" || nodes === null || store.graph_signature !== citationSignatureFromProjection(inline))
    refuse("sidecar-mismatch", "the citation sidecar does not carry the signature of the inline citations");
  return (id) => {
    const list: unknown = own(nodes!, id)?.citations;
    if (list !== undefined && list !== null && !Array.isArray(list)) refuse("sidecar-mismatch", `the sidecar citations of ${id} are not a list`);
    return (list as OntologyCitation[] | null | undefined) ?? own(inline, id) ?? [];
  };
}
export function projectAssertionRows(supports: Iterable<SupportInput>, context: AssertionContext): AssertionTables {
  const sources = new Map(context.sources.map((s) => [s.source_ref, s]));
  for (const s of sources.values()) if (sha(s.bytes) !== s.raw_sha256) refuse("digest-mismatch", `${s.source_ref} bytes do not hash to its raw_sha256`);
  const fragments = new Map(context.fragments.map((f) => [f.fragment_id, f])), citationsOf = citationLookup(context);
  const out: AssertionTables = { assertions: [], evidence: [], assertion_evidence: [], gaps: [] };
  const seenAssertions = new Map<string, string>(), seenEvidence = new Map<string, string>();
  const sourceOf = (ref: string, what: string) => sources.get(ref) ?? refuse("missing-fk", `${what} names ${ref}, which is not a planned source`);
  function resolve(e: EvidenceInput): SpanEvidence | null {
    if (!("cite" in e)) return e;
    if (!text(e.cite?.entity_id) || !text(e.cite.key)) refuse("bad-evidence", "a cited evidence names an entity and a citation key");
    const hits = citationsOf(e.cite.entity_id).filter((c) => citationKey(c) === e.cite.key);
    if (hits.length !== 1) return null;
    const c = hits[0]!, src = context.sources.find((s) => s.path !== undefined && s.path === c.source_file)
      ?? refuse("missing-fk", `citation source ${c.source_file} is not a planned source path`);
    return { source_ref: src.source_ref, role: e.role, locator: Object.fromEntries(LOCATOR.flatMap((k) => c[k] === undefined ? [] : [[k, c[k]]])),
      citation: c.quote ?? null, grounding_score: e.grounding_score ?? null };
  }
  function evidenceRow(e: SpanEvidence): Row {
    const src = sourceOf(e.source_ref, "evidence"), conversion = e.conversion ?? null;
    const bytes = conversion === null ? src.bytes : src.renditions?.find((r) => canonicalBytes(r.conversion) === canonicalBytes(conversion))?.bytes
      ?? refuse("missing-fk", `${src.source_ref} has no rendition for the declared conversion`);
    if (!text(e.role) || !score(e.grounding_score ?? null)) refuse("bad-evidence", "evidence needs a role and a finite or null grounding score");
    const text_sha256 = sha(bytes), rendition_id = digestFor("engram-corpus/rendition/v1", [src.source_ref, text_sha256, conversion]);
    const exact = e.start !== undefined || e.end !== undefined, span = exact ? exactByteSpan(bytes, e.start as number, e.end as number) : null;
    if (span && e.slice_sha256 !== undefined && e.slice_sha256 !== span.sliceSha256) refuse("digest-mismatch", `declared slice digest of ${src.source_ref} differs`);
    const start = span ? String(span.startUtf8) : null, end = span ? String(span.endUtf8) : null, locator = e.locator ?? null, citation = e.citation ?? null;
    const evidence_id = digestFor("engram-corpus/evidence/v1", span ? evidencePreimage(src.source_ref, src.raw_sha256, text_sha256, conversion, start!, end!, e.role)
      : unanchoredEvidencePreimage(src.source_ref, src.raw_sha256, text_sha256, conversion, locator, e.role, citation as string));
    return { evidence_id, source_ref: src.source_ref, rendition_id, source_sha256: src.raw_sha256, text_sha256, role: e.role, start, end,
      slice_sha256: span?.sliceSha256 ?? null, locator, citation, grounding_score: e.grounding_score ?? null };
  }
  for (const s of supports) {
    const fragment = fragments.get(s.fragment_id) ?? refuse("missing-fk", `support names fragment ${s.fragment_id}, which is not admitted`);
    const src = sourceOf(s.source_ref, "support");
    if (!text(s.occurrence) || !text(s.predicate) || !text(s.review_status) || !ORIGINS.has(s.score_origin) || !score(s.raw_score)
      || (s.basis_label !== null && typeof s.basis_label !== "string")) refuse("bad-support", `support ${s.occurrence} is malformed`);
    const origin_refs = s.origin_refs ?? [];
    if (!origin_refs.every((r) => text(r?.kind) && text(r?.id))) refuse("bad-origin-ref", "an origin ref needs a kind and an ID");
    const ends = orient(s);
    if (ends === null) { out.gaps.push({ status: "source-gap", reason: "unresolved-orientation", source_ref: s.source_ref, occurrence: s.occurrence }); continue; }
    if (!text(ends[0]) || !goodObject(ends[1])) refuse("bad-support", `support ${s.occurrence} has no typed endpoints`);
    const subject_id = ends[0] as string, object = ends[1] as TypedObject;
    if (!s.evidence.length) refuse("bad-support", `support ${s.occurrence} has no primary evidence`);
    const resolved = s.evidence.map(resolve);
    if (resolved.includes(null)) { out.gaps.push({ status: "source-gap", reason: "missing-citation-tail", source_ref: s.source_ref, occurrence: s.occurrence }); continue; }
    const evidence = (resolved as SpanEvidence[]).map(evidenceRow);
    const qualifiers = Object.keys(s.qualifiers ?? {}).sort().map((name) => [name, s.qualifiers![name]]);
    const fact_key = digestFor("engram-corpus/fact/v1", factPreimage(context.scope_ref, subject_id, s.predicate, typed(object), qualifiers));
    const evidence_version = evidence[0]!.evidence_id as string;
    const assertion_id = digestFor("engram-corpus/assertion/v1", assertionPreimage(fact_key, s.source_ref, evidence_version, fragment.producer, fragment.derivation_version, s.occurrence));
    const literal = object.kind === "literal" ? object : null;
    const row: Row = { assertion_id, fact_key, slot_key: slotKeyFor(s.predicate, context.single_valued, context.scope_ref, subject_id, qualifiers),
      scope_ref: context.scope_ref, subject_id, predicate: s.predicate, direction: "forward", object_kind: object.kind,
      object_entity_id: object.kind === "entity" ? object.id : null, literal_bytes: literal?.bytes ?? null, literal_datatype: literal?.datatype ?? null,
      literal_unit: literal?.unit ?? null, literal_language: literal?.language ?? null, qualifiers, edge_key: s.edge_key ?? null, origin_refs,
      source_ref: s.source_ref, evidence_version, occurrence: s.occurrence, fragment_id: fragment.fragment_id, validity_kind: "source_revision",
      source_version: src.source_version, valid_from_ms: null, valid_to_ms: null, basis_label: s.basis_label, raw_score: s.raw_score,
      score_origin: s.score_origin, calibration: "none", review_status: s.review_status };
    const ids = evidence.map((e) => e.evidence_id as string);
    if (put(seenAssertions, assertion_id, [row, ids])) {
      out.assertions.push(row);
      ids.forEach((evidence_id, ordinal) => out.assertion_evidence.push({ assertion_id, evidence_id, ordinal }));
    }
    for (const e of evidence) if (put(seenEvidence, e.evidence_id as string, e)) out.evidence.push(e);
  }
  return out;
}
