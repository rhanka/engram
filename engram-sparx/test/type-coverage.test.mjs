// node --test scripts/sparx/test/type-coverage.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { runInMock } from "../lib/checks.mjs";
import { createEaMock } from "../lib/ea-mock.mjs";
import { fromViews } from "../lib/from-views.mjs";
import { generate } from "../sparx.mjs";
import { allOk } from "./helpers.mjs";

// EX-TYPES (tools/gen-fixtures.mjs): the synthetic set of the X1 runs on EA. Every ArchiMate element type and every
// relationship type of the measured contract is created, the set imports, verifies and counts in the mock.
test("type coverage: EX-TYPES creates every element and connector type of the measured EA 17.1 contract", () => {
  const contract = JSON.parse(readFileSync(new URL("../contracts/ea-17.1-fr.json", import.meta.url), "utf8"));
  const g = generate(fromViews(fileURLToPath(new URL("./fixtures/type-views/EX-TYPES/views", import.meta.url))).model);
  allOk(g);
  const created = (list) => [...new Set(list.map((x) => x.eaType))].sort();
  assert.deepEqual(created(g.plan.elements), Object.keys(contract.elements).sort());
  assert.deepEqual(created(g.plan.connectors), Object.keys(contract.connectors).sort());
  assert.equal(g.plan.diagrams.length, 3);
  const mock = createEaMock({});
  assert.match(String(runInMock(g.js, { mock }).verdict), /^engram-sparx RESULT: OK - EX-TYPES - 0 error\(s\), 0 warning\(s\)/);
  assert.match(String(runInMock(g.js, { mock, globals: { ENGRAM_SPARX_VERIFY: true } }).verdict), /^engram-sparx VERIFY: OK - EX-TYPES - 0 error\(s\)/);
});

// X1 counts the package that EA re-imports from its own export: count.js reads any package, engram tags or none.
test("count tool on a package without any engram tag (an EA re-import): the same figures, tags counted as found", () => {
  const mock = createEaMock({}), pkg = mock.selected.Packages.AddNew("reimport", "Package");
  pkg.Update();
  const a = pkg.Elements.AddNew("A", "ArchiMate3::ArchiMate_Goal"), b = pkg.Elements.AddNew("B", "ArchiMate3::ArchiMate_Driver");
  a.Update(); b.Update();
  const c = b.Connectors.AddNew("", "ArchiMate3::ArchiMate_Influence"); c.SupplierID = a.ElementID; c.Update();
  mock.select(pkg);
  const count = readFileSync(new URL("../tools/count.js", import.meta.url), "utf8");
  assert.match(String(runInMock(count, { mock }).verdict), /^engram-sparx COUNT: el=2 cx=1 dia=0 dobj=0 tags=0 ptags=0 pkg=\d+ - \d+ ms$/);
});
