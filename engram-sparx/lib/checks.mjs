// @ts-check
// Offline validation of generated artefacts. Order matters: the static checks decide whether the generated code
// may be executed at all (Node's vm is not a security boundary), then the mock rehearses the import.
// The checks live in checks-*.mjs; this module runs them (verify) and re-exports them.
import { createEaMock } from "./ea-mock.mjs";
import { emitBuilder } from "./emit-builder.mjs";
import { assertBuilderShape, nonAscii, parseEs, rehearsalBuilder } from "./checks-builder.mjs";
import { populate, runInMock } from "./checks-mock.mjs";
import { referencedInPrerequisites } from "./checks-references.mjs";
import { prerequisiteIdentity } from "./checks-set.mjs";
import { xmiProvenance, xmlStats } from "./checks-xmi.mjs";

export { assertBuilderShape, assertExecutable, builderRuntime, nonAscii, parseEs, rehearsalBuilder } from "./checks-builder.mjs";
export { populate, runInMock } from "./checks-mock.mjs";
export { noXmiTypes, rootInventory, xmiMissingTypes } from "./checks-root.mjs";
export { SET_EXTENSIONS, prerequisiteIdentity, setManifest, sha256 } from "./checks-set.mjs";
export { UML_NS, XMI_NS, xmiProvenance, xmlStats } from "./checks-xmi.mjs";

const allSaved = (mock) => new Set(Object.values(mock.saved).flat());

/**
 * Full offline verification of one model's artefacts. prerequisites: [{ entry, name?, js, xmi, modelText?, set }]
 * for every referenced entry (set: the manifest of that artefact set; modelText: the model file of a set read from
 * files; name: its file name when it is not the entry id).
 * Returns a list of { check, ok, detail }.
 * @param {any} plan
 * @param {string} js
 * @param {string | null} xmi
 * @param {any[]} [prerequisites]
 * @returns {{ check: string, ok: boolean, detail: string }[]}
 */
