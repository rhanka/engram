// node --test scripts/sparx/test/profile-dry-run.test.mjs
import assert from "node:assert/strict";
import { cpSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { populate, runInMock, verify } from "../lib/checks.mjs";
import { parseCsv, parseRows, toCsv } from "../lib/csv.mjs";
import { createEaMock } from "../lib/ea-mock.mjs";
import { fromBundle } from "../lib/from-bundle.mjs";
import { generate } from "../sparx.mjs";
import { allOk, archi, entry, scratch } from "./helpers.mjs";

// Review sparx-views-plateau-f24e7ea round 2 (N1, N2, N3): the dispatch sees every declaration of an existing profile.
test("bundle adapter: registries on one file (N1), an existing profile without registries (N2), the archimate_type header of an empty registry (N3)", () => {
  const dir = scratch(), copy = (from, to) => { cpSync(entry(from), join(dir, to), { recursive: true }); return join(dir, to); };
  const withProfile = (at, edit) => { const prof = join(at, "bundle/profile.yaml"), p = parseYaml(readFileSync(prof, "utf8")); writeFileSync(prof, stringifyYaml(edit(p))); };
  // N1: two declarations on business_objects.csv, the uncovered type first (a map by file kept only the last one and
  // took the bundle for a conceptual one) or last: refused either way, both declarations named.
  const dup = copy("EX-CONCEPT", "dup");
  withProfile(dup, (p) => ({ ...p, registries: { actors: { source: "business_objects", node_type: "BusinessActor" }, ...p.registries } }));
  assert.throws(() => fromBundle(dup), /bundle\/profile\.yaml declares several registries on one file \(business_objects\.csv: actors \(BusinessActor\), business_objects \(BusinessObject\)\): nothing is exported/);
  withProfile(dup, (p) => { const { actors, ...rest } = p.registries; return { ...p, registries: { ...rest, actors } }; });
  assert.throws(() => fromBundle(dup), /several registries on one file \(business_objects\.csv: business_objects \(BusinessObject\), actors \(BusinessActor\)\)/);
  // Two ArchiMate declarations on one file, the name of one being the source of the other: refused too.
  const sysDup = copy("EX-APP", "sys-dup");
  withProfile(sysDup, (p) => ({ ...p, registries: { ...p.registries, more_interfaces: { ...p.registries.application_interfaces } } }));
  assert.throws(() => fromBundle(sysDup), /several registries on one file \(application_interfaces\.csv: application_interfaces \(ApplicationInterface\), more_interfaces \(ApplicationInterface\)\)/);
  // N2: an existing profile that is empty, null, a list, without registries or with a registry without node type is
  // refused, never taken for an absent profile; the bundle has several registry files (business_objects, groupings),
  // and its link table, which is no registry.
  const bare = copy("EX-CONCEPT", "bare"), prof = join(bare, "bundle/profile.yaml");
  assert.deepEqual(readdirSync(join(bare, "bundle/registries")).filter((f) => f.endsWith(".csv")).sort(), ["business_objects.csv", "groupings.csv", "links.csv"]);
  const invalid = (text, why) => { writeFileSync(prof, text); assert.throws(() => fromBundle(bare), new RegExp(`EX-CONCEPT: bundle/profile\\.yaml exists but is not a profile with registry declarations \\(${why}\\): nothing is exported`)); };
  invalid("", "not a mapping");
  invalid("null\n", "not a mapping");
  invalid("- business_objects\n", "not a mapping");
  invalid("# comments only\n", "not a mapping");
  invalid("registries: {}\n", "no registries");
  invalid("node_types: {}\n", "no registries");
  invalid("registries:\n  business_objects: {}\n  groupings:\n    node_type: Grouping\n", "registries without a node_type or with an invalid source: business_objects");
  invalid("registries:\n  business_objects:\n    node_type: BusinessObject\n    source: 7\n", "registries without a node_type or with an invalid source: business_objects");
  // Absent: the historical detection by file, the same model as with the profile.
  unlinkSync(prof);
  assert.deepEqual(fromBundle(bare), fromBundle(entry("EX-CONCEPT")));
  // N3: a registry without row must still carry the archimate_type column (header only, empty file); with the column
  // it gives no element.
  const empty = copy("EX-MIG", "empty"), gaps = join(empty, "bundle/registries/gaps.csv"), header = parseRows(readFileSync(gaps, "utf8"))[0];
  assert.ok(header.includes("archimate_type"));
  const refusal = /the bundle is not an ArchiMate profile this adapter covers:\n- registry gaps: bundle\/registries\/gaps\.csv has no archimate_type column/;
  writeFileSync(gaps, header.filter((h) => h !== "archimate_type").join(",") + "\n");
  assert.throws(() => fromBundle(empty), refusal);
  writeFileSync(gaps, "");
  assert.throws(() => fromBundle(empty), refusal);
  writeFileSync(gaps, header.join(",") + "\n");
  const relations = join(empty, "bundle/relations.csv"), kept = parseCsv(readFileSync(relations, "utf8")).filter((r) => !/^gap-/.test(r.source_id) && !/^gap-/.test(r.target_id));
  writeFileSync(relations, toCsv(parseRows(readFileSync(relations, "utf8"))[0], kept));
  const model = fromBundle(empty);
  assert.deepEqual([model.elements.filter((e) => e.type === "Gap").length, model.elements.length], [0, 24]);
});

// V8 (2026-12-15), vues-planches-5: two diagrams of one package with one name (the deliverable labels are kept). The
// import read every diagram back; the verify-only mode, which found a diagram by its name alone, found each twice.
test("verify-only: diagrams of one package that share a name are told apart by the elements they show; import OK, verify OK", () => {
  const elements = [["a", "BusinessProcess"], ["b", "BusinessProcess"], ["c", "BusinessRole"]];
  const diagrams = [{ id: "d1", name: "Produire", kind: "archimate", elements: ["a", "b"] }, { id: "d2", name: "Produire", kind: "archimate", elements: ["b", "c"] },
    { id: "d3", name: "Autre", kind: "archimate", elements: ["a"] }];
  const g = generate(archi(elements, [], diagrams));
  allOk(g);
  const fresh = () => {
    const mock = createEaMock({});
    assert.match(runInMock(g.js, { mock }).verdict, /^engram-sparx RESULT: OK - .* - 0 error\(s\), 0 warning\(s\)/);
    assert.deepEqual(mock.saved.diagrams.map((d) => d.$db.Name), ["Produire", "Produire", "Autre"]);
    return mock;
  };
  const verify = (mock) => {
    const r = runInMock(g.js, { mock, globals: { ENGRAM_SPARX_VERIFY: true } });
    return { verdict: r.verdict, errors: mock.output.filter((l) => l.startsWith("ERROR [verify]")) };
  };
  const ok = fresh(), before = ok.snapshot();
  assert.match(verify(ok).verdict, /^engram-sparx VERIFY: OK - .* - 0 error\(s\), 0 warning\(s\) .* - nothing was changed - \d+ ms$/);
  assert.equal(ok.snapshot(), before);
  // A third diagram of that name in the package: not the plan's import, nothing guessed.
  const extra = fresh();
  extra.saved.diagrams.find((d) => d.$db.Name === "Autre").$db.Name = "Produire";
  const three = verify(extra);
  assert.match(three.verdict, /^engram-sparx VERIFY: FAILED /);
  assert.ok(three.errors.includes("ERROR [verify] d1: diagram 'Produire' found 3 time(s), expected 2 times (2 diagrams of the plan have that name)"), three.errors.join("\n"));
  // One of them no longer shows exactly its elements: that diagram of the plan is not found; the other one still is.
  const holed = fresh();
  const d1 = holed.saved.diagrams[0].$db.DiagramID, a = holed.saved.elements.find((e) => e.$db.Name === "a").$db.ElementID;
  holed.saved.diagramObjects.find((o) => o.$db.ElementID === a && o.$diagram.DiagramID === d1).$deleted = true;
  const lost = verify(holed);
  assert.match(lost.verdict, /^engram-sparx VERIFY: FAILED /);
  assert.deepEqual(lost.errors, ["ERROR [verify] d1: diagram 'Produire': none of the 2 diagrams of that name shows exactly its 2 element(s)"]);
  // A name given once keeps its rule and its message.
  const twice = fresh();
  twice.saved.diagrams.find((d) => d.$db.Name === "Produire").$db.Name = "Autre";
  assert.ok(verify(twice).errors.includes("ERROR [verify] d3: diagram 'Autre' found 2 time(s), expected once"));
});

// Before a first import into a real repository (see the README, "Dry run"):
// a dry run that reads the selected package and the repository, and creates nothing.
test("dry-run mode: reads the selected package and runs the preflight, prints what an import would create there, creates nothing", () => {
  const elements = [["g", "Goal"], ["d", "Driver"]];
  const g = generate(archi(elements, [{ id: "i", type: "Influence", source: "d", target: "g" }], [{ id: "v", name: "Vue", kind: "archimate", elements: ["g", "d"] }]));
  allOk(g);
  const dry = (mock, value = true, more = {}) => {
    const before = mock.snapshot(), saved = mock.counts();
    const r = runInMock(g.js, { mock, globals: { ENGRAM_SPARX_DRYRUN: value, ...more } });
    assert.equal(mock.snapshot(), before, "a dry run changed the repository");
    assert.deepEqual(mock.counts(), saved);
    assert.equal(mock.unsavedCount(), 0);
    return r;
  };
  const mock = createEaMock({});
  populate(mock);
  const r = dry(mock);
  assert.match(r.verdict, /^engram-sparx DRY-RUN: OK - VUES - 0 error\(s\), 0 warning\(s\) - would create under package '[^']+' \(id \d+, \{[0-9A-F-]+\}\) one root package 'Vues \(import <date> <time>\)' holding 0 package\(s\), 2 elements, 1 connectors, 0 note links, 1 diagram\(s\), 2 diagram objects, 3 engram_id and 2 root tagged values; 0 earlier import\(s\) of this entry - nothing was created - \d+ ms$/);
  assert.equal(r.context.ENGRAM_SPARX_DRYRUN, false); // reset: the next line does what it says
  assert.ok(mock.output.includes("engram-sparx: imports of VUES already in this repository: none"));
  // After an import, the dry run names it; the import itself is unchanged by the flag being false.
  assert.match(runInMock(g.js, { mock, globals: { ENGRAM_SPARX_DRYRUN: false } }).verdict, /^engram-sparx RESULT: OK /);
  assert.match(dry(mock).verdict, /; 1 earlier import\(s\) of this entry - nothing was created - \d+ ms$/);
  // Nothing selected: refused (an import would fall back to the first model), nothing created.
  const none = dry(createEaMock({ selectPackage: false }));
  assert.match(none.verdict, /^engram-sparx DRY-RUN: FAILED - VUES - 1 error\(s\), .* - nothing was created - first error: ERROR \[dry-run\] VUES: no package selected in the Project Browser/);
  // Malformed, or together with a verify request: refused, nothing changed, the flag kept.
  const odd = dry(createEaMock({}), "yes");
  assert.match(odd.verdict, /^engram-sparx DRY-RUN: FAILED .* ENGRAM_SPARX_DRYRUN is neither true nor false/);
  assert.equal(odd.context.ENGRAM_SPARX_DRYRUN, "yes");
  const both = dry(createEaMock({}), true, { ENGRAM_SPARX_VERIFY: true });
  assert.match(both.verdict, /^engram-sparx DRY-RUN: FAILED .* both set: one request at a time/);
  assert.equal(both.context.ENGRAM_SPARX_DRYRUN, true);
});
