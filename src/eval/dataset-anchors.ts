// EM-M1b1 (L11a3, NOTE-D-L11b §3-§4) the manifest commitments the provenance verifier anchors on:
// the custodian attestation digest (B2), the DEV freeze instant (B4), the SR-1 field-support
// commitments and cells (B5), and one group-commitment row per non-DEV partition (B6). No sealed
// item id and no passage text reaches this file: digests and aggregate cell counts only.
// Pure: no clock, no egress, no randomness.
import { isDigest } from "../ontology-guardian/types.js";
import type { Sha256Hex } from "./judge-types.js";
import { closed, closedArray, instantValue, isPartition, nat, need, text } from "./dataset-closed.js";
import type { DatasetPartition } from "./dataset-types.js";
import type { FieldCellStatus } from "./field-support.js";

// NOTE-D-L11b §3: `new Date(s).toISOString() === s` is the contract of this alias.
export type Instant = string;

export interface FieldSupportCell {
  readonly eventType: string;
  readonly field: string;
  readonly nCited: number;
  readonly status: FieldCellStatus;
}
export interface FieldSupportCommitments {
  readonly fieldSupportPopulationDigest: Sha256Hex;
  readonly fieldAttestationDigest: Sha256Hex;
  readonly accessoryFieldCells: readonly FieldSupportCell[];
}
export interface SealedGroupCommitment {
  readonly partition: Exclude<DatasetPartition, "dev">;
  readonly groupsDigest: Sha256Hex;
}

// Exhaustive by construction: a new FieldCellStatus breaks this line at compile time.
const CELL_STATUSES: Record<FieldCellStatus, true> = { scored: true, diagnostic_insufficient_support: true };
const SEALED_PARTITIONS: readonly Exclude<DatasetPartition, "dev">[] = ["eval-open", "eval-sealed", "test"];
const SUPPORT_KEYS: readonly string[] = ["fieldSupportPopulationDigest", "fieldAttestationDigest", "accessoryFieldCells"];
const CELL_KEYS: readonly string[] = ["eventType", "field", "nCited", "status"];
const SEALED_KEYS: readonly string[] = ["partition", "groupsDigest"];

const isSealedPartition = (value: unknown): value is Exclude<DatasetPartition, "dev"> =>
  value !== "dev" && isPartition(value);

function compareCells(left: FieldSupportCell, right: FieldSupportCell): number {
  if (left.eventType !== right.eventType) {
    return left.eventType < right.eventType ? -1 : 1;
  }
  if (left.field === right.field) {
    return 0;
  }
  return left.field < right.field ? -1 : 1;
}

function parseCell(value: unknown): FieldSupportCell {
  const cell = closed(value, CELL_KEYS, "accessory field cell");
  need(text(cell.eventType), "field_support", "cell.eventType must be a trimmed non-empty class id");
  need(text(cell.field), "field_support", "cell.field must be a trimmed non-empty field name");
  need(nat(cell.nCited), "field_support", "cell.nCited must be a safe integer >= 0");
  need(typeof cell.status === "string" && Object.hasOwn(CELL_STATUSES, cell.status), "field_support",
    "cell.status must be scored or diagnostic_insufficient_support");
  return Object.freeze({ eventType: cell.eventType, field: cell.field, nCited: cell.nCited,
    status: cell.status as FieldCellStatus });
}

export function parseCustodianAttestationDigest(value: unknown): Sha256Hex {
  need(isDigest(value), "digest", "custodianAttestationDigest must be 64-hex");
  return value;
}

// The commitment binds the SR-1 counting population and the T-FIELD attestation record by digest.
// Statuses are frozen at S1; L11b recomputes them from the attested rows and the card rule.
export function parseFieldSupport(value: unknown): FieldSupportCommitments | null {
  if (value === null) {
    return null;
  }
  const support = closed(value, SUPPORT_KEYS, "field support");
  need(isDigest(support.fieldSupportPopulationDigest), "digest", "fieldSupportPopulationDigest must be 64-hex");
  need(isDigest(support.fieldAttestationDigest), "digest", "fieldAttestationDigest must be 64-hex");
  const cells = closedArray(support.accessoryFieldCells, "accessoryFieldCells").map(parseCell);
  need(cells.length > 0, "field_support", "fieldSupport must be null when the card declares no accessory field cell");
  need(cells.every((cell, index) => index === 0 || compareCells(cells[index - 1]!, cell) < 0), "field_support",
    "accessoryFieldCells must be sorted by (eventType, field) and distinct: one cell per (class, field)");
  return Object.freeze({ fieldSupportPopulationDigest: support.fieldSupportPopulationDigest,
    fieldAttestationDigest: support.fieldAttestationDigest, accessoryFieldCells: Object.freeze(cells) });
}

// NOTE-D-L11b §3: the three non-DEV partitions publish group commitments, never group members.
export function parseSealedGroupCommitments(value: unknown): readonly SealedGroupCommitment[] {
  const entries = closedArray(value, "sealedGroupCommitments");
  need(entries.length === SEALED_PARTITIONS.length, "commitments",
    "sealedGroupCommitments must hold exactly one row per non-dev partition");
  const rows: SealedGroupCommitment[] = [];
  for (let index = 0; index < entries.length; index++) {
    const row = closed(entries[index], SEALED_KEYS, "sealed group commitment");
    need(isSealedPartition(row.partition), "commitments", "a sealed group commitment must name a non-dev partition");
    need(row.partition === SEALED_PARTITIONS[index], "commitments",
      "sealedGroupCommitments must be listed eval-open, eval-sealed, test");
    need(isDigest(row.groupsDigest), "commitments", "sealedGroupCommitments[].groupsDigest must be 64-hex");
    rows.push(Object.freeze({ partition: row.partition, groupsDigest: row.groupsDigest }));
  }
  return Object.freeze(rows);
}
