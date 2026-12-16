// engram.sparx-bridge/0.1 — complete XMI gate projection snapshots (lot M6
// helper). The semantic snapshot pins the stable document header (tool and
// exporter version), every element, relation and metadata field, and the
// holder extension payloads as parsed trees (identifier substitution is
// already applied by admission, so both sides compare in pivot keys); the
// view snapshot pins views, routing and every occurrence placement. Pure.
import { tryCanonicalBytes } from "../../ontology-guardian/canonical.js";
import type { PivotMetadataEntry } from "../metadata-fields.js";
import type { PivotElement, PivotRelation, PivotView } from "../contract-fields.js";
import { compareCodePoints } from "../order.js";
import { openDocumentExtensions, type DocumentExtensionHolder } from "../sparx-ext.js";
import type { SparxViewPlacements } from "../sparx-geom.js";
import { readXml, type XmlElement } from "../xml-read.js";
import { localNameOf } from "./xmi-admit-metadata.js";
import { elementKey } from "./xmi-map-shared.js";
import type { XmiWriteInput, XmiWriteProfile } from "./xmi-write.js";

export interface XmiSnapshotInput {
  readonly elements: readonly PivotElement[];
  readonly relations: readonly PivotRelation[];
  readonly views: readonly PivotView[];
  readonly placements?: readonly SparxViewPlacements[];
  readonly routing?: Readonly<Record<string, string>>;
  readonly metadata?: readonly PivotMetadataEntry[];
  readonly holder?: DocumentExtensionHolder;
  readonly snapshotHolder?: DocumentExtensionHolder;
  readonly tool?: string;
  readonly exporterVersion?: string;
}

const byKey = <T>(items: readonly T[], keyOf: (item: T) => string): readonly T[] =>
  [...items].sort((a, b) => compareCodePoints(keyOf(a), keyOf(b)));

/** The stable document header: exporter tool and version from xmi:Documentation. */
export function headerOf(root: XmlElement): { readonly tool: string; readonly exporterVersion: string } {
  const doc = root.children.find((c): c is XmlElement => typeof c !== "string" && elementKey(c) === "xmi:Documentation");
  const attr = (name: string): string => doc?.attributes.find((a) => a.namespaceURI === null && localNameOf(a.name) === name)?.value ?? "";
  return { tool: attr("exporter"), exporterVersion: attr("exporterVersion") };
}

/** The baseline carrier: the uml:Model name attribute of an exported file. */
export function carrierOf(bytes: Uint8Array): string | undefined {
  const read = readXml(bytes);
  if (read.status !== "ok") return undefined;
  const stack: XmlElement[] = [read.root];
  while (stack.length > 0) {
    const el = stack.pop()!;
    if (elementKey(el) === "uml:Model") return el.attributes.find((a) => a.namespaceURI === null && localNameOf(a.name) === "name")?.value;
    for (const c of el.children) if (typeof c !== "string") stack.push(c);
  }
  return undefined;
}

function treeOf(el: XmlElement): unknown {
  // Geometry attribute values are reduced to their kind: diagram geometry
  // is exactly what a G2 scripted edit rewrites, and the carrier digest
  // must survive it (placements are pinned by the placements map and the
  // witness facts, not by the holder tree). Every other value compares exact.
  const attrs = byKey(el.attributes.map((a) => [a.name, a.namespaceURI ?? "", localNameOf(a.name) === "geometry" ? (a.value.startsWith("EDGE=") ? "EDGE" : "BOX") : a.value] as const), (x) => x.join("\0"));
  const children = el.children.flatMap((c) => typeof c === "string" ? (c.trim() === "" ? [] : [{ text: c }]) : [treeOf(c)]);
  return { name: el.name, ns: el.namespaceURI ?? "", attrs, children };
}

