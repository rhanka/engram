// @ts-check
// Plan -> self-contained EA JavaScript builder: ASCII only, ES3-level syntax, one immediately invoked function.
// The file is three fixed texts around one data literal. Model text (names, notes, entry ids) appears ONLY inside
// that literal, as JSON string literals with every non-ASCII code unit escaped: never in a comment, never as code.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

export const RUNTIME = readFileSync(new URL("../runtime/builder-runtime.js", import.meta.url), "utf8").trimEnd();
export const HEAD = [
  "/* engram-sparx builder for Sparx Enterprise Architect - generated file, do not edit.",
  " * Creates one new dated package under the package selected in the Project Browser; updates and deletes nothing.",
  " * The model is the PLAN literal below (data only); the code after it is the fixed engram-sparx runtime. */",
  "(function () {",
  "var PLAN = ",
].join("\n");
// A second runtime, for the plans of views (plan.views: model ownership, explicit diagram membership, positions or
// routes): the same text with one block inserted after a line of the first - the routes, and linkOf(), which reuses
// the link a diagram already holds for a connector. Builders of the bundle and emit plans are emitted from RUNTIME
// alone, byte for byte as before.
const ROUTES_ANCHOR = "    put(hiddenById, g.id, []);\n";
const ROUTES_BLOCK = "    var routed = 0;\n" + readFileSync(new URL("../runtime/builder-routes.js", import.meta.url), "utf8");
if (RUNTIME.split(ROUTES_ANCHOR).length !== 2) throw new Error("builder runtime: the anchor of the routes block is not there exactly once");
// ... and, in that runtime, a hidden link reuses the link the diagram already holds for its connector, routes or not.
const HIDDEN_ANCHOR = '          var dl = dg.DiagramLinks.AddNew("", "");\n          dl.ConnectorID = get(conIdById, g.hidden[j]);\n';
if (RUNTIME.split(HIDDEN_ANCHOR).length !== 2) throw new Error("builder runtime: the anchor of the hidden links is not there exactly once");
export const RUNTIME_VIEWS = RUNTIME.replace(ROUTES_ANCHOR, () => ROUTES_ANCHOR + ROUTES_BLOCK).replace(HIDDEN_ANCHOR, () => "          var dl = linkOf(dg, get(conIdById, g.hidden[j]));\n");
/**
 * The text of a released runtime from the bytes of its file, both checked against their pins.
 * @param {{ id: string, file: string, fileSha256: string, sha256: string }} r
 * @param {Buffer} bytes
 * @returns {string}
 */
export function releasedText(r, bytes) {
  const hash = (x) => createHash("sha256").update(x).digest("hex"), text = Buffer.from(bytes).toString("utf8").trimEnd();
  if (hash(bytes) !== r.fileSha256) throw new Error(`released builder runtime ${r.id}: runtime/released/${r.file} is not the file pinned by its SHA-256`);
  if (hash(text) !== r.sha256) throw new Error(`released builder runtime ${r.id}: runtime/released/${r.file} is not the text pinned by its SHA-256`);
  return text;
}
// Runtimes of builders already delivered and imported, kept byte for byte in runtime/released/ and pinned twice: the
// SHA-256 of the file's bytes (fileSha256: the archived file itself, trailing whitespace included) and of the text a
// builder embeds (sha256: the file without its trailing whitespace, as RUNTIME is read). A PREREQUISITE builder may
// carry one of them (lib/checks.mjs): an import made with it need not be redone when only the runtime changed. The data
// of the PLAN literal decides what a builder creates; a released runtime may differ from the current one only in what it
// reads back and how it reports (`differs`), never in what it creates. A builder generated here always carries the
// current runtime. None is released under the engram-sparx name yet: an entry { id, file, fileSha256, sha256, differs }
// is added here, its file under runtime/released/, when a delivered runtime is superseded.
/** @type {ReadonlyArray<{ id: string, file: string, fileSha256: string, sha256: string, differs: string, text: string }>} */
export const RELEASED_RUNTIMES = Object.freeze([]);
/** @type {(plan: any) => boolean} whether a plan takes the views runtime */
export const isViews = (plan) => plan.views === true || plan.diagrams.some((d) => (d.routes ?? []).length > 0);
export const NECK = ";\n";
export const TAIL = "\n})();\n";

/**
 * JSON is a valid ES3 object literal once every non-ASCII code unit is written as \uXXXX.
 * @type {(value: any) => string}
 */
export const asciiLiteral = (value) =>
  JSON.stringify(value, null, 1).replace(/[^\x20-\x7e\n]/g, (ch) => "\\u" + ch.charCodeAt(0).toString(16).padStart(4, "0"));

/**
 * The data of the PLAN literal. Its shape is closed: lib/checks-builder.mjs holds the schema, key for key, in this order.
 * @param {any} plan
 * @returns {any}
 */
export function planData(plan) {
  const routes = isViews(plan); // then every diagram carries "routes", and the builder the views runtime
  // What a connector is in the repository: creation type, UML base(s), short stereotype, aggregation of its two
  // ends (source: 1 shared, 2 composite; the target end never carries one).
  const kind = (eaType, ea) => ({ eaType, base: ea.eaBase, stereotype: ea.profileStereotype ?? "", srcAgg: ea.srcAgg ?? 0, dstAgg: 0 });
  return {
    name: plan.name, entry: plan.entry, file: plan.file, logFile: plan.logFile === true, notes: plan.notes, rootTags: plan.rootTags, expect: plan.expect,
    needs: plan.needs.map((n) => ({ entry: n.entry, fingerprint: n.fingerprint, file: `${n.entry}.js` })),
    refs: plan.elements.filter((e) => e.ref).map(({ id, owner, key }) => ({ id, entry: owner, key })),
    refConnectors: plan.connectors.filter((c) => c.ref).map(({ id, owner, src, dst, key, eaType, ea }) => ({ id, entry: owner, src, dst, key, ...kind(eaType, ea) })),
    packages: plan.packages.map(({ id, name, parent }) => ({ id, name, parent })),
    elements: plan.elements.filter((e) => !e.ref).map((e) => ({
      // base / readStereotype: Element.Type and Element.Stereotype the repository must report once it is saved.
      id: e.id, pkg: e.pkg, name: e.name, eaType: e.eaType, stereotype: e.stereotype, base: e.ea.base, readStereotype: e.ea.profileStereotype ?? e.ea.plainStereotype ?? "",
      columnFlags: e.columnFlags, notes: e.notes, tags: e.tags,
      attrs: e.attrs.map(({ name, type, notes, pk, fk, nullable, stereotype }) => ({ name, type, notes, pk, fk, nullable, stereotype })),
    })),
    connectors: plan.connectors.filter((c) => !c.ref).map(({ id, eaType, ea, link, src, dst, name, sc, tc, notes, tags }) => ({ id, ...kind(eaType, ea), link, src, dst, name, sc, tc, notes, tags })),
    diagrams: plan.diagrams.map(({ id, pkg, name, types, styleKey = "", styleValue = "", objects, hidden, routes: r = [] }) => ({ id, pkg, name, types, styleKey, styleValue, objects, hidden, ...(routes ? { routes: r } : {}) })),
  };
}

/**
 * The builder of a plan: fixed head + PLAN literal + the runtime the plan takes.
 * @param {any} plan
 * @returns {string}
 */
export function emitBuilder(plan) {
  return HEAD + asciiLiteral(planData(plan)) + NECK + (isViews(plan) ? RUNTIME_VIEWS : RUNTIME) + TAIL;
}
