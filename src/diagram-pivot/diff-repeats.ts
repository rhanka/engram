// engram.diagram-change-list/0.2.0 — the unbound objects of a file (P5).
// A repeat is identified by foreign id, never by rank: a copy is the object
// whose id differs from its tag's (r5 §2.6), a second object of a drawn record
// is a copy too (r5 §2.7), an object drawing a record the baseline never drew
// is `added`, and one naming no record at all is `unsupported`. The original of
// a record is the object the ledger binds, else the one whose tag repeats its
// own id, else, for an undrawn record only, the first by Unicode code-point
// order of the foreign id (r5 §2.4). A copy is never promoted to original, so a
// file that lost its original and kept the copy leaves that occurrence
// unclaimed: `diff` then reports it `deleted`. A key written here for an object
// with no occurrence is file-local: `local:` and the foreign id.
import type { Change } from "./port-change.js";
import type { ObservedObject } from "./observation.js";
import { compareCodePoints } from "./order.js";

export interface RepeatsInput {
  readonly sectionId: string;
  readonly objects: readonly ObservedObject[];
  /** The occurrence key of every record the baseline draws at rank 0. */
  readonly keys: ReadonlyMap<string, string>;
  /** The record refs the baseline subgraph holds, drawn or not. */
  readonly records: ReadonlySet<string>;
  /** The foreign id the baseline ledger binds to a drawn record, by ref. */
  readonly bound: ReadonlyMap<string, string>;
}

export interface RepeatsResult {
  readonly changes: readonly Change[];
  /** The foreign ids that are the original object of their record. */
  readonly originals: ReadonlySet<string>;
  /** Every observed foreign id and the key this list writes for it. */
  readonly keyOf: ReadonlyMap<string, string>;
}

/** The key of an object the file holds but the baseline never bound. */
export function localKey(foreignId: string): string {
  return `local:${foreignId}`;
}

function parentKey(object: ObservedObject, keyOf: ReadonlyMap<string, string>): string | null {
  const parent = object.parent;
  if (parent === undefined || parent === null) return null;
  return keyOf.get(parent) ?? null;
}

function originalOf(
  ordered: readonly ObservedObject[],
  drawn: string | undefined,
  bound: string | undefined,
): ObservedObject | undefined {
  if (bound !== undefined) return ordered.find((object) => object.foreignId === bound);
  const tagged = ordered.find((object) => object.tag !== undefined && object.tag === object.foreignId);
  if (tagged !== undefined) return tagged;
  return drawn === undefined ? ordered[0] : undefined;
}

export function repeatChanges(input: RepeatsInput): RepeatsResult {
  const groups = new Map<string, ObservedObject[]>();
  const loose: ObservedObject[] = [];
  for (const object of input.objects) {
    const ref = object.ref;
    if (ref === undefined) {
      loose.push(object);
      continue;
    }
    const bucket = groups.get(ref);
    if (bucket === undefined) groups.set(ref, [object]);
    else bucket.push(object);
  }
  const keyOf = new Map<string, string>();
  const originals = new Set<string>();
  const chosen = new Map<string, ObservedObject>();
  for (const [ref, objects] of groups) {
    const ordered = [...objects].sort((left, right) => compareCodePoints(left.foreignId, right.foreignId));
    const drawn = input.keys.get(ref);
    const original = originalOf(ordered, drawn, input.bound.get(ref));
    for (const object of ordered) {
      keyOf.set(object.foreignId, object === original && drawn !== undefined ? drawn : localKey(object.foreignId));
    }
    if (original !== undefined) chosen.set(ref, original);
  }
  for (const object of loose) keyOf.set(object.foreignId, localKey(object.foreignId));

  const changes: Change[] = [];
  for (const object of loose) {
    changes.push({
      sectionId: input.sectionId, key: localKey(object.foreignId),
      kind: "unsupported", reason: "the object names no record ref",
    });
  }
  for (const [ref, objects] of groups) {
    if (!input.records.has(ref)) {
      for (const object of objects) {
        changes.push({
          sectionId: input.sectionId, key: localKey(object.foreignId),
          kind: "unsupported", reason: `the baseline subgraph holds no record ${ref}`,
        });
      }
      continue;
    }
    const original = chosen.get(ref);
    const drawn = input.keys.get(ref);
    if (original !== undefined) originals.add(original.foreignId);
    if (original !== undefined && drawn === undefined) {
      changes.push({
        sectionId: input.sectionId, key: localKey(original.foreignId), kind: "added",
        text: original.text ?? "", parent: parentKey(original, keyOf),
      });
    }
    const of = original === undefined ? drawn : keyOf.get(original.foreignId);
    if (of === undefined) continue;
    for (const object of objects) {
      if (object === original) continue;
      changes.push({
        sectionId: input.sectionId, key: localKey(object.foreignId), kind: "duplicate",
        ref, of, foreignId: object.foreignId,
      });
    }
  }
  return { changes, originals, keyOf };
}
