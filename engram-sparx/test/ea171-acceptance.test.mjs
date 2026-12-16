// node --test scripts/sparx/test/ea171-acceptance.test.mjs
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { assertBuilderShape, builderRuntime, rehearsalBuilder, runInMock, setManifest, sha256, verify } from "../lib/checks.mjs";
import { createEaMock } from "../lib/ea-mock.mjs";
import { RELEASED_RUNTIMES, RUNTIME, TAIL, releasedText } from "../lib/emit-builder.mjs";
import { fromBundle } from "../lib/from-bundle.mjs";
import { generate, inMemoryPrerequisite, loadPrerequisite } from "../sparx.mjs";
import { rootOf } from "./helpers-2.mjs";
import { allOk, entry, overlay, pre, publish, sample, scratch } from "./helpers.mjs";

test("EA 17.1 acceptance: a Grouping stored as a Boundary is read back as right; the result is in the root package notes; no diagram is opened", () => {
  const g = generate(fromBundle(entry("EX-CONCEPT")));
  allOk(g);
  const mock = createEaMock({});
  mock.mark();
  const { verdict } = runInMock(g.js, { mock });
  assert.match(verdict, /^engram-sparx RESULT: OK - EX-CONCEPT - 0 error\(s\), 0 warning\(s\) - root package: EX-CONCEPT \(import [^)]+\) - \d+ ms$/);
  // The three groupings of EX-CONCEPT are Boundary elements in the repository, as EA 17.1 stores them.
  assert.deepEqual(mock.since("elements").filter((e) => e.$db.Stereotype === "ArchiMate_Grouping").map((e) => e.$db.Type), ["Boundary", "Boundary", "Boundary"]);
  // Nothing is opened: the console keeps the result line in view.
  assert.deepEqual(mock.opened, []);
  // The notes of the new root package: the result line, the errors (none here), a separator, then the package's own notes.
  const notes = rootOf(mock).$db.Notes;
  assert.equal(notes, verdict.replace(/ - \d+ ms$/, "") + "\r\n----\r\n" + g.plan.notes); // the notes: the line without the elapsed time
  assert.ok(mock.output.includes("engram-sparx: result written at the top of the notes of the root package"));
  // Only a Grouping may come back as a Boundary: any other type that does is not what the plan made.
  const boundary = (name) => (k, st) => (k === "elements" && st.Name === name ? { ...st, Type: "Boundary" } : st);
  const bo = runInMock(g.js, { persist: boundary("Alpha") });
  assert.match(bo.verdict, /^engram-sparx RESULT: INCOMPLETE /);
  assert.ok(bo.mock.output.some((l) => /^ERROR \[readback\] bo-alpha: is not the ArchiMate3::ArchiMate_BusinessObject of the plan: read Type 'Boundary', Stereotype 'ArchiMate_BusinessObject', FQStereotype 'ArchiMate3::ArchiMate_BusinessObject', StereotypeEx 'ArchiMate_BusinessObject', MetaType 'BusinessObject'; expected Type Class, Stereotype 'ArchiMate_BusinessObject', FQStereotype 'ArchiMate3::ArchiMate_BusinessObject', MetaType 'BusinessObject' \(measured on EA 17.1\)$/.test(l)));
  // ... and a Grouping that is neither: the message names the measured type, Boundary only.
  const grp = runInMock(g.js, { persist: (k, st) => (k === "elements" && st.Stereotype === "ArchiMate_Grouping" ? { ...st, Type: "Object" } : st) });
  assert.ok(grp.mock.output.some((l) => /^ERROR \[readback\] grp-[a-z-]+: is not the ArchiMate3::ArchiMate_Grouping of the plan: read Type 'Object', Stereotype 'ArchiMate_Grouping', .*; expected Type Boundary, Stereotype 'ArchiMate_Grouping', FQStereotype 'ArchiMate3::ArchiMate_Grouping', MetaType 'Grouping' \(measured on EA 17.1\)$/.test(l)));
});

