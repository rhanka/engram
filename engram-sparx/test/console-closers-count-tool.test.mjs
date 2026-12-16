// node --test scripts/sparx/test/console-closers-count-tool.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { nonAscii, parseEs, populate, runInMock } from "../lib/checks.mjs";
import { createEaMock } from "../lib/ea-mock.mjs";
import { RELEASED_RUNTIMES, RUNTIME, RUNTIME_VIEWS } from "../lib/emit-builder.mjs";
import { fromBundle } from "../lib/from-bundle.mjs";
import { generate, inMemoryPrerequisite } from "../sparx.mjs";
import { CONSOLE_CLOSERS, COUNT_JS, rootOf } from "./helpers-2.mjs";
import { entry, overlay, sample } from "./helpers.mjs";

test("no call that ends the console: the runtime, every generated builder, the count tool; the mock ends the run on one", () => {
  const sources = [["runtime", RUNTIME], ["views runtime", RUNTIME_VIEWS], ["tools/count.js", readFileSync(COUNT_JS, "utf8")]];
  const root = generate(fromBundle(entry("EX-CONCEPT")));
  for (const g of [root, generate(fromBundle(entry("EX-ERD"))), generate(sample()),
    generate(overlay(), { references: [{ entry: "EX-CONCEPT", fingerprint: root.plan.fingerprint }], prerequisites: [inMemoryPrerequisite({ entry: "EX-CONCEPT", js: root.js, xmi: root.xmi })] })]) {
    sources.push([g.plan.entry + ".js", g.js]);
  }
  for (const [name, text] of sources) assert.doesNotMatch(text, CONSOLE_CLOSERS, name);
  // The mock ends the run on each: the call throws, and so does every later call, whatever the script catches.
  for (const call of ["Repository.RefreshModelView(1)", "Repository.ReloadPackage(1)", "Repository.RefreshOpenDiagrams(true)", "Repository.OpenDiagram(1)"]) {
    const mock = createEaMock({});
    const before = mock.snapshot();
    const r = runInMock(`(function () { try { ${call}; } catch (e) {} try { Session.Output("after"); } catch (e) {}
      try { var p = Repository.Models.GetAt(0).Packages.AddNew("x", "Package"); p.Update(); } catch (e) {} return "engram-sparx RESULT: OK"; })();`, { mock });
    assert.deepEqual([r.closed, r.verdict, mock.output, mock.snapshot() === before], [call.slice(11, call.indexOf("(")), undefined, [], true], call);
    assert.throws(() => runInMock("1", { mock }), /console of this mock was closed/);
    mock.reopen();
    assert.equal(runInMock("1", { mock }).verdict, 1);
  }
});

test("count tool: read only, one line, the plan's figures for an import (el, cx, dia, dobj, tags, ptags)", () => {
  const code = readFileSync(COUNT_JS, "utf8");
  assert.deepEqual(nonAscii(code), []);
  const ast = parseEs(code, 3);
  // Static: every call is one of the reading calls below; the only assignments to a property are to its own counters.
  const CALLS = new Set(["GetTreeSelectedPackage", "GetPackageByID", "GetAt", "Output", "WriteOutput", "String", "walk", "tagsOf", "out", "getTime"]);
  const calls = [], assigned = [];
  const visit = (node) => {
    if (!node || typeof node.type !== "string") return;
    if (node.type === "CallExpression") calls.push(node.callee.type === "MemberExpression" ? node.callee.property.name : node.callee.name ?? node.callee.type);
    if ((node.type === "AssignmentExpression" || node.type === "UpdateExpression") && (node.left ?? node.argument).type === "MemberExpression") assigned.push((node.left ?? node.argument).object.name);
    for (const v of Object.values(node)) for (const x of Array.isArray(v) ? v : [v]) if (x && typeof x === "object") visit(x);
  };
  visit(ast);
  // The function expression called at the end (the IIFE) has no name: it is a FunctionExpression callee.
  assert.deepEqual([...new Set(calls)].filter((c) => !CALLS.has(c) && c !== "FunctionExpression"), []);
  assert.deepEqual([...new Set(assigned)].sort(), ["n", "seen"]);
  assert.doesNotMatch(code.replace(/\/\*[\s\S]*?\*\//g, ""), /\b(Update|AddNew|Delete\w*|Refresh\w*|ReloadPackage|OpenDiagram|SaveDiagram|Execute\w*|eval|COMObject)\b/);
  // Run: after each import, with its root package selected, the line gives its plan's figures; nothing changes.
  const line = (e) => `engram-sparx COUNT: el=${e.elements} cx=${e.connectors + e.noteLinks} dia=${e.diagrams} dobj=${e.diagramObjects} tags=${e.tags} ptags=${e.packageTags} pkg=`;
  const root = generate(fromBundle(entry("EX-CONCEPT")));
  assert.deepEqual([root.plan.expect.elements, root.plan.expect.connectors, root.plan.expect.diagrams, root.plan.expect.diagramObjects, root.plan.expect.tags, root.plan.expect.packageTags], [12, 17, 1, 12, 29, 2]);
  const gap = generate(overlay(), { references: [{ entry: "EX-CONCEPT", fingerprint: root.plan.fingerprint }], prerequisites: [inMemoryPrerequisite({ entry: "EX-CONCEPT", js: root.js, xmi: root.xmi })] });
  const mock = createEaMock({});
  populate(mock);
  const counted = (g) => {
    // The import goes under the selected package: the package that receives the imports is selected again first.
    mock.select(mock.selected);
    mock.mark();
    assert.match(runInMock(g.js, { mock }).verdict, /^engram-sparx RESULT: OK /);
    const pkg = rootOf(mock);
    mock.select(pkg);
    const before = mock.snapshot(), out = mock.output.length;
    const r = runInMock(code, { mock });
    assert.equal(mock.snapshot(), before);
    assert.equal(mock.unsavedCount(), 0);
    assert.deepEqual(mock.output.slice(out), [r.verdict]); // one line
    assert.match(r.verdict, new RegExp(`^${(line(g.plan.expect) + pkg.PackageID).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} - \\d+ ms$`));
    return pkg;
  };
  const rootPkg = counted(root);
  assert.match(runInMock(code, { mock }).verdict, new RegExp(`^engram-sparx COUNT: el=12 cx=17 dia=1 dobj=12 tags=29 ptags=2 pkg=${rootPkg.PackageID} - \\d+ ms$`));
  counted(gap);
  // On EX-CONCEPT again once a dependent is imported: its connectors to EX-CONCEPT have an end there, so they count.
  mock.select(rootPkg);
  const ours = new Set(rootPkg.Elements.all.filter((e) => e.$saved && !e.$deleted).map((e) => e.ElementID));
  const toRoot = mock.since("connectors").filter((c) => !c.$deleted && (ours.has(c.$db.ClientID) || ours.has(c.$db.SupplierID))).length;
  assert.ok(toRoot > 0);
  assert.match(runInMock(code, { mock }).verdict, new RegExp(`^engram-sparx COUNT: el=12 cx=${17 + toRoot} `));
  // A generic model with sub-packages, attributes and note links; then nothing selected.
  const g = generate(sample());
  counted(g);
  const none = createEaMock({ selectPackage: false });
  assert.match(runInMock(code, { mock: none }).verdict, /^engram-sparx COUNT: no package selected /);
});
