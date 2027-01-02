// Physical r3.3 tabs share the portable cell, semantic and exact native pin codecs with r3.2.
import { orphanViewBinding } from "../ontology-guardian/diagram-view-shape.js";
import { resolveViewSchemaPin0xy, DIAGRAM_VIEW_SCHEMA_0_3_0 } from "../ontology-guardian/diagram-schemas.js";
import { canonicalBytes } from "../ontology-guardian/canonical.js";
import type { DiagramProfileProjection } from "../ontology-guardian/digests.js";
import { LinkedRefusal } from "../retrieval/linked/refusal.js";
import { stage1 } from "./diagram-import.js";
import { buildDocument, buildView, crossCheck, shapeGuard } from "./diagram-import-assemble.js";
import { checkKeys, checkMarker, groupRows, type Mk, type StageResult } from "./diagram-import-rows.js";
import { readMarker, resolvePrimary, resolveSecondaries } from "./diagram-import-values.js";
import { NATIVE_DECLARATIONS, NATIVE_DECLARATIONS_0XY } from "./metamodel-export.js";
import { NATIVE_DIAGRAM_PROFILE_PINS as pins, NATIVE_EXACT_PINS_0XY } from "./metamodel-pins.js";
import { contentPreimage, isRecord } from "./metamodel-rows.js";
import { resolveNativeExactPin, resolveNativeExactPin0xy, type NativePinRefusalCode } from "./native-exact-pins.js";
import { admitSheetFormat, sheetFormatInfo, SHEET_FORMAT_FAMILY } from "./sheet-format.js";
import type { SheetImportV2Bundle, SheetImportV2Refusal, SheetImportV2Tab } from "./sheet-import-v2.js";
import type { MetamodelResolver, ResolvedMetamodel, SheetCryptoPort, SheetDiagnostic, SheetDiagnosticCode, SheetTab } from "./types.js";
import { liftViewColumnDecls } from "./view-column-decls.js";

