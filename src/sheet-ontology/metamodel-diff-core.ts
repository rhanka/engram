// S4a: core gap diffs (§2.3 categories 1–5 plus limit-changed, §3.1 candidate).
// Envelope, baseline resolution, rename matching and constraint diff stay in S4b. Zero `node:*`.
import type { DiagramProfileProjection } from "../ontology-guardian/digests.js";
import type { MappingEntry } from "../ontology-guardian/types.js";
import type { ResolvedMetamodel } from "./types.js";
import { canonicalJsonBytes } from "./yaml-cell.js";
export type GapKind = "profile-id-changed" | "completeness-changed" | "entity-type-added" | "entity-type-removed" | "entity-type-flag-changed" | "type-label-changed" | "relation-type-added" | "relation-type-removed" | "relation-direction-changed" | "relation-hierarchy-changed" | "relation-endpoint-changed" | "field-added" | "field-removed" | "field-required-changed" | "field-kind-changed" | "field-kind-unknown" | "field-enum-changed" | "field-constraint-changed" | "port-type-added" | "port-type-removed" | "port-type-changed" | "limit-changed";
export interface GapEntry { readonly id: string; readonly kind: GapKind; readonly subjectPath: string; readonly severity: "breaking" | "compatible" | "info"; readonly nativeValue?: unknown; readonly customValue?: unknown; readonly mappingState: "not-needed" | "unmapped" | "mapped" | "acknowledged"; readonly mappingEntry?: MappingEntry; readonly suggestedMappingKind?: MappingEntry["kind"]; readonly message: string; }
const isRec = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const esc = (s: string): string => s.replace(/~/g, "~0").replace(/\//g, "~1");
const eq = (a: unknown, b: unknown): boolean => { if (a === b) return true; try { return canonicalJsonBytes(a) === canonicalJsonBytes(b); } catch { return false; } };
const bytes = (v: unknown): string => { try { return canonicalJsonBytes(v); } catch { return JSON.stringify(v) ?? ""; } };
function indexById(list: readonly unknown[]): Map<string, Record<string, unknown>> { const m = new Map<string, Record<string, unknown>>(); for (const it of list) if (isRec(it) && typeof it["id"] === "string" && !m.has(it["id"] as string)) m.set(it["id"] as string, it); return m; }
function indexAttrs(list: unknown): Map<string, Record<string, unknown>> { const m = new Map<string, Record<string, unknown>>(); if (!Array.isArray(list)) return m; for (const it of list) if (isRec(it) && typeof it["name"] === "string" && !m.has(it["name"] as string)) m.set(it["name"] as string, it); return m; }
function gap(kind: GapKind, subjectPath: string, severity: GapEntry["severity"], mappingState: GapEntry["mappingState"], message: string, native?: unknown, custom?: unknown): GapEntry { return { id: `${kind}:${subjectPath}`, kind, subjectPath, severity, ...(native !== undefined ? { nativeValue: native } : {}), ...(custom !== undefined ? { customValue: custom } : {}), mappingState, message }; }
const KNOWN = new Set(["text", "enum", "reference", "date", "boolean", "quantity", "struct", "collection"]);
const C_FIELDS = ["min", "max", "minLength", "maxLength", "integer", "pattern", "units", "refKind", "targetTypes", "minItems", "maxItems", "item"] as const;
function diffAttrs(native: Record<string, unknown>, custom: Record<string, unknown>, base: string, out: GapEntry[]): void {
  const n = indexAttrs(native["attributes"]), c = indexAttrs(custom["attributes"]);
  for (const [name, cv] of c) if (!n.has(name)) out.push(gap("field-added", `${base}/attributes/${esc(name)}`, cv["required"] === true ? "breaking" : "compatible", "unmapped", `field ${name} added`, undefined, cv));
  for (const [name, nv] of n) if (!c.has(name)) out.push(gap("field-removed", `${base}/attributes/${esc(name)}`, "breaking", "unmapped", `field ${name} removed`, nv));
  for (const [name, nv] of n) {
    const cv = c.get(name); if (cv === undefined) continue; const p = `${base}/attributes/${esc(name)}`;
    const nReq = nv["required"] === true, cReq = cv["required"] === true;
    if (nReq !== cReq) out.push(gap("field-required-changed", p, cReq ? "breaking" : "compatible", "unmapped", `field ${name} required changed`, nReq, cReq));
    const nk = nv["kind"], ck = cv["kind"];
    if (typeof ck === "string" && !KNOWN.has(ck)) out.push(gap("field-kind-unknown", p, "breaking", "unmapped", `field ${name} has unknown kind`, nk, ck));
    else if (!eq(nk, ck)) out.push(gap("field-kind-changed", p, "breaking", "unmapped", `field ${name} kind changed`, nk, ck));
    if (ck === "enum" && !eq(nv["values"], cv["values"])) out.push(gap("field-enum-changed", p, "breaking", "unmapped", `field ${name} enum values changed`, nv["values"], cv["values"]));
    if (C_FIELDS.some((f) => !eq(nv[f], cv[f]))) {
      const pick = (t: Record<string, unknown>) => Object.fromEntries(C_FIELDS.filter((f) => t[f] !== undefined).map((f) => [f, t[f]] as const));
      out.push(gap("field-constraint-changed", p, "breaking", "unmapped", `field ${name} constraint changed`, pick(nv), pick(cv)));
    }
  }
}
function diffEntities(native: DiagramProfileProjection, custom: DiagramProfileProjection, out: GapEntry[]): void {
  const n = indexById(native.entityTypes), c = indexById(custom.entityTypes);
  for (const [id, cv] of c) if (!n.has(id)) out.push(gap("entity-type-added", `/entityTypes/${esc(id)}`, "compatible", "unmapped", `entity type ${id} added`, undefined, cv));
  for (const [id, nv] of n) if (!c.has(id)) out.push(gap("entity-type-removed", `/entityTypes/${esc(id)}`, "breaking", "unmapped", `entity type ${id} removed`, nv));
  for (const [id, nv] of n) {
    const cv = c.get(id); if (cv === undefined) continue; const base = `/entityTypes/${esc(id)}`;
    if (!eq(nv["label"] ?? "", cv["label"] ?? "")) out.push(gap("type-label-changed", `${base}/label`, "info", "not-needed", `entity type ${id} label changed`, nv["label"] ?? "", cv["label"] ?? ""));
    const flags = (t: Record<string, unknown>) => ({ container: t["container"] === true, abstract: t["abstract"] === true, supertypes: t["supertypes"] ?? [] });
    if (!eq(flags(nv), flags(cv))) out.push(gap("entity-type-flag-changed", base, "breaking", "unmapped", `entity type ${id} flags changed`, flags(nv), flags(cv)));
    diffAttrs(nv, cv, base, out);
  }
}
function diffRelations(native: DiagramProfileProjection, custom: DiagramProfileProjection, out: GapEntry[]): void {
  const n = indexById(native.relationTypes), c = indexById(custom.relationTypes);
  for (const [id, cv] of c) if (!n.has(id)) out.push(gap("relation-type-added", `/relationTypes/${esc(id)}`, "compatible", "unmapped", `relation type ${id} added`, undefined, cv));
  for (const [id, nv] of n) if (!c.has(id)) out.push(gap("relation-type-removed", `/relationTypes/${esc(id)}`, "breaking", "unmapped", `relation type ${id} removed`, nv));
  for (const [id, nv] of n) {
    const cv = c.get(id); if (cv === undefined) continue; const base = `/relationTypes/${esc(id)}`;
    if (!eq(nv["label"] ?? "", cv["label"] ?? "")) out.push(gap("type-label-changed", `${base}/label`, "info", "not-needed", `relation type ${id} label changed`, nv["label"] ?? "", cv["label"] ?? ""));
    if (!eq(nv["direction"] ?? "", cv["direction"] ?? "")) out.push(gap("relation-direction-changed", `${base}/direction`, "breaking", "unmapped", `relation type ${id} direction changed`, nv["direction"] ?? "", cv["direction"] ?? ""));
    if (!eq(nv["hierarchy"], cv["hierarchy"])) out.push(gap("relation-hierarchy-changed", `${base}/hierarchy`, "breaking", "unmapped", `relation type ${id} hierarchy changed`, nv["hierarchy"], cv["hierarchy"]));
    if (!eq(nv["roles"], cv["roles"])) out.push(gap("relation-endpoint-changed", `${base}/roles`, "breaking", "unmapped", `relation type ${id} endpoints changed`, nv["roles"], cv["roles"]));
    diffAttrs(nv, cv, base, out);
  }
}
function diffPorts(native: DiagramProfileProjection, custom: DiagramProfileProjection, out: GapEntry[]): void {
  const n = indexById(native.portTypes), c = indexById(custom.portTypes);
  for (const [id, cv] of c) if (!n.has(id)) out.push(gap("port-type-added", `/portTypes/${esc(id)}`, "compatible", "unmapped", `port type ${id} added`, undefined, cv));
  for (const [id, nv] of n) if (!c.has(id)) out.push(gap("port-type-removed", `/portTypes/${esc(id)}`, "breaking", "unmapped", `port type ${id} removed`, nv));
  const strip = (t: Record<string, unknown>) => Object.fromEntries(Object.entries(t).filter(([k]) => k !== "id" && k !== "label" && k !== "attributes"));
  for (const [id, nv] of n) {
    const cv = c.get(id); if (cv === undefined) continue; const base = `/portTypes/${esc(id)}`;
    if (!eq(nv["label"] ?? "", cv["label"] ?? "")) out.push(gap("type-label-changed", `${base}/label`, "info", "not-needed", `port type ${id} label changed`, nv["label"] ?? "", cv["label"] ?? ""));
    if (!eq(strip(nv), strip(cv))) out.push(gap("port-type-changed", base, "breaking", "unmapped", `port type ${id} changed`, strip(nv), strip(cv)));
    diffAttrs(nv, cv, base, out);
  }
}
function diffLimits(native: DiagramProfileProjection, custom: DiagramProfileProjection, out: GapEntry[]): void {
  for (const k of ["maxEntities", "maxRelations", "maxEndpointsPerRelation"] as const) {
    if (!eq(native.limits[k] ?? null, custom.limits[k] ?? null)) out.push(gap("limit-changed", `/limits/${k}`, "breaking", "unmapped", `limit ${k} changed`, native.limits[k] ?? null, custom.limits[k] ?? null));
  }
}
export function diffMetamodelCore(candidate: ResolvedMetamodel, baseline: ResolvedMetamodel): readonly GapEntry[] {
  const n = baseline.projection, c = candidate.projection; if (n === null || c === null) return [];
  const out: GapEntry[] = [];
  if (c.profile !== n.profile) out.push(gap("profile-id-changed", "/profile", "breaking", "unmapped", "profile id changed", n.profile, c.profile));
  if (c.completeness !== n.completeness) out.push(gap("completeness-changed", "/completeness", "breaking", "unmapped", "completeness changed", n.completeness, c.completeness));
  diffEntities(n, c, out); diffRelations(n, c, out); diffPorts(n, c, out); diffLimits(n, c, out);
  const seen = new Map<string, GapEntry[]>();
  for (const g of out) { const k = g.kind + "\0" + g.subjectPath; const a = seen.get(k); if (a === undefined) seen.set(k, [g]); else a.push(g); }
  for (const a of seen.values()) {
    if (a.length > 1) {
      a.sort((x, y) => { const xs = bytes({ nativeValue: x.nativeValue ?? null, customValue: x.customValue ?? null }), ys = bytes({ nativeValue: y.nativeValue ?? null, customValue: y.customValue ?? null }); return xs < ys ? -1 : xs > ys ? 1 : 0; });
      a.forEach((g, i) => { const idx = out.indexOf(g); if (idx >= 0) out[idx] = { ...g, id: `${g.kind}:${g.subjectPath}#${i + 1}` }; });
    }
  }
  out.sort((x, y) => x.subjectPath < y.subjectPath ? -1 : x.subjectPath > y.subjectPath ? 1 : x.kind < y.kind ? -1 : x.kind > y.kind ? 1 : x.id < y.id ? -1 : x.id > y.id ? 1 : 0);
  return out;
}
