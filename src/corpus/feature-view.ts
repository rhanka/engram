// Corpus prefix-only feature view (plan/11 C06; GC:123, GC:391, GC:397).
// Admission truncates before the extractor runs, so each surface below is
// re-derived from the authorized prefix bytes and its own Git membership.
import { createHash } from "node:crypto";
import { configurationPins, snapshotFragment, type FragmentPins, type VersionedFragment } from "./fragment-input.js";
import { digestFor, evidencePreimage } from "./identity.js";
import { exactByteSpan, utf16RangeToUtf8 } from "./spans.js";
import { admitCommittedPlan, prefixAdmissionSnapshot, type AdmittedCommittedPlan, type AdmitCommittedPlanArgs } from "./sources.js";
import { Language as Grammar, Parser, type Node as SyntaxNode } from "web-tree-sitter"; import { pinnedTypescriptGrammar } from "./occurrences.js";
export class FeatureViewError extends Error {
  constructor(readonly code: string, readonly sources: string[], detail: string) { super(`${sources.join(",")}: ${detail} [${code}]`); this.name = "FeatureViewError"; }
}
const fail = (code: string, sources: string[], detail: string): never => { throw new FeatureViewError(code, sources, detail); };
const shaHex = (data: Buffer | string): string => createHash("sha256").update(data).digest("hex");
export interface AdmitFeatureViewArgs<T> extends Omit<AdmitCommittedPlanArgs<T>, "prefixes"> { prefixes: ReadonlyMap<string, number>; }
/** Admit a committed plan through authorized prefixes only; a planned source without one is withheld. */
export function admitFeatureView<T>(args: AdmitFeatureViewArgs<T>): T {
  const snapped = snapshotFeatureArgs(args);
  return admitCommittedPlan(snapped);
}
export interface FeatureRow { source_ref: string; uri: string; source_version: string; tree: string; blob: string; raw_sha256: string; path: string; byte_length: string; }
export interface FeatureAlias { source_ref: string; name: string; start: number; end: number; }
export interface FeaturePosting { token: string; source_ref: string; start: number; end: number; }
export interface FeatureExcerpt { source_ref: string; key: string; text: string; }
export interface FeatureEvidenceHandle { evidence_id: string; source_ref: string; source_sha256: string; slice_sha256: string; start: string; end: string; role: string; token: string; }
export interface FeatureSurfaces { rows: FeatureRow[]; aliases: FeatureAlias[]; postings: FeaturePosting[]; excerpts: FeatureExcerpt[]; fragments: VersionedFragment[]; evidenceHandles: FeatureEvidenceHandle[]; }
interface TokenHit { token: string; at: number; start: number; end: number; }
function tokenHits(text: string): TokenHit[] {
  const hits: TokenHit[] = []; let charPos = 0, bytePos = 0;
  for (const m of text.matchAll(/[A-Za-z_$][A-Za-z0-9_$]*/g)) {
    const at = m.index ?? charPos; bytePos += Buffer.byteLength(text.slice(charPos, at), "utf8");
    const width = Buffer.byteLength(m[0], "utf8");
    hits.push({ token: m[0], at, start: bytePos, end: bytePos + width });
    bytePos += width; charPos = at + m[0].length;
  }
  return hits;
}
const EXPORTED = /export\s+(?:async\s+)?(?:function|const|let|var|class)\s+([A-Za-z_$][A-Za-z0-9_$]*)/g;
/** Every surface below is a re-extraction of authorized prefixes; a full-source plan has no feature view. */
function requirePrefix(admitted: AdmittedCommittedPlan): AdmittedCommittedPlan { let snapshot: AdmittedCommittedPlan | undefined; try { snapshot = prefixAdmissionSnapshot(admitted); } catch { snapshot = undefined; } if (snapshot) return snapshot; let refs: string[] = []; try { const sources: unknown = (admitted as { sources?: unknown } | null | undefined)?.sources; if (Array.isArray(sources)) refs = sources.flatMap((s) => { const ref: unknown = s !== null && typeof s === "object" ? (s as { source_ref?: unknown }).source_ref : undefined; return typeof ref === "string" ? [ref] : []; }); } catch { refs = []; } return fail("corpus-feature-unrestricted", refs, "the feature view admits authorized prefixes only"); }
let syntaxParser: Promise<Parser> | undefined; const loadSyntaxParser = (): Promise<Parser> => syntaxParser ??= (async () => { await Parser.init(); const parser = new Parser(); parser.setLanguage(await Grammar.load(pinnedTypescriptGrammar(process.cwd()).bytes)); return parser; })(); async function syntaxCalls(bytes: Buffer, declared: readonly FeatureAlias[]): Promise<Array<{ caller: string; callee: string; start: number; end: number }>> { // Syntax only: a string naming a callee is not a call.
  let tree: ReturnType<Parser["parse"]> = null; const bodies: Array<{ name: string; start: number; end: number }> = [], calls: Array<{ name: string; start: number; end: number }> = []; const visit = (node: SyntaxNode): void => { if (node.type === "function_declaration") { const name = node.childForFieldName("name"), body = node.childForFieldName("body"); if (name && body) bodies.push({ name: name.text, start: body.startIndex, end: body.endIndex }); } else if (node.type === "variable_declarator") { const name = node.childForFieldName("name"), value = node.childForFieldName("value"), body = value && (value.type === "arrow_function" || value.type === "function_expression") ? value.childForFieldName("body") : null; if (name?.type === "identifier" && body) bodies.push({ name: name.text, start: body.startIndex, end: body.endIndex }); } if (node.type === "call_expression") { const fn = node.childForFieldName("function"); if (fn?.type === "identifier") calls.push({ name: fn.text, start: fn.startIndex, end: fn.endIndex }); } for (let i = 0; i < node.namedChildCount; i++) { const child = node.namedChild(i); if (child) visit(child); } }; try { const parsed = (await loadSyntaxParser()).parse(decodeStrict(bytes, declared[0]?.source_ref ?? "")) ?? fail("corpus-feature-grammar", declared.map((d) => d.source_ref), "the syntax parser returned no tree"); tree = parsed; visit(parsed.rootNode); } catch (error) { if (error instanceof FeatureViewError) throw error; return fail("corpus-feature-grammar", declared.map((d) => d.source_ref), "the syntax parser does not read the authorized prefix"); } finally { try { tree?.delete(); } catch { /* the tree is already released */ } } const names = new Set(declared.map((d) => d.name)), seen = new Set<string>(), out: Array<{ caller: string; callee: string; start: number; end: number }> = [];
  for (const call of calls) { const owner = names.has(call.name) ? bodies.filter((b) => b.name !== call.name && call.start >= b.start && call.start < b.end).sort((a, b) => a.end - a.start - (b.end - b.start))[0] : undefined; if (owner && names.has(owner.name) && !seen.has(`${owner.name}#${call.name}`)) { seen.add(`${owner.name}#${call.name}`); const range = utf16RangeToUtf8(bytes, call.start, call.end); out.push({ caller: owner.name, callee: call.name, start: range.startUtf8, end: range.endUtf8 }); } } return out; }
