// engram.diagram-pivot/0.1.0 — per-facet digests for PivotDocument (P1).
// Semantics (`source`..`relations`), views (`views`), and geometry (`geometry`)
// are hashed independently via RFC 8785 + SHA-256 (r1 §1, r2 §3, r5 §3).
import { digestOfPreimage } from "../ontology-guardian/canonical.js";
import type { CodecDiagnostic, Diags } from "./port.js";
import type { PivotDocument, PivotGeometry } from "./contract.js";
import { sortDiagnostics } from "./order.js";

export interface PivotFacetDigests {
  readonly semantic: string;
  readonly views: string;
  readonly geometry: string;
  readonly metadata?: string;
}

export type PivotGeometryCheck =
  | { readonly status: "ok" }
  | { readonly status: "unverified"; readonly diagnostics: Diags };

function geometryPreimage(entry: Omit<PivotGeometry, "digest">): Omit<PivotGeometry, "digest"> {
  return {
    view: entry.view,
    frame: entry.frame,
    origin: entry.origin,
    boxes: entry.boxes,
    routes: entry.routes,
    ...(entry.labels === undefined ? {} : { labels: entry.labels }),
    ...(entry.zoneBoxes === undefined ? {} : { zoneBoxes: entry.zoneBoxes }),
    ...(entry.provenance === undefined ? {} : { provenance: entry.provenance }),
  };
}

/** SHA-256 over RFC 8785 semantic facet (`source`, `profiles`, `elements`, `relations`). */
export function semanticFacetDigest(pivot: PivotDocument): string {
  return digestOfPreimage({
    source: pivot.source,
    profiles: pivot.profiles,
    elements: pivot.elements,
    relations: pivot.relations,
  });
}

/** SHA-256 over RFC 8785 views facet (`views`). */
export function viewsFacetDigest(pivot: PivotDocument): string {
  return digestOfPreimage(pivot.views);
}

/** SHA-256 over one geometry entry without its `digest` field. */
export function geometryEntryDigest(entry: Omit<PivotGeometry, "digest">): string {
  return digestOfPreimage(geometryPreimage(entry));
}

/** SHA-256 over RFC 8785 geometry facet (`geometry`, empty array when omitted). */
export function geometryFacetDigest(pivot: PivotDocument): string {
  return digestOfPreimage((pivot.geometry ?? []).map(geometryPreimage));
}

/** SHA-256 over RFC 8785 metadata facet (`metadata`, empty array when omitted). */
export function metadataFacetDigest(pivot: PivotDocument): string {
  return digestOfPreimage(pivot.metadata ?? []);
}

/** Independent per-facet digests of a pivot document. */
export function pivotFacetDigests(pivot: PivotDocument): PivotFacetDigests {
  return Object.freeze({
    semantic: semanticFacetDigest(pivot),
    views: viewsFacetDigest(pivot),
    geometry: geometryFacetDigest(pivot),
    ...(pivot.metadata === undefined ? {} : { metadata: metadataFacetDigest(pivot) }),
  });
}

/** Checks that every geometry entry's `digest` matches its computed geometry digest. */
export function verifyPivotGeometry(pivot: PivotDocument): PivotGeometryCheck {
  const diagnostics: CodecDiagnostic[] = [];
  (pivot.geometry ?? []).forEach((entry, index) => {
    try {
      if (entry.digest === geometryEntryDigest(entry)) return;
    } catch {
      // A geometry entry that cannot be hashed cannot be verified.
    }
    diagnostics.push({
      kind: "unverified",
      code: "codec-carrier-mismatch",
      message: "geometry entry digest does not match geometry bytes",
      path: `geometry[${index}].digest`,
    });
  });
  return diagnostics.length === 0
    ? { status: "ok" }
    : { status: "unverified", diagnostics: sortDiagnostics(diagnostics) };
}
