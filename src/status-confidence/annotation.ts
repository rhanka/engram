// Lot SC2: typed subject keys of engram.annotation/v1 — injective segment encoding (erratum E3), exact decode.
import { isRecord } from "../profile-validate.js";
import { ok, refusal, type Result } from "./diagnostics.js";
import type { AxesMap } from "./vocabulary.js";

export const ANNOTATION_FORMAT = "engram.annotation/v1" as const;
export const SUBJECT_TYPES = ["document", "diagram", "view", "entity", "relation", "occurrence"] as const;
export type SubjectType = (typeof SUBJECT_TYPES)[number];
export type OccurrenceKind = "entity" | "relation";
export interface OccurrenceRef {
  readonly parent: string;
  readonly kind: OccurrenceKind;
  readonly id: string;
}
export interface AnnotationRecord {
  readonly format: typeof ANNOTATION_FORMAT;
  readonly subjectType: SubjectType;
  readonly subjectId: string;
  readonly subjectKey: string;
  readonly revision: number;
  readonly contextJcs: string;
  readonly axes: AxesMap;
}
export type SubjectKeyParts =
  | { readonly subjectType: Exclude<SubjectType, "occurrence">; readonly subjectId: string }
  | { readonly subjectType: "occurrence"; readonly subjectId: string; readonly viewId: string; readonly kind: OccurrenceKind; readonly occurrenceId: string };

const OCCURRENCE_KINDS = new Set<string>(["entity", "relation"]);
const badKey = (path: string, detail: string): Result<never> => refusal("SC_ANN_BAD_SUBJECT_KEY", path, detail);

/** E3: `%` first, then `/` — a segment never carries a literal separator or a bare percent. */
export function encodeSubjectSegment(id: string): string {
  return id.replaceAll("%", "%25").replaceAll("/", "%2F");
}

/** E3: exact inverse of encodeSubjectSegment; any other escape refuses (null), never a guess. */
export function decodeSubjectSegment(segment: string): string | null {
  let out = "";
  for (let index = 0; index < segment.length; index += 1) {
    const char = segment[index]!;
    if (char !== "%") {
      out += char;
      continue;
    }
    const escape = segment.slice(index + 1, index + 3);
    if (escape === "25") out += "%";
    else if (escape === "2F") out += "/";
    else return null;
    index += 2;
  }
  return out;
}

/** §SC2/E3: builds a subject key through the encoding only; an occurrence parent must itself be a view key. */
export function subjectKeyOf(type: SubjectType, id: string, occ?: OccurrenceRef): Result<string> {
  try {
    if (typeof type !== "string" || !(SUBJECT_TYPES as readonly string[]).includes(type)) {
      return badKey("subject_type", "a subject type outside the closed set");
    }
    if (type !== "occurrence") {
      if (occ !== undefined) return badKey("occurrence", "only an occurrence carries an occurrence reference");
      if (typeof id !== "string" || id === "") return badKey("subject_id", "a subject id must be a non-empty string");
      return ok(`${type}/${encodeSubjectSegment(id)}`);
    }
    if (!isRecord(occ)) return badKey("occurrence", "an occurrence subject carries its parent, kind and id");
    if (typeof occ.kind !== "string" || !OCCURRENCE_KINDS.has(occ.kind)) return badKey("occurrence.kind", "an occurrence kind is entity or relation");
    const occId = typeof occ.id === "string" && occ.id !== "" ? occ.id : typeof id === "string" ? id : "";
    if (occId === "") return badKey("occurrence.id", "an occurrence id must be a non-empty string");
    if (typeof occ.id === "string" && occ.id !== "" && typeof id === "string" && id !== "" && occ.id !== id) {
      return badKey("occurrence.id", "the subject id and the occurrence id disagree");
    }
    if (typeof occ.parent !== "string") return badKey("occurrence.parent", "an occurrence parent is a subject key");
    const parent = parseSubjectKey(occ.parent);
    if (!parent.ok || parent.value.subjectType !== "view") return badKey("occurrence.parent", "an occurrence parent must itself be a view key");
    if (keyOf("view", parent.value.subjectId) !== occ.parent) return badKey("occurrence.parent", "an occurrence parent is not in canonical encoded form");
    return ok(`${occ.parent}/occurrence/${occ.kind}/${encodeSubjectSegment(occId)}`);
  } catch {
    return badKey("subject", "a subject key must be built from plain strings");
  }
}

function keyOf(type: SubjectType, id: string): string {
  const built = subjectKeyOf(type, id);
  return built.ok ? built.value : "";
}

/** §SC2/E3: decodes a key built by subjectKeyOf back to its subject type and id, segment by segment. */
export function parseSubjectKey(key: unknown): Result<SubjectKeyParts> {
  try {
    if (typeof key !== "string" || key === "") return badKey("subject_key", "a subject key must be a non-empty string");
    const parts = key.split("/");
    if (parts.length === 2) {
      const [type, segment] = parts as [string, string];
      if (type === "occurrence" || !(SUBJECT_TYPES as readonly string[]).includes(type)) return badKey("subject_key", "a subject key opens with a non-occurrence subject type");
      const subjectId = decodeSubjectSegment(segment);
      if (subjectId === null || subjectId === "") return badKey("subject_key", "a subject key id segment is not in encoded form");
      return ok(Object.freeze({ subjectType: type as Exclude<SubjectType, "occurrence">, subjectId }));
    }
    if (parts.length === 5 && parts[0] === "view" && parts[2] === "occurrence" && OCCURRENCE_KINDS.has(parts[3]!)) {
      const viewId = decodeSubjectSegment(parts[1]!);
      const occurrenceId = decodeSubjectSegment(parts[4]!);
      if (viewId === null || viewId === "" || occurrenceId === null || occurrenceId === "") return badKey("subject_key", "an occurrence key segment is not in encoded form");
      return ok(Object.freeze({ subjectType: "occurrence" as const, subjectId: occurrenceId, viewId, kind: parts[3] as OccurrenceKind, occurrenceId }));
    }
    return badKey("subject_key", "a subject key is <type>/<id> or view/<id>/occurrence/<kind>/<id>");
  } catch {
    return badKey("subject_key", "a subject key must be a plain string");
  }
}

/** Alias of parseSubjectKey: decoding is the exact reverse of the encoding subjectKeyOf builds. */
export const decodeSubjectKey = parseSubjectKey;
