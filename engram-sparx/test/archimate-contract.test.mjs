// node --test scripts/sparx/test/archimate-contract.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInMock, sha256 } from "../lib/checks.mjs";
import { ARCHIMATE_RELATIONS, archimateRule, normalize } from "../lib/model.mjs";
import { generate } from "../sparx.mjs";
import { ELEMENTS as TABLE_ELEMENTS, RELATIONS as TABLE_RELATIONS, SOURCE as TABLE_SOURCE, derive as deriveTable, render as renderTable } from "../tools/archimate32-relations.mjs";
import { ARCHI_SKIP, pinnedArchi } from "./helpers-2.mjs";
import { FP, INDEX_TYPES, allOk, archi, sample } from "./helpers.mjs";

test("ArchiMate element and relationship types: MDG stereotypes, access mode kept, invalid pairs refused at planning", () => {
  const elements = [["ac", "ApplicationComponent"], ["ac2", "ApplicationComponent"], ["af", "ApplicationFunction"], ["af2", "ApplicationFunction"], ["do", "DataObject"], ["bo", "BusinessObject"], ["ct", "Contract"], ["gap", "Gap"], ["pr", "Principle"], ["cs", "Constraint"], ["as", "Assessment"], ["grp", "Grouping"]];
  const connectors = [
    { id: "flow", type: "Flow", source: "ac", target: "af", name: "Messages" }, { id: "flow2", type: "Flow", source: "af", target: "ac2" },
    { id: "acc-r", type: "Access", source: "af", target: "do", accessMode: "read" }, { id: "acc-w", type: "Access", source: "ac", target: "do", accessMode: "write" },
    { id: "acc-rw", type: "Access", source: "ac", target: "bo", accessMode: "readwrite", notes: "note" }, { id: "acc", type: "Access", source: "af2", target: "ct" },
    { id: "serv", type: "Serving", source: "af", target: "ac2" }, { id: "trig", type: "Triggering", source: "af", target: "af2" }, { id: "assign", type: "Assignment", source: "ac", target: "af" },
    { id: "real-pr", type: "Realization", source: "do", target: "pr" }, { id: "real-cs", type: "Realization", source: "do", target: "cs" }, { id: "real-ct", type: "Realization", source: "do", target: "ct" },
    { id: "comp", type: "Composition", source: "af", target: "af2" }, { id: "spec", type: "Specialization", source: "ct", target: "bo" }, { id: "g-any", type: "Aggregation", source: "grp", target: "do" },
    { id: "gap-do", type: "Association", source: "gap", target: "do" }, { id: "gap-bo", type: "Association", source: "gap", target: "bo" },
    { id: "as-bo", type: "Association", source: "as", target: "bo" }, { id: "as-gap", type: "Association", source: "as", target: "gap" }, { id: "gap-as", type: "Association", source: "gap", target: "as" }, { id: "bo-as", type: "Association", source: "bo", target: "as" },
  ];
  const g = generate(archi(elements, connectors, [{ id: "d", name: "Vue", kind: "archimate", elements: elements.map(([id]) => id) }]));
  allOk(g);
  assert.deepEqual(Object.fromEntries(g.plan.elements.map((e) => [e.id, e.eaType])), Object.fromEntries(elements.map(([id, type]) => [id, "ArchiMate3::ArchiMate_" + type])));
  const typeOf = Object.fromEntries(g.plan.connectors.map((c) => [c.id, c.eaType.replace("ArchiMate3::ArchiMate_", "")]));
  assert.deepEqual([typeOf.flow, typeOf["acc-r"], typeOf.serv, typeOf.trig, typeOf.assign, typeOf["g-any"], typeOf["gap-do"], typeOf["as-bo"], typeOf["gap-as"]], ["Flow", "Access", "Serving", "Triggering", "Assignment", "Aggregation", "Association", "Association", "Association"]);
  const { mock, verdict } = runInMock(g.js, {});
  assert.match(verdict, /^engram-sparx RESULT: OK - VUES - 0 error\(s\), 0 warning\(s\)/);
  // As measured on EA 17.1 (2026-12-12): an ArchiMate3 Grouping is stored as a Boundary, an ApplicationComponent as a
  // Component, an ApplicationFunction as an Activity; the other types as a Class.
  const stored = { Grouping: "Boundary", ApplicationComponent: "Component", ApplicationFunction: "Activity" };
  assert.deepEqual(mock.saved.elements.map((e) => [e.$db.Type, e.$db.Stereotype]), elements.map(([, type]) => [stored[type] ?? "Class", "ArchiMate_" + type]));
  const saved = (id) => mock.saved.connectors.find((c) => c.TaggedValues.all[0].$db.Value === id).$db;
  assert.deepEqual([saved("flow").Stereotype, saved("flow").FQStereotype, saved("flow").Name], ["ArchiMate_Flow", "ArchiMate3::ArchiMate_Flow", "Messages"]);
  // The access mode is content: it is kept as a last line of the connector notes (no second tagged value).
  assert.deepEqual(["acc-r", "acc-w", "acc-rw", "acc"].map((id) => saved(id).Notes), ["[accessMode : read]", "[accessMode : write]", "note\n[accessMode : readwrite]", ""]);
  assert.ok(mock.saved.tags.every((x) => x.$db.Name === "engram_id"));
  // A model without these members is normalised as before: no new key appears in what is written.
  assert.deepEqual(Object.keys(normalize(sample()).model.connectors[0]), ["id", "entry", "type", "source", "target", "name", "sourceCard", "targetCard", "notes"]);
  assert.deepEqual(Object.keys(normalize(sample()).model.diagrams[0]), ["id", "package", "name", "kind", "layout", "elements"]);
  // Pairs the ArchiMate 3.2 table does not allow are refused when the plan is built, by name (the table itself: the
  // test "ArchiMate 3.2 relationship table" below).
  const name = Object.fromEntries(elements);
  const refused = (type, source, target) => assert.throws(() => generate(archi(elements, [{ id: "x", type, source, target }])), new RegExp(`connector x: ArchiMate 3\\.2 does not allow ${type} from ${name[source]} to ${name[target]} \\(relationship table derived from Archi`), [type, source, target].join(" "));
  for (const [type, source, target] of [["Access", "do", "af"], ["Access", "ac", "af"], ["Access", "bo", "do"], ["Assignment", "af", "ac"], ["Assignment", "ac", "do"], ["Flow", "ac", "do"], ["Triggering", "do", "af"],
    ["Serving", "bo", "ac"], ["Specialization", "do", "bo"], ["Specialization", "ac", "af"], ["Composition", "ac", "do"], ["Aggregation", "bo", "pr"], ["Realization", "pr", "do"], ["Realization", "bo", "do"], ["Realization", "af", "do"],
    ["Flow", "grp", "do"], ["Flow", "grp", "pr"], ["Realization", "gap", "pr"], ["Realization", "as", "bo"], ["Aggregation", "as", "gap"], ["Specialization", "gap", "as"], ["Composition", "bo", "as"]]) refused(type, source, target);
  for (const [type, s, tt] of [["Association", "pr", "ac"], ["Composition", "grp", "gap"], ["Realization", "do", "bo"], ["Specialization", "do", "do"], ["Specialization", "bo", "ct"], ["Relationship", "gap", "pr"],
    ["Association", "as", "bo"], ["Association", "bo", "as"], ["Association", "as", "gap"], ["Association", "gap", "as"], ["Relationship", "as", "bo"], ["Aggregation", "grp", "as"], ["Composition", "as", "as"]]) assert.equal(archimateRule(type, name[s], name[tt]), "", [type, s, tt].join(" "));
  // The new relationships exist between ArchiMate elements only; an access mode goes on an Access, with a known value.
  const withEntity = archi([...elements, ["en", "Entity"]], [{ id: "x", type: "Flow", source: "ac", target: "en" }]);
  assert.throws(() => generate(withEntity), /connector x: Flow exists between ArchiMate elements only, not between ApplicationComponent and Entity/);
  // ... a note included: checked before the link is turned into a note link, whichever end the note is.
  for (const [source, target] of [["nt", "ac"], ["ac", "nt"]]) {
    const withNote = archi([...elements, ["nt", "Note"]], [{ id: "x", type: "Serving", source, target }]);
    assert.throws(() => generate(withNote), /connector x: Serving exists between ArchiMate elements only, not between \w+ and \w+/, source);
  }
  // A supplied access mode is kept until validation, falsy included: false, 0, "" and null are refused, not dropped.
  for (const accessMode of [false, 0, "", null]) assert.throws(() => normalize(archi(elements, [{ id: "y", type: "Access", source: "ac", target: "do", accessMode }])), new RegExp(`connector y: accessMode ${JSON.stringify(accessMode).replace(/"/g, '"')} \\(an Access relationship takes`), String(accessMode));
  assert.throws(() => normalize(archi(elements, [{ id: "x", type: "Flow", source: "ac", target: "af", accessMode: "read" }, { id: "y", type: "Access", source: "ac", target: "do", accessMode: "lecture" }])), (e) => /connector x: accessMode "read"/.test(e.message) && /connector y: accessMode "lecture" \(an Access relationship takes read \| write \| readwrite\)/.test(e.message));
});