/** Every feature surface of one prefix admission: derived rows, aliases, postings, excerpts, fragments and evidence handles. */
export async function buildFeatureSurfaces(admitted: AdmittedCommittedPlan): Promise<FeatureSurfaces> { try {
  admitted = requirePrefix(admitted);
  const pins: FragmentPins = { ...admitted.producerPins, ...configurationPins({}), model: null, prompt: null };
  const rows: FeatureRow[] = [], aliases: FeatureAlias[] = [], postings: FeaturePosting[] = [];
  const excerpts: FeatureExcerpt[] = [], fragments: VersionedFragment[] = [], evidenceHandles: FeatureEvidenceHandle[] = [];
  for (const source of admitted.sources) {
    const input = admitted.inputs.find((i) => i.source_ref === source.source_ref) ?? fail("corpus-feature-input", [source.source_ref], "no feature input joins this source");
    const commitAt = input.uri.indexOf(":", "git:".length);
    if (commitAt <= "git:".length) fail("corpus-feature-input", [source.source_ref], "the feature uri names no derived commit");
    rows.push({ source_ref: input.source_ref, uri: input.uri, source_version: input.uri.slice("git:".length, commitAt), tree: input.tree, blob: input.blob, raw_sha256: input.raw_sha256, path: source.path, byte_length: String(source.bytes.length) });
    const text = decodeStrict(source.bytes, source.source_ref), hits = tokenHits(text);
    for (const hit of hits) postings.push({ token: hit.token, source_ref: source.source_ref, start: hit.start, end: hit.end });
    for (const m of text.matchAll(EXPORTED)) {
      const name = m[1] as string, at = (m.index ?? 0) + m[0].length - name.length;
      const hit = hits.find((h) => h.at === at) ?? fail("corpus-feature-input", [source.source_ref], "an exported name has no token");
      aliases.push({ source_ref: source.source_ref, name: hit.token, start: hit.start, end: hit.end });
      const span = spanOf(source.bytes, hit.start, hit.end, source.source_ref);
      evidenceHandles.push({ evidence_id: digestFor("engram-corpus/evidence/v1", evidencePreimage(source.source_ref, input.raw_sha256, input.raw_sha256, null, String(hit.start), String(hit.end), "callee")), source_ref: source.source_ref, source_sha256: input.raw_sha256, slice_sha256: span.sliceSha256, start: String(hit.start), end: String(hit.end), role: "callee", token: hit.token });
    }
    excerpts.push({ source_ref: source.source_ref, key: input.raw_sha256, text });
    const declared = aliases.filter((a) => a.source_ref === source.source_ref);
    const nodes = declared.map((d) => ({ id: `${source.source_ref}#${d.name}`, label: d.name, file_type: "code" as const, source_file: source.path, source_location: `bytes:${String(d.start)}-${String(d.end)}` }));
    const edges = (await syntaxCalls(source.bytes, declared)).map((c) => ({ source: `${source.source_ref}#${c.caller}`, target: `${source.source_ref}#${c.callee}`, relation: "calls", confidence: "EXTRACTED" as const, source_file: source.path, source_location: `bytes:${String(c.start)}-${String(c.end)}` }));
    fragments.push(snapshotFragment({ fragment_id: `${source.source_ref}@${input.raw_sha256}`, origin: source.source_ref, mode: "ast", sourceBytes: source.bytes, extraction: { nodes, edges }, diagnostics: [], coveredRanges: [{ sourceRef: source.source_ref, startUtf8: 0, endUtf8: source.bytes.length }], pins }));
  }
  return { rows, aliases, postings, excerpts, fragments, evidenceHandles }; } catch (error) { if (error instanceof FeatureViewError) throw error; return fail("corpus-feature-input", admitted.sources.map((s) => s.source_ref), "the feature surfaces do not build cleanly"); }
}
/** Resolve a handle only into the authorized prefix bytes it was minted from. */
export function resolveFeatureEvidence(admitted: AdmittedCommittedPlan, handle: FeatureEvidenceHandle): Buffer {
  admitted = requirePrefix(admitted);
  const h = snapshotHandle(handle);
  const source = admitted.sources.find((s) => s.source_ref === h.source_ref) ?? fail("corpus-feature-evidence", [h.source_ref], "the handle names no feature source");
  const input = admitted.inputs.find((i) => i.source_ref === h.source_ref) ?? fail("corpus-feature-evidence", [h.source_ref], "the handle names no feature source");
  const start = Number(h.start), end = Number(h.end);
  if (h.source_sha256 !== input.raw_sha256 || !Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start >= end || end > source.bytes.length)
    fail("corpus-feature-evidence", [h.source_ref], "the handle reaches past the authorized prefix");
  const span = spanOrEvidence(source.bytes, start, end, h.source_ref);
  const expected = digestFor("engram-corpus/evidence/v1", evidencePreimage(h.source_ref, input.raw_sha256, input.raw_sha256, null, h.start, h.end, h.role));
  if (span.sliceSha256 !== h.slice_sha256 || expected !== h.evidence_id || decodeOrNull(span.slice) !== h.token) fail("corpus-feature-evidence", [h.source_ref], "the handle digest or token does not match the authorized bytes");
  return Buffer.from(span.slice);
}
/** A digest over derived membership and prefix bytes only, so a changed suffix leaves it fixed. */
export function featureDigest(admitted: AdmittedCommittedPlan): string {
  admitted = requirePrefix(admitted);
  return digestFor("engram-corpus/feature-view/v1", [admitted.inputs, admitted.sources.map((s) => [s.source_ref, s.path, shaHex(s.bytes)])]);
}
interface OwnRead { state: "value" | "missing" | "dirty"; value: unknown; }
function readOwn(obj: object, key: string | symbol): OwnRead {
  let descriptor: PropertyDescriptor | undefined;
  try { descriptor = Object.getOwnPropertyDescriptor(obj, key); } catch { return { state: "dirty", value: undefined }; }
  if (!descriptor) return { state: "missing", value: undefined };
  if ("value" in descriptor) return { state: "value", value: descriptor.value };
  try { return { state: "value", value: (obj as Record<string | symbol, unknown>)[key] }; } catch { return { state: "dirty", value: undefined }; }
}
function scanNeedles(forbidden: unknown): string[] | null {
  try {
    if (!Array.isArray(forbidden)) return null;
    const length: unknown = (forbidden as { length?: unknown }).length;
    if (typeof length !== "number" || !Number.isSafeInteger(length) || length < 0) return null;
    const needles = new Set<string>();
    for (let i = 0; i < length; i++) {
      const read = readOwn(forbidden, String(i));
      if (read.state !== "value") return null;
      const value = read.value;
      if (typeof value !== "string" || value.length === 0) continue;
      needles.add(value); needles.add(shaHex(value)); needles.add(`sha256:${shaHex(value)}`);
      needles.add(Buffer.from(value, "utf8").toString("base64url")); needles.add(Buffer.from(value, "utf8").toString("base64"));
    }
    return [...needles];
  } catch { return null; }
}
function walkSurface(root: unknown): { text: string; failed: boolean } {
  const state = { failed: false }, seen = new Set<object>();
  function propsText(obj: object, skipIndices: boolean): string {
    let keys: (string | symbol)[];
    try { keys = Reflect.ownKeys(obj); } catch { state.failed = true; return ""; }
    const parts: string[] = [];
    for (const key of keys) {
      if (skipIndices && typeof key === "string" && /^(0|[1-9]\d*)$/.test(key)) continue;
      const name = JSON.stringify(typeof key === "string" ? key : String(key));
      const read = readOwn(obj, key);
      if (read.state !== "value") { state.failed = true; parts.push(`${name}:`); continue; }
      parts.push(`${name}:${walk(read.value)}`);
    }
    return parts.join(",");
  }
  function safeString(value: object): string { try { return JSON.stringify(String(value)); } catch { state.failed = true; return ""; } }
  function walk(value: unknown): string {
    try {
      if (typeof value === "string") return JSON.stringify(value);
      if (value === null || (typeof value !== "object" && typeof value !== "function")) {
        try { return String(value ?? ""); } catch { state.failed = true; return ""; }
      }
      if (seen.has(value)) return '"<circular>"';
      seen.add(value);
      try {
        if (Buffer.isBuffer(value) || value instanceof Uint8Array) {
          let decoded: string;
          try { decoded = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(Buffer.from(Uint8Array.from(value as Uint8Array))); }
          catch { state.failed = true; return ""; }
          return `${JSON.stringify(decoded)}${propsText(value, true)}`;
        }
        if (Array.isArray(value)) {
          const length = value.length, parts: string[] = [];
          for (let i = 0; i < length; i++) {
            const read = readOwn(value, String(i));
            if (read.state === "value") parts.push(walk(read.value));
            else { if (read.state === "dirty") state.failed = true; parts.push(""); }
          }
          return `[${parts.join(",")}]${propsText(value, true)}`;
        }
        if (value instanceof Date) {
          let text = '"Invalid Date"';
          try { text = JSON.stringify(value.toISOString()); } catch { text = '"Invalid Date"'; }
          return `${text}${propsText(value, false)}`;
        }
        const prefix = typeof value === "function" || value instanceof String || value instanceof Number || value instanceof Boolean || value instanceof RegExp ? safeString(value) : "";
        return `${prefix}{${propsText(value, false)}}`;
      } finally { seen.delete(value); }
    } catch { state.failed = true; return ""; }
  }
  return { text: walk(root), failed: state.failed };
}
interface ScanEntry { index: number; name: string; keyText: string; value: unknown; dirty: boolean; }
/** The top-level surface names whose serialized form carries a forbidden value or a derived form of one. */
export function scanSurfaces(surfaces: unknown, forbidden: readonly string[]): string[] {
  const needles = scanNeedles(forbidden);
  let entries: ScanEntry[] | null;
  if (surfaces === null || typeof surfaces !== "object" || Array.isArray(surfaces) || Buffer.isBuffer(surfaces) || surfaces instanceof Uint8Array) {
    entries = [{ index: 0, name: "value", keyText: "value", value: surfaces, dirty: false }];
  } else {
    try {
      entries = Reflect.ownKeys(surfaces).map((key, index) => {
        const read = readOwn(surfaces, key);
        const name = typeof key === "string" ? key : String(key);
        return { index, name, keyText: name, value: read.state === "value" ? read.value : undefined, dirty: read.state !== "value" };
      });
    } catch { entries = null; }
  }
  if (needles === null) return entries === null ? ["value"] : entries.map((e) => e.name);
  if (needles.length === 0) return [];
  if (entries === null) return ["value"];
  const hits: string[] = [];
  for (const entry of entries) {
    if (needles.some((n) => entry.keyText.includes(n))) { hits.push(`key#${entry.index}`); continue; }
    if (entry.dirty) { hits.push(entry.name); continue; }
    const walked = walkSurface(entry.value);
    if (walked.failed || needles.some((n) => walked.text.includes(n))) hits.push(entry.name);
  }
  return hits;
}
/** Refuse a dirty view by surface name only; the forbidden values themselves never enter the refusal. */
export function assertSurfacesClean(surfaces: unknown, forbidden: readonly string[]): void {
  const hits = scanSurfaces(surfaces, forbidden);
  if (hits.length > 0) fail("corpus-feature-canary", hits, "a forbidden marked answer reaches a feature surface");
}
function snapshotFeatureArgs<T>(args: AdmitFeatureViewArgs<T>): AdmitCommittedPlanArgs<T> {
  try {
    if (args === null || typeof args !== "object") fail("corpus-feature-prefix", [], "a feature view admits authorized prefixes only");
    const rawPrefixes: unknown = args.prefixes;
    if (!(rawPrefixes instanceof Map) || rawPrefixes.size === 0) fail("corpus-feature-prefix", [], "a feature view admits authorized prefixes only");
    const prefixes = new Map<string, number>();
    for (const [key, value] of rawPrefixes as Map<unknown, unknown>) prefixes.set(key as string, value as number);
    if (prefixes.size === 0) fail("corpus-feature-prefix", [], "a feature view admits authorized prefixes only");
    return { planText: args.planText, repoDir: args.repoDir, purpose: args.purpose, split: args.split, notice: args.notice, git: args.git, extractor: args.extractor, prefixes };
  } catch (error) { if (error instanceof FeatureViewError) throw error; return fail("corpus-feature-prefix", [], "a feature view admits authorized prefixes only"); }
}
function decodeStrict(bytes: Buffer, ref: string): string {
  try { return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes); }
  catch { return fail("corpus-feature-input", [ref], "the authorized prefix is not valid UTF-8"); }
}
function decodeOrNull(bytes: Buffer): string | null {
  try { return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes); } catch { return null; }
}
function spanOf(bytes: Buffer, start: number, end: number, ref: string) {
  try { return exactByteSpan(bytes, start, end); }
  catch { return fail("corpus-feature-input", [ref], "an exported name does not resolve inside the authorized prefix"); }
}
function spanOrEvidence(bytes: Buffer, start: number, end: number, ref: string) {
  try { return exactByteSpan(bytes, start, end); }
  catch { return fail("corpus-feature-evidence", [ref], "the handle does not resolve inside the authorized prefix"); }
}
function snapshotHandle(handle: unknown): FeatureEvidenceHandle {
  let fields: Record<string, unknown>;
  try {
    if (handle === null || typeof handle !== "object") fail("corpus-feature-evidence", [], "the handle does not resolve inside the authorized prefix");
    const r = handle as Record<string, unknown>;
    fields = { source_ref: r["source_ref"], source_sha256: r["source_sha256"], slice_sha256: r["slice_sha256"], start: r["start"], end: r["end"], role: r["role"], token: r["token"], evidence_id: r["evidence_id"] };
  } catch (error) { if (error instanceof FeatureViewError) throw error; return fail("corpus-feature-evidence", [], "the handle does not resolve inside the authorized prefix"); }
  const refs = typeof fields["source_ref"] === "string" ? [fields["source_ref"]] : [];
  if (typeof fields["source_ref"] !== "string" || typeof fields["source_sha256"] !== "string" || typeof fields["slice_sha256"] !== "string" || typeof fields["evidence_id"] !== "string" || typeof fields["role"] !== "string" || typeof fields["token"] !== "string" || (typeof fields["start"] !== "string" && typeof fields["start"] !== "number") || (typeof fields["end"] !== "string" && typeof fields["end"] !== "number")) return fail("corpus-feature-evidence", refs, "the handle does not resolve inside the authorized prefix");
  return fields as unknown as FeatureEvidenceHandle;
}