type Reason = SheetDiagnosticCode | SheetImportV2Refusal | NativePinRefusalCode;
export class SheetV2Refusal extends LinkedRefusal {
  readonly ok = false; declare readonly code: "invalid_input";
  constructor(readonly reason: Reason, readonly tab: string, readonly subjectRef = "", readonly row = 0) { super("invalid_input"); }
}
// A host can throw a LinkedRefusal without sheet coordinates or an explicit ok flag.
export type CaughtRefusal = LinkedRefusal & {
  readonly ok?: false; readonly reason?: string; readonly tab?: string; readonly subjectRef?: string; readonly row?: number;
};
export function caughtRefusal(error: unknown): CaughtRefusal {
  return error instanceof LinkedRefusal ? error : new SheetV2Refusal("invalid-sheet-import-v2", "");
}
function nativeResolver(profilePins: typeof pins, declarations: typeof NATIVE_DECLARATIONS_0XY): MetamodelResolver {
  const native: ResolvedMetamodel[] = profilePins.map(pin => ({
    ...pin, pin, nativeStatus: pin.lifecycle === "draft" ? "native-draft" : "native-superseded",
    mapping: [], sheetColumns: [], baseRef: null,
    projection: { ...declarations[pin.profileId], profile: pin.profileId } as DiagramProfileProjection,
  }));
  return {
    resolve: (name, ref) => native.find(m => m.metamodel === name && m.ref === ref) ?? null,
    resolveByProfileId: id => native.filter(m => m.profileId === id), listPins: () => profilePins,
  };
}
const legacyResolver = nativeResolver(pins, NATIVE_DECLARATIONS);
export const currentResolver = nativeResolver(NATIVE_EXACT_PINS_0XY, NATIVE_DECLARATIONS_0XY);
const core = ["type", "key", "value", "part"];
const fields = new Set(["viewId", "id", "semanticDocumentId", "revision", "viewSchemaVersion", "filters", "presentation", "summaryLabels", "bpmnDi"]);
const carriers = new Map([
  ["occ", ["entity","group","geometry","z","presentation","legendText","parentOccurrence","positionSpace"]],
  ["rocc", ["relation","endpoints","waypoints","strokeStyle","strokeColor","labels"]],
]);
const extra = (value: unknown, keys: string[]) => isRecord(value) && Object.keys(value).some(k => !keys.includes(k));
export function decodeTab({ name: tab, rows: raw }: SheetTab, crypto: SheetCryptoPort, mode: boolean | "current" | "migration" = false) {
  const current = mode === "current", baseline = mode === true || mode === "migration";
  const resolver = current ? currentResolver : legacyResolver;
  const mk: Mk = (code, subjectRef, message, path = "", row = 2) => ({ origin: "engram", severity: "error", nativeCode: code, code, subjectRef, message, path, row });
  function check([d]: readonly SheetDiagnostic[]) { if (d) throw new SheetV2Refusal(d.code, tab, d.subjectRef, d.row); }
  function take<T>(result: StageResult<T>): T {
    if (result.ok) return result.value;
    const d = result.diagnostics[0]!; throw new SheetV2Refusal(d.code, tab, d.subjectRef, d.row);
  }
  const { head, data } = take(stage1(raw, undefined, mk));
  check(checkMarker(data, data.find(d => d.cells.some(c => c.trim()))?.row ?? 0, mk, head));
  const { rows } = take(groupRows(data, head, mk, undefined, !baseline)), marker = rows[0]!;
  check(checkKeys(rows, mk, !baseline));
  const { format, sheetColumns, ...common } = marker.value;
  const migrationAlias = mode === "migration" && format === `${SHEET_FORMAT_FAMILY}/0.1.0`;
  const admitted = admitSheetFormat(migrationAlias ? `${SHEET_FORMAT_FAMILY}/1` : format);
  if (!admitted.ok || admitted.legacy !== baseline) throw new SheetV2Refusal("sheet-format-unsupported", tab, String(format), marker.row);
  if (!baseline && "viewSchemaVersion" in common) throw new SheetV2Refusal("sheet-meta-field-invalid", tab, "viewSchemaVersion", marker.row);
  const meta = take(readMarker({ ...marker, value: { ...common, format } }, mk, migrationAlias ? format : admitted.spelling, current));
  const primary = take(resolvePrimary(meta, resolver, mk, marker.row));
  const profiles = take(resolveSecondaries(meta, primary, resolver, "refuse-non-native", marker.row, mk));
  if ((current || mode === "migration") && meta.profileRefs && new Set(meta.profileRefs).size !== meta.profileRefs.length)
    throw new SheetV2Refusal("sheet-meta-field-invalid", tab, "profileRefs", marker.row);
  if (current || mode === "migration") {
    const extras = (meta.extraMetamodels ?? []).map(pin => `${pin.metamodel}@${pin.ref}`);
    if (new Set(extras).size !== extras.length)
      throw new SheetV2Refusal("sheet-meta-field-invalid", tab, "extraMetamodels", marker.row);
  }
  const declarations = current ? NATIVE_DECLARATIONS_0XY : NATIVE_DECLARATIONS;
  const requests = [...profiles.values()].map(({ pin, projection, profileId }) => {
    const bytes = { declaration: canonicalBytes(declarations[profileId]), content: canonicalBytes(contentPreimage(projection!)) };
    const claim = { metamodel: pin!.metamodel, ref: pin!.ref, namespace: "engram" };
    if (current && pin!.lifecycle === "draft" && pin!.metamodel === "archi" && pin!.ref !== "0.2.0")
      throw new SheetV2Refusal("sheet-metamodel-invalid", tab, profileId, marker.row);
    const verified = current ? resolveNativeExactPin0xy(claim, crypto, bytes) : resolveNativeExactPin(pin!, crypto, bytes);
    if (!verified.ok) throw new SheetV2Refusal(verified.code, tab, profileId, marker.row);
    return current ? { claim, bytes } : { claim };
  });
  const decls = liftViewColumnDecls(sheetColumns);
  if (!decls.ok) throw new SheetV2Refusal(decls.code, tab, decls.subjectRef, marker.row);
  const headers = new Set(decls.columns.map(c => c.header)), unknown = head.find(h => !core.includes(h) && !headers.has(h));
  if (unknown && !current && mode !== "migration") throw new SheetV2Refusal("sheet-column-value-conflict", tab, unknown, 1);
  const claims = head.flatMap((h, i) => headers.has(h) ? [i] : []);
  const ids = new Set(rows.filter(r => r.type === "view" && r.key.startsWith("view:")).map(r => r.key.slice(5)));
  for (const { type, key, value, row, cells, continuations } of rows) {
    const bad = (reason: Reason) => new SheetV2Refusal(reason, tab, key, row);
    if (baseline) continue;
    if (type === "view" && key.startsWith("view:")) {
      if (current && ("viewSchemaVersion" in value || !resolveViewSchemaPin0xy(value.viewSchemaPin))) throw bad("missing-native-pin");
      if (Object.keys(value).some(k => !fields.has(k) && !(current && k === "viewSchemaPin")) || ("semanticDocumentId" in value && value.semanticDocumentId !== meta.documentId)) throw bad("invalid-layout-view");
      const { via, canvas } = isRecord(value.presentation) ? value.presentation : {};
      if (via !== undefined && !(Array.isArray(via) && via.every(v => typeof v === "string"))) throw bad("invalid-view-column-leaf");
      if (canvas !== undefined && (!isRecord(canvas) || Object.keys(canvas).length !== 2 ||
          ![canvas.width, canvas.height].every(n => typeof n === "number" && n > 0))) throw bad("invalid-manual-frame");
    } else {
      const allowed = type === "view" && carriers.get(key.split(":", 1)[0]!);
      if (allowed && extra(value, ["id", "viewId", "bpmnDi", ...allowed])) throw bad("invalid-layout-view");
      if (type === "view" && key.startsWith("occ:") && (extra(value.geometry, ["x","y","width","height"]) ||
          extra(value.presentation, ["form","text","icon","categoryRef"]))) throw bad("invalid-entity-value");
      if (type === "constraint" && key.includes(":") && !ids.has(key.slice(key.indexOf(":") + 1))) throw bad("orphan-view-row");
      for (const part of [{ cells, row }, ...continuations ?? []]) for (const i of claims)
        if (part.cells[i]) throw new SheetV2Refusal("view-column-cell-mismatch", tab, head[i], part.row);
    }
  }
  const { document } = take(buildDocument(rows, primary, resolver, profiles, meta, mk));
  // M-A containment and reference links may point to any semantic record, including a sequence flow.
  const targets = primary.metamodel === "bpmn" ? { ...document.entities, ...document.ports, ...document.relations } : document.entities;
  const legacy = baseline ? take(buildView(rows, mk)) : undefined;
  check([...shapeGuard(document, legacy?.view, legacy?.version ?? "2", mk, current), ...crossCheck(document, legacy?.view, mk, targets)]);
  if (current) for (const definition of Object.values(document.typeDefinitions)) {
    if (!document.profileRefs.includes(definition.profile)) throw new SheetV2Refusal("sheet-metamodel-unresolved", tab, definition.profile);
  }
  const decoded = { tab, format: admitted.spelling, documentId: meta.documentId, rows, head, document, pin: primary, pins: requests,
    sourceTab: meta.semanticSourceTab, sheetColumns: decls.columns,
    ...(current ? { version: DIAGRAM_VIEW_SCHEMA_0_3_0.pin.version, current } : {}) } satisfies SheetImportV2Tab;
  return { ...decoded, rawHead: raw[0]!, legacy, diagnostics: sheetFormatInfo(admitted, tab, marker.row) };
}

// Run after link resolution so references are checked against the actual inherited graph.
export function checkBindings({ document, views }: SheetImportV2Bundle, tab: string, current = false) {
  function requireRef(records: object, ref: string) {
    if (!Object.hasOwn(records, ref)) throw new SheetV2Refusal("orphan-layout-binding", tab, ref);
  }
  for (const { view } of Object.values(views)) {
    if (current) {
      const ref = orphanViewBinding(view, document);
      if (ref !== undefined) throw new SheetV2Refusal("orphan-layout-binding", tab, ref);
    }
    for (const { entity, group } of Object.values(view.entityOccurrences)) {
      requireRef(document.entities, entity);
      if (group !== undefined) requireRef(view.groups, group);
    }
    for (const { relation } of Object.values(view.relationOccurrences)) requireRef(document.relations, relation);
    for (const { port, ownerOccurrence } of Object.values(view.portOccurrences)) {
      requireRef(document.ports, port);
      requireRef(view.entityOccurrences, ownerOccurrence);
    }
  }
}
