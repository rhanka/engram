// E5a: namespace-aware BPMN DI XML reader. Splits BPMNDiagram children from the semantic
// definitions (delegating semantic validation to D1) and projects each plane into the E2/E1
// view shape so readDiEdges/readDiShapes remain the single source of truth for DI validation.
import { readXml, type XmlAttribute, type XmlElement, type XmlNode } from "../diagram-pivot/xml-read.js";
import { LinkedRefusal } from "../retrieval/linked/refusal.js";
import { indexSemanticTree, type SemanticIndex } from "../sheet-ontology/bpmn-comparison/semantic-index.js";
import { readDiEdges, type DiEdgeRefusal, type EdgeView } from "./di-edges.js";
import { BPMN_DI_ROOT_XMLNS, BPMN_XML_NAMESPACE, XSI_XML_NAMESPACE } from "./nx.js";
import { readBpmnXmlElement, type BpmnXmlReadOptions, type BpmnXmlRefusalCode } from "./xml-read.js";
import { assignRefusalDetail, type BpmnRefusalDetail } from "./xml-refusal.js";

export type DiXmlRefusalReason = BpmnXmlRefusalCode | DiEdgeRefusal["reason"] | "layout-conflict";
export class DiXmlRefusal extends LinkedRefusal {
  readonly ok = false; declare readonly code: "invalid_input"; declare readonly path?: string; declare readonly rule?: string;
  /** X1: the D1 reader and XML parser refusals carry their `path`/`message`/`rule`; DI refusals stay the bare reason. */
  constructor(readonly reason: DiXmlRefusalReason, detail: BpmnRefusalDetail = {}) { super("invalid_input"); assignRefusalDetail(this, detail); }
}
export type BpmnDiXmlReadResult = { readonly ok: true; readonly tree: Record<string, unknown>; readonly model: SemanticIndex; readonly views: readonly EdgeView[] } | DiXmlRefusal;

const BPMNDI_NS = BPMN_DI_ROOT_XMLNS["xmlns:bpmndi"]!, DC_NS = BPMN_DI_ROOT_XMLNS["xmlns:dc"]!, DI_NS = BPMN_DI_ROOT_XMLNS["xmlns:di"]!, DI_URIS = [BPMNDI_NS, DC_NS, DI_NS];
const REAL = /^[+-]?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?$/;
class Stop { constructor(readonly reason: DiXmlRefusalReason) {} }
function stop(reason: DiXmlRefusalReason): never { throw new Stop(reason); }
const localName = (name: string): string => name.slice(name.lastIndexOf(":") + 1);
const isTag = (el: XmlElement, ns: string, local: string): boolean => el.namespaceURI === ns && localName(el.name) === local;
const real = (raw: string | undefined): number => raw !== undefined && REAL.test(raw) ? Number(raw) : Number.NaN;
const bool = (raw: string): boolean | string => raw === "true" ? true : raw === "false" ? false : raw;

