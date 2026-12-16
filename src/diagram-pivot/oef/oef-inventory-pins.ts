// engram.sparx-bridge/0.1 — pin faults, reconciliation validation and
// per-construct coverage for the closed OEF inventory (lot O2). Split from
// oef-inventory.ts at the counted-line ceiling (round 1). The reconciliation
// record is validated here and never authored here: a self-authored inventory
// proves nothing about itself (plan §0, no self-certification), and the
// record lives off-repository with the pins it reconciled against (§3.1).
// Every pin is compared against the recorded literals, algorithm included,
// so matching caller-supplied pins cannot freeze an arbitrary version.
import { isRecord } from "../check-internal.js";
import { OEF_INVENTORY, OEF_INVENTORY_FORMAT, OEF_INVENTORY_NAMESPACE, OEF_INVENTORY_SCHEMA_VERSION, inventoryDigestOf } from "./oef-inventory.js";
import type { OefInventoryEntry, OefInventoryPins } from "./oef-inventory.js";

export type InventoryStanding = { readonly status: "frozen" } | { readonly status: "draft"; readonly faults: readonly string[] };

const DIGEST = /^[0-9a-f]{64}$/, PLACEHOLDER = /unset|unmeasured|placeholder|todo|tbd|unknown|xxx/i, REPEATED = /^(.)\1*$/;
function digestFaults(field: string, value: string | null): readonly string[] {
  if (value === null) return [`unmeasured:${field}`];
  const trimmed = value.trim();
  return trimmed === "" ? [`blank:${field}`] : PLACEHOLDER.test(trimmed) || !DIGEST.test(trimmed) || REPEATED.test(trimmed) ? [`placeholder:${field}`] : [];
}
function pinFaults(pins: OefInventoryPins): readonly string[] {
  const faults: string[] = [...digestFaults("schemaDigest", pins.schemaDigest?.value ?? null)];
  if (pins.schemaDigest?.algorithm !== "sha256") faults.push("algorithm:schemaDigest");
  if (pins.format !== OEF_INVENTORY_FORMAT) faults.push("mismatch:format");
  if (pins.namespace !== OEF_INVENTORY_NAMESPACE) faults.push("mismatch:namespace");
  if (pins.schemaVersion !== OEF_INVENTORY_SCHEMA_VERSION) faults.push("mismatch:schemaVersion");
  const format = digestFaults("inventoryDigest", pins.inventoryDigest ?? null);
  faults.push(...(format.length > 0 || pins.inventoryDigest === inventoryDigestOf(OEF_INVENTORY) ? format : ["mismatch:inventoryDigest"]));
  return faults;
}
const count = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 0;
/** The independent reconciliation record is validated, never authored: zero
 * missing, zero extra, equal counts and the pins it reconciled against,
 * digest algorithm included (independently recorded on the reconciliation
 * record itself, never inherited from caller-supplied pins). */
function reconciliationFaults(pins: OefInventoryPins, record: unknown): readonly string[] {
  if (record === undefined || record === null) return ["absent:reconciliation"];
  if (!isRecord(record)) return ["shape:reconciliation"];
  const reconciled = record.pins, { schemaConstructs, inventory, missing, extra, outcome } = record;
  if (!isRecord(reconciled) || record.format !== OEF_INVENTORY_FORMAT || !count(schemaConstructs) || !count(inventory) || !count(missing) || !count(extra) || (outcome !== "pass" && outcome !== "fail")) return ["shape:reconciliation"];
  const rawDigest = reconciled.schemaDigest;
  const recAlgorithm = isRecord(rawDigest) ? rawDigest.algorithm : reconciled.algorithm;
  const recValue = isRecord(rawDigest) ? rawDigest.value : rawDigest;
  const conflictAlgorithm = isRecord(rawDigest) && reconciled.algorithm !== undefined && reconciled.algorithm !== rawDigest.algorithm;
  const faults: string[] = [];
  if (outcome !== "pass") faults.push("outcome:reconciliation");
  if (missing !== 0) faults.push("missing:reconciliation");
  if (extra !== 0) faults.push("extra:reconciliation");
  if (schemaConstructs !== inventory || inventory !== OEF_INVENTORY.length) faults.push("count:reconciliation");
  if (conflictAlgorithm || reconciled.namespace !== pins.namespace || reconciled.schemaVersion !== pins.schemaVersion || reconciled.inventoryDigest !== pins.inventoryDigest || recValue !== pins.schemaDigest.value || recAlgorithm !== "sha256" || recAlgorithm !== pins.schemaDigest.algorithm) faults.push("pins:reconciliation");
  return faults;
}
/** Frozen only when every pin is real and the reconciliation record closes; a
 * draft is the honest state and O5 asserts no coverage claim on one (§3.1). */
export function inventoryStanding(pins: OefInventoryPins, record: unknown): InventoryStanding {
  const faults = [...pinFaults(pins), ...reconciliationFaults(pins, record)];
  return faults.length === 0 ? Object.freeze({ status: "frozen" as const }) : Object.freeze({ status: "draft" as const, faults: Object.freeze(faults) });
}
/** Per-construct proof: one import discriminator per entry. A construct left
 * uncovered, refused in scope, declared twice, or a case with no entry is a
 * fault named by id, so deleting any single case fails by name (§3.1). */
export function coverageFaults(entries: readonly OefInventoryEntry[], cases: readonly string[]): readonly string[] {
  const faults: string[] = [], declared = new Set<string>(), covered = new Set(cases);
  for (const one of entries) {
    if (declared.has(one.id)) { faults.push(`duplicate:${one.id}`); continue; }
    declared.add(one.id);
    if (one.handling !== "projected" && one.handling !== "typed-property" && one.handling !== "extension") faults.push(`refused-in-scope:${one.id}`);
    if (!covered.has(one.id)) faults.push(`uncovered:${one.id}`);
  }
  for (const id of cases) if (!declared.has(id)) faults.push(`extra:${id}`);
  return faults;
}
