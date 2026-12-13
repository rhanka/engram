import { SCALAR_TYPES, type BpmnDescriptor, type DescriptorType } from "./descriptor-core.js";
import { failProfile, type BpmnProfileErrorCode, type BpmnProfileTables } from "./profile-types.js";

const optBool = (v: unknown): boolean => v === undefined || typeof v === "boolean";

function checkPartition(actual: readonly string[], expected: Set<string>, code: BpmnProfileErrorCode) {
  if (actual.some((n) => typeof n !== "string")) {
    failProfile("INVALID_TABLES", "partition entry must be a string");
  }
  if (actual.length !== expected.size || new Set(actual).size !== expected.size
    || actual.some((n) => !expected.has(n))) {
    failProfile(code, "partition mismatch against descriptor concrete types");
  }
}

function checkSupertypeCycles(byName: Map<string, DescriptorType>) {
  const state = new Map<string, 1 | 2>();
  const visit = (name: string): void => {
    const st = state.get(name);
    if (st === 1) failProfile("SUPERTYPE_CYCLE", `supertype cycle involving ${name}`);
    if (st === 2) return;
    state.set(name, 1);
    for (const sup of byName.get(name)?.superClass ?? []) visit(sup);
    state.set(name, 2);
  };
  for (const name of byName.keys()) visit(name);
}

