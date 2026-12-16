// node --test scripts/sparx/test/target-elapsed.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInMock } from "../lib/checks.mjs";
import { createEaMock } from "../lib/ea-mock.mjs";
import { fromBundle } from "../lib/from-bundle.mjs";
import { generate } from "../sparx.mjs";
import { allOk, entry } from "./helpers.mjs";

// The optional expected target (V8c follow-up): ENGRAM_SPARX_TARGET, a package name or its {GUID}. The import and the
// dry run refuse, nothing created, a selected package that is not it; not set, only the model-root refusal applies.
test("ENGRAM_SPARX_TARGET: match by name or GUID goes on, a mismatch is refused with nothing created, absent changes nothing", () => {
  const g = generate(fromBundle(entry("EX-CONCEPT")));
  allOk(g);
  const run = (target, dry, pick = (m) => m.selected) => {
    const mock = createEaMock({}), globals = { ...(target === undefined ? {} : { ENGRAM_SPARX_TARGET: target(mock, pick(mock)) }), ...(dry ? { ENGRAM_SPARX_DRYRUN: true } : {}) };
    const before = mock.snapshot(), r = runInMock(g.js, { mock, globals });
    return { verdict: String(r.verdict), unchanged: mock.snapshot() === before, mock };
  };
  const name = () => "Sandbox", guid = (m, p) => p.PackageGUID, lower = (m, p) => p.PackageGUID.toLowerCase();
  for (const dry of [true, false]) {
    const ok = dry ? /^engram-sparx DRY-RUN: OK - EX-CONCEPT - 0 error\(s\)/ : /^engram-sparx RESULT: OK - EX-CONCEPT - 0 error\(s\)/;
    const refused = dry ? /^engram-sparx DRY-RUN: FAILED - EX-CONCEPT - 1 error\(s\), / : /^engram-sparx RESULT: INCOMPLETE - EX-CONCEPT - 1 error\(s\), .* no root package created/;
    // Absent: as before. Matching name, GUID, GUID in other case: as before, and the match is stated.
    assert.match(run(undefined, dry).verdict, ok);
    for (const target of [name, guid, lower]) {
      const r = run(target, dry);
      assert.match(r.verdict, ok, `${target.name} ${dry}`);
      assert.ok(r.mock.output.some((l) => /^engram-sparx: target package 'Sandbox' \(\{[0-9A-F-]+\}\) is the expected target \(ENGRAM_SPARX_TARGET\)$/.test(l)));
    }
    // Mismatch: another name, another GUID, a name given where the GUID is meant: refused, nothing created.
    const other = (m) => { const p = m.model.Packages.AddNew("Autre", "Package"); p.Update(); m.model.Packages.Refresh(); return p.PackageGUID; };
    for (const [target, said] of [[() => "Autre", /is not the expected target 'Autre' \(ENGRAM_SPARX_TARGET\)/], [other, /is not the expected target GUID \{[0-9A-F-]+\}/],
      [(m, p) => p.PackageGUID.slice(1, -1), /is not the expected target '[0-9A-F-]+'/], [() => 42, /ENGRAM_SPARX_TARGET is not a package name or a \{GUID\}/]]) {
      const r = run(target, dry);
      assert.match(r.verdict, refused, `${said} ${dry}`);
      assert.match(r.verdict, said);
      assert.match(r.verdict, /Nothing was created\./);
      assert.equal(r.unchanged, true);
    }
    // A matching target never lifts the model-root refusal.
    const root = run((m) => m.model.Name, dry, (m) => { m.select(m.model); return m.model; });
    assert.match(root.verdict, /is a model root \(ParentID 0\)/);
  }
});

// The elapsed time ends the RESULT, DRY-RUN, VERIFY and COUNT lines; the root package notes keep the line without it.
test("elapsed time: ' - <n> ms' ends the RESULT, DRY-RUN, VERIFY and COUNT lines, not the copy in the root package notes", () => {
  const g = generate(fromBundle(entry("EX-CONCEPT")));
  const mock = createEaMock({}), ms = / - \d+ ms$/;
  assert.match(String(runInMock(g.js, { mock, globals: { ENGRAM_SPARX_DRYRUN: true } }).verdict), ms);
  const imported = String(runInMock(g.js, { mock }).verdict);
  assert.match(imported, ms);
  const root = mock.since("packages")[0];
  assert.equal(root.$db.Notes.split("\r\n")[0], imported.replace(ms, ""));
  assert.match(String(runInMock(g.js, { mock, globals: { ENGRAM_SPARX_VERIFY: true } }).verdict), /^engram-sparx VERIFY: OK .* - \d+ ms$/);
  mock.select(root);
  const count = readFileSync(new URL("../tools/count.js", import.meta.url), "utf8");
  assert.match(String(runInMock(count, { mock }).verdict), /^engram-sparx COUNT: el=12 cx=17 dia=1 dobj=12 tags=29 ptags=2 pkg=\d+ - \d+ ms$/);
});