export function verify(plan, js, xmi, prerequisites = []) {
  const results = [];
  const add = (check, fn) => { try { results.push({ check, ok: true, detail: fn() ?? "" }); } catch (e) { results.push({ check, ok: false, detail: e.message }); } };
  const same = (label, got, want) => { if (got !== want) throw new Error(`${label}: got ${got}, expected ${want}`); };
  add("js ascii-only", () => { const bad = nonAscii(js); if (bad.length) throw new Error(bad.join(", ")); return `${js.length} bytes`; });
  add("js parses as ES3 (acorn)", () => { parseEs(js, 3); });
  add("js parses as ES5 (acorn)", () => { parseEs(js, 5); });
  add("js is fixed head + canonical data-only PLAN literal (closed schema) + fixed runtime", () => { assertBuilderShape(js); });
  add("js is the canonical emission of the verified plan", () => { if (js !== emitBuilder(plan)) throw new Error("the builder differs from what the generator emits for this plan"); });
  add("prerequisite artefacts supplied for every referenced entry", () => {
    const missing = plan.needs.filter((n) => !prerequisites.some((p) => p.entry === n.entry)).map((n) => n.entry);
    if (missing.length) throw new Error(`no builder / XMI supplied for ${missing.join(", ")}`);
    if (new Set(prerequisites.map((p) => p.entry)).size !== prerequisites.length) throw new Error("an entry is supplied twice");
    const extra = prerequisites.filter((p) => !plan.needs.some((n) => n.entry === p.entry)).map((p) => p.entry);
    if (extra.length) throw new Error(`artefacts supplied for ${extra.join(", ")}, of which this model references nothing: remove the reference`);
    return plan.needs.map((n) => `${n.entry} @ ${n.fingerprint.slice(0, 19)}`).join(", ") || "none needed";
  });
  // A prerequisite builder is executed in the rehearsal: it passes the same static checks first. Its three artefacts
  // (model file when read from files, builder, XMI) must be one generation - same entry, same fingerprint - and that
  // fingerprint the one this model was built against.
  for (const pre of prerequisites) {
    add(`prerequisite ${pre.entry}: builder is ASCII, ES3/ES5, fixed head + closed-schema PLAN + fixed runtime (current or released); the artefacts are the ones their set manifest describes, one generation, of the expected fingerprint`, () => {
      const { fingerprint } = prerequisiteIdentity(pre);
      const need = plan.needs.find((n) => n.entry === pre.entry);
      if (need) same("fingerprint", fingerprint, need.fingerprint);
    });
  }
  const executable = results.every((r) => r.ok);
  const run = (check, fn) => add(check, () => { if (!executable) throw new Error("not run: the static checks failed, no builder is executed"); return fn(); });
  const e = plan.expect;
  const rehearse = (options) => {
    const mock = createEaMock(options);
    populate(mock, mock.selected);
    for (const pre of prerequisites) { const r = runInMock(rehearsalBuilder(pre.js), { mock }); if (!/^engram-sparx RESULT: OK /.test(String(r.verdict))) throw new Error(`prerequisite ${pre.entry}: ${r.verdict}`); }
    mock.mark();
    return mock;
  };
  for (const [label, options] of [["package selected", {}], ["package selected, MDG diagram types refused", { mdgDiagrams: false }]]) {
    run(`mock run (${label}) on a populated repository`, () => {
      const mock = rehearse(options);
      const parent = mock.selected;
      const grows = (o, key) => o === parent && key === "Packages"; // the one expected change: a new child package
      // A new connector is listed by the existing element it starts from or ends on (R-B allows it): the size of the
      // connector lists is left out of the comparison after the run and what was added is checked on its own.
      const incident = (o, key) => grows(o, key) || key === "Connectors";
      const before = allSaved(mock), state = mock.snapshot((o) => before.has(o), grows), loose = mock.snapshot((o) => before.has(o), incident);
      const { verdict } = runInMock(js, { mock });
      const c = mock.counts();
      if (!/^engram-sparx RESULT: OK /.test(String(verdict))) throw new Error(String(verdict));
      same("packages", c.packages, e.packages); same("root package tags", c.packageTags, e.packageTags); same("elements", c.elements, e.elements);
      same("attributes", c.attributes, e.attributes); same("tags", c.tags, e.tags); same("connectors + note links", c.connectors, e.connectors + e.noteLinks);
      same("diagrams", c.diagrams, e.diagrams); same("diagram objects", c.diagramObjects, e.diagramObjects); same("hidden links + routed links", c.diagramLinks, e.hiddenLinks + plan.diagrams.reduce((n, d) => n + (d.routes ?? []).length, 0));
      same("objects left without Update()", mock.unsavedCount(), 0);
      if (mock.snapshot((o) => before.has(o), incident) !== loose) throw new Error("a pre-existing object was modified");
      const mine = new Set(mock.since("elements").map((x) => x.$db.ElementID));
      const stray = mock.since("connectors").filter((x) => !mine.has(x.$db.ClientID) && !mine.has(x.$db.SupplierID));
      if (stray.length) throw new Error(`${stray.length} new connector(s) have no end in the new package (R-B)`);
      parent.Packages.Refresh();
      same("new child packages of the receiving package", mock.since("packages").filter((p) => parent.Packages.all.includes(p)).length, 1);
      // Rollback: deleting the new root leaves the repository exactly as it was, connector lists included.
      mock.deletePackage(mock.since("packages")[0]);
      if (mock.snapshot(undefined, grows) !== state) throw new Error("deleting the new root package does not restore the previous state");
      return `elements ${c.elements}, attributes ${c.attributes}, connectors ${e.connectors}, note links ${e.noteLinks}, diagrams ${c.diagrams}, diagram objects ${c.diagramObjects}; pre-existing content untouched; rollback clean`;
    });
  }
  // No target, or a model root as target (V8c, EA 17.1): refused, the repository unchanged.
  run("mock run with no package or a model root selected is refused, nothing created", () => {
    // The target is checked first: an empty repository with nothing selected, a populated one with its model root selected.
    for (const root of [false, true]) {
      const mock = root ? rehearse({}) : createEaMock({ selectPackage: false });
      if (root) mock.select(mock.model);
      const before = mock.snapshot(), { verdict } = runInMock(js, { mock });
      if (!/^engram-sparx RESULT: INCOMPLETE .*(no package selected|is a model root \(ParentID 0\))/.test(String(verdict)) || mock.snapshot() !== before) throw new Error(`not refused: ${verdict}`);
    }
  });
  run("mock run with an injected failure is reported", () => {
    const mock = rehearse({});
    const kind = e.elements > 0 ? "elements" : "packages"; // a reference-only model creates no element
    mock.settings.failOn = (k, name, type, nth) => k === kind && nth === 1;
    const { verdict } = runInMock(js, { mock });
    if (!/^engram-sparx RESULT: INCOMPLETE /.test(String(verdict))) throw new Error(`a failed ${kind} creation was not reported: ${verdict}`);
  });
  run("mock run where the repository silently alters a saved engram_id or root tag is reported", () => {
    for (const kind of ["packageTags", ...(e.tags > 0 ? ["tags"] : [])]) {
      const mock = rehearse({});
      mock.settings.persist = (k, state) => (k === kind ? { ...state, Value: `${state.Value}x` } : state);
      const { verdict } = runInMock(js, { mock });
      if (!/^engram-sparx RESULT: INCOMPLETE /.test(String(verdict))) throw new Error(`an altered ${kind} value was not reported: ${verdict}`);
    }
  });
  if (plan.needs.length) run(`mock run without ${plan.needs.map((n) => n.entry).join(", ")} stops before creating anything`, () => {
    const mock = createEaMock({});
    populate(mock);
    mock.mark();
    const state = mock.snapshot();
    const { verdict } = runInMock(js, { mock });
    if (!/^engram-sparx RESULT: INCOMPLETE .*no root package created.*PREREQUISITE MISSING.*Nothing was created/.test(String(verdict))) throw new Error(String(verdict));
    for (const [kind, n] of Object.entries(mock.counts())) same(`${kind} created`, n, 0);
    if (mock.snapshot() !== state) throw new Error("the repository changed");
  });
  if (xmi === null) {
    // No XMI for this plan (the views features, lib/emit-xmi.mjs). What the XMI check proves about referenced objects
    // still holds: each one is defined inside the root package of the prerequisite XMI of its owner entry.
    add(`no XMI for this model (${plan.xmiUnsupported.join("; ")}): the JS builder is its import path`, () => { if (!plan.xmiUnsupported.length) throw new Error("the plan is one the XMI emitter implements: its XMI is missing"); });
    add(prerequisites.some((p) => p.xmi == null) ? "referenced objects are defined inside the root package of the prerequisite XMI of their owner entry, or created by the builder of an owner set without XMI" : "referenced objects are defined inside the root package of the prerequisite XMI of their owner entry", () => referencedInPrerequisites(plan, prerequisites, new Set()).size + " referenced object(s) found");
    return results;
  }
  add("xmi ascii-only", () => { const bad = nonAscii(xmi); if (bad.length) throw new Error(bad.join(", ")); return `${xmi.length} bytes`; });
  add("xmi well-formed, ids unique, references resolve (saxes)", () => {
    const s = xmlStats(xmi);
    const id = (x) => `EAID_${x.guid.replace(/-/g, "_")}`;
    // Note links exist in the EA extension only (as in EA's own exports): their idref has no UML counterpart.
    const noteLinks = new Set(plan.connectors.filter((c) => c.eaType === "NoteLink").map(id));
    // R-A on this file's own root package.
    const mine = xmiProvenance(s, "XMI");
    same("XMI root engram_entry", mine.entry, plan.entry); same("XMI root engram_fingerprint", mine.fingerprint, plan.fingerprint);
    // Referenced objects: defined in the prerequisite XMI of their owner entry, and not re-emitted here.
    const external = referencedInPrerequisites(plan, prerequisites, s.ids, true);
    const dangling = s.refs.filter((r) => !s.ids.has(r) && !noteLinks.has(r) && !external.has(r));
    if (dangling.length) throw new Error(`dangling references: ${[...new Set(dangling)].slice(0, 5).join(", ")}`);
    const classes = plan.elements.filter((x) => x.type !== "Note" && !x.ref).length;
    same("extension connectors", s.names.get("connector") ?? 0, e.connectors + e.noteLinks);
    same("extension diagrams", s.names.get("diagram") ?? 0, e.diagrams);
    same("uml classes + packages", s.names.get("packagedElement") ?? 0, classes + e.packages + plan.connectors.filter((c) => !c.ref && (c.base === "Association" || c.base === "Realization")).length);
    same("tagged values", s.names.get("tag") ?? 0, e.tags + e.packageTags);
    return `${s.tags} tags, ${s.ids.size} ids, ${external.size} external reference(s) found in the XMI of their owner entry`;
  });
  return results;
}
