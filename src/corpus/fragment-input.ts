// P08 admission and the adopted PD-08 producer pins.
import { isUtf8 } from "node:buffer";
import { createHash } from "node:crypto";
import { deepFreeze } from "../bpmn-profile/freeze.js";
import type { ExtractionResult } from "../extract.js";
import { validateHyperedge } from "../hyperedges.js";
import { canonicalBytes } from "../ontology-guardian/canonical.js";
import type { Extraction, GraphEdge, GraphNode, Hyperedge } from "../types.js";
import { REQUIRED_EDGE_FIELDS, REQUIRED_NODE_FIELDS, REQUIRED_PROVENANCE_FIELDS, VALID_CONFIDENCES, VALID_FILE_TYPES, validateExtraction } from "../validate.js";
import { digestFor, parseStrictJson } from "./identity.js";
import type { AdmittedCommittedPlan, CommittedPlanPins } from "./sources.js";
export const PRODUCER = "@sentropic/engram", DERIVATION = "engram-corpus-derivation/v1";
export class FragmentInputError extends Error { constructor(readonly code: string, detail: string) { super(`${detail} [${code}]`); this.name = "FragmentInputError"; } }
function refuse(code: string, detail: string): never { throw new FragmentInputError(`corpus-fragment-${code}`, detail); }
const hash = (data: string | Uint8Array) => `sha256:${createHash("sha256").update(data).digest("hex")}`;
const isDigest = (v: unknown) => typeof v === "string" && /^sha256:[0-9a-f]{64}$/.test(v) && v.length === 71;
const record = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const listOf = (v: unknown, check: (item: unknown) => boolean) => Array.isArray(v) && v.every(check);
const strings = (v: Record<string, unknown>, keys: readonly string[]) => keys.every((key) => typeof v[key] === "string");
const exact = (v: object, keys: readonly string[]) => Object.keys(v).length === keys.length && keys.every((k) => Object.hasOwn(v, k));
const select = <T extends object>(v: T, keys: readonly (keyof T)[]) => Object.fromEntries(keys.flatMap((k) => Object.hasOwn(v, k) && v[k] !== undefined ? [[k, v[k]]] : []));
function copy(value: unknown, code: string, text = false): unknown {
  try { return parseStrictJson(text ? value as string : canonicalBytes(value)); } catch (error) { return refuse(code, String(error)); } }
const profileFor = (config_digest: string) => digestFor("engram-corpus/extraction-profile/v1", { config_digest });
const planFields = ["extractor", "grammar", "profile"] as const, pinFields = [...planFields, "config", "model", "prompt"] as const;
function checkPlanPins(pins: CommittedPlanPins, plan: CommittedPlanPins): void { for (const field of planFields) if (pins[field] !== plan[field]) refuse("bad-pin", `${field} differs from the committed plan`); }
export function configurationPins(options: Record<string, unknown>): Pick<FragmentPins, "config" | "profile"> {
  if (!record(options)) refuse("bad-pin", "extraction options must be an object");
  const config = hash(canonicalBytes(copy(options, "bad-pin"))); return { config, profile: profileFor(config) }; }
export function verifyProducerPins(plan: CommittedPlanPins, cli: Uint8Array, grammar: Uint8Array, options: Record<string, unknown>) {
  const pins = { extractor: hash(cli), grammar: hash(grammar), ...configurationPins(options) }; checkPlanPins(pins, plan); return pins; }
export type FragmentMode = "ast" | "semantic";
export interface FragmentPins extends CommittedPlanPins { model: string | null; prompt: string | null; config: string; }
export interface FragmentCoveredRange { sourceRef: string; startUtf8: number; endUtf8: number; }
export interface FragmentPayload { nodes: GraphNode[]; edges: GraphEdge[]; hyperedges?: Hyperedge[]; extensions?: Record<string, unknown>; }
export interface FragmentDiagnostic { filePath: string; error: string; }
export interface VersionedFragment { /** An ID names a bounded extraction and an origin names a byte set. */ fragment_id: string; origin: string; mode: FragmentMode; producer: string; derivation_version: string; pins: FragmentPins;
  input_digest: string; fragment_digest: string; payload: FragmentPayload; diagnostics: FragmentDiagnostic[]; covered_ranges: FragmentCoveredRange[]; }
