// node --test scripts/sparx/test/model-root-refusal.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { runInMock } from "../lib/checks.mjs";
import { createEaMock } from "../lib/ea-mock.mjs";
import { fromBundle } from "../lib/from-bundle.mjs";
import { generate } from "../sparx.mjs";
import { allOk, entry } from "./helpers.mjs";

// V8c (EA 17.1, 2026-12-16): with no package selected, Repository.GetTreeSelectedPackage() returns the model root
// ("Model", ParentID 0), and a dry run said it would create there. A model root is no target: the import and the dry
// run refuse it, nothing created; the verification searches the whole repository and does not depend on it.
test("model root: the import and the dry run refuse a selected model root (ParentID 0), nothing created; a child package is a target", () => {
  const g = generate(fromBundle(entry("EX-CONCEPT")));
  allOk(g);
  const rooted = () => { const m = createEaMock({}); m.select(m.model); return m; };
  const refusal = /the selected package 'Model' \(id \d+\) is a model root \(ParentID 0\)/;

  const dryMock = rooted(), before = dryMock.snapshot();
  const dry = runInMock(g.js, { mock: dryMock, globals: { ENGRAM_SPARX_DRYRUN: true } });
  assert.match(dry.verdict, /^engram-sparx DRY-RUN: FAILED - EX-CONCEPT - 1 error\(s\), .* - nothing was created - first error: ERROR \[dry-run\] EX-CONCEPT: /);
  assert.match(dry.verdict, refusal);
  assert.equal(dryMock.snapshot(), before);

  const importMock = rooted(), beforeImport = importMock.snapshot();
  const imported = runInMock(g.js, { mock: importMock });
  assert.match(imported.verdict, /^engram-sparx RESULT: INCOMPLETE - EX-CONCEPT - 1 error\(s\), .* no root package created/);
  assert.match(imported.verdict, refusal);
  assert.match(imported.verdict, /Nothing was created/);
  assert.equal(importMock.snapshot(), beforeImport);

  // Nothing selected: refused as before by the dry run, and now by the import too (it fell back to the first model).
  const none = createEaMock({ selectPackage: false }), beforeNone = none.snapshot();
  assert.match(runInMock(g.js, { mock: none }).verdict, /^engram-sparx RESULT: INCOMPLETE .*no package selected in the Project Browser/);
  assert.equal(none.snapshot(), beforeNone);

  // A child package of the model: the dry run and the import go on; the verification works with the model root selected.
  const child = createEaMock({});
  assert.match(runInMock(g.js, { mock: child, globals: { ENGRAM_SPARX_DRYRUN: true } }).verdict, /^engram-sparx DRY-RUN: OK - EX-CONCEPT - .* under package 'Sandbox'/);
  assert.match(runInMock(g.js, { mock: child }).verdict, /^engram-sparx RESULT: OK - EX-CONCEPT - 0 error\(s\)/);
  child.select(child.model);
  assert.match(runInMock(g.js, { mock: child, globals: { ENGRAM_SPARX_VERIFY: true } }).verdict, /^engram-sparx VERIFY: OK - EX-CONCEPT - 0 error\(s\)/);
});
