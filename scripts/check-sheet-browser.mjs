import { execFileSync } from "node:child_process";
import ts from "typescript";
import { LinkedRefusal } from "../src/retrieval/linked/refusal.ts";
export const stripHost = text => text.replace(/\/\/[^\r\n]*|\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->/g, "");
/** @param {LinkedRefusal["code"]} code @param {string} reason */
const refuse = (code, reason) => /** @type {const} */ ({ ok: false, error: new LinkedRefusal(code), reason });
function leak(n) {
  if (ts.isImportDeclaration(n) || ts.isExportDeclaration(n) && n.moduleSpecifier || n.kind === ts.SyntaxKind.ImportKeyword ||
      ts.isMetaProperty(n) || ts.isIdentifier(n) && /^(require|process|Buffer|__dirname|__filename|module)$/.test(n.text)) return "module";
  if (ts.isIdentifier(n) && /^(Promise|subtle)$/.test(n.text) || ts.isAwaitExpression(n) && !ts.findAncestor(n, ts.isFunctionLike)) return "async";
  return ts.forEachChild(n, leak);
}
// A page realm has TextEncoder/TextDecoder (the XML reader decodes through one); the VM realm gets realm-local
// twins over the host codec, so every Uint8Array the bundle sees is its own realm's. Probe-side source, not served.
export const realmText = 'context.__enc = text => Array.from(new TextEncoder().encode(text));' +
  'context.__dec = (bytes, label, options) => new TextDecoder(label, options).decode(Uint8Array.from(bytes));' +
  'vm.runInContext("globalThis.TextEncoder = class { encode(text) { return new Uint8Array(__enc(String(text))) } };' +
  'globalThis.TextDecoder = class { constructor(label, options) { this.a = [label, options] } decode(bytes) { return __dec(Array.from(bytes), ...this.a) } }", context);';
// Only ESM linking and evaluation await. Clone JSON schemas inside their own realm.
const probe = `
import vm from "node:vm"; import fs from "node:fs"; import hash from "hash.js";
const {served,tabs,modern}=JSON.parse(fs.readFileSync(0,"utf8")), context=vm.createContext();
vm.runInContext("globalThis.structuredClone=x=>JSON.parse(JSON.stringify(x))",context); ${realmText}
const mod=new vm.SourceTextModule(served,{context}); await mod.link(()=>{}); await mod.evaluate();
const sync = value => { if (value?.then) process.exit(42); return value };
const hashes = [], sha256Hex = text => { const hex = hash.sha256().update(text).digest("hex"); hashes.push(hex); return hex };
const api = sync(mod.namespace.createSheetOntologyBrowser({ sha256Hex })), rows = sync(api.buildNativeMetamodelRows()).rows;
hashes.length = 0;
const { resolver } = sync(api.createMetamodelResolver(rows)), pin = sync(resolver.resolve("generic", "2.0.0")).pin;
const vectors = tabs.map(tab => ({ imported: sync(api.importSheetRowsToDiagram(tab.rows, resolver)),
  book: sync(api.validateWorkbookTabs([tab], resolver, { profileValidator: () => [] })) }));
const v2 = modern.map(tab => ({ read: sync(api.importSheetTabsV2([tab])), book: sync(api.validateSheetTabsV2([tab])), write: sync(api.exportSheetTabsV2([tab])) }));
process.stdout.write(JSON.stringify({ v2, vectors, pin, hashes, utf8: sha256Hex("É🎵") }));
`;
/** H4 checks a packed Buffer before hosting. Sheet refusals retain both diagnostic envelopes. */
export function checkSheetBrowser(bytes, tabs, host, strip = stripHost, modern = []) {
  try {
    const source = bytes.toString("utf8");
    // This marker scan guards the real host rewrite. The byte check also covers injected transforms.
    if (["//", "/*", "<!--", "-->"].some(marker => source.includes(marker))) return refuse("invalid_input", "marker");
    if (/loadOmgSchema|deriveRequiredAndChoices|deriveSchemaTables|<xs:schema|(?<!BPMN20\.)(?<!Semantic\.)\bxsd\b/i.test(source)) return refuse("invalid_input", "xsd");
    const issue = leak(ts.createSourceFile("entry.js", source, ts.ScriptTarget.Latest, true));
    if (issue) return refuse("invalid_input", issue);
    const served = strip(source);
    if (!bytes.equals(Buffer.from(served))) return refuse("integrity_failure", "rewrite");
    const data = JSON.parse(execFileSync(process.execPath, ["--experimental-vm-modules", "--input-type=module", "-e", probe],
      { input: JSON.stringify({ served, tabs, modern }), stdio: "pipe", timeout: 15000, encoding: "utf8" }));
    for (const { read, book, write } of data.v2) {
      for (const op of [read, book, write]) if (!op.ok) Object.assign(op, refuse(op.code, op.reason));
      if (!read.ok) host.dialog(read);
    }
    for (const vector of data.vectors) {
      for (const diagnostic of vector.book.diagnostics) host.dialog(diagnostic);
      for (const op of [vector.imported, vector.book]) if (!op.ok) Object.assign(op, refuse("invalid_input", op.diagnostics[0].code));
    }
    return /** @type {const} */ ({ ok: true, served, v2: data.v2, vectors: data.vectors, pin: data.pin, hashes: data.hashes, utf8: data.utf8 });
  } catch (e) { return e?.status === 42 ? refuse("invalid_input", "async") : refuse("unavailable_data", "runtime"); }
}
