// node --test scripts/sparx/test/measured-types.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { runInMock } from "../lib/checks.mjs";
import { MOCK_ARCHIMATE, createEaMock } from "../lib/ea-mock.mjs";
import { RUNTIME, TAIL } from "../lib/emit-builder.mjs";
import { ARCHIMATE_RELATIONS } from "../lib/model.mjs";
import { generate } from "../sparx.mjs";
import { MEASURED_CONNECTORS, MEASURED_ELEMENTS, measuredRun, runtimeTable, unmeasure } from "./helpers-2.mjs";
import { allOk, archi } from "./helpers.mjs";

test("EA 17.1 base types measured on the v4 import (2026-12-12): Component, Activity, a Realization read as a Dependency; read and expected values in every type error; INFO measure lines", () => {
  const elements = [["ac", "ApplicationComponent"], ["af", "ApplicationFunction"], ["do", "DataObject"], ["pr", "Principle"], ["bo", "BusinessObject"]];
  const connectors = [
    { id: "real-pr", type: "Realization", source: "do", target: "pr" }, { id: "real-bo", type: "Realization", source: "do", target: "bo" },
    { id: "assign", type: "Assignment", source: "ac", target: "af" }, { id: "assoc", type: "Association", source: "bo", target: "do" },
  ];
  const g = generate(archi(elements, connectors, [{ id: "d", name: "Vue", kind: "archimate", elements: elements.map(([id]) => id) }]));
  allOk(g);
  // The mock stores what EA 17.1 was measured to store: Component, Activity, a Realization as a Dependency.
  const mock = createEaMock({});
  const r = runInMock(g.js, { mock });
  assert.match(r.verdict, /^engram-sparx RESULT: OK - .* - 0 error\(s\), 0 warning\(s\)/);
  const types = Object.fromEntries(mock.saved.elements.map((e) => [e.$db.Name, e.$db.Type]));
  assert.deepEqual([types.ac, types.af, types.do], ["Component", "Activity", "Class"]);
  // One INFO line per distinct (kind, creation type, Type, Stereotype, MetaType), with its count.
  const info = mock.output.filter((l) => l.startsWith("INFO [measure] "));
  assert.ok(info.includes("INFO [measure] element ArchiMate3::ArchiMate_ApplicationComponent: Type 'Component', Stereotype 'ArchiMate_ApplicationComponent', MetaType 'ApplicationComponent' (1)"), info.join("\n"));
  assert.ok(info.includes("INFO [measure] connector ArchiMate3::ArchiMate_Realization: Type 'Dependency', Stereotype 'ArchiMate_Realization', MetaType 'Realization' (2)"), info.join("\n"));
  assert.equal(info.length, new Set(info).size);
  assert.equal(info.length, elements.length + 3); // five element types, three connector types
  // The PLAN bases alone (the v4 expectations for these types: a Class, a Realisation), no measured table, on the same
  // repository: the three error patterns of the workstation, now with the values read and the values expected.
  const v4 = RUNTIME.replace(/var MEASURED_ELEMENT = \{[\s\S]*?\n\};/, "var MEASURED_ELEMENT = {};").replace(/var MEASURED_CONNECTOR = \{[\s\S]*?\n\};/, "var MEASURED_CONNECTOR = {};");
  assert.ok(v4.includes("var MEASURED_ELEMENT = {};") && v4.includes("var MEASURED_CONNECTOR = {};"));
  const asV4 = (js) => js.slice(0, js.length - (RUNTIME + TAIL).length) + v4 + TAIL;
  const workstation = createEaMock({});
  const old = runInMock(asV4(g.js), { mock: workstation });
  assert.match(old.verdict, /^engram-sparx RESULT: INCOMPLETE - .* - 4 error\(s\)/);
  const errs = workstation.output.filter((l) => l.startsWith("ERROR"));
  assert.ok(errs.includes("ERROR [readback] ac: is not the ArchiMate3::ArchiMate_ApplicationComponent of the plan: read Type 'Component', Stereotype 'ArchiMate_ApplicationComponent', FQStereotype 'ArchiMate3::ArchiMate_ApplicationComponent', StereotypeEx 'ArchiMate_ApplicationComponent', MetaType 'ApplicationComponent'; expected Type Class, Stereotype 'ArchiMate_ApplicationComponent', FQStereotype 'ArchiMate3::ArchiMate_ApplicationComponent' (unmeasured on EA 17.1)"), errs.join("\n"));
  assert.ok(errs.some((l) => /^ERROR \[readback\] af: is not the ArchiMate3::ArchiMate_ApplicationFunction of the plan: read Type 'Activity', /.test(l)));
  assert.ok(errs.includes("ERROR [readback] real-pr: is not the ArchiMate3::ArchiMate_Realization of the plan: read Type 'Dependency', Stereotype 'ArchiMate_Realization', FQStereotype 'ArchiMate3::ArchiMate_Realization', StereotypeEx 'ArchiMate_Realization', MetaType 'Realization', ends aggregation 0 / 0; expected Type Realisation, Stereotype 'ArchiMate_Realization', FQStereotype 'ArchiMate3::ArchiMate_Realization' (unmeasured on EA 17.1; ends not compared)"), errs.join("\n"));
  // ... and the import it made verifies under the measured expectations: OK, nothing changed, the measure lines.
  const before = workstation.snapshot(), n = workstation.output.length;
  const v = runInMock(g.js, { mock: workstation, globals: { ENGRAM_SPARX_VERIFY: true } });
  assert.match(v.verdict, /^engram-sparx VERIFY: OK - .* - 0 error\(s\), 0 warning\(s\) .* - nothing was changed - \d+ ms$/);
  assert.equal(workstation.snapshot(), before);
  assert.ok(workstation.output.slice(n).includes("INFO [measure] connector ArchiMate3::ArchiMate_Realization: Type 'Dependency', Stereotype 'ArchiMate_Realization', MetaType 'Realization' (2)"));
  // A measured type is accepted with its measured base, its MetaType and the exact stereotypes of the plan only:
  // anything else is an error that shows what was read and what was expected.
  const stored = (patch) => runInMock(g.js, { persist: (k, st) => (k === "connectors" && st.Stereotype === "ArchiMate_Realization" ? { ...st, ...patch } : st) });
  const realization = "; expected Type Dependency, Stereotype 'ArchiMate_Realization', FQStereotype 'ArchiMate3::ArchiMate_Realization', MetaType 'Realization' (measured on EA 17.1; ends not compared)";
  const other = stored({ Type: "Abstraction" });
  assert.ok(other.mock.output.includes("ERROR [readback] real-pr: is not the ArchiMate3::ArchiMate_Realization of the plan: read Type 'Abstraction', Stereotype 'ArchiMate_Realization', FQStereotype 'ArchiMate3::ArchiMate_Realization', StereotypeEx 'ArchiMate_Realization', MetaType 'Realization', ends aggregation 0 / 0" + realization), other.mock.output.filter((l) => /^ERROR/.test(l)).join("\n"));
  assert.match(stored({ FQStereotype: "Autre::ArchiMate_Realization" }).verdict, /^engram-sparx RESULT: INCOMPLETE .* read Type 'Dependency', Stereotype 'ArchiMate_Realization', FQStereotype 'Autre::ArchiMate_Realization'/);
  // Narrowed: the bases the plan lists (Realisation) and the earlier candidates (Realization) are refused now.
  assert.match(stored({ Type: "Realisation" }).verdict, /^engram-sparx RESULT: INCOMPLETE .* read Type 'Realisation', /);
  assert.match(stored({ Type: "Realization" }).verdict, /^engram-sparx RESULT: INCOMPLETE .* read Type 'Realization', /);
  assert.match(stored({ MetaType: "ArchiMate_Realization" }).verdict, /^engram-sparx RESULT: INCOMPLETE .* MetaType 'ArchiMate_Realization', /);
  // Refused with read and expected values: a Dependency without the ArchiMate_Realization stereotypes (none, or those of
  // another relationship), a Component without the ApplicationComponent stereotype, an Activity without the
  // ApplicationFunction stereotype.
  const refused = (persist, id, read, expected) => {
    const r = runInMock(g.js, { persist });
    assert.match(r.verdict, /^engram-sparx RESULT: INCOMPLETE /);
    const line = r.mock.output.find((l) => l.startsWith(`ERROR [readback] ${id}: `)) ?? "";
    assert.ok(line.includes(read) && line.endsWith(expected), `${id}\n${line}`);
  };
  refused((k, st) => (k === "connectors" && st.Stereotype === "ArchiMate_Realization" ? { ...st, Type: "Dependency", Stereotype: "", FQStereotype: "" } : st),
    "real-pr", "is not the ArchiMate3::ArchiMate_Realization of the plan: read Type 'Dependency', Stereotype '', FQStereotype '', ", realization);
  refused((k, st) => (k === "connectors" && st.Stereotype === "ArchiMate_Realization" ? { ...st, Type: "Dependency", Stereotype: "ArchiMate_Flow", FQStereotype: "ArchiMate3::ArchiMate_Flow" } : st),
    "real-pr", "read Type 'Dependency', Stereotype 'ArchiMate_Flow', FQStereotype 'ArchiMate3::ArchiMate_Flow', ", realization);
  refused((k, st) => (k === "connectors" && st.Stereotype === "ArchiMate_Realization" ? { ...st, Type: "Dependency", FQStereotype: "" } : st),
    "real-pr", "read Type 'Dependency', Stereotype 'ArchiMate_Realization', FQStereotype '', ", realization);
  const component = "; expected Type Component, Stereotype 'ArchiMate_ApplicationComponent', FQStereotype 'ArchiMate3::ArchiMate_ApplicationComponent', MetaType 'ApplicationComponent' (measured on EA 17.1)";
  const activity = "; expected Type Activity, Stereotype 'ArchiMate_ApplicationFunction', FQStereotype 'ArchiMate3::ArchiMate_ApplicationFunction', MetaType 'ApplicationFunction' (measured on EA 17.1)";
  refused((k, st) => (k === "elements" && st.Name === "ac" ? { ...st, Type: "Component", Stereotype: "" } : st),
    "ac", "is not the ArchiMate3::ArchiMate_ApplicationComponent of the plan: read Type 'Component', Stereotype '', ", component);
  refused((k, st) => (k === "elements" && st.Name === "af" ? { ...st, Type: "Activity", Stereotype: "" } : st),
    "af", "is not the ArchiMate3::ArchiMate_ApplicationFunction of the plan: read Type 'Activity', Stereotype '', ", activity);
  // ... and each under another stereotype: a Component as an ApplicationFunction, an Activity as an ApplicationComponent.
  refused((k, st) => (k === "elements" && st.Name === "ac" ? { ...st, Type: "Component", Stereotype: "ArchiMate_ApplicationFunction" } : st),
    "ac", "read Type 'Component', Stereotype 'ArchiMate_ApplicationFunction', ", component);
  refused((k, st) => (k === "elements" && st.Name === "af" ? { ...st, Type: "Activity", Stereotype: "ArchiMate_ApplicationComponent" } : st),
    "af", "read Type 'Activity', Stereotype 'ArchiMate_ApplicationComponent', ", activity);
  // A Component is accepted for an ApplicationComponent only; a Class, the plan's base, is refused for it now.
  const bo = runInMock(g.js, { persist: (k, st) => (k === "elements" && st.Name === "bo" ? { ...st, Type: "Component" } : st) });
  assert.match(bo.verdict, /^engram-sparx RESULT: INCOMPLETE .* bo: is not the ArchiMate3::ArchiMate_BusinessObject of the plan: read Type 'Component', /);
  refused((k, st) => (k === "elements" && st.Name === "ac" ? { ...st, Type: "Class" } : st), "ac", "read Type 'Class', Stereotype 'ArchiMate_ApplicationComponent', ", component);
  // The Assignment is measured since V8 (2026-12-15): an Association with MetaType 'Assignment' only; the MetaType is compared.
  const assignment = (patch) => runInMock(g.js, { persist: (k, st) => (k === "connectors" && st.Stereotype === "ArchiMate_Assignment" ? { ...st, ...patch } : st) }).verdict;
  assert.match(assignment({ Type: "Association", MetaType: "Assignment" }), /^engram-sparx RESULT: OK /);
  assert.match(assignment({ Type: "Association", MetaType: "" }), /^engram-sparx RESULT: INCOMPLETE .* assign: is not the ArchiMate3::ArchiMate_Assignment of the plan: read Type 'Association', /);
  assert.match(assignment({ Type: "Dependency" }), /^engram-sparx RESULT: INCOMPLETE .* assign: is not the ArchiMate3::ArchiMate_Assignment of the plan: read Type 'Dependency', /);
});

