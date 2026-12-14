// Read the verified semantic and view texts into facts indexed by occurrence key.
import type { CodecDiagnostic } from "./port.js";
import { mismatch } from "./carrier-types.js";
import type { PivotCarrier } from "./carrier-types.js";
import type { CarrierSemanticSubgraph, CarrierViewDocument } from "./carrier-projection.js";
import type { PivotViewEdgeEnd } from "./contract-fields.js";
import { OCCURRENCE_KEY_PATTERN, occurrenceKey } from "./keys.js";
import type { KeyedTuple } from "./keys.js";
import type { LedgerEntry } from "./ledger.js";

export interface Drawn {
  readonly ref: string;
  readonly n: number;
  readonly name?: string;
  readonly ends: readonly PivotViewEdgeEnd[];
}

export interface BaselineFacts {
  readonly records: ReadonlySet<string>;
  readonly drawn: ReadonlyMap<string, Drawn>;
  readonly keyOfId: ReadonlyMap<string, string>;
  readonly bound: ReadonlyMap<string, string>;
  readonly keyOfForeign: ReadonlyMap<string, string>;
}

type FactsRead =
  | { readonly status: "ok"; readonly facts: BaselineFacts }
  | { readonly status: "refused" | "unverified"; readonly diagnostics: readonly CodecDiagnostic[] };

export function rankZeroKey(viewId: string, recordRef: string): string | undefined {
  const derived = occurrenceKey({ viewId, recordRef });
  return derived.status === "ok" ? derived.key : undefined;
}

function tupleOf(
  tuples: ReadonlyMap<string, KeyedTuple>, viewId: string, id: string, ref?: string,
): KeyedTuple | undefined {
  const address = id.startsWith("occurrence:") ? id.slice("occurrence:".length) : id;
  // A node string can carry a key or identify a rank-zero record directly.
  const key = OCCURRENCE_KEY_PATTERN.test(address) ? address : rankZeroKey(viewId, ref ?? id);
  const tuple = key === undefined ? undefined : tuples.get(key);
  return ref === undefined || tuple?.recordRef === ref ? tuple : undefined;
}

function missingBinding(path: string, message: string, key?: string): FactsRead {
  return { status: "unverified", diagnostics: [{
    kind: "unverified", code: "codec-binding-missing", path, message,
    ...(key === undefined ? {} : { key }),
  }] };
}

export function readFacts(carrier: PivotCarrier, ledger: readonly LedgerEntry[]): FactsRead {
  // Both texts have already passed the P1 facet checks.
  const semantic = JSON.parse(carrier.semantic) as CarrierSemanticSubgraph;
  const view = JSON.parse(carrier.view) as CarrierViewDocument;
  if (view.viewId !== carrier.viewId) {
    return { status: "unverified", diagnostics: [mismatch("view.viewId", "view id disagrees with the carrier")] };
  }
  const entities = new Map(semantic.entities.map(({ id, name }) => [id, name]));
  const relations = new Map(semantic.relations.map(({ id, name }) => [id, name]));
  const records = new Set([...entities.keys(), ...relations.keys()]);
  if (records.size !== semantic.entities.length + semantic.relations.length) {
    return { status: "unverified", diagnostics: [mismatch("semantic", "record ids must be distinct")] };
  }
  const drawn = new Map<string, Drawn>();
  const keyOfId = new Map<string, string>();
  const tuples = new Map(carrier.tuples.filter((row) => row.viewId === carrier.viewId).map((row) => [row.key, row]));
  const occurrences = [
    ...view.nodes.map((id, index) => ({ id, path: `view.nodes[${index}]`, edge: undefined })),
    ...(view.edges ?? []).map((edge, index) => ({ id: edge.occurrence, path: `view.edges[${index}]`, edge })),
  ];
  for (const { id, path, edge } of occurrences) {
    const tuple = tupleOf(tuples, carrier.viewId, id, edge?.relation);
    const names = edge === undefined ? entities : relations;
    if (tuple === undefined || !names.has(tuple.recordRef)) {
      return missingBinding(path, `the occurrence ${id} has no tuple for a baseline record`);
    }
    if (drawn.has(tuple.key) || keyOfId.has(id)) {
      return { status: "refused", diagnostics: [{
        kind: "refused", code: "codec-occurrence-repeated", path,
        message: `the baseline repeats the occurrence ${id}`, key: tuple.key,
      }] };
    }
    drawn.set(tuple.key, {
      ref: tuple.recordRef, n: tuple.n ?? 0, name: names.get(tuple.recordRef), ends: edge?.ends ?? [],
    });
    keyOfId.set(id, tuple.key);
  }
  for (const key of tuples.keys()) {
    if (!drawn.has(key)) return missingBinding("tuples", "the tuple has no drawn occurrence in the baseline view", key);
  }
  const bound = new Map<string, string>();
  const keyOfForeign = new Map<string, string>();
  for (const entry of ledger) {
    if (entry.retired || entry.viewId !== carrier.viewId || !drawn.has(entry.key)) continue;
    bound.set(entry.key, entry.foreignId);
    keyOfForeign.set(entry.foreignId, entry.key);
  }
  for (const [key, occurrence] of drawn) {
    if (occurrence.n > 0 && !bound.has(key)) {
      return missingBinding("ledger", "the ranked baseline occurrence has no live foreign id", key);
    }
  }
  return { status: "ok", facts: { records, drawn, keyOfId, bound, keyOfForeign } };
}