test("ArchiMate 3.2 relationship table: pinned source, 29 x 29 element types x 11 relationships, the review's six pairs, the three pairs of the plateau views", () => {
  // Provenance: Archi's matrix at one commit, by SHA-256; the deriving script refuses any other bytes.
  assert.deepEqual(ARCHIMATE_RELATIONS.source, TABLE_SOURCE);
  assert.match(TABLE_SOURCE.url, new RegExp(`^https://raw\\.githubusercontent\\.com/archimatetool/archi/${TABLE_SOURCE.commit}/com\\.archimatetool\\.model/model/relationships\\.xml$`));
  assert.match(TABLE_SOURCE.sha256, /^[0-9a-f]{64}$/);
  assert.equal(TABLE_SOURCE.matrixVersion, "3.2");
  assert.throws(() => deriveTable(Buffer.from('<relationships version="3.2"></relationships>')), /relationships\.xml has SHA-256 [0-9a-f]{64}, the pinned file .* has 82cc8d11/);
  // Complete over the supported types: 9251 combinations, each answered by the table (no rule of thumb behind it).
  assert.deepEqual([ARCHIMATE_RELATIONS.elements, ARCHIMATE_RELATIONS.relations], [TABLE_ELEMENTS, TABLE_RELATIONS]);
  assert.deepEqual(TABLE_ELEMENTS, ["BusinessObject", "DataObject", "Contract", "Grouping", "ApplicationComponent", "ApplicationFunction", "Gap", "Principle", "Constraint", "Assessment",
    "ApplicationInterface", "Plateau", "WorkPackage", "Deliverable", "ImplementationEvent", ...INDEX_TYPES]);
  assert.deepEqual(TABLE_RELATIONS, ["Association", "Composition", "Aggregation", "Specialization", "Realization", "Flow", "Access", "Serving", "Triggering", "Assignment", "Influence"]);
  let answered = 0;
  for (const source of TABLE_ELEMENTS) for (const target of TABLE_ELEMENTS) {
    const row = ARCHIMATE_RELATIONS.allowed[source][target];
    assert.deepEqual(row, TABLE_RELATIONS.filter((r) => row.includes(r)), `${source} -> ${target}`);
    for (const r of TABLE_RELATIONS) { assert.equal(archimateRule(r, source, target) === "", row.includes(r)); answered++; }
  }
  assert.equal(answered, 9251);
  // The three pairs views-check listed "unverified" before these types were in the table, and the plateau - deliverable
  // link of EX-MIG: no aggregation from the plateau, a realization from the deliverable (dec-mig-plateau-deliverable).
  for (const [type, source, target, allowed] of [["Composition", "ApplicationComponent", "ApplicationInterface", true], ["Triggering", "Plateau", "Plateau", true], ["Association", "Gap", "Plateau", true],
    ["Aggregation", "Plateau", "Deliverable", false], ["Realization", "Deliverable", "Plateau", true]]) assert.equal(archimateRule(type, source, target) === "", allowed, `${type} ${source} -> ${target}`);
  assert.throws(() => archimateRule("Influence", "Gap", "Location"), /outside the ArchiMate 3\.2 table of this loader/);
  // The pairs of the V8 view sets (motivation, organisation): influence between motivation elements, assignment of a role.
  for (const [type, source, target, allowed] of [["Influence", "Driver", "Goal", true], ["Influence", "Assessment", "Goal", true], ["Realization", "Outcome", "Goal", true],
    ["Assignment", "BusinessActor", "BusinessRole", true], ["Influence", "BusinessObject", "DataObject", false]]) assert.equal(archimateRule(type, source, target) === "", allowed, `${type} ${source} -> ${target}`);
  assert.throws(() => archimateRule("Flow", "Gap", "Entity"), /outside the ArchiMate 3\.2 table of this loader/);
  // The six pairs of the review (sparx-views-7adf807): five the old rules accepted, one they refused.
  for (const [type, source, target, allowed] of [["Realization", "Gap", "Principle", false], ["Composition", "DataObject", "BusinessObject", false], ["Aggregation", "Principle", "Constraint", false],
    ["Flow", "Grouping", "DataObject", false], ["Realization", "ApplicationFunction", "ApplicationComponent", false], ["Specialization", "BusinessObject", "Contract", true]]) {
    assert.equal(archimateRule(type, source, target) === "", allowed, `${type} ${source} -> ${target}`);
    const model = { contract: "engram-sparx-model/1", root: { name: "T", fingerprint: FP }, elements: [{ id: "s", name: "S", type: source }, { id: "t", name: "T", type: target }], connectors: [{ id: "x", type, source: "s", target: "t" }], diagrams: [] };
    if (allowed) allOk(generate(model));
    else assert.throws(() => generate(model), new RegExp(`connector x: ArchiMate 3\\.2 does not allow ${type} from ${source} to ${target}`));
  }
});

