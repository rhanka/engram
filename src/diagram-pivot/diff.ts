// engram.diagram-change-list/0.2.0 — `diff`, the one implementation (P5).
// Design: r1 §"Extract"/"Diff" (one implementation, status verified or
// unverified), r4 §4 (`Change`), r5 §2 to §4 (`ChangeList` with the verified
// texts), ERRATUM-r5.1 B3 (occurrence-addressed keys). The extract is the only
// untrusted input, so it alone is read through a closed reader; the request is
// the codec's own, and its carrier and state are verified by their own modules.
// The result is the port's `ImportResult`: `clean` with an empty list, `changed`
// with the changes, `unverified` when no baseline can be trusted, `refused` for
// a read that cannot be placed. Nothing is mutated and no path throws.
import { canonicalBytes } from "../ontology-guardian/canonical.js";
import { CHANGE_LIST_FORMAT } from "./codes.js";
import type { CodecDiagnostic, CodecState } from "./port.js";
import type { Change, ChangeList, ImportResult } from "./port-change.js";
import { invalid, refuse } from "./check-internal.js";
import { compareCodePoints } from "./order.js";
import { readObservation } from "./observation.js";
import type { ObservedObject } from "./observation.js";
import { readDiffBaseline } from "./diff-baseline.js";
import type { DiffBaseline, DiffSection } from "./diff-baseline.js";
import { endChanges } from "./diff-ends.js";
import type { EndBaseline } from "./diff-ends.js";
import { repeatChanges } from "./diff-repeats.js";

export type { DiffSection } from "./diff-baseline.js";

export interface DiffRequest {
  readonly codec: string;
  readonly observation: unknown;
  readonly sections: readonly DiffSection[];
  /** The prior state of the lineage: its baseline digests must agree. */
  readonly state?: CodecState;
}

function unverified(diagnostics: readonly CodecDiagnostic[]): ImportResult {
  return { status: "unverified", changeList: null, diagnostics };
}

function repeatedForeignId(objects: readonly ObservedObject[]): string | undefined {
  const seen = new Set<string>();
  for (const object of objects) {
    if (seen.has(object.foreignId)) return object.foreignId;
    seen.add(object.foreignId);
  }
  return undefined;
}

/** The record-scoped and occurrence-scoped facts of one bound object. */
function factsOf(
  sectionId: string,
  object: ObservedObject,
  baseline: DiffBaseline,
  keyOf: ReadonlyMap<string, string>,
  occurrenceOf: (foreignId: string) => string | undefined,
): readonly Change[] {
  const ref = object.ref as string;
  const key = keyOf.get(object.foreignId) as string;
  const drawn = baseline.drawn.get(ref) ?? {};
  const changes: Change[] = [];
  const name = baseline.names.get(ref);
  if (object.text !== undefined && name !== undefined && object.text !== name) {
    changes.push({ sectionId, key, kind: "renamed", ref, field: "name", before: name, after: object.text });
  }
  const place = baseline.carrier.placements?.[key];
  if (object.placement !== undefined && place !== undefined && canonicalBytes(place) !== canonicalBytes(object.placement)) {
    changes.push({ sectionId, key, kind: "moved", ref, before: place, after: object.placement });
  }
  const was = drawn.parent === undefined ? null : baseline.keyOfId.get(drawn.parent) ?? null;
  const now = object.parent === undefined || object.parent === null
    ? null
    : keyOf.get(object.parent) ?? baseline.keyOfForeign.get(object.parent) ?? null;
  if (was !== now) changes.push({ sectionId, key, kind: "reparented", ref, before: was, after: now });
  const style = baseline.styles.get(key);
  if (style !== undefined && object.style !== undefined && object.style !== style) {
    changes.push({ sectionId, key, kind: "restyled", ref });
  }
  if (object.ends !== undefined) {
    const before: EndBaseline[] = (drawn.ends ?? []).flatMap((end) => {
      const endKey = baseline.keyOfId.get(end.occurrence);
      return endKey === undefined ? [] : [{ role: end.role, key: endKey }];
    });
    const ends = endChanges({ sectionId, key, ref, ends: object.ends, before, keyOf: occurrenceOf });
    if (ends.unresolved) {
      changes.push({ sectionId, key, kind: "unsupported", reason: "an end is glued to an object that draws no record" });
    } else {
      changes.push(...ends.changes);
    }
  }
  return changes;
}

/** Reads one extract against the baseline of its section. */
export function diff(request: DiffRequest): ImportResult {
  const read = readObservation(request?.observation);
  if (read.status !== "ok") return { ...read, changeList: null };
  const observation = read.observation;
  const codec = typeof request.codec === "string" ? request.codec : "";
  if (codec.trim().length === 0) {
    return { ...refuse([invalid("codec", "codec is a non-empty string")]), changeList: null };
  }
  const sections = Array.isArray(request.sections) ? request.sections : [];
  const section = sections.find((one) => one.sectionId === observation.sectionId);
  if (section === undefined) {
    return unverified([{
      kind: "unverified", code: "codec-carrier-missing", path: "sections",
      message: `no section carries a baseline for ${observation.sectionId}`,
    }]);
  }
  const repeated = repeatedForeignId(observation.objects);
  if (repeated !== undefined) {
    return unverified([{
      kind: "unverified", code: "codec-instance-indistinct", path: "observation.objects",
      message: `the foreign id ${repeated} appears twice: instances cannot be told apart`,
    }]);
  }
  const verified = readDiffBaseline(section, observation, codec, request.state);
  if (verified.status !== "ok") return verified;
  const baseline = verified.baseline;
  const repeats = repeatChanges({
    sectionId: section.sectionId,
    objects: observation.objects,
    keys: baseline.keys,
    records: baseline.records,
    bound: baseline.bound,
  });
  const occurrenceOf = (foreignId: string): string | undefined =>
    repeats.originals.has(foreignId)
      ? repeats.keyOf.get(foreignId)
      : baseline.keyOfForeign.get(foreignId);
  const changes: Change[] = [...repeats.changes];
  for (const object of observation.objects) {
    if (!repeats.originals.has(object.foreignId)) continue;
    changes.push(...factsOf(section.sectionId, object, baseline, repeats.keyOf, occurrenceOf));
  }
  for (const [ref, key] of baseline.keys) {
    const claimed = observation.objects.some((object) => object.ref === ref && repeats.originals.has(object.foreignId));
    if (!claimed) changes.push({ sectionId: section.sectionId, key, kind: "deleted", ref });
  }
  const list = [...changes].sort(
    (left, right) => compareCodePoints(left.key, right.key) || compareCodePoints(left.kind, right.kind),
  );
  const changeList: ChangeList = {
    format: CHANGE_LIST_FORMAT,
    codec,
    baselines: [baseline.bytes],
    changes: list,
  };
  return list.length === 0
    ? { status: "clean", changeList, diagnostics: [] }
    : { status: "changed", changeList, diagnostics: [] };
}
