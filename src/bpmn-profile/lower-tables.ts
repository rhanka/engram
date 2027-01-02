import { loadBpmnDescriptor, type BpmnDescriptor, type FlattenedSlot } from "./descriptor.js";
import { deepFreeze } from "./freeze.js";
import childOrderJson from "./tables/child-order.json" with { type: "json" };
import slotNamedJson from "./tables/slot-named-slots.json" with { type: "json" };
import { BPMN_PROFILE_ID, BPMN_PROFILE_ID_0_3_0 } from "./pins-constants.js";
import { failProfile } from "./profile-types.js";
import type { NormalFormValidationOptions } from "./tree-normal-form.js";
import type { BpmnTreeIndex, BpmnTreeRuleCode, TreeFinding } from "./tree-types.js";

export type LoweringErrorCode =
  | BpmnTreeRuleCode
  | "MISSING_CHILD_ORDER"
  | "UNMAPPED_CHILD_SLOT";

/** Typed lowering refusal carrying a stable error code and tree findings (L-1). */
export class BpmnLoweringError extends Error {
  constructor(
    readonly code: LoweringErrorCode,
    message: string,
    readonly findings: readonly TreeFinding[] = [],
  ) {
    super(`${code}: ${message}`);
    this.name = "BpmnLoweringError";
  }
}

export interface LoweringDiagnostic {
  readonly code: string;
  readonly level: "warn";
  readonly path: string;
  readonly message: string;
}

export interface ChildOrderTable {
  readonly byType: Readonly<Record<string, readonly string[]>>;
}

export interface SlotNamedTable {
  readonly slotNamed: readonly { readonly slotId: string; readonly rule: string }[];
}

export interface LowerTablesInputs {
  readonly descriptor?: BpmnDescriptor | undefined;
  readonly childOrder?: ChildOrderTable | undefined;
  readonly slotNamed?: SlotNamedTable | undefined;
}

export interface BpmnLowerTables {
  readonly nsUri: string;
  readonly typePrefix: string;
  readonly childOrderByType: ReadonlyMap<string, readonly string[]>;
  readonly localSchemaSlots: ReadonlySet<string>;
}

export interface LowerToSemanticXmlOptions extends NormalFormValidationOptions {
  readonly lowerTables?: BpmnLowerTables | undefined;
  readonly lowerInputs?: LowerTablesInputs | undefined;
  readonly collectWarnings?: ((
    tree: Record<string, unknown>,
    index: BpmnTreeIndex,
  ) => readonly LoweringDiagnostic[]) | undefined;
}

export interface LowerToSemanticXmlResult {
  readonly xml: string;
  readonly diagnostics: readonly LoweringDiagnostic[];
}

let cachedDefaultTables: BpmnLowerTables | undefined;
let cachedTables030: BpmnLowerTables | undefined;

/** Builds frozen W-2 and W-4 lowering tables from descriptor and L1b JSON tables. */
export function createLowerTables(inputs?: LowerTablesInputs): BpmnLowerTables {
  const desc = inputs?.descriptor ?? loadBpmnDescriptor();
  const childOrder = inputs?.childOrder ?? childOrderJson;
  const slotNamed = inputs?.slotNamed ?? slotNamedJson;
  const childOrderByType = new Map<string, readonly string[]>();
  for (const [typeName, slots] of Object.entries(childOrder.byType)) {
    childOrderByType.set(typeName, [...slots]);
  }
  const localSchemaSlots = new Set(
    slotNamed.slotNamed.filter((entry) => entry.rule === "local-schema-element").map((entry) => entry.slotId),
  );
  return deepFreeze({
    nsUri: desc.uri,
    typePrefix: desc.xml.typePrefix,
    childOrderByType,
    localSchemaSlots,
  });
}

/** Returns caller-supplied lowering tables or the lazily cached default BPMN tables. */
export function getLowerTables(options?: LowerToSemanticXmlOptions): BpmnLowerTables {
  if (options?.profileId === BPMN_PROFILE_ID_0_3_0) {
    if (options.lowerTables || options.lowerInputs) failProfile("INVALID_TABLES", "explicit BPMN profile requires its pinned lowering tables");
    return (cachedTables030 ??= createLowerTables());
  }
  if (options?.profileId !== undefined && options.profileId !== BPMN_PROFILE_ID) {
    failProfile("INVALID_PROFILE_ID", "unknown BPMN profile");
  }
  if (options?.lowerTables) return options.lowerTables;
  if (options?.lowerInputs || options?.inputs?.descriptor) {
    return createLowerTables({
      descriptor: options.lowerInputs?.descriptor ?? options.inputs?.descriptor,
      childOrder: options.lowerInputs?.childOrder,
      slotNamed: options.lowerInputs?.slotNamed,
    });
  }
  return (cachedDefaultTables ??= createLowerTables());
}

/** Escapes XML 1.0 text content per W-7 (`&`, `<`, `>`, CR; preserves `"` and LF/tab). */
export function escapeXmlText(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\r/g, "&#xD;");
}

/** Escapes XML 1.0 double-quoted attribute values per W-7 (adds `"`, tab, LF). */
export function escapeXmlAttr(value: string): string {
  return escapeXmlText(value)
    .replace(/"/g, "&quot;")
    .replace(/\t/g, "&#x9;")
    .replace(/\n/g, "&#xA;");
}

/** Formats scalar attribute or text values deterministically per W-7. */
export function formatXmlScalar(value: string | boolean | number): string {
  return String(value);
}

/** Converts a BPMN descriptor type name to lowerCamelCase XML tag local name. */
export function lowerFirst(name: string): string {
  return name[0]!.toLowerCase() + name.slice(1);
}

/** Resolves the XML element tag (W-2) and optional `xsi:type` (W-5) for a contained child. */
export function resolveChildTag(
  slot: FlattenedSlot,
  childLocalType: string,
  tables: BpmnLowerTables,
  prefix: string,
): { readonly tag: string; readonly xsiType?: string } {
  const ser = slot.xml?.serialize;
  const isSlotNamed = ser === "property" || ser === "xsi:type"
    || tables.localSchemaSlots.has(`${slot.declaringType}.${slot.name}`);
  const tag = `${prefix}:${isSlotNamed ? slot.name : lowerFirst(childLocalType)}`;
  const xsiType = ser === "xsi:type" && childLocalType !== slot.type
    ? `${prefix}:${tables.typePrefix}${childLocalType}`
    : undefined;
  return xsiType !== undefined ? { tag, xsiType } : { tag };
}