test("ArchiMate 3.2 relationship table: an independent derivation from the pinned Archi files gives the committed table", { skip: ARCHI_SKIP }, () => {
  const xml = pinnedArchi(TABLE_SOURCE.path), keys = pinnedArchi(TABLE_SOURCE.keysPath);
  assert.equal(sha256(xml), TABLE_SOURCE.sha256);
  assert.equal(sha256(keys), TABLE_SOURCE.keysSha256);
  // Independent of the deriving script: regular expressions, not saxes, and the key letters read from Archi's own key
  // file, not the script's constant.
  const letter = Object.fromEntries([...keys.toString("utf8").matchAll(/<key char="([a-z])" relationship="(\w+)Relationship"\s*\/>/g)].map(([, c, r]) => [r, c]));
  assert.ok(TABLE_RELATIONS.every((r) => /^[a-z]$/.test(letter[r] ?? "")), "every supported relationship has a key letter");
  const letters = new Map();
  for (const [, source, body] of xml.toString("utf8").matchAll(/<source concept="(\w+)">([\s\S]*?)<\/source>/g))
    for (const [, target, rel] of body.matchAll(/<target concept="(\w+)" relations="([a-z]*)"\s*\/>/g)) letters.set(`${source}>${target}`, rel);
  let compared = 0;
  const differ = [];
  for (const source of TABLE_ELEMENTS) for (const target of TABLE_ELEMENTS) {
    const rel = letters.get(`${source}>${target}`);
    assert.ok(rel !== undefined, `${source} -> ${target} is in the pinned matrix`);
    for (const r of TABLE_RELATIONS) { if (ARCHIMATE_RELATIONS.allowed[source][target].includes(r) !== rel.includes(letter[r])) differ.push(`${r} ${source} -> ${target}`); compared++; }
  }
  assert.deepEqual([compared, differ], [9251, []]);
  // The Assessment rows (motivation): association with Gap and BusinessObject, both ways ("o"), and influence from a
  // business object ("no"), supported since the V8 view index.
  for (const [s, t, allowed] of [["Assessment", "Gap", ["Association"]], ["Gap", "Assessment", ["Association"]], ["Assessment", "BusinessObject", ["Association"]], ["BusinessObject", "Assessment", ["Association", "Influence"]]]) {
    assert.ok(letters.get(`${s}>${t}`).includes(letter.Association), `${s} -> ${t}`);
    assert.deepEqual(ARCHIMATE_RELATIONS.allowed[s][t], allowed, `${s} -> ${t}`);
  }
  // The script derives the committed file byte for byte.
  assert.equal(renderTable(deriveTable(xml)), readFileSync(new URL("../lib/archimate32-relations.json", import.meta.url), "utf8"));
  // The pair the delta review named: Assignment from ApplicationComponent to ApplicationFunction ("i" in "fiortv").
  assert.ok(letters.get("ApplicationComponent>ApplicationFunction").includes(letter.Assignment) && ARCHIMATE_RELATIONS.allowed.ApplicationComponent.ApplicationFunction.includes("Assignment"));
});
