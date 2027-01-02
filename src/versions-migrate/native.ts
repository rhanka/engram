import { canonicalBytes, digestOfPreimage } from "../ontology-guardian/canonical.js";
import { ARCHI1_DECLARATION, ARCHI_0_2_0 } from "../ontology-guardian/archi-profile.js";
import { ARCHI2_DECLARATION, ARCHI_0_3_0 } from "../ontology-guardian/archi2-profile.js";
import { checkSemanticShape, checkSemanticShape0xy } from "../ontology-guardian/diagram-document-shape.js";
import {
  checkRetainedView, migrateArchimateV1ToV2, migrateGenericV1ToV2, migrateUmlV1ToV2,
  type ArchimateMigrationMapping, type MigDocument, type MigView, type UmlMigrationInput,
} from "../ontology-guardian/diagram-migrations.js";
import { CONTRACT_PIN } from "../ontology-guardian/diagram-registry.js";
import {
  DIAGRAM_PRESENTATION_PIN_0_1_0,
  DIAGRAM_VIEW_SCHEMA, DIAGRAM_VIEW_SCHEMA_V2, DIAGRAM_VIEW_SCHEMA_0_3_0, resolveViewSchemaPin0xy,
} from "../ontology-guardian/diagram-schemas.js";
import { migrateViewSchemaV1ToV2, adoptViewSchemaV2 } from "../ontology-guardian/diagram-view-migration.js";
import type { NativeSemanticDocument, NativeViewDocument } from "../ontology-guardian/diagram-native-types.js";
import { checkViewShape0xy, orphanViewBinding } from "../ontology-guardian/diagram-view-shape.js";
import { MAPPING_ODOO, MAPPING_OPEN_STANDARDS, MAPPING_SAP, recomputeMappingDigest } from "../ontology-guardian/openerp-mappings.js";
import { OPENERP_PROFILE_V1 } from "../ontology-guardian/openerp-profile.js";
import { NATIVE_DECLARATIONS, NATIVE_DECLARATIONS_0XY } from "../sheet-ontology/metamodel-export.js";
import { NATIVE_EXACT_PINS, NATIVE_EXACT_PINS_0XY } from "../sheet-ontology/metamodel-pins.js";
import { isRecord } from "../sheet-ontology/metamodel-rows.js";

// Canonical declaration from the frozen pre-A3 replay fixture (128d4b576).
const retiredOpenerpDeclaration = "3a72d38540fd734eaad3d39e4d1e287d14b98ea4f1af5057c8a1cedafc8109e4";

export interface NativeVersionMappings {
  readonly archimate?: ArchimateMigrationMapping;
  readonly uml?: UmlMigrationInput;
}

export function targetProfile(profile: string) {
  const source = NATIVE_EXACT_PINS.find(pin => pin.profileId === profile);
  const target = NATIVE_EXACT_PINS_0XY.find(pin => profile === "archi@2" ? pin.profileId === "archi@0.3.0"
    : profile === "archi@1" ? pin.profileId === "archi@0.2.0" : pin.metamodel === source?.metamodel);
  if (!target) throw new Error(`Unregistered source profile ${profile}`);
  return target;
}

export function migrateQualifiedType(type: string): string {
  const colon = type.indexOf(":");
  if (colon < 0 || !type.slice(0, colon).includes("@")) return type;
  return targetProfile(type.slice(0, colon)).profileId + type.slice(colon);
}

export function rewriteTypes(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(rewriteTypes);
  if (!isRecord(value)) return value;
  return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key,
    (key === "type" || key === "baseType") && typeof entry === "string" ? migrateQualifiedType(entry)
      : (key === "targetTypes" || key === "types") && Array.isArray(entry)
        ? entry.map(item => typeof item === "string" ? migrateQualifiedType(item) : item)
        : rewriteTypes(entry),
  ]));
}

export function migratePresentation(value: unknown): unknown {
  if (!isRecord(value) || !isRecord(value.diagram)) return value;
  if (canonicalBytes(value.diagram.contractPin) !== canonicalBytes(CONTRACT_PIN))
    throw new Error("Unverified diagram presentation contract pin");
  return { ...value, diagram: { ...value.diagram, contractPin: DIAGRAM_PRESENTATION_PIN_0_1_0 } };
}

function requireShape(issue: string | null, family: string) {
  if (issue !== null) throw new Error(`${family} failed its schema at ${issue || "/"}`);
}

