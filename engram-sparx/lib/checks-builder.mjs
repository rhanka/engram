// @ts-check
// Static checks of a builder: ASCII, ES3/ES5 syntax and its exact shape (fixed head + closed-schema PLAN literal +
// fixed runtime). They decide whether the generated code may be executed at all (Node's vm is not a security boundary).
import { parse } from "acorn";
import { HEAD, NECK, RELEASED_RUNTIMES, RUNTIME, RUNTIME_VIEWS, TAIL, asciiLiteral } from "./emit-builder.mjs";
import { ENTRY_ID, FINGERPRINT, TAG_MAX } from "./model.mjs";

/**
 * The first five characters outside printable ASCII (line feed allowed), by offset.
 * @param {string} text
 * @returns {string[]}
 */
export function nonAscii(text) {
  const bad = [];
  for (let i = 0; i < text.length && bad.length < 5; i++) {
    const c = text.charCodeAt(i);
    if (c > 126 || (c < 32 && c !== 10)) bad.push(`offset ${i}: U+${c.toString(16).padStart(4, "0")}`);
  }
  return bad;
}

/**
 * Throws a SyntaxError when the code is not valid at the given ECMAScript version (3 or 5).
 * @type {(code: string, ecmaVersion: 3 | 5, extra?: object) => any}
 */
export const parseEs = (code, ecmaVersion, extra = {}) => parse(code, { ecmaVersion, sourceType: "script", ...(ecmaVersion === 3 ? { allowReserved: "never" } : {}), ...extra });

// Closed schema of the PLAN literal: every object has exactly these keys, in this order, with these value types.
const no = (path, why) => { throw new Error(`PLAN data: ${path} ${why}`); };
const text = (v, p) => { if (typeof v !== "string") no(p, "is not a string"); };
const tagText = (v, p) => { text(v, p); if (v.length > TAG_MAX) no(p, `is longer than ${TAG_MAX} characters`); };
const int = (v, p) => { if (!Number.isInteger(v)) no(p, "is not an integer"); };
const bool = (v, p) => { if (typeof v !== "boolean") no(p, "is not a boolean"); };
const orNull = (f) => (v, p) => { if (v !== null) f(v, p); };
const list = (f, size) => (v, p) => {
  if (!Array.isArray(v) || (size !== undefined && v.length !== size)) no(p, `is not an array${size === undefined ? "" : ` of ${size}`}`);
  v.forEach((x, i) => f(x, `${p}[${i}]`));
};
const record = (shape) => (v, p) => {
  if (v === null || typeof v !== "object" || Array.isArray(v)) no(p, "is not an object");
  const keys = Object.keys(v), want = Object.keys(shape);
  if (keys.length !== want.length || keys.some((k, i) => k !== want[i])) no(p, `has the keys [${keys.join(", ")}], expected exactly [${want.join(", ")}]`);
  for (const k of want) shape[k](v[k], `${p}.${k}`);
};
const tag = (v, p) => { list(tagText, 2)(v, p); if (v[0] !== "engram_id") no(p, "is not an engram_id tagged value"); };
// The two names a prerequisite is bound by, in the forms their fields take elsewhere: an entry id and a fingerprint
// of the generation this import was built against (rootTags is checked on the same two, below).
const entryId = (v, p) => { text(v, p); if (!ENTRY_ID.test(v)) no(p, "is not an engram entry id"); };
const fingerprint = (v, p) => { text(v, p); if (!FINGERPRINT.test(v)) no(p, "is not a sha256 fingerprint (sha256:<64 lowercase hex>)"); };
const connectorType = { eaType: text, base: list(text), stereotype: text, srcAgg: int, dstAgg: int };
const COUNTS = ["packages", "packageTags", "elements", "attributes", "tags", "connectors", "noteLinks", "refElements", "refConnectors", "diagrams", "diagramObjects", "hiddenLinks"];
const planSchema = (routes) => record({
  name: text, entry: tagText, file: text, logFile: bool, notes: text, rootTags: list(list(tagText, 2), 2), expect: record(Object.fromEntries(COUNTS.map((k) => [k, int]))),
  needs: list(record({ entry: entryId, fingerprint, file: text })),
  refs: list(record({ id: text, entry: entryId, key: tagText })),
  refConnectors: list(record({ id: text, entry: entryId, src: text, dst: text, key: tagText, ...connectorType })),
  packages: list(record({ id: text, name: text, parent: orNull(text) })),
  elements: list(record({
    id: text, pkg: orNull(text), name: text, eaType: text, stereotype: text, base: text, readStereotype: text, columnFlags: bool, notes: text, tags: list(tag, 1),
    attrs: list(record({ name: text, type: text, notes: text, pk: bool, fk: bool, nullable: bool, stereotype: text })),
  })),
  connectors: list(record({ id: text, ...connectorType, link: bool, src: text, dst: text, name: text, sc: text, tc: text, notes: text, tags: list(tag) })),
  diagrams: list(record({
    id: text, pkg: orNull(text), name: text, types: list(text), styleKey: text, styleValue: text,
    objects: list(record({ e: text, l: int, r: int, t: int, b: int, z: int })), hidden: list(text),
    ...(routes ? { routes: list(record({ c: text, path: text })) } : {}),
  })),
});
// Two builders exist: the plain one (bundle and emit plans), and the one of a plan of views (its diagrams carry
// "routes", possibly empty, and its runtime the views block). Each is head + its own closed schema + its own fixed
// runtime.
const PLAN_SCHEMA = planSchema(false), PLAN_SCHEMA_VIEWS = planSchema(true);

