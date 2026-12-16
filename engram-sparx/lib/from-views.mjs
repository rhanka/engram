// @ts-check
// Adapter: a set of ArchiMate views (one JSON file per view) -> engram-sparx-model/1. Read-only on its inputs.
// A view: { id, title, elements: [{ id, type, name, parent|null, engram?: { entry, id } }],
//           relations: [{ id, type, source, target, label?, accessMode?, engram?: { entry, id } }] }.
// - Elements and relations are shared by id across the views: one model object each, declared the same everywhere.
// - One diagram per view: its elements, their nesting (parent -> container) and the relations the view lists (the
//   others between its elements are hidden on that diagram by the plan).
// - "engram" binds an element or a relation to the engram entry that defines it: it becomes the canonical identity
//   (tags.engram_id "<entry>/<id>" for an element; entry + id for a relation), so what a referenced entry provides
//   is referenced, not re-created. Everything else is owned by the view model (root.ownership "model"): an object
//   bound to an entry that is not referenced keeps "<entry>/<id>" as its engram_id, with a GUID of the view model.
//   Without a binding the object belongs to the view model, under its view id.
// - One view relation id, one binding: the same view id bound to two identities, or two view relations bound to one
//   identity with different declarations, are refused (so are two bindings that share an id under two entries).
// - Positions: <layouts>/<view id>.layout.json, when there is one - { id, width, height, nodes: [{ id, x, y, w, h }],
//   edges?: [{ id, points }] } - gives the diagram objects their place (top-left origin, multiplied by `scale`).
//   Otherwise lib/layout.mjs computes one. edges give the bend points of the relations of the view on that diagram.
import { createHash } from "node:crypto";
import { existsSync, lstatSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { FORMAT } from "./model.mjs";

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

/** The default text of the root package notes; {id} is replaced by the name of the view set. */
export const VIEWS_NOTES = "Vues ArchiMate de l'ensemble {id} ; source de vérité : les fichiers de vues.";

/**
 * Returns { model, warnings, files } (files: every file read, for the output safety checks).
 * @param {string} viewsDir one JSON file per view; the set is named after it (after its parent when it is "views")
 * @param {{ layouts?: string, scale?: number, notes?: string }} [options] notes: the root package notes, {id}
 *   replaced by the name of the set (default VIEWS_NOTES)
 */
export function fromViews(viewsDir, { layouts, scale = 1, notes = VIEWS_NOTES } = {}) {
  const dir = resolve(viewsDir);
  const names = readdirSync(dir).filter((n) => n.endsWith(".json")).sort();
  if (!names.length) throw new Error(`${dir}: no view (*.json)`);
  if (!(Number.isFinite(scale) && scale > 0)) throw new Error(`layout scale ${scale} is not a positive number`);
  const setName = basename(dir) === "views" ? basename(dirname(dir)) : basename(dir);
  const errors = [], warnings = [], files = [];
  const digest = createHash("sha256");
  const elements = new Map(), connectors = new Map(), diagrams = [];
  const boundAs = new Map(); // view relation id -> the canonical identity it is bound to, the same in every view
  const layoutDir = layouts ? resolve(layouts) : null, layoutReal = layoutDir && existsSync(layoutDir) ? realpathSync(layoutDir) : null;
  // The engram binding of an object: { entry, id } with two non-empty strings, or nothing.
  const binding = (what, o) => {
    if (o.engram === undefined || o.engram === null) return null;
    if (!isObject(o.engram) || typeof o.engram.entry !== "string" || typeof o.engram.id !== "string" || !o.engram.entry || !o.engram.id) { errors.push(`${what}: engram must be { entry, id }`); return null; }
    return { entry: o.engram.entry, id: o.engram.id };
  };
  const same = (what, known, now) => { if (JSON.stringify(known) !== JSON.stringify(now)) errors.push(`${what} is declared differently in two views: ${JSON.stringify(known)} / ${JSON.stringify(now)}`); };

  for (const name of names) {
    const path = join(dir, name), bytes = readFileSync(path);
    files.push(path);
    digest.update(name).update("\0").update(bytes).update("\0");
    let view;
    try { view = JSON.parse(bytes.toString("utf8")); } catch (e) { errors.push(`${name}: not JSON (${e.message})`); continue; }
    if (!isObject(view) || typeof view.id !== "string" || !view.id || !Array.isArray(view.elements) || !Array.isArray(view.relations)) { errors.push(`${name}: a view is { id, title, elements: [], relations: [] }`); continue; }
    if (diagrams.some((d) => d.id === view.id)) { errors.push(`${name}: view id ${view.id} is used twice`); continue; }
    const shown = [], nesting = {}, listed = [], modelId = new Map();
    for (const e of view.elements) {
      if (!isObject(e) || typeof e.id !== "string") { errors.push(`${name}: an element without id`); continue; }
      const bound = binding(`${name}: element ${e.id}`, e);
      const declared = { type: e.type, name: String(e.name ?? ""), engram: bound };
      if (elements.has(e.id)) same(`element ${e.id}`, elements.get(e.id), declared); else elements.set(e.id, declared);
      shown.push(e.id);
      if (e.parent !== null && e.parent !== undefined) nesting[e.id] = e.parent;
    }
    for (const r of view.relations) {
      if (!isObject(r) || typeof r.id !== "string") { errors.push(`${name}: a relation without id`); continue; }
      const bound = binding(`${name}: relation ${r.id}`, r);
      // Connectors are indexed by their identity (entry, id): a bound relation keeps the id its owner entry gives it
      // (engramId, the engram_id it is found by in that entry's import), so two entries may use one id. The model id
      // of the connector is the view relation id, one-to-one with that identity (checked here).
      const key = bound ? `${bound.entry}/${bound.id}` : `/${r.id}`;
      // A supplied access mode is handed on as it is (falsy included): the model validation refuses what is not one.
      const declared = { view: r.id, type: r.type, source: r.source, target: r.target, name: String(r.label ?? ""), ...(r.accessMode === undefined ? {} : { accessMode: r.accessMode }), entry: bound ? bound.entry : "", engramId: bound ? bound.id : "" };
      const as = bound ? `${bound.entry}/${bound.id}` : "";
      if (boundAs.has(r.id) && boundAs.get(r.id) !== as) errors.push(`${name}: relation ${r.id} is bound to ${as || "nothing"} here and to ${boundAs.get(r.id) || "nothing"} in another view`);
      boundAs.set(r.id, as);
      if (connectors.has(key)) same(`relation ${bound ? key : r.id}`, connectors.get(key), declared); else connectors.set(key, declared);
      listed.push(r.id);
      modelId.set(r.id, r.id);
    }
    const diagram = { id: view.id, package: null, name: String(view.title ?? view.id), kind: "archimate", elements: shown, nesting, connectors: listed };
    // The layout file of a view sits directly in the layout directory, after path resolution and after links are
    // followed: a view id that would point elsewhere ("..", a separator) or a linked file is refused, not read.
    const layoutName = `${view.id}.layout.json`, layoutFile = layoutDir ? resolve(layoutDir, layoutName) : null;
    if (layoutFile && (dirname(layoutFile) !== layoutDir || basename(layoutFile) !== layoutName)) { errors.push(`${name}: view id ${JSON.stringify(view.id)} would read the layout ${layoutFile}, outside the layout directory ${layoutDir}`); continue; }
    // The entry itself, links not followed: absent (no layout), or a regular file. A link - dangling or not - or any
    // other kind of entry is refused, never taken for an absent layout.
    const entryStat = layoutFile ? lstatSync(layoutFile, { throwIfNoEntry: false }) : undefined;
    if (entryStat && (entryStat.isSymbolicLink() || !entryStat.isFile() || dirname(realpathSync(layoutFile)) !== layoutReal)) { errors.push(`${layoutFile}: a layout is a regular file directly in the layout directory ${layoutDir} (${entryStat.isSymbolicLink() ? "a symbolic link is refused, dangling or not" : "not a regular file"})`); continue; }
    if (entryStat) {
      files.push(layoutFile);
      const bad = (why) => errors.push(`${layoutFile}: ${why}`);
      let layout = null;
      try { layout = JSON.parse(readFileSync(layoutFile, "utf8")); } catch (e) { bad(`not JSON (${e.message})`); }
      if (layout !== null && (!isObject(layout) || layout.id !== view.id || !Array.isArray(layout.nodes))) { bad(`a layout is { id: "${view.id}", width, height, nodes: [{ id, x, y, w, h }], edges? }`); layout = null; }
      if (layout) {
        const placed = new Set(layout.nodes.map((n) => n?.id));
        const missing = shown.filter((id) => !placed.has(id)), unknown = [...placed].filter((id) => !shown.includes(id));
        if (missing.length || unknown.length || placed.size !== layout.nodes.length) bad(`nodes must place each element of the view once (missing: ${missing.join(", ") || "none"}; not in the view: ${unknown.join(", ") || "none"})`);
        else if (layout.nodes.some((n) => ![n.x, n.y, n.w, n.h].every((v) => Number.isFinite(v)) || n.x < 0 || n.y < 0 || n.w <= 0 || n.h <= 0)) bad("each node needs x, y >= 0 and w, h > 0");
        else diagram.positions = layout.nodes.map((n) => ({ id: n.id, x: n.x * scale, y: n.y * scale, w: n.w * scale, h: n.h * scale }));
        // edges: the line of a relation of the view, from its source to its target, in the same coordinates.
        if (layout.edges !== undefined) {
          const xy = (p) => (Array.isArray(p) ? [p[0], p[1]] : isObject(p) ? [p.x, p.y] : [NaN, NaN]);
          if (!Array.isArray(layout.edges) || layout.edges.some((e) => !isObject(e) || typeof e.id !== "string" || !Array.isArray(e.points) || e.points.length < 2 || e.points.some((p) => !xy(p).every((v) => Number.isFinite(v))))) bad("edges must be [{ id, points: [[x, y], ...] }] with two points or more");
          else if (layout.edges.some((e) => !modelId.has(e.id)) || new Set(layout.edges.map((e) => e.id)).size !== layout.edges.length) bad(`each edge must be a relation of the view, once (not relations of the view: ${layout.edges.filter((e) => !modelId.has(e.id)).map((e) => e.id).join(", ") || "none"})`);
          else if (diagram.positions) diagram.routes = layout.edges.map((e) => ({ id: modelId.get(e.id), points: e.points.map((p) => xy(p).map((v) => v * scale)) }));
        }
      }
    }
    diagrams.push(diagram);
  }
  if (errors.length) throw new Error(`invalid view set ${dir}:\n- ${errors.join("\n- ")}`);
  const model = {
    format: FORMAT,
    root: {
      name: setName, entry: setName,
      notes: notes.replaceAll("{id}", () => setName),
      // What no referenced entry provides is owned by this model (lib/plan.mjs): nothing is created on behalf of another entry.
      ownership: "model",
      // The views are the source: their names and bytes are the state this import was made from (semantic source
      // identity). Layout files are not part of it: they change the artefact hashes of the set manifest, not this.
      fingerprint: `sha256:${digest.digest("hex")}`,
    },
    packages: [],
    elements: [...elements].map(([id, e]) => ({ id, package: null, name: e.name, type: e.type, notes: "", tags: e.engram ? { engram_id: `${e.engram.entry}/${e.engram.id}` } : {}, attributes: [] })),
    connectors: [...connectors.values()].map((c) => ({ id: c.view, ...(c.entry ? { entry: c.entry, engramId: c.engramId } : {}), type: c.type, source: c.source, target: c.target, name: c.name, ...("accessMode" in c ? { accessMode: c.accessMode } : {}) })),
    diagrams,
  };
  return { model, warnings, files };
}
