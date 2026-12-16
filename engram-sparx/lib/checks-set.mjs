// @ts-check
// The manifest of an artefact set and the identity of a prerequisite set (one generation, a root).
import { createHash } from "node:crypto";
import { assertBuilderShape, assertExecutable, builderRuntime } from "./checks-builder.mjs";
import { noXmiTypes, rootInventory } from "./checks-root.mjs";
import { xmiProvenance, xmlStats } from "./checks-xmi.mjs";
import { FINGERPRINT } from "./model.mjs";

/** @type {(content: string | Buffer) => string} the hex SHA-256 of a text or bytes */
export const sha256 = (content) => createHash("sha256").update(content).digest("hex");
export const SET_EXTENSIONS = ["model.json", "js", "xmi"];

/**
 * The manifest of an artefact set: the bundle provenance and the SHA-256 of each file's content. The fingerprint
 * names a bundle state, not a generation - two generations of one bundle state (other options, other notes) carry
 * the same fingerprint - so the content hashes are what tells one set from another.
 * texts: { "model.json"?, js, xmi } (strings or buffers).
 * requires (a dependent model only): { "<prerequisite entry>": { fingerprint, files } }, the manifest of each
 * prerequisite set the model was generated against, as it was loaded - so a dependent set names the exact
 * generation of what it depends on, not only its bundle state. It is what the operator checks at delivery; a set
 * that has one is never itself a prerequisite.
 * @param {string} name
 * @param {string} entry
 * @param {string} fingerprint
 * @param {Record<string, string | Buffer | undefined>} texts
 * @param {Record<string, any>} [requires]
 * @returns {{ entry: string, fingerprint: string, files: Record<string, string>, requires?: Record<string, any> }}
 */
export function setManifest(name, entry, fingerprint, texts, requires = {}) {
  const files = Object.fromEntries(SET_EXTENSIONS.filter((ext) => texts[ext] !== undefined).map((ext) => [`${name}.${ext}`, sha256(texts[ext])]));
  return { entry, fingerprint, files, ...(Object.keys(requires).length ? { requires } : {}) };
}

/**
 * One prerequisite set must be one generation, and a root of the dependency graph. pre: { entry, name?, js, xmi,
 * modelText?, set } where set is its manifest (read from <name>.set.json for files, computed from the texts for an
 * in-memory set) and name the file name of the set (default: the entry id). Required:
 * - the manifest exists and lists exactly "<name>.model.json" (when there is a model file), "<name>.js" and
 *   "<name>.xmi", each with the SHA-256 of that artefact's content;
 * - the entry and fingerprint declared by the manifest, the model file (when there is one), the builder (embedded)
 *   and the XMI (tagged values of its root package) are the same ones, the entry being the expected one;
 * - the set has no prerequisite of its own: no "requires" in its manifest, no entry required by its builder, no
 *   reference in its model file. Nested prerequisites are not supported: a model may depend on several roots, and
 *   a root depends on nothing, so one generation per entry is all there is to keep consistent.
 * Otherwise: "artefact set incomplete or inconsistent: regenerate the set", or the nested-prerequisite refusal.
 * Returns { entry, fingerprint }.
 * @param {{ entry: string, name?: string, js: string, xmi?: string | null, modelText?: string, set: any }} pre
 * @returns {{ entry: string, fingerprint: string }}
 */
export function prerequisiteIdentity({ entry, name = entry, js, xmi, modelText, set }) {
  const refuse = (why) => { throw new Error(`artefact set incomplete or inconsistent: regenerate the set (${entry}: ${why})`); };
  if (!set || typeof set !== "object" || !set.files || typeof set.files !== "object") refuse("no set manifest");
  // A set has an XMI unless its plan is one the XMI emitter does not implement (noXmiTypes); then it has none.
  const without = noXmiTypes(js);
  const runtime = builderRuntime(js, { released: true });
  if (xmi == null && !without.length) refuse(`no XMI (${name}.xmi), and ${runtime === "views" ? "its builder carries the views runtime: only a plain bundle or emit plan may have no XMI" : runtime !== null && runtime !== "current" ? `its builder carries the released runtime ${runtime}: only a builder of the current runtime may have no XMI` : "the plan of its builder is one the XMI emitter implements"}`);
  if (xmi != null && without.length) refuse(`an XMI (${name}.xmi), although the plan of its builder uses ${without.join(", ")}, which the XMI emitter does not implement: no generation of it has one`);
  const texts = { "model.json": modelText, js, xmi }, expected = SET_EXTENSIONS.filter((ext) => texts[ext] != null).map((ext) => [`${name}.${ext}`, texts[ext]]);
  const listed = Object.keys(set.files);
  if (listed.length !== expected.length || expected.some(([file]) => !Object.hasOwn(set.files, file))) refuse(`the manifest lists [${listed.join(", ")}], exactly [${expected.map(([file]) => file).join(", ")}] expected`);
  for (const [file, text] of expected) if (set.files[file] !== sha256(text)) refuse(`${file} is not the file its manifest describes (another generation, or an altered file)`);
  const said = [], read = (what, fn) => { try { const v = fn(); said.push({ what, entry: v.entry, fingerprint: v.fingerprint, text: `${v.entry || "no entry"} @ ${v.fingerprint || "no fingerprint"}` }); } catch (e) { said.push({ what, entry: null, fingerprint: null, text: `unreadable (${e.message})` }); } };
  let needs = [], references = [];
  read("manifest", () => set);
  if (modelText !== undefined) read("model file", () => { const root = JSON.parse(modelText).root ?? {}; references = (root.references ?? []).map((r) => String(r?.entry ?? r)); return { entry: String(root.entry ?? ""), fingerprint: String(root.fingerprint ?? "") }; });
  read("builder", () => { const data = assertExecutable(js, { released: true }); needs = data.needs.map((n) => n.entry); return { entry: data.entry, fingerprint: data.rootTags[1][1] }; });
  if (xmi != null) read("XMI", () => xmiProvenance(xmlStats(xmi), "XMI"));
  if (said.some((s) => s.entry !== entry || s.fingerprint !== said[0].fingerprint || !FINGERPRINT.test(String(s.fingerprint)))) refuse(said.map((s) => `${s.what}: ${s.text}`).join("; "));
  const own = [...new Set([...(set.requires !== undefined ? Object.keys(Object(set.requires)) : []), ...needs, ...references])];
  if (set.requires !== undefined || own.length) throw new Error(`nested prerequisites are not supported: ${entry} is itself a dependent model (it requires ${own.join(", ") || "other sets"}) and cannot be used as a prerequisite. Reference only entries that have no prerequisite of their own`);
  // A root, checked on its PLAN whatever `needs` says: it references nothing and creates what it holds, once each.
  try { rootInventory(assertBuilderShape(js, { released: true }), `its builder ${name}.js`); } catch (e) { refuse(e.message); }
  return { entry, fingerprint: said[0].fingerprint };
}
