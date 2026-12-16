// node --test scripts/sparx/test/measured-readback.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { runInMock } from "../lib/checks.mjs";
import { MOCK_ARCHIMATE, createEaMock } from "../lib/ea-mock.mjs";
import { ARCHIMATE_RELATIONS } from "../lib/model.mjs";
import { generate } from "../sparx.mjs";
import { MEASURED_CONNECTORS, measuredRun, unmeasure, withRuntime } from "./helpers-2.mjs";
import { INDEX_TYPES, allOk, archi, sample } from "./helpers.mjs";

for (const [x, base, wrong, source, target] of MEASURED_CONNECTORS) {
  test(`measured on EA 17.1, connector ArchiMate3::ArchiMate_${x}: Type ${base} and MetaType '${x}' accepted, Type ${wrong} or another MetaType refused`, () => {
    const g = generate(archi([["s", source], ["t", target]], [{ id: "c", type: x, source: "s", target: "t" }], [{ id: "d", name: "Vue", kind: "archimate", elements: ["s", "t"] }]));
    allOk(g);
    const ok = measuredRun(g);
    assert.match(ok.verdict, /^engram-sparx RESULT: OK - .* - 0 error\(s\), 0 warning\(s\)/);
    const saved = ok.mock.saved.connectors.find((c) => c.$db.Stereotype === `ArchiMate_${x}`).$db;
    assert.deepEqual([saved.Type, saved.FQStereotype, saved.MetaType], [base, `ArchiMate3::ArchiMate_${x}`, x]);
    assert.ok(ok.mock.output.includes(`INFO [measure] connector ArchiMate3::ArchiMate_${x}: Type '${base}', Stereotype 'ArchiMate_${x}', MetaType '${x}' (1)`));
    const expected = `; expected Type ${base}, Stereotype 'ArchiMate_${x}', FQStereotype 'ArchiMate3::ArchiMate_${x}', MetaType '${x}' (measured on EA 17.1; ends not compared)`;
    const on = (patch) => (k, st) => (k === "connectors" && st.Stereotype === `ArchiMate_${x}` ? { ...st, ...patch } : st);
    const read = (type, meta) => `ERROR [readback] c: is not the ArchiMate3::ArchiMate_${x} of the plan: read Type '${type}', Stereotype 'ArchiMate_${x}', FQStereotype 'ArchiMate3::ArchiMate_${x}', StereotypeEx 'ArchiMate_${x}', MetaType '${meta}', ends aggregation `;
    const wrongBase = measuredRun(g, on({ Type: wrong }));
    assert.match(wrongBase.verdict, /^engram-sparx RESULT: INCOMPLETE - .* - 1 error\(s\)/);
    assert.equal(wrongBase.errors.length, 1);
    assert.ok(wrongBase.errors[0].startsWith(read(wrong, x)) && wrongBase.errors[0].endsWith(expected), wrongBase.errors[0]);
    const wrongMeta = measuredRun(g, on({ MetaType: `ArchiMate_${x}` }));
    assert.equal(wrongMeta.errors.length, 1);
    assert.ok(wrongMeta.errors[0].startsWith(read(base, `ArchiMate_${x}`)) && wrongMeta.errors[0].endsWith(expected), wrongMeta.errors[0]);
    // Same base, short stereotype and MetaType, but from another profile (or none qualified): not the plan's connector.
    for (const fq of [`Autre::ArchiMate_${x}`, ""]) {
      const otherProfile = measuredRun(g, on({ FQStereotype: fq }));
      assert.match(otherProfile.verdict, /^engram-sparx RESULT: INCOMPLETE - .* - 1 error\(s\)/);
      assert.equal(otherProfile.errors.length, 1);
      const prefix = `ERROR [readback] c: is not the ArchiMate3::ArchiMate_${x} of the plan: read Type '${base}', Stereotype 'ArchiMate_${x}', FQStereotype '${fq}', StereotypeEx 'ArchiMate_${x}', MetaType '${x}', ends aggregation `;
      assert.ok(otherProfile.errors[0].startsWith(prefix) && otherProfile.errors[0].endsWith(expected), otherProfile.errors[0]);
    }
  });
}