function verifyBindings(document: MigDocument, views: readonly MigView[], current = false) {
  const refs = new Set(document.profileRefs);
  if (!refs.size || refs.size !== document.profileRefs.length) throw new Error("Missing or duplicate profileRefs");
  for (const [bucket, table] of Object.entries({
    entities: document.entities, relations: document.relations, ports: document.ports,
    typeDefinitions: document.typeDefinitions, resources: document.resources,
  })) {
    if (!isRecord(table)) continue;
    for (const [key, record] of Object.entries(table)) {
      if (!isRecord(record) || record.id !== key || ("profile" in record && !refs.has(String(record.profile))))
        throw new Error(`Unverified /${bucket}/${key} identity or profile`);
      if ("owner" in record && !Object.hasOwn(document.entities, String(record.owner)))
        throw new Error(`Dangling /${bucket}/${key}/owner`);
    }
  }
  const endpoints = refs.has("bpmn@2") || refs.has("bpmn@0.3.0")
    ? { ...document.entities, ...document.relations, ...document.ports } : document.entities;
  for (const relation of Object.values(document.relations))
    if (relation.endpoints.some(end => !Object.hasOwn(endpoints, end.target))) throw new Error(`Dangling endpoint on ${relation.id}`);
  for (const { scope } of (document.extensions ?? []) as NativeSemanticDocument["extensions"]) {
    if (scope.kind !== "document") {
      const targets = scope.kind === "entity" ? document.entities : scope.kind === "relation" ? document.relations : document.ports ?? {};
      if (!Object.hasOwn(targets, scope.target)) throw new Error(`Dangling extension target ${scope.target}`);
    }
  }
  const ids = new Set<string>();
  for (const view of views) {
    if (view.semanticDocumentId !== document.documentId || ids.has(view.viewId)) throw new Error(`Conflicting view association ${view.viewId}`);
    ids.add(view.viewId);
    requireShape(checkRetainedView(view, document.entities, current), `View ${view.viewId}`);
    const orphan = orphanViewBinding(view as unknown as NativeViewDocument, document as unknown as NativeSemanticDocument);
    if (orphan !== undefined) throw new Error(`Dangling view binding ${orphan} in ${view.viewId}`);
    for (const [binding, occurrences, records] of [
      ["relation", view.relationOccurrences, document.relations],
      ["port", view.portOccurrences, document.ports ?? {}],
    ] as const) {
      for (const [id, row] of Object.entries(occurrences ?? {}))
        if (!isRecord(row) || row.id !== id || !Object.hasOwn(records, String(row[binding]))) throw new Error(`Dangling ${binding} occurrence ${id}`);
    }
  }
}

function convertViews(values: readonly unknown[]): MigView[] {
  return values.map(value => {
    if (!isRecord(value)) throw new Error("Expected an editable view");
    const { viewSchemaVersion, viewSchemaPin, ...view } = value;
    const selected = viewSchemaPin === undefined ? viewSchemaVersion
      : canonicalBytes(viewSchemaPin) === canonicalBytes(DIAGRAM_VIEW_SCHEMA.pin) ? "1"
        : canonicalBytes(viewSchemaPin) === canonicalBytes(DIAGRAM_VIEW_SCHEMA_V2.pin) ? "2" : undefined;
    if ((selected !== "1" && selected !== "2") || (viewSchemaVersion !== undefined && viewSchemaVersion !== selected)) {
      throw new Error(`View ${view.viewId} requires an exact historical view selector`);
    }
    const report = selected === "1"
      ? migrateViewSchemaV1ToV2(view, { source: DIAGRAM_VIEW_SCHEMA.pin, target: DIAGRAM_VIEW_SCHEMA_V2.pin })
      : adoptViewSchemaV2(view, DIAGRAM_VIEW_SCHEMA_V2.pin);
    if ("boundary" in report || report.outcome !== "ok") throw new Error(`View ${view.viewId}: ${JSON.stringify("boundary" in report ? report : report.unmigrated)}`);
    return report.target as unknown as MigView;
  });
}

