// E5b r1: every public exchange entry gates forwarded producer reasons through the closed union.
// A forged out-of-union reason collapses to "invalid-sheet-import-v2"; a member reason is preserved.
import { afterEach, assert, expect, it, vi } from "vitest";
import * as diRead from "../../src/bpmn-profile/di-xml-read.js";
import * as diWrite from "../../src/bpmn-profile/di-xml-write.js";
import { BpmnExchangeRefusal, exchangeBpmnSheet, exportBpmnSheet, importBpmnSheet, projectBpmnXml } from "../../src/bpmn-profile/index.js";
import * as semanticSheet from "../../src/bpmn-profile/semantic-sheet.js";
import * as sheetExportV2 from "../../src/sheet-ontology/sheet-export-v2.js";
import { SheetV2Refusal } from "../../src/sheet-ontology/sheet-rows-v2.js";
import { NODE_SHEET_CRYPTO_PORT as crypto } from "../../src/sheet-ontology/node-crypto.js";
import { DI_MINIMAL_XML } from "./di-xml-fixture.js";
import { bytes } from "./xml-fixture.js";

afterEach(() => { vi.restoreAllMocks(); });

const real = semanticSheet.importSemanticSheet(bytes(DI_MINIMAL_XML), { crypto }); assert(real.ok);
const input = bytes(DI_MINIMAL_XML), bundle = real.bundle, tab = { name: "BPMN", rows: real.rows };
const forge = {
  read: (r: string) => new diRead.DiXmlRefusal(r as never),
  import: (r: string) => new semanticSheet.SemanticSheetRefusal(r as never),
  write: (r: string) => new diWrite.DiWriteRefusal(r as never),
  lift: (r: string) => new SheetV2Refusal(r as never),
};
const target = {
  read: [diRead, "readBpmnDiXml"], import: [semanticSheet, "importSemanticSheet"],
  write: [diWrite, "writeBpmnDiXml"], lift: [sheetExportV2, "importSheetTabsV2"],
} as const;
type Producer = keyof typeof forge;

// [label, producer, 0-based call index that refuses, public entry]
const CASES: readonly [string, Producer, number, () => unknown][] = [
  ["projectBpmnXml", "read", 0, () => projectBpmnXml(input)],
  ["importBpmnSheet", "import", 0, () => importBpmnSheet(input, { crypto })],
  ["exportBpmnSheet bundle", "write", 0, () => exportBpmnSheet(bundle, { crypto })],
  ["exportBpmnSheet tab", "lift", 0, () => exportBpmnSheet(tab, { crypto })],
  ["exchange bytes P(X)", "read", 0, () => exchangeBpmnSheet(input, { crypto })],
  ["exchange bytes I(X)", "import", 0, () => exchangeBpmnSheet(input, { crypto })],
  ["exchange bytes E(I(X))", "write", 0, () => exchangeBpmnSheet(input, { crypto })],
  ["exchange bytes P(E(I(X)))", "read", 1, () => exchangeBpmnSheet(input, { crypto })],
  ["exchange bytes I(E(I(X)))", "import", 1, () => exchangeBpmnSheet(input, { crypto })],
  ["exchange bytes E(I(E(I(X))))", "write", 1, () => exchangeBpmnSheet(input, { crypto })],
  ["exchange bundle E", "write", 0, () => exchangeBpmnSheet(bundle, { crypto })],
  ["exchange bundle P(E)", "read", 0, () => exchangeBpmnSheet(bundle, { crypto })],
  ["exchange bundle I(E)", "import", 0, () => exchangeBpmnSheet(bundle, { crypto })],
  ["exchange bundle E(I(E))", "write", 1, () => exchangeBpmnSheet(bundle, { crypto })],
  ["exchange tab", "lift", 0, () => exchangeBpmnSheet(tab, { crypto })],
];

function stub(producer: Producer, nth: number, reason: string) {
  const [mod, name] = target[producer];
  const original = (mod as unknown as Record<string, (...a: unknown[]) => unknown>)[name]!;
  const spy = vi.spyOn(mod as never, name as never) as unknown as { mockImplementationOnce(f: (...a: unknown[]) => unknown): unknown };
  for (let i = 0; i < nth; i++) spy.mockImplementationOnce(original);
  spy.mockImplementationOnce(() => forge[producer](reason));
}

it.each(CASES)("%s: forged reason collapses to a member, member reason is preserved", (_label, producer, nth, entry) => {
  for (const [forged, expected] of [["bogus-reason", "invalid-sheet-import-v2"], ["dangling-id", "dangling-id"]] as const) {
    stub(producer, nth, forged);
    const result = entry();
    expect(result).toBeInstanceOf(BpmnExchangeRefusal);
    expect(result).toMatchObject({ ok: false, code: "invalid_input", reason: expected });
    vi.restoreAllMocks();
  }
});
