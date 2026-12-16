// Shared helpers of the loader tests.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { runInMock } from "../lib/checks.mjs";
import { HEAD, NECK, RUNTIME, TAIL, asciiLiteral } from "../lib/emit-builder.mjs";
import { fromBundle } from "../lib/from-bundle.mjs";
import { generate } from "../sparx.mjs";
import { SOURCE as TABLE_SOURCE } from "../tools/archimate32-relations.mjs";
import { entry, scratch } from "./helpers.mjs";

// The two pinned Archi files (relationships.xml, relationships-keys.xml), read from SPARX_ARCHI_DIR only: the test
// that uses them is skipped, its reason printed, when the variable is unset, and nothing is ever downloaded. Set, the
// directory must hold both files: a missing one is named.
export const ARCHI_SKIP = process.env.SPARX_ARCHI_DIR ? false
  : `SPARX_ARCHI_DIR is unset: put ${TABLE_SOURCE.path} and ${TABLE_SOURCE.keysPath} of archimatetool/archi at commit ${TABLE_SOURCE.commit} in one directory and set SPARX_ARCHI_DIR to it`;
export const pinnedArchi = (path) => {
  const dir = String(process.env.SPARX_ARCHI_DIR);
  const missing = [TABLE_SOURCE.path, TABLE_SOURCE.keysPath].map((p) => join(dir, p.split("/").pop())).filter((f) => !existsSync(f));
  if (missing.length) throw new Error(`SPARX_ARCHI_DIR is set (${dir}) but does not hold ${missing.join(", ")}: put both pinned files there`);
  return readFileSync(join(dir, path.split("/").pop()));
};

// A small dossier of views for the tests below: one view, three ArchiMate elements, two relations, a layout.
export const viewDossier = (name = "dossier") => {
  const dir = scratch(), views = join(dir, name, "views"), layouts = join(dir, "layouts");
  mkdirSync(views, { recursive: true }); mkdirSync(layouts);
  const view = { id: "flux", title: "Les flux", elements: [{ id: "ac", type: "ApplicationComponent", name: "Core", parent: null }, { id: "af", type: "ApplicationFunction", name: "Standardisation", parent: null }, { id: "do", type: "DataObject", name: "Person", parent: null }],
    relations: [{ id: "flow", type: "Flow", source: "ac", target: "af" }, { id: "acc", type: "Access", source: "af", target: "do", accessMode: "read" }] };
  const nodes = [{ id: "ac", x: 0, y: 0, w: 120, h: 60 }, { id: "af", x: 300, y: 200, w: 120, h: 60 }, { id: "do", x: 0, y: 400, w: 120, h: 60 }];
  writeFileSync(join(views, "flux.json"), JSON.stringify(view));
  return { dir, views, layouts, view, nodes, writeView: (v) => writeFileSync(join(views, "flux.json"), JSON.stringify(v)), writeLayout: (l, file = "flux.layout.json") => writeFileSync(join(layouts, file), JSON.stringify(l)) };
};

// ---- First import on EA 17.1 (2026-12-12) ----

// The root package a builder created, as committed, and its notes.
export const rootOf = (mock) => mock.since("packages")[0];

// EA 17.1 (2026-12-12): Repository.RefreshModelView closed the scripting console and ended the script (lot transfer-v3:
// no result line, no result in the notes). These calls end the console; no builder, no tool makes them.
export const CONSOLE_CLOSERS = /\b(RefreshModelView|ReloadPackage|RefreshOpenDiagrams|OpenDiagram)\b/;

export const COUNT_JS = new URL("../tools/count.js", import.meta.url);

