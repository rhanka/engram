// Compare one section's observation with its verified baseline.
import { canonicalBytes } from "../ontology-guardian/canonical.js";
import { CHANGE_LIST_FORMAT } from "./codes.js";
import type { CodecDiagnostic, CodecState } from "./port.js";
import type { Change, ChangeList, ImportResult } from "./port-change.js";
import { invalid, refuse } from "./check-internal.js";
import { compareCodePoints, sortDiagnostics } from "./order.js";
import { readObservation } from "./observation.js";
import type { ObservedObject } from "./observation.js";
import { readDiffBaseline } from "./diff-baseline.js";
import type { DiffSection } from "./diff-baseline.js";
import { compareObject } from "./diff-object.js";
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
  return { status: "unverified", changeList: null, diagnostics: sortDiagnostics(diagnostics) };
}

function repeatedForeignId(objects: readonly ObservedObject[]): string | undefined {
  const seen = new Set<string>();
  for (const object of objects) {
    if (seen.has(object.foreignId)) return object.foreignId;
    seen.add(object.foreignId);
  }
  return undefined;
}

function compareChanges(left: Change, right: Change): number {
  const order = compareCodePoints(left.key, right.key) || compareCodePoints(left.kind, right.kind);
  if (order !== 0) return order;
  if ("role" in left && "role" in right) {
    const ends = compareCodePoints(left.role, right.role)
      || compareCodePoints(left.before ?? "", right.before ?? "")
      || compareCodePoints("after" in left ? left.after : "", "after" in right ? right.after : "");
    if (ends !== 0) return ends;
  }
  return compareCodePoints(canonicalBytes(left), canonicalBytes(right));
}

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
  const { sectionId, viewId, objects } = observation;
  const repeats = repeatChanges({ sectionId, viewId, objects, baseline });
  const changes: Change[] = [...repeats.changes];
  const diagnostics: CodecDiagnostic[] = [];
  for (const [key, drawn] of baseline.drawn) {
    const object = repeats.observed.get(key);
    if (object === undefined) {
      changes.push({ sectionId, key, kind: "deleted", ref: drawn.ref });
    } else {
      changes.push(...compareObject({
        sectionId, key, object, drawn, baseline, occurrenceOf: repeats.occurrenceOf,
      }, diagnostics));
    }
  }
  if (diagnostics.length > 0) return unverified(diagnostics);
  const changeList: ChangeList = {
    format: CHANGE_LIST_FORMAT,
    codec,
    baselines: [baseline.bytes],
    changes: changes.sort(compareChanges),
  };
  return { status: changes.length === 0 ? "clean" : "changed", changeList, diagnostics: [] };
}
