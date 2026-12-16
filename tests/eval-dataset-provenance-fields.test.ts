// EM-M1b2 (L11b fix r1) B5 (NOTE D-L11b §1, §3): the accessory field cells are recomputed from the
// attested rows, the population and row digests are recomputed from those rows, and the manifest
// cells are the only expected values — so a count can never exceed the population it counts.
import { expect, it } from "vitest";
import { digest } from "./eval-dataset-fixture.js";
import {
  bound, makeCard, manifestFor, refusalCode,
} from "./eval-dataset-provenance-fixture.js";
import { cellsOf, fieldRows, fieldSupportOf } from "./eval-dataset-provenance-fields-fixture.js";
import type { Rec } from "./eval-dataset-provenance-fixture.js";
import { verifyProvenance } from "../src/eval/dataset-provenance.js";
import type { TaskCard } from "../src/eval/task-card-card-types.js";

const rows = fieldRows();

function pod(card: TaskCard, manifestOver: Rec = {}, evidenceOver: Rec = {}) {
  return bound(manifestFor(card, { fieldSupport: fieldSupportOf(rows), ...manifestOver }), { evidenceOver });
}

it("field_counts_recomputed_from_attested_rows", () => {
  const card = makeCard();
  const cells = cellsOf(rows) as Rec[];
  const bumped = cells.map((cell, index) => (index === 2 ? { ...cell, nCited: 94 } : cell));
  const count = pod(card, { fieldSupport: fieldSupportOf(rows, { accessoryFieldCells: bumped }) });
  expect(refusalCode(() => verifyProvenance(count.manifest, count.evidence, card))).toBe("FIELD_CELLS_MISMATCH");
  const flipped = cells.map((cell, index) => (index === 1 ? { ...cell, status: "diagnostic_insufficient_support" } : cell));
  const status = pod(card, { fieldSupport: fieldSupportOf(rows, { accessoryFieldCells: flipped }) });
  expect(refusalCode(() => verifyProvenance(status.manifest, status.evidence, card))).toBe("FIELD_CELLS_MISMATCH");
  const clean = pod(card);
  const result = verifyProvenance(clean.manifest, clean.evidence, card);
  expect(result.accessoryFieldCells).toEqual([...cells]);
  expect(result.fieldSupportPopulationDigest).toBe(fieldSupportOf(rows).fieldSupportPopulationDigest);
  expect(Object.isFrozen(result.accessoryFieldCells)).toBe(true);
});

it("field_population_digest_recomputed_from_rows", () => {
  const card = makeCard();
  const population = pod(card, { fieldSupport: fieldSupportOf(rows, { fieldSupportPopulationDigest: digest("5") }) });
  expect(refusalCode(() => verifyProvenance(population.manifest, population.evidence, card)))
    .toBe("FIELD_CELLS_POPULATION");
  const attestation = pod(card, { fieldSupport: fieldSupportOf(rows, { fieldAttestationDigest: digest("6") }) });
  expect(refusalCode(() => verifyProvenance(attestation.manifest, attestation.evidence, card)))
    .toBe("FIELD_CELLS_ATTESTATION");
  const fewer = pod(card, {}, { fieldSupportRows: rows.slice(0, 92) });
  expect(refusalCode(() => verifyProvenance(fewer.manifest, fewer.evidence, card))).toBe("FIELD_CELLS_POPULATION");
  const absent = pod(card, {}, { fieldSupportRows: null });
  expect(refusalCode(() => verifyProvenance(absent.manifest, absent.evidence, card))).toBe("FIELD_CELLS_INCOMPLETE");
});

it("field_row_outside_dev_refused", () => {
  const card = makeCard();
  for (const itemId of ["b1", "c1", "d1", "nobody"]) {
    const outside = rows.map((row, index) => (index === 0 ? { ...row, itemId } : row));
    const podOutside = pod(card, { fieldSupport: fieldSupportOf(outside) }, { fieldSupportRows: outside });
    expect(`${itemId}: ${refusalCode(() => verifyProvenance(podOutside.manifest, podOutside.evidence, card))}`)
      .toBe(`${itemId}: FIELD_CELLS_ROWS`);
  }
});

it("field_rows_shape_and_order", () => {
  const card = makeCard();
  const swapped = [rows[1]!, rows[0]!, ...rows.slice(2)];
  const unsorted = pod(card, { fieldSupport: fieldSupportOf(swapped) }, { fieldSupportRows: swapped });
  expect(refusalCode(() => verifyProvenance(unsorted.manifest, unsorted.evidence, card))).toBe("FIELD_CELLS_ROWS");
  const duplicated = [rows[0]!, rows[0]!, ...rows.slice(1)];
  const dup = pod(card, { fieldSupport: fieldSupportOf(duplicated) }, { fieldSupportRows: duplicated });
  expect(refusalCode(() => verifyProvenance(dup.manifest, dup.evidence, card))).toBe("FIELD_CELLS_ROWS");
  for (const patch of [{ eventType: "liquidation" }, { citedFields: ["round", "buyer"] },
    { citedFields: ["amount"] }, { citedFields: ["buyer", "buyer"] }]) {
    const patched = rows.map((row, index) => (index === 0 ? { ...row, ...patch } : row));
    const bad = pod(card, { fieldSupport: fieldSupportOf(patched) }, { fieldSupportRows: patched });
    expect(`${JSON.stringify(patch)}: ${refusalCode(() => verifyProvenance(bad.manifest, bad.evidence, card))}`)
      .toBe(`${JSON.stringify(patch)}: FIELD_CELLS_ROWS`);
  }
});

it("field_cells_require_exact_set", () => {
  const card = makeCard();
  const twoCells = cellsOf(rows).slice(0, 2);
  const missing = pod(card, { fieldSupport: fieldSupportOf(rows, { accessoryFieldCells: twoCells }) });
  expect(refusalCode(() => verifyProvenance(missing.manifest, missing.evidence, card))).toBe("FIELD_CELLS_INCOMPLETE");
  const extraCell = { eventType: "fundraising", field: "note", nCited: 0, status: "diagnostic_insufficient_support" };
  const four = cellsOf(rows);
  const extra = pod(card, { fieldSupport: fieldSupportOf(rows, { accessoryFieldCells: [four[0]!, four[1]!, extraCell, four[2]!] }) });
  expect(refusalCode(() => verifyProvenance(extra.manifest, extra.evidence, card))).toBe("FIELD_CELLS_UNEXPECTED");
  const noPolicy = makeCard({ metrics: {} });
  const unruled = pod(noPolicy);
  expect(refusalCode(() => verifyProvenance(unruled.manifest, unruled.evidence, noPolicy))).toBe("FIELD_CELLS_RULE");
  const none = pod(card, { fieldSupport: null }, { fieldSupportRows: null });
  expect(refusalCode(() => verifyProvenance(none.manifest, none.evidence, card))).toBe("FIELD_CELLS_INCOMPLETE");
});
