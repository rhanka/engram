// E4 (semver note r2 §3 "BPMN (§6)", §6 row E4): the inverse of E5a. Writes BPMNDiagram/BPMNPlane/BPMNShape/
// BPMNEdge XML from 0.2.0 DI view rows after the semantic export, then re-imports the result: the XML is returned
// only when it carries every view exactly (P(X) = P(E(I(X)))), so a view or field XML cannot hold refuses.
// Pinned emission: root declarations `bpmndi`/`dc`/`di` right after `xmlns:bpmn`, diagrams sorted by UTF-16 id,
// plane children in `elementOrder`, attribute order id, bpmnElement, isHorizontal, isExpanded, isMarkerVisible
// (each only when present), BPMNDiagram id, name, documentation, resolution (the last three only when present), numbers as `String(n)` (shortest round-trip decimal, -0 as 0), two-space indent.
import { canonicalBytes, tryCanonicalBytes } from "../ontology-guardian/canonical.js";
import type { NativeSemanticDocument } from "../ontology-guardian/diagram-native-types.js";
import { LinkedRefusal } from "../retrieval/linked/refusal.js";
import { localIdOf } from "../sheet-ontology/bpmn-comparison/record-keys.js";
import { cmp } from "../sheet-ontology/diagram-export-guards.js";
import type { Box } from "../sheet-ontology/layout-entity.js";
import { importSheetTabs0xy, importSheetTabsV2 } from "../sheet-ontology/sheet-export-v2.js";
import { SheetV2Refusal } from "../sheet-ontology/sheet-rows-v2.js";
import type { SheetImportV2Bundle, SheetImportV2View } from "../sheet-ontology/sheet-import-v2.js";
import type { SheetTab } from "../sheet-ontology/types.js";
import type { BoundEdge } from "./di-edges.js";
import { DiPaintRefusal } from "./di-paint.js";
import type { DiLabel, DiPlane, DiShape } from "./di-shapes.js";
import { escapeXmlAttr } from "./lower-tables.js";
import { BPMN_DI_ROOT_XMLNS, BPMN_XML_NAMESPACE } from "./nx.js";
import { exportSemanticSheet, importSemanticSheet, type SemanticSheetOptions, type SemanticSheetRefusal } from "./semantic-sheet.js";
import { assignRefusalDetail, type BpmnRefusalDetail } from "./xml-refusal.js";

export type DiWriteReason = SemanticSheetRefusal["reason"] | "missing-inverse" | "dangling-id";
export class DiWriteRefusal extends LinkedRefusal {
  readonly ok = false; declare readonly code: "invalid_input"; declare readonly path?: string; declare readonly rule?: string;
  /** X2: a forwarded reader or sheet refusal keeps its `path`/`message`/`rule`; an own refusal stays the bare reason. */
  constructor(readonly reason: DiWriteReason, detail: BpmnRefusalDetail = {}) { super("invalid_input"); assignRefusalDetail(this, detail); }
}
export type DiWriteResult = { readonly ok: true; readonly xml: string } | DiWriteRefusal;

const ANCHOR = ` xmlns:bpmn="${BPMN_XML_NAMESPACE}"`, CLOSE = "</bpmn:definitions>\n";
const DECLS = Object.entries(BPMN_DI_ROOT_XMLNS).map(([k, v]) => ` ${k}="${v}"`).join("");
const FLAGS = ["isHorizontal", "isExpanded", "isMarkerVisible"] as const, DIAGRAM = ["name", "documentation", "resolution"] as const;
class Stop { constructor(readonly reason: DiWriteReason) {} }
function stop(reason: DiWriteReason): never { throw new Stop(reason); }
const attr = (name: string, value: string | number | boolean): string => ` ${name}="${escapeXmlAttr(String(value))}"`;
const bounds = ({ x, y, width, height }: Box, pad: string): string => `${pad}<dc:Bounds${attr("x", x)}${attr("y", y)}${attr("width", width)}${attr("height", height)} />`;
const label = (l: DiLabel | undefined, pad: string): string[] => l === undefined ? []
  : [`${pad}<bpmndi:BPMNLabel${l.id === undefined ? "" : attr("id", l.id)}>`, bounds(l.bounds, `${pad}  `), `${pad}</bpmndi:BPMNLabel>`];
/** The BPMN id of a record the document holds; a reference outside the document is a dangling id. */
function element(ref: string | undefined, table: Readonly<Record<string, unknown>>): string {
  return Object.hasOwn(table, ref as string) ? attr("bpmnElement", localIdOf(ref!)) : stop("dangling-id");
}

