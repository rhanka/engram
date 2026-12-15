// Lot SC2: the engram.annotation/v1 record parser — object, JSON-text and set boundaries; never throws (§0, §SC2).
import { toJsonValue } from "../json-value.js";
import { tryCanonicalBytes } from "../ontology-guardian/canonical.js";
import { deepFreeze } from "../ontology-profile.js";
import { isRecord } from "../profile-validate.js";
import { ANNOTATION_FORMAT, SUBJECT_TYPES, parseSubjectKey, subjectKeyOf, type AnnotationRecord, type OccurrenceRef, type SubjectType } from "./annotation.js";
import { ok, refusal, refuse, type Result } from "./diagnostics.js";
import { scanJsonDuplicateKeys } from "./vocabulary-parse.js";
import { AXIS_IDS, CANONICAL, type AxisId, type AxisValue, type AxesMap, type VocabularyDoc } from "./vocabulary.js";

const ROOT_KEYS = new Set(["format", "subject_type", "subject_id", "revision", "context", "context_jcs", "axes", "occurrence", "occ", "occurrence_parent", "occurrence_kind", "occurrence_id"]);
const AXIS_SET = new Set<string>(AXIS_IDS);
const REALITY_BASIS = CANONICAL.reality.basis as Readonly<Record<string, readonly string[]>>;
type Rec = Record<string, unknown>;
const malformed = (path: string, detail: string): Result<never> => refusal("SC_ANN_MALFORMED", path, detail);
const badKey = (path: string, detail: string): Result<never> => refusal("SC_ANN_BAD_SUBJECT_KEY", path, detail);

function buildAxisValue(axis: AxisId, value: unknown, basis: unknown, v: VocabularyDoc, path: string): Result<AxisValue> {
  if (typeof value !== "string" || value === "") return malformed(path, "an axis value must be a non-empty string code");
  const declared = v.axes[axis]?.values;
  if (!Array.isArray(declared) || !declared.includes(value)) return refusal("SC_ANN_UNKNOWN_CODE", path, "the vocabulary declares no such code for this axis");
  if (axis === "reality") {
    if (typeof basis !== "string" || basis === "") return malformed(`${path}.basis`, "reality carries its basis code");
    const admitted = v.axes.reality.basis?.[value] ?? REALITY_BASIS[value] ?? [];
    if (!admitted.includes(basis)) return refusal("SC_ANN_UNKNOWN_CODE", `${path}.basis`, "the vocabulary admits no such basis for this reality code");
    return ok(Object.freeze({ axis: "reality", value, basis }) as unknown as AxisValue);
  }
  if (basis !== undefined) return malformed(`${path}.basis`, "only reality carries a basis");
  return ok(Object.freeze({ axis, value }) as unknown as AxisValue);
}

function parseAxes(raw: unknown, v: VocabularyDoc): Result<AxesMap> {
  const axes: Record<string, AxisValue> = {};
  const put = (axis: string, value: unknown, basis: unknown, path: string): Result<void> => {
    if (!AXIS_SET.has(axis)) return refusal("SC_ANN_UNKNOWN_CODE", path, "an axis outside the closed set");
    if (Object.hasOwn(axes, axis)) return refusal("SC_ANN_DUPLICATE_AXIS", path, "one value per axis per subject revision");
    const built = buildAxisValue(axis as AxisId, value, basis, v, path);
    if (!built.ok) return refuse<void>(...built.diagnostics);
    axes[axis] = built.value; return ok<void>(undefined);
  };
  if (Array.isArray(raw)) {
    for (const [index, entry] of raw.entries()) {
      if (!isRecord(entry)) return malformed(`axes[${index}]`, "an axis entry must be a plain object");
      if (typeof entry.axis !== "string") return malformed(`axes[${index}].axis`, "an axis entry names its axis");
      const putResult = put(entry.axis, entry.value, entry.basis, `axes[${index}]`);
      if (!putResult.ok) return refuse<AxesMap>(...putResult.diagnostics);
    }
    return ok(axes as unknown as AxesMap);
  }
  if (isRecord(raw)) {
    for (const [axis, entry] of Object.entries(raw)) {
      let value: unknown = entry; let basis: unknown = undefined;
      if (isRecord(entry)) {
        if (entry.axis !== undefined && entry.axis !== axis) return malformed(`axes.${axis}.axis`, "an axis entry names its own axis");
        value = entry.value; basis = entry.basis;
      } else if (typeof entry !== "string") return malformed(`axes.${axis}`, "an axis value is a code or an object carrying one");
      const putResult = put(axis, value, basis, `axes.${axis}`);
      if (!putResult.ok) return refuse<AxesMap>(...putResult.diagnostics);
    }
    return ok(axes as unknown as AxesMap);
  }
  return malformed("axes", "axes are an array of entries or an object keyed by axis");
}

