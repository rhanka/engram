// @ts-check
// Diagram layout computed at generation time (the model carries no coordinates).
// - Groupings that aggregate/compose other diagram elements become containers, laid out recursively.
// - Without containers the elements are layered along the connectors (targets above sources), ordered by barycenter.
// - Several element types without containers: one band per type, each band layered on its own.
// - Opt-in only (diagram.layout = "note-centred" or --note-view): a diagram with notes and no containers becomes a note-centred view: element columns left and right, notes between,
//   each note level with what it annotates; the model connectors are hidden there (other views show them).
// Output: [{ id, l, r, t, b, z }] in EA diagram pixels (y grows downwards), z = EA Sequence (1 = front).
// Box sizes, packing and layering are in layout-boxes.mjs, the note-centred view in layout-notes.mjs.
import { GAP, MARGIN, MAX_ROW, PAD, layered, pack, size } from "./layout-boxes.mjs";
import { noteCentred } from "./layout-notes.mjs";

/** EA z-order and creation order of placed objects { id, l, r, t, b, depth, container }. */
function ordered(objects) {
  // EA z-order: Sequence 1 is in front. Deepest objects in front, containers behind their content.
  const order = [...objects].sort((a, b) => b.depth - a.depth || a.container - b.container);
  order.forEach((o, i) => { o.z = i + 1; });
  // Containers are added to the diagram first.
  objects.sort((a, b) => a.depth - b.depth || b.container - a.container);
  return objects.map(({ id, l, r, t, b, z }) => ({ id, l, r, t, b, z }));
}

/**
 * The diagram objects of one diagram, and the links the layout hides.
 * @param {any} diagram a model diagram
 * @param {any} model the normalised model
 * @param {{ noteCentred?: boolean }} [options]
 * @returns {{ objects: { id: string, l: number, r: number, t: number, b: number, z: number }[], hidden: string[], noteHidden: string[], parentOf: Map<string, string> }}
 */
export function layoutDiagram(diagram, model, { noteCentred: optIn = false } = {}) {
  const byId = new Map(model.elements.map((e) => [e.id, e]));
  const inDiagram = new Set(diagram.elements);
  // Container of an element: the first grouping in the diagram that aggregates or composes it.
  // Explicit nesting comes first; given positions are used as they are (no layout is computed).
  const parentOf = new Map(Object.entries(diagram.nesting ?? {})), hidden = [], noteHidden = [];
  if (diagram.positions) {
    const depthOf = (id) => { let n = 0; for (let p = parentOf.get(id); p !== undefined; p = parentOf.get(p)) n++; return n; };
    const parents = new Set(parentOf.values());
    const placed = diagram.positions.map((p) => ({ id: p.id, l: Math.round(p.x), t: Math.round(p.y), r: Math.round(p.x) + Math.max(1, Math.round(p.w)), b: Math.round(p.y) + Math.max(1, Math.round(p.h)), depth: depthOf(p.id), container: parents.has(p.id) }));
    return { objects: ordered(placed), hidden, noteHidden, parentOf };
  }
  const ancestors = (id) => { const out = new Set(); for (let p = parentOf.get(id); p && !out.has(p); p = parentOf.get(p)) out.add(p); return out; };
  // Explicit membership (a diagram that gives its nesting or its connectors, as a view does) is authoritative: no
  // nesting is inferred from the groupings and nothing is hidden by the layout, so what a diagram shows does not
  // depend on whether its positions are computed here or given.
  const explicit = diagram.nesting !== undefined || diagram.connectors !== undefined;
  if (!explicit) for (const c of model.connectors) {
    if (!["Aggregation", "Composition"].includes(c.type) || !inDiagram.has(c.source) || !inDiagram.has(c.target)) continue;
    if (byId.get(c.source).type !== "Grouping" || c.source === c.target) continue;
    if (parentOf.has(c.target) || ancestors(c.source).has(c.target)) continue;
    parentOf.set(c.target, c.source);
    hidden.push(c.id);
  }
  const childrenOf = new Map();
  for (const id of diagram.elements) if (parentOf.has(id)) (childrenOf.get(parentOf.get(id)) ?? childrenOf.set(parentOf.get(id), []).get(parentOf.get(id))).push(id);

  const box = (id) => {
    const kids = (childrenOf.get(id) ?? []).map(box);
    if (!kids.length) return { id, kids, ...size(byId.get(id)) };
    const leaves = kids.filter((k) => !k.kids.length);
    const area = kids.reduce((a, k) => a + (k.w + GAP.x) * (k.h + GAP.y), 0);
    const inner = pack(kids, Math.max(Math.sqrt(area) * 1.3, ...kids.map((k) => k.w), leaves.length > 1 ? leaves[0].w * 2 + GAP.x : 0));
    const title = Math.round(byId.get(id).name.length * 7.5) + 40;
    return { id, kids, w: Math.max(inner.w + 2 * PAD.side, title), h: inner.h + PAD.top + PAD.bottom };
  };
  const top = diagram.elements.filter((id) => !parentOf.has(id)).map(box);
  if (top.some((b) => b.kids.length)) {
    top.sort((a, b) => (b.kids.length > 0) - (a.kids.length > 0)); // containers first, stable
    pack(top, MAX_ROW);
  } else if (optIn && top.some((b) => byId.get(b.id).type === "Note")) {
    const proposed = noteCentred(top, byId, model.connectors.filter((c) => inDiagram.has(c.source) && inDiagram.has(c.target)));
    if (!explicit) noteHidden.push(...proposed);
  } else {
    const edges = model.connectors.map((c) => [c.source, c.target]);
    const types = [...new Set(top.map((b) => byId.get(b.id).type))];
    let y = 0;
    const bands = types.map((t) => top.filter((b) => byId.get(b.id).type === t));
    for (const band of bands) {
      layered(band, edges);
      for (const b of band) b.y += y;
      y = Math.max(...band.map((b) => b.y + b.h)) + GAP.y + 60;
    }
    const width = Math.max(...top.map((b) => b.x + b.w));
    for (const band of bands) { const dx = Math.round((width - Math.max(...band.map((b) => b.x + b.w))) / 2); for (const b of band) b.x += dx; }
  }

  const objects = [];
  const place = (b, ox, oy, depth) => {
    const l = ox + b.x, t = oy + b.y;
    objects.push({ id: b.id, l, r: l + b.w, t, b: t + b.h, depth, container: b.kids.length > 0 });
    for (const k of b.kids) place(k, l + PAD.side, t + PAD.top, depth + 1);
  };
  for (const b of top) place(b, MARGIN, MARGIN, 0);
  // hidden: grouping -> member links of members drawn inside their grouping. noteHidden: the model connectors the
  // note-centred layout itself proposes to hide (the plan keeps only those another diagram shows).
  return { objects: ordered(objects), hidden, noteHidden, parentOf };
}
