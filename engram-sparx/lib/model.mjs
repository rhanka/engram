// @ts-check
// engram-sparx-model/1: the neutral model contract between engram-side producers and the Sparx EA emitters.
// { format|contract, root:{name,notes}, packages[], elements[], connectors[], diagrams[] } - see ../README.md.
// The vocabulary of the contract is in model-contract.mjs, the EA creation types in model-ea.mjs.
import { ACCESS_MODES, CONNECTOR_TYPES, DIAGRAM_KINDS, ELEMENT_TYPES, FORMAT, OWNERSHIPS, WITH_CARDINALITY } from "./model-contract.mjs";

export { ACCESS_MODES, ARCHIMATE_RELATIONS, CONNECTOR_TYPES, DIAGRAM_KINDS, ELEMENT_TYPES, ENTRY_ID, FINGERPRINT, FORMAT, OWNERSHIPS, TAG_MAX } from "./model-contract.mjs";
export { archimateRule, eaConnector, eaElement, isArchimate } from "./model-ea.mjs";

/**
 * Validate and normalise a model. Returns { model, warnings }; throws one Error listing every violation.
 * @param {any} input a engram-sparx-model/1 object
 * @returns {{ model: any, warnings: string[] }}
 */
export function normalize(input) {
  const errors = [], warnings = [];
  const str = (v) => (v === null || v === undefined ? "" : String(v));
  // Producers name the key "format" or "contract"; each one that is present must be right.
  for (const key of ["format", "contract"]) if (key in input && input[key] !== FORMAT) errors.push(`${key} is ${input[key]}, expected ${FORMAT}`);
  if (!input.root || !str(input.root.name)) errors.push("root.name is required");
  const ids = new Set();
  const uniq = (kind, id) => {
    if (typeof id !== "string" || id === "") errors.push(`${kind} id must be a non-empty string (got ${JSON.stringify(id)})`);
    else if (ids.has(id)) errors.push(`duplicate id ${id}`);
    ids.add(id);
  };

  const packages = (input.packages ?? []).map((p) => ({ id: p.id, name: str(p.name), parent: p.parent ?? null }));
  packages.forEach((p) => uniq("package", p.id));
  const pkgIds = new Set(packages.map((p) => p.id));
  for (const p of packages) if (p.parent !== null && !pkgIds.has(p.parent)) errors.push(`package ${p.id}: unknown parent ${p.parent}`);
  // Parents before children; a cycle leaves packages unplaced.
  const ordered = [], placed = new Set();
  for (let pass = 0; pass <= packages.length && ordered.length < packages.length; pass++)
    for (const p of packages)
      if (!placed.has(p.id) && (p.parent === null || placed.has(p.parent))) { ordered.push(p); placed.add(p.id); }
  if (ordered.length < packages.length && errors.length === 0) errors.push("package parent cycle");

  const elements = (input.elements ?? []).map((e) => ({
    id: e.id, entry: str(e.entry), package: e.package ?? null, name: str(e.name), type: e.type, notes: str(e.notes),
    tags: Object.fromEntries(Object.entries(e.tags ?? {}).map(([k, v]) => [k, str(v)])),
    attributes: (e.attributes ?? []).map((a) => ({
      name: str(a.name), type: str(a.type), notes: str(a.notes), pk: a.pk === true,
      fk: a.fk === true ? true : str(a.fk === false ? "" : a.fk), nullable: a.nullable === true,
    })),
  }));
  const byId = new Map();
  for (const e of elements) {
    uniq("element", e.id);
    byId.set(e.id, e);
    if (!ELEMENT_TYPES.includes(e.type)) errors.push(`element ${e.id}: unknown type ${e.type}`);
    if (e.package !== null && !pkgIds.has(e.package)) errors.push(`element ${e.id}: unknown package ${e.package}`);
    if (e.type !== "Entity" && e.attributes.length) warnings.push(`element ${e.id}: attributes on a ${e.type} are ignored (attributes go on ERD entities only)`);
    if (e.type !== "Entity") e.attributes = [];
    const names = e.attributes.map((a) => a.name);
    for (const n of new Set(names)) {
      if (n === "") errors.push(`element ${e.id}: attribute without name`);
      if (names.indexOf(n) !== names.lastIndexOf(n)) errors.push(`element ${e.id}: attribute ${n} is declared twice`);
    }
  }

  const connectors = (input.connectors ?? []).map((c) => ({
    id: c.id, entry: str(c.entry), type: c.type, source: c.source, target: c.target, name: str(c.name),
    sourceCard: str(c.sourceCard), targetCard: str(c.targetCard), notes: str(c.notes),
    // Optional members are kept only when given, so that a model without them is written as before.
    // A supplied access mode is kept as it is, falsy included, so that validation sees it and refuses what is not one.
    ...(c.accessMode === undefined ? {} : { accessMode: c.accessMode }),
    // engramId: the id the owner entry gives the connector, when it is not the model id (two entries may use one id).
    ...(c.engramId === undefined ? {} : { engramId: c.engramId }),
  }));
  for (const c of connectors) {
    uniq("connector", c.id);
    if (!CONNECTOR_TYPES.includes(c.type)) errors.push(`connector ${c.id}: unknown type ${c.type}`);
    if (c.engramId !== undefined && (typeof c.engramId !== "string" || c.engramId === "" || c.engramId.includes("/"))) errors.push(`connector ${c.id}: engramId ${JSON.stringify(c.engramId)} is not a non-empty id without "/" (the entry goes in the "entry" field)`);
    if (c.accessMode !== undefined && (c.type !== "Access" || !ACCESS_MODES.includes(c.accessMode))) errors.push(`connector ${c.id}: accessMode ${JSON.stringify(c.accessMode)} (an Access relationship takes ${ACCESS_MODES.join(" | ")})`);
    for (const end of ["source", "target"]) if (!byId.has(c[end])) errors.push(`connector ${c.id}: unknown ${end} ${c[end]}`);
    for (const end of ["sourceCard", "targetCard"]) {
      if (c[end] === "*") errors.push(`connector ${c.id}: bare "*" multiplicity (the modelling convention forbids it)`);
      if (c[end] !== "" && !WITH_CARDINALITY.has(c.type)) {
        warnings.push(`connector ${c.id}: ${end} dropped, multiplicities go on associations only (modelling convention)`);
        c[end] = "";
      }
    }
  }

  const diagrams = (input.diagrams ?? []).map((d) => ({
    id: d.id, package: d.package ?? null, name: str(d.name), kind: d.kind, layout: str(d.layout), elements: [...(d.elements ?? [])],
    // Optional, kept only when given: nesting { child: parent } (the child is drawn inside the parent on this diagram),
    // connectors [ids] (the only connectors this diagram shows), positions [{ id, x, y, w, h }] (top-left origin, EA units).
    ...(d.nesting === undefined ? {} : { nesting: { ...d.nesting } }),
    ...(d.connectors === undefined ? {} : { connectors: [...d.connectors] }),
    ...(d.positions === undefined ? {} : { positions: d.positions.map((p) => ({ id: p?.id, x: p?.x, y: p?.y, w: p?.w, h: p?.h })) }),
    // routes [{ id: connector, points: [[x, y], ...] }]: the line of a connector on this diagram, from its source to its
    // target, in the coordinates of positions (which it requires).
    ...(d.routes === undefined ? {} : { routes: d.routes.map((r) => ({ id: r?.id, points: Array.isArray(r?.points) ? r.points.map((p) => (Array.isArray(p) ? [p[0], p[1]] : [p?.x, p?.y])) : [] })) }),
  }));
  const connectorById = new Map(connectors.map((c) => [c.id, c]));
  for (const d of diagrams) {
    const shown = new Set(d.elements);
    for (const [child, parent] of Object.entries(d.nesting ?? {})) {
      if (!shown.has(child) || !shown.has(parent)) errors.push(`diagram ${d.id}: nesting ${child} in ${parent} names an element that is not on the diagram`);
      const trail = new Set([child]);
      for (let p = parent; p !== undefined; p = d.nesting[p]) { if (trail.has(p)) { errors.push(`diagram ${d.id}: nesting cycle through ${p}`); break; } trail.add(p); }
    }
    if (new Set(d.connectors ?? []).size !== (d.connectors ?? []).length) errors.push(`diagram ${d.id}: a connector is listed twice`);
    for (const id of d.connectors ?? []) {
      const c = connectorById.get(id);
      if (!c) errors.push(`diagram ${d.id}: unknown connector ${id}`);
      else if (!shown.has(c.source) || !shown.has(c.target)) errors.push(`diagram ${d.id}: connector ${id} has an end that is not on the diagram`);
    }
    if (d.positions) {
      const placed = d.positions.map((p) => p.id);
      if (placed.length !== d.elements.length || new Set(placed).size !== placed.length || placed.some((id) => !shown.has(id))) errors.push(`diagram ${d.id}: positions must give each element of the diagram once (${placed.length} given for ${d.elements.length} elements)`);
      for (const p of d.positions) if (![p.x, p.y, p.w, p.h].every((v) => Number.isFinite(v)) || p.x < 0 || p.y < 0 || p.w <= 0 || p.h <= 0) errors.push(`diagram ${d.id}: position of ${p.id} is not x, y >= 0 and w, h > 0`);
      if (d.layout !== "") errors.push(`diagram ${d.id}: positions and layout "${d.layout}" exclude each other`);
    }
    if (d.routes) {
      if (!d.positions) errors.push(`diagram ${d.id}: routes need positions`);
      if (new Set(d.routes.map((r) => r.id)).size !== d.routes.length) errors.push(`diagram ${d.id}: a connector is routed twice`);
      for (const r of d.routes) {
        const c = connectorById.get(r.id);
        if (!c || !shown.has(c.source) || !shown.has(c.target) || (d.connectors && !d.connectors.includes(r.id))) errors.push(`diagram ${d.id}: route of ${r.id}, which is not a connector shown on the diagram`);
        if (r.points.length < 2 || r.points.some((p) => !Number.isFinite(p[0]) || !Number.isFinite(p[1]))) errors.push(`diagram ${d.id}: route of ${r.id} is not two or more [x, y] points`);
      }
    }
    uniq("diagram", d.id);
    if (!DIAGRAM_KINDS.includes(d.kind)) errors.push(`diagram ${d.id}: unknown kind ${d.kind}`);
    if (!["", "note-centred"].includes(d.layout)) errors.push(`diagram ${d.id}: unknown layout ${d.layout}`);
    if (d.package !== null && !pkgIds.has(d.package)) errors.push(`diagram ${d.id}: unknown package ${d.package}`);
    if (new Set(d.elements).size !== d.elements.length) errors.push(`diagram ${d.id}: an element is listed twice`);
    for (const id of d.elements) if (!byId.has(id)) errors.push(`diagram ${d.id}: unknown element ${id}`);
  }
  if (input.root && input.root.ownership !== undefined && !OWNERSHIPS.includes(input.root.ownership)) errors.push(`root.ownership ${JSON.stringify(input.root.ownership)} (absent, or ${OWNERSHIPS.join(" | ")})`);
  if (errors.length) throw new Error(`invalid ${FORMAT}:\n- ${errors.join("\n- ")}`);
  // references: entries imported beforehand by their own file, each with the bundle fingerprint this model was built against.
  const references = [...(input.root.references ?? [])].map((r) => (typeof r === "string" ? { entry: r, fingerprint: "" } : { entry: str(r.entry), fingerprint: str(r.fingerprint) }));
  const root = { name: str(input.root.name), notes: str(input.root.notes), entry: str(input.root.entry) || str(input.root.name), fingerprint: str(input.root.fingerprint), references, ...(input.root.ownership === undefined ? {} : { ownership: input.root.ownership }) };
  return { model: { format: FORMAT, root, packages: ordered, elements, connectors, diagrams }, warnings };
}
