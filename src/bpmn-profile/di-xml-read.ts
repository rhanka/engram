// E5a: namespace-aware BPMN DI XML reader. Splits BPMNDiagram children from the semantic
// definitions (delegating semantic validation to D1) and projects each plane into the E2/E1
// view shape so readDiEdges/readDiShapes remain the single source of truth for DI validation.
import { readXml, type XmlAttribute, type XmlElement, type XmlNode } from "../diagram-pivot/xml-read.js";
import { LinkedRefusal } from "../retrieval/linked/refusal.js";
import { indexSemanticTree, type SemanticIndex } from "../sheet-ontology/bpmn-comparison/semantic-index.js";
import { readDiEdges, type DiEdgeRefusal, type EdgeView } from "./di-edges.js"; import { nestedPath, type DiAt } from "./di-shapes.js";
import { BPMN_DI_ROOT_XMLNS, BPMN_XML_NAMESPACE, XSI_XML_NAMESPACE } from "./nx.js";
import { getTreeIndex } from "./tree-index.js";
import { readBpmnXmlElement, type BpmnXmlReadOptions, type BpmnXmlRefusalCode } from "./xml-read.js";
import { assignRefusalDetail, type BpmnRefusalDetail } from "./xml-refusal.js";

export type DiXmlRefusalReason = BpmnXmlRefusalCode | DiEdgeRefusal["reason"] | "layout-conflict";
export class DiXmlRefusal extends LinkedRefusal {
  readonly ok = false; declare readonly code: "invalid_input"; declare readonly path?: string; declare readonly rule?: string;
  /** X1: the D1 reader and XML parser refusals carry their `path`/`message`/`rule`; X2: a DI refusal carries the `path`
   *  (`$.diagrams[d].plane.planeElement[k]…`, bpmn-moddle property names) and `message` of the offending DI element. */
  constructor(readonly reason: DiXmlRefusalReason, detail: BpmnRefusalDetail = {}) { super("invalid_input"); assignRefusalDetail(this, detail); }
}
export type BpmnDiXmlReadResult = { readonly ok: true; readonly tree: Record<string, unknown>; readonly model: SemanticIndex; readonly views: readonly EdgeView[] } | DiXmlRefusal;

const BPMNDI_NS = BPMN_DI_ROOT_XMLNS["xmlns:bpmndi"]!, DC_NS = BPMN_DI_ROOT_XMLNS["xmlns:dc"]!, DI_NS = BPMN_DI_ROOT_XMLNS["xmlns:di"]!, DI_URIS = [BPMNDI_NS, DC_NS, DI_NS];
const REAL = /^[+-]?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?$/;
class Stop { constructor(readonly reason: DiXmlRefusalReason, readonly path: string, readonly message: string) {} }
function stop(reason: DiXmlRefusalReason, path: string, message: string): never { throw new Stop(reason, path, message); }
interface Paths { readonly shapes: string[]; readonly edges: string[] }
const localName = (name: string): string => name.slice(name.lastIndexOf(":") + 1);
const isTag = (el: XmlElement, ns: string, local: string): boolean => el.namespaceURI === ns && localName(el.name) === local;
const real = (raw: string | undefined): number => raw !== undefined && REAL.test(raw) ? Number(raw) : Number.NaN;
const bool = (raw: string): boolean | string => raw === "true" ? true : raw === "false" ? false : raw;

