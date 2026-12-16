// node --test scripts/sparx/test/publication-sets.test.mjs
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { setManifest, sha256, verify } from "../lib/checks.mjs";
import { fromBundle } from "../lib/from-bundle.mjs";
import { generate, inMemoryPrerequisite, loadPrerequisite, main } from "../sparx.mjs";
import { FP, FP2, allOk, entry, overlay, publication, publish, quiet } from "./helpers.mjs";

test("publication: safe destinations, temp file then rename per file, manifest last, exact report of what was replaced", () => {
  const { dir, g, names, out, all, seed, holds, published, victim, order, text, failAt, esc } = publication();
  // The last destination is a symbolic link: the first two are not replaced.
  seed();
  const xmi = join(out, names[2]);
  renameSync(xmi, join(dir, "aside"));
  symlinkSync(victim, xmi);
  assert.throws(() => publish(g, out), /EX-CONCEPT\.xmi is a symbolic link or not a regular file: not replaced, nothing was written/);
  assert.equal(readFileSync(victim, "utf8"), "keep me");
  assert.deepEqual(names.slice(0, 2).map((n) => readFileSync(join(out, n), "utf8")), ["old EX-CONCEPT.js", "old EX-CONCEPT.model.json"]);
  assert.deepEqual(readdirSync(out).sort(), all); // no temporary file left
  unlinkSync(xmi);
  // Publication is not a transaction. A rename that fails: the error says exactly which destinations this run had
  // replaced and which it had not - never "nothing was written" - and no temporary file is left. The manifest is last.
  for (const [i, failing] of order.entries()) {
    seed();
    const expected = i === 0 ? /EIO injected; no destination was replaced in \S+$/
      : new RegExp("EIO injected; publication INCOMPLETE in \\S+: already replaced by this run: " + esc(order.slice(0, i)) + "; not replaced: " + esc(order.slice(i)) + "\\. The set EX-CONCEPT\\.\\* may be inconsistent and must be regenerated: run the generation again$");
    assert.throws(() => publish(g, out, [], { rename: failAt(failing) }), (e) => expected.test(e.message) && !/nothing was (written|published)|mixed generations|is refused/.test(e.message), failing);
    assert.deepEqual(readdirSync(out).sort(), all);
    for (const [j, n] of order.entries()) assert.equal(text(n) === "old " + n, j >= i, n); // replaced before the failure, old from it on
  }
});

