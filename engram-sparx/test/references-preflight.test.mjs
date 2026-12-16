// node --test scripts/sparx/test/references-preflight.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { populate, runInMock } from "../lib/checks.mjs";
import { createEaMock } from "../lib/ea-mock.mjs";
import { fromBundle } from "../lib/from-bundle.mjs";
import { generate } from "../sparx.mjs";
import { FP2, allOk, count, entry, overlay, pair, refusedBy } from "./helpers.mjs";

test("referenced entry: found under its own root only, once, never duplicated; rollback leaves no trace", () => {
  const { own, g } = pair();
  const mock = createEaMock({});
  const decoy = populate(mock); // an "Alpha" tagged engram_id bo-alpha, outside any import root
  assert.match(runInMock(own.js, { mock }).verdict, /RESULT: OK/);
  const alpha = mock.saved.elements.find((e) => e.Name === "Alpha" && e.$createdAs.includes("BusinessObject"));
  const before = new Set(Object.values(mock.saved).flat()), grows = (o, k) => o === mock.selected && k === "Packages";
  const state = mock.snapshot((o) => before.has(o), grows);
  mock.mark();
  const { verdict } = runInMock(g.js, { mock });
  assert.match(verdict, /^engram-sparx RESULT: OK - EX-GAP /);
  assert.ok(mock.output.some((l) => new RegExp(`${own.model.elements.length} element\\(s\\) and ${own.model.connectors.length} connector\\(s\\) referenced, not re-created`).test(l)));
  assert.equal(mock.counts().elements, 3);
  assert.equal(count(mock.saved.elements, (e) => e.Name === "Alpha" && e.$createdAs.includes("BusinessObject")), 1);
  const real = mock.saved.connectors.find((c) => c.$createdAs === "ArchiMate3::ArchiMate_Realization");
  assert.equal(real.SupplierID, alpha.ElementID); // the new link lands on the EX-CONCEPT Alpha, not on the decoy
  assert.notEqual(real.SupplierID, decoy.Elements.all[0].ElementID);
  assert.equal(count(mock.since("diagramObjects"), (o) => o.ElementID === alpha.ElementID), 2);
  assert.equal(mock.snapshot((o) => before.has(o), grows), state); // nothing that existed was changed
  // R-B: every connector the overlay created has an end in the overlay package; deleting it removes them all.
  const created = mock.since("connectors");
  assert.equal(created.length, 2);
  const mine = new Set(mock.since("elements").map((e) => e.ElementID));
  for (const c of created) assert.ok(mine.has(c.ClientID) || mine.has(c.SupplierID));
  mock.deletePackage(mock.since("packages")[0]);
  assert.equal(count(created, (c) => !c.$deleted), 0);
  assert.equal(count(mock.saved.connectors, (c) => !c.$deleted), own.model.connectors.length + 1); // the EX-CONCEPT links and the decoy's
  assert.equal(mock.snapshot(undefined, grows), state);
});

test("preflight: missing, wrong fingerprint, ambiguous, incomplete or inconsistent prerequisite stops before creating", () => {
  const { own, g } = pair();
  const refused = (mock, pattern) => refusedBy(g.js, mock, pattern);
  // Not imported at all; a look-alike outside any root does not count.
  const empty = createEaMock({}); populate(empty);
  refused(empty, new RegExp(`PREREQUISITE MISSING: no import of EX-CONCEPT with fingerprint ${own.plan.fingerprint} .*Imports of EX-CONCEPT found: none\\. Run EX-CONCEPT\\.js`));
  // Imported, but from another bundle state: listed with its name, date and fingerprint.
  const stale = createEaMock({});
  runInMock(own.js.split(own.plan.fingerprint).join(FP2), { mock: stale });
  refused(stale, new RegExp(`PREREQUISITE MISSING: .*Imports of EX-CONCEPT found: 'EX-CONCEPT \\(import [^']+\\)' \\(created 2026-12-11 08:00:00, fingerprint ${FP2}\\)`));
  // Imported twice: never a silent pick.
  const twice = createEaMock({});
  runInMock(own.js, { mock: twice }); runInMock(own.js, { mock: twice });
  refused(twice, /PREREQUISITE AMBIGUOUS: 2 imports of EX-CONCEPT with fingerprint .*'EX-CONCEPT \(import [^']+\)' \(created [^)]+\); 'EX-CONCEPT \(import /);
  // ... also when the second one sits elsewhere in the repository.
  const apart = createEaMock({});
  runInMock(own.js, { mock: apart });
  const elsewhere = apart.model.Packages.AddNew("Elsewhere", "Package"); elsewhere.Update(); apart.model.Packages.Refresh();
  apart.globals.Repository.GetTreeSelectedPackage = () => elsewhere;
  runInMock(own.js, { mock: apart });
  refused(apart, /PREREQUISITE AMBIGUOUS: 2 imports/);
  // One import elsewhere in the repository is found from another selected package.
  const far = createEaMock({});
  runInMock(own.js, { mock: far });
  const other = far.model.Packages.AddNew("Other", "Package"); other.Update(); far.model.Packages.Refresh();
  far.globals.Repository.GetTreeSelectedPackage = () => other;
  assert.match(runInMock(g.js, { mock: far }).verdict, /RESULT: OK/);
  // Incomplete import: an element, then a connector, is gone.
  const holed = createEaMock({});
  runInMock(own.js, { mock: holed });
  holed.saved.elements.find((e) => e.Name === "Delta").TaggedValues.all[0].$db.Value = "something-else";
  refused(holed, /PREREQUISITE MISSING: the import 'EX-CONCEPT \(import .* has no element with engram_id bo-delta/);
  const cut = createEaMock({});
  runInMock(own.js, { mock: cut });
  cut.saved.connectors.find((c) => c.Name === "holds").TaggedValues.all[0].$deleted = true;
  refused(cut, /PREREQUISITE MISSING: connector r-alpha-bravo of EX-CONCEPT found 0 time/);
  // Same id, other direction or other type: refused.
  const turned = createEaMock({});
  runInMock(own.js, { mock: turned });
  const link = turned.saved.connectors.find((c) => c.Name === "holds");
  link.$db.SupplierID = turned.saved.elements.find((e) => e.Name === "Delta").ElementID;
  refused(turned, /PREREQUISITE MISSING: connector r-alpha-bravo of EX-CONCEPT does not run from bo-alpha to bo-bravo/);
  const retyped = createEaMock({});
  runInMock(own.js, { mock: retyped });
  Object.assign(retyped.saved.connectors.find((c) => c.Name === "holds").$db, { Stereotype: "ArchiMate_Flow", FQStereotype: "ArchiMate3::ArchiMate_Flow" });
  refused(retyped, /PREREQUISITE MISSING: connector r-alpha-bravo of EX-CONCEPT is not a ArchiMate3::ArchiMate_Association/);
  // Two elements with the same engram_id inside the one import.
  const doubled = createEaMock({});
  runInMock(own.js, { mock: doubled });
  doubled.saved.elements.find((e) => e.Name === "Delta").TaggedValues.all[0].$db.Value = "bo-echo";
  refused(doubled, /PREREQUISITE AMBIGUOUS: the import .* has 2 elements with engram_id bo-echo/);
});

