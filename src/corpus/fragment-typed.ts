// P08b typed admission: proxy-free ownership, strict text errors and citation checks.
import { types } from "node:util";
import { deepFreeze } from "../bpmn-profile/freeze.js";
import { canonicalBytes } from "../ontology-guardian/canonical.js";
import { parseStrictJson, StrictJsonError } from "./identity.js";
export type Refuse = (code: string, detail: string) => never;
const record = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !types.isProxy(v) && !Array.isArray(v);
const select = <T extends object>(v: T, keys: readonly (keyof T)[]) => Object.fromEntries(keys.flatMap((k) => Object.hasOwn(v, k) && v[k] !== undefined ? [[k, v[k]]] : []));
const wellFormed = (value: string) => !/[\uD800-\uDFFF]/u.test(value);
export function checkSourceRef(ref: unknown, refuse: Refuse): void { if (typeof ref !== "string" || !ref || !wellFormed(ref)) refuse("bad-range", "expected a well-formed source reference"); }
const codes = { fragment_id: "bad-id", origin: "bad-origin", mode: "bad-mode", producer: "bad-producer", derivation_version: "bad-derivation",
  pins: "bad-pin", input_digest: "bad-digest", fragment_digest: "bad-digest", payload: "bad-payload", diagnostics: "bad-payload", covered_ranges: "bad-range" } as const;
const snapshotFields = { fragment_id: "fragment_id", origin: "origin", mode: "mode", producer: "producer", derivation_version: "derivation_version",
  pins: "pins", diagnostics: "diagnostics", extraction: "payload", coveredRanges: "covered_ranges", sourceBytes: "sourceBytes" } as const;
function noProxy(v: unknown, code: string, refuse: Refuse, depth: number, seen = new Set<object>()): void {
  if (types.isProxy(v)) refuse(code, "proxy values are not allowed");
  if (typeof v !== "object" || v === null) return;
  if (depth > 128 || seen.has(v)) refuse(code, depth > 128 ? "too-deep" : "cyclic object");
  const arr = Array.isArray(v);
  if (!arr && ![null, Object.prototype].includes(Object.getPrototypeOf(v))) refuse(code, "expected a plain object or array");
  seen.add(v);
  for (const k of Reflect.ownKeys(v)) {
    if (typeof k !== "string") refuse(code, "symbol keys are not allowed");
    if (arr && k === "length") continue;
    const d = Object.getOwnPropertyDescriptor(v, k)!;
    if (!d.enumerable || !("value" in d)) refuse(code, "expected an enumerable data property");
    noProxy(d.value, code, refuse, depth + 1, seen); }
  seen.delete(v); }
function canonical(value: unknown, code: string, refuse: Refuse, depth = 2): string { noProxy(value, code, refuse, depth);
  try { return canonicalBytes(value); } catch (error) { return refuse(code, String(error)); } }
// Only P05 decides acceptance. Scan tokens up to its error to identify the root value.
function textCode(text: string, position: number): string {
  const tokens = /"(?:[^"\\]|\\[\s\S])*(?:"|(\\?$))|true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|[^ \t\r\n]/g;
  tokens.lastIndex = /^[ \t\r\n]*\{/.exec(text)?.[0].length ?? text.length;
  let depth = 0, key: string | undefined, code = "bad-payload", awaiting = false;
  for (const { 0: token, 1: unclosed, index } of text.matchAll(tokens)) {
    if (index === undefined || index >= position) break;
    if (depth === 0 && key === undefined) { if (token.startsWith('"')) key = token; continue; }
    if (depth === 0 && token === ":") {
      const decoded = (key === undefined ? "" : JSON.parse(key)) as keyof typeof codes;
      if (!Object.hasOwn(codes, decoded)) break;
      code = codes[decoded]; awaiting = true; continue; }
    awaiting = false;
    if (token === "{" || token === "[") { depth++; continue; }
    if (token === "}" || token === "]") depth--;
    if (depth === 0 && unclosed === undefined && index + token.length <= position) { key = undefined; code = "bad-payload"; } }
  return awaiting && (position >= text.length || text[position] === "," || text[position] === "}") ? "bad-payload" : code; }
function strict(text: string, refuse: Refuse, code?: string): unknown {
  try { return parseStrictJson(text); } catch (error) { return refuse(code ?? (error instanceof StrictJsonError ? textCode(text, error.position) : "bad-payload"), String(error)); } }
function normalizeZero(v: unknown): void {
  if (Array.isArray(v)) { for (let i = 0; i < v.length; i++) Object.is(v[i], -0) ? (v[i] = 0) : normalizeZero(v[i]); return; }
  if (v === null || typeof v !== "object") return;
  for (const k of Object.keys(v)) { const child = Object.getOwnPropertyDescriptor(v, k)!.value;
    Object.is(child, -0) ? Object.defineProperty(v, k, { value: 0, enumerable: true, writable: true, configurable: true }) : normalizeZero(child); } }
function copySource(value: unknown, refuse: Refuse): Uint8Array {
  if (typeof value === "string" && wellFormed(value)) return Buffer.from(value);
  if (!types.isProxy(value) && types.isUint8Array(value) && Buffer.isBuffer(value)) try { return new Uint8Array(value); } catch { /* detached */ }
  return refuse("bad-bytes", "expected a Buffer or well-formed source string"); }
export function ownOptions(options: unknown, refuse: Refuse): Record<string, unknown> {
  if (!record(options)) refuse("bad-pin", "extraction options must be an object"); return strict(canonical(options, "bad-pin", refuse, 1), refuse, "bad-pin") as Record<string, unknown>; }
export function ownFragment<T>(input: unknown, refuse: Refuse, snapshot?: { bytes?: Uint8Array }, defaults?: Record<string, string>): T {
  const members: string[] = [];
  if (snapshot || typeof input !== "string") {
    if (!record(input) || ![null, Object.prototype].includes(Object.getPrototypeOf(input))) refuse("bad-payload", "fragment must be a JSON object");
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !Object.hasOwn(snapshot ? snapshotFields : codes, key)) refuse("bad-payload", "unexpected fragment field");
      const field = snapshot ? snapshotFields[key as keyof typeof snapshotFields] : key as keyof typeof codes;
      const d = Object.getOwnPropertyDescriptor(input, key)!, code = field === "sourceBytes" ? "bad-bytes" : codes[field];
      if (!d.enumerable || !("value" in d)) refuse(code, "expected an enumerable data property");
      if (field === "sourceBytes" && snapshot) snapshot.bytes = copySource(d.value, refuse);
      else members.push(`${JSON.stringify(field)}:${canonical(d.value, code, refuse)}`); } }
  const owned = strict(!snapshot && typeof input === "string" ? input : `{${members.join(",")}}`, refuse);
  if (!record(owned)) refuse("bad-payload", "fragment must be a JSON object");
  for (const key of Object.keys(owned)) if (!Object.hasOwn(codes, key)) refuse("bad-payload", "unexpected fragment field");
  if (Array.isArray(owned.covered_ranges)) owned.covered_ranges = owned.covered_ranges.map((r) => record(r) ? select(r, ["sourceRef", "startUtf8", "endUtf8"]) : r);
  normalizeZero(owned); return deepFreeze(defaults ? { ...defaults, ...owned } : owned) as unknown as T; }
