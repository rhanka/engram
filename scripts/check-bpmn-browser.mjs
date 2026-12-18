import { execFileSync } from "node:child_process";
import ts from "typescript";
import { LinkedRefusal } from "../src/retrieval/linked/refusal.ts";
import { checkSheetBrowser, realmText, stripHost } from "./check-sheet-browser.mjs";
// H4 for the BPMN semantic-sheet surface of `./sheet-ontology/browser`. The host inlines the bundle as a
// synchronous IIFE, so the served module is rewritten into one: its single export clause becomes the
// function's return value and the script runs through `vm.runInContext`, never a module loader.
/** @param {LinkedRefusal["code"]} code @param {string} reason */
const refuse = (code, reason) => /** @type {const} */ ({ ok: false, error: new LinkedRefusal(code), reason });
/** The served ESM as an IIFE expression whose value is the export namespace. */
export function toIife(source) {
  const file = ts.createSourceFile("entry.js", source, ts.ScriptTarget.Latest, true);
  const clauses = file.statements.filter(ts.isExportDeclaration);
  // Without a module specifier the only export-declaration syntax is a named clause: `export * as n` needs one.
  if (clauses.length !== 1 || clauses[0].moduleSpecifier) return null;
  const members = clauses[0].exportClause.elements.map(e => `${JSON.stringify(e.name.text)}:${(e.propertyName ?? e.name).text}`);
  return `(function(){"use strict";${source.slice(0, clauses[0].getStart())}return{${members.join(",")}}${source.slice(clauses[0].end)}})()`;
}
// Bytes are built inside the realm, as the page's own TextEncoder does: the reader admits its realm's Uint8Array.
const probe = `
import vm from "node:vm"; import fs from "node:fs"; import hash from "hash.js";
const { script, xml } = JSON.parse(fs.readFileSync(0, "utf8")), context = vm.createContext();
context.__sha = text => hash.sha256().update(text).digest("hex");
vm.runInContext("globalThis.structuredClone = x => JSON.parse(JSON.stringify(x))", context); ${realmText}
context.__ns = vm.runInContext(script, context); context.__xml = xml;
let out; try { out = vm.runInContext(\`(() => {
  const ns = __ns, api = ns.createSheetOntologyBrowser({ sha256Hex: __sha }), enc = new TextEncoder();
  const sync = value => { if (value && typeof value.then === "function") throw "async"; return value };
  const seen = r => r.ok ? { ok: true } : { ok: false, linked: r instanceof ns.LinkedRefusal, semantic: r instanceof ns.SemanticSheetRefusal, code: r.code, reason: r.reason };
  const read = sync(api.importSemanticSheet(enc.encode(__xml))), write = read.ok ? sync(api.exportSemanticSheet(read.bundle.document)) : read;
  const oversizeCell = __xml.replace("x &gt; 1", "x".repeat(31000));
  const hostile = [null, __xml, Array.from(enc.encode(__xml)), enc.encode("<"), new Uint8Array(128 * 1024 * 1024 + 1), enc.encode(oversizeCell)]
    .map(input => seen(sync(api.importSemanticSheet(input))));
  hostile.push(seen(sync(api.importSemanticSheet(enc.encode(__xml), { maxRows: 9 }))), seen(sync(api.exportSemanticSheet(null))));
  return JSON.stringify({ env: [typeof require, typeof process, typeof Buffer], read: read.ok ? { rows: read.rows } : seen(read),
    xml: write.ok ? write.xml : seen(write), hostile });
})()\`, context); } catch (e) { process.exit(e === "async" ? 42 : 1) }
process.stdout.write(out);
`;
/** Static H4 proof of the packed bundle, then the IIFE round trip of one BPMN XML text plus the hostile inputs. */
export function checkBpmnBrowser(bytes, xml) {
  const base = checkSheetBrowser(bytes, [], { dialog() {} }, stripHost, []);
  if (!base.ok) return base;
  const script = toIife(base.served);
  if (script === null) return refuse("invalid_input", "export-clause");
  try {
    const data = JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", probe],
      { input: JSON.stringify({ script, xml }), stdio: "pipe", timeout: 30000, encoding: "utf8" }));
    return /** @type {const} */ ({ ok: true, ...data });
  } catch (e) { return e?.status === 42 ? refuse("invalid_input", "async") : refuse("unavailable_data", "runtime"); }
}
