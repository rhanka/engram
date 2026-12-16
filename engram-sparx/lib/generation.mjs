// @ts-check
// Generation and publication of an artefact set, and the two constructors of a prerequisite. What generate()
// registers for publish() and the prerequisites the constructors make are held in two WeakMaps private to this module.
import { fsyncSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, rmdirSync, writeSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { SET_EXTENSIONS, assertBuilderShape, noXmiTypes, prerequisiteIdentity, setManifest, verify } from "./checks.mjs";
import { emitBuilder } from "./emit-builder.mjs";
import { emitXmi } from "./emit-xmi.mjs";
import { normalize } from "./model.mjs";
import { assertSafeOutput, lstat, writeAll } from "./output.mjs";
import { buildPlan, effectiveReferences } from "./plan.mjs";

const FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

// What publish() publishes for a generation result: registered here by generate(), out of reach of callers.
const GENERATIONS = new WeakMap();

// Prerequisites exist in two kinds, and only these two constructors make one: generate() accepts nothing else.
// Each is bound here to the manifest of its artefact set (the content hashes that identify the generation).
const PREREQUISITES = new WeakMap();
const prerequisite = (p) => { PREREQUISITES.set(Object.freeze(p), p.set); return p; };
const deepFreeze = (o) => { if (o && typeof o === "object") { Object.values(o).forEach(deepFreeze); Object.freeze(o); } return o; };
const frozenSet = (set) => deepFreeze(JSON.parse(JSON.stringify(set)));

/**
 * The builder and the XMI (null for a plan the XMI emitter does not implement) of a referenced entry held in memory
 * only, FOR REHEARSAL: generate() verifies a dependent model against them, publish() refuses that generation. Two texts given by a caller are not a published set - no
 * model file, and nothing shows that they come from one generation beyond their agreeing on entry and fingerprint -
 * so nothing that would be delivered is built on them. Load the prerequisite from files to publish.
 * @param {{ entry: string, js: string, xmi?: string | null }} texts
 * @returns {any} a frozen prerequisite (source "memory")
 */
export function inMemoryPrerequisite({ entry, js, xmi }) {
  let declared = "";
  try { declared = assertBuilderShape(js, { released: true }).rootTags[1][1]; } catch { /* reported by prerequisiteIdentity */ }
  const set = frozenSet(setManifest(entry, entry, declared, { js, ...(xmi == null ? {} : { xmi }) }));
  const { fingerprint } = prerequisiteIdentity({ entry, js, xmi, set });
  return prerequisite({ entry, name: entry, fingerprint, js, xmi: xmi ?? null, set, source: "memory", files: Object.freeze([]) });
}

/**
 * The artefacts of a referenced entry read from <dir>/<name>.set.json, .model.json, .js and .xmi (name: the entry id
 * unless it was generated under another --name). The canonical paths of the four files are captured here, by the
 * loader, and travel with every generation that uses them: publish() never replaces them.
 * The files are published one after the other, the manifest last, so a set can be incomplete or of two generations:
 * it is accepted only if <name>.set.json exists and gives, under their exact names, the SHA-256 of the three files
 * as they are, and if the manifest, the model file, the builder and the XMI root package declare the same entry and
 * fingerprint. Otherwise it is refused here: "artefact set incomplete or inconsistent: regenerate the set".
 * A set that has prerequisites of its own is refused: nested prerequisites are not supported.
 * A set has no <name>.xmi when the plan of its builder is one the XMI emitter does not implement (an ArchiMate type
 * outside the XMI path, checks.noXmiTypes): its XMI is then null, and an XMI found next to it is refused.
 * @param {string} dir the output directory that holds the set
 * @param {string} entry
 * @param {string} [name] the file name of the set (default: the entry id)
 * @returns {any} a frozen prerequisite (source "files")
 */
export function loadPrerequisite(dir, entry, name = entry) {
  if (!FILE_NAME.test(entry) || !FILE_NAME.test(name)) throw new Error(`reference "${entry}" is not an engram entry id`);
  const refuse = (why) => { throw new Error(`artefact set incomplete or inconsistent: regenerate the set (${entry}: ${why})`); };
  const files = [], read = (ext, missing) => {
    const p = join(dir, `${name}.${ext}`), st = lstat(p);
    if (!st) missing(p);
    if (st.isSymbolicLink() || !st.isFile()) throw new Error(`reference ${entry}: ${p} is a symbolic link or not a regular file`);
    files.push(realpathSync(p));
    return readFileSync(p);
  };
  const partial = (p) => refuse(`${p} not found`);
  const modelBytes = read("model.json", (p) => { throw new Error(`reference ${entry}: ${p} not found, generate ${entry} first`); });
  let declaredOwnership;
  try { declaredOwnership = JSON.parse(modelBytes.toString("utf8"))?.root?.ownership; } catch { /* reported by prerequisiteIdentity */ }
  if (declaredOwnership !== undefined) throw new Error(`reference ${entry}: ${join(dir, `${name}.model.json`)} is a views model (root.ownership), which has no XMI and is not a prerequisite: reference only the sets of the bundle and emit paths`);
  const jsBytes = read("js", partial);
  // No XMI by construction (noXmiTypes): absent, it is not looked for; present, prerequisiteIdentity refuses it.
  const xmiPath = join(dir, `${name}.xmi`), xmiBytes = !lstat(xmiPath) && noXmiTypes(jsBytes.toString("utf8")).length ? null : read("xmi", partial);
  const manifestBytes = read("set.json", (p) => refuse(`no set manifest ${p}`));
  let set;
  try { set = JSON.parse(manifestBytes.toString("utf8")); } catch (e) { refuse(`the set manifest cannot be read (${e.message})`); }
  // Hashes are checked on the bytes as read; the texts handed on are those same bytes.
  const js = jsBytes.toString("utf8"), xmi = xmiBytes === null ? null : xmiBytes.toString("utf8"), modelText = modelBytes.toString("utf8");
  if (Buffer.from(js).compare(jsBytes) || (xmi !== null && Buffer.from(xmi).compare(xmiBytes)) || Buffer.from(modelText).compare(modelBytes)) refuse("a file is not UTF-8 text");
  const { fingerprint } = prerequisiteIdentity({ entry, name, js, xmi, modelText, set });
  return prerequisite({ entry, name, fingerprint, modelText, js, xmi, set: frozenSet(set), source: "files", files: Object.freeze(files) });
}

/**
 * options: name, entry, fingerprint, erdStyle, noteViews, logFile, references [{ entry, fingerprint }],
 * prerequisites: the artefacts of every referenced entry, for the rehearsal and the XMI check, each one made by
 * loadPrerequisite() (file-backed) or inMemoryPrerequisite() (rehearsal only: the result is not publishable).
 * A prerequisite has no prerequisite of its own; a model may reference several such roots.
 * The result is frozen and registered: publish() takes this very object and publishes what was registered with it -
 * the three texts, the name, the verdict of the checks and the canonical paths of the file-backed prerequisites
 * (also shown as `protectedPaths`) - so none of it can be lost or altered on the way.
 * @param {any} input a engram-sparx-model/1 object
 * @param {{ name?: string, erdStyle?: string, entry?: string, fingerprint?: string, references?: { entry: string, fingerprint: string }[], noteViews?: string[], logFile?: boolean, prerequisites?: any[] }} [options]
 * @returns {any} the frozen generation: { model, warnings, plan, file, js, xmi, protectedPaths, results }
 */
export function generate(input, { name, erdStyle, entry, fingerprint, references, noteViews, logFile, prerequisites } = {}) {
  for (const p of prerequisites ?? []) if (!PREREQUISITES.has(p) || PREREQUISITES.get(p) !== p.set) throw new Error("a prerequisite must come from loadPrerequisite() (read from files, whose paths are then protected) or inMemoryPrerequisite()");
  const { model, warnings } = normalize(input);
  const file = (name ?? (entry || model.root.entry)).replace(/[^A-Za-z0-9._-]+/g, "-");
  const plan = buildPlan(model, { erdStyle, entry, fingerprint, references, noteViews, logFile, file });
  // The model as written next to the artefacts records what it was built as and against.
  model.root = { ...model.root, entry: plan.entry, fingerprint: plan.fingerprint, references: effectiveReferences(model, references) };
  // A plan the XMI emitter does not implement (the views features) has no XMI: its set is the model and the builder.
  const js = emitBuilder(plan), xmi = plan.xmiUnsupported.length ? null : emitXmi(plan);
  const results = verify(plan, js, xmi, prerequisites);
  const protectedPaths = Object.freeze((prerequisites ?? []).flatMap((p) => p.files));
  const g = Object.freeze({ model, warnings, plan, file, js, xmi, protectedPaths, results });
  GENERATIONS.set(g, Object.freeze({
    file, js, xmi, protectedPaths, modelJson: JSON.stringify(model, null, 2) + "\n", entry: plan.entry, fingerprint: plan.fingerprint,
    // The exact prerequisite sets this generation was verified against, for its manifest.
    requires: frozenSet(Object.fromEntries((prerequisites ?? []).filter((p) => plan.needs.some((n) => n.entry === p.entry)).map((p) => [p.entry, { fingerprint: p.set.fingerprint, files: p.set.files }]))),
    failed: Object.freeze(results.filter((r) => !r.ok).map((r) => r.check)), references: Object.freeze(model.root.references.map((r) => r.entry)),
    // Verified against prerequisites held in memory: a rehearsal, which publish() refuses.
    rehearsedWith: Object.freeze((prerequisites ?? []).filter((p) => p.source !== "files").map((p) => p.entry)),
  }));
  return g;
}

const LEFTOVER = ".engram-sparx-", TEMP = `${LEFTOVER}tmp-`;

/**
 * Write the artefact set of a generation: <name>.model.json, <name>.js, <name>.xmi and, last, <name>.set.json, the
 * manifest that gives the entry, the bundle fingerprint and the SHA-256 of each of the three files.
 * NOT a transaction: each file is written in full to a temporary file in the output directory, synced, then renamed
 * over its destination, one after the other. A failure or a kill between two renames may leave an inconsistent
 * set; that is accepted because the outputs are disposable and regenerable, and because such a set is refused
 * where it is consumed: its manifest - the previous one, or none - no longer describes the files (loadPrerequisite,
 * verify).
 * 1. refuses, before writing anything: an object that is not the registered result of generate() (a copy, an edited
 *    or partial result has lost what protects the prerequisites); a failed check (an unverified file is never
 *    published); a generation verified against in-memory prerequisites (a rehearsal); a file name that is not a plain name (letters, digits, . _ -, not starting with a dot) or a
 *    destination that would not sit directly in the output directory; the name of a referenced entry; an unsafe
 *    directory (assertSafeOutput); a destination - the manifest included, so a stale manifest that cannot be
 *    replaced stops the publication - that is not absent or a regular file, or that is an input (`inputs` + the
 *    prerequisite paths registered with the generation); anything named .engram-sparx-* in the output directory (a
 *    temporary file of a killed run, a staging directory of an earlier version): it is named, never deleted nor
 *    restored from - a person inspects it and deletes it;
 * 2. writes the four temporary files, then renames them into place, the manifest last;
 * 3. on a failure, removes its own temporary files and says exactly which destinations this run had already
 *    replaced and which it had not.
 * Returns one line per file. io: { rename, write, sync } for failure injection in tests (sync: fs.fsyncSync).
 * @param {any} g the result of generate()
 * @param {string} out the output directory
 * @param {string[]} [inputs]
 * @param {{ rename?: Function, write?: Function, sync?: Function }} [io]
 * @returns {string[]}
 */
export function publish(g, out, inputs = [], { rename = renameSync, write = writeSync, sync = fsyncSync } = {}) {
  const registered = GENERATIONS.get(g);
  if (!registered) throw new Error("publish() takes the result of generate() itself: a copy, an edited or a partial result is not published (its protected prerequisite paths cannot be trusted); nothing was written");
  const { file, failed } = registered;
  if (failed.length) throw new Error(`verification failed (${failed.join("; ")}): nothing was written`);
  if (registered.rehearsedWith.length) throw new Error(`this generation was verified against in-memory prerequisites (${registered.rehearsedWith.join(", ")}): it is a rehearsal and is not published. Load each prerequisite from its published files (loadPrerequisite) and generate again; nothing was written`);
  if (!FILE_NAME.test(file)) throw new Error(`output name ${JSON.stringify(file)} is not a plain file name (letters, digits, . _ -, not starting with a dot): nothing was written`);
  if (registered.references.includes(file)) throw new Error(`output name ${file} is the name of a referenced entry, whose artefacts are inputs: nothing was written (choose another --name)`);
  const protectedPaths = [...inputs, ...registered.protectedPaths];
  const target = assertSafeOutput(out, protectedPaths);
  const guarded = new Set(protectedPaths.map((i) => realpathSync(i)));
  const texts = { "model.json": Buffer.from(registered.modelJson, "utf8"), js: Buffer.from(registered.js, "utf8"), ...(registered.xmi === null ? {} : { xmi: Buffer.from(registered.xmi, "utf8") }) };
  const manifest = JSON.stringify(setManifest(file, registered.entry, registered.fingerprint, texts, registered.requires), null, 2) + "\n";
  const files = [...SET_EXTENSIONS.filter((ext) => texts[ext] !== undefined).map((ext) => [ext, texts[ext]]), ["set.json", Buffer.from(manifest, "utf8")]].map(([ext, bytes]) => ({ name: `${file}.${ext}`, bytes, replaced: false }));
  for (const f of files) {
    f.dest = join(target, f.name);
    f.temp = join(target, `${TEMP}${process.pid}-${f.name}`);
    if (dirname(f.dest) !== target || basename(f.dest) !== f.name || dirname(f.temp) !== target) throw new Error(`${f.name} would be written outside ${target}: nothing was written`);
    const st = lstat(f.dest);
    if (st && (st.isSymbolicLink() || !st.isFile())) throw new Error(`${f.dest} is a symbolic link or not a regular file: not replaced, nothing was written`);
    if (st && guarded.has(realpathSync(f.dest))) throw new Error(`${f.dest} is an input of this generation: not replaced, nothing was written (choose another --name)`);
  }
  // A set without XMI next to a <name>.xmi of an earlier generation: that file is not described by the new manifest
  // and could be imported by mistake. It is named, not deleted.
  if (registered.xmi === null && lstat(join(target, `${file}.xmi`))) throw new Error(`${join(target, `${file}.xmi`)} is left from an earlier generation, and this generation has no XMI (its import path is the JS builder): delete it and run again; nothing was written`);
  const fresh = !lstat(target);
  const left = fresh ? [] : readdirSync(target).filter((n) => n.startsWith(LEFTOVER)).sort();
  if (left.length) throw new Error(`${left.map((n) => join(target, n)).join(", ")} was left in the output directory by an earlier run of the loader (a temporary file of an interrupted run, or a staging directory of an earlier version). The loader neither deletes it nor restores anything from it. Inspect it - in a staging directory, a <name>.previous may be the only copy of a file that run had replaced - then delete it and run again. This run wrote nothing`);
  mkdirSync(target, { recursive: true });
  try {
    for (const f of files) writeAll(f.temp, f.bytes, write, sync);
    for (const f of files) { rename(f.temp, f.dest); f.replaced = true; } // the manifest is the last one
  } catch (e) {
    const stuck = [];
    for (const f of files) if (!f.replaced) try { rmSync(f.temp, { force: true }); } catch (r) { stuck.push(`${f.temp} (${r.message})`); }
    const done = files.filter((f) => f.replaced).map((f) => f.name), not = files.filter((f) => !f.replaced).map((f) => f.name);
    e.message += done.length
      ? `; publication INCOMPLETE in ${target}: already replaced by this run: ${done.join(", ")}; not replaced: ${not.join(", ")}. The set ${file}.* may be inconsistent and must be regenerated: run the generation again`
      : `; no destination was replaced in ${target}`;
    if (stuck.length) e.message += `; temporary file(s) not removed: ${stuck.join(", ")}`;
    if (fresh && !done.length) try { rmdirSync(target); } catch { /* not empty or already gone */ }
    throw e;
  }
  return files.map((f) => `${f.dest} (${f.bytes.length} bytes)`);
}