const isString = (v: unknown) => typeof v === "string", isNumber = (v: unknown) => typeof v === "number";
const listOf = (v: unknown, check: (item: unknown) => boolean) => Array.isArray(v) && v.every(check), stringList = (v: unknown) => listOf(v, isString);
const page = (v: unknown) => isString(v) || isNumber(v), tuple = (n: number) => (v: unknown) => Array.isArray(v) && v.length === n && v.every(isNumber);
const shape = (req: string[], opt: string[], checks: Record<string, (v: unknown) => boolean> = {}) => (item: unknown) => record(item)
  && req.every((k) => isString(item[k])) && opt.every((k) => !Object.hasOwn(item, k) || isString(item[k]))
  && Object.entries(checks).every(([k, check]) => !Object.hasOwn(item, k) || check(item[k]));
const backed = { confidence: isNumber, provenance_handle: isString }, linked = { ...backed, evidence_refs: stringList, confidence_handle: isString };
const locator = ["source_url", "section", "paragraph_id", "figure_id", "quote"], bbox = tuple(4);
const citation = shape(["source_file"], [...locator, "rawRef", "docSha", "sourceUrl", "excerpt", "source_location"], {
  page, bbox, region: bbox, quoteSpan: tuple(2), confidence: (v) => v === "INFERRED" || v === "EXTRACTED",
  modality: (v) => isString(v) && ["markdown", "pdf", "docx", "pptx", "xlsx", "image", "plain-text", "csv", "web"].includes(v) });
const citationList = (v: unknown) => listOf(v, citation);
const observation = shape(["source_file"], ["source_location", "confidence", "derivation_method"], {
  confidence_score: isNumber, t: isNumber, t_end: isNumber, evidence_refs: stringList, citations: citationList });
const nativeRecords = {
  canonical_entities: shape(["id", "label"], ["type", "status", "review_status"], { ...linked, aliases: stringList, registry_refs: stringList }),
  mentions: shape(["id", "label"], ["canonical_id", "node_id"], linked),
  occurrences: shape(["id"], ["type", "summary"], { ...linked, linked_entity_ids: stringList, source_refs: stringList }),
  evidence: shape(["id"], ["source_file", ...locator], { ...backed, page, bbox, citations: citationList }),
  mappings: shape(["id", "source_id", "target_id"], ["mapping_type", "review_status", "derivation_method"], { ...linked, assertion_basis: (v) => isString(v) || stringList(v) }),
  swift_extensions: shape(["nid", "label"], []) };
export function checkNativeRecords(nodes: readonly unknown[], edges: readonly unknown[], extensions: Record<string, unknown>, refuse: Refuse): void {
  if (!nodes.every((n) => record(n) && (!Object.hasOwn(n, "citations") || citationList(n.citations)))) refuse("bad-payload", "invalid node citations");
  if (!edges.every((e) => record(e) && (!Object.hasOwn(e, "citations") || citationList(e.citations))
    && (!Object.hasOwn(e, "evidence_observations") || listOf(e.evidence_observations, observation)))) refuse("bad-payload", "invalid edge citations");
  for (const [key, check] of Object.entries(nativeRecords)) if (Object.hasOwn(extensions, key) && !listOf(extensions[key], check)) refuse("bad-payload", `invalid ${key} collection`); }