test("the measured tables of the runtime: every ArchiMate type of the contract, 29 element and 11 connector types, as the tests list them", () => {
  const elements = runtimeTable("MEASURED_ELEMENT"), connectors = runtimeTable("MEASURED_CONNECTOR");
  const expect = (rows) => Object.fromEntries(rows.map(([x, base]) => [`ArchiMate3::ArchiMate_${x}`, { base, metaType: x }]));
  assert.deepEqual(elements, expect(MEASURED_ELEMENTS));
  assert.deepEqual(connectors, expect(MEASURED_CONNECTORS));
  // Since V8 (2026-12-15) the whole contract is measured: no ArchiMate type of the contract keeps the tolerant check.
  assert.deepEqual(Object.keys(elements).sort(), ARCHIMATE_RELATIONS.elements.map((x) => `ArchiMate3::ArchiMate_${x}`).sort());
  assert.deepEqual(Object.keys(connectors).sort(), ARCHIMATE_RELATIONS.relations.map((x) => `ArchiMate3::ArchiMate_${x}`).sort());
  assert.deepEqual([Object.keys(elements).length, Object.keys(connectors).length], [29, 11]);
  // The MetaType is the concept name in every case measured; the bases are the four element and four connector bases read.
  assert.deepEqual([...new Set(Object.values(elements).map((m) => m.base))].sort(), ["Activity", "Boundary", "Class", "Component", "Interface"]);
  assert.deepEqual([...new Set(Object.values(connectors).map((m) => m.base))].sort(), ["Association", "ControlFlow", "Dependency", "Generalization"]);
  // The V8 entries are marked so in the runtime.
  assert.ok(RUNTIME.includes("/* measured on EA 17.1 (V8, 2026-12-15): the fourteen types added for the V8 view sets */"));
  assert.ok(RUNTIME.includes("/* measured on EA 17.1 (V8, 2026-12-15) */"));
  // The helper that builds a runtime with types taken out of the tables leaves a valid runtime with exactly those out.
  const partial = unmeasure(["Goal", "Outcome", "Influence"]);
  assert.deepEqual(Object.keys(runtimeTable("MEASURED_ELEMENT", partial)).length, 27);
  assert.deepEqual(Object.keys(runtimeTable("MEASURED_CONNECTOR", partial)).length, 10);
});

