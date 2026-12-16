// Accessory-field-support fixtures (NOTE D-L11b §1 B5): one dev population whose cited counts
// discriminate every `classifyFieldCells` status, and the cell/population/attestation digests derived
// from those rows only. Helper module, not a test file.
import { SR1_RULE } from "../src/eval/field-support.js";
import { fieldSupportAttestationDigestOf, fieldSupportPopulationDigestOf } from "../src/eval/dataset-provenance.js";

type Rec = Record<string, unknown>;

export const devIds: readonly string[] = ["a1", "a2", "a3"];

const pad = (index: number): string => `e${String(index).padStart(3, "0")}`;

// 93 fundraising rows cite `buyer` (the SR-1 floor, so that cell is `scored`), 5 of them also cite
// `round` (diagnostic), and 2 acquisition rows cite `buyer`: every status is discriminated.
export function fieldRows(): Rec[] {
  const rows: Rec[] = [];
  for (let index = 0; index < 93; index++) {
    rows.push({ eventId: pad(index), itemId: devIds[index % 3], eventType: "fundraising",
      citedFields: index < 5 ? ["buyer", "round"] : ["buyer"] });
  }
  for (let index = 93; index < 95; index++) {
    rows.push({ eventId: pad(index), itemId: devIds[index % 3], eventType: "acquisition", citedFields: ["buyer"] });
  }
  return rows;
}

const citedCount = (rows: readonly Rec[], eventType: string, field: string): number =>
  rows.filter((row) => row.eventType === eventType && (row.citedFields as string[]).includes(field)).length;
const statusOf = (nCited: number): string =>
  nCited >= SR1_RULE.minCitedSupport ? "scored" : "diagnostic_insufficient_support";

export function cellsOf(rows: readonly Rec[]): Rec[] {
  const cell = (eventType: string, field: string): Rec => {
    const nCited = citedCount(rows, eventType, field);
    return { eventType, field, nCited, status: statusOf(nCited) };
  };
  return [cell("acquisition", "buyer"), cell("fundraising", "buyer"), cell("fundraising", "round")];
}

export function fieldSupportOf(rows: readonly Rec[], over: Rec = {}): Rec {
  return Object.assign({
    fieldSupportPopulationDigest: fieldSupportPopulationDigestOf(rows.map((row) => String(row.eventId))),
    fieldAttestationDigest: fieldSupportAttestationDigestOf(rows as never),
    accessoryFieldCells: cellsOf(rows),
  }, over);
}
