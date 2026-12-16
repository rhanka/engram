// Shared helpers of the loader tests.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { runInMock, setManifest, sha256 } from "../lib/checks.mjs";
import { fromBundle } from "../lib/from-bundle.mjs";
import { generate, inMemoryPrerequisite, publish as publishSynced } from "../sparx.mjs";

export const entry = (id) => fileURLToPath(new URL(`./fixtures/ontologies/${id}`, import.meta.url));

export const allOk = (g) => assert.deepEqual(g.results.filter((r) => !r.ok), []);

export const count = (list, f) => list.filter(f).length;

export const FP = `sha256:${"a".repeat(64)}`, FP2 = `sha256:${"b".repeat(64)}`;

export const scratch = () => mkdtempSync(join(tmpdir(), "engram-sparx-test-"));

// A prerequisite as verify() takes it: the two texts and the manifest computed from them (what inMemoryPrerequisite()
// binds), without its consistency check, so that verify() can be shown what it refuses.
export const pre = (entry, js, xmi) => ({ entry, js, xmi, set: setManifest(entry, entry, (/"engram_fingerprint",\s+"([^"]*)"/.exec(js) ?? [])[1] ?? "", { js, xmi }) });

// The tests publish some sixty times: they skip the fsync of each file (seconds each on a loaded disk). The CLI runs
// of these tests keep it, and one publication below asserts it is called for the four files.
export const publish = (g, out, inputs = [], io = {}) => publishSynced(g, out, inputs, { sync: () => {}, ...io });

export const quiet = async (fn) => { const { log, error } = console; console.log = console.error = () => {}; try { return await fn(); } finally { console.log = log; console.error = error; } };

export const sample = () => ({
  format: "engram-sparx-model/1", root: { name: "Démo */ Repository.Models.DeleteAt(0,false); /*", entry: "DEMO", fingerprint: FP, notes: "Modèle d'essai" },
  packages: [{ id: "p-child", name: "Enfant", parent: "p-top" }, { id: "p-top", name: "Parent", parent: null }],
  elements: [
    { id: "g1", package: "p-top", name: "Groupe", type: "Grouping" }, { id: "g2", package: "p-top", name: "Sous-groupe", type: "Grouping" },
    { id: "bo", package: "p-top", name: "Objet d’affaires", type: "BusinessObject", tags: { owner: "x".repeat(300), empty: "" } },
    { id: "bo2", package: "p-top", name: "constructor", type: "BusinessObject" },
    { id: "do", package: "p-child", name: "Donnée", type: "DataObject" },
    { id: "en", package: "p-child", name: "entite", type: "Entity", attributes: [{ name: "id", type: "string", pk: true, fk: false, nullable: false }, { name: "libre", type: "" }] },
    { id: "en2", package: "p-child", name: "sousEntite", type: "Entity", attributes: [{ name: "id", type: "", pk: true }] },
    { id: "n1", package: "p-top", name: "Écart", type: "Note", notes: "À confirmer" },
  ],
  connectors: [
    { id: "c1", type: "Aggregation", source: "g1", target: "g2" }, { id: "c2", type: "Composition", source: "g2", target: "bo", sourceCard: "1" },
    { id: "c3", type: "Realization", source: "do", target: "bo" }, { id: "c4", type: "Realization", source: "do", target: "en" },
    { id: "c5", type: "Association", source: "n1", target: "bo" }, { id: "c5b", type: "Association", source: "bo2", target: "n1" },
    { id: "c6", type: "Specialization", source: "bo2", target: "bo" }, { id: "c7", type: "Aggregation", source: "en", target: "en2" },
    { id: "c9", type: "Specialization", source: "en2", target: "en" }, { id: "c10", type: "Association", source: "bo", target: "bo2", name: "lie", sourceCard: "1", targetCard: "0..*" },
  ],
  diagrams: [{ id: "d1", package: "p-top", name: "Vue", kind: "archimate", elements: ["g1", "g2", "bo", "bo2", "do", "en", "n1"] }, { id: "d2", package: "p-child", name: "ERD", kind: "erd", elements: ["en", "en2"] }],
});

export const noteModel = (notes = 24, layout = "") => {
  const m = { contract: "engram-sparx-model/1", root: { name: "Vues", entry: "VUES", fingerprint: FP }, elements: [], connectors: [], diagrams: [] };
  for (let i = 0; i < 11; i++) m.elements.push({ id: `bo${i}`, name: `Objet ${i}`, type: "BusinessObject" });
  for (let i = 0; i < 12; i++) m.elements.push({ id: `do${i}`, name: `Donnée ${i}`, type: "DataObject" });
  for (let i = 0; i < notes; i++) m.elements.push({ id: `n${i}`, name: `Écart ${i}`, type: "Note", notes: "Texte de l'écart, assez long pour occuper quelques lignes dans la note du diagramme." });
  for (let i = 0; i < 12; i++) m.connectors.push({ id: `real${i}`, type: "Realization", source: `do${i}`, target: `bo${i % 11}` });
  m.connectors.push({ id: "only-here", type: "Association", source: "bo0", target: "bo1" });
  for (let i = 0; i < notes; i++) m.connectors.push({ id: `nl${i}a`, type: "Association", source: `n${i}`, target: `do${i % 12}` }, ...(i % 2 ? [{ id: `nl${i}b`, type: "Association", source: `n${i}`, target: `bo${i % 11}` }] : []));
  m.diagrams.push({ id: "mapping", name: "Correspondance", kind: "archimate", elements: m.elements.filter((e) => e.type !== "Note" && e.id !== "bo1").map((e) => e.id) });
  m.diagrams.push({ id: "gaps", name: "Écarts", kind: "archimate", layout, elements: m.elements.map((e) => e.id) });
  return m;
};

// A second model that re-uses the EX-CONCEPT elements (engram_id "EX-CONCEPT/<id>") and adds its own.
export const overlay = (base = fromBundle(entry("EX-CONCEPT"))) => {
  return {
    contract: "engram-sparx-model/1", root: { name: "Écarts", entry: "EX-GAP", fingerprint: FP, notes: "" }, packages: [{ id: "pk", name: "Vue", parent: null }],
    elements: [
      ...base.elements.map((e) => ({ ...e, package: "pk", tags: { engram_id: `EX-CONCEPT/${e.id}` } })),
      { id: "it-person", package: "pk", name: "Alpha", type: "Entity", tags: { engram_id: "EX-B/it-person" }, attributes: [{ name: "id", type: "", pk: true }] },
      { id: "do-person", package: "pk", name: "Person", type: "DataObject", tags: { engram_id: "EX-GAP/do-person" } },
      { id: "note-gap-01", package: "pk", name: "gap-01", type: "Note", notes: "x", tags: { engram_id: "EX-GAP/gap-01" } },
    ],
    connectors: [...base.connectors, { id: "real-1", type: "Realization", source: "do-person", target: "bo-alpha" }, { id: "nl-1", type: "Association", source: "bo-alpha", target: "note-gap-01" }],
    diagrams: [{ id: "d-c", package: "pk", name: "Conceptuel", kind: "archimate", elements: base.diagrams[0].elements }, { id: "d-g", package: "pk", name: "Écarts", kind: "archimate", layout: "note-centred", elements: ["bo-alpha", "do-person", "note-gap-01"] }],
  };
};

export const pair = () => {
  const own = generate(fromBundle(entry("EX-CONCEPT")));
  const references = [{ entry: "EX-CONCEPT", fingerprint: own.plan.fingerprint }];
  const g = generate(overlay(), { references, prerequisites: [inMemoryPrerequisite({ entry: "EX-CONCEPT", js: own.js, xmi: own.xmi })] });
  return { own, g, references };
};

/** The builder stops in preflight on this repository: the stated reason, "Nothing was created", and nothing changed. */
export const refusedBy = (js, mock, pattern) => {
  mock.mark();
  const state = mock.snapshot();
  const { verdict } = runInMock(js, { mock });
  assert.match(verdict, /^engram-sparx RESULT: INCOMPLETE .*no root package created/);
  assert.match(verdict, pattern);
  assert.match(verdict, /Nothing was created\./);
  assert.equal(Object.values(mock.counts()).reduce((a, b) => a + b, 0), 0);
  assert.equal(mock.snapshot(), state);
};

// The publication tests share one set-up: an output directory, the artefacts of EX-CONCEPT and their manifest.
export const publication = () => {
  const dir = scratch();
  const g = generate(fromBundle(entry("EX-CONCEPT")));
  const names = ["EX-CONCEPT.js", "EX-CONCEPT.model.json", "EX-CONCEPT.xmi"];
  const out = join(dir, "out");
  const all = [...names, "EX-CONCEPT.set.json"].sort(); // the three artefacts and their manifest
  const seed = (text = "old ") => { mkdirSync(out, { recursive: true }); for (const n of all) writeFileSync(join(out, n), text + n); };
  const holds = (text = "old ") => { assert.deepEqual(readdirSync(out).sort(), all); for (const n of all) assert.equal(readFileSync(join(out, n), "utf8"), text + n, n); };
  const published = () => { assert.deepEqual(readdirSync(out).sort(), all); assert.deepEqual(JSON.parse(readFileSync(join(out, "EX-CONCEPT.set.json"), "utf8")), { entry: "EX-CONCEPT", fingerprint: g.plan.fingerprint, files: { "EX-CONCEPT.model.json": sha256(readFileSync(join(out, names[1]))), "EX-CONCEPT.js": sha256(g.js), "EX-CONCEPT.xmi": sha256(g.xmi) } }); assert.equal(readFileSync(join(out, names[0]), "utf8"), g.js); assert.equal(readFileSync(join(out, names[2]), "utf8"), g.xmi); assert.deepEqual(JSON.parse(readFileSync(join(out, names[1]), "utf8")), g.model); };
  const victim = join(dir, "victim.txt");
  writeFileSync(victim, "keep me");
  const order = ["EX-CONCEPT.model.json", "EX-CONCEPT.js", "EX-CONCEPT.xmi", "EX-CONCEPT.set.json"];
  const text = (n) => readFileSync(join(out, n), "utf8");
  const failAt = (name) => (from, to) => { if (to === join(out, name)) throw new Error("EIO injected"); renameSync(from, to); };
  const esc = (list) => list.join(", ").replace(/\./g, "\\.");
  return { dir, g, names, out, all, seed, holds, published, victim, order, text, failAt, esc };
};

// ---- ArchiMate views ----

export const archi = (elements, connectors, diagrams = []) => ({ format: "engram-sparx-model/1", root: { name: "Vues", entry: "VUES", fingerprint: FP }, elements: elements.map(([id, type]) => ({ id, name: id, type })), connectors, diagrams });

// Added for the V8 view sets (2026-12-15), EXPERIMENTAL; measured on EA 17.1 by V8 (2026-12-15).
export const INDEX_TYPES = ["BusinessProcess", "BusinessRole", "BusinessActor", "BusinessFunction", "BusinessService", "BusinessInterface", "BusinessCollaboration",
  "Capability", "ValueStream", "Value", "Driver", "Stakeholder", "Goal", "Outcome"];
