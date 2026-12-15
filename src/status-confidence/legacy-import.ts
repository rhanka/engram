// Lot SC7: legacy ingress only — the original serialised fields text is stored verbatim; closed tables add hints,
// a fidelity ceiling and a reality queue, and no axis is ever asserted from legacy data (§SC7).
import { deepFreeze } from "../ontology-profile.js";
import { isRecord } from "../profile-validate.js";
import { ANNOTATION_FORMAT, subjectKeyOf, type AnnotationRecord, type SubjectType } from "./annotation.js";
import { ok, refusal, refuse, type Result, type ScDiagnostic } from "./diagnostics.js";
import {
  fidelityCandidateFor, fidelityForLegacyConfidence, fidelityWithinCeiling, hintForLegacyStatus,
  realityEntryForLegacyLifecycle, type FidelityCandidate, type FidelityCeiling, type LegacyStatusHint, type RealityQueueEntry,
} from "./legacy-tables.js";
import { scanJsonDuplicateKeys } from "./vocabulary-parse.js";
import type { VocabularyDoc } from "./vocabulary.js";
export type { LegacyOntologyStatus, LegacyStatusHint, MethodHint, RealityQueueEntry } from "./legacy-tables.js";

export interface LegacyImport {
  readonly annotation: AnnotationRecord;
  readonly legacy: { readonly rawText: string };
  readonly hints: readonly LegacyStatusHint[];
  readonly fidelityCeiling: FidelityCeiling;
  readonly fidelityCandidate: FidelityCandidate;
  readonly realityQueue: readonly RealityQueueEntry[];
  readonly review: boolean;
  readonly diagnostics: readonly ScDiagnostic[];
}
export interface LegacyImportInput {
  readonly subjectType: SubjectType;
  readonly subjectId: string;
  readonly revision: number;
  readonly rawText: string;
}
const malformed = (path: string, detail: string): Result<never> => refusal("SC_LEGACY_MALFORMED", path, detail);
/** §0: a cyclic value is malformed. Walks the full graph via WeakSets over own data descriptors so untrusted getters are never invoked. */
function isCyclic(root: unknown): boolean {
  if (typeof root !== "object" || root === null) return false;
  const active = new WeakSet<object>(), done = new WeakSet<object>();
  const stack: Array<{ node: object; keys: string[]; index: number }> = [{ node: root, keys: Object.keys(root), index: 0 }];
  active.add(root);
  while (stack.length > 0) {
    const frame = stack[stack.length - 1]!;
    if (frame.index >= frame.keys.length) { active.delete(frame.node); done.add(frame.node); stack.pop(); continue; }
    const desc = Object.getOwnPropertyDescriptor(frame.node, frame.keys[frame.index++]!);
    const child = desc !== undefined && "value" in desc ? desc.value : undefined;
    if (typeof child !== "object" || child === null) continue;
    if (active.has(child)) return true;
    if (done.has(child)) continue;
    active.add(child);
    stack.push({ node: child, keys: Object.keys(child), index: 0 });
  }
  return false;
}
function annotationFor(raw: Record<string, unknown>, v: unknown): Result<AnnotationRecord> {
  if (!isRecord(v) || !isRecord(v.axes)) return malformed("vocabulary", "a vocabulary document is required");
  if (isCyclic(v)) return malformed("vocabulary", "a vocabulary document must be acyclic");
  const revision = raw.revision;
  if (typeof revision !== "number" || !Number.isInteger(revision) || revision < 1) {
    return malformed("revision", "a revision is an integer at least 1");
  }
  const key = subjectKeyOf(raw.subjectType as SubjectType, raw.subjectId as string);
  if (!key.ok) return malformed("subject", "a legacy subject must build a subject key without an occurrence");
  return ok(deepFreeze({
    format: ANNOTATION_FORMAT, subjectType: raw.subjectType as SubjectType,
    subjectId: raw.subjectId as string, subjectKey: key.value, revision, contextJcs: "{}", axes: {},
  }));
}
/** JSON-object text runs the §0 duplicate-key scan before any parse; other text stays opaque. The stored copy is always the original. */
function legacyFields(rawText: string): Result<Record<string, unknown> | undefined> {
  const head = rawText.trimStart().charAt(0);
  if (head !== "{" && head !== "[") return ok(undefined);
  const scanned = scanJsonDuplicateKeys(rawText);
  if (!scanned.ok) {
    const first = scanned.diagnostics[0]!;
    const code = first.code === "SC_VOCAB_DUPLICATE_KEY" ? "SC_LEGACY_DUPLICATE_KEY" : "SC_LEGACY_MALFORMED";
    return refusal<Record<string, unknown> | undefined>(code, "rawText", first.detail);
  }
  let parsed: unknown;
  try { parsed = JSON.parse(rawText); } catch { return malformed("rawText", "not readable JSON text"); }
  if (!isRecord(parsed)) return malformed("rawText", "the legacy fields text must be a JSON object");
  return ok(parsed);
}
interface Extracted {
  readonly hints: LegacyStatusHint[];
  readonly realityQueue: RealityQueueEntry[];
  readonly notices: ScDiagnostic[];
  readonly ceiling: FidelityCeiling;
  readonly candidate: FidelityCandidate;
}
const EMPTY: Extracted = { hints: [], realityQueue: [], notices: [], ceiling: "unknown", candidate: "unknown" };
/** An unmapped value is a notice and asserts nothing; any other refusal stops the import at that path. */
function note(notices: ScDiagnostic[], refused: Result<unknown>): boolean {
  const first = refused.ok ? undefined : refused.diagnostics[0];
  if (first === undefined || first.code !== "SC_LEGACY_UNMAPPED") return false;
  notices.push(first);
  return true;
}
function extract(fields: Record<string, unknown>): Result<Extracted> {
  const hints: LegacyStatusHint[] = [];
  const realityQueue: RealityQueueEntry[] = [];
  const notices: ScDiagnostic[] = [];
  let ceiling: FidelityCeiling = "unknown";
  let candidate: FidelityCandidate = "unknown";
  if (Object.hasOwn(fields, "status")) {
    const hint = hintForLegacyStatus(fields.status);
    if (hint.ok) hints.push(hint.value); else if (!note(notices, hint)) return refuse<Extracted>(...hint.diagnostics);
  }
  if (Object.hasOwn(fields, "confidence")) {
    const fidelity = fidelityForLegacyConfidence(fields.confidence);
    if (fidelity.ok) { ceiling = fidelity.value.ceiling; candidate = fidelity.value.candidate; }
    else if (!note(notices, fidelity)) return refuse<Extracted>(...fidelity.diagnostics);
  }
  if (Object.hasOwn(fields, "lifecycle")) {
    const queued = realityEntryForLegacyLifecycle("lifecycle", fields.lifecycle);
    if (queued.ok) realityQueue.push(queued.value); else if (!note(notices, queued)) return refuse<Extracted>(...queued.diagnostics);
  }
  if (Object.hasOwn(fields, "fidelity")) {
    const recorded = fidelityCandidateFor(fields.fidelity);
    if (recorded.ok) candidate = recorded.value; else if (!note(notices, recorded)) return refuse<Extracted>(...recorded.diagnostics);
  }
  const within = fidelityWithinCeiling(candidate, ceiling);
  if (!within.ok) return refuse<Extracted>(...within.diagnostics);
  return ok({ hints, realityQueue, notices, ceiling, candidate });
}
/** §SC7: ingress only. Malformed input refuses with a legacy code, never throws; unmapped strings diagnose and set no axis. */
export function importLegacy(input: LegacyImportInput, v: VocabularyDoc): Result<LegacyImport> {
  try {
    const raw: unknown = input;
    if (!isRecord(raw)) return malformed("legacy", "a legacy import carries subjectType, subjectId, revision and rawText");
    if (isCyclic(raw)) return malformed("legacy", "a legacy import must be acyclic");
    const rawText: unknown = raw.rawText;
    if (typeof rawText !== "string") return malformed("rawText", "the original serialised fields text is required verbatim");
    const annotation = annotationFor(raw, v);
    if (!annotation.ok) return refuse<LegacyImport>(...annotation.diagnostics);
    const fields = legacyFields(rawText);
    if (!fields.ok) return refuse<LegacyImport>(...fields.diagnostics);
    const extracted = fields.value === undefined ? ok<Extracted>(EMPTY) : extract(fields.value);
    if (!extracted.ok) return refuse<LegacyImport>(...extracted.diagnostics);
    const diagnostics = Object.freeze([...extracted.value.notices]);
    const review = extracted.value.hints.length > 0 || extracted.value.realityQueue.length > 0 || diagnostics.length > 0;
    return ok(deepFreeze({
      annotation: annotation.value, legacy: { rawText }, hints: extracted.value.hints,
      fidelityCeiling: extracted.value.ceiling, fidelityCandidate: extracted.value.candidate,
      realityQueue: extracted.value.realityQueue, review, diagnostics,
    }));
  } catch {
    return malformed("legacy", "a legacy import must be plain JSON");
  }
}
