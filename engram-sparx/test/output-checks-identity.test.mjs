// node --test scripts/sparx/test/output-checks-identity.test.mjs
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { parseEs, runInMock, verify, xmlStats } from "../lib/checks.mjs";
import { fromBundle } from "../lib/from-bundle.mjs";
import { normalize } from "../lib/model.mjs";
import { buildPlan, guid } from "../lib/plan.mjs";
import { assertSafeOutput, generate, main } from "../sparx.mjs";
import { FP, FP2, allOk, count, entry, overlay, pair, pre, publish, quiet, sample, scratch } from "./helpers.mjs";

test("output: nothing inside a bundle, no symbolic link followed, nothing written when a check fails", async () => {
  const dir = scratch();
  cpSync(entry("EX-CONCEPT"), join(dir, "EX-CONCEPT"), { recursive: true });
  const listing = () => readdirSync(join(dir, "EX-CONCEPT"), { recursive: true }).sort().join("|");
  const before = listing();
  for (const out of [join(dir, "EX-CONCEPT"), join(dir, "EX-CONCEPT/bundle"), join(dir, "EX-CONCEPT/bundle/registries/new")]) {
    assert.throws(() => assertSafeOutput(out, [join(dir, "EX-CONCEPT")]), /inside the engram entry/);
    assert.equal(await quiet(() => { try { return main(["bundle", join(dir, "EX-CONCEPT"), "--out", out]); } catch { return 1; } }), 1);
  }
  assert.equal(listing(), before);
  // A real run writes the three files; a second run replaces them.
  const out = join(dir, "out");
  assert.equal(await quiet(() => main(["bundle", join(dir, "EX-CONCEPT"), "--out", out])), 0);
  assert.deepEqual(readdirSync(out).sort(), ["EX-CONCEPT.js", "EX-CONCEPT.model.json", "EX-CONCEPT.set.json", "EX-CONCEPT.xmi"]);
  assert.equal(await quiet(() => main(["bundle", join(dir, "EX-CONCEPT"), "--out", out])), 0);
  // A destination that is a symbolic link is refused and its target is left alone.
  const victim = join(dir, "victim.txt");
  writeFileSync(victim, "keep me");
  const linked = join(dir, "linked");
  mkdirSync(linked);
  symlinkSync(victim, join(linked, "EX-CONCEPT.js"));
  const g = generate(fromBundle(join(dir, "EX-CONCEPT")));
  assert.throws(() => publish(g, linked), /symbolic link or not a regular file/);
  assert.equal(readFileSync(victim, "utf8"), "keep me");
  assert.deepEqual(readdirSync(linked), ["EX-CONCEPT.js"]); // the model and the XMI were not written either
  symlinkSync(out, join(dir, "out-link"));
  assert.throws(() => assertSafeOutput(join(dir, "out-link"), []), /is a symbolic link/);
  // A failed check: no file at all.
  const failed = generate(overlay(), { references: [{ entry: "EX-CONCEPT", fingerprint: g.plan.fingerprint }] }); // its prerequisite is not supplied
  const none = join(dir, "none");
  assert.throws(() => publish(failed, none), /verification failed \(prerequisite artefacts supplied for every referenced entry; .*\): nothing was written/);
  assert.ok(!existsSync(none));
  // A reference without its generated artefacts stops before anything is written.
  writeFileSync(join(dir, "gap.json"), JSON.stringify(overlay()));
  const lone = join(dir, "lone");
  assert.equal(await quiet(() => { try { return main(["emit", join(dir, "gap.json"), "--reference", "EX-CONCEPT", "--out", lone]); } catch { return 1; } }), 1);
  assert.ok(!existsSync(lone));
  // With them, the fingerprint the model is built against comes from the generated EX-CONCEPT model.
  assert.equal(await quiet(() => main(["emit", join(dir, "gap.json"), "--reference", "EX-CONCEPT", "--out", out])), 0);
  assert.deepEqual(JSON.parse(readFileSync(join(out, "EX-GAP.model.json"), "utf8")).root.references, [{ entry: "EX-CONCEPT", fingerprint: g.plan.fingerprint }]);
});

