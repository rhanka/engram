// node --test engram-sparx/test/review-r1-refusals.test.mjs
// The refusals of review r1: a malformed input is reported, never a crash, and the corrupt registry text, quote,
// character or ordinal that would otherwise silently change the artefacts is refused.
import assert from "node:assert/strict";
import { cpSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { assertBuilderShape, builderRuntime } from "../lib/checks.mjs";
import { parseCsv, parseRows, toCsv } from "../lib/csv.mjs";
import { HEAD, NECK, RUNTIME, RUNTIME_VIEWS, TAIL, asciiLiteral } from "../lib/emit-builder.mjs";
import { emitXmi } from "../lib/emit-xmi.mjs";
import { fromBundle } from "../lib/from-bundle.mjs";
import { normalize } from "../lib/model.mjs";
import { identityOf } from "../lib/plan-identity.mjs";
import { buildPlan } from "../lib/plan.mjs";
import { generate } from "../sparx.mjs";
import { allOk, count, entry, pair, sample, scratch } from "./helpers.mjs";

test("model normalize: a malformed model is one collected invalid-model error, never a crash", () => {
  const aggregated = (message) => /invalid engram-sparx-model\/1:\n- /.test(message);
  // The input itself.
  for (const input of [null, undefined, 42, "model", []]) {
    assert.throws(() => normalize(input), (e) => e.name === "Error" && aggregated(e.message) && /the model is not an object \(got /.test(e.message), String(input));
  }
  // The root, read through a stand-in: its fields are reported, nothing is dereferenced.
  assert.throws(() => normalize({}), (e) => aggregated(e.message) && /root is not an object \(got undefined\)/.test(e.message) && /root\.name is required/.test(e.message));
  assert.throws(() => normalize({ root: null }), /root is not an object \(got null\)/);
  // Each record of the four lists: shape first, then the contract.
  const shape = { root: { name: "T", fingerprint: "sha256:" + "a".repeat(64) } };
  for (const list of ["packages", "elements", "connectors", "diagrams"]) {
    assert.throws(() => normalize({ ...shape, [list]: [null] }), new RegExp(`${list}\\[0\\] is not an object \\(got null\\)`), list);
    assert.throws(() => normalize({ ...shape, [list]: {} }), new RegExp(`${list} is not an array \\(got \\{\\}\\)`), list);
  }
  // A record of a nested list, and the lists a diagram carries.
  assert.throws(() => normalize({ ...shape, elements: [{ id: "e", name: "E", type: "Entity", attributes: [null] }] }), /element e: attributes\[0\] is not an object \(got null\)/);
  assert.throws(() => normalize({ ...shape, diagrams: [{ id: "d", name: "D", kind: "archimate", elements: 5 }] }), /diagram d: elements is not an array \(got 5\)/);
  assert.throws(() => normalize({ ...shape, diagrams: [{ id: "d", name: "D", kind: "archimate", elements: [], nesting: "x" }] }), /diagram d: nesting is not an object \(got "x"\)/);
  // The collected form is the contract: several violations in one error, and a sound model still normalises.
  assert.throws(() => normalize({ root: { name: "" }, elements: [null], connectors: [{}] }), (e) => aggregated(e.message) && (e.message.match(/^- /gm) ?? []).length >= 4);
  assert.doesNotThrow(() => normalize(sample()));
});

test("csv parseRows: an unterminated quote and a quote inside an unquoted field are refused", () => {
  const bad = (text, pattern) => assert.throws(() => parseRows(text), (e) => e.name === "Error" && /^CSV: /.test(e.message) && pattern.test(e.message), text);
  // A quote opens a field only at its start (RFC 4180): anywhere else it is corrupt registry text.
  bad('a"b,c', /quote at offset 1 inside an unquoted field/);
  bad('ab,c"d', /quote at offset 4 inside an unquoted field/);
  // Only a comma or a line break may follow the closing quote: other text would be appended to the field unseen.
  bad('"a"b,c', /character at offset 3 after the closing quote of a field/);
  // End of input inside a quote: the field is never closed, and its text is not a normal field either.
  bad('a,"b', /unterminated quote opened at offset 2/);
  bad('"a""b', /unterminated quote opened at offset 0/);
  // What is well formed still reads as before: quotes at a field start, doubled quotes, embedded line breaks.
  assert.deepEqual(parseRows('a,"b,c"\n"d""e",f\n'), [["a", "b,c"], ["d\"e", "f"]]);
  assert.deepEqual(parseRows('a,""\r\n"c",d\r\n'), [["a", ""], ["c", "d"]]);
  assert.deepEqual(parseRows('"l1\nl2",x'), [["l1\nl2", "x"]]);
  assert.deepEqual(parseRows(""), []);
  // The writer's own output is readable again, quotes and line breaks included.
  const records = [{ id: 'a"b', label: "x, y\nz" }, { id: "", label: "w" }];
  assert.deepEqual(parseCsv(toCsv(["id", "label"], records)), records.map((r) => ({ id: r.id, label: r.label })));
});

test("emit-xmi: non-ASCII is escaped by code point, one reference per character, and a lone surrogate is refused", () => {
  const named = (name, notes) => { const m = sample(); m.elements[2].name = name; m.elements[2].notes = notes; return m; };
  const xmiOf = (name, notes) => emitXmi(buildPlan(normalize(named(name, notes)).model));
  // An astral character is one code point: one reference per character, never its two surrogate halves.
  const astral = xmiOf("sourire 😀", "note 😀");
  assert.match(astral, /name="sourire &#128512;"/);
  assert.match(astral, /documentation="note &#128512;/);
  assert.ok(count([...astral.matchAll(/&#128512;/g)], () => true) >= 2); // name and note, wherever they are written
  assert.doesNotMatch(astral, /&#55357;|&#56832;/);
  assert.doesNotMatch(astral, /[\u0080-\uffff]/); // every non-ASCII character is a reference, so the file stays ASCII
  // A lone surrogate is not a character of the document: XML cannot carry it, so the emitter refuses it, either half.
  for (const half of ["\ud83d", "\ude00"]) assert.throws(() => xmiOf(`a${half}b`, ""), /U\+D[0-9A-F]{3} is a lone surrogate/, half);
});

test("bundle adapter: a missing, non-numeric or repeated ERD attribute ordinal stops the export", () => {
  // The fixture's attributes.csv, with its ordinal column rewritten by the test.
  const withOrdinals = (change) => {
    const dir = join(scratch(), "e");
    cpSync(entry("EX-ERD"), join(dir), { recursive: true });
    const file = join(dir, "bundle/registries/attributes.csv");
    const [head, ...lines] = readFileSync(file, "utf8").split("\n").filter(Boolean);
    const columns = head.split(","), rows = lines.map((l) => l.split(","));
    change(rows, columns.indexOf("ordinal"));
    writeFileSync(file, [head, ...rows.map((r) => r.join(","))].join("\n") + "\n");
    return dir;
  };
  const at = (rows, ordinal) => rows[0][ordinal];
  const noOrdinal = (rows, ordinal) => { rows[0][ordinal] = ""; };
  const notANumber = (rows, ordinal) => { rows[0][ordinal] = "x"; };
  const repeated = (rows, ordinal) => { assert.equal(at(rows, ordinal), "1"); rows[1][ordinal] = "1"; };
  assert.throws(() => fromBundle(withOrdinals(noOrdinal)), /attributes without a finite integer ordinal: alpha\.alphaId \(none\)/);
  assert.throws(() => fromBundle(withOrdinals(notANumber)), /attributes without a finite integer ordinal: alpha\.alphaId \("x"\)/);
  // Two attributes of one entity at the same rank: their order, and their pos in EA, would be the CSV's own.
  assert.throws(() => fromBundle(withOrdinals(repeated)), /attributes sharing an ordinal within their entity: alpha\.alphaId and alpha\.birthDate \(1 on alpha\)/);
  // The ordinals still order the attributes of an entity, and two entities may use the same ones.
  const model = fromBundle(withOrdinals(() => {}));
  assert.deepEqual(model.elements[0].attributes.map((a) => a.name), ["alphaId", "birthDate", "givenName", "active"]);
});

test("builder data: needs[].fingerprint, refs[].entry and refConnectors[].entry are checked like rootTags", () => {
  const { g } = pair();
  const kind = builderRuntime(g.js), tail = kind === "views" ? RUNTIME_VIEWS : RUNTIME;
  const data = assertBuilderShape(g.js);
  assert.ok(data.needs.length > 0 && data.refs.length > 0 && data.refConnectors.length > 0);
  const edited = (change) => { const copy = JSON.parse(JSON.stringify(data)); change(copy); return HEAD + asciiLiteral(copy) + NECK + tail + TAIL; };
  // A prerequisite fingerprint is what binds this import to one generation of that entry: it is a sha256 fingerprint.
  for (const print of ["x", "sha256:" + "A".repeat(64), "sha256:" + "a".repeat(63), ""]) {
    assert.throws(() => assertBuilderShape(edited((d) => { d.needs[0].fingerprint = print; })), /PLAN\.needs\[0\]\.fingerprint is not a sha256 fingerprint/, print);
  }
  // A referenced entry names the owner entry of an element or a connector: an entry id, as PLAN.entry is.
  assert.throws(() => assertBuilderShape(edited((d) => { d.needs[0].entry = "EX CONCEPT"; })), /PLAN\.needs\[0\]\.entry is not an engram entry id/);
  assert.throws(() => assertBuilderShape(edited((d) => { d.refs[0].entry = ""; })), /PLAN\.refs\[0\]\.entry is not an engram entry id/);
  assert.throws(() => assertBuilderShape(edited((d) => { d.refConnectors[0].entry = "-EX-CONCEPT"; })), /PLAN\.refConnectors\[0\]\.entry is not an engram entry id/);
  // The generated data passes: the schema refuses what the generator never emits, and nothing else.
  assertBuilderShape(g.js);
});

test("canonical identity: an explicit empty engram_id is refused, only an absent one falls back to the model id", () => {
  assert.deepEqual(identityOf({ id: "x" }, "DEMO"), { entry: "DEMO", id: "x" });
  assert.deepEqual(identityOf({ id: "x", tags: {} }, "DEMO"), { entry: "DEMO", id: "x" });
  assert.deepEqual(identityOf({ id: "x", tags: { engram_id: "E1/y" } }, "DEMO"), { entry: "E1", id: "y" });
  for (const empty of ["", null, 0, false]) {
    assert.throws(() => identityOf({ id: "x", tags: { engram_id: empty } }, "DEMO"), (e) => /element x: engram_id /.test(e.message) && /is empty/.test(e.message), JSON.stringify(empty));
  }
  // Through the model and the plan: a persisted identity of "" is refused, not taken for a model id.
  const m = sample(); m.elements[2].tags = { ...m.elements[2].tags, engram_id: "" };
  assert.throws(() => generate(m), /element bo: engram_id "" is empty/);
  assert.throws(() => buildPlan(normalize(m).model), /element bo: engram_id "" is empty/);
});

test("emit-xmi: a referenced element that is an end of a created connector gets its ea_localid", () => {
  const { g } = pair();
  allOk(g);
  // Every extension model tag of an element or a connector end numbers its object: EA reads an end by that local id.
  const numbered = g.xmi.slice(0, g.xmi.indexOf("<diagrams>")).split("\n").filter((l) => l.startsWith("<model ") && !l.includes("ea_localid="));
  assert.deepEqual(numbered, []);
  // The referenced element is still not re-emitted here: it is only numbered, once, as an end.
  const ref = g.plan.elements.find((e) => e.id === "bo-alpha");
  assert.equal(ref.ref, true);
  assert.ok(Number.isInteger(ref.local));
  assert.ok(!g.xmi.includes(`<element xmi:idref="EAID_${ref.guid.replace(/-/g, "_")}"`));
  const ids = [...g.xmi.matchAll(/ea_localid="(\d+)"/g)].map((m) => m[1]);
  // One allocation, read by each created connector end that names it (bo-alpha is the target of real-1 and the source
  // of the note link nl-1), and never by a definition of its own: it is not re-emitted here.
  const endCount = count(g.plan.connectors, (c) => !c.ref && (c.src === "bo-alpha" || c.dst === "bo-alpha"));
  assert.equal(endCount, 2);
  assert.equal(count(ids, (id) => id === String(ref.local)), endCount);
  // A referenced element no created connector ends on stays out of the extension entirely.
  const untouched = g.plan.elements.filter((e) => e.ref && e.id !== "bo-alpha");
  assert.ok(untouched.length > 0);
  assert.ok(untouched.every((e) => e.local === undefined));
});