export function migrateNativeDiagram(value: Record<string, unknown>, mappings: NativeVersionMappings = {}): Record<string, unknown> {
  const { views: rawViews, ...document } = value;
  if (rawViews !== undefined && !Array.isArray(rawViews)) throw new Error("Expected /views to be an array");
  const views = rawViews ?? [];
  if (document.schemaVersion === "0.2.0") {
    requireShape(checkSemanticShape0xy(document), "Semantic document");
    const checked = views.map(({ viewSchemaPin, ...view }) => {
      if (!resolveViewSchemaPin0xy(viewSchemaPin)) throw new Error(`Unverified current view pin on ${view.viewId}`);
      requireShape(checkViewShape0xy(view), `View ${view.viewId}`);
      return view as MigView;
    });
    const semantic = document as unknown as MigDocument;
    for (const profile of semantic.profileRefs)
      if (!NATIVE_EXACT_PINS_0XY.some(pin => pin.profileId === profile)) throw new Error(`Unknown current profile ${profile}`);
    verifyBindings(semantic, checked, true);
    return value;
  }
  requireShape(checkSemanticShape(document), "Historical semantic document");
  if (canonicalBytes(document.schemaVersion) !== '{"major":1,"minor":1}') throw new Error("Unregistered semantic schema selector");
  let converted: MigDocument = { ...document, ...(rawViews === undefined ? {} : { views: convertViews(views) }) } as unknown as MigDocument;
  verifyBindings(converted, converted.views ?? []);
  for (const profile of converted.profileRefs) targetProfile(profile);
  const viewSchemas = Object.fromEntries((converted.views ?? []).map(view => [view.viewId, DIAGRAM_VIEW_SCHEMA_V2.pin]));
  const options = { viewSchemas, currentReport: true };
  for (const ref of converted.profileRefs) {
    let report;
    if (ref === "generic@1") report = migrateGenericV1ToV2(converted, { ...options, contractPin: CONTRACT_PIN });
    else if (ref === "archimate@1") {
      if (!mappings.archimate) throw new Error("Supply an explicit ArchiMate entityTypes mapping");
      report = migrateArchimateV1ToV2(converted, mappings.archimate, options);
    } else if (ref === "uml@1") {
      if (!mappings.uml) throw new Error("Supply an explicit UML stereotypes mapping");
      report = migrateUmlV1ToV2(converted, mappings.uml, options);
    } else continue;
    if ("boundary" in report || report.outcome !== "ok") throw new Error(`${ref}: ${JSON.stringify("boundary" in report ? report : report.unmigrated)}`);
    converted = report.target;
  }
  const refs = new Map(converted.profileRefs.map(ref => [ref, targetProfile(ref).profileId]));
  const rewriteRecord = (record: unknown) => {
    if (!isRecord(record) || typeof record.profile !== "string" || !refs.has(record.profile))
      throw new Error("Unverified record profile");
    return {
      ...rewriteTypes(record) as Record<string, unknown>, profile: refs.get(record.profile),
    };
  };
  const { views: stagedViews, ...semantic } = converted;
  const tableSource = semantic as unknown as Record<string, Record<string, unknown>>;
  const output = { ...semantic, schemaVersion: "0.2.0", profileRefs: [...refs.values()] };
  const target = {
    ...output, ...Object.fromEntries(["entities", "relations", "ports", "typeDefinitions"].map(field =>
      [field, Object.fromEntries(Object.entries(tableSource[field]!).map(([id, record]) => [id, rewriteRecord(record)]))])),
    ...(stagedViews === undefined ? {} : { views: stagedViews.map(view => ({
      ...view, filters: rewriteTypes(view.filters), presentation: migratePresentation(view.presentation), viewSchemaPin: DIAGRAM_VIEW_SCHEMA_0_3_0.pin,
    })) }),
  };
  return migrateNativeDiagram(target);
}

export function migrateOpenerpMapping(value: Record<string, unknown>) {
  const target = [MAPPING_OPEN_STANDARDS, MAPPING_ODOO, MAPPING_SAP].find(mapping => mapping.mappingId === value.mappingId);
  if (target) {
    if (canonicalBytes(value) === canonicalBytes(target)) return value;
    const old = { ...target, version: "1" };
    if (canonicalBytes(value) === canonicalBytes({ ...old, contentDigest: recomputeMappingDigest(old) })) return target;
  }
  throw new Error(`Unverified OpenERP mapping ${value.mappingId}`);
}

export function migrateDeclaration(value: Record<string, unknown>): unknown {
  const { id } = value;
  if (id === "openerp") {
    if (canonicalBytes(value) === canonicalBytes(OPENERP_PROFILE_V1)) return value;
    if (digestOfPreimage(value) !== retiredOpenerpDeclaration) throw new Error("Unverified OpenERP declaration; provide the original working declaration");
    return OPENERP_PROFILE_V1;
  }
  if (typeof id !== "string") throw new Error("Missing declaration id");
  const current = NATIVE_DECLARATIONS_0XY[id];
  if (Object.hasOwn(NATIVE_DECLARATIONS_0XY, id) && canonicalBytes(value) === canonicalBytes(current)) return value;
  const legacy = Object.hasOwn(NATIVE_DECLARATIONS, id) ? NATIVE_DECLARATIONS[id] : undefined;
  const source = id === "archi@2" ? ARCHI2_DECLARATION : id === "archi@1" ? ARCHI1_DECLARATION : legacy;
  if (!source || canonicalBytes(value) !== canonicalBytes(source)) throw new Error(`Unverified declaration ${id}`);
  if (id === "archi@1") return ARCHI_0_2_0.declaration;
  if (id === "archi@2") return ARCHI_0_3_0.declaration;
  return NATIVE_DECLARATIONS_0XY[targetProfile(id).profileId];
}
