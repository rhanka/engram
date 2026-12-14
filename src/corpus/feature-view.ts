// Corpus prefix-only feature view (plan/11 C06; GC:123, GC:391, GC:397).
// Admission truncates before the extractor runs, so each surface below is
// re-derived from the authorized prefix bytes and its own Git membership.
import { createHash } from "node:crypto";
import { configurationPins, snapshotFragment, type FragmentPins, type VersionedFragment } from "./fragment-input.js";
import { digestFor, evidencePreimage } from "./identity.js";
import { exactByteSpan } from "./spans.js";
import { admitCommittedPlan, isPrefixAdmission, type AdmittedCommittedPlan, type AdmitCommittedPlanArgs } from "./sources.js";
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
function requirePrefix(admitted: AdmittedCommittedPlan): void { if (!isPrefixAdmission(admitted)) fail("corpus-feature-unrestricted", admitted.sources.map((s) => s.source_ref), "the feature view admits authorized prefixes only"); }
/** Every feature surface of one prefix admission: derived rows, aliases, postings, excerpts, fragments and evidence handles. */
export function buildFeatureSurfaces(admitted: AdmittedCommittedPlan): FeatureSurfaces {
  requirePrefix(admitted);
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
    const edges = declared.flatMap((caller, j) => { const body = source.bytes.subarray(caller.end, declared[j + 1]?.start ?? source.bytes.length).toString("utf8"); return declared.filter((callee) => callee !== caller && body.includes(`${callee.name}(`)).map((callee) => ({ source: `${source.source_ref}#${caller.name}`, target: `${source.source_ref}#${callee.name}`, relation: "calls", confidence: "EXTRACTED" as const, source_file: source.path, source_location: `bytes:${String(callee.start)}-${String(callee.end)}` })); });
    fragments.push(snapshotFragment({ fragment_id: `${source.source_ref}@${input.raw_sha256}`, origin: source.source_ref, mode: "ast", sourceBytes: source.bytes, extraction: { nodes, edges }, diagnostics: [], coveredRanges: [{ sourceRef: source.source_ref, startUtf8: 0, endUtf8: source.bytes.length }], pins }));
  }
  return { rows, aliases, postings, excerpts, fragments, evidenceHandles };
}
/** Resolve a handle only into the authorized prefix bytes it was minted from. */
export function resolveFeatureEvidence(admitted: AdmittedCommittedPlan, handle: FeatureEvidenceHandle): Buffer {
  requirePrefix(admitted);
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
  requirePrefix(admitted);
  return digestFor("engram-corpus/feature-view/v1", [admitted.inputs, admitted.sources.map((s) => [s.source_ref, s.path, shaHex(s.bytes)])]);
}
/** A binary value is scanned through its UTF-8 text: `Buffer.toJSON` would have already hidden the bytes. */
const surfaceText = (value: unknown): string => JSON.stringify(value, (_k, v: unknown) => Buffer.isBuffer(v) ? v.toString("utf8") : (v as { type?: unknown } | null)?.type === "Buffer" && Array.isArray((v as { data?: unknown }).data) && (v as { data: unknown[] }).data.every((b) => typeof b === "number") ? Buffer.from((v as { data: number[] }).data).toString("utf8") : v) ?? "";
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