// V8 (2026-12-15): the 24 view sets imported into a disposable EA 17.1 repository and read back. The sets were
// INCOMPLETE only because the runtime expected the bases assumed before (Class, a Dependency for the influence): the
// behaviour types read back as Activity, the business interface as Interface, the influence as ControlFlow.
test("V8 (2026-12-15): the read-back patterns of the workstation pass with the measured tables, and failed with the runtime before them", () => {
  const elements = [["bp", "BusinessProcess"], ["bf", "BusinessFunction"], ["bs", "BusinessService"], ["vs", "ValueStream"], ["bi", "BusinessInterface"],
    ["ba", "BusinessActor"], ["br", "BusinessRole"], ["dr", "Driver"], ["go", "Goal"]];
  const connectors = [{ id: "inf", type: "Influence", source: "dr", target: "go" }, { id: "asg", type: "Assignment", source: "ba", target: "br" }];
  const g = generate(archi(elements, connectors, [{ id: "d", name: "Vue", kind: "archimate", elements: elements.map(([id]) => id) }]));
  allOk(g);
  // The mock stores what V8 read: Activity, Interface, Class; ControlFlow for the influence, Association for the assignment.
  const workstation = createEaMock({});
  const ok = runInMock(g.js, { mock: workstation });
  assert.match(ok.verdict, /^engram-sparx RESULT: OK - .* - 0 error\(s\), 0 warning\(s\)/);
  const info = workstation.output.filter((l) => l.startsWith("INFO [measure] "));
  for (const line of [
    "INFO [measure] element ArchiMate3::ArchiMate_BusinessProcess: Type 'Activity', Stereotype 'ArchiMate_BusinessProcess', MetaType 'BusinessProcess' (1)",
    "INFO [measure] element ArchiMate3::ArchiMate_ValueStream: Type 'Activity', Stereotype 'ArchiMate_ValueStream', MetaType 'ValueStream' (1)",
    "INFO [measure] element ArchiMate3::ArchiMate_BusinessInterface: Type 'Interface', Stereotype 'ArchiMate_BusinessInterface', MetaType 'BusinessInterface' (1)",
    "INFO [measure] connector ArchiMate3::ArchiMate_Influence: Type 'ControlFlow', Stereotype 'ArchiMate_Influence', MetaType 'Influence' (1)",
    "INFO [measure] connector ArchiMate3::ArchiMate_Assignment: Type 'Association', Stereotype 'ArchiMate_Assignment', MetaType 'Assignment' (1)",
  ]) assert.ok(info.includes(line), line + "\n" + info.join("\n"));
  // The runtime before V8 (the fourteen element types, the influence and the assignment not measured), on the same
  // repository: the workstation's errors, one per behaviour element, the interface and the influence; the assignment, read as
  // an Association, one of the bases the plan lists, passed.
  const v8 = [...INDEX_TYPES, "Assignment", "Influence"];
  const before = createEaMock({});
  const old = runInMock(withRuntime(g.js, unmeasure(v8)), { mock: before });
  assert.match(old.verdict, /^engram-sparx RESULT: INCOMPLETE - .* - 6 error\(s\)/);
  const errs = before.output.filter((l) => l.startsWith("ERROR"));
  const element = (id, x, base) => `ERROR [readback] ${id}: is not the ArchiMate3::ArchiMate_${x} of the plan: read Type '${base}', Stereotype 'ArchiMate_${x}', FQStereotype 'ArchiMate3::ArchiMate_${x}', StereotypeEx 'ArchiMate_${x}', MetaType '${x}'; expected Type Class, Stereotype 'ArchiMate_${x}', FQStereotype 'ArchiMate3::ArchiMate_${x}' (unmeasured on EA 17.1)`;
  assert.deepEqual(errs.filter((l) => !l.includes(" inf: ")), [element("bp", "BusinessProcess", "Activity"), element("bf", "BusinessFunction", "Activity"),
    element("bs", "BusinessService", "Activity"), element("vs", "ValueStream", "Activity"), element("bi", "BusinessInterface", "Interface")]);
  assert.deepEqual(errs.filter((l) => l.includes(" inf: ")), ["ERROR [readback] inf: is not the ArchiMate3::ArchiMate_Influence of the plan: read Type 'ControlFlow', Stereotype 'ArchiMate_Influence', FQStereotype 'ArchiMate3::ArchiMate_Influence', StereotypeEx 'ArchiMate_Influence', MetaType 'Influence', ends aggregation 0 / 0; expected Type Dependency, Stereotype 'ArchiMate_Influence', FQStereotype 'ArchiMate3::ArchiMate_Influence' (unmeasured on EA 17.1; ends not compared)"]);
  // ... and the import it left verifies under the measured tables: OK, nothing changed.
  const snapshot = before.snapshot();
  assert.match(runInMock(g.js, { mock: before, globals: { ENGRAM_SPARX_VERIFY: true } }).verdict, /^engram-sparx VERIFY: OK - .* - 0 error\(s\), 0 warning\(s\) .* - nothing was changed - \d+ ms$/);
  assert.equal(before.snapshot(), snapshot);
  // Measured now: a BusinessProcess read as the Class assumed before is refused, with the measured expectation.
  const patched = (kind, stereotype, patch) => measuredRun(g, (k, st) => (k === kind && st.Stereotype === stereotype ? { ...st, ...patch } : st));
  const asClass = patched("elements", "ArchiMate_BusinessProcess", { Type: "Class" });
  assert.match(asClass.verdict, /^engram-sparx RESULT: INCOMPLETE - .* - 1 error\(s\)/);
  assert.deepEqual(asClass.errors, ["ERROR [readback] bp: is not the ArchiMate3::ArchiMate_BusinessProcess of the plan: read Type 'Class', Stereotype 'ArchiMate_BusinessProcess', FQStereotype 'ArchiMate3::ArchiMate_BusinessProcess', StereotypeEx 'ArchiMate_BusinessProcess', MetaType 'BusinessProcess'; expected Type Activity, Stereotype 'ArchiMate_BusinessProcess', FQStereotype 'ArchiMate3::ArchiMate_BusinessProcess', MetaType 'BusinessProcess' (measured on EA 17.1)"]);
  // An Activity with the MetaType of another behaviour type is not the plan's BusinessProcess.
  assert.match(patched("elements", "ArchiMate_BusinessProcess", { MetaType: "BusinessFunction" }).verdict, /^engram-sparx RESULT: INCOMPLETE - .* - 1 error\(s\)/);
  // The influence and the assignment: their measured base only, the bases the plan lists are refused now.
  const influence = patched("connectors", "ArchiMate_Influence", { Type: "Dependency" });
  assert.equal(influence.errors.length, 1);
  assert.ok(influence.errors[0].endsWith("; expected Type ControlFlow, Stereotype 'ArchiMate_Influence', FQStereotype 'ArchiMate3::ArchiMate_Influence', MetaType 'Influence' (measured on EA 17.1; ends not compared)"), influence.errors[0]);
  const assignment = patched("connectors", "ArchiMate_Assignment", { Type: "Dependency" });
  assert.equal(assignment.errors.length, 1);
  assert.ok(assignment.errors[0].endsWith("; expected Type Association, Stereotype 'ArchiMate_Assignment', FQStereotype 'ArchiMate3::ArchiMate_Assignment', MetaType 'Assignment' (measured on EA 17.1; ends not compared)"), assignment.errors[0]);
});

