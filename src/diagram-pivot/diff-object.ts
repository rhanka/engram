import { canonicalBytes } from "../ontology-guardian/canonical.js";
import type { DiffBaseline } from "./diff-baseline.js";
import { endChanges } from "./diff-ends.js";
import type { Drawn } from "./diff-facts.js";
import type { ObservedObject } from "./observation.js";
import type { Change } from "./port-change.js";
import type { CodecDiagnostic } from "./port.js";

interface ObjectDiff {
  readonly sectionId: string;
  readonly key: string;
  readonly object: ObservedObject;
  readonly drawn: Drawn;
  readonly baseline: DiffBaseline;
  readonly occurrenceOf: (foreignId: string) => string | undefined;
}

export function compareObject(input: ObjectDiff, diagnostics: CodecDiagnostic[]): Change[] {
  const { sectionId, key, object, drawn, baseline, occurrenceOf } = input;
  const { ref, name } = drawn;
  const header = { sectionId, key, ref };
  const changes: Change[] = [];
  const placement = baseline.carrier.placements?.[key];
  const style = baseline.styles.get(key);
  for (const [field, observed, prior] of [
    ["text", object.text, name],
    ["placement", object.placement, placement],
    ["style", object.style, style],
  ] as const) {
    if (observed !== undefined && prior === undefined) {
      diagnostics.push({
        kind: "unverified", code: "codec-carrier-missing", path: `observation.objects.${field}`, key,
        message: `there is no baseline value for the observed ${field}`,
      });
    }
  }
  if (object.text !== undefined && name !== undefined && object.text !== name) {
    changes.push({ ...header, kind: "renamed", field: "name", before: name, after: object.text });
  }
  if (object.placement !== undefined && placement !== undefined && canonicalBytes(placement) !== canonicalBytes(object.placement)) {
    changes.push({ ...header, kind: "moved", before: placement, after: object.placement });
  }
  if (object.style !== undefined && style !== undefined && object.style !== style) {
    changes.push({ ...header, kind: "restyled" });
  }

  if (object.parent !== undefined) {
    const before = drawn.parent === undefined ? null : baseline.keyOfId.get(drawn.parent);
    const after = object.parent === null ? null : occurrenceOf(object.parent);
    if (before === undefined || after === undefined) {
      diagnostics.push({
        kind: "unverified", code: "codec-binding-missing", path: "observation.objects.parent", key,
        message: "a parent has no occurrence key",
      });
    } else if (before !== after) {
      changes.push({ ...header, kind: "reparented", before, after });
    }
  }

  if (object.ends !== undefined) {
    const before = drawn.ends.flatMap((end) => {
      const endKey = baseline.keyOfId.get(end.occurrence);
      return endKey === undefined ? [] : [{ role: end.role, key: endKey }];
    });
    if (before.length !== drawn.ends.length) {
      diagnostics.push({
        kind: "unverified", code: "codec-binding-missing", path: "view.relationOccurrences.endpoints", key,
        message: "a baseline end has no occurrence key",
      });
    }
    const ends = endChanges({ ...header, ends: object.ends, before, keyOf: occurrenceOf });
    changes.push(...ends.changes);
    if (ends.unresolved) {
      changes.push({ sectionId, key, kind: "unsupported", reason: "an end is glued to an object that draws no record" });
    }
  }
  return changes;
}
