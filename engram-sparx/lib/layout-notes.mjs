// @ts-check
// The note-centred view of the computed diagram layout (lib/layout.mjs), opt-in only.
import { NOTE_W } from "./layout-boxes.mjs";

/**
 * Note-centred view: element columns left and right, notes between, each note level with what it annotates. Mutates
 * x/y. Returns the ids of the connectors to hide (everything that is not a note link).
 * @param {any[]} boxes
 * @param {Map<string, any>} byId
 * @param {any[]} connectors
 * @returns {string[]}
 */
export function noteCentred(boxes, byId, connectors) {
  const isNote = (id) => byId.get(id).type === "Note";
  const notes = boxes.filter((b) => isNote(b.id)), others = boxes.filter((b) => !isNote(b.id));
  const types = [...new Set(others.map((b) => byId.get(b.id).type))];
  // First element type on the left, every other type on the right (one type only: all on the left).
  const left = others.filter((b) => byId.get(b.id).type === types[0]), right = others.filter((b) => byId.get(b.id).type !== types[0]);
  const side = new Map([...left.map((b) => [b.id, "L"]), ...right.map((b) => [b.id, "R"])]);
  const linked = new Map(notes.map((n) => [n.id, []]));
  for (const c of connectors) {
    if (isNote(c.source) && !isNote(c.target)) linked.get(c.source).push(c.target);
    if (isNote(c.target) && !isNote(c.source)) linked.get(c.target).push(c.source);
  }
  // Two note columns when there are many notes: a note that annotates a left element goes next to the left column.
  const two = notes.length > 12 && right.length > 0;
  const colA = two ? notes.filter((n) => linked.get(n.id).some((id) => side.get(id) === "L")) : notes;
  const colB = two ? notes.filter((n) => !colA.includes(n)) : [];
  while (two && colA.length > colB.length + 1) { // rebalance with the notes that lean most to the right
    const lean = (n) => linked.get(n.id).filter((id) => side.get(id) === "R").length - linked.get(n.id).filter((id) => side.get(id) === "L").length;
    colB.push(colA.splice(colA.indexOf([...colA].sort((p, q) => lean(q) - lean(p))[0]), 1)[0]);
  }
  const stackH = (col, gap) => col.reduce((a, b) => a + b.h, 0) + gap * Math.max(0, col.length - 1);
  const height = Math.max(stackH(left, 40), stackH(right, 40), stackH(colA, 24), stackH(colB, 24));
  const spread = (col, x) => { // evenly over the full height, in the current order
    const gap = col.length > 1 ? (height - col.reduce((a, b) => a + b.h, 0)) / (col.length - 1) : 0;
    let y = col.length > 1 ? 0 : (height - (col[0]?.h ?? 0)) / 2;
    for (const b of col) { b.x = x; b.y = Math.round(y); y += b.h + gap; }
  };
  const mid = (b) => b.y + b.h / 2;
  const at = new Map(boxes.map((b) => [b.id, b]));
  const wish = (n) => { const l = linked.get(n.id).map((id) => mid(at.get(id))); return l.length ? l.reduce((a, c) => a + c, 0) / l.length : 0; };
  const wLeft = Math.max(0, ...left.map((b) => b.w)), wRight = Math.max(0, ...right.map((b) => b.w));
  const xA = wLeft + 160, xB = xA + NOTE_W + 70, xRight = (two ? xB : xA) + NOTE_W + 160;
  spread(left, 0); spread(right, xRight); spread(colA, xA); spread(colB, xB);
  for (const b of left) b.x = wLeft - b.w; // right-align the left column towards the notes
  // Order the right column by the notes that point at it, then the notes by what they annotate; two passes settle it.
  for (let pass = 0; pass < 2; pass++) {
    for (const col of [colA, colB]) { const w = new Map(col.map((n) => [n.id, wish(n)])); col.sort((p, q) => w.get(p.id) - w.get(q.id)); }
    spread(colA, xA); spread(colB, xB);
    const pull = new Map(right.map((b) => { const ns = notes.filter((n) => linked.get(n.id).includes(b.id)).map(mid); return [b.id, ns.length ? ns.reduce((a, c) => a + c, 0) / ns.length : mid(b)]; }));
    right.sort((p, q) => pull.get(p.id) - pull.get(q.id));
    spread(right, xRight);
  }
  return connectors.filter((c) => !isNote(c.source) && !isNote(c.target)).map((c) => c.id);
}
