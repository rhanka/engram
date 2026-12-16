import { createHash } from "node:crypto";
import { contentModel, type ParticleNode } from "./grammar.js";
import { compareCodePoints, indexRecords, recordDigest, type DeclarationRecord, type RefstdErrorCode } from "./record.js";
import { hasUnpairedSurrogate } from "./record-path.js";

export type SimStructErrorCode = RefstdErrorCode | "refstd-input-invalid" | "refstd-similarity-unexplained";
export interface CoreStructElement {
  readonly id: string; readonly name: string; readonly tokens?: readonly string[]; readonly independentCitations?: readonly string[];
}
export interface StructEdge { readonly parent: string; readonly child: string }
export interface SimStructLimits {
  readonly maxRareTokenOverlap: number; readonly maxEdgeOverlap: number;
  readonly maxRareDocFreq?: number; readonly minTokenLength?: number; readonly commonTokens?: readonly string[];
}
export interface L3StructReceipt {
  readonly kind: "L3"; readonly check: "sim-struct"; readonly verdict: "pass" | "fail";
  readonly counts: Readonly<Record<"coreElements" | "refIdentifiers" | "refEdges" | "rareTokenOverlaps" | "edgeOverlaps" | "uncitedIdMatches", number>>;
  readonly inputDigests: { readonly core: string; readonly reference: string; readonly limits: string };
  readonly annexDigest: string;
}
export interface SimStructAnnex {
  readonly rareTokenOverlaps: readonly string[]; readonly edgeOverlaps: readonly StructEdge[];
  readonly uncitedIdMatches: readonly { readonly coreId: string; readonly matchedRefId: string }[];
}
export type SimStructResult =
  | { readonly ok: true; readonly value: { readonly receipt: L3StructReceipt; readonly annex: SimStructAnnex } }
  | { readonly ok: false; readonly code: SimStructErrorCode; readonly message: string; readonly receipt?: L3StructReceipt; readonly annexDigest?: string };

const norm = (s: string): string => s.trim().toLowerCase();
const sha256 = (data: string): string => createHash("sha256").update(data, "utf8").digest("hex");
const isCleanStr = (v: unknown, nonEmpty = false): v is string =>
  typeof v === "string" && (!nonEmpty || v.length > 0) && !hasUnpairedSurrogate(v);
const isOptStrArr = (v: unknown, nonEmpty: boolean): boolean =>
  v === undefined || (Array.isArray(v) && v.every((s) => isCleanStr(s, nonEmpty)));
const isNonNegInt = (v: unknown, min = 0): boolean => typeof v === "number" && Number.isSafeInteger(v) && v >= min;
const isHostileExtra = (v: unknown): boolean => { try { JSON.stringify(v); return typeof v === "bigint" || typeof v === "function" || typeof v === "symbol"; } catch { return true; } };
const hasHostileExtra = (obj: object, allowed: ReadonlySet<string>): boolean => Object.entries(obj).some(([k, v]) => !allowed.has(k) && isHostileExtra(v));

function localName(qnameOrPath: string): string {
  const owner = /^[TEA]\{[^}]*\}([^/]+)$/.exec(qnameOrPath);
  if (owner?.[1]) return owner[1];
  const brace = qnameOrPath.lastIndexOf("}");
  return brace >= 0 ? qnameOrPath.slice(brace + 1) : qnameOrPath;
}

function splitTokens(text: string, minLen: number, common: ReadonlySet<string>): string[] {
  const raw: string[] = text.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase().match(/[a-z0-9]+/g) ?? [];
  return raw.filter((t) => t.length >= minLen && !common.has(t));
}

function bumpFreq(map: Map<string, number>, tokens: Iterable<string>): void {
  for (const t of new Set(tokens)) map.set(t, (map.get(t) ?? 0) + 1);
}