test("publication: a set its manifest does not describe is refused where it is consumed, and regenerating it is the repair", async () => {
  const { dir, g, names, out, all, seed, holds, published, victim, order, text, failAt, esc } = publication();
  const refusal = (detail) => new RegExp("artefact set incomplete or inconsistent: regenerate the set \\(EX-CONCEPT: " + detail + "\\)$");
  const sameState = (options) => generate(fromBundle(entry("EX-ERD")), options);
  // THE case a fingerprint cannot see: two generations of the SAME bundle state (here --erd-style entity, then table).
  // The second publication fails on the XMI: new model file and builder next to the old XMI, all four declaring the
  // same entry and the same fingerprint. The manifest - still the first one - no longer describes the files: refused.
  const mlde = join(dir, "mlde");
  const [first, second] = [sameState({}), sameState({ erdStyle: "table" })];
  allOk(first); allOk(second);
  assert.equal(first.plan.fingerprint, second.plan.fingerprint);
  assert.ok(first.js !== second.js && first.xmi !== second.xmi);
  publish(first, mlde);
  const loadedFirst = loadPrerequisite(mlde, "EX-ERD");
  assert.deepEqual(loadedFirst.set.files, { "EX-ERD.model.json": sha256(readFileSync(join(mlde, "EX-ERD.model.json"))), "EX-ERD.js": sha256(first.js), "EX-ERD.xmi": sha256(first.xmi) });
  assert.equal(loadedFirst.files.length, 4); // the manifest is a protected input too
  const cutAt = (name) => (from, to) => { if (to === join(mlde, name)) throw new Error("EIO injected"); renameSync(from, to); };
  const refusedMlde = (detail) => new RegExp("artefact set incomplete or inconsistent: regenerate the set \\(EX-ERD: " + detail + "\\)$");
  assert.throws(() => publish(second, mlde, [], { rename: cutAt("EX-ERD.xmi") }), /already replaced by this run: EX-ERD\.model\.json, EX-ERD\.js; not replaced: EX-ERD\.xmi, EX-ERD\.set\.json\. The set EX-ERD\.\* may be inconsistent and must be regenerated/);
  assert.deepEqual([readFileSync(join(mlde, "EX-ERD.js"), "utf8"), readFileSync(join(mlde, "EX-ERD.xmi"), "utf8")], [second.js, first.xmi]);
  assert.throws(() => loadPrerequisite(mlde, "EX-ERD"), refusedMlde("EX-ERD\\.js is not the file its manifest describes \\(another generation, or an altered file\\)")); // the model file is the same in both
  // Stopped one rename later: the three files are the new generation, the manifest is still the old one. Refused too.
  publish(first, mlde);
  assert.throws(() => publish(second, mlde, [], { rename: cutAt("EX-ERD.set.json") }), /not replaced: EX-ERD\.set\.json\. The set EX-ERD\.\* may be inconsistent and must be regenerated/);
  assert.throws(() => loadPrerequisite(mlde, "EX-ERD"), refusedMlde(".* is not the file its manifest describes .*"));
  // Each file alone, of the other generation, is caught - the XMI and the builder as well as the model file.
  publish(first, mlde);
  writeFileSync(join(mlde, "EX-ERD.xmi"), second.xmi);
  assert.throws(() => loadPrerequisite(mlde, "EX-ERD"), refusedMlde("EX-ERD\\.xmi is not the file its manifest describes .*"));
  publish(first, mlde);
  writeFileSync(join(mlde, "EX-ERD.js"), second.js);
  assert.throws(() => loadPrerequisite(mlde, "EX-ERD"), refusedMlde("EX-ERD\\.js is not the file its manifest describes .*"));
  // The same through verify(), for a caller that builds its own prerequisite object: a manifest is required, and it
  // must describe the texts at hand.
  const used = generate(fromBundle(entry("EX-CONCEPT")));
  const withSet = (set) => verify(used.plan, used.js, used.xmi, [{ entry: "EX-CONCEPT", js: used.js, xmi: used.xmi, set }]).filter((r) => !r.ok && !/mock run|artefacts supplied/.test(r.check)).map((r) => r.detail);
  const good = setManifest("EX-CONCEPT", "EX-CONCEPT", used.plan.fingerprint, { js: used.js, xmi: used.xmi });
  assert.deepEqual(withSet(good), []);
  assert.deepEqual(withSet(undefined), ["artefact set incomplete or inconsistent: regenerate the set (EX-CONCEPT: no set manifest)"]);
  assert.deepEqual(withSet({ ...good, files: { ...good.files, "EX-CONCEPT.xmi": sha256("another generation") } }), ["artefact set incomplete or inconsistent: regenerate the set (EX-CONCEPT: EX-CONCEPT.xmi is not the file its manifest describes (another generation, or an altered file))"]);
  assert.deepEqual(withSet({ ...good, files: { "EX-CONCEPT.js": good.files["EX-CONCEPT.js"] } }), ["artefact set incomplete or inconsistent: regenerate the set (EX-CONCEPT: the manifest lists [EX-CONCEPT.js], exactly [EX-CONCEPT.js, EX-CONCEPT.xmi] expected)"]);
  // File names are matched exactly: a manifest that gives the right hashes under other names describes another set.
  assert.deepEqual(withSet({ ...good, files: { "autre.js": good.files["EX-CONCEPT.js"], "EX-CONCEPT.xmi": good.files["EX-CONCEPT.xmi"] } }), ["artefact set incomplete or inconsistent: regenerate the set (EX-CONCEPT: the manifest lists [autre.js, EX-CONCEPT.xmi], exactly [EX-CONCEPT.js, EX-CONCEPT.xmi] expected)"]);
  assert.deepEqual(withSet({ ...good, files: { ...good.files, "x.EX-CONCEPT.js": good.files["EX-CONCEPT.js"] } }).length, 1);
  assert.match(withSet({ ...good, fingerprint: FP2 })[0], /regenerate the set \(EX-CONCEPT: manifest: EX-CONCEPT @ sha256:b{64}; builder: EX-CONCEPT @ /);
  assert.match(withSet({ ...good, entry: "EX-ELSE" })[0], /regenerate the set \(EX-CONCEPT: manifest: EX-ELSE @ /);
  // In memory the hashes of the two texts given are bound to the prerequisite, which generate() takes as it is.
  const bound = inMemoryPrerequisite({ entry: "EX-CONCEPT", js: used.js, xmi: used.xmi });
  assert.deepEqual(bound.set, good);
  assert.ok(Object.isFrozen(bound.set) && Object.isFrozen(bound.set.files));
  assert.throws(() => generate(overlay(), { prerequisites: [{ ...bound }] }), /a prerequisite must come from/);
  // Two bundle states: refused as well, with what each artefact declares (a new .js next to an old .xmi).
  const state = (fp) => generate({ ...fromBundle(entry("EX-CONCEPT")), root: { ...fromBundle(entry("EX-CONCEPT")).root, fingerprint: fp } });
  const [older, newer] = [state(FP), state(FP2)];
  allOk(older); allOk(newer);
  rmSync(out, { recursive: true, force: true });
  publish(older, out);
  assert.equal(loadPrerequisite(out, "EX-CONCEPT").fingerprint, FP);
  assert.throws(() => publish(newer, out, [], { rename: failAt(order[2]) }), /already replaced by this run: EX-CONCEPT\.model\.json, EX-CONCEPT\.js; not replaced: EX-CONCEPT\.xmi, EX-CONCEPT\.set\.json/);
  assert.deepEqual([text(order[1]), text(order[2])], [newer.js, older.xmi]);
  const stale = refusal("EX-CONCEPT\\.model\\.json is not the file its manifest describes .*");
  assert.throws(() => loadPrerequisite(out, "EX-CONCEPT"), stale);
  assert.throws(() => inMemoryPrerequisite({ entry: "EX-CONCEPT", js: newer.js, xmi: older.xmi }), refusal("manifest: EX-CONCEPT @ sha256:b{64}; builder: EX-CONCEPT @ sha256:b{64}; XMI: EX-CONCEPT @ sha256:a{64}"));
  let cli = "";
  writeFileSync(join(dir, "gap-mixed.json"), JSON.stringify(overlay()));
  assert.equal(await quiet(() => { try { return main(["emit", join(dir, "gap-mixed.json"), "--reference", "EX-CONCEPT", "--out", out]); } catch (e) { cli = e.message; return 1; } }), 1);
  assert.match(cli, stale);
  assert.deepEqual(readdirSync(out).sort(), all); // the dependent model was not generated
  // A manifest that describes the files, but files that do not agree on what they are (a hand-made set).
  const describe = () => writeFileSync(join(out, "EX-CONCEPT.set.json"), JSON.stringify(setManifest("EX-CONCEPT", "EX-CONCEPT", FP2, { "model.json": readFileSync(join(out, order[0])), js: readFileSync(join(out, order[1])), xmi: readFileSync(join(out, order[2])) })));
  describe();
  assert.throws(() => loadPrerequisite(out, "EX-CONCEPT"), refusal("manifest: EX-CONCEPT @ sha256:b{64}; model file: EX-CONCEPT @ sha256:b{64}; builder: EX-CONCEPT @ sha256:b{64}; XMI: EX-CONCEPT @ sha256:a{64}"));
  writeFileSync(join(out, order[1]), "var x = 1;\n"); describe();
  assert.throws(() => loadPrerequisite(out, "EX-CONCEPT"), refusal("manifest: .*; model file: .*; builder: unreadable \\(the builder is not head \\+ PLAN literal \\+ fixed runtime\\); XMI: .*"));
  writeFileSync(join(out, order[0]), "{ not json"); describe();
  assert.throws(() => loadPrerequisite(out, "EX-CONCEPT"), refusal("manifest: .*; model file: unreadable \\(.*\\); builder: .*"));
  // A missing manifest, a manifest that is not one, a missing artefact.
  writeFileSync(join(out, "EX-CONCEPT.set.json"), "{}");
  assert.throws(() => loadPrerequisite(out, "EX-CONCEPT"), refusal("no set manifest"));
  writeFileSync(join(out, "EX-CONCEPT.set.json"), "not json");
  assert.throws(() => loadPrerequisite(out, "EX-CONCEPT"), refusal("the set manifest cannot be read \\(.*\\)"));
  unlinkSync(join(out, "EX-CONCEPT.set.json"));
  assert.throws(() => loadPrerequisite(out, "EX-CONCEPT"), refusal("no set manifest \\S+EX-CONCEPT\\.set\\.json"));
  unlinkSync(join(out, order[2]));
  assert.throws(() => loadPrerequisite(out, "EX-CONCEPT"), refusal("\\S+EX-CONCEPT\\.xmi not found"));
  // Regenerating the set is the repair.
  publish(newer, out);
  assert.equal(loadPrerequisite(out, "EX-CONCEPT").fingerprint, FP2);
  // A stale manifest that cannot be replaced stops the publication before anything is written.
  seed();
  unlinkSync(join(out, "EX-CONCEPT.set.json"));
  mkdirSync(join(out, "EX-CONCEPT.set.json"));
  assert.throws(() => publish(g, out), /EX-CONCEPT\.set\.json is a symbolic link or not a regular file: not replaced, nothing was written/);
  for (const n of names) assert.equal(text(n), "old " + n);
  rmSync(join(out, "EX-CONCEPT.set.json"), { recursive: true });
  symlinkSync(victim, join(out, "EX-CONCEPT.set.json"));
  assert.throws(() => publish(g, out), /EX-CONCEPT\.set\.json is a symbolic link or not a regular file: not replaced, nothing was written/);
  assert.equal(readFileSync(victim, "utf8"), "keep me");
  unlinkSync(join(out, "EX-CONCEPT.set.json"));
});
