// EM-M1b2 (L11b) accessory field cells (AMEND R53-2 section 3.3 and 4.4): the expected cell
// set is card event types times requiredWhenCited fields; the counting population is the
// frozen sorted G_DEV@S1 event-id list under fieldSupportPopulationDigest (additions already
// excluded by the custodian list). Statuses are recomputed with the SR-1 rule (a nominal SRS
// planning rule, not a precision guarantee) and any mismatch is refused. The merged
// classifyFieldCells takes (counts, rule); the exact expected set is enforced here first.
import { isDigest } from "../ontology-guardian/types.js";
import { itemIdsDigestOf, parseItemIds } from "./dataset-blocks.js";
import { closed, closedArray, nat, need, text } from "./dataset-closed.js";
import type { Rec } from "./dataset-closed.js";
import { fail } from "./dataset-provenance-closed.js";
import { checkSufficiencyRule, classifyFieldCells } from "./field-support.js";
import type { ClassifiedFieldCell, FieldCellCount, FieldCellStatus, FieldSufficiencyRule } from "./field-support.js";
import type { TaskCard } from "./task-card-card-types.js";

export interface ExpectedFieldCell {
  readonly eventType: string;
  readonly field: string;
}

const CELL_KEYS: readonly string[] = ["eventType", "field", "nCited", "status"];
const EVIDENCE_KEYS: readonly string[] = ["fieldSupportPopulationDigest", "populationEventIds", "cells"];
const STATUSES: readonly string[] = ["scored", "diagnostic_insufficient_support"];

const cellKey = (cell: ExpectedFieldCell): string => JSON.stringify([cell.eventType, cell.field]);

export function expectedCellsOf(card: TaskCard): readonly ExpectedFieldCell[] {
  const cells: ExpectedFieldCell[] = [];
  const seen = new Set<string>();
  for (const entry of card.classes) {
    need(text(entry.id), "cells", "card class id must be a trimmed non-empty string");
    for (const fieldEntry of entry.fields ?? []) {
      need(text(fieldEntry.field), "cells", `card field of ${entry.id} must be a trimmed non-empty string`);
      need(typeof fieldEntry.requiredWhenCited === "boolean", "cells",
        `card field ${entry.id}/${fieldEntry.field} requiredWhenCited must be boolean`);
      if (!fieldEntry.requiredWhenCited) {
        continue;
      }
      const cell: ExpectedFieldCell = { eventType: entry.id, field: fieldEntry.field };
      const key = cellKey(cell);
      if (seen.has(key)) {
        fail("FIELD_CELLS_DUPLICATE", `duplicate expected cell: ${cell.eventType}/${cell.field}`);
      }
      seen.add(key);
      cells.push(cell);
    }
  }
  cells.sort((a, b) => (a.eventType < b.eventType ? -1 : a.eventType > b.eventType ? 1
    : a.field < b.field ? -1 : a.field > b.field ? 1 : 0));
  return Object.freeze(cells);
}

function ruleOf(card: TaskCard): FieldSufficiencyRule {
  const rule = card.metrics.accessoryFieldPolicy?.fieldSufficiencyRule;
  if (rule === undefined) {
    fail("FIELD_CELLS_RULE", "card metrics.accessoryFieldPolicy.fieldSufficiencyRule is required");
  }
  return checkSufficiencyRule(rule);
}

interface FieldEvidence {
  readonly populationEventIds: readonly string[];
  readonly cells: readonly ClassifiedFieldCell[];
}

function parseCell(value: unknown): ClassifiedFieldCell {
  const cell = closed(value, CELL_KEYS, "accessory field cell");
  need(text(cell.eventType), "cells", "cell eventType must be a trimmed non-empty string");
  need(text(cell.field), "cells", "cell field must be a trimmed non-empty string");
  need(nat(cell.nCited), "cells", "cell nCited must be a non-negative integer");
  need(typeof cell.status === "string" && STATUSES.includes(cell.status), "cells",
    "cell status must be scored or diagnostic_insufficient_support");
  const status = cell.status as FieldCellStatus;
  return Object.freeze({ eventType: cell.eventType, field: cell.field, nCited: cell.nCited, status });
}

function parseFieldEvidence(value: unknown): FieldEvidence {
  const evidence: Rec = closed(value, EVIDENCE_KEYS, "field evidence");
  need(isDigest(evidence.fieldSupportPopulationDigest), "cells",
    "fieldSupportPopulationDigest must be 64-hex");
  const populationEventIds = parseItemIds(evidence.populationEventIds, "field support population");
  need(evidence.fieldSupportPopulationDigest === itemIdsDigestOf(populationEventIds), "cells",
    "fieldSupportPopulationDigest mismatch: recompute it from the sorted population ids");
  const cells: ClassifiedFieldCell[] = [];
  for (const entry of closedArray(evidence.cells, "accessory field cells")) {
    cells.push(parseCell(entry));
  }
  return { populationEventIds, cells: Object.freeze(cells) };
}

export function verifyFieldCells(card: TaskCard, value: unknown): readonly ClassifiedFieldCell[] {
  const expected = expectedCellsOf(card);
  if (value === undefined) {
    if (expected.length === 0) {
      return Object.freeze([]);
    }
    fail("FIELD_CELLS_INCOMPLETE", "field evidence is required when the card declares requiredWhenCited fields");
  }
  const evidence = parseFieldEvidence(value);
  const expectedKeys = new Set(expected.map(cellKey));
  const seen = new Set<string>();
  for (const cell of evidence.cells) {
    const key = cellKey(cell);
    if (seen.has(key)) {
      fail("FIELD_CELLS_DUPLICATE", `duplicate (eventType, field) cell: ${cell.eventType}/${cell.field}`);
    }
    seen.add(key);
    if (!expectedKeys.has(key)) {
      fail("FIELD_CELLS_UNEXPECTED", `cell outside the expected set: ${cell.eventType}/${cell.field}`);
    }
  }
  for (const cell of expected) {
    if (!seen.has(cellKey(cell))) {
      fail("FIELD_CELLS_INCOMPLETE", `missing expected cell: ${cell.eventType}/${cell.field}`);
    }
  }
  if (expected.length === 0) {
    return Object.freeze([]);
  }
  const counts: FieldCellCount[] = evidence.cells.map((cell) => ({
    eventType: cell.eventType, field: cell.field, nCited: cell.nCited,
  }));
  const recomputed = classifyFieldCells(counts, ruleOf(card));
  const frozenByKey = new Map(evidence.cells.map((cell) => [cellKey(cell), cell] as const));
  for (const cell of recomputed) {
    const frozen = frozenByKey.get(cellKey(cell));
    if (frozen === undefined || frozen.status !== cell.status || frozen.nCited !== cell.nCited) {
      fail("FIELD_CELLS_MISMATCH", `accessory field cell status mismatch: ${cell.eventType}/${cell.field}`);
    }
  }
  for (const cell of recomputed) {
    Object.freeze(cell);
  }
  return Object.freeze(recomputed);
}