/** Validates descriptor and L1b tables and indexes lookup sets for Profile generation. */
export function prepareProfileInputs(desc: BpmnDescriptor, tables: BpmnProfileTables) {
  if (!desc || typeof desc.prefix !== "string" || !desc.prefix
    || !Array.isArray(desc.types) || !Array.isArray(desc.enumerations)) {
    failProfile("INVALID_DESCRIPTOR", "descriptor requires prefix, types, and enumerations");
  }
  const cls = tables?.classes?.classes;
  const arrs = [
    tables?.tiers?.core, tables?.tiers?.extended, tables?.tiers?.out,
    tables?.excluded?.global, tables?.excluded?.perType, tables?.requiredSlots?.requiredSlots,
    cls?.["K-1"], cls?.["K-2"], cls?.["K-3"], cls?.["K-4"],
  ];
  if (!arrs.every(Array.isArray)) {
    failProfile("INVALID_TABLES", "tables must provide tiers, excluded, classes, and requiredSlots");
  }
  const enumMap = new Map<string, string[]>();
  const byName = new Map<string, DescriptorType>();
  for (const e of desc.enumerations) {
    if (!e || typeof e.name !== "string" || !e.name || !Array.isArray(e.literalValues)) {
      failProfile("INVALID_DESCRIPTOR", "malformed enumeration entry");
    }
    if (e.name === "Element" || SCALAR_TYPES.has(e.name)) {
      failProfile("INVALID_DESCRIPTOR", `reserved enumeration name ${e.name}`);
    }
    if (enumMap.has(e.name)) failProfile("DUPLICATE_ENUMERATION", `duplicate enumeration ${e.name}`);
    const literals: string[] = [];
    for (const v of e.literalValues) {
      if (!v || typeof v.name !== "string" || !v.name) {
        failProfile("INVALID_DESCRIPTOR", `malformed literal on enumeration ${e.name}`);
      }
      literals.push(v.name);
    }
    enumMap.set(e.name, literals);
  }
  for (const t of desc.types) {
    if (!t || typeof t.name !== "string" || !t.name || !optBool(t.isAbstract)
      || (t.superClass !== undefined && !Array.isArray(t.superClass))
      || (t.properties !== undefined && !Array.isArray(t.properties))) {
      failProfile("INVALID_DESCRIPTOR", "malformed descriptor type entry");
    }
    if (t.name === "Element" || SCALAR_TYPES.has(t.name) || enumMap.has(t.name)) {
      failProfile("INVALID_DESCRIPTOR", `reserved or colliding type name ${t.name}`);
    }
    if (byName.has(t.name)) failProfile("DUPLICATE_TYPE", `duplicate type ${t.name}`);
    byName.set(t.name, t);
  }
  const concrete = new Set(desc.types.filter((t) => !t.isAbstract).map((t) => t.name));
  checkPartition([...tables.tiers.core, ...tables.tiers.extended, ...tables.tiers.out],
    concrete, "TIER_PARTITION_MISMATCH");
  checkPartition([...cls!["K-1"], ...cls!["K-2"], ...cls!["K-3"], ...cls!["K-4"]],
    concrete, "CLASS_PARTITION_MISMATCH");
  const classOf = new Map(
    (["K-1", "K-2", "K-3", "K-4"] as const).flatMap((k) => cls![k].map((n) => [n, k] as const)),
  );
  const exclGlobal = new Set<string>();
  for (const e of tables.excluded.global) {
    if (!e || typeof e.slot !== "string") failProfile("INVALID_TABLES", "malformed excluded.global entry");
    exclGlobal.add(e.slot);
  }
  const exclPer = new Set<string>();
  for (const e of tables.excluded.perType) {
    if (!e || typeof e.type !== "string" || typeof e.slot !== "string") {
      failProfile("INVALID_TABLES", "malformed excluded.perType entry");
    }
    exclPer.add(`${e.type}|${e.slot}`);
  }
  const reqSet = new Set<string>();
  for (const r of tables.requiredSlots.requiredSlots) {
    if (!r || typeof r.slotId !== "string" || typeof r.usable !== "boolean") {
      failProfile("INVALID_TABLES", "malformed requiredSlots entry");
    }
    if (r.usable) reqSet.add(r.slotId);
  }
  const ownSlots = new Set<string>();
  for (const t of desc.types) {
    for (const sup of t.superClass ?? []) {
      if (typeof sup !== "string") failProfile("INVALID_DESCRIPTOR", `${t.name} non-string supertype`);
      if (!byName.has(sup)) failProfile("UNKNOWN_SUPERTYPE", `${t.name} unknown supertype ${sup}`);
      if (classOf.get(sup) === "K-2" || classOf.get(sup) === "K-3") {
        failProfile("INVALID_SUPERTYPE_CLASS", `${t.name} inherits from K-2/K-3 ${sup}`);
      }
    }
    const propertyNames = new Set<string>();
    for (const p of t.properties ?? []) {
      if (!p || typeof p.name !== "string" || !p.name
        || ![p.isMany, p.isReference, p.isVirtual, p.isId].every(optBool)) {
        failProfile("INVALID_DESCRIPTOR", `malformed property on ${t.name}`);
      }
      const slot = `${t.name}.${p.name}`;
      if (propertyNames.has(p.name)) failProfile("INVALID_DESCRIPTOR", `duplicate property ${slot}`);
      propertyNames.add(p.name);
      ownSlots.add(slot);
      if (p.isVirtual || exclGlobal.has(slot)) continue;
      if (p.type === "Real") failProfile("UNSUPPORTED_SCALAR_TYPE", `Real on ${slot}`);
      if (!SCALAR_TYPES.has(p.type) && !enumMap.has(p.type) && p.type !== "Element" && !byName.has(p.type)) {
        failProfile("UNKNOWN_SLOT_TYPE", `unknown type ${String(p.type)} on ${slot}`);
      }
    }
  }
  checkSupertypeCycles(byName);
  if (tables.excluded.global.some((e) => !ownSlots.has(e.slot))
    || tables.excluded.perType.some((e) => !byName.has(e.type) || !ownSlots.has(e.slot))) {
    failProfile("UNKNOWN_EXCLUDED_SLOT", "excluded table references unknown type or slot");
  }
  if (tables.requiredSlots.requiredSlots.some((r) => !ownSlots.has(r.slotId))) {
    failProfile("UNKNOWN_REQUIRED_SLOT", "requiredSlots references unknown slot");
  }
  const outSet = new Set(tables.tiers.out);
  return {
    enumMap, exclGlobal, exclPer, outSet, reqSet, classOf,
    usable: desc.types.filter((t) => !t.isAbstract && !outSet.has(t.name)),
  };
}