function attrsOf(el: XmlElement, allowed: readonly string[], code: DiXmlRefusalReason, points?: ReadonlySet<string>): Record<string, string> {
  const out: Record<string, string> = Object.create(null);
  for (const a of el.attributes) {
    if (points && a.namespaceURI === XSI_XML_NAMESPACE && localName(a.name) === "type" && points.has(a.value)) continue;
    if (!allowed.includes(a.name)) stop(code);
    out[a.name] = a.value;
  }
  return out;
}
function elementsOf(el: XmlElement, code: DiXmlRefusalReason): XmlElement[] {
  const out: XmlElement[] = [];
  for (const c of el.children) { if (typeof c === "string") { if (c.trim() !== "") stop(code); } else out.push(c); }
  return out;
}
function readBounds(el: XmlElement): Record<string, number> {
  const a = attrsOf(el, ["x", "y", "width", "height"], "invalid-bounds");
  if (elementsOf(el, "invalid-bounds").length > 0) stop("invalid-bounds");
  return { x: real(a.x), y: real(a.y), width: real(a.width), height: real(a.height) };
}
function readWaypoint(el: XmlElement, points: ReadonlySet<string>): Record<string, number> {
  const a = attrsOf(el, ["x", "y"], "invalid-route", points);
  if (elementsOf(el, "invalid-route").length > 0) stop("invalid-route");
  return { x: real(a.x), y: real(a.y) };
}
function readLabel(el: XmlElement, ownerCode: "invalid-shape" | "invalid-edge"): Record<string, unknown> {
  const a = attrsOf(el, ["id"], ownerCode);
  let bounds: Record<string, number> | undefined;
  for (const c of elementsOf(el, ownerCode)) {
    if (!isTag(c, DC_NS, "Bounds")) stop(ownerCode);
    if (bounds !== undefined) stop("layout-conflict");
    bounds = readBounds(c);
  }
  return { ...(a.id === undefined ? {} : { id: a.id }), ...(bounds === undefined ? {} : { bounds }) };
}
function readShape(el: XmlElement, model: SemanticIndex) {
  const a = attrsOf(el, ["id", "bpmnElement", "isHorizontal", "isExpanded", "isMarkerVisible"], "invalid-shape");
  let box: Record<string, number> | undefined, label: Record<string, unknown> | undefined;
  for (const c of elementsOf(el, "invalid-shape")) {
    if (isTag(c, DC_NS, "Bounds")) { if (box !== undefined) stop("layout-conflict"); box = readBounds(c); }
    else if (isTag(c, BPMNDI_NS, "BPMNLabel")) { if (label !== undefined) stop("layout-conflict"); label = readLabel(c, "invalid-shape"); }
    else stop("invalid-shape");
  }
  const bpmnDi: Record<string, unknown> = { id: a.id };
  if (a.isHorizontal !== undefined) bpmnDi.isHorizontal = bool(a.isHorizontal);
  if (a.isExpanded !== undefined) bpmnDi.isExpanded = bool(a.isExpanded);
  if (a.isMarkerVisible !== undefined) bpmnDi.isMarkerVisible = bool(a.isMarkerVisible);
  if (label !== undefined) bpmnDi.label = label;
  return { entity: model.byId.get(a.bpmnElement ?? "")?.recordId, box, bpmnDi };
}
function readEdge(el: XmlElement, model: SemanticIndex, points: ReadonlySet<string>) {
  const a = attrsOf(el, ["id", "bpmnElement"], "invalid-edge");
  const waypoints: Record<string, number>[] = []; let label: Record<string, unknown> | undefined;
  for (const c of elementsOf(el, "invalid-edge")) {
    if (isTag(c, DI_NS, "waypoint")) waypoints.push(readWaypoint(c, points));
    else if (isTag(c, BPMNDI_NS, "BPMNLabel")) { if (label !== undefined) stop("layout-conflict"); label = readLabel(c, "invalid-edge"); }
    else stop("invalid-edge");
  }
  return { relation: model.byId.get(a.bpmnElement ?? "")?.recordId, waypoints, bpmnDi: { id: a.id, ...(label === undefined ? {} : { label }) } };
}
function readDiagram(el: XmlElement, model: SemanticIndex, points: ReadonlySet<string>) {
  const a = attrsOf(el, ["id"], "invalid-view"); let plane: XmlElement | undefined;
  for (const c of elementsOf(el, "invalid-view")) {
    if (!isTag(c, BPMNDI_NS, "BPMNPlane")) stop("invalid-view");
    if (plane !== undefined) stop("layout-conflict");
    plane = c;
  }
  if (plane === undefined) stop("invalid-plane");
  const pa = attrsOf(plane, ["id", "bpmnElement"], "invalid-plane");
  const shapes: unknown[] = [], edges: unknown[] = [], elementOrder: unknown[] = [];
  for (const c of elementsOf(plane, "invalid-plane")) {
    if (isTag(c, BPMNDI_NS, "BPMNShape")) { const s = readShape(c, model); shapes.push(s); elementOrder.push(s.bpmnDi.id); }
    else if (isTag(c, BPMNDI_NS, "BPMNEdge")) { const e = readEdge(c, model, points); edges.push(e); elementOrder.push(e.bpmnDi.id); }
    else stop("invalid-plane");
  }
  return { viewId: a.id, layoutMode: "manual", bpmnDi: { planeId: pa.id, planeElement: model.byId.get(pa.bpmnElement ?? "")?.recordId, elementOrder }, shapes, edges };
}

/** Reads BPMN 2.0 XML with optional BPMNDI planes into the normalized semantic tree and validated E2 views. */
export function readBpmnDiXml(bytes: Uint8Array, options?: BpmnXmlReadOptions): BpmnDiXmlReadResult {
  try {
    const parsed = readXml(bytes);
    if (parsed.status === "refused") {
      const first = parsed.diagnostics[0]!;
      return new DiXmlRefusal(first.code === "codec-read-forbidden" ? "external-entity" : "malformed-xml", { path: first.path ?? "xml", message: first.message });
    }
    const diagrams: XmlElement[] = [], semanticChildren: XmlNode[] = [];
    if (isTag(parsed.root, BPMN_XML_NAMESPACE, "definitions")) {
      for (const c of parsed.root.children) {
        if (typeof c !== "string" && isTag(c, BPMNDI_NS, "BPMNDiagram")) diagrams.push(c);
        else semanticChildren.push(c);
      }
    }
    // A root declaration of a DI namespace URI is admitted under any prefix; `<prefix>:Point` then names dc:Point.
    const diDecl = (a: XmlAttribute) => a.name.startsWith("xmlns:") && DI_URIS.includes(a.value);
    const points = new Set(parsed.root.attributes.filter(a => diDecl(a) && a.value === DC_NS).map(a => `${a.name.slice(6)}:Point`));
    const semanticRoot = { ...parsed.root, attributes: parsed.root.attributes.filter(a => !diDecl(a)), children: semanticChildren };
    const sem = readBpmnXmlElement(diagrams.length === 0 ? parsed.root : semanticRoot, options);
    if (!sem.ok) return new DiXmlRefusal(sem.code, sem);
    const model = indexSemanticTree(sem.tree);
    if (diagrams.length === 0) return { ok: true, tree: sem.tree, model, views: [] };
    const di = readDiEdges(model, diagrams.map(d => readDiagram(d, model, points)));
    return di.ok ? { ok: true, tree: sem.tree, model, views: di.views } : new DiXmlRefusal(di.reason);
  } catch (error) {
    try { if (error instanceof Stop) return new DiXmlRefusal(error.reason); } catch { /* untrusted throw */ }
    return new DiXmlRefusal("internal-error");
  }
}
