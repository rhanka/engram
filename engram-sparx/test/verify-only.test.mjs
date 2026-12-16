// node --test scripts/sparx/test/verify-only.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { populate, runInMock } from "../lib/checks.mjs";
import { createEaMock } from "../lib/ea-mock.mjs";
import { RELEASED_RUNTIMES, RUNTIME, TAIL } from "../lib/emit-builder.mjs";
import { fromBundle } from "../lib/from-bundle.mjs";
import { generate, inMemoryPrerequisite } from "../sparx.mjs";
import { rootOf } from "./helpers-2.mjs";
import { allOk, entry, overlay, sample } from "./helpers.mjs";

test("verify-only mode: the read-back of the one existing import, nothing changed, an edited one does not", () => {
  const verifyOnly = (js, mock) => {
    const before = mock.snapshot(), saved = mock.counts(), opened = mock.opened.length;
    const r = runInMock(js, { mock, globals: { ENGRAM_SPARX_VERIFY: true } });
    assert.equal(mock.snapshot(), before, "verify-only changed the repository");
    assert.deepEqual(mock.counts(), saved);
    assert.equal(mock.unsavedCount(), 0);
    assert.equal(r.context.ENGRAM_SPARX_VERIFY, false); // reset: the next line imports
    assert.equal(mock.opened.length, opened);
    return r;
  };
  const okLine = (entry) => new RegExp(`^engram-sparx VERIFY: OK - ${entry} - 0 error\\(s\\), 0 warning\\(s\\) - root package: .+ \\(import [^)]+\\) - nothing was changed - \\d+ ms$`);
  const root = generate(fromBundle(entry("EX-CONCEPT")));
  allOk(root);
  // Nothing imported yet: it says so, and creates nothing.
  const empty = createEaMock({});
  populate(empty);
  assert.match(verifyOnly(root.js, empty).verdict, /^engram-sparx VERIFY: FAILED - EX-CONCEPT - 1 error\(s\), 0 warning\(s\) - nothing was changed - first error: ERROR \[verify\] EX-CONCEPT: MISSING: no import of EX-CONCEPT with fingerprint sha256:[0-9a-f]{64} /);
  // An import made by this builder verifies, its result in the root package notes included.
  const mock = createEaMock({});
  populate(mock);
  assert.match(runInMock(root.js, { mock }).verdict, /^engram-sparx RESULT: OK /);
  assert.match(verifyOnly(root.js, mock).verdict, okLine("EX-CONCEPT"));
  // A run without the flag imports again (a second import: the next verification is ambiguous).
  assert.match(runInMock(root.js, { mock }).verdict, /^engram-sparx RESULT: OK /);
  assert.match(verifyOnly(root.js, mock).verdict, /^engram-sparx VERIFY: FAILED - .* AMBIGUOUS: 2 import of EX-CONCEPT/);
  // The v3 sequence (lot transfer-v3, measured on EA 17.1): the current runtime with the browser refresh put back
  // where v3 called it - right after the read-back - or, earlier, right after the provenance of the root is created.
  // The console closes there; the operator opens it again and runs the verify-only line on what the run left.
  const RT = js => js.slice(0, js.length - (RUNTIME + TAIL).length);
  const closingAfter = (anchor) => {
    assert.equal(RUNTIME.split(anchor).length, 2, anchor);
    return RT(root.js) + RUNTIME.replace(anchor, anchor + "\n  try { Repository.RefreshModelView(parent.PackageID); } catch (e18) { warn(\"refresh\", \"browser\", e18); }") + TAIL;
  };
  const interrupted = (anchor) => {
    const m = createEaMock({});
    populate(m);
    m.mark();
    const run = runInMock(closingAfter(anchor), { mock: m });
    assert.deepEqual([run.closed, run.verdict], ["RefreshModelView", undefined]);
    assert.ok(!m.output.some((l) => /^engram-sparx RESULT/.test(l)));
    const made = rootOf(m);
    assert.equal(made.$db.Notes, root.plan.notes); // no result in the notes, as measured
    m.reopen();
    return m;
  };
  // ... right after the read-back: the content is complete; the verification passes, nothing changed.
  const afterReadBack = interrupted("  readBack(root.PackageID, pkgById, elIdById, conIdById, dgIdById, hiddenById, false);");
  assert.deepEqual([afterReadBack.counts().elements, afterReadBack.counts().connectors, afterReadBack.counts().diagrams], [12, 17, 1]);
  assert.match(verifyOnly(root.js, afterReadBack).verdict, okLine("EX-CONCEPT"));
  // ... right after the provenance: a root carrying its two provenance tagged values and nothing else; the
  // verification fails (content missing), nothing changed.
  const afterProvenance = interrupted('  try { checkRootTags(root.PackageID); } catch (eR) { throw new Error(text(eR) + "; content not created"); }');
  assert.deepEqual([afterProvenance.counts().packageTags, afterProvenance.counts().elements, afterProvenance.counts().connectors, afterProvenance.counts().diagrams], [2, 0, 0, 0]);
  const failedRun = verifyOnly(root.js, afterProvenance);
  assert.match(failedRun.verdict, /^engram-sparx VERIFY: FAILED - EX-CONCEPT - \d+ error\(s\), 0 warning\(s\) - root package: EX-CONCEPT \(import [^)]+\) - nothing was changed - first error: ERROR \[verify\] /);
  assert.ok(failedRun.mock.output.some((l) => /^ERROR \[verify\] bo-alpha: element with engram_id bo-alpha found 0 time\(s\) in the import, expected once with one engram_id$/.test(l)));
  // What counts cannot see, the read-back does: an edited stereotype, a reversed connector, edited notes, an extra element.
  const edited = (edit, pattern) => {
    const m = createEaMock({});
    populate(m);
    runInMock(root.js, { mock: m });
    m.mark();
    edit(m);
    const { verdict, mock: after } = verifyOnly(root.js, m);
    assert.match(verdict, /^engram-sparx VERIFY: FAILED - EX-CONCEPT - /, String(pattern));
    assert.ok(after.output.some((l) => pattern.test(l)), String(pattern) + "\n" + after.output.filter((l) => /ERROR/.test(l)).join("\n"));
  };
  const el = (m, name) => m.saved.elements.find((e) => !e.$deleted && e.$db.Name === name && e.$package.$db.Name.startsWith("EX-CONCEPT"));
  edited((m) => { el(m, "Alpha").$db.Stereotype = "ArchiMate_DataObject"; }, /^ERROR \[readback\] bo-alpha: is not the ArchiMate3::ArchiMate_BusinessObject of the plan: read Type 'Class', Stereotype 'ArchiMate_DataObject', .*; expected Type Class, Stereotype 'ArchiMate_BusinessObject', FQStereotype 'ArchiMate3::ArchiMate_BusinessObject', MetaType 'BusinessObject' \(measured on EA 17.1\)$/);
  edited((m) => { el(m, "Alpha").$db.Notes = "edited"; }, /^ERROR \[readback\] bo-alpha: notes not persisted$/);
  edited((m) => { const c = m.saved.connectors.find((x) => x.TaggedValues.all[0].$db.Value === "r-alpha-bravo" && x.$db.ClientID === el(m, "Alpha").ElementID); const s = c.$db.ClientID; c.$db.ClientID = c.$db.SupplierID; c.$db.SupplierID = s; }, /^ERROR \[verify\] r-alpha-bravo: connector found 0 time\(s\) from bo-alpha to bo-bravo, expected once$/);
  edited((m) => { const pkg = el(m, "Alpha").$package; const x = pkg.Elements.AddNew("ajout", "Class"); x.Update(); }, /^ERROR \[readback\] repository: the new root holds 1 packages, 13 elements, 1 diagrams$/);
  // A dependent model, its referenced elements and connectors found as the import finds them; note links by their ends.
  const gap = generate(overlay(), { references: [{ entry: "EX-CONCEPT", fingerprint: root.plan.fingerprint }], prerequisites: [inMemoryPrerequisite({ entry: "EX-CONCEPT", js: root.js, xmi: root.xmi })] });
  allOk(gap);
  const both = createEaMock({});
  populate(both);
  runInMock(root.js, { mock: both });
  assert.match(runInMock(gap.js, { mock: both }).verdict, /^engram-sparx RESULT: OK /);
  assert.match(verifyOnly(gap.js, both).verdict, okLine("EX-GAP"));
  // Packages, attributes, note links and the IE notation of the generic model.
  const g = generate(sample());
  const gm = createEaMock({});
  runInMock(g.js, { mock: gm });
  assert.match(verifyOnly(g.js, gm).verdict, okLine("DEMO"));
  gm.saved.attributes.find((a) => a.$db.Name === "libre").$db.Type = "int";
  assert.match(verifyOnly(g.js, gm).verdict, /^engram-sparx VERIFY: FAILED - DEMO - 1 error\(s\), .* - first error: ERROR \[readback\] en\.libre: type not persisted - \d+ ms$/);
  // N7. Only undefined or false imports; true or a list of paths verifies; any other value, or one that cannot be read,
  // is a malformed request: VERIFY FAILED, the repository untouched (an empty one, so an import would show), the flag kept.
  const throwing = new Proxy(["C:\\sets\\x.js"], { get: (t, k) => { if (k === "0") throw new Error("unreadable"); return t[k]; } });
  for (const [flag, why] of [["yes", /neither true, false nor a list/], [1, /neither true, false nor a list/], [{}, /neither true, false nor a list/], [null, /neither true, false nor a list/],
    [[], /neither true, false nor a list/], [[1], /item 0 is not a builder file path/], [[""], /item 0 is not a builder file path/], [{ length: 1.5 }, /neither true, false nor a list/],
    [{ length: 1, 0: "C:\\sets\\x.js", 1: 2 }, null], [throwing, /unreadable/]]) {
    const blank = createEaMock({});
    populate(blank);
    const before = blank.snapshot(), saved = blank.counts(), opened = blank.opened.length;
    const r = runInMock(root.js, { mock: blank, globals: { ENGRAM_SPARX_VERIFY: flag } });
    assert.equal(blank.snapshot(), before, "a malformed request changed the repository: " + String(why));
    assert.deepEqual(blank.counts(), saved);
    assert.equal(blank.unsavedCount(), 0);
    assert.equal(blank.opened.length, opened);
    if (why) {
      assert.match(r.verdict, /^engram-sparx VERIFY: FAILED - EX-CONCEPT - 1 error\(s\), 0 warning\(s\) - nothing was changed - first error: ERROR \[verify\] malformed request: /);
      assert.match(r.verdict, why);
      assert.equal(r.context.ENGRAM_SPARX_VERIFY, flag); // kept: a repeated line fails again, never imports
    } else {
      // An array-like of paths is a list: verified (no import here, so MISSING), not malformed.
      assert.match(r.verdict, /^engram-sparx VERIFY: FAILED - EX-CONCEPT - 1 error\(s\), .* MISSING: no import of EX-CONCEPT /);
    }
  }
  // Undefined and false import.
  for (const flag of [undefined, false]) {
    const fresh = createEaMock({});
    populate(fresh);
    assert.match(runInMock(root.js, { mock: fresh, globals: flag === undefined ? {} : { ENGRAM_SPARX_VERIFY: flag } }).verdict, /^engram-sparx RESULT: OK /);
  }
});
