import { readFileSync } from "node:fs";
import { join } from "node:path";
import { deepFreeze } from "./freeze.js";
import { BPMN_MODDLE_VENDOR_DIR } from "./pins.js";

export interface DescriptorProperty {
  name: string; type: string; isAttr?: boolean; isMany?: boolean; isReference?: boolean; isVirtual?: boolean;
  isBody?: boolean; isId?: boolean; replaces?: string; redefines?: string; default?: unknown;
  xml?: { serialize?: string };
}
export interface DescriptorType { name: string; isAbstract?: boolean; superClass?: string[];
  properties?: DescriptorProperty[]; }
export interface BpmnDescriptor {
  name: string; uri: string; prefix: string; types: DescriptorType[];
  enumerations: { name: string; literalValues: { name: string }[] }[]; xml: { tagAlias: string; typePrefix: string };
}
export interface FlattenedSlot extends DescriptorProperty { declaringType: string; }
export type TiersTable = { core: string[]; extended: string[]; out: string[] };
export type ExcludedSlotsTable = { global: { slot: string }[]; perType: { type: string; slot: string }[] };
export type TypeClass = "K-1" | "K-2" | "K-3" | "K-4";
export const SCALAR_TYPES = deepFreeze(new Set(["String", "Boolean", "Integer", "Real"]));
const PORT_TYPES = new Set(["DataInput", "DataOutput"]);
/** Reads the vendored bpmn.json descriptor (spec §2.2, §3.1). */
export function loadBpmnDescriptor(vendorDir: string = BPMN_MODDLE_VENDOR_DIR): BpmnDescriptor {
  return JSON.parse(readFileSync(join(vendorDir, "resources/bpmn/json/bpmn.json"), "utf8")) as BpmnDescriptor;
}
/** Indexes ancestry for one descriptor read or generation. Each reachable type is expanded once per subtype. */
export function createSubtypeLookup(desc: BpmnDescriptor) {
  const parents = new Map(desc.types.map((t) => [t.name, t.superClass]));
  const ancestry = new Map<string, Set<string>>();
  return (sub: string, sup: string): boolean => {
    let reached = ancestry.get(sub);
    if (!reached) {
      reached = new Set([sub]);
      // Set iteration visits parents added during the walk and skips shared ancestors.
      for (const name of reached) {
        for (const parent of parents.get(name) ?? []) reached.add(parent);
      }
      ancestry.set(sub, reached);
    }
    return reached.has(sup);
  };
}
/** Returns true when `sub` equals or inherits from `sup` in `descriptor`. */
export function isSubtypeOf(desc: BpmnDescriptor, sub: string, sup: string): boolean {
  return createSubtypeLookup(desc)(sub, sup);
}
/** Flattens slots of `typeName` per G-9 (`replaces`) and G-10 (`superClass` depth-first). */
export function flattenTypeSlots(desc: BpmnDescriptor, typeName: string): FlattenedSlot[] {
  const byName = new Map(desc.types.map((t) => [t.name, t])), seen = new Set<string>(), ord: DescriptorType[] = [];
  const visit = (n: string): void => {
    if (seen.has(n)) return; seen.add(n);
    const t = byName.get(n); if (!t) return;
    for (const sup of t.superClass ?? []) visit(sup);
    ord.push(t);
  };
  visit(typeName);
  const rep = new Set(ord.flatMap((t) => (t.properties ?? []).flatMap((p) => (p.replaces ? [p.replaces] : []))));
  return ord.flatMap((t) => (t.properties ?? [])
    .filter((p) => !rep.has(`${t.name}#${p.name}`)).map((p) => ({ ...p, declaringType: t.name })));
}
/** Computes §3.1 descriptor counts, `replaces`, and flagged slot lists. */
export function computeDescriptorStats(desc: BpmnDescriptor) {
  const byName = new Map(desc.types.map((t) => [t.name, t])), enums = new Set(desc.enumerations.map((e) => e.name)),
    own = desc.types.flatMap((t) => (t.properties ?? []).map((p) => ({ owner: t.name, ...p }))),
    concrete = desc.types.filter((t) => !t.isAbstract), sid = (p: { owner: string; name: string }) =>
      `${p.owner}.${p.name}`, n = (fn: (p: (typeof own)[number]) => unknown) => own.filter(fn).length,
    f = (fn: (p: (typeof own)[number]) => unknown) => own.filter(fn),
    hasId = (t: DescriptorType) => flattenTypeSlots(desc, t.name).some((s) => s.isId);
  return {
    types: desc.types.length, abstract: desc.types.length - concrete.length, concrete: concrete.length,
    enumerations: desc.enumerations.length, ownProperties: own.length, concreteWithId: concrete.filter(hasId).length,
    isAttr: n((p) => p.isAttr), isMany: n((p) => p.isMany), isReference: n((p) => p.isReference),
    isReferenceMany: n((p) => p.isReference && p.isMany), defaults: n((p) => "default" in p),
    isVirtual: n((p) => p.isVirtual), isBody: n((p) => p.isBody), isId: n((p) => p.isId),
    multiSuper: desc.types.filter((t) => (t.superClass?.length ?? 0) > 1).length, redefines: n((p) => p.redefines),
    replaces: f((p) => p.replaces).map((p) => `${sid(p)}->${p.replaces}`),
    xsiTypeSlots: f((p) => p.xml?.serialize === "xsi:type").map(sid),
    propertySlots: f((p) => p.xml?.serialize === "property").map(sid), virtualSlots: f((p) => p.isVirtual).map(sid),
    scalarTypes: { String: n((p) => p.type === "String"), Boolean: n((p) => p.type === "Boolean"),
      Integer: n((p) => p.type === "Integer"), Real: n((p) => p.type === "Real") },
    elementTypedSlots: n((p) => p.type === "Element"), externalTypedSlots: n((p) =>
      !SCALAR_TYPES.has(p.type) && p.type !== "Element" && !byName.has(p.type) && !enums.has(p.type)),
    nonVirtualCells: concrete.reduce((s, t) => s + flattenTypeSlots(desc, t.name)
      .filter((x) => !x.isVirtual).length, 0), typesWithoutSuperClass: desc.types
      .filter((t) => !(t.superClass?.length ?? 0)).map((t) => t.name),
    typesWithoutId: desc.types.filter((t) => !hasId(t)).map((t) => t.name) };
}
/** Classifies the 120 concrete types into K-1..K-4 per §3.11 predicates. */
export function deriveClasses(desc: BpmnDescriptor, tiers: TiersTable) {
  const outSet = new Set(tiers.out), usable = { "K-1": 0, "K-2": 0, "K-3": 0, "K-4": 0, total: 0 };
  const classes: Record<TypeClass, string[]> = { "K-1": [], "K-2": [], "K-3": [], "K-4": [] };
  for (const type of desc.types.filter((e) => !e.isAbstract)) {
    const flat = flattenTypeSlots(desc, type.name);
    const k: TypeClass = PORT_TYPES.has(type.name) ? "K-2" : !flat.some((s) => s.isId) ? "K-4"
      : flat.some((s) => s.name === "sourceRef" && s.isReference && !s.isMany) &&
          flat.some((s) => s.name === "targetRef" && s.isReference && !s.isMany) ? "K-3" : "K-1";
    classes[k].push(type.name); if (!outSet.has(type.name)) { usable[k]++; usable.total++; }
  }
  const concrete = { "K-1": classes["K-1"].length, "K-2": classes["K-2"].length,
    "K-3": classes["K-3"].length, "K-4": classes["K-4"].length, total: usable.total + tiers.out.length };
  return { profileId: "bpmn@2", counts: { concrete, usable }, classes };
}
/** Derives §3.11 carriers over all 318 own properties. */
export function deriveSlotCarriers(desc: BpmnDescriptor, tiers: TiersTable,
  excl: ExcludedSlotsTable, ct: ReturnType<typeof deriveClasses>) {
  const isSubtype = createSubtypeLookup(desc);
  const outSet = new Set(tiers.out), exclSet = new Set(excl.global.map((e) => e.slot)),
    enums = new Set(desc.enumerations.map((e) => e.name)), usable = desc.types.filter(
      (t) => !t.isAbstract && !outSet.has(t.name)), classOf = new Map<string, TypeClass>();
  for (const k of ["K-1", "K-2", "K-3", "K-4"] as const) for (const n of ct.classes[k]) classOf.set(n, k);
  const kindOf = (k: TypeClass) => (k === "K-2" ? "port" : k === "K-3" ? "relation" : "entity"),
    counts: Record<string, number> = { "record-key": 0, "scalar-attribute": 0, "reference-attribute": 0,
      endpoint: 0, "containment-relation": 0, "reference-relation": 0, derived: 0, none: 0, total: 0 },
    refKinds = { entity: 0, port: 0, relation: 0 }, cont = { declared: 0, unused: 0 }, refRel = { declared: 0, out: 0 };
  const classify = (t: DescriptorType, p: DescriptorProperty) => {
    const slot = `${t.name}.${p.name}`;
    if (p.isVirtual || exclSet.has(slot)) return { slot, carrier: "none" };
    if (p.isId) return { slot, carrier: "record-key" };
    if (t.name === "FlowNode" && (p.name === "incoming" || p.name === "outgoing")) return { slot, carrier: "derived" };
    if (SCALAR_TYPES.has(p.type) || enums.has(p.type)) return { slot, carrier: "scalar-attribute" };
    const hasH = usable.some((u) => flattenTypeSlots(desc, u.name)
      .some((s) => s.declaringType === t.name && s.name === p.name));
    if (!p.isReference) { const declared = hasH && usable.some((u) => isSubtype(u.name, p.type));
      cont[declared ? "declared" : "unused"]++; return { slot, carrier: "containment-relation", declared }; }
    const kinds = p.type === "Element" ? ["entity", "port", "relation"] : [...new Set(usable
      .filter((u) => isSubtype(u.name, p.type)).map((u) => kindOf(classOf.get(u.name)!)))];
    if (classOf.get(t.name) === "K-3" && (p.name === "sourceRef" || p.name === "targetRef") && kinds.length)
      return { slot, carrier: "endpoint" };
    if (kinds.length === 1) { refKinds[kinds[0] as keyof typeof refKinds]++;
      return { slot, carrier: "reference-attribute", refKind: kinds[0]! }; }
    if (kinds.length > 1) { refRel[hasH ? "declared" : "out"]++;
      return { slot, carrier: "reference-relation", declared: hasH }; }
    return { slot, carrier: "none" };
  };
  const slots = desc.types.flatMap((t) => (t.properties ?? []).map((p) => {
    const e = classify(t, p); counts[e.carrier] = (counts[e.carrier] ?? 0) + 1; counts["total"]!++; return e;
  }));
  return { profileId: "bpmn@2", counts, referenceAttributeKinds: refKinds,
    containmentCounts: cont, referenceRelationCounts: refRel, slots };
}
