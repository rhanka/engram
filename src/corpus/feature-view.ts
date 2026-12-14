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
  if (!(args.prefixes instanceof Map) || args.prefixes.size === 0) fail("corpus-feature-prefix", [], "a feature view admits authorized prefixes only");
  return admitCommittedPlan(args);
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
function requirePrefix(admitted: AdmittedCommittedPlan): AdmittedCommittedPlan { const snapshot = prefixAdmissionSnapshot(admitted); if (snapshot) return snapshot; return fail("corpus-feature-unrestricted", admitted.sources.map((s) => s.source_ref), "the feature view admits authorized prefixes only"); }
let syntaxParser: Promise<Parser> | undefined; const loadSyntaxParser = (): Promise<Parser> => syntaxParser ??= (async () => { await Parser.init(); const parser = new Parser(); parser.setLanguage(await Grammar.load(pinnedTypescriptGrammar(process.cwd()).bytes)); return parser; })(); async function syntaxCalls(bytes: Buffer, declared: readonly FeatureAlias[]): Promise<Array<{ caller: string; callee: string; start: number; end: number }>> { // Syntax only: a string naming a callee is not a call.
  const tree = (await loadSyntaxParser()).parse(bytes.toString("utf8")) ?? fail("corpus-feature-grammar", declared.map((d) => d.source_ref), "the syntax parser returned no tree"), bodies: Array<{ name: string; start: number; end: number }> = [], calls: Array<{ name: string; start: number; end: number }> = []; const visit = (node: SyntaxNode): void => { if (node.type === "function_declaration") { const name = node.childForFieldName("name"), body = node.childForFieldName("body"); if (name && body) bodies.push({ name: name.text, start: body.startIndex, end: body.endIndex }); } else if (node.type === "variable_declarator") { const name = node.childForFieldName("name"), value = node.childForFieldName("value"), body = value && (value.type === "arrow_function" || value.type === "function_expression") ? value.childForFieldName("body") : null; if (name?.type === "identifier" && body) bodies.push({ name: name.text, start: body.startIndex, end: body.endIndex }); } if (node.type === "call_expression") { const fn = node.childForFieldName("function"); if (fn?.type === "identifier") calls.push({ name: fn.text, start: fn.startIndex, end: fn.endIndex }); } for (let i = 0; i < node.namedChildCount; i++) { const child = node.namedChild(i); if (child) visit(child); } }; try { visit(tree.rootNode); } finally { tree.delete(); } const names = new Set(declared.map((d) => d.name)), seen = new Set<string>(), out: Array<{ caller: string; callee: string; start: number; end: number }> = [];
  for (const call of calls) { const owner = names.has(call.name) ? bodies.filter((b) => b.name !== call.name && call.start >= b.start && call.start < b.end).sort((a, b) => a.end - a.start - (b.end - b.start))[0] : undefined; if (owner && !seen.has(`${owner.name}#${call.name}`)) { seen.add(`${owner.name}#${call.name}`); const range = utf16RangeToUtf8(bytes, call.start, call.end); out.push({ caller: owner.name, callee: call.name, start: range.startUtf8, end: range.endUtf8 }); } } return out; }