test("unmeasured on EA 17.1: an ArchiMate3 type not in the measured tables keeps the tolerant check, marked unmeasured", () => {
  // Since V8 (2026-12-15) every ArchiMate type of the contract is measured; the tolerant path stays for a type not in
  // the tables (Representation, outside the contract, and any type added later). It is exercised here on a runtime with
  // Goal, the assignment and the influence taken out of the tables.
  assert.deepEqual(ARCHIMATE_RELATIONS.elements.filter((x) => !(x in MOCK_ARCHIMATE.measuredElements)), []);
  assert.deepEqual(ARCHIMATE_RELATIONS.relations.filter((x) => !MEASURED_CONNECTORS.some(([m]) => m === x)), []);
  const tolerant = unmeasure(["Goal", "Assignment", "Influence"]);
  const added = INDEX_TYPES.map((t, i) => ["n" + i, t]);
  const elements = [...added, ["c1", "ApplicationComponent"], ["f1", "ApplicationFunction"]];
  const connectors = [{ id: "inf", type: "Influence", source: "n10", target: "n12" }, { id: "assign", type: "Assignment", source: "c1", target: "f1" }];
  const g = generate(archi(elements, connectors, [{ id: "d", name: "Vue", kind: "archimate", elements: elements.map(([id]) => id) }]));
  allOk(g);
  const js = withRuntime(g.js, tolerant);
  const run = (persist) => {
    const r = runInMock(js, persist ? { persist } : {});
    return { verdict: r.verdict, errors: r.mock.output.filter((l) => l.startsWith("ERROR")) };
  };
  const on = (kind, stereotype, patch) => (k, st) => (k === kind && st.Stereotype === stereotype ? { ...st, ...patch } : st);
  const both = (a, b) => (k, st) => b(k, a(k, st));
  // The influence as the plan lists it (a Dependency), the MetaType not compared: accepted.
  const influenceAsPlan = on("connectors", "ArchiMate_Influence", { Type: "Dependency" });
  assert.match(run(influenceAsPlan).verdict, /^engram-sparx RESULT: OK - .* - 0 error\(s\), 0 warning\(s\)/);
  assert.match(run(both(influenceAsPlan, on("connectors", "ArchiMate_Influence", { MetaType: "" }))).verdict, /^engram-sparx RESULT: OK /);
  // As EA stores it (ControlFlow), outside the plan's list: refused, marked unmeasured.
  const drift = run();
  assert.equal(drift.errors.length, 1);
  assert.ok(drift.errors[0].endsWith("; expected Type Dependency, Stereotype 'ArchiMate_Influence', FQStereotype 'ArchiMate3::ArchiMate_Influence' (unmeasured on EA 17.1; ends not compared)"), drift.errors[0]);
  // Goal: any base the plan lists (Class), the MetaType not compared; another base refused, marked unmeasured.
  assert.match(run(both(influenceAsPlan, on("elements", "ArchiMate_Goal", { MetaType: "Other" }))).verdict, /^engram-sparx RESULT: OK /);
  const goal = run(both(influenceAsPlan, on("elements", "ArchiMate_Goal", { Type: "Activity" })));
  assert.equal(goal.errors.length, 1);
  assert.ok(goal.errors[0].endsWith("; expected Type Class, Stereotype 'ArchiMate_Goal', FQStereotype 'ArchiMate3::ArchiMate_Goal' (unmeasured on EA 17.1)"), goal.errors[0]);
  // The assignment: every base the plan lists stays accepted, the MetaType not compared.
  for (const patch of [{ MetaType: "" }, { Type: "Dependency", MetaType: "Other" }]) {
    assert.match(run(both(influenceAsPlan, on("connectors", "ArchiMate_Assignment", patch))).verdict, /^engram-sparx RESULT: OK /);
  }
  // A base outside the plan's list is refused, and the message marks the type as unmeasured.
  const assign = run(both(influenceAsPlan, on("connectors", "ArchiMate_Assignment", { Type: "Generalization" })));
  assert.equal(assign.errors.length, 1);
  assert.ok(assign.errors[0].endsWith("; expected Type Dependency or Association, Stereotype 'ArchiMate_Assignment', FQStereotype 'ArchiMate3::ArchiMate_Assignment' (unmeasured on EA 17.1; ends not compared)"), assign.errors[0]);
  // ... and so is the same short stereotype from another profile, or none qualified.
  for (const fq of ["Autre::ArchiMate_Assignment", ""]) {
    const other = run(both(influenceAsPlan, on("connectors", "ArchiMate_Assignment", { FQStereotype: fq })));
    assert.equal(other.errors.length, 1);
    assert.ok(other.errors[0].includes(`FQStereotype '${fq}'`) && other.errors[0].endsWith("(unmeasured on EA 17.1; ends not compared)"), other.errors[0]);
  }
  // The other types of the set keep their measured check on that runtime: a BusinessProcess as a Class is refused.
  const bp = run(both(influenceAsPlan, on("elements", "ArchiMate_BusinessProcess", { Type: "Class" })));
  assert.equal(bp.errors.length, 1);
  assert.ok(bp.errors[0].endsWith("MetaType 'BusinessProcess' (measured on EA 17.1)"), bp.errors[0]);
  // Plain UML keeps its message, with no measured / unmeasured mark: it is not an ArchiMate3 profile type.
  const erd = generate(sample());
  const plain = measuredRun(erd, (k, st) => (k === "elements" && st.Name === "entite" ? { ...st, Type: "Object" } : st));
  assert.deepEqual(plain.errors, ["ERROR [readback] en: is not the Class of the plan: read Type 'Object', Stereotype 'entity', FQStereotype '', StereotypeEx '', MetaType 'Class'; expected Type Class, Stereotype 'entity'"]);
  // ... and its qualified stereotype is not compared, as before.
  assert.match(measuredRun(erd, (k, st) => (k === "elements" && st.Name === "entite" ? { ...st, FQStereotype: "Autre::entity" } : st)).verdict, /^engram-sparx RESULT: OK /);
});