function validateInputs(coreElements: unknown, coreEdges: unknown, limits: unknown): string | null {
  if (!Array.isArray(coreElements)) return "coreElements must be an array";
  for (const el of coreElements) {
    const r = (el ?? null) as { id?: unknown; name?: unknown; tokens?: unknown; independentCitations?: unknown } | null;
    if (!r || typeof r !== "object" || hasHostileExtra(r, new Set(["id", "name", "tokens", "independentCitations"])) || !isCleanStr(r.id, true) || !isCleanStr(r.name, true) || !isOptStrArr(r.tokens, true) || !isOptStrArr(r.independentCitations, false)) {
      return "invalid core element";
    }
  }
  if (!Array.isArray(coreEdges)) return "coreEdges must be an array";
  for (const edge of coreEdges) {
    const e = (edge ?? null) as { parent?: unknown; child?: unknown } | null;
    if (!e || typeof e !== "object" || hasHostileExtra(e, new Set(["parent", "child"])) || !isCleanStr(e.parent, true) || !isCleanStr(e.child, true)) return "invalid core edge";
  }
  if (!limits || typeof limits !== "object" || hasHostileExtra(limits, new Set(["maxRareTokenOverlap", "maxEdgeOverlap", "maxRareDocFreq", "minTokenLength", "commonTokens"]))) return "limits must be an object";
  const l = limits as Record<string, unknown>;
  if (!isNonNegInt(l.maxRareTokenOverlap) || !isNonNegInt(l.maxEdgeOverlap)) return "invalid overlap limits";
  if ((l.maxRareDocFreq !== undefined && !isNonNegInt(l.maxRareDocFreq, 1)) || (l.minTokenLength !== undefined && !isNonNegInt(l.minTokenLength, 1)) || !isOptStrArr(l.commonTokens, false)) {
    return "invalid token limit option";
  }
  return null;
}

function extractRefStructure(records: readonly DeclarationRecord[]): { ok: true; refIds: Set<string>; refEdges: Set<string>; declNames: string[] } | { ok: false; code: RefstdErrorCode; message: string } {
  const indexed = indexRecords(records);
  if (!indexed.ok) return { ok: false, code: indexed.code, message: indexed.message };
  const refIds = new Set<string>(), refEdges = new Set<string>(), declNames: string[] = [], visited = new Set<string>();
  const walkType = (typePath: string, parentLabel: string): { ok: true } | { ok: false; code: RefstdErrorCode; message: string } => {
    if (visited.has(typePath)) return { ok: true };
    visited.add(typePath);
    const cm = contentModel(records, typePath);
    if (!cm.ok) return { ok: false, code: cm.code, message: cm.message };
    const pNorm = parentLabel.trim().toLowerCase();
    for (const attr of cm.value.attributes) refEdges.add(`${pNorm}\0${localName(attr.name).trim().toLowerCase()}`);
    const walkParticle = (node: ParticleNode | null): { ok: true } | { ok: false; code: RefstdErrorCode; message: string } => {
      if (!node) return { ok: true };
      if (node.kind === "compositor") {
        for (const ch of node.children) { const r = walkParticle(ch); if (!r.ok) return r; }
        return { ok: true };
      }
      const childName = localName(node.name);
      refEdges.add(`${pNorm}\0${childName.trim().toLowerCase()}`);
      return node.type === `${node.path}/type` ? walkType(node.type, childName) : { ok: true };
    };
    return walkParticle(cm.value.root);
  };
  for (const rec of records) {
    if (rec.kind === "type" && !rec.path.endsWith("/type")) {
      const name = localName(rec.path);
      refIds.add(name.trim().toLowerCase());
      declNames.push(name);
      const r = walkType(rec.path, name);
      if (!r.ok) return r;
    } else if (rec.kind === "element" || rec.kind === "attribute") {
      const name = localName(rec.name);
      refIds.add(name.trim().toLowerCase());
      declNames.push(name);
      if (rec.type === `${rec.path}/type`) { const r = walkType(rec.type, name); if (!r.ok) return r; }
    }
  }
  return { ok: true, refIds, refEdges, declNames };
}