test("the EA mock stores exactly the base types measured on EA 17.1; Representation, outside the contract, as assumed", () => {
  assert.deepEqual(MOCK_ARCHIMATE.measuredElements, Object.fromEntries(MEASURED_ELEMENTS.map(([x, base]) => [x, base])));
  const measuredConnectors = Object.fromEntries(MEASURED_CONNECTORS.map(([x, base]) => [x, base]));
  assert.deepEqual(MOCK_ARCHIMATE.connectors, measuredConnectors);
  assert.deepEqual(MOCK_ARCHIMATE.unmeasuredElements, ["Representation"]);
});

for (const [x, base, wrong] of MEASURED_ELEMENTS) {
  test(`measured on EA 17.1, element ArchiMate3::ArchiMate_${x}: Type ${base} and MetaType '${x}' accepted, Type ${wrong} or another MetaType refused`, () => {
    const g = generate(archi([["e", x]], [], [{ id: "d", name: "Vue", kind: "archimate", elements: ["e"] }]));
    allOk(g);
    const ok = measuredRun(g);
    assert.match(ok.verdict, /^engram-sparx RESULT: OK - .* - 0 error\(s\), 0 warning\(s\)/);
    const saved = ok.mock.saved.elements.find((el) => el.$db.Name === "e").$db;
    assert.deepEqual([saved.Type, saved.Stereotype, saved.FQStereotype, saved.MetaType], [base, `ArchiMate_${x}`, `ArchiMate3::ArchiMate_${x}`, x]);
    assert.ok(ok.mock.output.includes(`INFO [measure] element ArchiMate3::ArchiMate_${x}: Type '${base}', Stereotype 'ArchiMate_${x}', MetaType '${x}' (1)`));
    const expected = `; expected Type ${base}, Stereotype 'ArchiMate_${x}', FQStereotype 'ArchiMate3::ArchiMate_${x}', MetaType '${x}' (measured on EA 17.1)`;
    const wrongBase = measuredRun(g, (k, st) => (k === "elements" && st.Name === "e" ? { ...st, Type: wrong } : st));
    assert.match(wrongBase.verdict, /^engram-sparx RESULT: INCOMPLETE - .* - 1 error\(s\)/);
    assert.deepEqual(wrongBase.errors, [`ERROR [readback] e: is not the ArchiMate3::ArchiMate_${x} of the plan: read Type '${wrong}', Stereotype 'ArchiMate_${x}', FQStereotype 'ArchiMate3::ArchiMate_${x}', StereotypeEx 'ArchiMate_${x}', MetaType '${x}'${expected}`]);
    const wrongMeta = measuredRun(g, (k, st) => (k === "elements" && st.Name === "e" ? { ...st, MetaType: `ArchiMate_${x}` } : st));
    assert.deepEqual(wrongMeta.errors, [`ERROR [readback] e: is not the ArchiMate3::ArchiMate_${x} of the plan: read Type '${base}', Stereotype 'ArchiMate_${x}', FQStereotype 'ArchiMate3::ArchiMate_${x}', StereotypeEx 'ArchiMate_${x}', MetaType 'ArchiMate_${x}'${expected}`]);
    // Same base, short stereotype and MetaType, but from another profile (or none qualified): not the plan's element.
    for (const fq of [`Autre::ArchiMate_${x}`, ""]) {
      const otherProfile = measuredRun(g, (k, st) => (k === "elements" && st.Name === "e" ? { ...st, FQStereotype: fq } : st));
      assert.match(otherProfile.verdict, /^engram-sparx RESULT: INCOMPLETE - .* - 1 error\(s\)/);
      assert.deepEqual(otherProfile.errors, [`ERROR [readback] e: is not the ArchiMate3::ArchiMate_${x} of the plan: read Type '${base}', Stereotype 'ArchiMate_${x}', FQStereotype '${fq}', StereotypeEx 'ArchiMate_${x}', MetaType '${x}'${expected}`]);
    }
  });
}