export interface SnapshotInput { fragment_id: string; origin: string; mode: FragmentMode; sourceBytes: Buffer | string; extraction: FragmentPayload;
  diagnostics: FragmentDiagnostic[]; coveredRanges: FragmentCoveredRange[]; pins: FragmentPins; producer?: string; derivation_version?: string; }
export type FragmentSources = Pick<AdmittedCommittedPlan, "sources" | "inputs" | "producerPins">;
export type CatalogueEntry = Pick<VersionedFragment, "fragment_id" | "origin" | "fragment_digest" | "covered_ranges"> & { payload_digest: string };
const provenanceFields = [...REQUIRED_PROVENANCE_FIELDS, "input_digest", "partial", "ttl"] as const;
const semanticFields = ["canonical_entities", "mentions", "occurrences", "evidence", "mappings"] as const;
const extensionFields = { canonical_entities: ["id", "label"], mentions: ["id", "label"], occurrences: ["id"], evidence: ["id"],
  mappings: ["id", "source_id", "target_id"], swift_extensions: ["nid", "label"] } as const;
export function semanticPayload({ nodes, edges, hyperedges, provenance, ...extraction }: Extraction): FragmentPayload {
  const extensions = { ...select(extraction, semanticFields), ...(provenance === undefined ? {} : { provenance: select(provenance, provenanceFields) }) };
  return { nodes, edges, ...(hyperedges === undefined ? {} : { hyperedges }), ...(Object.keys(extensions).length ? { extensions } : {}) };
}
export function astPayload({ nodes, edges, error, swift_extensions }: ExtractionResult, filePath: string): Pick<SnapshotInput, "extraction" | "diagnostics"> {
  return { extraction: { nodes, edges, ...(swift_extensions === undefined ? {} : { extensions: { swift_extensions } }) }, diagnostics: error === undefined ? [] : [{ filePath, error }] }; }
const codes = { fragment_id: "bad-id", origin: "bad-origin", mode: "bad-mode", producer: "bad-producer", derivation_version: "bad-derivation",
  pins: "bad-pin", input_digest: "bad-digest", fragment_digest: "bad-digest", payload: "bad-payload", diagnostics: "bad-payload", covered_ranges: "bad-range" } as const;
function own(candidate: unknown): VersionedFragment {
  const input = typeof candidate === "string" ? copy(candidate, "bad-payload", true) : candidate;
  if (!record(input) || ![null, Object.prototype].includes(Object.getPrototypeOf(input))) return refuse("bad-payload", "fragment must be a JSON object");
  return deepFreeze(Object.fromEntries(Reflect.ownKeys(input).map((key) => {
    if (typeof key !== "string" || !Object.hasOwn(codes, key)) refuse("bad-payload", "unexpected fragment field");
    const code = codes[key as keyof typeof codes], d = Object.getOwnPropertyDescriptor(input, key)!;
    if (!d.enumerable || !("value" in d)) refuse(code, "expected an enumerable data property");
    const value = copy(d.value, code);
    return [key, key === "covered_ranges" && Array.isArray(value) ? value.map((r) => record(r) ? select(r, ["sourceRef", "startUtf8", "endUtf8"]) : r) : value];
  }))) as unknown as VersionedFragment; }
