// @ts-check
// Where the objects a model references are defined: in the XMI of their owner entry, or created by the builder of an
// owner set without XMI.
import { assertBuilderShape } from "./checks-builder.mjs";
import { rootInventory } from "./checks-root.mjs";
import { xmiProvenance, xmlStats } from "./checks-xmi.mjs";
import { umlBase } from "./emit-xmi.mjs";

/**
 * Referenced objects must be defined by the XMI of their owner entry (imported first), and only there: inside its one
 * root package, which must carry the provenance this model was built against (GUIDs do not depend on the
 * fingerprint; a tagged value elsewhere in the file proves nothing about that root), as the kind of object this
 * model takes it for (a GUID carried by something else is not the referenced object). ownIds: the ids of this
 * model's own XMI, where a referenced object may not be re-emitted. Returns the XMI ids of the referenced objects.
 * @param {any} plan
 * @param {any[]} prerequisites
 * @param {Set<string>} ownIds
 * @param {boolean} [withXmi]
 * @returns {Set<string>} the XMI ids of the referenced objects
 */
export function referencedInPrerequisites(plan, prerequisites, ownIds, withXmi = false) {
  const same = (label, got, want) => { if (got !== want) throw new Error(`${label}: got ${got}, expected ${want}`); };
  const id = (x) => `EAID_${x.guid.replace(/-/g, "_")}`;
  const provided = new Map();
  const external = new Set();
  // A prerequisite set without XMI (noXmiTypes): what this model references is looked up in the PLAN of its builder,
  // the data its import creates - an element by its engram_id, a connector by its engram_id between the elements of
  // the expected engram_ids, each exactly once, of the creation type this model expects. An XMI of this model could
  // not point at them (no XMI defines them): it is refused.
  for (const p of prerequisites.filter((q) => q.xmi == null)) {
    if (withXmi && plan.needs.some((n) => n.entry === p.entry)) throw new Error(`the prerequisite ${p.entry} has no XMI: the XMI of this model would point at objects no XMI defines; its import path is the JS builder`);
    // The creation inventory of that root (validated: references nothing, one creation per engram_id, ends resolved).
    const inventory = rootInventory(assertBuilderShape(p.js, { released: true }), `the builder of ${p.entry}`);
    const elById = new Map(plan.elements.map((e) => [e.id, e]));
    const created = (x) => { const found = inventory.elements.get(x.key); if (!found) throw new Error(`referenced object ${x.label} is not created by the builder of ${p.entry} (a set without XMI)`); return found; };
    for (const x of plan.elements.filter((e) => e.ref && e.owner === p.entry)) {
      const found = created(x);
      if (found.eaType !== x.eaType) throw new Error(`referenced object ${x.label} is created as ${found.eaType} by the builder of ${p.entry}, ${x.eaType} expected`);
      external.add(id(x));
    }
    for (const x of plan.connectors.filter((c) => c.ref && c.owner === p.entry)) {
      // Both ends: referenced elements of that same entry, each in its creation inventory.
      const [from, to] = [elById.get(x.src), elById.get(x.dst)];
      for (const end of [from, to]) if (!end.ref || end.owner !== p.entry) throw new Error(`referenced object ${x.label} has the end ${end.label}, which is not an element of ${p.entry}`);
      const [src, dst] = [created(from), created(to)];
      const found = inventory.connectors.get(x.key);
      if (!found) throw new Error(`referenced object ${x.label} is not created by the builder of ${p.entry} (a set without XMI)`);
      const ends = [inventory.byId.get(found.src).tags[0][1], inventory.byId.get(found.dst).tags[0][1]];
      if (found.eaType !== x.eaType || found.src !== src.id || found.dst !== dst.id) throw new Error(`referenced object ${x.label} is ${found.eaType} from ${ends[0]} to ${ends[1]} in the builder of ${p.entry}, ${x.eaType} from ${from.key} to ${to.key} expected`);
      external.add(id(x));
    }
  }
  for (const p of prerequisites.filter((q) => q.xmi != null)) {
    const ps = xmlStats(p.xmi), theirs = xmiProvenance(ps, `prerequisite XMI of ${p.entry}`);
    same(`prerequisite XMI of ${p.entry}: engram_entry`, theirs.entry, p.entry);
    const need = plan.needs.find((n) => n.entry === p.entry);
    if (need) same(`prerequisite XMI of ${p.entry}: engram_fingerprint`, theirs.fingerprint, need.fingerprint);
    provided.set(p.entry, ps.rootIds);
  }
  const metaclass = (x) => (x.src === undefined ? (x.type === "Note" ? "uml:Comment" : "uml:Class") : `uml:${umlBase(x.eaType)}`);
  const withoutXmi = new Set(prerequisites.filter((q) => q.xmi == null).map((q) => q.entry));
  for (const x of [...plan.elements, ...plan.connectors].filter((y) => y.ref && !withoutXmi.has(y.owner))) {
    const r = id(x), found = provided.get(x.owner)?.get(r);
    external.add(r);
    if (ownIds.has(r)) throw new Error(`referenced object re-emitted: ${r}`);
    if (found !== undefined && found !== metaclass(x)) throw new Error(`referenced object ${r} (${x.label}) is a ${found || "untyped object"} in the prerequisite XMI of ${x.owner}, ${metaclass(x)} expected`);
    if (found === undefined) throw new Error(`referenced object ${r} (${x.label}) is not defined inside the root package of the prerequisite XMI of ${x.owner}`);
  }
  return external;
}