export function checkStructSimilarity(coreElements: readonly CoreStructElement[], coreEdges: readonly StructEdge[], refRecords: readonly DeclarationRecord[], limits: SimStructLimits): SimStructResult {
  try {
  const err = validateInputs(coreElements, coreEdges, limits);
  if (err) return { ok: false, code: "refstd-input-invalid", message: err };
  const refDigestRes = recordDigest(refRecords);
  if (!refDigestRes.ok) return { ok: false, code: refDigestRes.code, message: refDigestRes.message };
  const refStruct = extractRefStructure(refRecords);
  if (!refStruct.ok) return { ok: false, code: refStruct.code, message: refStruct.message };
  const minLen = limits.minTokenLength ?? 3, maxFreq = limits.maxRareDocFreq ?? 1;
  const common = new Set((limits.commonTokens ?? []).map((t) => t.toLowerCase()));
  const coreTokens = new Set<string>(), refFreq = new Map<string, number>();
  const uncitedIdMatches: { coreId: string; matchedRefId: string }[] = [];
  for (const el of coreElements) {
    for (const t of [el.name, ...(el.tokens ?? [])].flatMap((t) => splitTokens(t, minLen, common))) coreTokens.add(t);
    const normName = el.name.trim().toLowerCase();
    if (refStruct.refIds.has(normName) && !(el.independentCitations ?? []).some((c) => c.trim().length > 0)) {
      uncitedIdMatches.push({ coreId: el.id, matchedRefId: normName });
    }
  }
  for (const dName of refStruct.declNames) bumpFreq(refFreq, splitTokens(dName, minLen, common));
  const rareTokenOverlaps = [...coreTokens]
    .filter((t) => { const rf = refFreq.get(t) ?? 0; return rf >= 1 && rf <= maxFreq; })
    .sort(compareCodePoints);
  const edgeOverlaps = coreEdges
    .map((e) => ({ parent: e.parent.trim().toLowerCase(), child: e.child.trim().toLowerCase() }))
    .filter((e) => refStruct.refEdges.has(`${e.parent}\0${e.child}`))
    .sort((a, b) => compareCodePoints(a.parent, b.parent) || compareCodePoints(a.child, b.child));
  uncitedIdMatches.sort((a, b) => compareCodePoints(a.coreId, b.coreId));
  const annex: SimStructAnnex = { rareTokenOverlaps, edgeOverlaps, uncitedIdMatches };
  const annexDigest = sha256(JSON.stringify(annex));
  const failFlag = rareTokenOverlaps.length > limits.maxRareTokenOverlap || edgeOverlaps.length > limits.maxEdgeOverlap || uncitedIdMatches.length > 0;
  const receipt: L3StructReceipt = {
    kind: "L3", check: "sim-struct", verdict: failFlag ? "fail" : "pass",
    counts: { coreElements: coreElements.length, refIdentifiers: refStruct.refIds.size, refEdges: refStruct.refEdges.size, rareTokenOverlaps: rareTokenOverlaps.length, edgeOverlaps: edgeOverlaps.length, uncitedIdMatches: uncitedIdMatches.length },
    inputDigests: { core: sha256(JSON.stringify({ coreElements: coreElements.map((el) => ({ id: el.id, name: el.name, tokens: el.tokens ?? [], independentCitations: el.independentCitations ?? [] })), coreEdges: coreEdges.map((e) => ({ parent: e.parent, child: e.child })) })), reference: refDigestRes.value, limits: sha256(JSON.stringify({ maxRareTokenOverlap: limits.maxRareTokenOverlap, maxEdgeOverlap: limits.maxEdgeOverlap, maxRareDocFreq: limits.maxRareDocFreq ?? null, minTokenLength: limits.minTokenLength ?? null, commonTokens: [...common].sort(compareCodePoints) })) },
    annexDigest,
  };
  if (failFlag) return { ok: false, code: "refstd-similarity-unexplained", message: "structural similarity exceeds limits or uncited id match", receipt, annexDigest };
  return { ok: true, value: { receipt, annex } };
  } catch { return { ok: false, code: "refstd-input-invalid", message: "unreadable or unserializable input" }; }
}
