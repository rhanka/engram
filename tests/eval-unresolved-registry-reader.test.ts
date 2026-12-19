import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { readUnresolvedRegistry, writeUnresolvedRegistry } from "../src/eval/unresolved-registry.js";
import { canonicalBytes } from "../src/ontology-guardian/canonical.js";
import { LinkedRefusal } from "../src/retrieval/linked/refusal.js";

const CARD = "a".repeat(64);
const OTHER_CARD = "c".repeat(64);
const SOURCE = "b".repeat(64);
const UNREGISTERED_SOURCE = "d".repeat(64);
const registration = { cardDigest: CARD, sourceSha256s: new Set([SOURCE]), fieldPaths: new Set(["sample"]) };
const classU1 = {
  schema: "engram.eval.deterministic-unresolved/v1", kind: "class", unitId: "u1", cardDigest: CARD,
  sourceSha256: SOURCE, code: "UNBOUND_NO_NUCLEUS", endpointIds: ["e1"], loci: [],
};
const classU0 = { ...classU1, unitId: "u0", endpointIds: ["e0"] };
const pairU2 = {
  ...classU1, kind: "event-pair", unitId: "u2", code: "ENDPOINT_UNRESOLVED",
  endpointIds: ["e0", "e1"], relatedClassUnitIds: ["u1"],
};
const fieldRow = {
  ...classU1, kind: "field-value", unitId: "u3", code: "AMBIGUOUS_SERIALIZATION",
  endpointIds: ["e0", "e1"], fieldPath: "sample",
};
const jsonl = (...rows: readonly unknown[]): string => rows.map(entry => `${canonicalBytes(entry)}\n`).join("");

let directory: string;
let path: string;
beforeEach(() => {
  directory = mkdtempSync(join(process.cwd(), ".tmp", "L17b-reader-"));
  path = join(directory, "deterministic-unresolved.jsonl");
});
afterEach(() => rmSync(directory, { recursive: true, force: true }));

function refusal(result: unknown): void {
  expect(result).toBeInstanceOf(LinkedRefusal);
  expect(result).toMatchObject({ ok: false, code: "invalid_input", reason: "INVALID_DETERMINISTIC_UNRESOLVED" });
}

it("reader_refuses_unsorted_unit_id_order", () => {
  // Both [u1, u2] sequences are valid when sorted, so a reader calling validateRows(..., sort=true) would accept them.
  const classU2 = { ...classU1, unitId: "u2", endpointIds: ["e2"] };
  writeFileSync(path, jsonl(classU1, pairU2));
  expect(readUnresolvedRegistry(directory, registration)).toMatchObject({ ok: true, rows: [classU1, pairU2] });
  writeFileSync(path, jsonl(pairU2, classU1));
  refusal(readUnresolvedRegistry(directory, registration));
  writeFileSync(path, jsonl(classU2, classU1));
  refusal(readUnresolvedRegistry(directory, registration));
});

it("reader_refuses_card_source_and_field_stamp_mismatches", () => {
  // Each file is valid under its matching registration, proving an ignoring reader would fail.
  const foreignCard = { ...classU1, cardDigest: OTHER_CARD };
  writeFileSync(path, jsonl(foreignCard));
  expect(readUnresolvedRegistry(directory, { ...registration, cardDigest: OTHER_CARD })).toMatchObject({ ok: true, rows: [foreignCard] });
  refusal(readUnresolvedRegistry(directory, registration));

  const foreignSource = { ...classU1, sourceSha256: UNREGISTERED_SOURCE };
  writeFileSync(path, jsonl(foreignSource));
  expect(readUnresolvedRegistry(directory, { ...registration, sourceSha256s: new Set([UNREGISTERED_SOURCE]) })).toMatchObject({ ok: true, rows: [foreignSource] });
  refusal(readUnresolvedRegistry(directory, registration));

  const foreignField = { ...fieldRow, fieldPath: "foreign" };
  writeFileSync(path, jsonl(foreignField));
  expect(readUnresolvedRegistry(directory, { ...registration, fieldPaths: new Set(["foreign"]) })).toMatchObject({ ok: true, rows: [foreignField] });
  refusal(readUnresolvedRegistry(directory, registration));
});

