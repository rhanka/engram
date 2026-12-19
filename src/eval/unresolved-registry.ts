import { readFileSync } from "node:fs";
import { join } from "node:path";
import { canonicalBytes, digestOfPreimage, sha256Hex } from "../ontology-guardian/canonical.js";
import { isDigest } from "../ontology-guardian/types.js";
import { LinkedRefusal } from "../retrieval/linked/refusal.js";
import { writeImmutable0600 } from "./judge-bundle-write.js";
import { closedArray, closedRecord } from "./judge-ext-input-payload.js";
import { compareCodeUnitStrings } from "./judge-ext-order.js";
import { isCompatibleDeterministicUnresolvedRow, type DeterministicUnresolvedRow } from "./judge-ext-registry-types.js";

const FILENAME = "deterministic-unresolved.jsonl";
const stringIsWellFormed = (String.prototype as unknown as { isWellFormed(this: string): boolean }).isWellFormed;
const wellFormed = (value: unknown): value is string => typeof value === "string" && stringIsWellFormed.call(value);

/** Caller-supplied registration for one card and one obligation enumeration. */
export interface RegistryRegistration {
  readonly cardDigest: string;
  readonly sourceSha256s: ReadonlySet<string>;
  readonly fieldPaths: ReadonlySet<string>;
}

export class UnresolvedRegistryRefusal extends LinkedRefusal {
  readonly ok = false;
  readonly reason = "INVALID_DETERMINISTIC_UNRESOLVED";
  constructor() {
    super("invalid_input");
  }
}

interface RegistrySnapshot {
  readonly ok: true;
  readonly rows: readonly DeterministicUnresolvedRow[];
  readonly deterministicUnresolvedDigest: string;
  readonly deterministicUnresolvedSha256: string;
}
type RegistryResult = RegistrySnapshot | UnresolvedRegistryRefusal;

function hasWellFormedRowStrings(row: DeterministicUnresolvedRow): boolean {
  const extras = row.kind === "field-value" ? [row.fieldPath] : row.kind === "event-pair" ? (row.relatedClassUnitIds ?? []) : [];
  return wellFormed(row.unitId) && row.endpointIds.every(wellFormed) && extras.every(wellFormed);
}
function freezeRow(row: DeterministicUnresolvedRow): DeterministicUnresolvedRow {
  Object.freeze(row.loci);
  Object.freeze(row.endpointIds);
  if (row.kind === "event-pair" && row.relatedClassUnitIds !== undefined) Object.freeze(row.relatedClassUnitIds);
  return Object.freeze(row);
}
function classIndexKey(source: string, endpointId: string): string {
  return `${source}:${endpointId}`;
}

function validateRows(rows: readonly unknown[], registration: RegistryRegistration, sort: boolean): DeterministicUnresolvedRow[] {
  const { cardDigest, sourceSha256s, fieldPaths } = registration;
  if (!isDigest(cardDigest)) {
    throw new UnresolvedRegistryRefusal();
  }
  const checked = rows.map(raw => {
    if (!isCompatibleDeterministicUnresolvedRow(raw)) {
      throw new UnresolvedRegistryRefusal();
    }
    const row = raw as DeterministicUnresolvedRow;
    if (!hasWellFormedRowStrings(row) || row.cardDigest !== cardDigest || !sourceSha256s.has(row.sourceSha256)) {
      throw new UnresolvedRegistryRefusal();
    }
    if (row.kind === "field-value" && !fieldPaths.has(row.fieldPath)) {
      throw new UnresolvedRegistryRefusal();
    }
    return row;
  });
  if (sort) {
    checked.sort((a, b) => compareCodeUnitStrings(a.unitId, b.unitId));
  }
  const classes = new Map<string, string[]>();
  let previous = "";
  for (const row of checked) {
    if (row.unitId <= previous) {
      throw new UnresolvedRegistryRefusal();
    }
    previous = row.unitId;
    if (row.kind === "class") {
      const key = classIndexKey(row.sourceSha256, row.endpointIds[0]);
      const ids = classes.get(key) ?? [];
      ids.push(row.unitId);
      classes.set(key, ids);
    }
  }
  for (const row of checked) {
    if (row.kind === "event-pair") {
      const expected = row.endpointIds.flatMap(endpoint => classes.get(classIndexKey(row.sourceSha256, endpoint)) ?? []).sort();
      if (canonicalBytes(expected) !== canonicalBytes(row.relatedClassUnitIds ?? [])) {
        throw new UnresolvedRegistryRefusal();
      }
    }
  }
  return checked;
}

function snapshot(rows: readonly DeterministicUnresolvedRow[], bytes: string): RegistrySnapshot {
  const frozen = Object.freeze(rows.map(freezeRow));
  return Object.freeze({
    ok: true,
    rows: frozen,
    deterministicUnresolvedDigest: digestOfPreimage(frozen),
    deterministicUnresolvedSha256: sha256Hex(bytes),
  });
}

/** Atomically publish L13a rows with their validated card and source stamps. */
export function writeUnresolvedRegistry(directory: string, rows: unknown, registration: RegistryRegistration): RegistryResult {
  try {
    const raw = closedArray(rows, "registry rows").map(value => {
      // Snapshot descriptors here. The shared L13a validator owns the per-kind member set.
      const row = closedRecord(value, [], Object.keys(value as object), "registry row");
      return Object.fromEntries(Object.entries(row).map(([key, member]) => [
        key, Array.isArray(member) ? closedArray(member, key) : member,
      ]));
    });
    const checked = validateRows(raw, registration, true);
    const bytes = checked.map(row => `${canonicalBytes(row)}\n`).join("");
    const result = snapshot(checked, bytes);
    writeImmutable0600(join(directory, FILENAME), bytes);
    return result;
  } catch {
    return new UnresolvedRegistryRefusal();
  }
}

/** Read canonical JSONL rows as frozen records. Does not check file mode 0600 (not required by spec §7.6). */
export function readUnresolvedRegistry(directory: string, registration: RegistryRegistration): RegistryResult {
  try {
    const raw = readFileSync(join(directory, FILENAME));
    const bytes = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(raw);
    const lines = bytes.split("\n");
    if (lines.pop() !== "") {
      return new UnresolvedRegistryRefusal();
    }
    const rows = lines.map(line => {
      const parsed: unknown = JSON.parse(line);
      if (canonicalBytes(parsed) !== line) {
        throw new UnresolvedRegistryRefusal();
      }
      return parsed;
    });
    return snapshot(validateRows(rows, registration, false), bytes);
  } catch {
    return new UnresolvedRegistryRefusal();
  }
}