function occurrenceOf(raw: Rec): OccurrenceRef | undefined {
  const nested = isRecord(raw.occurrence) ? raw.occurrence : isRecord(raw.occ) ? raw.occ : undefined;
  if (nested !== undefined) return { parent: nested.parent as string, kind: nested.kind as OccurrenceRef["kind"], id: nested.id as string };
  if (raw.occurrence_parent !== undefined || raw.occurrence_kind !== undefined || raw.occurrence_id !== undefined) {
    return { parent: raw.occurrence_parent as string, kind: raw.occurrence_kind as OccurrenceRef["kind"], id: raw.occurrence_id as string };
  }
  return undefined;
}

function parseRecord(input: unknown, v: VocabularyDoc): Result<AnnotationRecord> {
  if (!isRecord(v) || !isRecord((v as Rec).axes)) return malformed("vocabulary", "a vocabulary document is required");
  const projected = toJsonValue(input);
  if (!projected.ok) return malformed("annotation", `not plain JSON (${projected.reason})`);
  const raw = projected.value;
  if (!isRecord(raw)) return malformed("annotation", "a record must be a plain object");
  if (Object.keys(raw).some((key) => !ROOT_KEYS.has(key))) return refusal("SC_ANN_FORMAT", "annotation", "the format declares its fields only");
  if (raw.format !== ANNOTATION_FORMAT) return refusal("SC_ANN_FORMAT", "format", `format must be ${ANNOTATION_FORMAT}`);
  const subjectType = raw.subject_type;
  if (typeof subjectType !== "string" || !(SUBJECT_TYPES as readonly string[]).includes(subjectType)) return badKey("subject_type", "a subject type outside the closed set");
  const occ = occurrenceOf(raw);
  if (subjectType !== "occurrence" && occ !== undefined) return badKey("occurrence", "only an occurrence carries an occurrence reference");
  const key = subjectKeyOf(subjectType as SubjectType, raw.subject_id as string, occ);
  if (!key.ok) return refuse<AnnotationRecord>(...key.diagnostics);
  const parts = parseSubjectKey(key.value);
  if (!parts.ok) return refuse<AnnotationRecord>(...parts.diagnostics);
  const revision = raw.revision;
  if (typeof revision !== "number" || !Number.isInteger(revision) || revision < 1) return refusal("SC_ANN_BAD_REVISION", "revision", "a revision is an integer at least 1");
  if (!Object.hasOwn(raw, "context") && !Object.hasOwn(raw, "context_jcs")) return malformed("context", "context is required");
  if (raw.context !== undefined && raw.context_jcs !== undefined && raw.context !== raw.context_jcs) return refusal("SC_ANN_NON_JCS_CONTEXT", "context", "the context spellings disagree");
  const context = raw.context ?? raw.context_jcs;
  if (typeof context !== "string") return refusal("SC_ANN_NON_JCS_CONTEXT", "context", "context must be a JCS canonical string");
  const scannedContext = scanJsonDuplicateKeys(context);
  if (!scannedContext.ok && scannedContext.diagnostics[0]!.code === "SC_VOCAB_DUPLICATE_KEY") return refusal("SC_ANN_DUPLICATE_KEY", "context", "context repeats a member name");
  let parsedContext: unknown;
  try { parsedContext = JSON.parse(context); } catch { return refusal("SC_ANN_NON_JCS_CONTEXT", "context", "context is not readable JSON"); }
  if (tryCanonicalBytes(parsedContext) !== context) return refusal("SC_ANN_NON_JCS_CONTEXT", "context", "context is not RFC 8785 canonical");
  if (!Object.hasOwn(raw, "axes")) return malformed("axes", "axes are required");
  const axes = parseAxes(raw.axes, v);
  if (!axes.ok) return refuse<AnnotationRecord>(...axes.diagnostics);
  return ok(deepFreeze({ format: ANNOTATION_FORMAT, subjectType: subjectType as SubjectType, subjectId: parts.value.subjectId, subjectKey: key.value, revision, contextJcs: context, axes: axes.value }));
}

