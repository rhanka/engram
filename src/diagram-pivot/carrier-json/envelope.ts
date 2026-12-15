// engram.carrier-json/0.1.0 — the carrier-json envelope (lot E3, r3 line 73).
// The envelope is the carrier input plus the scene objects; the ledger and the
// placements are derived from the tuples and objects when the envelope does not
// carry them, so a file that names only what it draws still returns the carrier
// the baseline pinned.
import { invalid, refuse } from "../check-internal.js";
import type { KeyedTuple } from "../keys.js";
import { occurrenceKey } from "../keys.js";
import type { LedgerEntry } from "../ledger.js";
import { compareCodePoints } from "../order.js";
import type { Refused } from "../port.js";
import type { Placement } from "../port-change.js";
import type { CarrierSemanticSubgraph, CarrierViewDocument } from "../carrier-projection.js";
import type { ObservedObject } from "../observation.js";

export interface CarrierJsonEnvelope {
  readonly semanticSubgraph: CarrierSemanticSubgraph;
  readonly viewDocument: CarrierViewDocument;
  readonly documentDigest: string;
  readonly projectionDigest: string;
  readonly tuples: readonly KeyedTuple[];
  readonly ledger?: readonly LedgerEntry[];
  readonly placements?: Readonly<Record<string, Placement>>;
  readonly objects: readonly ObservedObject[];
}
export const ENVELOPE_FIELDS = Object.freeze(["semanticSubgraph", "viewDocument", "documentDigest", "projectionDigest", "tuples", "ledger", "placements", "objects"] as const);
export const ENVELOPE_REQUIRED = Object.freeze(["semanticSubgraph", "viewDocument", "documentDigest", "projectionDigest", "tuples", "objects"] as const);

export function derivedLedger(envelope: CarrierJsonEnvelope): readonly LedgerEntry[] {
  if (envelope.ledger !== undefined) return envelope.ledger;
  return envelope.tuples
    .map((tuple) => Object.freeze({
      foreignId: `carrier:${tuple.key}`, key: tuple.key, viewId: tuple.viewId,
      recordRef: tuple.recordRef, n: tuple.n ?? 0, retired: false,
    }))
    .sort((left, right) => compareCodePoints(left.foreignId, right.foreignId));
}

export function derivedPlacements(envelope: CarrierJsonEnvelope, ledger: readonly LedgerEntry[]): { readonly status: "ok"; readonly placements: Readonly<Record<string, Placement>> } | Refused {
  if (envelope.placements !== undefined) return { status: "ok", placements: envelope.placements };
  const byForeign = new Map(ledger.map((entry) => [entry.foreignId, entry.key]));
  const placements: Record<string, Placement> = {};
  for (const object of envelope.objects) {
    if (object.placement === undefined) continue;
    const derived = object.ref === undefined ? undefined : occurrenceKey({ viewId: envelope.viewDocument.viewId, recordRef: object.ref });
    const key = byForeign.get(object.foreignId) ?? (derived?.status === "ok" ? derived.key : undefined);
    if (key === undefined) return refuse([invalid("objects", `no occurrence key for ${object.foreignId}`)]);
    placements[key] = object.placement;
  }
  return { status: "ok", placements };
}
