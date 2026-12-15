// Lot SC7: legacy ingress only — the original serialised fields text is stored verbatim; closed tables add hints,
// a fidelity ceiling and a reality queue, and no axis is ever asserted from legacy data (§SC7).
import { deepFreeze } from "../ontology-profile.js";
import { isRecord } from "../profile-validate.js";
import { ANNOTATION_FORMAT, subjectKeyOf, type AnnotationRecord, type SubjectType } from "./annotation.js";
import { ok, refusal, refuse, type Result, type ScDiagCode, type ScDiagnostic } from "./diagnostics.js";
import {
  candidateAboveCeiling, fidelityForLegacyConfidence, hintForLegacyStatus, isFidelityCandidate,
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
function notice(code: ScDiagCode, path: string, detail: string): ScDiagnostic {
  const built = refusal<never>(code, path, detail);
  return built.ok ? Object.freeze({ code, path, detail }) : built.diagnostics[0]!;
}
function annotationFor(raw: Record<string, unknown>, v: unknown): Result<AnnotationRecord> {
  if (!isRecord(v) || !isRecord((v as Record<string, unknown>).axes)) {
    return malformed("vocabulary", "a vocabulary document is required");
  }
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
function extract(fields: Record<string, unknown>): Result<Extracted> {
  const hints: LegacyStatusHint[] = [];
  const realityQueue: RealityQueueEntry[] = [];
  const notices: ScDiagnostic[] = [];
  let ceiling: FidelityCeiling = "unknown";
  let candidate: FidelityCandidate = "unknown";
  const unmapped = (path: string): void => {
    notices.push(notice("SC_LEGACY_UNMAPPED", path, "no closed legacy table maps this value"));
  };
  if (Object.hasOwn(fields, "status")) {
    if (typeof fields.status !== "string") return malformed("status", "a legacy status must be a string");
    const hint = hintForLegacyStatus(fields.status);
    if (hint === undefined) unmapped("status"); else hints.push(hint);
  }
  if (Object.hasOwn(fields, "confidence")) {
    if (typeof fields.confidence !== "string") return malformed("confidence", "a legacy confidence must be a string");
    const fidelity = fidelityForLegacyConfidence(fields.confidence);
    if (fidelity === undefined) unmapped("confidence");
    else { ceiling = fidelity.ceiling; candidate = fidelity.candidate; }
  }
  if (Object.hasOwn(fields, "lifecycle")) {
    if (typeof fields.lifecycle !== "string") return malformed("lifecycle", "a legacy lifecycle must be a string");
    const entry = realityEntryForLegacyLifecycle("lifecycle", fields.lifecycle);
    if (entry === undefined) unmapped("lifecycle"); else realityQueue.push(entry);
  }
  if (Object.hasOwn(fields, "fidelity")) {
    if (typeof fields.fidelity !== "string") return malformed("fidelity", "a legacy fidelity must be a string");
    if (!isFidelityCandidate(fields.fidelity)) unmapped("fidelity");
    else candidate = fields.fidelity;
  }
  if (candidateAboveCeiling(candidate, ceiling)) {
    return malformed("fidelity", "a fidelity candidate above its ceiling is refused");
  }
  return ok({ hints, realityQueue, notices, ceiling, candidate });
}
/** §SC7: ingress only. Malformed input refuses with a legacy code, never throws; unmapped strings diagnose and set no axis. */
export function importLegacy(input: LegacyImportInput, v: VocabularyDoc): Result<LegacyImport> {
  try {
    const raw: unknown = input;
    if (!isRecord(raw)) return malformed("legacy", "a legacy import carries subjectType, subjectId, revision and rawText");
    if (typeof raw.rawText !== "string") return malformed("rawText", "the original serialised fields text is required verbatim");
    const annotation = annotationFor(raw, v);
    if (!annotation.ok) return refuse<LegacyImport>(...annotation.diagnostics);
    const fields = legacyFields(raw.rawText);
    if (!fields.ok) return refuse<LegacyImport>(...fields.diagnostics);
    const extracted = fields.value === undefined ? ok<Extracted>(EMPTY) : extract(fields.value);
    if (!extracted.ok) return refuse<LegacyImport>(...extracted.diagnostics);
    const diagnostics = Object.freeze([...extracted.value.notices]);
    const review = extracted.value.hints.length > 0 || extracted.value.realityQueue.length > 0 || diagnostics.length > 0;
    return ok(deepFreeze({
      annotation: annotation.value, legacy: { rawText: raw.rawText }, hints: extracted.value.hints,
      fidelityCeiling: extracted.value.ceiling, fidelityCandidate: extracted.value.candidate,
      realityQueue: extracted.value.realityQueue, review, diagnostics,
    }));
  } catch {
    return malformed("legacy", "a legacy import must be plain JSON");
  }
}
