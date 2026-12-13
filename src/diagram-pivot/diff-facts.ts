// Read the verified semantic and view texts into facts indexed by occurrence key.
import type { CodecDiagnostic } from "./port.js";
import type { PivotCarrier } from "./carrier-types.js";
import { invalid, isRecord } from "./check-internal.js";
import { OCCURRENCE_KEY_PATTERN, occurrenceKey } from "./keys.js";
import type { KeyedTuple } from "./keys.js";
import type { LedgerEntry } from "./ledger.js";

export interface Drawn {
  readonly ref: string;
  readonly n: number;
  readonly name?: string;
  readonly parent?: string;
  readonly ends: readonly { readonly role: string; readonly occurrence: string }[];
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

function nameOf(record: unknown): string | undefined {
  if (!isRecord(record) || !isRecord(record.attributes)) return undefined;
  const attribute = record.attributes.name;
  return isRecord(attribute) && typeof attribute.value === "string" ? attribute.value : undefined;
}

function endsOf(value: unknown): Drawn["ends"] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((end) =>
    isRecord(end) && typeof end.role === "string" && typeof end.occurrence === "string"
      ? [{ role: end.role, occurrence: end.occurrence }]
      : []);
}

function parentOf(view: Record<string, unknown>, occurrence: Record<string, unknown>): string | undefined {
  const group = occurrence.group;
  const holder = typeof group === "string" && isRecord(view.groups) ? view.groups[group] : undefined;
  return isRecord(holder) && typeof holder.occurrence === "string" ? holder.occurrence : undefined;
}

export function rankZeroKey(viewId: string, recordRef: string): string | undefined {
  const derived = occurrenceKey({ viewId, recordRef });
  return derived.status === "ok" ? derived.key : undefined;
}

function tupleOf(
  tuples: ReadonlyMap<string, KeyedTuple>, viewId: string, id: string, ref: string,
): KeyedTuple | undefined {
  const localKey = id.slice("occurrence:".length);
  const key = id.startsWith("occurrence:") && OCCURRENCE_KEY_PATTERN.test(localKey) ? localKey : rankZeroKey(viewId, ref);
  const tuple = key === undefined ? undefined : tuples.get(key);
  return tuple?.recordRef === ref ? tuple : undefined;
}

export function readFacts(carrier: PivotCarrier, ledger: readonly LedgerEntry[]): FactsRead {
  const semantic: unknown = JSON.parse(carrier.semantic);
  const view: unknown = JSON.parse(carrier.view);
  if (!isRecord(semantic) || !isRecord(view)) {
    return { status: "refused", diagnostics: [invalid("carrier", "the carrier texts are not JSON objects")] };
  }
  const records = new Set<string>();
  const drawn = new Map<string, Drawn>();
  const keyOfId = new Map<string, string>();
  const tuples = new Map(carrier.tuples.filter((row) => row.viewId === carrier.viewId).map((row) => [row.key, row]));
  const blocks = [
    ["entityOccurrences", "entity", semantic.entities],
    ["relationOccurrences", "relation", semantic.relations],
  ] as const;
  for (const [block, field, blockRecords] of blocks) {
    const occurrences = view[block];
    const semanticRecords = isRecord(blockRecords) ? blockRecords : {};
    for (const ref of Object.keys(semanticRecords)) records.add(ref);
    if (!isRecord(occurrences)) continue;
    for (const [id, occurrence] of Object.entries(occurrences)) {
      if (!isRecord(occurrence)) continue;
      const ref = occurrence[field];
      if (typeof ref !== "string") continue;
      const tuple = tupleOf(tuples, carrier.viewId, id, ref);
      if (tuple === undefined) {
        return { status: "unverified", diagnostics: [{
          kind: "unverified", code: "codec-binding-missing", path: `view.${block}.${id}`,
          message: `the tuple table does not key the occurrence of ${ref}`,
        }] };
      }
      if (drawn.has(tuple.key)) {
        return { status: "refused", diagnostics: [{
          kind: "refused", code: "codec-occurrence-repeated", path: `view.${block}.${id}`,
          message: `the baseline draws ${ref} twice at rank ${tuple.n ?? 0}`, key: tuple.key,
        }] };
      }
      drawn.set(tuple.key, {
        ref, n: tuple.n ?? 0, name: nameOf(semanticRecords[ref]),
        parent: parentOf(view, occurrence), ends: endsOf(occurrence.endpoints),
      });
      keyOfId.set(id, tuple.key);
    }
  }
  for (const key of tuples.keys()) {
    if (!drawn.has(key)) {
      return { status: "unverified", diagnostics: [{
        kind: "unverified", code: "codec-binding-missing", path: "tuples",
        message: "the tuple has no drawn occurrence in the baseline view", key,
      }] };
    }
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
      return { status: "unverified", diagnostics: [{
        kind: "unverified", code: "codec-binding-missing", path: "ledger",
        message: "the ranked baseline occurrence has no live foreign id", key,
      }] };
    }
  }
  return { status: "ok", facts: { records, drawn, keyOfId, bound, keyOfForeign } };
}
