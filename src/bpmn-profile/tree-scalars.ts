import { SCALAR_TYPES, type FlattenedSlot } from "./descriptor.js";
import {
  BPMN_ID_PATTERN,
  MAX_CONTAINMENT_DEPTH,
  MAX_DOCUMENT_NODES,
  isPlainObject,
  type BpmnTreeIndex,
  type BpmnTreeRuleCode,
} from "./tree-types.js";

export type EmitTreeFinding = (code: BpmnTreeRuleCode, path: string, message: string) => void;

export interface RawCheckState {
  visits: number;
  limitHit: boolean;
}

export interface ScalarCheckContext {
  readonly index: BpmnTreeIndex;
  readonly docIds: ReadonlySet<string>;
  readonly seenIds: Set<string>;
  readonly emit: EmitTreeFinding;
}

/** Returns true when `value` contains only valid XML 1.0 Char code points (S-9). */
export function isXmlCharData(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const c = value.charCodeAt(i);
    if (c < 0x20) {
      if (c !== 0x09 && c !== 0x0a && c !== 0x0d) return false;
    } else if (c >= 0xd800 && c <= 0xdbff) {
      const low = i + 1 < value.length ? value.charCodeAt(i + 1) : 0;
      if (low < 0xdc00 || low > 0xdfff) return false;
      i++;
    } else if ((c >= 0xdc00 && c <= 0xdfff) || c === 0xfffe || c === 0xffff) {
      return false;
    }
  }
  return true;
}

/** Checks S-8 null, S-9 XML chars, and S-10 depth/visit limits inside unmapped or excluded subtrees. */
export function checkRawTreeValues(
  val: unknown,
  path: string,
  emit: EmitTreeFinding,
  ancestors: Set<object>,
  depth = 0,
  state: RawCheckState = { visits: 0, limitHit: false },
): void {
  if (state.limitHit) return;
  if (++state.visits > MAX_DOCUMENT_NODES) {
    state.limitHit = true;
    emit("S-10", path, `document exceeds ${MAX_DOCUMENT_NODES} nodes`);
    return;
  }
  if (val === null) {
    emit("S-8", path, "null value is not allowed");
    return;
  }
  if (typeof val === "string") {
    if (!isXmlCharData(val)) emit("S-9", path, "invalid XML 1.0 character");
    return;
  }
  const isArr = Array.isArray(val);
  if (!isArr && !isPlainObject(val)) return;
  if (ancestors.has(val)) return;
  if (depth > MAX_CONTAINMENT_DEPTH) {
    emit("S-10", path, `depth exceeds ${MAX_CONTAINMENT_DEPTH}`);
    return;
  }
  ancestors.add(val);
  if (isArr) {
    for (let i = 0; i < val.length && !state.limitHit; i++) {
      checkRawTreeValues(val[i], `${path}[${i}]`, emit, ancestors, depth + 1, state);
    }
  } else {
    for (const [k, v] of Object.entries(val)) {
      if (state.limitHit) break;
      if (!isXmlCharData(k)) emit("S-9", `${path}.${k}`, "invalid XML 1.0 character in key");
      checkRawTreeValues(v, `${path}.${k}`, emit, ancestors, depth + 1, state);
    }
  }
  ancestors.delete(val);
}

/** Validates scalar, enum, id (S-5), and reference (S-7) slot values. */
export function checkSlotScalar(
  val: unknown,
  slot: FlattenedSlot,
  path: string,
  ctx: ScalarCheckContext,
): void {
  const { index, docIds, seenIds, emit } = ctx;
  if (slot.isId) {
    if (typeof val !== "string") { emit("S-5", path, "id must be a string"); return; }
    if (!isXmlCharData(val)) emit("S-9", path, "invalid XML 1.0 character");
    if (!BPMN_ID_PATTERN.test(val)) emit("S-5", path, `invalid id ${val}`);
    if (seenIds.has(val)) emit("S-5", path, `duplicate id ${val}`);
    seenIds.add(val);
    return;
  }
  if (slot.isReference) {
    if (typeof val !== "string") { emit("S-7", path, "reference must be an id string"); return; }
    if (!isXmlCharData(val)) emit("S-9", path, "invalid XML 1.0 character");
    if (!docIds.has(val)) emit("S-7", path, `${val} resolves to nothing`);
    return;
  }
  if (slot.type === "String") {
    if (typeof val !== "string") { emit("S-4", path, "expected String"); return; }
    if (!isXmlCharData(val)) emit("S-9", path, "invalid XML 1.0 character");
  } else if (slot.type === "Boolean") {
    if (typeof val !== "boolean") emit("S-4", path, "expected Boolean");
  } else if (slot.type === "Integer") {
    if (typeof val !== "number" || !Number.isSafeInteger(val)) emit("S-4", path, "expected Integer");
  } else if (SCALAR_TYPES.has(slot.type)) {
    emit("S-4", path, `unsupported scalar type ${slot.type}`);
  } else {
    const literals = index.enums.get(slot.type);
    if (typeof val !== "string") { emit("S-4", path, `expected enum ${slot.type}`); return; }
    if (!isXmlCharData(val)) emit("S-9", path, "invalid XML 1.0 character");
    if (!literals?.has(val)) emit("S-4", path, `invalid literal ${val} for ${slot.type}`);
  }
}