/**
 * The runtime a builder carries: "current", "views", the id of a released runtime (RELEASED_RUNTIMES, accepted only
 * when `released` is true: a prerequisite builder) or null.
 * @param {string} js
 * @param {{ released?: boolean }} [options]
 * @returns {string | null}
 */
export function builderRuntime(js, { released = false } = {}) {
  if (js.endsWith(NECK + RUNTIME_VIEWS + TAIL)) return "views";
  if (js.endsWith(NECK + RUNTIME + TAIL)) return "current";
  return (released && RELEASED_RUNTIMES.find((r) => js.endsWith(NECK + r.text + TAIL))?.id) || null;
}

/**
 * The builder must be exactly: fixed head + one data literal + this generator's fixed runtime (for a prerequisite,
 * `released`: or a released runtime). The literal must be
 * JSON in the generator's own canonical form (so: no code, comment, getter, duplicate or reordered key), its root an
 * object of the closed PLAN schema, carrying the two provenance tagged values of its entry and one engram_id per
 * element and model connector. Returns the data.
 * @param {string} js
 * @param {{ released?: boolean }} [options]
 * @returns {any} the PLAN data
 */
export function assertBuilderShape(js, { released = false } = {}) {
  const kind = builderRuntime(js, { released });
  const routing = kind === "views";
  const tail = NECK + (routing ? RUNTIME_VIEWS : kind !== null && kind !== "current" ? RELEASED_RUNTIMES.find((r) => r.id === kind).text : RUNTIME) + TAIL;
  if (!js.startsWith(HEAD) || !js.endsWith(tail) || js.length < HEAD.length + tail.length) throw new Error("the builder is not head + PLAN literal + fixed runtime");
  const literal = js.slice(HEAD.length, js.length - tail.length);
  let data;
  try { data = JSON.parse(literal); } catch (e) { throw new Error(`the PLAN literal is not JSON data: ${e.message}`); }
  if (asciiLiteral(data) !== literal) throw new Error("the PLAN literal is not in canonical form (duplicate or reordered keys, other formatting)");
  (routing ? PLAN_SCHEMA_VIEWS : PLAN_SCHEMA)(data, "PLAN");
  if (routing) {
    // A route: once per diagram, on a connector of the plan (created or referenced) whose two ends are on that
    // diagram and which the diagram does not hide.
    const known = new Map([...data.connectors, ...data.refConnectors].map((c) => [c.id, c]));
    for (const d of data.diagrams) {
      const on = new Set(d.objects.map((o) => o.e)), routed = d.routes.map((r) => r.c);
      if (new Set(routed).size !== routed.length) no(`PLAN.diagrams ${d.id}`, "routes a connector twice");
      for (const r of d.routes) {
        if (!/^(-?\d+:-?\d+;)+$/.test(r.path)) no(`PLAN.diagrams ${d.id}`, `route of ${r.c} is not "x:y;" points`);
        const c = known.get(r.c);
        if (!c) no(`PLAN.diagrams ${d.id}`, `route of ${r.c}, which is not a connector of the plan`);
        if (!on.has(c.src) || !on.has(c.dst)) no(`PLAN.diagrams ${d.id}`, `route of ${r.c}, whose two ends are not both on the diagram`);
        if (d.hidden.includes(r.c)) no(`PLAN.diagrams ${d.id}`, `route of ${r.c}, a connector the diagram hides`);
      }
    }
  }
  if (!ENTRY_ID.test(data.entry)) no("PLAN.entry", "is not an engram entry id");
  const [[entryTag, entry], [printTag, print]] = data.rootTags;
  if (entryTag !== "engram_entry" || entry !== data.entry || printTag !== "engram_fingerprint" || !FINGERPRINT.test(print)) no("PLAN.rootTags", "is not engram_entry + engram_fingerprint of the entry");
  for (const c of data.connectors) if (c.tags.length !== (c.link ? 0 : 1)) no(`PLAN.connectors ${c.id}`, "does not carry exactly one engram_id (none on a note link)");
  return data;
}

/**
 * The static checks that decide whether a builder may be executed. Throws on the first one that fails.
 * @param {string} js
 * @param {{ released?: boolean }} [options]
 * @returns {any} the PLAN data
 */
export function assertExecutable(js, options = {}) {
  const bad = nonAscii(js);
  if (bad.length) throw new Error(`not ASCII: ${bad.join(", ")}`);
  parseEs(js, 3);
  parseEs(js, 5);
  return assertBuilderShape(js, options);
}

/**
 * What the rehearsal executes for a prerequisite builder that passed the static checks: the builder itself, or, when
 * it carries a released runtime, its own PLAN literal under the current runtime. The literal decides what is created;
 * the released runtime differs only in its read-back and reporting (RELEASED_RUNTIMES), which the mock of the measured
 * repository would fail where EA's content is right.
 * @param {string} js
 * @returns {string}
 */
export function rehearsalBuilder(js) {
  const kind = builderRuntime(js, { released: true });
  if (kind === "current" || kind === "views") return js;
  const tail = NECK + RELEASED_RUNTIMES.find((r) => r.id === kind).text + TAIL, own = HEAD + js.slice(HEAD.length, js.length - tail.length) + NECK + RUNTIME + TAIL;
  assertExecutable(own);
  return own;
}