/** §SC2: the object boundary — one record, validated against the vocabulary; malformed input refuses, never throws. */
export function parseAnnotation(input: unknown, v: VocabularyDoc): Result<AnnotationRecord> {
  try { return parseRecord(input, v); } catch { return malformed("annotation", "a record must be plain JSON"); }
}

/** §0/§SC2: true when the first duplicate member in valid-prefix JSON text sits in the top-level axes object. */
function duplicateInAxes(text: string): boolean {
  let i = 0;
  const ws = (): void => { while (text[i] === " " || text[i] === "\t" || text[i] === "\n" || text[i] === "\r") i += 1; };
  const str = (): string => { let out = ""; i += 1; while (i < text.length && text[i] !== "\"") { if (text[i] === "\\") { i += 1; const e = text[i]!; if (e === "u") { out += String.fromCharCode(Number.parseInt(text.slice(i + 1, i + 5), 16)); i += 4; } else out += e === "n" ? "\n" : e === "t" ? "\t" : e === "r" ? "\r" : e === "b" ? "\b" : e === "f" ? "\f" : e; } else out += text[i]!; i += 1; } i += 1; return out; };
  function val(ctx: string): boolean | null { ws(); const char = text[i]!;
    if (char === "{") return obj(ctx);
    if (char === "[") { i += 1; ws(); if (text[i] !== "]") { for (;;) { const found = val("other"); if (found !== null) return found; ws(); if (text[i] === "]") break; i += 1; } } i += 1; return null; }
    if (char === "\"") str(); else while (i < text.length && !" \t\n\r,:}]".includes(text[i]!)) i += 1; return null;
  }
  function obj(ctx: string): boolean | null { const seen = new Set<string>(); i += 1; ws(); if (text[i] === "}") { i += 1; return null; }
    for (;;) { ws(); const key = str(); if (seen.has(key)) return ctx === "axes"; seen.add(key); ws(); i += 1; const found = val(ctx === "root" && key === "axes" ? "axes" : "other"); if (found !== null) return found; ws(); if (text[i] === "}") { i += 1; return null; } i += 1; }
  }
  return val("root") === true;
}

/** §SC2: the JSON-text boundary — the §0 duplicate-key scan first (mapped here), then the parse, then the object loader. */
export function parseAnnotationText(text: string, v: VocabularyDoc): Result<AnnotationRecord> {
  try {
    const scanned = scanJsonDuplicateKeys(text);
    if (!scanned.ok) {
      const first = scanned.diagnostics[0]!;
      const code = first.code === "SC_VOCAB_DUPLICATE_KEY" ? (duplicateInAxes(text) ? "SC_ANN_DUPLICATE_AXIS" : "SC_ANN_DUPLICATE_KEY") : "SC_ANN_MALFORMED";
      return refusal<AnnotationRecord>(code, first.path, first.detail);
    }
    let parsed: unknown;
    try { parsed = JSON.parse(text); } catch { return malformed("annotation", "not readable JSON text"); }
    return parseAnnotation(parsed, v);
  } catch { return malformed("annotation", "not readable JSON text"); }
}

/** §SC2: a set of records — repeated (subjectKey, revision) pairs refuse; multiple revisions of one subject are legal. */
export function parseAnnotationSet(input: unknown, v: VocabularyDoc): Result<readonly AnnotationRecord[]> {
  try {
    const projected = toJsonValue(input);
    if (!projected.ok) return malformed("annotations", `not plain JSON (${projected.reason})`);
    if (!Array.isArray(projected.value)) return malformed("annotations", "a record set must be an array of records");
    const records: AnnotationRecord[] = [];
    const seen = new Set<string>();
    for (const [index, entry] of projected.value.entries()) {
      const parsed = parseAnnotation(entry, v);
      if (!parsed.ok) return refuse<readonly AnnotationRecord[]>(...parsed.diagnostics);
      const pair = JSON.stringify([parsed.value.subjectKey, parsed.value.revision]);
      if (seen.has(pair)) return refusal("SC_ANN_DUPLICATE_RECORD", `[${index}]`, "one record per subject revision, never a merge");
      seen.add(pair); records.push(parsed.value);
    }
    return ok(Object.freeze(records));
  } catch { return malformed("annotations", "a record set must be plain JSON"); }
}