function diagram(viewId: string, { view, layout }: SheetImportV2View, document: NativeSemanticDocument): string {
  const plane = layout.presentation.bpmnDi as DiPlane | undefined;
  if (plane === undefined) stop("missing-inverse");
  const members = new Map<unknown, () => string[]>(), p = "      ", q = `${p}  `;
  for (const [occ, e] of Object.entries(layout.entities)) {
    const di = (e as { bpmnDi?: DiShape }).bpmnDi!;
    members.set(di?.id, () => [
      `${p}<bpmndi:BPMNShape${attr("id", di.id)}${element(view.entityOccurrences[occ]?.entity, document.entities)}${FLAGS.map(f => di[f] === undefined ? "" : attr(f, di[f])).join("")}>`,
      bounds(e.box, q), ...label(di.label, q), `${p}</bpmndi:BPMNShape>`]);
  }
  for (const [occ, edge] of Object.entries(layout.relations)) {
    const r = edge as unknown as BoundEdge, di = r.bpmnDi;
    members.set(di?.id, () => [
      `${p}<bpmndi:BPMNEdge${attr("id", di.id)}${element(view.relationOccurrences[occ]?.relation, document.relations)}>`,
      ...r.waypoints.map(w => `${q}<di:waypoint${attr("x", w.x)}${attr("y", w.y)} />`), ...label(di.label, q), `${p}</bpmndi:BPMNEdge>`]);
  }
  return [`  <bpmndi:BPMNDiagram${attr("id", viewId)}${DIAGRAM.map(k => plane[k] === undefined ? "" : attr(k, plane[k])).join("")}>`, `    <bpmndi:BPMNPlane${attr("id", plane.planeId)}${element(plane.planeElement, document.entities)}>`,
    ...plane.elementOrder.flatMap(id => (members.get(id) ?? stop("dangling-id"))()), "    </bpmndi:BPMNPlane>", "  </bpmndi:BPMNDiagram>"].join("\n");
}
const graph = ({ meta: _meta, ...rest }: SheetImportV2Bundle) => rest;

/** Writes BPMN 2.0 XML with one BPMNDiagram per 0.2.0 DI view; without views it is the semantic export, byte for byte. */
export function writeBpmnDiXml(bundle: SheetImportV2Bundle, options: SemanticSheetOptions): DiWriteResult {
  try {
    const semantic = exportSemanticSheet(bundle.document, options);
    if (!semantic.ok) return new DiWriteRefusal(semantic.reason, semantic);
    const ids = Object.keys(bundle.views).sort(cmp);
    if (ids.length === 0) { // Ruling 1 holds on zero views too: layoutHints, folds or any other field have no XML inverse.
      return tryCanonicalBytes(graph(bundle)) === canonicalBytes({ document: bundle.document, views: {} }) ? { ok: true, xml: semantic.xml } : new DiWriteRefusal("missing-inverse");
    }
    const diagrams = ids.map(id => diagram(id, bundle.views[id]!, bundle.document)).join("\n");
    const head = semantic.xml.replace(ANCHOR, ANCHOR + DECLS); // An empty definitions element lowers self-closing.
    const xml = `${head.endsWith(CLOSE) ? head.slice(0, -CLOSE.length) : head.replace(/ \/>\n$/, ">\n")}${diagrams}\n${CLOSE}`;
    const back = importSemanticSheet(new TextEncoder().encode(xml), options);
    if (!back.ok) return new DiWriteRefusal(back.reason, back);
    return tryCanonicalBytes(graph(bundle)) === canonicalBytes(graph(back.bundle)) ? { ok: true, xml } : new DiWriteRefusal("missing-inverse");
  } catch (error) {
    try { if (error instanceof Stop) return new DiWriteRefusal(error.reason); } catch { /* untrusted throw */ }
    return new DiWriteRefusal("internal-error");
  }
}

/** Admits one physical 0.2.0 tab (semantic and view rows) through importSheetTabsV2, then writes its BPMN DI XML.
 *  Closed: a missing crypto port never falls back to the Node port, a host throw is internal-error, and only the
 *  sheet admission's own refusal classes lend their reason; any other LinkedRefusal is invalid-sheet-import-v2. */
export function writeBpmnDiSheet(tab: SheetTab, options: SemanticSheetOptions): DiWriteResult {
  try {
    const crypto = options?.crypto;
    if (typeof crypto?.sha256Hex !== "function") return new DiWriteRefusal("invalid-sheet-import-v2");
    const open = options.current ? importSheetTabs0xy : importSheetTabsV2;
    const lifted = open([tab], crypto);
    if (!(lifted instanceof LinkedRefusal)) return writeBpmnDiXml(lifted.bundles[0]! as unknown as SheetImportV2Bundle, { ...options, crypto });
    const reason = lifted instanceof SheetV2Refusal || lifted instanceof DiPaintRefusal ? lifted.reason : undefined;
    const detail = lifted instanceof DiPaintRefusal ? { path: lifted.path, message: lifted.message === lifted.code ? undefined : lifted.message } : {};
    return new DiWriteRefusal(typeof reason === "string" ? reason : "invalid-sheet-import-v2", detail);
  } catch { return new DiWriteRefusal("internal-error"); }
}
