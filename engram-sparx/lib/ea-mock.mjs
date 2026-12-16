// @ts-check
// Node mock of the slice of the EA automation object model the builder uses. EA is not available off the operator workstation,
// so this checks the builder's control flow, counts and non-interference - it cannot prove EA accepts a type string.
// Deliberately strict where EA is strict: ids exist only after Update(), collections show new items only after
// Refresh(), a connector needs a saved target, unknown creation types throw.
// The objects are in ea-mock-model.mjs, the console globals in ea-mock-host.mjs, the creation types in ea-mock-types.mjs.
import { createConsole } from "./ea-mock-host.mjs";
import { createObjectModel } from "./ea-mock-model.mjs";
import { KINDS } from "./ea-mock-types.mjs";

export { MOCK_ARCHIMATE } from "./ea-mock-types.mjs";

/**
 * options: mdgDiagrams, selectPackage; failOn(kind, name, type, nth) -> AddNew throws; failUpdate(kind, object) -> Update()
 * returns false; persist(kind, state, record) -> the state actually committed by a successful Update() (default: as
 * given); fileSystem: false (COMObject throws) | true (in-memory Scripting.FileSystemObject); autoLinks: when a diagram
 * object is saved, the diagram gets a (visible, unrouted) link for every saved connector whose two ends are now on it,
 * as a repository may do by itself - what a script that adds links must then reuse, not duplicate.
 * Console closed: RefreshModelView, ReloadPackage, RefreshOpenDiagrams and OpenDiagram end the run, as measured on
 * EA 17.1 (2026-12-12: a browser refresh closed the scripting console and the script with it). The call throws, and from
 * then on every call into the mock throws too: whatever the script catches, nothing it does afterwards is saved, written
 * or output, and runInMock returns no verdict (`closed` names the call). `select(pkg)` sets the tree selection.
 * @param {{ mdgDiagrams?: boolean, selectPackage?: boolean, failOn?: Function, failUpdate?: Function, persist?: Function, fileSystem?: boolean, autoLinks?: boolean }} [options]
 * @returns {any} the mock: globals, output, opened, saved, model, selected, settings, files, snapshot, deletePackage, closed, reopen, select, mark, counts, since, unsavedCount
 */
export function createEaMock({ mdgDiagrams = true, selectPackage = true, failOn = () => false, failUpdate = () => false, persist = (kind, state) => state, fileSystem = false, autoLinks = false } = {}) {
  const settings = { failOn, failUpdate, persist, failFileSystem: false, autoLinks };
  const saved = Object.fromEntries(KINDS.map((k) => [k, []])), calls = Object.fromEntries(KINDS.map((k) => [k, 0]));
  const byId = { packages: new Map(), elements: new Map(), connectors: new Map(), diagrams: new Map() };
  // The state the objects and the console globals share.
  const s = { settings, nextId: 1, lastError: "", output: [], opened: [], saved, calls, unsaved: new Set(), files: new Map(), closed: "", treeSelected: null, packageGuids: 0, byId, alive: () => {} };
  s.alive = () => { if (s.closed) throw new Error(`console closed by ${s.closed}: the script has ended`); };
  const { output, opened, unsaved, files } = s;
  const { Collection, view, scalar, makePackage } = createObjectModel(s, { mdgDiagrams });

  const models = new Collection(makePackage);
  // A model root node has no element, as in EA.
  const model = models.AddNew("Model", "Package"); model.IsModel = true; model.Element = null; model.Update();
  const selected = model.Packages.AddNew("Sandbox", "Package"); selected.Update();
  models.Refresh(); model.Packages.Refresh();
  const baseline = Object.fromEntries(KINDS.map((k) => [k, saved[k].length]));
  const { Repository, Session, COMObject } = createConsole(s, { models, selected, selectPackage, fileSystem, view });

  /**
   * Committed scalar state of every saved, live record and the size of its collections: equal snapshots = nothing was changed.
   * skip(object, key) leaves one field out - the child list of the package that receives the import.
   */
  const snapshot = (only = () => true, skip = () => false) => {
    const rows = [];
    for (const kind of KINDS) for (const o of saved[kind]) {
      if (o.$deleted || !only(o)) continue;
      const row = { kind };
      for (const [k, v] of Object.entries(o)) {
        if (k.startsWith("$") || typeof v === "function" || skip(o, k)) continue;
        if (v instanceof Collection) row[k] = v.all.filter((i) => i.$saved && !i.$deleted).length;
        else if (v && typeof v === "object") row[k] = v.$db ?? {};
        else row[k] = scalar(v) ? o.$db[k] : v;
      }
      rows.push(row);
    }
    return JSON.stringify(rows);
  };
  /** What deleting a package does in EA: its sub-packages, elements, diagrams, and every connector with an end in it. */
  const deletePackage = (pkg) => {
    const gone = new Set();
    const sweep = (p) => {
      p.$deleted = true;
      for (const t of p.Element?.TaggedValues.all ?? []) t.$deleted = true;
      for (const e of p.Elements.all) { e.$deleted = true; if (e.$saved) gone.add(e.ElementID); for (const x of [...e.TaggedValues.all, ...e.Attributes.all]) x.$deleted = true; }
      for (const d of p.Diagrams.all) { d.$deleted = true; for (const x of [...d.DiagramObjects.all, ...d.DiagramLinks.all]) x.$deleted = true; }
      for (const c of p.Packages.all) sweep(c);
    };
    sweep(pkg);
    for (const c of saved.connectors) if (gone.has(c.$db.ClientID) || gone.has(c.$db.SupplierID)) { c.$deleted = true; for (const t of c.TaggedValues.all) t.$deleted = true; }
    for (const o of saved.diagramObjects) if (gone.has(o.$db.ElementID)) o.$deleted = true;
    for (const l of saved.diagramLinks) if (byId.connectors.get(l.$db.ConnectorID)?.$deleted) l.$deleted = true;
  };
  return {
    globals: { Repository, Session, COMObject }, output, opened, saved, model, selected, settings, files, snapshot, deletePackage,
    /** The call that closed the console, or "". */
    get closed() { return s.closed; },
    /** The operator opens the console again: the repository is as the closed run left it. */
    reopen() { s.closed = ""; },
    /** The package selected in the tree (by default the sandbox package). */
    select(pkg) { s.treeSelected = pkg; },
    /** Start counting from here: what a later builder run adds. */
    mark() { for (const k of KINDS) { baseline[k] = saved[k].length; calls[k] = 0; } },
    /** Objects saved since the last mark (the two fixture packages excluded). */
    counts: () => Object.fromEntries(KINDS.map((k) => [k, saved[k].length - baseline[k]])),
    since: (kind) => saved[kind].slice(baseline[kind]),
    unsavedCount: () => unsaved.size,
  };
}
