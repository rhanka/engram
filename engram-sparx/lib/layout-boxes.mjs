// @ts-check
// Box sizes, packing and the layered layout of the computed diagram layout (lib/layout.mjs).
export const ARCHI = { w: 170, h: 70 };
export const GAP = { x: 90, y: 80 };
export const PAD = { top: 45, side: 30, bottom: 30 };
export const MARGIN = 40;
export const MAX_ROW = 2400;
export const NOTE_W = 420;

/**
 * The size of an element's box on a diagram.
 * @param {any} el a model element
 * @returns {{ w: number, h: number }}
 */
export function size(el) {
  if (el.type === "Entity") {
    const longest = Math.max(el.name.length + 4, ...el.attributes.map((a) => a.name.length + a.type.length + (a.pk || a.fk ? 10 : 2) + (a.nullable ? 7 : 0)));
    return { w: Math.max(200, Math.round(longest * 7.2) + 30), h: 46 + 17 * Math.max(1, el.attributes.length) };
  }
  if (el.type === "Note") {
    const chars = el.name.length + el.notes.length + Object.entries(el.tags ?? {}).reduce((a, [k, v]) => a + k.length + v.length + 6, 0);
    return { w: NOTE_W, h: Math.max(70, 17 * (Math.ceil(chars / (NOTE_W / 6.6)) + 2) + 16) };
  }
  return { w: Math.max(ARCHI.w, Math.round(el.name.length * 7.5) + 50), h: ARCHI.h };
}

/**
 * Pack boxes left to right, wrapping near targetWidth. Mutates x/y, returns the bounding size.
 * @param {any[]} boxes
 * @param {number} targetWidth
 * @returns {{ w: number, h: number }}
 */
export function pack(boxes, targetWidth) {
  let x = 0, y = 0, rowH = 0, width = 0;
  for (const b of boxes) {
    if (x > 0 && x + b.w > targetWidth) { x = 0; y += rowH + GAP.y; rowH = 0; }
    b.x = x; b.y = y;
    x += b.w + GAP.x;
    rowH = Math.max(rowH, b.h);
    width = Math.max(width, b.x + b.w);
  }
  return { w: width, h: y + rowH };
}

/**
 * Layer the boxes along the edges (targets above sources), ordered by barycenter. Mutates x/y.
 * @param {any[]} boxes
 * @param {[string, string][]} edges
 * @returns {void}
 */
export function layered(boxes, edges) {
  const ids = new Set(boxes.map((b) => b.id));
  const up = new Map(boxes.map((b) => [b.id, []]));
  for (const [s, t] of edges) if (s !== t && ids.has(s) && ids.has(t)) up.get(s).push(t);
  const level = new Map();
  const depth = (id, trail) => {
    if (level.has(id)) return level.get(id);
    if (trail.has(id)) return 0; // cycle: cut here
    trail.add(id);
    const d = up.get(id).length ? 1 + Math.max(...up.get(id).map((t) => depth(t, trail))) : 0;
    trail.delete(id);
    level.set(id, d);
    return d;
  };
  boxes.forEach((b) => depth(b.id, new Set()));
  const rows = [];
  for (const b of boxes) (rows[level.get(b.id)] ??= []).push(b);
  const rank = new Map();
  rows.forEach((row, li) => {
    if (li > 0) {
      const bary = (b) => { const r = up.get(b.id).map((t) => rank.get(t)).filter((v) => v !== undefined); return r.length ? r.reduce((a, c) => a + c, 0) / r.length : 0.5; };
      const score = new Map(row.map((b) => [b.id, bary(b)]));
      row.sort((a, b) => score.get(a.id) - score.get(b.id));
    }
    row.forEach((b, i) => rank.set(b.id, (i + 0.5) / row.length));
  });
  // Physical rows: a level wider than MAX_ROW wraps.
  const lines = [];
  for (const row of rows.filter(Boolean)) {
    let line = [], w = 0;
    for (const b of row) {
      if (line.length && w + b.w > MAX_ROW) { lines.push(line); line = []; w = 0; }
      line.push(b); w += b.w + GAP.x;
    }
    lines.push(line);
  }
  const widthOf = (line) => line.reduce((a, b) => a + b.w, 0) + GAP.x * (line.length - 1);
  const total = Math.max(...lines.map(widthOf));
  let y = 0;
  for (const line of lines) {
    let x = Math.round((total - widthOf(line)) / 2);
    for (const b of line) { b.x = x; b.y = y; x += b.w + GAP.x; }
    y += Math.max(...line.map((b) => b.h)) + GAP.y + 30;
  }
  // Pull each upper row over the elements that point at it (only when no level had to wrap).
  if (lines.length !== rows.filter(Boolean).length) return;
  const center = (b) => b.x + b.w / 2;
  for (let li = lines.length - 2; li >= 0; li--) {
    const wish = new Map(lines[li].map((b) => {
      const below = boxes.filter((o) => up.get(o.id).includes(b.id) && level.get(o.id) > level.get(b.id));
      return [b.id, below.length ? below.reduce((s, o) => s + center(o), 0) / below.length : center(b)];
    }));
    lines[li].sort((p, q) => wish.get(p.id) - wish.get(q.id));
    let right = -Infinity;
    for (const b of lines[li]) { b.x = Math.round(Math.max(wish.get(b.id) - b.w / 2, right + GAP.x)); right = b.x + b.w; }
  }
  const shift = Math.min(...boxes.map((b) => b.x));
  for (const b of boxes) b.x -= shift;
}
