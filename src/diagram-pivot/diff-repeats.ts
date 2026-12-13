// Match live bindings first, then classify new foreign ids in file-independent order.
import type { Change } from "./port-change.js";
import type { ObservedObject } from "./observation.js";
import { compareCodePoints } from "./order.js";
import { rankZeroKey } from "./diff-facts.js";
import type { BaselineFacts } from "./diff-facts.js";

interface RepeatsInput {
  readonly sectionId: string;
  readonly viewId: string;
  readonly objects: readonly ObservedObject[];
  readonly baseline: BaselineFacts;
}

interface RepeatsResult {
  readonly changes: readonly Change[];
  readonly observed: ReadonlyMap<string, ObservedObject>;
  readonly occurrenceOf: (foreignId: string) => string | undefined;
}

export function localKey(foreignId: string): string {
  return `local:${foreignId}`;
}

export function repeatChanges(input: RepeatsInput): RepeatsResult {
  const { sectionId, viewId, objects, baseline } = input;
  const observed = new Map<string, ObservedObject>();
  const matches = new Map<string, { ref: string; key: string; zero: string }>();
  const primary = new Map<string, { key: string; n: number }>();
  for (const [key, drawn] of baseline.drawn) {
    const zero = rankZeroKey(viewId, drawn.ref);
    if (zero === undefined) continue;
    const previous = primary.get(zero);
    if (previous === undefined || drawn.n < previous.n) primary.set(zero, { key, n: drawn.n });
  }

  const ordered = [...objects].sort((left, right) =>
    Number(right.tag === right.foreignId) - Number(left.tag === left.foreignId)
    || compareCodePoints(left.foreignId, right.foreignId));
  const added = new Map<string, string>();
  for (const object of ordered) {
    const { foreignId, tag } = object;
    const binding = baseline.keyOfForeign.get(foreignId);
    const ref = binding === undefined ? object.ref : baseline.drawn.get(binding)?.ref;
    if (ref === undefined || !baseline.records.has(ref) || (object.ref !== undefined && object.ref !== ref)) continue;
    const zero = rankZeroKey(viewId, ref);
    if (zero === undefined) continue;
    const selfTagged = tag === foreignId && baseline.drawn.has(zero) && !baseline.bound.has(zero) && !observed.has(zero);
    const key = binding ?? (selfTagged ? zero : localKey(foreignId));
    matches.set(foreignId, { ref, key, zero });
    if (key === binding || selfTagged) observed.set(key, object);
    else if (!primary.has(zero) && !added.has(zero)) added.set(zero, key);
  }

  const occurrenceOf = (foreignId: string): string | undefined =>
    matches.get(foreignId)?.key ?? baseline.keyOfForeign.get(foreignId);
  const changes: Change[] = [];
  for (const object of ordered) {
    const { foreignId, tag, parent } = object;
    const match = matches.get(foreignId);
    if (match === undefined) {
      changes.push({
        sectionId, key: localKey(foreignId), kind: "unsupported",
        reason: object.ref === undefined ? "the object names no record ref" : `no baseline record matches ${object.ref}`,
      });
      continue;
    }
    const { ref, key, zero } = match;
    if (observed.has(key)) continue;
    const tagged = tag === undefined ? undefined : occurrenceOf(tag);
    const taggedRef = tagged === undefined ? undefined : baseline.drawn.get(tagged)?.ref;
    const of = tagged !== undefined && tagged !== key && taggedRef === ref ? tagged : primary.get(zero)?.key ?? added.get(zero)!;
    if (of !== key) {
      changes.push({ sectionId, key, kind: "duplicate", ref, of, foreignId });
      continue;
    }
    const parentKey = parent == null ? null : occurrenceOf(parent);
    if (parentKey === undefined) {
      changes.push({ sectionId, key, kind: "unsupported", reason: `the parent ${parent} has no occurrence key` });
    } else {
      changes.push({ sectionId, key, kind: "added", text: object.text ?? "", parent: parentKey });
    }
  }
  return { changes, observed, occurrenceOf };
}
