// @ts-check
// Model -> plan: every EA-facing decision (creation types, stereotypes, tags, GUIDs, layout, expected counts,
// what is created and what is only referenced) is taken here, once, so the JS builder and the XMI agree.
// The identities (GUIDs, owners, engram_ids) are computed by plan-identity.mjs.
import { layoutDiagram } from "./layout.mjs";
import { ENTRY_ID, FINGERPRINT, TAG_MAX, eaConnector, eaElement } from "./model.mjs";
import { assertConnectorIdentities, effectiveReferences, guid, identityOf, persistedId } from "./plan-identity.mjs";

export { assertConnectorIdentities, effectiveReferences, guid, identityOf, persistedId } from "./plan-identity.mjs";

export const DIAGRAM_TYPES = {
  // First type EA accepts wins; "Logical" is the plain UML class diagram every EA edition has.
  archimate: { types: ["ArchiMate3::Business", "Logical"] },
  // IE crow's feet come from the diagram's connector notation, drawn from the association multiplicities.
  erd: { types: ["Extended::Data Modeling", "Logical"], styleKey: "TConnectorNotation", styleValue: "Information Engineering" },
};
export const PACKAGE_TAGS = ["engram_entry", "engram_fingerprint"];
// The element and connector types of the bundle and emit models, which the XMI emitter implements.
export const XMI_ELEMENTS = ["BusinessObject", "DataObject", "Grouping", "Entity", "Note"];
export const XMI_CONNECTORS = ["Association", "Realization", "Aggregation", "Composition", "Specialization", "Relationship"];

/**
 * The plan of a normalised model: every EA-facing decision, for the builder and the XMI emitter.
 * @param {any} model the normalised model
 * @param {{ erdStyle?: string, file?: string, entry?: string, fingerprint?: string, references?: { entry: string, fingerprint: string }[], noteViews?: string[], logFile?: boolean }} [options]
 * @returns {any} the plan
 */