// Measured on EA 17.1 (imports of 2026-12-12 and 2026-12-13): the Element.Type / Connector.Type and the MetaType EA stores for each
// ArchiMate3 creation type (Stereotype ArchiMate_<X>, FQStereotype ArchiMate3::ArchiMate_<X>, MetaType <X>). One test per
// type: the exact base is accepted, a wrong base (for the narrowed ones, a base the check accepted before) and a wrong
// MetaType are refused, with the values expected.
export const MEASURED_ELEMENTS = [
  ["Grouping", "Boundary", "Class"], ["BusinessObject", "Class", "Boundary"], ["DataObject", "Class", "Boundary"], ["Gap", "Class", "Boundary"],
  ["Assessment", "Class", "Boundary"], ["Principle", "Class", "Boundary"], ["Constraint", "Class", "Boundary"], ["Contract", "Class", "Boundary"],
  ["ApplicationComponent", "Component", "Class"], ["ApplicationFunction", "Activity", "Class"],
  // Lot transfer-v6 (2026-12-13): EX-APP 10h04, EX-MIG 10h14. The wrong base is the one assumed before for
  // ApplicationInterface and ImplementationEvent; for Plateau, WorkPackage and Deliverable the assumed Class was confirmed.
  ["ApplicationInterface", "Interface", "Class"], ["Plateau", "Class", "Boundary"], ["WorkPackage", "Class", "Boundary"],
  ["Deliverable", "Class", "Boundary"], ["ImplementationEvent", "Activity", "Class"],
  // V8 (2026-12-15), the 24 view sets in a disposable repository: the fourteen types added for the V8 view
  // sets. The wrong base is the one assumed before (Class) for the behaviour types and the interface; Boundary for the
  // others, whose assumed Class was confirmed.
  ["BusinessProcess", "Activity", "Class"], ["BusinessFunction", "Activity", "Class"], ["BusinessService", "Activity", "Class"],
  ["ValueStream", "Activity", "Class"], ["BusinessInterface", "Interface", "Class"], ["BusinessActor", "Class", "Boundary"],
  ["BusinessRole", "Class", "Boundary"], ["BusinessCollaboration", "Class", "Boundary"], ["Capability", "Class", "Boundary"],
  ["Value", "Class", "Boundary"], ["Driver", "Class", "Boundary"], ["Stakeholder", "Class", "Boundary"], ["Goal", "Class", "Boundary"],
  ["Outcome", "Class", "Boundary"],
];

export const MEASURED_CONNECTORS = [
  ["Association", "Association", "Dependency", "BusinessObject", "DataObject"], ["Realization", "Dependency", "Realisation", "DataObject", "BusinessObject"],
  ["Specialization", "Generalization", "Association", "BusinessObject", "BusinessObject"], ["Access", "Dependency", "Association", "ApplicationFunction", "DataObject"],
  ["Flow", "ControlFlow", "Dependency", "ApplicationFunction", "ApplicationFunction"], ["Composition", "Association", "Aggregation", "ApplicationComponent", "ApplicationComponent"],
  ["Aggregation", "Association", "Aggregation", "ApplicationComponent", "ApplicationComponent"],
  // Lot transfer-v6 (2026-12-13): the wrong base is the one assumed before.
  ["Serving", "Association", "Dependency", "ApplicationComponent", "ApplicationComponent"], ["Triggering", "ControlFlow", "Dependency", "ImplementationEvent", "WorkPackage"],
  // V8 (2026-12-15): the wrong base is the one assumed before.
  ["Assignment", "Association", "Dependency", "ApplicationComponent", "ApplicationFunction"], ["Influence", "ControlFlow", "Dependency", "Driver", "Goal"],
];

export const measuredRun = (g, persist) => {
  const r = runInMock(g.js, persist ? { persist } : {});
  return { verdict: r.verdict, errors: r.mock.output.filter((l) => l.startsWith("ERROR")), mock: r.mock };
};

// The runtime's measured tables, read from its source: the object literals of MEASURED_ELEMENT and MEASURED_CONNECTOR.
export const runtimeTable = (name, runtime = RUNTIME) => {
  const literal = runtime.match(new RegExp(`var ${name} = (\\{[\\s\\S]*?\\n\\});`));
  assert.ok(literal, name);
  return new Function(`return ${literal[1]};`)();
};

// A runtime in which the given creation types are not measured (their lines taken out of the tables): the tolerant path.
export const unmeasure = (types, runtime = RUNTIME) => {
  let text = runtime;
  for (const x of types) {
    const line = new RegExp(`\\n  "ArchiMate3::ArchiMate_${x}": \\{ base: "\\w+", metaType: "${x}" \\},?`);
    assert.match(text, line, x);
    text = text.replace(line, "");
  }
  return text.replace(/,(\n  \/\* measured on EA 17\.1 \(V8, 2026-12-15\) \*\/)?\n\};/g, "$1\n};");
};

export const withRuntime = (js, runtime) => js.slice(0, js.length - (RUNTIME + TAIL).length) + runtime + TAIL;

// Review sparx-views-plateau-f8bae40 (B1, M1, M2, m1): a set without XMI is admitted only as a validated root, whose
// creation inventory is what a dependent's references are checked against; the bundle adapter dispatches on the full
// profile.
export const rebuild = (data, runtime = RUNTIME) => HEAD + asciiLiteral(data) + NECK + runtime + TAIL;

export const sysSet = (() => { let g; return () => (g ??= generate(fromBundle(entry("EX-APP")))); })();

export const plateauViews = () => fileURLToPath(new URL("./fixtures/plateau-views", import.meta.url));