test("result in the root package notes: ASCII, first 20 errors, then a count; a refused write is stated in the result line", () => {
  // Every element creation fails: many errors, and model text with accents in them.
  const g = generate(sample());
  allOk(g);
  const many = { ...sample(), elements: [...sample().elements] };
  for (let i = 0; i < 30; i++) many.elements.push({ id: `x${i}`, name: `élément ${i}`, type: "BusinessObject" });
  const gm = generate(many);
  allOk(gm);
  const mock = createEaMock({ failOn: (k, name) => k === "elements" && /^élément/.test(name) });
  mock.mark();
  const { verdict } = runInMock(gm.js, { mock });
  const n = Number(/^engram-sparx RESULT: INCOMPLETE - DEMO - (\d+) error\(s\), /.exec(verdict)[1]);
  assert.ok(n >= 30, verdict);
  const lines = rootOf(mock).$db.Notes.split("\r\n");
  const sep = lines.indexOf("----");
  assert.equal(sep, 22); // the result line, 20 errors, the count
  assert.equal(lines[0], verdict.replace(/ - \d+ ms$/, "").replace(/[^\x20-\x7e]/g, "?"));
  assert.match(lines[1], /^ERROR \[element\] x0: injected failure for elements \?l\?ment 0$/);
  assert.equal(lines[21], `... and ${n - 20} more error(s): see System Output > Script`);
  for (const line of lines.slice(0, sep + 1)) { assert.deepEqual(line.match(/[^\x20-\x7e]/g), null, line); assert.ok(line.length <= 400, line); }
  assert.equal(lines.slice(sep + 1).join("\r\n"), gm.plan.notes); // the package's own notes follow, untouched
  // The repository refuses the second save of the root package: stated in the result line and the output, never silent.
  // The plan's notes are then written back and read back: the model is as planned, the missing report is a warning,
  // and the final line, emitted after that step, says so.
  const restored = (run, why) => {
    assert.match(run.verdict, /^engram-sparx RESULT: OK - DEMO - 0 error\(s\), 1 warning\(s\) - root package: .* - result NOT in the root package notes - \d+ ms$/);
    assert.equal(rootOf(run.mock).$db.Notes, g.plan.notes);
    const w = run.mock.output.findIndex((l) => l.startsWith("WARN  [result-notes] root package: result not written to the notes (" + why + "); the notes of the plan were written back and read back"));
    assert.ok(w >= 0, run.mock.output.join("\n"));
    assert.equal(run.mock.output.at(-1), run.verdict); // the final line comes last, after the notes step
    assert.equal(run.mock.output.filter((l) => l.startsWith("engram-sparx RESULT")).length, 1);
  };
  const markRun = (opts) => { const mock = createEaMock(opts); mock.mark(); return runInMock(g.js, { mock }); };
  restored(markRun({ failUpdate: (k, o) => k === "packages" && /^engram-sparx RESULT/.test(o.Notes) }), "Update() returned false for root package notes (injected Update failure for packages)");
  // A repository that keeps something else ("x" instead of the report): read back, the plan's notes restored.
  restored(markRun({ persist: (k, st) => (k === "packages" && /^engram-sparx RESULT/.test(st.Notes) ? { ...st, Notes: "x" } : st) }), "not read back as written");
  // ... and when the plan's notes cannot be restored either, the model is not as planned: INCOMPLETE, never OK.
  let rootSaves = 0;
  const lost = markRun({ persist: (k, st) => (k === "packages" && st.Name.startsWith("Démo") && ++rootSaves > 1 ? { ...st, Notes: "x" } : st) });
  assert.match(lost.verdict, /^engram-sparx RESULT: INCOMPLETE - DEMO - 1 error\(s\), 0 warning\(s\) - root package: .* - delete the root package before retrying - first error: ERROR \[result-notes\] root package: .* - result NOT in the root package notes - \d+ ms$/);
  assert.ok(lost.mock.output.some((l) => /^ERROR \[result-notes\] root package: result not written to the notes \(not read back as written\) and the notes of the plan could not be restored \(not read back as written\)$/.test(l)));
  assert.equal(lost.mock.output.at(-1), lost.verdict);
  // The same when the repository refuses both saves instead of altering them.
  let reportSaves = 0;
  const stuck = markRun({ failUpdate: (k, o) => k === "packages" && o.Name.startsWith("Démo") && ++reportSaves > 1 });
  assert.match(stuck.verdict, /^engram-sparx RESULT: INCOMPLETE - DEMO - 1 error\(s\), 0 warning\(s\) .* - first error: ERROR \[result-notes\] root package: result not written to the notes \(Update\(\) returned false for root package notes \(injected Update failure for packages\)\) and the notes of the plan could not be restored \(Update\(\) returned false for root package notes, restored/);
  // No root package (a refused preflight): nothing to write, the console line alone.
  const root = generate(fromBundle(entry("EX-CONCEPT")));
  const gap = generate(overlay(), { references: [{ entry: "EX-CONCEPT", fingerprint: root.plan.fingerprint }], prerequisites: [inMemoryPrerequisite({ entry: "EX-CONCEPT", js: root.js, xmi: root.xmi })] });
  const none = runInMock(gap.js, {});
  assert.match(none.verdict, /no root package created.*PREREQUISITE MISSING/);
  assert.ok(!none.mock.output.some((l) => /notes of the root package/.test(l)));
});

test("released runtimes: none under the engram-sparx name yet; a pinned file is checked twice; a prerequisite builder whose runtime is not a known one is refused, never executed", () => {
  assert.deepEqual(RELEASED_RUNTIMES, []);
  // The two pins of a released runtime: the archived file's bytes, and the text a builder embeds.
  const file = Buffer.from(RUNTIME + "\n"), r = { id: "vx", file: "builder-runtime-vx.js", fileSha256: sha256(file), sha256: sha256(RUNTIME) };
  assert.equal(releasedText(r, file), RUNTIME);
  assert.throws(() => releasedText(r, Buffer.concat([file, Buffer.from(" \n")])), /runtime\/released\/builder-runtime-vx\.js is not the file pinned by its SHA-256/);
  const edited = Buffer.from(RUNTIME.replace("var CFG", "var CFG ") + "\n");
  assert.throws(() => releasedText({ ...r, fileSha256: sha256(edited) }, edited), /is not the text pinned by its SHA-256/);
  const root = generate(fromBundle(entry("EX-CONCEPT")));
  const dependent = generate(overlay(), { references: [{ entry: "EX-CONCEPT", fingerprint: root.plan.fingerprint }], prerequisites: [inMemoryPrerequisite({ entry: "EX-CONCEPT", js: root.js, xmi: root.xmi })] });
  const oldJs = root.js;
  // A released runtime altered by one character is no released runtime: refused, never executed.
  const altered = oldJs.replace("var CFG", "var CFG ");
  assert.notEqual(altered, oldJs);
  assert.equal(builderRuntime(altered, { released: true }), null);
  const tampered = verify(dependent.plan, dependent.js, dependent.xmi, [pre("EX-CONCEPT", altered, root.xmi)]);
  assert.ok(tampered.some((r) => /^prerequisite EX-CONCEPT: builder is /.test(r.check) && !r.ok));
  assert.ok(tampered.filter((r) => /mock run/.test(r.check)).every((r) => !r.ok && /not run/.test(r.detail)));
});
