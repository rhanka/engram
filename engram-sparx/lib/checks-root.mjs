// @ts-check
// What a builder's PLAN creates: the ArchiMate types without XMI and the creation inventory of a root set.
import { assertBuilderShape, builderRuntime } from "./checks-builder.mjs";
import { XMI_CONNECTORS, XMI_ELEMENTS } from "./plan.mjs";

const ARCHIMATE_PREFIX = "ArchiMate3::ArchiMate_";
/**
 * The ArchiMate types a builder's PLAN CREATES that the XMI emitter does not implement (XMI_ELEMENTS, XMI_CONNECTORS
 * of lib/plan.mjs), read from the creation types of its creation records only: PLAN.elements and PLAN.connectors hold
 * what the builder creates (lib/emit-builder.mjs, planData), what it references is in PLAN.refs and
 * PLAN.refConnectors and is not looked at here. A plain bundle or emit plan that creates one has no XMI
 * (plan.xmiUnsupported); such a root set is the model file, the builder and the manifest.
 * @param {any} data the PLAN data
 * @returns {string[]}
 */
export function xmiMissingTypes(data) {
  const of = (list, known) => list.map((x) => (x.eaType.startsWith(ARCHIMATE_PREFIX) ? x.eaType.slice(ARCHIMATE_PREFIX.length) : null)).filter((t) => t !== null && !known.includes(t));
  return [...new Set([...of(data.elements, XMI_ELEMENTS), ...of(data.connectors, XMI_CONNECTORS)])];
}

/**
 * Whether a prerequisite set has no XMI by construction: its builder carries the current plain runtime (a bundle or
 * emit plan, not a plan of views nor a released runtime) and its PLAN creates an ArchiMate type the XMI emitter does
 * not implement. Any other set has an XMI. Returns the list of those types (empty: an XMI is required). Whether that
 * PLAN is a root is checked apart (rootInventory), whatever this returns.
 * @param {string} js
 * @returns {string[]}
 */
export function noXmiTypes(js) {
  if (builderRuntime(js) !== "current") return [];
  try { return xmiMissingTypes(assertBuilderShape(js)); } catch { return []; }
}

/**
 * A prerequisite is a root: the PLAN of its builder creates everything it holds and references nothing. Checked on the
 * data, independently of `needs` (an empty `needs` does not prove that nothing is referenced):
 * - no referenced element or connector (PLAN.refs, PLAN.refConnectors) and no needed entry;
 * - the ids of the created elements and connectors unique, together;
 * - each created element and model connector carries exactly one tagged value, named engram_id (the closed schema
 *   says so; checked here again on the inventory), whose value no other created object of its kind carries; a note
 *   link carries none;
 * - both ends of every created connector, every diagram object, hidden link and route resolve to created objects;
 * - the expected counts of the PLAN are those of its arrays.
 * Returns the CREATION INVENTORY: { elements, connectors } by engram_id, and the created elements by PLAN id.
 * label names the builder in the refusal.
 * @param {any} data the PLAN data
 * @param {string} [label]
 * @returns {{ elements: Map<string, any>, connectors: Map<string, any>, byId: Map<string, any> }}
 */
export function rootInventory(data, label = "the builder") {
  const no = (why) => { throw new Error(`${label} is not a root: ${why}`); };
  if (data.needs.length || data.refs.length || data.refConnectors.length) no(`its PLAN references ${data.refs.length} element(s) and ${data.refConnectors.length} connector(s) and needs ${data.needs.length} entr${data.needs.length === 1 ? "y" : "ies"}; a root creates everything it holds`);
  const ids = new Set();
  for (const x of [...data.elements, ...data.connectors]) { if (ids.has(x.id)) no(`the id ${x.id} is given twice in its PLAN`); ids.add(x.id); }
  const byKey = (list, what) => {
    const found = new Map();
    for (const x of list) {
      if (x.tags.length !== 1 || x.tags[0][0] !== "engram_id") no(`${what} ${x.id} does not carry exactly one engram_id`);
      const value = x.tags[0][1];
      if (found.has(value)) no(`the ${what} engram_id ${value} is created twice (${found.get(value).id}, ${x.id})`);
      found.set(value, x);
    }
    return found;
  };
  const byId = new Map(data.elements.map((e) => [e.id, e]));
  const elements = byKey(data.elements, "element"), links = data.connectors.filter((c) => c.link), connectors = byKey(data.connectors.filter((c) => !c.link), "connector");
  for (const c of links) if (c.tags.length) no(`note link ${c.id} carries a tagged value`);
  for (const c of data.connectors) for (const end of [c.src, c.dst]) if (!byId.has(end)) no(`connector ${c.id} has the end ${end}, which its PLAN does not create`);
  const made = new Set(data.connectors.map((c) => c.id));
  for (const d of data.diagrams) {
    for (const o of d.objects) if (!byId.has(o.e)) no(`diagram ${d.id} shows ${o.e}, which its PLAN does not create`);
    for (const c of [...d.hidden, ...(d.routes ?? []).map((r) => r.c)]) if (!made.has(c)) no(`diagram ${d.id} hides or routes ${c}, which its PLAN does not create`);
  }
  const sum = (list, f) => list.reduce((n, x) => n + f(x), 0), e = data.expect;
  const want = {
    packages: data.packages.length + 1, packageTags: 2, elements: data.elements.length, attributes: sum(data.elements, (x) => x.attrs.length),
    tags: sum(data.elements, (x) => x.tags.length) + sum(data.connectors, (x) => x.tags.length), connectors: data.connectors.length - links.length, noteLinks: links.length,
    refElements: 0, refConnectors: 0, diagrams: data.diagrams.length, diagramObjects: sum(data.diagrams, (d) => d.objects.length), hiddenLinks: sum(data.diagrams, (d) => d.hidden.length),
  };
  for (const [k, v] of Object.entries(want)) if (e[k] !== v) no(`its PLAN expects ${e[k]} ${k}, its arrays hold ${v}`);
  return { elements, connectors, byId };
}