function schema(f: VersionedFragment, plan?: CommittedPlanPins): void { const { pins, payload, diagnostics, covered_ranges } = f;
  if (f.mode !== "ast" && f.mode !== "semantic") refuse("bad-mode", "expected ast or semantic");
  if (f.producer !== PRODUCER) refuse("bad-producer", `expected ${PRODUCER}`); if (f.derivation_version !== DERIVATION) refuse("bad-derivation", `expected ${DERIVATION}`);
  if (!record(pins) || !exact(pins, pinFields) || !pinFields.every((k) => isDigest(pins[k]) || ((k === "model" || k === "prompt") && pins[k] === null))) refuse("bad-pin", "invalid fragment pins");
  if (plan) checkPlanPins(pins, plan);
  if (!isDigest(f.input_digest) || !isDigest(f.fragment_digest)) refuse("bad-digest", "expected both SHA-256 claims");
  if (!record(payload) || Object.keys(payload).some((k) => !["nodes", "edges", "hyperedges", "extensions"].includes(k))
    || !listOf(payload.nodes, (n) => record(n) && strings(n, REQUIRED_NODE_FIELDS) && (VALID_FILE_TYPES.has(n.file_type as string) || n.file_type === "doc_ref"))
    || !listOf(payload.edges, (e) => record(e) && strings(e, REQUIRED_EDGE_FIELDS) && VALID_CONFIDENCES.has(e.confidence as string))
    || (payload.hyperedges !== undefined && !listOf(payload.hyperedges, record)) || (payload.extensions !== undefined && !record(payload.extensions))
    || !listOf(diagnostics, (d) => record(d) && exact(d, ["filePath", "error"]) && strings(d, ["filePath", "error"]))) refuse("bad-payload", "invalid payload or diagnostics");
  if (!Array.isArray(covered_ranges) || !covered_ranges.every((r) => record(r) && typeof r.sourceRef === "string" && r.sourceRef.length)) refuse("bad-range", "invalid coverage references");
  if (typeof f.fragment_id !== "string" || !f.fragment_id) refuse("bad-id", "fragment ID must be nonempty"); if (typeof f.origin !== "string" || !f.origin) refuse("bad-origin", "origin must be nonempty");
}
function ranges(f: VersionedFragment, limit: number, ref?: string): void { if (f.covered_ranges.some(({ sourceRef, startUtf8, endUtf8 }) => (ref !== undefined && sourceRef !== ref)
    || !Number.isSafeInteger(startUtf8) || !Number.isSafeInteger(endUtf8) || startUtf8 < 0 || startUtf8 > endUtf8 || endUtf8 > limit)) refuse("bad-range", "range is outside the joined source"); }
const stringList = (value: unknown) => listOf(value, (item) => typeof item === "string");
function mappingOptions({ mapping_type, review_status, derivation_method, confidence_handle, provenance_handle, confidence, assertion_basis, evidence_refs }: Record<string, unknown>): boolean {
  return [mapping_type, review_status, derivation_method, confidence_handle, provenance_handle].every((v) => v === undefined || typeof v === "string")
    && (confidence === undefined || typeof confidence === "number") && (evidence_refs === undefined || stringList(evidence_refs))
    && (assertion_basis === undefined || typeof assertion_basis === "string" || stringList(assertion_basis)); }
function nativeContent({ mode, payload: { nodes, edges, hyperedges, extensions = {} } }: VersionedFragment): void {
  if (hyperedges && !hyperedges.every(validateHyperedge)) refuse("bad-payload", "invalid hyperedge");
  for (const [key, fields] of Object.entries(extensionFields)) if (Object.hasOwn(extensions, key) && !listOf(extensions[key], (item) => record(item) && strings(item, fields) && (key !== "mappings" || mappingOptions(item)))) refuse("bad-payload", `invalid ${key} collection`);
  if (mode !== "semantic") return;
  const { provenance } = extensions;
  if (provenance !== undefined && (!record(provenance) || Object.keys(provenance).some((key) => !(provenanceFields as readonly string[]).includes(key))
    || (provenance.input_digest !== undefined && typeof provenance.input_digest !== "string") || (provenance.partial !== undefined && typeof provenance.partial !== "boolean"))) refuse("bad-payload", "invalid provenance");
  const errors = validateExtraction({ nodes, edges, hyperedges, provenance, ...select(extensions, semanticFields) }); if (errors.length) refuse("bad-payload", errors.join("; ")); }
export const payloadDigest = (payload: FragmentPayload) => digestFor("engram-corpus/fragment-payload/v1", payload);
function fragmentDigest({ fragment_id, origin, mode, producer, derivation_version, pins, input_digest, payload, diagnostics, covered_ranges }: VersionedFragment): string {
  if (pins.profile !== profileFor(pins.config)) refuse("bad-pin", "profile does not bind the configuration pin");
  return digestFor("engram-corpus/fragment/v1", [fragment_id, origin, mode, producer, derivation_version, pins, input_digest, payload, diagnostics, covered_ranges]); }