test("R-B: a new connector between two referenced elements is refused, by the generator and by the builder", () => {
  const { own, g, references } = pair();
  const bad = overlay();
  bad.connectors.push({ id: "extra-1", entry: "EX-GAP", type: "Association", source: "bo-alpha", target: "bo-delta" });
  assert.throws(() => generate(bad, { references }), /connector extra-1 is new but both its ends \(bo-alpha, bo-delta\) are referenced elements/);
  const half = overlay();
  half.connectors.push({ id: "extra-2", entry: "EX-CONCEPT", type: "Association", source: "do-person", target: "bo-delta" });
  assert.throws(() => generate(half, { references }), /connector extra-2: owner entry EX-CONCEPT does not own both its ends \(do-person of EX-GAP, bo-delta of EX-CONCEPT\)/);
  const spec = overlay();
  spec.elements.push({ id: "bo-new", package: "pk", name: "Nouveau", type: "BusinessObject" });
  spec.connectors.push({ id: "extra-3", type: "Specialization", source: "bo-alpha", target: "bo-new" });
  assert.throws(() => generate(spec, { references }), /extra-3: a new specialization whose specific element \(bo-alpha\) is referenced is not supported/);
  // A builder whose plan was altered after generation: the runtime preflight refuses on its own.
  const forged = g.js.replace(/("id": "real-1",\s+"eaType": "[^"]+",\s+"base": \[[^\]]+\],\s+"stereotype": "[^"]+",\s+"srcAgg": 0,\s+"dstAgg": 0,\s+"link": false,\s+"src": )"do-person"/, '$1"bo-bravo"');
  assert.notEqual(forged, g.js);
  const mock = createEaMock({});
  runInMock(own.js, { mock });
  mock.mark();
  const { verdict } = runInMock(forged, { mock });
  assert.match(verdict, /INCOMPLETE .*no root package created.*PREFLIGHT REFUSED: new connector real-1 links two referenced elements \(bo-bravo, bo-alpha\).*Nothing was created\./);
  assert.equal(Object.values(mock.counts()).reduce((a, b) => a + b, 0), 0);
});

test("log file: off by default; with --log-file a new file per run, never overwritten, failure reported", () => {
  const silent = runInMock(generate(fromBundle(entry("EX-CONCEPT"))).js, { fileSystem: true });
  assert.match(silent.verdict, /^engram-sparx RESULT: OK - EX-CONCEPT - 0 error\(s\), 0 warning\(s\) - root package: EX-CONCEPT \(import [^)]+\) - \d+ ms$/);
  assert.equal(silent.mock.files.size, 0);
  const g = generate(fromBundle(entry("EX-CONCEPT")), { logFile: true });
  allOk(g);
  const mock = createEaMock({ fileSystem: true });
  const first = runInMock(g.js, { mock }).verdict, second = runInMock(g.js, { mock }).verdict;
  const path = (v) => / - log: (.+\.log)$/.exec(v)[1];
  assert.match(path(first), /^C:\\Temp\\engram-sparx-EX-CONCEPT-\d{8}-\d{6}\.log$/);
  assert.notEqual(path(first), path(second));
  assert.equal(mock.files.size, 2);
  for (const f of mock.files.values()) { assert.ok(f.closed && f.unicode); assert.match(f.text, /engram-sparx RESULT: OK/); }
  mock.settings.failFileSystem = true;
  const third = runInMock(g.js, { mock }).verdict;
  assert.match(third, /^engram-sparx RESULT: OK .* - log file NOT written \(Permission denied\)$/);
  assert.equal(mock.files.size, 2);
});
