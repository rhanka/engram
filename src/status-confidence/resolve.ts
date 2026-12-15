// Lot SC3: chain resolution of the status/confidence plan (§SC3 resolve.ts) — document→diagram→view→occurrence,
// nearest explicit value wins, an explicit unknown stops the lookup, reality coverage binds grantor and revision.
import { deepFreeze } from "../ontology-profile.js";
import { isRecord } from "../profile-validate.js";
import { parseSubjectKey, type AnnotationRecord } from "./annotation.js";
import { ok, refusal, refuse, type Result } from "./diagnostics.js";
import { buildParentIndex, type ParentEdge, type ParentIndex } from "./parents.js";
import { AXIS_IDS, CANONICAL, UNKNOWN_AXIS_VALUE, type AxisId, type AxisValue, type RealityCode } from "./vocabulary.js";

export interface CoverageGrant {
  readonly target: string;
  readonly grantor: string;
  readonly revision: number;
}
export type AxisOrigin = { readonly subjectKey: string; readonly revision: number } | "missing";
export interface AxisResolution {
  readonly axis: AxisId;
  readonly value: AxisValue;
  readonly origin: AxisOrigin;
}
export interface ResolveInput {
  readonly target: string;
  readonly records: readonly AnnotationRecord[];
  readonly edges: readonly ParentEdge[];
  readonly coverage: readonly CoverageGrant[];
  readonly sourceRevision: number;
}
export type Resolution = Readonly<Record<AxisId, AxisResolution>>;

type ValidatedAxes = Partial<Record<AxisId, AxisValue>>;
type ResolutionRecord = Pick<AnnotationRecord, "subjectKey" | "revision"> & { readonly axes: ValidatedAxes };
type RecordsBySubject = ReadonlyMap<string, readonly ResolutionRecord[]>;
interface Selection {
  readonly target: string;
  readonly sourceRevision: number;
}
const malformed = (path: string, detail: string): Result<never> => refusal("SC_RES_MALFORMED", path, detail);
const pairKey = (left: string, right: string | number): string => JSON.stringify([left, right]);
const axisIds = new Set<PropertyKey>(AXIS_IDS);

function readAxisValue(axis: AxisId, carried: unknown): AxisValue | undefined {
  if (!isRecord(carried) || Object.getOwnPropertyDescriptor(carried, "axis")?.value !== axis) return undefined;
  const value: unknown = Object.getOwnPropertyDescriptor(carried, "value")?.value;
  if (typeof value !== "string" || !(CANONICAL[axis].values as readonly string[]).includes(value)) return undefined;
  const fieldCount = Reflect.ownKeys(carried).length;
  if (axis !== "reality") return fieldCount === 2 ? { axis, value } as AxisValue : undefined;
  const basis: unknown = Object.getOwnPropertyDescriptor(carried, "basis")?.value;
  const allowed: readonly string[] = CANONICAL.reality.basis[value as RealityCode];
  if (fieldCount !== 3 || typeof basis !== "string" || !allowed.includes(basis)) return undefined;
  return { axis, value, basis } as AxisValue;
}

function readAxes(raw: unknown, path: string): Result<ValidatedAxes> {
  if (!isRecord(raw)) return malformed(path, "a record carries its axis map");
  const axes: ValidatedAxes = {};
  for (const key of Reflect.ownKeys(raw)) {
    if (!axisIds.has(key)) return malformed(path, "an axis map carries only declared axes");
    const axis = key as AxisId;
    const value = readAxisValue(axis, Object.getOwnPropertyDescriptor(raw, axis)?.value);
    if (value === undefined) return malformed(`${path}.${axis}`, "an axis value matches its declared shape and vocabulary");
    axes[axis] = value;
  }
  return ok(axes);
}

function readRecords(records: unknown): Result<readonly ResolutionRecord[]> {
  if (!Array.isArray(records)) return malformed("records", "a record set is an array of annotation records");
  const seen = new Set<string>();
  const read: ResolutionRecord[] = [];
  for (const [index, record] of records.entries()) {
    if (!isRecord(record)) return malformed(`records[${index}]`, "a record is a plain object");
    const { subjectKey, revision } = record;
    if (typeof subjectKey !== "string" || subjectKey === "") return malformed(`records[${index}].subjectKey`, "a record carries its subject key");
    if (typeof revision !== "number" || !Number.isInteger(revision) || revision < 1) return malformed(`records[${index}].revision`, "a revision is an integer at least 1");
    const axes = readAxes(record.axes, `records[${index}].axes`);
    if (!axes.ok) return refuse(...axes.diagnostics);
    const pair = pairKey(subjectKey, revision);
    if (seen.has(pair)) return refusal("SC_RES_DUPLICATE_RECORD", `records[${index}]`, "one record per subject revision, never a merge");
    seen.add(pair);
    read.push({ subjectKey, revision, axes: axes.value });
  }
  return ok(read);
}