export function buildPlan(model, { erdStyle = "entity", file, entry: seed, fingerprint: print, references = [], noteViews = [], logFile = false } = {}) {
  const entry = seed || model.root.entry;
  const fingerprint = print || model.root.fingerprint;
  if (!ENTRY_ID.test(entry) || entry.length > TAG_MAX) throw new Error(`entry "${entry}" is not an engram entry id (letters, digits, . _ -, at most ${TAG_MAX}): pass --entry`);
  if (!FINGERPRINT.test(fingerprint)) throw new Error(`${entry}: a bundle fingerprint (sha256:<64 hex>, from PROVENANCE.json) is required for the root package: pass --provenance`);
  const refs = effectiveReferences(model, references);
  for (const r of refs) {
    if (!ENTRY_ID.test(r.entry) || r.entry === entry) throw new Error(`reference "${r.entry}" is not another engram entry id`);
    if (!FINGERPRINT.test(r.fingerprint)) throw new Error(`reference ${r.entry}: the fingerprint this model was built against is required`);
  }
  const referenced = new Set(refs.map((r) => r.entry));
  // root.ownership "model": what no referenced entry provides is owned by this model, whoever defines it. Such an
  // object keeps "<defining entry>/<id>" as its engram_id (the binding) and takes its GUID in this model's namespace,
  // over that same string: two models that bind one foreign object never claim one identity. Without it (the models
  // of the bundle and emit paths), an object of an entry that is not referenced is created on that entry's behalf,
  // under that entry's GUID (README, Identity).
  const selfOwned = model.root.ownership === "model";
  const holder = (owner, id) => (selfOwned && owner !== entry && !referenced.has(owner) ? { entry, id: `${owner}/${id}` } : { entry: owner, id });
  const owners = new Map(model.elements.map((e) => [e.id, identityOf(e, entry)]));
  for (const o of owners.values()) if (!ENTRY_ID.test(o.entry)) throw new Error(`owner entry "${o.entry}" is not an engram entry id`);
  const typeOf = new Map(model.elements.map((e) => [e.id, e.type]));
  // engram_id is the only tagged value of an element or connector (guardian rule). Any other tag of the model is
  // kept as a last line of the element notes, so nothing is lost and nothing else becomes a tagged value.
  const folded = (tags) => Object.entries(tags).filter(([k]) => k !== "engram_id").map(([k, v]) => `${k} : ${v}`).join(" ; ");
  const notesOf = (e) => [e.type === "Note" ? e.name : "", e.notes, folded(e.tags) && `[${folded(e.tags)}]`].filter(Boolean).join("\n");

  const elements = model.elements.map((e) => {
    const ea = eaElement(e.type, erdStyle);
    const own = owners.get(e.id), held = holder(own.entry, own.id);
    return {
      id: e.id, owner: own.entry, ownerId: own.id, ref: referenced.has(own.entry), guid: guid(held.entry, "element", held.id),
      label: `${own.entry}/${own.id}`, key: own.id, pkg: e.package, name: e.type === "Note" ? "" : e.name, type: e.type,
      eaType: ea.eaType, stereotype: ea.stereotype, ea, columnFlags: ea.columnFlags === true,
      notes: notesOf(e), tags: [["engram_id", persistedId(own, entry, `element ${e.id}`, referenced.has(own.entry))]],
      attrs: e.attributes.map((a, i) => ({
        guid: guid(held.entry, "attribute", held.id, a.name), name: a.name, type: a.type, pk: a.pk, fk: a.fk !== "" && a.fk !== false, nullable: a.nullable, pos: i,
        notes: [a.notes, typeof a.fk === "string" && a.fk ? `FK -> ${a.fk}` : ""].filter(Boolean).join("\n"),
        stereotype: [a.pk ? "PK" : "", a.fk ? "FK" : ""].filter(Boolean).join(","),
      })),
    };
  });
  const elById = new Map(elements.map((e) => [e.id, e]));
  const identities = []; // the resolved identity of each connector, for assertConnectorIdentities
  const connectors = model.connectors.map((c) => {
    let { source, target } = c;
    // An EA NoteLink runs from the note to what it annotates: a note given as the target is swapped to the source.
    if (typeOf.get(target) === "Note" && typeOf.get(source) !== "Note") [source, target] = [target, source];
    let ea;
    try { ea = eaConnector(c.type, typeOf.get(source), typeOf.get(target)); } catch (e) { throw new Error(`connector ${c.id}: ${e.message}`); }
    // The access mode is kept as a last line of the connector notes, like any tag that is not engram_id: which
    // property the ArchiMate3 MDG uses for it has not been measured on EA (README, "Assumed").
    const notes = [c.notes, c.accessMode ? `[accessMode : ${c.accessMode}]` : ""].filter(Boolean).join("\n");
    // The connector's id in its owner entry: engramId when given (the model id then only names it in this model).
    const cid = c.engramId ?? c.id;
    if (cid.includes("/")) throw new Error(`connector ${c.id}: a connector id cannot hold "/" (its owner entry goes in the "entry" field)`);
    // Owner entry of a connector: its "entry" field; else (root.ownership "model") the model; else the entry of its
    // two ends when they share one, and otherwise (a link across entries: the mapping case) the model that declares
    // it. A referenced owner must own both ends, so that a referenced connector is always found between two elements
    // of its owner's root. Without root.ownership, any owner other than the model's entry must own both ends too.
    const from = elById.get(source), to = elById.get(target);
    const owner = c.entry || (selfOwned || from.owner !== to.owner ? entry : from.owner);
    if (!ENTRY_ID.test(owner)) throw new Error(`connector ${c.id}: owner entry "${owner}" is not an engram entry id`);
    const ends = `(${source} of ${from.owner}, ${target} of ${to.owner})`;
    if (owner !== entry && (referenced.has(owner) || !selfOwned) && (from.owner !== owner || to.owner !== owner)) throw new Error(`connector ${c.id}: owner entry ${owner} does not own both its ends ${ends}; ${referenced.has(owner) ? `a connector of the referenced entry ${owner} is found between two of its elements only` : `only the model's own entry ${entry} may link elements of other entries`}`);
    const ref = referenced.has(owner); // then both ends are referenced elements of that same entry
    // R-B: a new connector between two referenced elements would survive the deletion of the dated package.
    if (!ref && from.ref && to.ref) throw new Error(`connector ${c.id} is new but both its ends (${source}, ${target}) are referenced elements: a link between elements of ${from.owner} and ${to.owner} must come from their own entry`);
    // A note link carries no engram_id: it cannot be looked up in another import.
    if (ref && ea.eaType === "NoteLink") throw new Error(`connector ${c.id}: a note link owned by the referenced entry ${owner} is not supported (note links carry no engram_id to be found by)`);
    const own = { entry: owner, id: cid }, held = holder(owner, cid);
    const persisted = ea.eaType === "NoteLink" ? null : persistedId(own, entry, `connector ${c.id}`, ref);
    identities.push({ id: c.id, owner, key: cid, ref, seed: [held.entry, held.id], engramId: persisted });
    const base = { id: c.id, owner, ref, label: `${owner}/${cid}`, key: cid, guid: guid(held.entry, "connector", held.id), type: c.type, eaType: ea.eaType, ea, src: source, dst: target };
    // A referenced specific element cannot carry a new generalization: UML nests it inside the specific class, which this file does not emit.
    if (!ref && c.type === "Specialization" && ea.eaType !== "NoteLink" && from.ref) throw new Error(`connector ${c.id}: a new specialization whose specific element (${source}) is referenced is not supported`);
    // A link from or to a Note is an EA NoteLink: diagram annotation, not a model connector (no name, notes or tag).
    if (ea.eaType === "NoteLink") return { ...base, link: true, name: "", sc: "", tc: "", srcAgg: 0, notes: "", tags: [] };
    return { ...base, link: false, name: c.name, sc: c.sourceCard, tc: c.targetCard, srcAgg: ea.srcAgg ?? 0, notes, tags: [["engram_id", persisted]] };
  });
  assertConnectorIdentities(identities, entry, selfOwned ? "view relation" : "connector");
  const noteView = new Set(noteViews);
  for (const id of noteView) if (!model.diagrams.some((d) => d.id === id)) throw new Error(`--note-view: unknown diagram ${id}`);
  const isNoteView = (d) => noteView.has(d.id) || d.layout === "note-centred";
  const laid = model.diagrams.map((d) => ({ d, ...layoutDiagram(d, model, { noteCentred: isNoteView(d) }) }));
  const diagrams = laid.map(({ d, objects, hidden }) => ({
    id: d.id, guid: guid(entry, "diagram", d.id), pkg: d.package, name: d.name, kind: d.kind, ...DIAGRAM_TYPES[d.kind],
    objects: objects.map(({ id, ...pos }) => ({ e: id, ...pos })), hidden: [...hidden],
    // A route keeps its bend points only: the two ends are on the borders of the elements, where EA attaches the line
    // itself. EA writes a point "x:y;" with y negative downwards. A straight line has no bend point and is not routed.
    routes: (d.routes ?? []).map((r) => ({ c: r.id, path: r.points.slice(1, -1).map(([x, y]) => `${Math.round(x)}:${-Math.round(y)};`).join("") })).filter((r) => r.path !== ""),
  }));
  // A diagram that lists its connectors shows those only: EA draws every connector whose two ends are on a diagram,
  // so the others between its elements are hidden there (they stay in the model and on the diagrams that list them).
  laid.forEach(({ d }, i) => {
    if (!d.connectors) return;
    const on = new Set(d.elements), listed = new Set(d.connectors);
    for (const c of connectors) if (on.has(c.src) && on.has(c.dst) && !listed.has(c.id) && !diagrams[i].hidden.includes(c.id)) diagrams[i].hidden.push(c.id);
  });
  // The note-centred layout proposes to hide the model connectors; one is hidden only when a diagram that is not a
  // note view still shows it. The grouping -> member links of members drawn inside their grouping are not concerned.
  const shows = (d, c) => d.objects.some((o) => o.e === c.src) && d.objects.some((o) => o.e === c.dst) && !d.hidden.includes(c.id);
  const others = diagrams.filter((_, i) => !isNoteView(laid[i].d));
  laid.forEach(({ noteHidden }, i) => {
    diagrams[i].hidden.push(...noteHidden.filter((id) => others.some((o) => shows(o, connectors.find((x) => x.id === id)))));
  });
  // A route is drawn on a connector the diagram shows: a hidden one is refused.
  for (const d of diagrams) for (const r of d.routes) if (d.hidden.includes(r.c)) throw new Error(`diagram ${d.id}: route of ${r.c}, a connector hidden on that diagram`);
  const packages = model.packages.map((p) => ({ ...p, guid: guid(entry, "package", p.id) }));
  const rootGuid = guid(entry, "root", "");

  // One identity, one object: two model ids that resolve to the same owner identity are refused. The persisted
  // engram_id is a one-to-one image of the identity (bare id, or "<owner>/<id>" with no "/" in either part), so two
  // created objects of a kind never persist the same value either.
  const seen = new Map();
  const claim = (g, what) => { if (seen.has(g)) throw new Error(`GUID collision: ${what} and ${seen.get(g)} resolve to the same identity`); seen.set(g, what); };
  claim(rootGuid, "the root package");
  for (const p of packages) claim(p.guid, `package ${p.id}`);
  for (const e of elements) { claim(e.guid, `element ${e.id} (${e.label})`); for (const a of e.attrs) claim(a.guid, `attribute ${e.id}.${a.name}`); }
  for (const c of connectors) claim(c.guid, `connector ${c.id} (${c.label})`);
  for (const d of diagrams) claim(d.guid, `diagram ${d.id}`);

  // What the XMI emitter does not implement (the views features): such a plan has no XMI (lib/emit-xmi.mjs).
  const xmiUnsupported = [
    [model.root.ownership === "model", "model ownership (root.ownership)"],
    [model.elements.some((e) => !XMI_ELEMENTS.includes(e.type)), `the element types ${[...new Set(model.elements.map((e) => e.type).filter((t) => !XMI_ELEMENTS.includes(t)))].join(", ")}`],
    [model.connectors.some((c) => !XMI_CONNECTORS.includes(c.type)), `the relationship types ${[...new Set(model.connectors.map((c) => c.type).filter((t) => !XMI_CONNECTORS.includes(t)))].join(", ")}`],
    [model.diagrams.some((d) => d.nesting !== undefined || d.connectors !== undefined), "explicit diagram membership (nesting, connectors)"],
    [model.diagrams.some((d) => d.positions !== undefined || d.routes !== undefined), "given positions and routes"],
  ].filter(([used]) => used).map(([, what]) => what);
  const sum = (list, f) => list.reduce((a, x) => a + f(x), 0);
  const made = { elements: elements.filter((e) => !e.ref), connectors: connectors.filter((c) => !c.ref) };
  const needs = refs.filter((r) => elements.some((e) => e.ref && e.owner === r.entry));
  return {
    needs, xmiUnsupported, name: model.root.name,
    // A plan of views: its builder takes the views runtime (diagram links reused, routes), whether it routes or not.
    views: selfOwned || model.diagrams.some((d) => d.nesting !== undefined || d.connectors !== undefined || d.positions !== undefined || d.routes !== undefined), entry, fingerprint, file: file ?? entry, logFile: logFile === true, notes: model.root.notes, rootGuid,
    rootTags: [[PACKAGE_TAGS[0], entry], [PACKAGE_TAGS[1], fingerprint]], packages, elements, connectors, diagrams,
    expect: {
      packages: model.packages.length + 1, packageTags: 2, elements: made.elements.length, attributes: sum(made.elements, (e) => e.attrs.length),
      tags: sum(made.elements, (e) => e.tags.length) + sum(made.connectors, (c) => c.tags.length), connectors: made.connectors.filter((c) => !c.link).length, noteLinks: made.connectors.filter((c) => c.link).length,
      refElements: elements.length - made.elements.length, refConnectors: connectors.length - made.connectors.length,
      diagrams: diagrams.length, diagramObjects: sum(diagrams, (d) => d.objects.length), hiddenLinks: sum(diagrams, (d) => d.hidden.length),
    },
  };
}
