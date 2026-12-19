import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { LinkedRefusal } from "../src/retrieval/linked/refusal.js";
import { importSheetTabsV2 } from "../src/sheet-ontology/sheet-export-v2.js";
import { SheetV2Refusal } from "../src/sheet-ontology/sheet-rows-v2.js";
import fx from "./fixtures/sheet-ontology/fx-01-generic-minimal.json";
import { diFixture } from "./helpers/sheet-v2-di.js";
import { importSemanticSheet, SemanticSheetRefusal } from "../src/bpmn-profile/semantic-sheet.js";
import { NODE_SHEET_CRYPTO_PORT as crypto } from "../src/sheet-ontology/node-crypto.js";
import { DEFINITIONS_DOC } from "./bpmn/x1-fixture.js";
import { DI_MINIMAL_XML } from "./bpmn/di-xml-fixture.js";
import { XML } from "./bpmn/xml-fixture.js";
// docs/sheet-format.md: the migration section exists once, and its two executable claims hold.
const doc = readFileSync("docs/sheet-format.md", "utf8");
const section = doc.slice(doc.indexOf("\n## Migrating a 0.1.0 tab to 0.2.0\n"));

it("documents the 0.1.0 to 0.2.0 migration under its own heading", () => {
  expect(doc.split("\n").filter(line => line === "## Migrating a 0.1.0 tab to 0.2.0")).toHaveLength(1);
  for (const claim of ["is not enough", "`<bucket>:<N>:<viewId>:<id>`", "`invalid-view-key`", "`occ:1:D:o`", "view-level only", "`part` column",
    "`name: { $kind: text, value: Legend }`", "`importSemanticSheet`", "omits `viewKind`", "`ref: 2.0.0`", "`diagnostics[].message`", "`diagnostics[].path`"]) {
    expect(section, claim).toContain(claim);
  }
});

function refusedV2(result: unknown, reason: string, at: { tab: string; subjectRef: string; row: number }) {
  expect(result).toBeInstanceOf(SheetV2Refusal);
  expect(result).toBeInstanceOf(LinkedRefusal);
  expect(result).toMatchObject({ ok: false, code: "invalid_input", reason, ...at });
}

it("documents the BPMN refusal detail and the opt-in default completion, and both hold", () => {
  const bpmn = doc.slice(doc.indexOf("\n## BPMN semantic tabs in the browser\n"), doc.indexOf("\n## Migrating"));
  for (const claim of ["`path`", "`message`", "`rule`", "`N-1`", "`completeDefaults: true`", "`bpmndi`", "`tDefinitions` has no", "`unsupported-element` at `$.documentation`"]) expect(bpmn, claim).toContain(claim);
  const read = (xml: string, completeDefaults?: boolean) => importSemanticSheet(new TextEncoder().encode(xml), { crypto, completeDefaults });
  const omitted = XML.replace('isForCompensation="false" ', ""), di = DI_MINIMAL_XML.replace('isForCompensation="false" ', "");
  const refused = (result: unknown, fields: object) => { expect(result).toBeInstanceOf(SemanticSheetRefusal); expect(result).toBeInstanceOf(LinkedRefusal);
    expect(result).toMatchObject({ ok: false, code: "invalid_input", ...fields }); };
  refused(read(omitted), { reason: "invalid-tree", rule: "N-1", path: "$.rootElements[0].flowElements[0].isForCompensation" });
  expect(read(omitted, true).ok).toBe(true); refused(read(di), { reason: "invalid-tree", rule: "N-1" });
  const explicit = read(DI_MINIMAL_XML), completed = read(di, true); expect(explicit.ok && completed.ok && completed.rows).toEqual(explicit.ok && explicit.rows);
  refused(read(DEFINITIONS_DOC), { reason: "unsupported-element", path: "$.documentation", message: "Documentation has no slot in Definitions" });
});

it("refuses a 0.1.0 tab whose marker alone was changed", () => {
  const tab = fx.tabs[0]!, swapped = { ...tab, rows: tab.rows.map(row => row.map(cell => cell.replace("engram.sheet-diagram/1", "engram.sheet-diagram/0.2.0"))) };
  expect(swapped.rows[1]![2]).toContain("format: engram.sheet-diagram/0.2.0");
  refusedV2(importSheetTabsV2([swapped]), "invalid-view-key", { tab: "Fx01 Main", subjectRef: "occ:a", row: 18 });
});

it("refuses a 0.1.0 view child key and admits its 0.2.0 spelling", () => {
  const { tab } = diFixture();
  expect(importSheetTabsV2([tab]).ok).toBe(true);
  refusedV2(importSheetTabsV2([{ ...tab, rows: tab.rows.map(row => row.map(cell => cell === "occ:1:D:o" ? "occ:o" : cell)) }]), "invalid-view-key", { tab: "DI", subjectRef: "occ:o", row: 13 });
});

it("refuses a 0.2.0 marker that still carries viewSchemaVersion, as the guide says", () => {
  for (const claim of ["`viewSchemaVersion`", "`sheet-meta-field-invalid`", "unchanged", "32 767", "30 000"]) expect(section, claim).toContain(claim);
  const { tab } = diFixture(), rows = tab.rows.map((row, i) => i === 1 ? [row[0]!, row[1]!, `${row[2]}\nviewSchemaVersion: "2"`] : row);
  refusedV2(importSheetTabsV2([{ ...tab, rows }]), "sheet-meta-field-invalid", { tab: "DI", subjectRef: "viewSchemaVersion", row: 2 });
});