export function snapshotFragment(input: SnapshotInput): VersionedFragment {
  const { sourceBytes, extraction: payload, coveredRanges: covered_ranges, producer = PRODUCER, derivation_version = DERIVATION, ...fields } = input;
  if (typeof sourceBytes === "string" && /[\uD800-\uDFFF]/u.test(sourceBytes)) refuse("bad-bytes", "source string is not well-formed Unicode");
  const bytes = typeof sourceBytes === "string" ? Buffer.from(sourceBytes) : sourceBytes; if (!Buffer.isBuffer(bytes) || !isUtf8(bytes)) refuse("bad-bytes", "source is not valid UTF-8");
  const input_digest = hash(bytes), owned = own({ ...fields, producer, derivation_version, input_digest, fragment_digest: input_digest, payload, covered_ranges });
  schema(owned); ranges(owned, bytes.byteLength); nativeContent(owned);
  return Object.freeze({ ...owned, fragment_digest: fragmentDigest(owned) }); }
export class FragmentCatalogue {
  readonly #fragments = new Map<string, { fragment: VersionedFragment; payload_digest: string }>(); readonly #origins = new Map<string, string>();
  readonly #sources = new Map<string, Readonly<{ bytes: Buffer; raw_sha256: string }>>(); readonly #pins: Readonly<CommittedPlanPins>;
  constructor(plan: FragmentSources) {
    this.#pins = Object.freeze({ ...plan.producerPins });
    const hashes = new Map(plan.inputs.map((i) => [i.source_ref, i.raw_sha256]));
    for (const { source_ref, bytes } of plan.sources) { const raw_sha256 = hashes.get(source_ref);
      if (raw_sha256 !== undefined && Buffer.isBuffer(bytes)) this.#sources.set(source_ref, Object.freeze({ bytes: Buffer.from(bytes), raw_sha256 })); }
  }
  admitFragment(candidate: unknown, sourceRef: string): { readonly status: "stored" | "replayed"; readonly fragment: Readonly<VersionedFragment> } {
    const fragment = own(candidate); schema(fragment, this.#pins);
    const source = this.#sources.get(sourceRef);
    if (!source || !isUtf8(source.bytes)) return refuse("bad-bytes", "joined source bytes are missing or invalid UTF-8");
    const { fragment_id, origin, input_digest, fragment_digest, payload } = fragment, actual = hash(source.bytes);
    if (actual !== source.raw_sha256 || actual !== input_digest) refuse("bad-digest", "input digest does not match the committed source");
    ranges(fragment, source.bytes.byteLength, sourceRef); nativeContent(fragment);
    const payload_digest = payloadDigest(payload);
    if (fragmentDigest(fragment) !== fragment_digest) refuse("bad-digest", "fragment digest does not match its fields");
    const known = this.#fragments.get(fragment_id);
    if (known?.fragment.fragment_digest === fragment_digest) return { status: "replayed", fragment: known.fragment };
    if (known || (this.#origins.get(origin) ?? input_digest) !== input_digest) refuse("origin-collision", `${fragment_id} or ${origin} binds different immutable content`);
    this.#fragments.set(fragment_id, { fragment, payload_digest }); this.#origins.set(origin, input_digest); return { status: "stored", fragment }; }
  record(candidate: unknown, sourceRef: string): "stored" | "replayed" { return this.admitFragment(candidate, sourceRef).status; }
  list(): VersionedFragment[] { return [...this.#fragments.keys()].sort().map((id) => this.#fragments.get(id)!.fragment); }
  entries(): CatalogueEntry[] { return this.list().map(({ fragment_id, origin, fragment_digest, covered_ranges }) => ({ fragment_id, origin, fragment_digest,
      covered_ranges, payload_digest: this.#fragments.get(fragment_id)!.payload_digest })); }
  digest(): string { return digestFor("engram-corpus/fragment-catalogue/v1", this.entries().map((e) => [e.fragment_id, e.fragment_digest, e.payload_digest, e.covered_ranges])); }
}
export async function* iterateFragments(catalogue: FragmentCatalogue, inputs: Iterable<readonly [sourceRef: string, candidate: unknown]>): AsyncIterable<VersionedFragment> {
  for (const [sourceRef, candidate] of inputs) catalogue.admitFragment(candidate, sourceRef);
  yield* catalogue.list(); }
