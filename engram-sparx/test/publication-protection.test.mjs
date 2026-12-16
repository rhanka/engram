// node --test scripts/sparx/test/publication-protection.test.mjs
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, unlinkSync, writeFileSync, writeSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { setManifest } from "../lib/checks.mjs";
import { fromBundle } from "../lib/from-bundle.mjs";
import { generate, inMemoryPrerequisite, loadPrerequisite, main, publish as publishSynced } from "../sparx.mjs";
import { FP2, allOk, entry, overlay, pair, publication, publish, quiet } from "./helpers.mjs";

test("publication: registered result only; leftovers named, never removed; prerequisite paths protected whatever their names", async () => {
  const { dir, g, names, out, all, seed, holds, published, victim, order, text, failAt, esc } = publication();
  // Anything the loader left behind in the output directory is never deleted nor restored from: a staging directory
  // of an earlier version (it may hold the only copy of a replaced file), a temporary file of a killed run. The run
  // refuses, names it and gives the manual step; it writes nothing.
  seed();
  const legacy = join(out, ".engram-sparx-stage-Ab12Cd");
  mkdirSync(legacy);
  writeFileSync(join(legacy, "EX-CONCEPT.xmi.previous"), "only copy");
  writeFileSync(join(legacy, "publication.json"), JSON.stringify({ name: "EX-CONCEPT", files: [] }));
  writeFileSync(join(out, ".engram-sparx-tmp-999-EX-CONCEPT.js"), "half");
  const leftover = /\S+\.engram-sparx-stage-Ab12Cd, \S+\.engram-sparx-tmp-999-EX-CONCEPT\.js was left in the output directory by an earlier run of the loader .*The loader neither deletes it nor restores anything from it\. Inspect it .* then delete it and run again\. This run wrote nothing$/;
  assert.throws(() => publish(g, out), leftover);
  assert.throws(() => publish(g, out), leftover); // still there: nothing was cleaned up behind the operator's back
  assert.deepEqual(readdirSync(legacy).sort(), ["EX-CONCEPT.xmi.previous", "publication.json"]);
  assert.equal(readFileSync(join(legacy, "EX-CONCEPT.xmi.previous"), "utf8"), "only copy");
  assert.equal(readFileSync(join(out, ".engram-sparx-tmp-999-EX-CONCEPT.js"), "utf8"), "half");
  for (const n of names) assert.equal(text(n), "old " + n);
  rmSync(legacy, { recursive: true }); unlinkSync(join(out, ".engram-sparx-tmp-999-EX-CONCEPT.js")); // the manual step
  let synced = 0;
  assert.equal(publishSynced(g, out, [], { sync: () => { synced++; } }).length, 4);
  assert.equal(synced, 4); // each file is synced before it is renamed
  published();
  // publish() takes the registered result of generate() itself. A copy, a result with its protection removed or
  // altered, a hand-made object: refused before anything is written. The result is frozen.
  assert.ok(Object.isFrozen(g) && Object.isFrozen(g.protectedPaths));
  assert.throws(() => { g.protectedPaths = []; }, TypeError);
  assert.throws(() => { g.file = "autre"; }, TypeError);
  const { protectedPaths: dropped, ...without } = g;
  for (const forged of [{ ...g }, without, { ...g, protectedPaths: [] }, { ...g, file: "autre" }, { file: "x", js: "", xmi: "", model: {}, results: [], protectedPaths: [] }, Object.create(g)]) {
    assert.throws(() => publish(forged, join(dir, "forged")), /publish\(\) takes the result of generate\(\) itself: .*nothing was written/);
  }
  assert.ok(!existsSync(join(dir, "forged")));
  // What is published is what generate() registered, not what the object shows later.
  g.model.root.name = "altered after generation";
  publish(g, out);
  assert.equal(JSON.parse(readFileSync(join(out, names[1]), "utf8")).root.name, "EX-CONCEPT");
  g.model.root.name = "EX-CONCEPT";
  // The output name is validated by publish() itself: a plain file name, nothing outside the directory.
  for (const name of ["../escape", "..", ".", ".hidden"]) {
    assert.throws(() => publish(generate(fromBundle(entry("EX-CONCEPT")), { name }), out), /is not a plain file name .*nothing was written/, name);
  }
  assert.ok(!existsSync(join(dir, "escape.js")) && !existsSync(join(dir, "escape.model.json")));
  published();
  assert.deepEqual(g.protectedPaths, []);
  // A prerequisite is either read by the loader, which captures the canonical paths of its three files, or declared
  // in memory; a bare object - file-backed or not, nobody can tell - is refused, so the protection is not optional.
  const { own: ownG } = pair();
  const refs = [{ entry: "EX-CONCEPT", fingerprint: ownG.plan.fingerprint }];
  assert.throws(() => generate(overlay(), { references: refs, prerequisites: [{ entry: "EX-CONCEPT", js: ownG.js, xmi: ownG.xmi }] }), /a prerequisite must come from loadPrerequisite\(\) .* or inMemoryPrerequisite\(\)/);
  assert.throws(() => generate(overlay(), { prerequisites: [{ entry: "EX-CONCEPT", js: ownG.js, xmi: ownG.xmi, source: "memory", files: [] }] }), /a prerequisite must come from/);
  const memory = inMemoryPrerequisite({ entry: "EX-CONCEPT", js: ownG.js, xmi: ownG.xmi });
  assert.deepEqual([memory.source, memory.files, Object.isFrozen(memory), Object.isFrozen(memory.files)], ["memory", [], true, true]);
  // Custom file names: the prerequisite generated as "socle.*" is protected by its paths, not by its name.
  const store = join(dir, "store");
  publish(generate(fromBundle(entry("EX-CONCEPT")), { name: "socle" }), store);
  const socle = ["socle.model.json", "socle.js", "socle.xmi", "socle.set.json"];
  symlinkSync(store, join(dir, "store-link"));
  const loaded = loadPrerequisite(join(dir, "store-link"), "EX-CONCEPT", "socle");
  assert.deepEqual([loaded.source, loaded.fingerprint, loaded.set.entry, loaded.files, Object.isFrozen(loaded.files)], ["files", ownG.plan.fingerprint, "EX-CONCEPT", socle.map((n) => join(realpathSync(store), n)), true]);
  assert.throws(() => { loaded.files = []; }, TypeError);
  const carried = generate(overlay(), { name: "socle", references: refs, prerequisites: [loaded] });
  allOk(carried);
  assert.deepEqual(carried.protectedPaths, loaded.files);
  const socleBefore = socle.map((n) => readFileSync(join(store, n), "utf8"));
  assert.throws(() => publish(carried, store), /socle\.model\.json is an input of this generation: not replaced, nothing was written/);
  assert.throws(() => publish(carried, join(dir, "store-link")), /is a symbolic link/);
  assert.throws(() => publish({ ...carried, protectedPaths: [] }, store), /publish\(\) takes the result of generate\(\) itself/);
  assert.deepEqual(socle.map((n) => readFileSync(join(store, n), "utf8")), socleBefore);
  assert.deepEqual(readdirSync(store).sort(), [...socle].sort());
  assert.throws(() => loadPrerequisite(store, "EX-CONCEPT"), /reference EX-CONCEPT: .*EX-CONCEPT\.model\.json not found, generate EX-CONCEPT first/);
  assert.throws(() => loadPrerequisite(store, "../x"), /is not an engram entry id/);
  symlinkSync(join(store, "socle.js"), join(store, "lien.js")); writeFileSync(join(store, "lien.model.json"), "{}");
  assert.throws(() => loadPrerequisite(store, "EX-CONCEPT", "lien"), /lien\.js is a symbolic link or not a regular file/);
  // The three files of a prerequisite must be one generation: a model file of another entry or bundle state, next
  // to a matching builder and XMI, is refused by the loader itself - through the API, without the CLI.
  const drift = (name, change) => {
    const model = JSON.parse(socleBefore[0]); change(model.root);
    const modelText = JSON.stringify(model);
    writeFileSync(join(store, name + ".model.json"), modelText); writeFileSync(join(store, name + ".js"), socleBefore[1]); writeFileSync(join(store, name + ".xmi"), socleBefore[2]);
    // with a manifest that describes these three files exactly: the hashes agree, the declared identities do not
    writeFileSync(join(store, name + ".set.json"), JSON.stringify(setManifest(name, "EX-CONCEPT", ownG.plan.fingerprint, { "model.json": modelText, js: socleBefore[1], xmi: socleBefore[2] })));
    let message = "";
    assert.throws(() => loadPrerequisite(store, "EX-CONCEPT", name), (e) => { message = e.message; return true; });
    return message.replace(/sha256:[0-9a-f]{64}/g, (fp) => (fp === FP2 ? "FP2" : "FP"));
  };
  assert.equal(drift("autre-etat", (root) => { root.fingerprint = FP2; }), "artefact set incomplete or inconsistent: regenerate the set (EX-CONCEPT: manifest: EX-CONCEPT @ FP; model file: EX-CONCEPT @ FP2; builder: EX-CONCEPT @ FP; XMI: EX-CONCEPT @ FP)");
  assert.equal(drift("autre-entree", (root) => { root.entry = "EX-ELSE"; }), "artefact set incomplete or inconsistent: regenerate the set (EX-CONCEPT: manifest: EX-CONCEPT @ FP; model file: EX-ELSE @ FP; builder: EX-CONCEPT @ FP; XMI: EX-CONCEPT @ FP)");
  assert.equal(drift("sans-racine", (root) => { delete root.entry; delete root.fingerprint; }), "artefact set incomplete or inconsistent: regenerate the set (EX-CONCEPT: manifest: EX-CONCEPT @ FP; model file: no entry @ no fingerprint; builder: EX-CONCEPT @ FP; XMI: EX-CONCEPT @ FP)");
  // A set that is one generation, but not of the entry asked for.
  assert.throws(() => loadPrerequisite(store, "EX-ERD", "socle"), /artefact set incomplete or inconsistent: regenerate the set \(EX-ERD: manifest: EX-CONCEPT @ [^;]+; model file: EX-CONCEPT @ /);
  assert.ok(!existsSync(join(dir, "drift")));
  // A directory is an input too when the caller says so; a generation never takes the name of an entry it references.
  assert.throws(() => publish(g, join(dir, "below"), [dir]), /is inside the input/);
  const gapAs = generate(overlay(), { name: "EX-CONCEPT", references: refs, prerequisites: [loaded] });
  assert.throws(() => publish(gapAs, join(dir, "elsewhere")), /output name EX-CONCEPT is the name of a referenced entry/);
  assert.ok(!existsSync(join(dir, "elsewhere")));
  seed();
  // A first publication that fails leaves no directory behind.
  const never = join(dir, "never");
  assert.throws(() => publish(g, never, [], { rename: () => { throw new Error("EIO injected"); } }), /no destination was replaced/);
  assert.ok(!existsSync(never));
  // Short writes are continued until every byte is written; a write of nothing is an error and nothing is published.
  seed();
  let calls = 0;
  publish(g, out, [], { write: (fd, bytes, at, length) => { calls++; return writeSync(fd, bytes, at, Math.min(length, 4096)); } });
  assert.ok(calls > 20);
  published();
  seed();
  assert.throws(() => publish(g, out, [], { write: (fd, bytes, at, length) => (at > 8000 ? 0 : writeSync(fd, bytes, at, Math.min(length, 4096))) }), /short write on .*: \d+ of \d+ bytes written; no destination was replaced in \S+$/);
  holds();
  // publish() enforces the output safety itself, whoever calls it.
  cpSync(entry("EX-CONCEPT"), join(dir, "EX-CONCEPT"), { recursive: true });
  const listing = () => readdirSync(join(dir, "EX-CONCEPT"), { recursive: true }).sort().join("|");
  const bundle = listing();
  assert.throws(() => publish(g, join(dir, "EX-CONCEPT/bundle/out")), /inside the engram entry/);
  assert.throws(() => publish(g, join(dir, "sub"), [dir]), /is inside the input/);
  symlinkSync(out, join(dir, "out-link"));
  assert.throws(() => publish(g, join(dir, "out-link")), /is a symbolic link/);
  assert.throws(() => publish(g, entry("EX-NOT-AN-ENTRY/out")), /inside the ontologies tree/);
  assert.ok(!existsSync(entry("EX-NOT-AN-ENTRY")));
  assert.throws(() => publish(g, join(out, names[0])), /is not a directory/);
  assert.equal(listing(), bundle);
  holds();
  // A destination that is an input of the generation is refused: the source file, a prerequisite artefact.
  assert.throws(() => publish(g, out, [join(out, names[1])]), /EX-CONCEPT\.model\.json is an input of this generation: not replaced, nothing was written/);
  holds();
  publish(g, out);
  published();
  writeFileSync(join(dir, "gap.json"), JSON.stringify(overlay()));
  const before = names.map((n) => readFileSync(join(out, n), "utf8"));
  let message = "";
  assert.equal(await quiet(() => { try { return main(["emit", join(dir, "gap.json"), "--reference", "EX-CONCEPT", "--name", "EX-CONCEPT", "--out", out]); } catch (e) { message = e.message; return 1; } }), 1);
  assert.match(message, /output name EX-CONCEPT is the name of a referenced entry, whose artefacts are inputs/);
  assert.deepEqual(names.map((n) => readFileSync(join(out, n), "utf8")), before);
  assert.deepEqual(readdirSync(out).sort(), all);
});
