import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { assert, expect, it, vi } from "vitest";
import { LinkedRefusal } from "../src/retrieval/linked/refusal.js";
import { checkSheetBrowser, stripHost } from "../scripts/check-sheet-browser.mjs";
import fx from "./fixtures/sheet-ontology/fx-01-generic-minimal.json";

// Resolve the actual import condition inside a fresh offline pack, never the source twin.
function packedBrowser() {
  mkdirSync(".tmp", { recursive: true });
  const dir = mkdtempSync(".tmp/h4-");
  try {
    const file = execFileSync("npm", ["pack", "--offline", "--ignore-scripts", "--silent", "--pack-destination", dir], { encoding: "utf8" }).trim();
    const read = (path: string) => execFileSync("tar", ["-xOzf", join(dir, file), "package/" + path]);
    const entry = JSON.parse(read("package.json").toString()).exports["./sheet-ontology/browser"];
    expect(entry.import).toBe("./dist/sheet-ontology-browser.js");
    return read(entry.import.slice(2));
  } finally { rmSync(dir, { recursive: true }); }
}
const tab = fx.tabs[0]!, digest = "cb103606707577720eba48570c0e49aadd209d8e51a9a0bc2c725b7434f79283";
const host = { dialog: vi.fn(), insertSheet: vi.fn() };
function refused(result: { ok: boolean, error?: unknown }, code: LinkedRefusal["code"], reason: string) {
  expect(result.error).toBeInstanceOf(LinkedRefusal);
  expect(result).toMatchObject({ ok: false, error: { code }, reason });
}
it.each(["//", "/*", "<!--", "-->"])("rejects literal %s before stripping", marker => {
  const strip = vi.fn(stripHost);
  refused(checkSheetBrowser(Buffer.from(`const text="${marker}"`), [], host, strip), "invalid_input", "marker");
  expect(strip).toHaveBeenCalledTimes(0);
});
it("pins host stripping including literals and rejects a one-byte rewrite", () => {
  expect(stripHost('"//gone\nA/*B*/C<!--D-->E')).toBe('"\nACE');
  refused(checkSheetBrowser(Buffer.from("1"), [], host, () => "2"), "integrity_failure", "rewrite");
});
it.each([
  'import "fs"', 'export * from "node:path"', 'if(false)import("node:crypto")', 'false&&require("fs")',
  'const url=import.meta["url"]', 'typeof process', 'typeof Buffer', 'typeof __dirname', 'typeof __filename', 'typeof module', 'import.meta.url',
])("refuses module or Node leak %s", source => {
  refused(checkSheetBrowser(Buffer.from(source), [], host), "invalid_input", "module");
});
it.each(['function loadOmgSchema(){}', 'const s="<xs:schema>"', 'const xsd=0', 'typeof deriveRequiredAndChoices', 'typeof deriveSchemaTables'])("excludes XSD %s", source => {
  refused(checkSheetBrowser(Buffer.from(source), [], host), "invalid_input", "xsd");
});
it.each(["await 0", "typeof Promise", "globalThis.crypto.subtle.digest()"])("rejects async setup %s", source => {
  refused(checkSheetBrowser(Buffer.from(source), [], host), "invalid_input", "async");
});
it("closes VM errors", () => {
  refused(checkSheetBrowser(Buffer.from("throw 1"), [], host), "unavailable_data", "runtime");
});
it.each(["factory", "rows", "resolver", "pin", "import", "validate"])("refuses async %s", stage => {
  const source = `const step = name => name === "${stage}" ? {then(){}} : {};
  export function createSheetOntologyBrowser() { return {...step("factory"), buildNativeMetamodelRows:()=>step("rows"),
    createMetamodelResolver:()=>({...step("resolver"), resolver:{resolve:()=>step("pin")}}),
    importSheetRowsToDiagram:()=>step("import"), validateWorkbookTabs:()=>step("validate")} }`;
  refused(checkSheetBrowser(Buffer.from(source), [tab], host), "invalid_input", "async");
});
it("runs packed baseline vectors synchronously with JS hashing, showing only dialogs", () => {
  const change = (from: string, to: string) => ({ ...tab, rows: tab.rows.map(row => row.map(s => s.replace(from, to))) });
  const bytes = packedBrowser(), tabs = [tab, change(digest, "a".repeat(64)), change("diagram/1", "diagram/2"), change("diagram/1", "diagram/0.2.0")];
  const result = checkSheetBrowser(bytes, tabs, host);
  assert(result.ok);
  expect(Buffer.from(result.served).equals(bytes)).toBe(true);
  expect(result.utf8).toBe("0a2452e9302ac96c00393d5ffb48fb72770a4fd9a64fbabcc7408d5bffc89849");
  expect(result.hashes).toContain(digest);
  expect(result.pin).toMatchObject({ profileId: "generic@2", ref: "2.0.0", contentDigest: digest,
    artifactDigest: "ee3de219d6d3ec29c3afcdbd9913d110df25e85409173c9b91894d8dc7920ec1" });
  const [valid, badPin, draft, closed] = result.vectors;
  expect(valid.imported).toMatchObject({ ok: true, meta: { format: "engram.sheet-diagram/1", documentId: "document:fx01", contentDigest: digest } });
  expect(valid.book).toMatchObject({ ok: true, validated: true, tabs: [{ name: "Fx01 Main" }] });
  expect(valid.imported.diagnostics).toMatchObject([{ severity: "info", code: "sheet-meta-field-invalid", nativeCode: "sheet-format-deprecated" }]);
  for (const [vector, code] of [[badPin, "sheet-metamodel-digest-mismatch"], [draft, "sheet-format-unsupported"], [closed, "sheet-format-unsupported"]]) {
    for (const op of [vector.imported, vector.book]) {
      refused(op, "invalid_input", code);
      expect(op.diagnostics).toMatchObject([{ severity: "error", code, nativeCode: code }]);
    }
  }
  expect(host.dialog.mock.calls.map(([d]) => [d.tab, d.nativeCode])).toEqual([
    ["Fx01 Main", "sheet-format-deprecated"], ["Fx01 Main", "sheet-metamodel-digest-mismatch"],
    ["Fx01 Main", "sheet-format-unsupported"], ["Fx01 Main", "sheet-format-unsupported"],
  ]);
  expect(host.insertSheet).toHaveBeenCalledTimes(0);
});