/** Parsed holder payload trees, sorted by extension id; a holder that does not open keeps its digests. */
export function extensionFactsOf(holder: DocumentExtensionHolder | undefined): readonly unknown[] {
  if (holder === undefined) return [];
  const opened = openDocumentExtensions(holder);
  if (opened.status !== "ok") return byKey([...holder.extensions], (e) => e.id).map((e) => ({ id: e.id, namespace: e.namespace, digest: e.digest }));
  return byKey([...opened.extensions], (e) => e.id).map((entry) => {
    const read = readXml(entry.bytes);
    return read.status === "ok" ? { id: entry.id, tree: treeOf(read.root) } : { id: entry.id, namespace: entry.namespace, digest: entry.digest };
  });
}

/** Complete semantic projection facts (header, elements, relations, metadata, extensions). */
export function semanticProjectionOf(input: XmiSnapshotInput, holder: DocumentExtensionHolder | undefined = input.snapshotHolder ?? input.holder): unknown {
  const metadata = byKey(input.metadata ?? [], (m) => m.subject).map((m) => ({ subject: m.subject, kind: m.kind, fields: m.fields }));
  return {
    tool: input.tool ?? "",
    exporterVersion: input.exporterVersion ?? "",
    elements: byKey(input.elements, (e) => e.entity).map((e) => ({ entity: e.entity, profile: e.profile, type: e.type, name: e.name, attributes: e.attributes, parts: e.parts, owner: e.owner ?? null })),
    relations: byKey(input.relations, (r) => r.relation).map((r) => ({ relation: r.relation, profile: r.profile, type: r.type, name: r.name ?? null, attributes: r.attributes, ends: r.ends, owner: r.owner ?? null })),
    metadata,
    extensions: extensionFactsOf(holder),
  };
}

/** Complete view projection facts (views, routing, and — for the witness
 * snapshot — every occurrence placement). Gate baselines exclude placements
 * (the OEF pattern): a scripted placement edit must still read as a change
 * list under a matching carrier, and G1 catches placement loss through the
 * returned changes. */
export function viewProjectionOf(input: XmiSnapshotInput, includePlacements = true): unknown {
  const views = byKey(input.views, (v) => v.view).map((v) => ({ view: v.view, kind: v.kind, name: v.name, nodes: v.nodes, edges: v.edges }));
  const placements = byKey(input.placements ?? [], (p) => p.view).map((p) => ({
    view: p.view,
    placements: Object.keys(p.placements).sort(compareCodePoints).map((k) => [k, p.placements[k]]),
  }));
  const routing = Object.keys(input.routing ?? {}).sort(compareCodePoints).map((k) => [k, (input.routing ?? {})[k]]);
  return includePlacements ? { views, placements, routing } : { views, routing };
}

/** Writer input for one projection. The merged writer re-derives each
 * datatype element from the part's datatype name and refuses the
 * projection's datatypeRef pivot key, so the adapter strips that redundant
 * ref; the gate snapshot still pins it, and a round trip must regenerate
 * the identical ref or G1 fails. */
export function xmiWriteInputOf(source: {
  readonly profile: string; readonly elements: XmiSnapshotInput["elements"]; readonly relations: XmiSnapshotInput["relations"];
  readonly views: XmiSnapshotInput["views"]; readonly placements?: XmiSnapshotInput["placements"];
  readonly routing?: XmiSnapshotInput["routing"]; readonly metadata?: XmiSnapshotInput["metadata"];
}): XmiWriteInput {
  return {
    profile: source.profile as XmiWriteProfile,
    elements: source.elements.map((e) => ({ ...e, parts: (e.parts ?? []).map((p) => ({ ...p, attributes: Object.fromEntries(Object.entries(p.attributes).filter(([k]) => k !== "datatypeRef")) })) })),
    relations: source.relations, views: source.views, placements: source.placements, routing: source.routing, metadata: source.metadata,
  };
}

/** Canonical snapshot of the entire admitted projection, or null if unserializable. */
export function completeXmiSnapshot(input: XmiSnapshotInput, holder?: DocumentExtensionHolder): string | null {
  return tryCanonicalBytes({ semantic: semanticProjectionOf(input, holder), view: viewProjectionOf(input) });
}
