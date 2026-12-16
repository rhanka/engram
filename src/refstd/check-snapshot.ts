import type { EngramDiagnostic } from "../ontology-guardian/diagnostics.js";
import type { Pin } from "../ontology-guardian/types.js";
import { REFSTD_PROFILE_ID, makeRefstdDiagnostic } from "./codes.js";
import type { RefstdCheckInput } from "./check-custody.js";
import type { LayerRow, NodeRow, RelationRow, StandardRow } from "./row-types.js";
import { REFSTD_RULES_PIN } from "./rules.js";

export type RefstdSnapshotResult =
  | { readonly ok: true; readonly input: RefstdCheckInput }
  | { readonly ok: false; readonly diagnostic: EngramDiagnostic };

const snapFail = (message: string): RefstdSnapshotResult =>
  ({ ok: false, diagnostic: makeRefstdDiagnostic("refstd-input-invalid", REFSTD_PROFILE_ID, message) });

export function copyRefstdRecord(value: unknown): Record<string, unknown> | null {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
  const descs = Object.getOwnPropertyDescriptors(value);
  const out: Record<string, unknown> = Object.create(null);
  for (const key of Reflect.ownKeys(descs)) {
    if (typeof key !== "string") return null;
    const d = descs[key];
    if (d === undefined || !d.enumerable || !("value" in d)) return null;
    out[key] = d.value;
  }
  return out;
}

function snapArray(value: unknown): readonly unknown[] | null {
  if (!Array.isArray(value)) return null;
  const descs = Object.getOwnPropertyDescriptors(value as object);
  const length: unknown = descs.length?.value;
  if (typeof length !== "number" || !Number.isSafeInteger(length) || length < 0 ||
      Reflect.ownKeys(descs).length !== length + 1) return null;
  const out: unknown[] = [];
  for (let i = 0; i < length; i++) {
    const d = Object.hasOwn(descs, i) ? descs[i] : undefined;
    if (d === undefined || !d.enumerable || !("value" in d)) return null;
    out.push(d.value);
  }
  return out;
}

const isObjectValue = (value: unknown): boolean => value !== null && typeof value === "object";

function snapRows<T>(value: unknown): T[] | null {
  const arr = snapArray(value);
  if (arr === null) return null;
  const rows: T[] = [];
  for (const row of arr) {
    const copy = copyRefstdRecord(row);
    if (copy === null || typeof copy.id !== "string") return null;
    // Row records have at most one nested level for multiplicities.
    for (const [key, value] of Object.entries(copy)) {
      if (typeof value === "function") return null;
      if (!isObjectValue(value)) continue;
      const fields = copyRefstdRecord(value);
      if (fields === null || Object.values(fields).some((field) => isObjectValue(field) || typeof field === "function")) return null;
      copy[key] = fields;
    }
    rows.push(copy as unknown as T);
  }
  return rows;
}

/** Snapshot a check input once into detached plain copies; symbol, non-enumerable, or accessor extras refuse closed. */
export function snapshotRefstdInput(input: unknown): RefstdSnapshotResult {
  try {
    const fields = copyRefstdRecord(input);
    if (fields === null) return snapFail("Input must be an object with only enumerable string-keyed data properties.");
    const { rulesPin: pinRaw, sliceNodeIds: sliceRaw } = fields;
    const standards = snapRows<StandardRow>(fields.standards);
    const layers = snapRows<LayerRow>(fields.layers);
    const nodes = snapRows<NodeRow>(fields.nodes);
    const relations = snapRows<RelationRow>(fields.relations);
    if (standards === null || layers === null || nodes === null || relations === null) {
      return snapFail("Fields standards/layers/nodes/relations must be arrays of plain rows with string id.");
    }
    let rulesPin: Pin | undefined;
    if (pinRaw !== undefined) {
      const pin = copyRefstdRecord(pinRaw);
      if (pin === null || Object.keys(pin).length !== 3 ||
          pin.id !== REFSTD_RULES_PIN.id || pin.version !== REFSTD_RULES_PIN.version || pin.contentDigest !== REFSTD_RULES_PIN.contentDigest) {
        return snapFail("rulesPin does not match REFSTD_RULES_PIN.");
      }
      rulesPin = pin as unknown as Pin;
    }
    let sliceNodeIds: readonly string[] | undefined;
    if (sliceRaw !== undefined) {
      const slice = snapArray(sliceRaw);
      if (slice === null || !slice.every((s) => typeof s === "string")) return snapFail("sliceNodeIds must be an array of strings.");
      sliceNodeIds = slice as string[];
    }
    return { ok: true, input: { standards, layers, nodes, relations, ...(rulesPin !== undefined ? { rulesPin } : {}), ...(sliceNodeIds !== undefined ? { sliceNodeIds } : {}) } };
  } catch {
    return snapFail("Input could not be read.");
  }
}
