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

function ownDataCopy(row: unknown): Record<string, unknown> | null {
  if (row === null || typeof row !== "object" || Array.isArray(row)) return null;
  const descs = Object.getOwnPropertyDescriptors(row);
  const out: Record<string, unknown> = {};
  for (const key of Reflect.ownKeys(row)) {
    if (typeof key !== "string") return null;
    const d = descs[key];
    if (d === undefined || !d.enumerable || !("value" in d)) return null;
    out[key] = d.value;
  }
  return out;
}

function snapArray(value: unknown): readonly unknown[] | null {
  if (!Array.isArray(value) || Object.getOwnPropertySymbols(value).length > 0) return null;
  for (const key of Object.getOwnPropertyNames(value)) {
    if (key === "length") continue;
    const d = Object.getOwnPropertyDescriptor(value, key);
    if (d === undefined || !d.enumerable || !("value" in d)) return null;
  }
  return [...value];
}

function snapRows<T>(value: unknown): T[] | null {
  const arr = snapArray(value);
  if (arr === null) return null;
  const rows: T[] = [];
  for (const row of arr) {
    const copy = ownDataCopy(row);
    if (copy === null || typeof copy.id !== "string") return null;
    rows.push(copy as unknown as T);
  }
  return rows;
}

/** Snapshot a check input once into detached plain copies; symbol, non-enumerable, or accessor extras refuse closed. */
export function snapshotRefstdInput(input: unknown): RefstdSnapshotResult {
  try {
    if (input === null || typeof input !== "object" || Array.isArray(input)) return snapFail("Input must be an object.");
    const descs = Object.getOwnPropertyDescriptors(input);
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string") return snapFail("Input carries a symbol property.");
      const d = descs[key];
      if (d === undefined || !d.enumerable || !("value" in d)) return snapFail("Input carries a non-enumerable or accessor property.");
    }
    const field = (k: string): unknown => descs[k]?.value;
    const standards = snapRows<StandardRow>(field("standards"));
    const layers = snapRows<LayerRow>(field("layers"));
    const nodes = snapRows<NodeRow>(field("nodes"));
    const relations = snapRows<RelationRow>(field("relations"));
    if (standards === null || layers === null || nodes === null || relations === null) {
      return snapFail("Fields standards/layers/nodes/relations must be arrays of plain rows with string id.");
    }
    for (const rel of relations) {
      const rec = rel as unknown as Record<string, unknown>;
      for (const k of ["source_multiplicity", "target_multiplicity"] as const) {
        const m = rec[k];
        if (m !== undefined && m !== null && typeof m === "object") {
          const copy = ownDataCopy(m);
          if (copy === null) return snapFail("Relation multiplicity must be a plain data object.");
          rec[k] = copy;
        }
      }
    }
    const pinRaw = field("rulesPin");
    let rulesPin: Pin | undefined;
    if (pinRaw !== undefined) {
      const pin = ownDataCopy(pinRaw);
      if (pin === null || pin.id !== REFSTD_RULES_PIN.id || pin.version !== REFSTD_RULES_PIN.version || pin.contentDigest !== REFSTD_RULES_PIN.contentDigest) {
        return snapFail("rulesPin does not match REFSTD_RULES_PIN.");
      }
      rulesPin = pin as unknown as Pin;
    }
    const sliceRaw = field("sliceNodeIds");
    let sliceNodeIds: readonly string[] | undefined;
    if (sliceRaw !== undefined) {
      const slice = snapArray(sliceRaw);
      if (slice === null || !slice.every((s) => typeof s === "string")) return snapFail("sliceNodeIds must be an array of strings.");
      sliceNodeIds = slice as string[];
    }
    return { ok: true, input: { standards, layers, nodes, relations, ...(rulesPin !== undefined ? { rulesPin } : {}), ...(sliceNodeIds !== undefined ? { sliceNodeIds } : {}) } };
  } catch (err) {
    return snapFail(err instanceof Error ? err.message : "Input could not be read.");
  }
}