test("the checks themselves catch what they are for", () => {
  assert.throws(() => parseEs("var a = () => 1;", 5));
  assert.throws(() => parseEs("var a = { class: 1 };", 3));
  assert.throws(() => xmlStats("<a><b></a>"));
  const g = generate(fromBundle(entry("EX-CONCEPT")));
  const accented = verify(g.plan, g.js.replace("engram-sparx builder", "engram-sparx bâtisseur"), g.xmi);
  assert.ok(accented.some((r) => r.check === "js ascii-only" && !r.ok));
  assert.ok(accented.filter((r) => /mock run/.test(r.check)).every((r) => !r.ok));
});

// ---- Review of 5cd74cc ----

test("prerequisite builders pass the same static checks before any builder runs; a modified one is never executed", () => {
  const { own, g } = pair();
  // Node's vm is not a security boundary: this line reaches the host process from inside the sandbox.
  const escape = 'Repository.GetLastError.constructor("return process")().env.ENGRAM_SPARX_TEST_RAN = "1";';
  const modified = [
    own.js.replace("var CFG = {", escape + " var CFG = {"), // altered runtime
    own.js.replace('"name": ', '"name": (function () { ' + escape + ' return ""; })() + '), // code in the literal
    own.js + escape + "\n",
    own.js.replace("engram-sparx builder", "engram-sparx bâtisseur"),
  ];
  for (const js of modified) {
    assert.notEqual(js, own.js);
    delete process.env.ENGRAM_SPARX_TEST_RAN;
    const results = verify(g.plan, g.js, g.xmi, [pre("EX-CONCEPT", js, own.xmi)]);
    assert.ok(results.some((r) => /^prerequisite EX-CONCEPT: builder is /.test(r.check) && !r.ok));
    const runs = results.filter((r) => /mock run/.test(r.check));
    assert.ok(runs.length >= 4 && runs.every((r) => !r.ok && /not run: the static checks failed, no builder is executed/.test(r.detail)));
    assert.equal(process.env.ENGRAM_SPARX_TEST_RAN, undefined);
  }
  // The probe is real: executed directly, the first modified builder does reach the host.
  runInMock(modified[0], {});
  assert.equal(process.env.ENGRAM_SPARX_TEST_RAN, "1");
  delete process.env.ENGRAM_SPARX_TEST_RAN;
  // A well-formed builder of another bundle state, or of another entry, is not the prerequisite either.
  const other = verify(g.plan, g.js, g.xmi, [pre("EX-CONCEPT", own.js.split(own.plan.fingerprint).join(FP2), own.xmi)]);
  assert.ok(other.some((r) => /^prerequisite EX-CONCEPT: builder is /.test(r.check) && !r.ok && /artefact set incomplete or inconsistent: regenerate the set \(EX-CONCEPT: manifest: EX-CONCEPT @ sha256:b{64}; builder: EX-CONCEPT @ sha256:b{64}; XMI: EX-CONCEPT @ sha256:[0-9a-f]{64}\)$/.test(r.detail)));
  const elsewhen = verify(g.plan, g.js, g.xmi, [pre("EX-CONCEPT", own.js.split(own.plan.fingerprint).join(FP2), own.xmi.split(own.plan.fingerprint).join(FP2))]); // one generation, not the expected one
  assert.ok(elsewhen.some((r) => /^prerequisite EX-CONCEPT: builder is /.test(r.check) && !r.ok && /^fingerprint: got sha256:b{64}, expected /.test(r.detail)));
  const mlde = generate(fromBundle(entry("EX-ERD")));
  const swapped = verify(g.plan, g.js, g.xmi, [pre("EX-CONCEPT", mlde.js, own.xmi)]);
  assert.ok(swapped.some((r) => /^prerequisite EX-CONCEPT: builder is /.test(r.check) && !r.ok && /artefact set incomplete or inconsistent: regenerate the set \(EX-CONCEPT: manifest: EX-CONCEPT @ [^;]+; builder: EX-ERD @ /.test(r.detail)));
  // Only the entries the model references are accepted: an extra set would be executed without an expected fingerprint.
  const extra = verify(g.plan, g.js, g.xmi, [pre("EX-CONCEPT", own.js, own.xmi), pre("EX-ERD", mlde.js, mlde.xmi)]);
  assert.deepEqual(extra.filter((r) => !r.ok && !/mock run/.test(r.check)).map((r) => r.detail), ["artefacts supplied for EX-ERD, of which this model references nothing: remove the reference"]);
  assert.ok(extra.filter((r) => /mock run/.test(r.check)).every((r) => !r.ok && /not run/.test(r.detail)));
});

test("canonical identity: one { entry, id } gives the GUID and the persisted engram_id; bare in the owner's import", () => {
  const withTag = (value, at = 2) => { const m = sample(); m.elements[at].tags = { ...m.elements[at].tags, engram_id: value }; return m; };
  const bo = (g) => g.plan.elements.find((e) => e.id === "bo");
  // A bare engram_id is the identity: the GUID follows it, not the model id.
  const bare = generate(withTag("objet"));
  allOk(bare);
  assert.equal(bo(bare).guid, guid("DEMO", "element", "objet"));
  assert.deepEqual(bo(bare).tags, [["engram_id", "objet"]]);
  // A locally owned element written "<entry>/<id>" is the same object, persisted bare.
  const qualified = generate(withTag("DEMO/objet"));
  assert.equal(bo(qualified).guid, bo(bare).guid);
  assert.deepEqual(bo(qualified).tags, [["engram_id", "objet"]]);
  const { mock } = runInMock(qualified.js, {});
  assert.ok(mock.saved.tags.every((t) => !t.$db.Value.includes("/")));
  assert.equal(count(mock.saved.tags, (t) => t.$db.Value === "objet"), 1);
  // Two model ids with the same engram_id are one identity: refused, bare or qualified.
  const twice = withTag("same"); twice.elements[3].tags = { engram_id: "same" };
  assert.throws(() => generate(twice), /GUID collision: element bo2 \(DEMO\/same\) and element bo \(DEMO\/same\)/);
  const mixed = withTag("same"); mixed.elements[3].tags = { engram_id: "DEMO/same" };
  assert.throws(() => generate(mixed), /GUID collision/);
  const shadow = withTag("bo2"); // the engram_id of one is the model id of another
  assert.throws(() => generate(shadow), /GUID collision/);
  // Empty or ambiguous parts.
  for (const value of ["DEMO/", "/bo", "A/b/c"]) assert.throws(() => generate(withTag(value)), /is not "<id>" or "<entry>\/<id>" with non-empty parts/, value);
  // A tagged value holds 255 characters: a longer engram_id is refused at generation, nothing goes to a memo.
  assert.throws(() => generate(withTag("x".repeat(256))), /engram_id is 256 characters long, a tagged value holds 255/);
  allOk(generate(withTag("x".repeat(255))));
  // A referenced object is looked up by its bare id: a 255-character id of another entry is valid there, although
  // "<owner>/<id>" would not fit; created on behalf of that entry it would have to be written qualified, and is refused.
  const long = "y".repeat(255);
  const far = { format: "engram-sparx-model/1", root: { name: "Vue", entry: "E2", fingerprint: FP2 }, elements: [{ id: "a", name: "a", type: "Entity", tags: { engram_id: "E1/" + long } }, { id: "c", name: "c", type: "Entity" }], connectors: [{ id: "r", type: "Relationship", source: "c", target: "a", sourceCard: "1", targetCard: "1" }], diagrams: [] };
  const viaRef = buildPlan(normalize(far).model, { references: [{ entry: "E1", fingerprint: FP }] });
  assert.deepEqual(viaRef.elements[0].key, long);
  assert.throws(() => buildPlan(normalize(far).model), /element a: engram_id is 258 characters long/);
  // In another entry's import: bare for what the importing entry owns, "<owner>/<id>" for what it creates for another entry.
  const { g } = pair();
  const tagOf = (id) => g.plan.elements.find((e) => e.id === id).tags[0][1];
  assert.deepEqual([tagOf("do-person"), tagOf("note-gap-01"), tagOf("it-person")], ["do-person", "gap-01", "EX-B/it-person"]);
  assert.deepEqual(g.plan.connectors.find((c) => c.id === "real-1").tags, [["engram_id", "real-1"]]);
  // Attribute GUID: the tuple [entry, "attribute", element id, attribute name].
  const en = generate(sample()).plan.elements.find((e) => e.id === "en");
  assert.equal(en.attrs[0].guid, guid("DEMO", "attribute", "en", "id"));
});