/** Every feature surface of one prefix admission: derived rows, aliases, postings, excerpts, fragments and evidence handles. */
export async function buildFeatureSurfaces(admitted: AdmittedCommittedPlan): Promise<FeatureSurfaces> {
  admitted = requirePrefix(admitted);
  const pins: FragmentPins = { ...admitted.producerPins, ...configurationPins({}), model: null, prompt: null };
  const rows: FeatureRow[] = [], aliases: FeatureAlias[] = [], postings: FeaturePosting[] = [];
  const excerpts: FeatureExcerpt[] = [], fragments: VersionedFragment[] = [], evidenceHandles: FeatureEvidenceHandle[] = [];
  for (const source of admitted.sources) {
    const input = admitted.inputs.find((i) => i.source_ref === source.source_ref) ?? fail("corpus-feature-input", [source.source_ref], "no feature input joins this source");
    const commitAt = input.uri.indexOf(":", "git:".length);
    if (commitAt <= "git:".length) fail("corpus-feature-input", [source.source_ref], "the feature uri names no derived commit");
    rows.push({ source_ref: input.source_ref, uri: input.uri, source_version: input.uri.slice("git:".length, commitAt), tree: input.tree, blob: input.blob, raw_sha256: input.raw_sha256, path: source.path, byte_length: String(source.bytes.length) });
    const text = source.bytes.toString("utf8"), hits = tokenHits(text);
    for (const hit of hits) postings.push({ token: hit.token, source_ref: source.source_ref, start: hit.start, end: hit.end });
    for (const m of text.matchAll(EXPORTED)) {
      const name = m[1] as string, at = (m.index ?? 0) + m[0].length - name.length;
      const hit = hits.find((h) => h.at === at) ?? fail("corpus-feature-input", [source.source_ref], "an exported name has no token");
      aliases.push({ source_ref: source.source_ref, name: hit.token, start: hit.start, end: hit.end });
      const span = exactByteSpan(source.bytes, hit.start, hit.end);
      evidenceHandles.push({ evidence_id: digestFor("engram-corpus/evidence/v1", evidencePreimage(source.source_ref, input.raw_sha256, input.raw_sha256, null, String(hit.start), String(hit.end), "callee")), source_ref: source.source_ref, source_sha256: input.raw_sha256, slice_sha256: span.sliceSha256, start: String(hit.start), end: String(hit.end), role: "callee", token: hit.token });
    }
    excerpts.push({ source_ref: source.source_ref, key: input.raw_sha256, text });
    const declared = aliases.filter((a) => a.source_ref === source.source_ref);
    const nodes = declared.map((d) => ({ id: `${source.source_ref}#${d.name}`, label: d.name, file_type: "code" as const, source_file: source.path, source_location: `bytes:${String(d.start)}-${String(d.end)}` }));
    const edges = (await syntaxCalls(source.bytes, declared)).map((c) => ({ source: `${source.source_ref}#${c.caller}`, target: `${source.source_ref}#${c.callee}`, relation: "calls", confidence: "EXTRACTED" as const, source_file: source.path, source_location: `bytes:${String(c.start)}-${String(c.end)}` }));
    fragments.push(snapshotFragment({ fragment_id: `${source.source_ref}@${input.raw_sha256}`, origin: source.source_ref, mode: "ast", sourceBytes: source.bytes, extraction: { nodes, edges }, diagnostics: [], coveredRanges: [{ sourceRef: source.source_ref, startUtf8: 0, endUtf8: source.bytes.length }], pins }));
  }
  return { rows, aliases, postings, excerpts, fragments, evidenceHandles };
}
/** Resolve a handle only into the authorized prefix bytes it was minted from. */
export function resolveFeatureEvidence(admitted: AdmittedCommittedPlan, handle: FeatureEvidenceHandle): Buffer {
  admitted = requirePrefix(admitted);
  const source = admitted.sources.find((s) => s.source_ref === handle.source_ref) ?? fail("corpus-feature-evidence", [handle.source_ref], "the handle names no feature source");
  const input = admitted.inputs.find((i) => i.source_ref === handle.source_ref) ?? fail("corpus-feature-evidence", [handle.source_ref], "the handle names no feature source");
  const start = Number(handle.start), end = Number(handle.end);
  if (handle.source_sha256 !== input.raw_sha256 || !Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start >= end || end > source.bytes.length)
    fail("corpus-feature-evidence", [handle.source_ref], "the handle reaches past the authorized prefix");
  const span = (() => { try { return exactByteSpan(source.bytes, start, end); } catch { return fail("corpus-feature-evidence", [handle.source_ref], "the handle does not resolve inside the authorized prefix"); } })();
  const expected = digestFor("engram-corpus/evidence/v1", evidencePreimage(handle.source_ref, input.raw_sha256, input.raw_sha256, null, handle.start, handle.end, handle.role));
  if (span.sliceSha256 !== handle.slice_sha256 || expected !== handle.evidence_id || span.slice.toString("utf8") !== handle.token) fail("corpus-feature-evidence", [handle.source_ref], "the handle digest or token does not match the authorized bytes");
  return span.slice;
}
/** A digest over derived membership and prefix bytes only, so a changed suffix leaves it fixed. */
export function featureDigest(admitted: AdmittedCommittedPlan): string {
  admitted = requirePrefix(admitted);
  return digestFor("engram-corpus/feature-view/v1", [admitted.inputs, admitted.sources.map((s) => [s.source_ref, s.path, shaHex(s.bytes)])]);
}
const surfaceText = (value: unknown): string => { // Only a genuine Buffer or Uint8Array decodes to text; a plain object scans every property, so a Buffer-shaped object hides no sibling.
  const seen = new Set<object>(), walk = (v: unknown): string => { if (typeof v === "string") return JSON.stringify(v); if (v === null || typeof v !== "object") return String(v ?? "");
    if (seen.has(v)) return '"<circular>"'; seen.add(v); try { return Buffer.isBuffer(v) || v instanceof Uint8Array ? `${JSON.stringify(Buffer.from(v).toString("utf8"))}${Object.keys(v).filter((k) => !/^(0|[1-9]\d*)$/.test(k)).map((k) => `,${JSON.stringify(k)}:${walk((v as unknown as Record<string, unknown>)[k])}`).join("")}` : Array.isArray(v) ? `[${v.map(walk).join(",")}]` : v instanceof Date ? JSON.stringify(v.toISOString()) : `{${Object.entries(v).map(([k, val]) => `${JSON.stringify(k)}:${walk(val)}`).join(",")}}`; } finally { seen.delete(v); }
  };
  return walk(value); };
/** The top-level surface names whose serialized form carries a forbidden value or a derived form of one. */
export function scanSurfaces(surfaces: unknown, forbidden: readonly string[]): string[] {
  const needles = [...new Set(forbidden.filter((f) => f.length > 0).flatMap((f) => [f, shaHex(f), `sha256:${shaHex(f)}`, Buffer.from(f, "utf8").toString("base64url"), Buffer.from(f, "utf8").toString("base64")]))];
  const entries: [string, unknown][] = surfaces !== null && typeof surfaces === "object" && !Array.isArray(surfaces) && !Buffer.isBuffer(surfaces) ? Object.entries(surfaces as Record<string, unknown>) : [["value", surfaces]];
  const hits: string[] = [];
  for (const [index, [key, value]] of entries.entries()) {
    if (needles.some((n) => key.includes(n))) { hits.push(`key#${index}`); continue; }
    if (needles.some((n) => surfaceText(value).includes(n))) hits.push(key);
  }
  return hits;
}
/** Refuse a dirty view by surface name only; the forbidden values themselves never enter the refusal. */
export function assertSurfacesClean(surfaces: unknown, forbidden: readonly string[]): void {
  const hits = scanSurfaces(surfaces, forbidden);
  if (hits.length > 0) fail("corpus-feature-canary", hits, "a forbidden marked answer reaches a feature surface");
}
