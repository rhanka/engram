// EM-M1b2 (L11b fix r1) B5 (NOTE D-L11b §1, §3; AMEND R53-2 §3.3, §4.4): the accessory field cells are
// recomputed from the attested T-FIELD rows. The manifest's `fieldSupport` is the only expected set,
// population and row digests; `nCited` is a row count over that population, so no count can exceed
// it. Rows stay in the runner (NOTE §8 Q4): the result publishes the digests and the classified
// cells, never a row and never span text. Statuses are recomputed with the SR-1 rule.
import { need, text } from "./dataset-closed.js";
import { fail } from "./dataset-provenance-closed.js";
import { fieldSupportAttestationDigestOf, fieldSupportPopulationDigestOf } from "./dataset-provenance-digests.js";
import type { FieldSupportRow } from "./dataset-provenance-types.js";
import type { DatasetManifest } from "./dataset-types.js";
import { checkSufficiencyRule, classifyFieldCells } from "./field-support.js";
import type { ClassifiedFieldCell, FieldCellCount, FieldSufficiencyRule } from "./field-support.js";
import type { Sha256Hex } from "./judge-types.js";
import type { TaskCard } from "./task-card-card-types.js";

export interface FieldCellInput {
  readonly manifest: DatasetManifest;
  readonly card: TaskCard;
  readonly rows: readonly FieldSupportRow[] | undefined;
  readonly devItemIds: readonly string[];
}
export interface FieldCellOutcome {
  readonly populationDigest: Sha256Hex | null;
  readonly cells: readonly ClassifiedFieldCell[];
}
export interface ExpectedFieldCell {
  readonly eventType: string;
  readonly field: string;
}

const cellKey = (cell: ExpectedFieldCell): string => JSON.stringify([cell.eventType, cell.field]);

// The expected cell set is the card's event types times its `requiredWhenCited` fields (AMEND §3.3).
export function expectedCellsOf(card: TaskCard): readonly ExpectedFieldCell[] {
  const cells: ExpectedFieldCell[] = [];
  const seen = new Set<string>();
  for (const entry of card.classes) {
    need(text(entry.id), "cells", "card class id must be a trimmed non-empty string");
    for (const fieldEntry of entry.fields ?? []) {
      need(text(fieldEntry.field), "cells", `card field of ${entry.id} must be a trimmed non-empty string`);
      if (!fieldEntry.requiredWhenCited) {
        continue;
      }
      const cell: ExpectedFieldCell = { eventType: entry.id, field: fieldEntry.field };
      if (seen.has(cellKey(cell))) {
        fail("FIELD_CELLS_DUPLICATE", `duplicate expected cell: ${cell.eventType}/${cell.field}`);
      }
      seen.add(cellKey(cell));
      cells.push(cell);
    }
  }
  return Object.freeze(cells.sort((left, right) => (left.eventType === right.eventType
    ? (left.field < right.field ? -1 : 1)
    : (left.eventType < right.eventType ? -1 : 1))));
}

function ruleOf(card: TaskCard): FieldSufficiencyRule {
  const rule = card.metrics.accessoryFieldPolicy?.fieldSufficiencyRule;
  if (rule === undefined) {
    fail("FIELD_CELLS_RULE", "card metrics.accessoryFieldPolicy.fieldSufficiencyRule is required");
  }
  return checkSufficiencyRule(rule);
}

// A row cites fields of its own class: sorted, distinct and declared by that class (AMEND §3.3).
function declaredFieldsOf(card: TaskCard, eventType: string): readonly string[] {
  const entry = card.classes.find((candidate) => candidate.id === eventType);
  if (entry === undefined) {
    fail("FIELD_CELLS_ROWS", "a field support row names an event type that is not a card class");
  }
  return entry.fields?.map((fieldEntry) => fieldEntry.field) ?? [];
}

function checkRows(rows: readonly FieldSupportRow[], card: TaskCard, devIds: ReadonlySet<string>): void {
  let previous: string | undefined;
  for (const row of rows) {
    if (!(previous === undefined || previous < row.eventId)) {
      fail("FIELD_CELLS_ROWS", "field support rows must be sorted by eventId and distinct");
    }
    previous = row.eventId;
    if (!devIds.has(row.itemId)) {
      fail("FIELD_CELLS_ROWS", "a field support row names an item outside dev");
    }
    const declared = declaredFieldsOf(card, row.eventType);
    for (const [index, field] of row.citedFields.entries()) {
      if (index > 0 && !(row.citedFields[index - 1]! < field)) {
        fail("FIELD_CELLS_ROWS", "a field support row must cite distinct fields in sorted order");
      }
      if (!declared.includes(field)) {
        fail("FIELD_CELLS_ROWS", "a field support row cites a field its class does not declare");
      }
    }
  }
}

export function verifyFieldCells(input: FieldCellInput): FieldCellOutcome {
  const committed = input.manifest.fieldSupport;
  const expected = expectedCellsOf(input.card);
  const expectedKeys = new Set(expected.map(cellKey));
  if (committed === null) {
    if (expected.length > 0) {
      fail("FIELD_CELLS_INCOMPLETE", "the manifest commits no field support while the card requires cells");
    }
    return Object.freeze({ populationDigest: null, cells: Object.freeze([]) });
  }
  const committedKeys = new Set(committed.accessoryFieldCells.map(cellKey));
  for (const cell of committed.accessoryFieldCells) {
    if (!expectedKeys.has(cellKey(cell))) {
      fail("FIELD_CELLS_UNEXPECTED", `the manifest commits a cell the card does not require: ${cell.eventType}/${cell.field}`);
    }
  }
  for (const cell of expected) {
    if (!committedKeys.has(cellKey(cell))) {
      fail("FIELD_CELLS_INCOMPLETE", `the manifest commits no cell the card requires: ${cell.eventType}/${cell.field}`);
    }
  }
  if (input.rows === undefined) {
    fail("FIELD_CELLS_INCOMPLETE", "the attested rows are required to recompute the committed cells");
  }
  const rows = input.rows;
  checkRows(rows, input.card, new Set(input.devItemIds));
  const population = rows.map((row) => row.eventId);
  if (fieldSupportPopulationDigestOf(population) !== committed.fieldSupportPopulationDigest) {
    fail("FIELD_CELLS_POPULATION", "fieldSupportPopulationDigest mismatch: recompute it from the attested rows");
  }
  if (fieldSupportAttestationDigestOf(rows) !== committed.fieldAttestationDigest) {
    fail("FIELD_CELLS_ATTESTATION", "fieldAttestationDigest mismatch: recompute it from the attested rows");
  }
  const counts: FieldCellCount[] = committed.accessoryFieldCells.map((cell) => ({
    eventType: cell.eventType,
    field: cell.field,
    nCited: rows.filter((row) => row.eventType === cell.eventType && row.citedFields.includes(cell.field)).length,
  }));
  const recomputed = classifyFieldCells(counts, ruleOf(input.card));
  const frozen = new Map(committed.accessoryFieldCells.map((cell) => [cellKey(cell), cell] as const));
  for (const cell of recomputed) {
    const attested = frozen.get(cellKey(cell))!;
    if (attested.nCited !== cell.nCited || attested.status !== cell.status) {
      fail("FIELD_CELLS_MISMATCH", `accessory field cell mismatch: ${cell.eventType}/${cell.field}`);
    }
  }
  return Object.freeze({ populationDigest: committed.fieldSupportPopulationDigest,
    cells: Object.freeze(recomputed.map((cell) => Object.freeze(cell))) });
}
