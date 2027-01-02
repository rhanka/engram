// E5a: emits canonical 0.2.0 view rows for validated E2 BPMN DI views and appends them to semantic rows.
import { DIAGRAM_VIEW_SCHEMA_0_3_0 } from "../ontology-guardian/diagram-schemas.js";
import type { NativeSemanticDocument } from "../ontology-guardian/diagram-native-types.js";
import { cmp } from "../sheet-ontology/diagram-export-guards.js";
import { encodeViewKey, VIEW_KEY_MAX_UNITS } from "../sheet-ontology/view-key.js";
import { splitCellParts } from "../sheet-ontology/yaml-cell.js";
import { stringifyYamlCell } from "../sheet-ontology/yaml-emit.js";
import type { EdgeView } from "./di-edges.js";

export type AppendDiRowsResult =
  | { readonly ok: true; readonly rows: string[][] }
  | { readonly ok: false; readonly reason: "sheet-invalid-key" | "sheet-cell-limit-exceeded" };

interface Entry { readonly rank: number; readonly key: string; readonly value: Record<string, unknown> }

/** Appends sorted 0.2.0 view/occ/rocc rows for DI planes, widening to a `part` column when any view row splits. */
export function appendDiViewRows(baseRows: string[][], views: readonly EdgeView[], document: NativeSemanticDocument, maxParts?: number, current = false): AppendDiRowsResult {
  if (views.length === 0) return { ok: true, rows: baseRows };
  const entries: Entry[] = [];
  for (const view of views) {
    const viewKey = `view:${view.viewId}`;
    if (viewKey.length > VIEW_KEY_MAX_UNITS) return { ok: false, reason: "sheet-invalid-key" };
    entries.push({ rank: 9, key: viewKey, value: { ...(current ? { viewSchemaPin: DIAGRAM_VIEW_SCHEMA_0_3_0.pin } : {}), presentation: { camera: { x: 0, y: 0, zoom: 1 }, layoutMode: "manual", bpmnDi: view.bpmnDi } } });
    const occByEntity = new Map<string, string>();
    for (const shape of view.shapes) {
      const key = encodeViewKey({ bucket: "occ", viewId: view.viewId, id: shape.bpmnDi.id });
      if (!key.ok) return { ok: false, reason: "sheet-invalid-key" };
      occByEntity.set(shape.entity, shape.bpmnDi.id);
      entries.push({ rank: 11, key: key.key, value: { entity: shape.entity, geometry: shape.box, bpmnDi: shape.bpmnDi } });
    }
    for (const edge of view.edges) {
      const key = encodeViewKey({ bucket: "rocc", viewId: view.viewId, id: edge.bpmnDi.id });
      if (!key.ok) return { ok: false, reason: "sheet-invalid-key" };
      const endpoints = document.relations[edge.relation]!.endpoints.map(e => ({ role: e.role, occurrence: occByEntity.get(e.target)! }));
      entries.push({ rank: 13, key: key.key, value: { relation: edge.relation, endpoints, waypoints: edge.waypoints, bpmnDi: edge.bpmnDi } });
    }
  }
  entries.sort((a, b) => a.rank - b.rank || cmp(a.key, b.key));
  const serialized: { key: string; parts: readonly string[] }[] = [];
  for (const entry of entries) {
    const split = splitCellParts(stringifyYamlCell(entry.value), maxParts === undefined ? undefined : { maxParts });
    if (!split.ok) return { ok: false, reason: "sheet-cell-limit-exceeded" };
    serialized.push({ key: entry.key, parts: split.parts });
  }
  const alreadyWide = baseRows[0]!.length === 4, needWide = alreadyWide || serialized.some(s => s.parts.length > 1);
  const rows: string[][] = needWide && !alreadyWide
    ? [[...baseRows[0]!, "part"], ...baseRows.slice(1).map(r => [...r, ""])]
    : [...baseRows];
  for (const { key, parts } of serialized) {
    parts.forEach((part, i) => rows.push(needWide ? ["view", key, part, parts.length > 1 ? String(i + 1) : ""] : ["view", key, part]));
  }
  return { ok: true, rows };
}