/** §SC3 rule 2: a grant binds only when its grantor can be a subject and is not its own target; others grant nothing. */
function readCoverage(coverage: unknown, target: string): Result<ReadonlySet<string>> {
  if (!Array.isArray(coverage)) return malformed("coverage", "coverage is an array of grants");
  const covered = new Set<string>();
  for (const [index, grant] of coverage.entries()) {
    if (!isRecord(grant)) return malformed(`coverage[${index}]`, "a grant is a plain object");
    const { target: forTarget, grantor, revision } = grant;
    if (typeof forTarget !== "string" || typeof grantor !== "string") return malformed(`coverage[${index}]`, "a grant names its target and grantor");
    if (typeof revision !== "number" || !Number.isInteger(revision) || revision < 1) return malformed(`coverage[${index}].revision`, "a granted revision is an integer at least 1");
    if (!parseSubjectKey(grantor).ok || grantor === forTarget) return refusal("SC_RES_COVERAGE_MISMATCH", `coverage[${index}]`, "a grant binds a subject that can cover another one");
    if (forTarget === target) covered.add(pairKey(grantor, revision));
  }
  return ok(covered);
}

function groupBySubject(records: readonly ResolutionRecord[]): RecordsBySubject {
  const grouped = new Map<string, ResolutionRecord[]>();
  for (const record of records) grouped.set(record.subjectKey, [...(grouped.get(record.subjectKey) ?? []), record]);
  return grouped;
}

/** §SC3: the chain, target first, followed by its ancestors; the index is acyclic by construction. */
function chainOf(target: string, index: ParentIndex): readonly string[] {
  const chain: string[] = [target];
  for (let step = index.get(target); step !== undefined; step = index.get(step)) chain.push(step);
  return chain;
}

function atRevision(records: readonly ResolutionRecord[] | undefined, revision: number): ResolutionRecord | undefined {
  return (records ?? []).find((record) => record.revision === revision);
}

/** §SC3 rule 2: the greatest covered revision of one grantor that carries reality; lower covered ones then go unread. */
function coveredReality(records: readonly ResolutionRecord[] | undefined, grantor: string, covered: ReadonlySet<string>): ResolutionRecord | undefined {
  let best: ResolutionRecord | undefined;
  for (const record of records ?? []) {
    if (!Object.hasOwn(record.axes, "reality") || !covered.has(pairKey(grantor, record.revision))) continue;
    if (best === undefined || record.revision > best.revision) best = record;
  }
  return best;
}

/** §SC3 rules 1–4: own and non-reality values at sourceRevision, reality through coverage, unknown when exhausted. */
function resolveAxis(selection: Selection, axis: AxisId, chain: readonly string[], bySubject: RecordsBySubject, covered: ReadonlySet<string>): AxisResolution {
  for (const subjectKey of chain) {
    const own = subjectKey === selection.target;
    const records = bySubject.get(subjectKey);
    const candidate = axis === "reality" && !own ? coveredReality(records, subjectKey, covered) : atRevision(records, selection.sourceRevision);
    if (candidate === undefined || !Object.hasOwn(candidate.axes, axis)) continue;
    return { axis, value: candidate.axes[axis]!, origin: { subjectKey, revision: candidate.revision } };
  }
  return { axis, value: UNKNOWN_AXIS_VALUE[axis], origin: "missing" };
}

function resolveRequest(input: ResolveInput): Result<Resolution> {
  if (!isRecord(input)) return malformed("resolution", "a resolution request is a plain object");
  if (typeof input.target !== "string" || input.target === "") return malformed("target", "a resolution names its target subject key");
  const sourceRevision = input.sourceRevision;
  if (typeof sourceRevision !== "number" || !Number.isInteger(sourceRevision) || sourceRevision < 1) return malformed("sourceRevision", "a source revision is an integer at least 1");
  const records = readRecords(input.records);
  if (!records.ok) return refuse<Resolution>(...records.diagnostics);
  const index = buildParentIndex(input.edges);
  if (!index.ok) return refuse<Resolution>(...index.diagnostics);
  const covered = readCoverage(input.coverage, input.target);
  if (!covered.ok) return refuse<Resolution>(...covered.diagnostics);
  const resolver = { target: input.target, sourceRevision };
  const bySubject = groupBySubject(records.value);
  const chain = chainOf(input.target, index.value);
  const resolved: Partial<Record<AxisId, AxisResolution>> = {};
  for (const axis of AXIS_IDS) resolved[axis] = resolveAxis(resolver, axis, chain, bySubject, covered.value);
  return ok(deepFreeze(resolved as Record<AxisId, AxisResolution>));
}

/** §SC3: the resolution boundary. Duplicate pairs and unbindable edges are refused before any value is selected. */
export function resolveAnnotations(input: ResolveInput): Result<Resolution> {
  try {
    return resolveRequest(input);
  } catch {
    return malformed("resolution", "a resolution request is plain JSON");
  }
}
