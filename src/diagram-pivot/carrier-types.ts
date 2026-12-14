// engram.carrier/0.1.0 — carrier types, placement checks and unverified helpers (P1).
// Design: r2 §2, r4 §2.4/§3, r5 §2.2/§2.6/§3/§6, owner decision 13/12 (0.1.0).
import type { CodecDiagnostic, Diags, Rank, Refused } from "./port.js";
import type { Placement } from "./port-change.js";
import { isRecord } from "./check-internal.js";
import { sortDiagnostics } from "./order.js";
import type { KeyedTuple } from "./keys.js";
import type { LedgerEntry } from "./ledger.js";
import type { CarrierSemanticSubgraph, CarrierViewDocument } from "./carrier-projection.js";

export const CARRIER_FORMAT = "engram.carrier/0.1.0" as const;

export const CARRIER_REQUIRED = Object.freeze([
  "format", "codec", "viewId", "frame",
  "documentDigest", "projectionDigest", "semanticDigest", "viewDigest", "geometryDigest",
  "semantic", "view", "ranks", "tuples", "carrierDigest",
] as const);
export const CARRIER_FIELDS = Object.freeze([...CARRIER_REQUIRED, "ledger", "placements"] as const);

export interface PivotCarrier {
  readonly format: typeof CARRIER_FORMAT;
  readonly codec: string;
  readonly viewId: string;
  readonly frame: string;
  readonly documentDigest: string;
  readonly projectionDigest: string;
  readonly semanticDigest: string;
  readonly viewDigest: string;
  readonly geometryDigest: string;
  readonly semantic: string;
  readonly view: string;
  readonly ranks: readonly Rank[];
  readonly tuples: readonly KeyedTuple[];
  readonly ledger?: readonly LedgerEntry[];
  readonly placements?: Readonly<Record<string, Placement>>;
  readonly carrierDigest: string;
}

export interface CarrierInput {
  readonly codec: string;
  readonly viewId: string;
  readonly frame: string;
  readonly documentDigest: string;
  readonly projectionDigest: string;
  readonly semanticSubgraph: CarrierSemanticSubgraph;
  readonly viewDocument: CarrierViewDocument;
  readonly ranks?: readonly Rank[];
  readonly tuples: readonly KeyedTuple[];
  readonly ledger?: readonly LedgerEntry[];
  readonly placements?: Readonly<Record<string, Placement>>;
}

export type CarrierSeal = { readonly status: "ok"; readonly carrier: PivotCarrier } | Refused;
export type CarrierVerification =
  | { readonly status: "ok"; readonly carrier: PivotCarrier }
  | { readonly status: "unverified"; readonly diagnostics: Diags };

export function mismatch(path: string, message: string): CodecDiagnostic {
  return { kind: "unverified", code: "codec-carrier-mismatch", message, path };
}

export function unverified(diagnostics: readonly CodecDiagnostic[]): CarrierVerification {
  return { status: "unverified", diagnostics: sortDiagnostics(diagnostics) };
}

export function isValidPlacement(value: unknown): value is Placement {
  if (!isRecord(value)) return false;
  const keys = Object.keys(value);
  if (keys.length !== 1) return false;
  if (keys[0] === "box") {
    return Array.isArray(value.box) && value.box.length === 4
      && value.box.every((n) => typeof n === "number" && Number.isFinite(n));
  }
  if (keys[0] === "waypoints") {
    return Array.isArray(value.waypoints) && value.waypoints.every(
      (pt) => Array.isArray(pt) && pt.length === 2 && pt.every((n) => typeof n === "number" && Number.isFinite(n)),
    );
  }
  return false;
}

export function validPlacements(value: unknown): boolean {
  return isRecord(value) && Object.values(value).every(isValidPlacement);
}
