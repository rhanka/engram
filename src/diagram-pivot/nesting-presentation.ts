// Nesting presentation (typed-nesting r1 §4, §7): collapse is view state only, never a model facet,
// model key or subject key. A scene purely projects one view: folding hides descendants, exposed
// connectors project through the container retaining typed identity, unfolding restores occurrences.
import type { CodecDiagnostic, Refused } from "./port.js";
import { invalid, isRecord, refuse } from "./check-internal.js";
import { validatePivotDocument } from "./contract.js";
import type { PivotDocument, PivotValidation, PivotZone } from "./contract-fields.js";
import type { NestingCode } from "./nesting-codes.js";
import { compareCodePoints } from "./order.js";
import { subjectKeyOf } from "../status-confidence/annotation.js";
export interface NestingSceneEdgeEnd { readonly role: string; readonly occurrence: string; readonly via?: string; }
export interface NestingSceneEdge { readonly occurrence: string; readonly relation: string; readonly ends: readonly [NestingSceneEdgeEnd, NestingSceneEdgeEnd]; }
export interface NestingSceneControl { readonly occurrence: string; readonly side: "left"; readonly glyph: "+" | "−"; readonly action: "expand" | "collapse"; }
export interface NestingScene {
  readonly view: string; readonly visibleNodes: readonly string[]; readonly hiddenNodes: readonly string[];
  readonly controls: readonly NestingSceneControl[]; readonly visibleEdges: readonly NestingSceneEdge[];
  readonly hiddenEdges: readonly string[]; readonly zones: readonly PivotZone[];
}
export type NestingSceneResult = { readonly status: "ok"; readonly scene: NestingScene } | Refused;
export interface NestingSubjects { readonly occurrence: string; readonly relation?: string; readonly relationOccurrence?: string; }
export type NestingSubjectsResult = { readonly status: "ok"; readonly subjects: NestingSubjects } | Refused;
type Rec = Record<string, unknown>;
interface NodeRow { readonly occurrence: string; readonly parent?: string; readonly nestedBy?: string; readonly collapsed: boolean; readonly index: number; }
const diag = (code: NestingCode, path: string, message: string): CodecDiagnostic => ({ kind: "refused", code, message, path });
const nonBlank = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0; const avail = (keys: Iterable<string>): string => { const list = [...keys]; return list.length > 0 ? list.join(", ") : "none"; };
function sceneInner(value: unknown): NestingSceneResult {
  const diags: CodecDiagnostic[] = [];
  if (!isRecord(value)) return refuse([invalid("", "a view is an object")]);
  if (!nonBlank(value.view)) diags.push(invalid("view", "view is a non-blank string"));
  const nodesRaw = Array.isArray(value.nodes) ? value.nodes : []; if (!Array.isArray(value.nodes)) diags.push(invalid("nodes", "nodes is an array")); const edgesRaw = value.edges === undefined ? [] : value.edges; if (!Array.isArray(edgesRaw)) diags.push(invalid("edges", "edges is an array"));
  const nodes: NodeRow[] = []; const byOcc = new Map<string, NodeRow>();
  (Array.isArray(nodesRaw) ? nodesRaw : []).forEach((raw, i) => {
    const path = `nodes[${i}]`;
    if (!isRecord(raw)) { diags.push(invalid(path, "a view node is an object")); return; }
    if (!nonBlank(raw.occurrence) || !nonBlank(raw.entity)) { diags.push(invalid(path, "occurrence and entity are non-blank strings")); return; }
    if (raw.parent !== undefined && !nonBlank(raw.parent)) diags.push(invalid(`${path}.parent`, "parent is a non-blank string when present"));
    if (raw.nestedBy !== undefined && !nonBlank(raw.nestedBy)) diags.push(invalid(`${path}.nestedBy`, "nestedBy is a non-blank string when present"));
    if (raw.collapsed !== undefined && raw.collapsed !== true) diags.push(invalid(`${path}.collapsed`, "collapsed is true when present; omission opens the box"));
    if (byOcc.has(raw.occurrence)) { diags.push(diag("codec-nesting-invalid-tree", `${path}.occurrence`, `duplicate occurrence ${raw.occurrence} in view; available occurrences: ${avail(byOcc.keys())}`)); return; }
    const row: NodeRow = { occurrence: raw.occurrence, ...(nonBlank(raw.parent) ? { parent: raw.parent } : {}), ...(nonBlank(raw.nestedBy) ? { nestedBy: raw.nestedBy } : {}), collapsed: raw.collapsed === true, index: i };
    byOcc.set(row.occurrence, row); nodes.push(row);
  });
  const children = new Map<string, string[]>();
  for (const node of nodes) if (node.parent !== undefined) children.set(node.parent, [...(children.get(node.parent) ?? []), node.occurrence]);
  for (const node of nodes) {
    const path = `nodes[${node.index}]`;
    if (node.parent !== undefined && !byOcc.has(node.parent)) diags.push(diag("codec-nesting-invalid-tree", `${path}.parent`, `parent occurrence ${node.parent} is not in the view; available occurrences: ${avail(byOcc.keys())}`));
    if (node.nestedBy !== undefined && node.parent === undefined) diags.push(diag("codec-nesting-invalid-tree", `${path}.nestedBy`, `nestedBy ${node.nestedBy} has no parent occurrence in the view; available occurrences: ${avail(byOcc.keys())}`));
    if (node.collapsed && (children.get(node.occurrence) ?? []).length === 0) diags.push(diag("codec-nesting-invalid-tree", `${path}.collapsed`, `occurrence ${node.occurrence} is folded but contains no child in the view; a folded leaf refuses; available occurrences: ${avail(byOcc.keys())}`));
  }
  const reported = new Set<string>();
  for (const node of nodes) {
    const chain: string[] = []; const at = new Map<string, number>(); let cur: string | undefined = node.occurrence;
    while (cur !== undefined && byOcc.has(cur)) { if (at.has(cur)) { for (const m of chain.slice(at.get(cur))) if (!reported.has(m)) { reported.add(m); diags.push(diag("codec-nesting-invalid-tree", `nodes[${byOcc.get(m)!.index}].parent`, `parent forest contains a cycle through ${chain.slice(at.get(m)).join(" to ")}`)); } break; } at.set(cur, chain.length); chain.push(cur); cur = byOcc.get(cur)?.parent; }
  }
  const hiddenOf = (occ: string): boolean => { const seen = new Set<string>(); let cur = byOcc.get(occ)?.parent; while (cur !== undefined && byOcc.has(cur) && !seen.has(cur)) { seen.add(cur); if (byOcc.get(cur)!.collapsed) return true; cur = byOcc.get(cur)?.parent; } return false; };
  const visibleAncestorOf = (occ: string): string => { const seen = new Set<string>(); let cur = byOcc.get(occ)?.parent; while (cur !== undefined && byOcc.has(cur) && !seen.has(cur)) { seen.add(cur); if (!hiddenOf(cur)) return cur; cur = byOcc.get(cur)?.parent; } return occ; };
  const visibleEdges: NestingSceneEdge[] = []; const hiddenEdges: string[] = []; const seenEdges = new Set<string>();
  (Array.isArray(edgesRaw) ? edgesRaw : []).forEach((raw, i) => {
    const path = `edges[${i}]`;
    if (!isRecord(raw) || !nonBlank(raw.occurrence) || !nonBlank(raw.relation) || !Array.isArray(raw.ends) || raw.ends.length !== 2) { diags.push(invalid(path, "a view edge carries an occurrence, a relation and two ends")); return; }
    if (seenEdges.has(raw.occurrence) || byOcc.has(raw.occurrence)) { diags.push(diag("codec-nesting-invalid-tree", `${path}.occurrence`, `duplicate occurrence ${raw.occurrence} in view; available occurrences: ${avail(byOcc.keys())}`)); return; }
    seenEdges.add(raw.occurrence);
    const ends: NestingSceneEdgeEnd[] = []; let ok = true;
    raw.ends.forEach((end, k) => {
      if (!isRecord(end) || !nonBlank(end.role) || !nonBlank(end.occurrence)) { diags.push(invalid(`${path}.ends[${k}]`, "an edge end carries a role and an occurrence")); ok = false; return; }
      if (!byOcc.has(end.occurrence)) { diags.push(diag("codec-nesting-invalid-tree", `${path}.ends[${k}].occurrence`, `edge end occurrence ${end.occurrence} is not in the view; available occurrences: ${avail(byOcc.keys())}`)); ok = false; return; }
      ends.push(hiddenOf(end.occurrence) ? { role: end.role, occurrence: visibleAncestorOf(end.occurrence), via: end.occurrence } : { role: end.role, occurrence: end.occurrence });
    });
    if (!ok || ends.length !== 2) return;
    if (hiddenOf((raw.ends[0] as Rec).occurrence as string) && hiddenOf((raw.ends[1] as Rec).occurrence as string) && ends[0]!.occurrence === ends[1]!.occurrence) hiddenEdges.push(raw.occurrence);
    else visibleEdges.push({ occurrence: raw.occurrence, relation: raw.relation, ends: [ends[0]!, ends[1]!] });
  });
  const zones: PivotZone[] = [];
  if (value.zones !== undefined) {
    if (!Array.isArray(value.zones)) diags.push(invalid("zones", "zones is an array"));
    else value.zones.forEach((raw, i) => {
      const path = `zones[${i}]`;
      if (!isRecord(raw) || !nonBlank(raw.zone) || !Array.isArray(raw.members)) { diags.push(invalid(path, "a zone carries a zone id and members")); return; }
      if (raw.label !== undefined && typeof raw.label !== "string") diags.push(invalid(`${path}.label`, "a zone label is a string"));
      const members: string[] = [];
      raw.members.forEach((m) => { if (!nonBlank(m) || !byOcc.has(m)) diags.push(diag("codec-nesting-invalid-tree", `${path}.members`, `zone ${raw.zone as string} member ${String(m)} is not an occurrence in the view; available occurrences: ${avail(byOcc.keys())}`)); else members.push(m); });
      zones.push({ zone: raw.zone, ...(typeof raw.label === "string" ? { label: raw.label } : {}), members });
    });
  }
  if (diags.length > 0) return refuse(diags);
  const controls = nodes.filter((n) => !hiddenOf(n.occurrence) && (children.get(n.occurrence) ?? []).length > 0).map((n): NestingSceneControl => ({ occurrence: n.occurrence, side: "left", glyph: n.collapsed ? "+" : "−", action: n.collapsed ? "expand" : "collapse" }));
  return { status: "ok", scene: { view: value.view as string, visibleNodes: nodes.filter((n) => !hiddenOf(n.occurrence)).map((n) => n.occurrence), hiddenNodes: nodes.filter((n) => hiddenOf(n.occurrence)).map((n) => n.occurrence), controls, visibleEdges, hiddenEdges, zones } };
}
/** Projects one view to its rendered scene under its collapse flags; the input is never mutated. */
export function projectNestingScene(view: unknown): NestingSceneResult {
  try { return sceneInner(view); } catch { return refuse([invalid("", "nesting scene could not be projected")]); }
}
/** Folds or reopens one containing node in one view; the model facet and geometry are untouched. */
export function setNestingCollapsed(pivot: unknown, viewId: unknown, occurrence: unknown, collapsed: unknown): PivotValidation {
  try {
    if (!nonBlank(viewId)) return refuse([invalid("viewId", "viewId is a non-blank string")]); if (!nonBlank(occurrence)) return refuse([invalid("occurrence", "occurrence is a non-blank string")]);
    if (typeof collapsed !== "boolean") return refuse([invalid("collapsed", "collapsed is a boolean")]);
    const validated = validatePivotDocument(pivot); if (validated.status === "refused") return validated;
    const clone = structuredClone(validated.pivot) as PivotDocument;
    const vi = clone.views.findIndex((v) => v.view === viewId);
    if (vi < 0) return refuse([diag("codec-nesting-invalid-tree", "viewId", `view ${viewId} is not in the document; available views: ${avail(clone.views.map((v) => v.view))}`)]);
    const view = clone.views[vi]!; const ni = view.nodes.findIndex((n) => n.occurrence === occurrence);
    if (ni < 0) return refuse([diag("codec-nesting-invalid-tree", `views[${vi}].nodes`, `occurrence ${occurrence} is not in view ${viewId}; available occurrences: ${avail(view.nodes.map((n) => n.occurrence))}`)]);
    if (collapsed && !view.nodes.some((n) => n.parent === occurrence)) return refuse([diag("codec-nesting-invalid-tree", `views[${vi}].nodes[${ni}].collapsed`, `occurrence ${occurrence} contains no child in view ${viewId}, so it cannot fold; a folded leaf refuses; available occurrences: ${avail(view.nodes.map((n) => n.occurrence))}`)]);
    const node = view.nodes[ni] as unknown as Rec;
    if (collapsed) node.collapsed = true; else delete node.collapsed;
    return validatePivotDocument(clone);
  } catch { return refuse([invalid("", "collapse could not be applied")]); }
}
/** The §7 subjects of a nested child: relation key for the fact, occurrence key for the presentation. */
export function nestingSubjects(pivot: unknown, viewId: unknown, occurrence: unknown): NestingSubjectsResult {
  try {
    if (!nonBlank(viewId)) return refuse([invalid("viewId", "viewId is a non-blank string")]); if (!nonBlank(occurrence)) return refuse([invalid("occurrence", "occurrence is a non-blank string")]);
    const validated = validatePivotDocument(pivot); if (validated.status === "refused") return validated;
    const doc = validated.pivot; const view = doc.views.find((v) => v.view === viewId);
    if (view === undefined) return refuse([diag("codec-nesting-invalid-tree", "viewId", `view ${viewId} is not in the document; available views: ${avail(doc.views.map((v) => v.view))}`)]);
    const node = view.nodes.find((n) => n.occurrence === occurrence);
    if (node === undefined) return refuse([diag("codec-nesting-invalid-tree", "occurrence", `occurrence ${occurrence} is not in view ${viewId}; available occurrences: ${avail(view.nodes.map((n) => n.occurrence))}`)]);
    const viewKey = subjectKeyOf("view", viewId);
    const occKey = viewKey.ok ? subjectKeyOf("occurrence", occurrence, { parent: viewKey.value, kind: "entity", id: occurrence }) : viewKey;
    if (!occKey.ok) return refuse([invalid("occurrence", "the child occurrence subject key could not be built")]);
    const relKey = node.nestedBy === undefined ? undefined : subjectKeyOf("relation", node.nestedBy);
    if (relKey !== undefined && !relKey.ok) return refuse([invalid("nestedBy", "the nesting relation subject key could not be built")]);
    const edge = node.nestedBy === undefined || node.parent === undefined ? undefined : view.edges.filter((e) => e.relation === node.nestedBy && e.ends.some((en) => en.occurrence === occurrence) && e.ends.some((en) => en.occurrence === node.parent)).sort((a, b) => compareCodePoints(a.occurrence, b.occurrence))[0];
    const relOcc = edge === undefined || !viewKey.ok ? undefined : subjectKeyOf("occurrence", edge.occurrence, { parent: viewKey.value, kind: "relation", id: edge.occurrence });
    return { status: "ok", subjects: { occurrence: occKey.value, ...(relKey === undefined ? {} : { relation: relKey.value }), ...(relOcc?.ok ? { relationOccurrence: relOcc.value } : {}) } };
  } catch { return refuse([invalid("", "nesting subjects could not be derived")]); }
}