it("reader_refuses_wrong_related_class_unit_ids", () => {
  const wrongRef = { ...pairU2, relatedClassUnitIds: ["u9"] };
  const missingPrecedence = { ...classU1, kind: "event-pair", unitId: "u2", code: "AMBIGUOUS_MULTI_TX", endpointIds: ["e0", "e1"] };
  for (const rows of [[wrongRef], [classU1, wrongRef], [pairU2], [classU0, classU1, pairU2], [classU1, missingPrecedence]]) {
    writeFileSync(path, jsonl(...rows));
    refusal(readUnresolvedRegistry(directory, registration));
  }
  const completePair = { ...pairU2, relatedClassUnitIds: ["u0", "u1"] };
  writeFileSync(path, jsonl(classU0, classU1, completePair));
  expect(readUnresolvedRegistry(directory, registration)).toMatchObject({ ok: true, rows: [classU0, classU1, completePair] });
});

it("reader_and_writer_return_deeply_frozen_rows_without_read_mode_check", () => {
  const mutableClass = { ...classU1, endpointIds: ["e1"], loci: [] };
  const mutablePair = { ...pairU2, endpointIds: ["e0", "e1"], loci: [], relatedClassUnitIds: ["u1"] };
  const written = writeUnresolvedRegistry(directory, [mutablePair, mutableClass], registration);
  if (!written.ok) throw new Error("expected write success");
  expect(Object.isFrozen(mutableClass)).toBe(false);
  expect(Object.isFrozen(mutablePair.relatedClassUnitIds)).toBe(false);
  // Spec §7.6 does not require a file-mode check on read; non-0600 file still reads as frozen rows.
  chmodSync(path, 0o644);
  const read = readUnresolvedRegistry(directory, registration);
  if (!read.ok) throw new Error("expected read success");
  for (const snapshot of [written, read]) {
    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(Object.isFrozen(snapshot.rows)).toBe(true);
    for (const row of snapshot.rows) {
      expect([row, row.loci, row.endpointIds].every(Object.isFrozen)).toBe(true);
      if (row.kind === "event-pair" && row.relatedClassUnitIds) {
        expect(Object.isFrozen(row.relatedClassUnitIds)).toBe(true);
      }
    }
  }
});

it("registry_refuses_lone_surrogate_strings_on_write_and_read", () => {
  const loneClass = { ...classU1, unitId: "u\ud800" };
  const loneEndpoint = { ...classU1, endpointIds: ["e\udc00"] };
  const loneField = { ...fieldRow, fieldPath: "f\ud800" };
  for (const bad of [[loneClass], [loneEndpoint], [loneField]]) {
    refusal(writeUnresolvedRegistry(directory, bad, { ...registration, fieldPaths: new Set(["f\ud800"]) }));
  }
  const escaped = jsonl(classU1).replace('"u1"', '"u\\ud800"');
  writeFileSync(path, escaped);
  refusal(readUnresolvedRegistry(directory, registration));
});

// Existing-behaviour coverage (passes before the shared guard): the reference check on write and canonical JSON on read refuse it.
it("registry_refuses_lone_surrogate_related_class_unit_ids_on_write_and_read", () => {
  refusal(writeUnresolvedRegistry(directory, [classU1, { ...pairU2, relatedClassUnitIds: ["u\ud800"] }], registration));
  writeFileSync(path, jsonl(classU1, pairU2).replace('"relatedClassUnitIds":["u1"]', '"relatedClassUnitIds":["u\\ud800"]'));
  refusal(readUnresolvedRegistry(directory, registration));
});
