import { isDeepStrictEqual } from "node:util";
import template from "../../profiles/togaf/0.1.0/discovery.json" with { type: "json" };
import { isDigest } from "../ontology-guardian/types.js";
import { LinkedRefusal } from "../retrieval/linked/refusal.js";
import { invalid } from "./annotations.js";
import { issue, TogafRefusal } from "./diagnostics.js";
import type { ReviewHeader } from "./review.js";

/** Live decisions from the host for one principal. Fallback permissions are independent. */
export interface StudioAccess {
  header: ReviewHeader;
  enabled: boolean;
  governed: boolean;
  member: boolean;
  grid: boolean;
  graph: boolean;
  catalogue: boolean;
  allows(kind: "node" | "relation", id: string): boolean;
}

const discovery = structuredClone(template);
export const continuum = Object.freeze({
  rows: Object.freeze(discovery.slice.rows),
  levels: Object.freeze(discovery.slice.levels),
  relations: Object.freeze(discovery.slice.relations),
});

/** Bind the verified release and the authorized, reviewed snapshot once per reader. */
export function bindDiscovery(input: unknown, header: ReviewHeader): ReviewHeader {
  const { nativeDigest, manifestDigest, bundleDigest } = header.coordinates;
  if (!isDeepStrictEqual(input, discovery) || nativeDigest !== discovery.profilePin.contentDigest ||
      !isDigest(manifestDigest) || !isDigest(bundleDigest)) {
    throw new TogafRefusal([issue("pack", 0, "togaf-pack-invalid")]);
  }
  const { tenant, dataset, model, ontologyEntry, snapshot, revision } = header.coordinates;
  const scope = [tenant, dataset, model, ontologyEntry, snapshot];
  if (!scope.every(id => typeof id === "string" && id.length > 0) ||
      !Number.isSafeInteger(revision) || revision < 1 ||
      !isDigest(header.decisionDigest) || !isDigest(header.evidenceDigest)) invalid();
  return Object.freeze({ ...header, coordinates: Object.freeze({ ...header.coordinates }) });
}

export function requireCurrent(expected: ReviewHeader, actual: ReviewHeader) {
  if (!isDeepStrictEqual(expected, actual)) throw new LinkedRefusal("stale_snapshot");
}

export function canDiscover(access: StudioAccess, plateauId: string) {
  return access.enabled && access.governed && access.member && access.allows("node", plateauId);
}

export function opening(access: StudioAccess, offered: boolean, populated: boolean) {
  const info = offered ? structuredClone(discovery.info) : { views: [] };
  const fallback = access.graph ? "graph" : access.catalogue ? "catalogue" : null;
  return { info, view: populated && access.grid ? "continuum" : fallback };
}