function attrsOf(el: XmlElement, path: string, allowed: readonly string[], code: DiXmlRefusalReason, points?: ReadonlySet<string>): Record<string, string> {
  const out: Record<string, string> = Object.create(null);
  for (const a of el.attributes) {
    if (points && a.namespaceURI === XSI_XML_NAMESPACE && localName(a.name) === "type" && points.has(a.value)) continue;
    if (!allowed.includes(a.name)) stop(code, path, `${localName(el.name)} does not admit attribute ${a.name}`);
    out[a.name] = a.value;
  }
  return out;
}
function elementsOf(el: XmlElement, path: string, code: DiXmlRefusalReason): XmlElement[] {
  const out: XmlElement[] = [];
  for (const c of el.children) { if (typeof c === "string") { if (c.trim() !== "") stop(code, path, `${localName(el.name)} holds text`); } else out.push(c); }
  return out;
}
const foreign = (el: XmlElement, c: XmlElement, path: string, code: DiXmlRefusalReason): never => stop(code, path, `${localName(el.name)} does not admit ${localName(c.name)}`);
const twice = (c: XmlElement, path: string): never => stop("layout-conflict", path, `${localName(c.name)} appears twice`);
function readBounds(el: XmlElement, path: string): Record<string, number> {
  const a = attrsOf(el, path, ["x", "y", "width", "height"], "invalid-bounds");
  if (elementsOf(el, path, "invalid-bounds").length > 0) stop("invalid-bounds", path, "Bounds holds a child element");
  return { x: real(a.x), y: real(a.y), width: real(a.width), height: real(a.height) };
}
function readWaypoint(el: XmlElement, path: string, points: ReadonlySet<string>): Record<string, number> {
  const a = attrsOf(el, path, ["x", "y"], "invalid-route", points);
  if (elementsOf(el, path, "invalid-route").length > 0) stop("invalid-route", path, "waypoint holds a child element");
  return { x: real(a.x), y: real(a.y) };
}
function readLabel(el: XmlElement, path: string, ownerCode: "invalid-shape" | "invalid-edge"): Record<string, unknown> {
  const a = attrsOf(el, path, ["id"], ownerCode);
  let bounds: Record<string, number> | undefined;
  for (const c of elementsOf(el, path, ownerCode)) {
    if (!isTag(c, DC_NS, "Bounds")) foreign(el, c, path, ownerCode);
    if (bounds !== undefined) twice(c, `${path}.bounds`);
    bounds = readBounds(c, `${path}.bounds`);
  }
  return { ...(a.id === undefined ? {} : { id: a.id }), ...(bounds === undefined ? {} : { bounds }) };
}
function readShape(el: XmlElement, path: string, model: SemanticIndex) {
  const a = attrsOf(el, path, ["id", "bpmnElement", "isHorizontal", "isExpanded", "isMarkerVisible"], "invalid-shape");
  let box: Record<string, number> | undefined, label: Record<string, unknown> | undefined;
  for (const c of elementsOf(el, path, "invalid-shape")) {
    if (isTag(c, DC_NS, "Bounds")) { if (box !== undefined) twice(c, `${path}.bounds`); box = readBounds(c, `${path}.bounds`); }
    else if (isTag(c, BPMNDI_NS, "BPMNLabel")) { if (label !== undefined) twice(c, `${path}.label`); label = readLabel(c, `${path}.label`, "invalid-shape"); }
    else foreign(el, c, path, "invalid-shape");
  }
  const bpmnDi: Record<string, unknown> = { id: a.id };
  for (const flag of ["isHorizontal", "isExpanded", "isMarkerVisible"]) if (a[flag] !== undefined) bpmnDi[flag] = bool(a[flag]!);
  if (label !== undefined) bpmnDi.label = label;
  return { entity: model.byId.get(a.bpmnElement ?? "")?.recordId, box, bpmnDi };
}
function readEdge(el: XmlElement, path: string, model: SemanticIndex, points: ReadonlySet<string>) {
  const a = attrsOf(el, path, ["id", "bpmnElement"], "invalid-edge");
  const waypoints: Record<string, number>[] = []; let label: Record<string, unknown> | undefined;
  for (const c of elementsOf(el, path, "invalid-edge")) {
    if (isTag(c, DI_NS, "waypoint")) waypoints.push(readWaypoint(c, `${path}.waypoint[${waypoints.length}]`, points));
    else if (isTag(c, BPMNDI_NS, "BPMNLabel")) { if (label !== undefined) twice(c, `${path}.label`); label = readLabel(c, `${path}.label`, "invalid-edge"); }
    else foreign(el, c, path, "invalid-edge");
  }
  return { relation: model.byId.get(a.bpmnElement ?? "")?.recordId, waypoints, bpmnDi: { id: a.id, ...(label === undefined ? {} : { label }) } };
}
/** di:Diagram attributes (DI.xsd `Diagram`): id, name, documentation, resolution; the last three ride on the plane record. */
function readDiagram(el: XmlElement, path: string, model: SemanticIndex, points: ReadonlySet<string>, paths: Paths) {
  const a = attrsOf(el, path, ["id", "name", "documentation", "resolution"], "invalid-view"), planePath = `${path}.plane`; let plane: XmlElement | undefined;
  for (const c of elementsOf(el, path, "invalid-view")) {
    if (!isTag(c, BPMNDI_NS, "BPMNPlane")) foreign(el, c, path, "invalid-view");
    if (plane !== undefined) twice(c, planePath);
    plane = c;
  }
  if (plane === undefined) stop("invalid-plane", path, "BPMNDiagram holds no BPMNPlane");
  const resolution = a.resolution === undefined ? undefined : real(a.resolution);
  if (Number.isNaN(resolution)) stop("invalid-view", path, "BPMNDiagram resolution is not a real number");
  const pa = attrsOf(plane, planePath, ["id", "bpmnElement"], "invalid-plane");
  const shapes: unknown[] = [], edges: unknown[] = [], elementOrder: unknown[] = [];
  for (const [k, c] of elementsOf(plane, planePath, "invalid-plane").entries()) {
    const at = `${planePath}.planeElement[${k}]`;
    if (isTag(c, BPMNDI_NS, "BPMNShape")) { const s = readShape(c, at, model); shapes.push(s); paths.shapes.push(at); elementOrder.push(s.bpmnDi.id); }
    else if (isTag(c, BPMNDI_NS, "BPMNEdge")) { const e = readEdge(c, at, model, points); edges.push(e); paths.edges.push(at); elementOrder.push(e.bpmnDi.id); }
    else foreign(plane, c, at, "invalid-plane");
  }
  const meta = { ...(a.name === undefined ? {} : { name: a.name }), ...(a.documentation === undefined ? {} : { documentation: a.documentation }), ...(resolution === undefined ? {} : { resolution }) };
  return { viewId: a.id, layoutMode: "manual", bpmnDi: { planeId: pa.id, planeElement: model.byId.get(pa.bpmnElement ?? "")?.recordId, elementOrder, ...meta }, shapes, edges };
}
/** The `$.diagrams…` path a located DI refusal names, through the plane-child paths the reader recorded. */
function pathOf(at: DiAt | undefined, paths: readonly Paths[]): string | undefined {
  if (at === undefined) return undefined;
  const [v, part, k, ...nested] = at, base = `$.diagrams[${v}]`;
  const element = part === "child" ? `${base}.plane.planeElement[${k}]` : part === "shape" || part === "edge" ? paths[v]?.[`${part}s`][k ?? -1] : undefined;
  return part === undefined ? base : part === "plane" ? `${base}.plane` : element === undefined ? base : element + nestedPath(nested, "waypoint");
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
    const profileId = options?.profileId;
    const selected = profileId === undefined ? options : { ...options, profileId };
    const sem = readBpmnXmlElement(diagrams.length === 0 ? parsed.root : semanticRoot, selected);
    if (!sem.ok) return new DiXmlRefusal(sem.code, sem);
    const model = indexSemanticTree(sem.tree, { index: getTreeIndex(profileId === undefined ? undefined : { profileId }) });
    if (diagrams.length === 0) return { ok: true, tree: sem.tree, model, views: [] };
    const paths: Paths[] = diagrams.map(() => ({ shapes: [], edges: [] }));
    const di = readDiEdges(model, diagrams.map((d, i) => readDiagram(d, `$.diagrams[${i}]`, model, points, paths[i]!)));
    if (di.ok) return { ok: true, tree: sem.tree, model, views: di.views };
    return new DiXmlRefusal(di.reason, { path: pathOf(di.at, paths), message: di.message === di.code ? undefined : di.message });
  } catch (error) {
    try { if (error instanceof Stop) return new DiXmlRefusal(error.reason, { path: error.path, message: error.message }); } catch { /* untrusted throw */ }
    return new DiXmlRefusal("internal-error");
  }
}
