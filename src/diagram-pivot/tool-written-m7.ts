import { eaApplications } from "./xmi/xmi-ea-admit.js";
// Local M7 evidence only. A foreign file has no M6 baseline carrier. Import
// through admission and the profile projector, keeping bindings in memory.
import { canonicalBytes } from "../ontology-guardian/canonical.js";
import { refuse } from "./check-internal.js";
import { ERD_ENTITY_TYPE } from "./erd-pivot.js";
import { XMI_DESCRIPTOR } from "./sparx-descriptors.js";
import { sealSparxState } from "./sparx-state.js";
import type { XmlElement } from "./xml-read.js";
import { admitXmi } from "./xmi/xmi-admit.js";
import { headerOf, semanticProjectionOf, viewProjectionOf, xmiWriteInputOf } from "./xmi/xmi-gate-snapshots.js";
import { projectXmiArchi, type XmiArchiProjection } from "./xmi/xmi-map-archi.js";
import { projectXmiErd, type XmiErdProjection } from "./xmi/xmi-map-erd.js";
import { attr, kids } from "./xmi/xmi-map-metadata-helpers.js";
import { elementKey, indexSheets } from "./xmi/xmi-map-shared.js";
import { writeXmi } from "./xmi/xmi-write.js";

type Projection = XmiArchiProjection | XmiErdProjection;

// Compare definitions in document order, including model, ends and views.
// References (including repeated diagram subjects) never add identifiers.
function definitions(root: XmlElement) {
  const ids: [string, string][] = [];
  function visit(el: XmlElement) {
    // Include lexical xmi:id in embedded profiles with a local XMI binding.
    const id = attr(el, "xmi:id") ?? el.attributes.find(a => a.name === "xmi:id")?.value;
    if (id !== undefined) ids.push([elementKey(el), id]);
    for (const child of el.children) if (typeof child !== "string") visit(child);
  }
  visit(root);
  return ids;
}

function observe(root: XmlElement, p: Projection) {
  const ids = definitions(root);
  const classes = p.elements.filter(e => e.type === ERD_ENTITY_TYPE);
  const drawings = new Map<string, string[]>();
  const refs = new Map<string, string>();
  for (const view of p.views) {
    for (const n of view.nodes) {
      const views = drawings.get(n.entity) ?? [];
      views.push(view.view);
      drawings.set(n.entity, views);
      refs.set(n.occurrence, n.entity);
    }
    for (const edge of view.edges) refs.set(edge.occurrence, edge.relation);
  }
  const repeats = [...drawings.values()].filter(views => views.length > 1);
  const boxes = new Map<string, string>(), waypoints = new Map<string, string>();
  for (const view of p.placements) for (const [occ, placement] of Object.entries(view.placements)) {
    const key = canonicalBytes([view.view, occ, refs.get(occ.split(/\/(?:label|ea)\b/)[0]!)]);
    if ("box" in placement) boxes.set(key, canonicalBytes(placement.box));
    else placement.waypoints.forEach((point, i) => waypoints.set(`${key}/${i}`, canonicalBytes(point)));
  }
  const counts = {
    elements: p.elements.length, relationships: p.relations.length, views: p.views.length, classes: classes.length,
    attributes: classes.reduce((n, e) => n + e.parts.length, 0), associations: p.profile === "archimate@2" ? 0 : p.relations.length,
    identifiers: ids.length, taggedValues: p.metadata.reduce((n, m) => n + (m.fields.taggedValues?.length ?? 0), 0),
    repeatedElements: repeats.length, repeatedOccurrences: repeats.reduce((n, views) => n + views.length, 0),
    boxes: boxes.size, waypoints: waypoints.size,
  };
  return { counts, boxes, waypoints, projection: canonicalBytes([ids, semanticProjectionOf(p), viewProjectionOf(p, false)]) };
}

function preservation(before: Map<string, string>, after: Map<string, string>) {
  let preserved = 0;
  for (const [key, value] of before) if (after.get(key) === value) preserved++;
  return { preserved, total: before.size };
}

function compare(before: ReturnType<typeof observe>, after: ReturnType<typeof observe>) {
  const source = before.counts, roundTrip = after.counts;
  const keys = Object.keys(source) as (keyof typeof source)[];
  const equal = Object.fromEntries(keys.map(k => [k, source[k] === roundTrip[k]]));
  const boxes = preservation(before.boxes, after.boxes), waypoints = preservation(before.waypoints, after.waypoints);
  const report = { source, roundTrip, equal, boxes, waypoints };
  const loss = (path: string) => ({ ...report, ...refuse([{ kind: "refused", code: "codec-projection-incomplete", path, message: "XMI round trip changed" }]) });
  if (boxes.preserved !== boxes.total || waypoints.preserved !== waypoints.total || !equal.boxes || !equal.waypoints) return loss("placements");
  if (before.projection !== after.projection) return loss("projection");
  return { status: "ok" as const, ...report };
}

export function runXmiM7(bytes: Uint8Array) {
  const empty = sealSparxState({ codec: XMI_DESCRIPTOR.id, version: XMI_DESCRIPTOR.version, bindings: [], baselines: [] });
  if (empty.status === "refused") return empty;
  const admitted = admitXmi(bytes, { state: empty.state });
  if (admitted.status === "refused") return admitted;
  const { root, bindings, holder, target } = admitted;
  const archi = projectXmiArchi(admitted);
  // A broken explicitly marked ArchiMate model must not fall through to ERD.
  const marked = eaApplications(root, "ArchiMate3").length > 0 || indexSheets(root, []).all.some(({ element }) =>
    /^archimate/i.test(attr(kids(element, "properties")[0], "stereotype") ?? attr(element, "type") ?? ""));
  const project = archi.status === "ok" || marked ? projectXmiArchi : projectXmiErd;
  const pivot = project === projectXmiArchi ? archi : projectXmiErd(admitted);
  if (pivot.status === "refused") return pivot;
  const extensions = kids(root, "Extension");
  const sheets = extensions.find(ext => ["elements", "connectors", "diagrams"].some(name => kids(ext, name).length > 0));
  const options = {
    bindings, holder, tool: target.tool, exporterVersion: headerOf(root).exporterVersion,
    extender: attr(sheets ?? extensions[0], "extender"),
  };
  function roundTrip(input: Projection) {
    const source = observe(root, input);
    const written = writeXmi(xmiWriteInputOf(input), options);
    if (written.status === "refused") return written;
    const read = admitXmi(written.bytes);
    if (read.status === "refused") return read;
    const again = project(read);
    if (again.status === "refused") return again;
    return compare(source, observe(read.root, again));
  }
  const result = roundTrip(pivot);
  const firstClass = pivot.elements.find(e => e.type === ERD_ENTITY_TYPE);
  if (result.status === "refused" || !firstClass) return { ...result, renamedClasses: 0 };
  // Change only the label. Reuse the original bindings and require both
  // the new name and the original GUID on reimport.
  const elements = pivot.elements.map(e => e === firstClass ? { ...e, name: e.name === "GAMMA" ? "ALPHA" : "GAMMA" } : e);
  const renamed = roundTrip({ ...pivot, elements });
  return { ...renamed, renamedClasses: Number(renamed.status === "ok") };
}
