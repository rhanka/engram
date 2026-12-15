// The carrier payload contains record and occurrence structure. Layout is in placements.
// The 0.2.0 view payload also preserves nesting parentage, relation keys, zones and collapse, and the model
// payload may carry relation profile and type (typed-nesting r1 §1, §6); every field stays optional.
import { isRecord } from "./check-internal.js";
import { mismatch } from "./carrier-types.js";
import { sortDiagnostics } from "./order.js";
import type { CodecDiagnostic, Diags } from "./port.js";
import type { PivotRelationEnd, PivotView, PivotViewEdge, PivotZone } from "./contract-fields.js";
type SemanticEnd = Pick<PivotRelationEnd, "role" | "entity">;
export interface CarrierSemanticSubgraph {
  readonly entities: readonly { readonly id: string; readonly name: string }[];
  readonly relations: readonly { readonly id: string; readonly name?: string; readonly profile?: string; readonly type?: string; readonly ends: readonly [SemanticEnd, SemanticEnd] }[];
}
/** One nesting fact of the view payload, keyed by the carrier node address. */
export interface CarrierNestingNode { readonly occurrence: string; readonly parent?: string; readonly nestedBy?: string; readonly collapsed?: true; }
export interface CarrierViewDocument {
  readonly viewId: string; readonly nodes: readonly string[]; readonly edges?: readonly PivotViewEdge[];
  readonly nesting?: readonly CarrierNestingNode[]; readonly zones?: readonly PivotZone[];
}
export type CarrierNestingAcceptance = { readonly status: "ok" } | { readonly status: "unverified"; readonly diagnostics: Diags };
function hasFields(value: unknown, fields: readonly string[]): value is Record<string, unknown> { return isRecord(value) && Object.keys(value).every((key) => fields.includes(key)); }
function identifier(value: unknown): value is string { return typeof value === "string" && value.trim().length > 0; }
function validEnds(value: unknown, target: "entity" | "occurrence"): boolean {
  return Array.isArray(value) && value.length === 2 && value.every((end) => hasFields(end, ["role", target]) && identifier(end.role) && identifier(end[target]));
}
export function validSemanticSubgraph(value: unknown): value is CarrierSemanticSubgraph {
  return hasFields(value, ["entities", "relations"]) && Array.isArray(value.entities)
    && value.entities.every((entity) => hasFields(entity, ["id", "name"]) && identifier(entity.id) && typeof entity.name === "string")
    && Array.isArray(value.relations)
    && value.relations.every((relation) => hasFields(relation, ["id", "name", "ends", "profile", "type"]) && identifier(relation.id)
      && (relation.name === undefined || typeof relation.name === "string") && (relation.profile === undefined || identifier(relation.profile))
      && (relation.type === undefined || identifier(relation.type)) && validEnds(relation.ends, "entity"));
}
function validNestingNode(value: unknown): value is CarrierNestingNode {
  return hasFields(value, ["occurrence", "parent", "nestedBy", "collapsed"]) && identifier(value.occurrence)
    && (value.parent === undefined || identifier(value.parent)) && (value.nestedBy === undefined || identifier(value.nestedBy)) && (value.collapsed === undefined || value.collapsed === true);
}
function validZone(value: unknown): value is PivotZone {
  return hasFields(value, ["zone", "label", "members"]) && identifier(value.zone) && (value.label === undefined || typeof value.label === "string") && Array.isArray(value.members) && value.members.every(identifier);
}
export function validViewDocument(value: unknown): value is CarrierViewDocument {
  return hasFields(value, ["viewId", "nodes", "edges", "nesting", "zones"]) && identifier(value.viewId)
    && Array.isArray(value.nodes) && value.nodes.every(identifier)
    && (value.edges === undefined || (Array.isArray(value.edges) && value.edges.every((edge) => hasFields(edge, ["occurrence", "relation", "ends"]) && identifier(edge.occurrence) && identifier(edge.relation) && validEnds(edge.ends, "occurrence"))))
    && (value.nesting === undefined || (Array.isArray(value.nesting) && value.nesting.every(validNestingNode)))
    && (value.zones === undefined || (Array.isArray(value.zones) && value.zones.every(validZone)));
}
function factOf(occurrence: string, parent: unknown, nestedBy: unknown, collapsed: unknown): CarrierNestingNode | undefined {
  if ((parent !== undefined && !identifier(parent)) || (nestedBy !== undefined && !identifier(nestedBy)) || (collapsed !== undefined && collapsed !== true)) return undefined;
  return { occurrence, ...(parent === undefined ? {} : { parent }), ...(nestedBy === undefined ? {} : { nestedBy }), ...(collapsed === true ? { collapsed: true as const } : {}) };
}
/** Normalises nesting facts from a pivot view or a carrier view document; undefined when unreadable. */
export function nestingFactsOf(value: unknown): readonly CarrierNestingNode[] | undefined {
  if (!isRecord(value)) return undefined;
  const rows: CarrierNestingNode[] = []; const seen = new Set<string>();
  const push = (fact: CarrierNestingNode | undefined): boolean => {
    if (fact === undefined || seen.has(fact.occurrence)) return false;
    seen.add(fact.occurrence);
    if (fact.parent !== undefined || fact.nestedBy !== undefined || fact.collapsed !== undefined) rows.push(fact);
    return true;
  };
  if (value.nesting !== undefined) {
    if (!Array.isArray(value.nesting)) return undefined;
    for (const entry of value.nesting) { if (!validNestingNode(entry) || !push(factOf(entry.occurrence, entry.parent, entry.nestedBy, entry.collapsed))) return undefined; }
  } else if (Array.isArray(value.nodes) && value.nodes.every((n) => typeof n === "string")) {
    // A carrier view document without a nesting payload carries no facts.
  } else if (Array.isArray(value.nodes)) {
    for (const node of value.nodes) { if (!isRecord(node) || !identifier(node.occurrence) || !push(factOf(node.occurrence, node.parent, node.nestedBy, node.collapsed))) return undefined; }
  } else return undefined;
  return rows.sort((a, b) => (a.occurrence < b.occurrence ? -1 : a.occurrence > b.occurrence ? 1 : 0));
}
function zonesOf(value: unknown): readonly PivotZone[] | undefined {
  if (!isRecord(value) || value.zones === undefined) return [];
  if (!Array.isArray(value.zones)) return undefined;
  const zones: PivotZone[] = [];
  for (const zone of value.zones) { if (!validZone(zone)) return undefined; zones.push({ zone: zone.zone, ...(zone.label === undefined ? {} : { label: zone.label }), members: [...zone.members] }); }
  return zones.sort((a, b) => (a.zone < b.zone ? -1 : a.zone > b.zone ? 1 : 0));
}
/** Builds the carrier view document carrying a pivot view's nesting facts and zones. */
export function withCarrierNesting(viewDocument: CarrierViewDocument, view: PivotView): CarrierViewDocument {
  try {
    const nesting = nestingFactsOf(view); const zones = zonesOf(view);
    const rebuilt = { ...viewDocument }; delete rebuilt.nesting; delete rebuilt.zones;
    return { ...rebuilt, ...(nesting !== undefined && nesting.length > 0 ? { nesting } : {}), ...(zones !== undefined && zones.length > 0 ? { zones } : {}) };
  } catch { return viewDocument; }
}
const shown = (v: string | true | undefined): string => (v === undefined ? "absent" : String(v));
/** The shared §6 acceptance contract codecs consume: parentage, relation keys, collapse and zones must match. */
export function acceptCarrierNesting(expected: unknown, actual: unknown): CarrierNestingAcceptance {
  try {
    const exp = nestingFactsOf(expected); const act = nestingFactsOf(actual);
    if (exp === undefined || act === undefined) return { status: "unverified", diagnostics: sortDiagnostics([mismatch("view.nesting", "nesting facts could not be read from the expected or actual view")]) };
    const diagnostics: CodecDiagnostic[] = []; const actByOcc = new Map(act.map((f) => [f.occurrence, f])); const expByOcc = new Map(exp.map((f) => [f.occurrence, f]));
    for (const occ of [...new Set([...expByOcc.keys(), ...actByOcc.keys()])].sort()) {
      const e = expByOcc.get(occ); const a = actByOcc.get(occ);
      if (e === undefined || a === undefined) { diagnostics.push(mismatch(`view.nesting.${occ}`, `nesting for ${occ} is present on one side only`)); continue; }
      for (const field of ["parent", "nestedBy", "collapsed"] as const) if (e[field] !== a[field]) diagnostics.push(mismatch(`view.nesting.${occ}.${field}`, `nesting ${field} for ${occ} changed from ${shown(e[field])} to ${shown(a[field])}`));
    }
    const expZones = zonesOf(expected); const actZones = zonesOf(actual);
    if (expZones === undefined || actZones === undefined) diagnostics.push(mismatch("view.zones", "zones could not be read from the expected or actual view"));
    else if (JSON.stringify(expZones) !== JSON.stringify(actZones)) diagnostics.push(mismatch("view.zones", "zones changed between the expected and actual view"));
    return diagnostics.length === 0 ? { status: "ok" } : { status: "unverified", diagnostics: sortDiagnostics(diagnostics) };
  } catch { return { status: "unverified", diagnostics: sortDiagnostics([mismatch("view.nesting", "nesting could not be accepted")]) }; }
}
