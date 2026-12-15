// Closed pivot contract types and field tables.
// Design: r1 §1, r2 §3, owner decision 13/12 (0.x.y semver).
import type { Refused } from "./port.js";
import type { PivotMetadataEntry } from "./metadata-fields.js";

export const PIVOT_FORMAT_0_1_0 = "engram.diagram-pivot/0.1.0" as const;
export const PIVOT_FORMAT_0_2_0 = "engram.diagram-pivot/0.2.0" as const;
/** The format current writers emit (0.2.0 since the N2 projection lot). */
export const PIVOT_FORMAT = PIVOT_FORMAT_0_2_0;

export const PIVOT_REQUIRED = Object.freeze([
  "format", "source", "profiles", "elements", "relations", "views", "digests",
] as const);
export const PIVOT_FIELDS = Object.freeze([...PIVOT_REQUIRED, "geometry"] as const);
export const PIVOT_FIELDS_0_2_0 = Object.freeze([...PIVOT_FIELDS, "metadata"] as const);
export const SOURCE_FIELDS = Object.freeze(["entry", "fingerprint", "documentId", "revision", "references"] as const);
export const SOURCE_REF_FIELDS = Object.freeze(["entry", "fingerprint"] as const);
export const PROFILE_FIELDS = Object.freeze(["id", "pin"] as const);
export const PART_FIELDS = Object.freeze(["id", "name", "attributes"] as const);
export const ELEMENT_REQUIRED = Object.freeze(["entity", "profile", "type", "name", "attributes", "parts"] as const);
export const ELEMENT_FIELDS = Object.freeze([...ELEMENT_REQUIRED, "owner"] as const);
export const REL_END_REQUIRED = Object.freeze(["role", "entity"] as const);
export const REL_END_FIELDS = Object.freeze([...REL_END_REQUIRED, "part", "multiplicity", "roleName"] as const);
export const RELATION_REQUIRED = Object.freeze(["relation", "profile", "type", "attributes", "ends"] as const);
export const RELATION_FIELDS = Object.freeze([...RELATION_REQUIRED, "owner", "name"] as const);
export const VIEW_FIELDS = Object.freeze(["view", "name", "kind", "nodes", "edges"] as const);
export const VIEW_FIELDS_0_2_0 = Object.freeze([...VIEW_FIELDS, "zones"] as const);
export const VIEW_NODE_REQUIRED = Object.freeze(["occurrence", "entity"] as const);
export const VIEW_NODE_FIELDS = Object.freeze([...VIEW_NODE_REQUIRED, "parent"] as const);
export const VIEW_NODE_FIELDS_0_2_0 = Object.freeze([...VIEW_NODE_REQUIRED, "parent", "nestedBy", "collapsed"] as const);
export const ZONE_REQUIRED = Object.freeze(["zone", "members"] as const);
export const ZONE_FIELDS = Object.freeze([...ZONE_REQUIRED, "label"] as const);
export const VIEW_EDGE_FIELDS = Object.freeze(["occurrence", "relation", "ends"] as const);
export const VIEW_EDGE_END_FIELDS = Object.freeze(["role", "occurrence"] as const);
export const DIGESTS_FIELDS = Object.freeze(["document", "projection"] as const);
export const GEOMETRY_FIELDS = Object.freeze(["view", "frame", "origin", "digest", "boxes", "routes"] as const);
export const PLACEMENT_FIELDS = Object.freeze(["labels", "zoneBoxes", "provenance"] as const);
export const GEOMETRY_FIELDS_0_2_0 = Object.freeze([...GEOMETRY_FIELDS, ...PLACEMENT_FIELDS] as const);
export const PIVOT_PLACEMENT_FRAME = "engram-scene-px/1";
export const BOX_REQUIRED = Object.freeze(["x", "y", "width", "height"] as const);
export const BOX_FIELDS = Object.freeze([...BOX_REQUIRED, "z"] as const);
export const POINT_FIELDS = Object.freeze(["x", "y"] as const);

export interface PivotSourceRef { readonly entry: string; readonly fingerprint: string; }
export interface PivotSource {
  readonly entry: string;
  readonly fingerprint: string;
  readonly documentId: string;
  readonly revision: string;
  readonly references: readonly PivotSourceRef[];
}
export interface PivotProfile { readonly id: string; readonly pin: string; }
export interface PivotPart {
  readonly id: string;
  readonly name: string;
  readonly attributes: Readonly<Record<string, unknown>>;
}
export interface PivotElement {
  readonly entity: string;
  readonly owner?: string;
  readonly profile: string;
  readonly type: string;
  readonly name: string;
  readonly attributes: Readonly<Record<string, unknown>>;
  readonly parts: readonly PivotPart[];
}
export interface PivotRelationEnd {
  readonly role: string;
  readonly entity: string;
  readonly part?: string;
  readonly multiplicity?: string;
  readonly roleName?: string;
}
export interface PivotRelation {
  readonly relation: string;
  readonly owner?: string;
  readonly profile: string;
  readonly type: string;
  readonly name?: string;
  readonly attributes: Readonly<Record<string, unknown>>;
  readonly ends: readonly [PivotRelationEnd, PivotRelationEnd];
}
export interface PivotViewNode {
  readonly occurrence: string;
  readonly entity: string;
  readonly parent?: string;
  readonly nestedBy?: string;
  /** Presentation only (r1 §4): present-and-true folds the box; omission opens it. */
  readonly collapsed?: true;
}
export interface PivotZone {
  readonly zone: string;
  readonly label?: string;
  readonly members: readonly string[];
}
export interface PivotViewEdgeEnd { readonly role: string; readonly occurrence: string; }
export interface PivotViewEdge {
  readonly occurrence: string;
  readonly relation: string;
  readonly ends: readonly [PivotViewEdgeEnd, PivotViewEdgeEnd];
}
export interface PivotView {
  readonly view: string;
  readonly name: string;
  readonly kind: string;
  readonly nodes: readonly PivotViewNode[];
  readonly edges: readonly PivotViewEdge[];
  readonly zones?: readonly PivotZone[];
}
export interface PivotDigests {
  readonly document: string;
  readonly projection: Readonly<Record<string, string>>;
}
export interface PivotBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly z?: number;
}
export interface PivotPoint { readonly x: number; readonly y: number; }
export type PivotPlacementProvenance = "author" | "approximate";
export interface PivotGeometry {
  readonly view: string;
  readonly frame: string;
  readonly origin: "scene" | "preserved";
  readonly digest: string;
  readonly boxes: Readonly<Record<string, PivotBox>>;
  readonly routes: Readonly<Record<string, readonly PivotPoint[]>>;
  readonly labels?: Readonly<Record<string, PivotBox>>;
  readonly zoneBoxes?: Readonly<Record<string, PivotBox>>;
  readonly provenance?: Readonly<Record<string, PivotPlacementProvenance>>;
}
export interface PivotDocument {
  readonly format: typeof PIVOT_FORMAT_0_1_0 | typeof PIVOT_FORMAT_0_2_0;
  readonly source: PivotSource;
  readonly profiles: readonly PivotProfile[];
  readonly elements: readonly PivotElement[];
  readonly relations: readonly PivotRelation[];
  readonly views: readonly PivotView[];
  readonly digests: PivotDigests;
  readonly geometry?: readonly PivotGeometry[];
  readonly metadata?: readonly PivotMetadataEntry[];
}
export type PivotValidation =
  | { readonly status: "ok"; readonly pivot: PivotDocument }
  | Refused;
