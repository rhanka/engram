// engram.diagram-change-list/0.2.0 — the facts a baseline carrier states (P5).
// The carrier carries the verified `semanticSubgraph` and `viewDocument` texts,
// its tuple table and its binding ledger (r5 §3, §4). This module reads them
// into the occurrence table a diff compares against: each record's name, the
// records the subgraph holds, what the view draws at a record (its nesting
// parent and its glued ends, as view-local occurrence ids), the keys that turn
// a record ref or an occurrence id into an occurrenceKey, and the ledger's
// bindings by record ref and by foreign id. A second occurrence of one record
// at rank 0 breaks V1 and is refused (`codec-occurrence-repeated`).
import type { CodecDiagnostic } from "./port.js";
import type { PivotCarrier } from "./carrier-types.js";
import { invalid, isRecord } from "./check-internal.js";
import { readLedger } from "./ledger.js";

export interface Drawn {
  readonly parent?: string;
  readonly ends?: readonly { readonly role: string; readonly occurrence: string }[];
}

export interface BaselineFacts {
  readonly names: ReadonlyMap<string, string>;
  readonly records: ReadonlySet<string>;
  readonly drawn: ReadonlyMap<string, Drawn>;
  /** The occurrence key of a view-local occurrence id. */
  readonly keyOfId: ReadonlyMap<string, string>;
  /** The occurrence key of a drawn record ref, at rank 0. */
  readonly keys: ReadonlyMap<string, string>;
  /** The foreign id the ledger binds to a drawn record, by record ref. */
  readonly bound: ReadonlyMap<string, string>;
  /** The occurrence key of a foreign id the ledger binds live. */
  readonly keyOfForeign: ReadonlyMap<string, string>;
}

export type FactsRead =
  | { readonly status: "ok"; readonly facts: BaselineFacts }
  | { readonly status: "refused" | "unverified"; readonly diagnostics: readonly CodecDiagnostic[] };

function parsed(text: string): Record<string, unknown> | undefined {
  try {
    const value: unknown = JSON.parse(text);
    return isRecord(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

function nameOf(record: unknown): string | undefined {
  if (!isRecord(record) || !isRecord(record.attributes)) return undefined;
  const attribute = record.attributes.name;
  return isRecord(attribute) && typeof attribute.value === "string" ? attribute.value : undefined;
}

function endsOf(value: unknown): readonly { readonly role: string; readonly occurrence: string }[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const ends: { role: string; occurrence: string }[] = [];
  for (const candidate of value) {
    if (!isRecord(candidate) || typeof candidate.occurrence !== "string") continue;
    if (typeof candidate.role !== "string") continue;
    ends.push({ role: candidate.role, occurrence: candidate.occurrence });
  }
  return ends;
}

function drawnAt(view: Record<string, unknown>, occurrence: Record<string, unknown>, nested: boolean): Drawn {
  const group = occurrence.group;
  const groups = view.groups;
  const holder = typeof group === "string" && isRecord(groups) ? groups[group] : undefined;
  const parent = isRecord(holder) && typeof holder.occurrence === "string" ? holder.occurrence : undefined;
  const ends = nested ? endsOf(occurrence.endpoints) : undefined;
  return { ...(parent === undefined ? {} : { parent }), ...(ends === undefined ? {} : { ends }) };
}

function occurrenceTable(
  view: Record<string, unknown>,
  keys: ReadonlyMap<string, string>,
  diagnostics: CodecDiagnostic[],
): { readonly drawn: ReadonlyMap<string, Drawn>; readonly keyOfId: ReadonlyMap<string, string> } | undefined {
  const drawn = new Map<string, Drawn>();
  const keyOfId = new Map<string, string>();
  const blocks = [["entityOccurrences", false], ["relationOccurrences", true]] as const;
  let complete = true;
  for (const [block, nested] of blocks) {
    const occurrences = view[block];
    if (!isRecord(occurrences)) continue;
    for (const [id, occurrence] of Object.entries(occurrences)) {
      if (!isRecord(occurrence)) continue;
      const ref = nested ? occurrence.relation : occurrence.entity;
      if (typeof ref !== "string") continue;
      const key = keys.get(ref);
      if (key === undefined) {
        diagnostics.push({
          kind: "unverified", code: "codec-binding-missing", path: `view.${block}.${id}`,
          message: `the view draws ${ref} and the tuple table keys no occurrence of it`,
        });
        complete = false;
        continue;
      }
      if (drawn.has(ref)) {
        diagnostics.push({
          kind: "refused", code: "codec-occurrence-repeated", path: `view.${block}.${id}`,
          message: `the baseline draws ${ref} twice at rank 0`, key,
        });
        complete = false;
        continue;
      }
      drawn.set(ref, drawnAt(view, occurrence, nested));
      keyOfId.set(id, key);
    }
  }
  return complete ? { drawn, keyOfId } : undefined;
}

/** Reads the carrier's texts, tuples and ledger into the facts a diff needs. */
export function readFacts(carrier: PivotCarrier, diagnostics: CodecDiagnostic[]): FactsRead {
  const semantic = parsed(carrier.semantic);
  const view = parsed(carrier.view);
  if (!semantic || !view) {
    return {
      status: "refused",
      diagnostics: [invalid("carrier", "the carrier texts are not canonical JSON objects")],
    };
  }
  const names = new Map<string, string>();
  const records = new Set<string>();
  for (const block of [semantic.entities, semantic.relations]) {
    if (!isRecord(block)) continue;
    for (const [ref, record] of Object.entries(block)) {
      records.add(ref);
      const name = nameOf(record);
      if (name !== undefined) names.set(ref, name);
    }
  }
  const keys = new Map<string, string>();
  for (const tuple of carrier.tuples) if ((tuple.n ?? 0) === 0) keys.set(tuple.recordRef, tuple.key);
  const occurrences = occurrenceTable(view, keys, diagnostics);
  if (!occurrences) {
    const unreadable = diagnostics.some((diagnostic) => diagnostic.kind === "unverified");
    return { status: unreadable ? "unverified" : "refused", diagnostics };
  }
  const bound = new Map<string, string>();
  const keyOfForeign = new Map<string, string>();
  const ledger = carrier.ledger === undefined ? undefined : readLedger(carrier.ledger, "ledger");
  if (ledger?.status === "ok") {
    for (const entry of ledger.entries) {
      if (entry.retired || entry.viewId !== carrier.viewId) continue;
      bound.set(entry.recordRef, entry.foreignId);
      keyOfForeign.set(entry.foreignId, entry.key);
    }
  }
  return {
    status: "ok",
    facts: { names, records, drawn: occurrences.drawn, keyOfId: occurrences.keyOfId, keys, bound, keyOfForeign },
  };
}
