// engram.diagram-observation/0.1.0 — the document an extract returns (P5).
// Design: r1 §"Extract" (per container: per object its carrier, the refs found,
// text, box, parent and glued ends), r5 §2.4 and §2.6 (a foreign id is stable
// and unique; a tag repeats the id the object was written on, so a copy is the
// object whose id differs from its tag's). The reader is closed and total: a
// field it does not name is refused and no read throws.
import { tryCanonicalBytes } from "../ontology-guardian/canonical.js";
import type { CodecDiagnostic, Refused } from "./port.js";
import type { Placement } from "./port-change.js";
import { invalid, isRecord, refuse, unknownFields } from "./check-internal.js";
import { isValidPlacement } from "./carrier-types.js";

export const OBSERVATION_FORMAT = "engram.diagram-observation/0.1.0" as const;

export const OBSERVATION_FIELDS = Object.freeze([
  "codec", "format", "frame", "objects", "sectionId", "viewId",
] as const);
export const OBSERVED_OBJECT_FIELDS = Object.freeze([
  "ends", "foreignId", "parent", "placement", "ref", "style", "tag", "text",
] as const);
export const OBSERVED_END_FIELDS = Object.freeze(["foreignId", "role"] as const);

export interface ObservedEnd {
  readonly role: string;
  /** The foreign id the end is glued to; null when the end is unglued. */
  readonly foreignId: string | null;
}

export interface ObservedObject {
  /** The tool's own id: stable for the incarnation, file-local (r5 §2.4). */
  readonly foreignId: string;
  /** The id the object's tag repeats: a copy differs from its tag (r5 §2.6). */
  readonly tag?: string;
  /** The record ref found on the object; absent when it names none. */
  readonly ref?: string;
  readonly text?: string;
  readonly placement?: Placement;
  /** The foreign id of the parent object; null when the tool shows no parent. */
  readonly parent?: string | null;
  /** The ends this connector shows glued, one entry per role it reports. */
  readonly ends?: readonly ObservedEnd[];
  /** A style token, where the codec reports one. */
  readonly style?: string;
}

export interface Observation {
  readonly format: typeof OBSERVATION_FORMAT;
  readonly codec: string;
  readonly sectionId: string;
  readonly viewId: string;
  readonly frame: string;
  readonly objects: readonly ObservedObject[];
}

export type ObservationRead = { readonly status: "ok"; readonly observation: Observation } | Refused;

function nonBlank(value: unknown, path: string, diagnostics: CodecDiagnostic[]): value is string {
  if (typeof value !== "string" || value.trim().length === 0) {
    diagnostics.push(invalid(path, `${path} is a non-empty string`));
    return false;
  }
  return true;
}

function readEnds(value: unknown, path: string, diagnostics: CodecDiagnostic[]): readonly ObservedEnd[] {
  if (!Array.isArray(value)) {
    diagnostics.push(invalid(path, `${path} is an array of ends`));
    return [];
  }
  const ends: ObservedEnd[] = [];
  const roles = new Set<string>();
  value.forEach((candidate, index) => {
    const at = `${path}[${index}]`;
    if (!isRecord(candidate)) {
      diagnostics.push(invalid(at, "an end is an object"));
      return;
    }
    unknownFields(candidate, OBSERVED_END_FIELDS, at, diagnostics);
    if (!nonBlank(candidate.role, `${at}.role`, diagnostics)) return;
    if (roles.has(candidate.role)) {
      diagnostics.push(invalid(`${at}.role`, `the end role ${candidate.role} is reported once`));
      return;
    }
    roles.add(candidate.role);
    if (candidate.foreignId !== null && !nonBlank(candidate.foreignId, `${at}.foreignId`, diagnostics)) return;
    ends.push(Object.freeze({ role: candidate.role, foreignId: (candidate.foreignId as string | null) ?? null }));
  });
  return Object.freeze(ends);
}

function readObject(value: unknown, path: string, diagnostics: CodecDiagnostic[]): ObservedObject | undefined {
  if (!isRecord(value)) {
    diagnostics.push(invalid(path, "an observed object is an object"));
    return undefined;
  }
  unknownFields(value, OBSERVED_OBJECT_FIELDS, path, diagnostics);
  if (!nonBlank(value.foreignId, `${path}.foreignId`, diagnostics)) return undefined;
  const before = diagnostics.length;
  for (const field of ["tag", "ref", "style"] as const) {
    if (value[field] !== undefined) nonBlank(value[field], `${path}.${field}`, diagnostics);
  }
  if (value.text !== undefined && typeof value.text !== "string") {
    diagnostics.push(invalid(`${path}.text`, "text is a string"));
  }
  if (value.placement !== undefined && (!isValidPlacement(value.placement) || tryCanonicalBytes(value.placement) === null)) {
    diagnostics.push(invalid(`${path}.placement`, "a placement is a canonical JSON box or list of waypoints"));
  }
  if (value.parent !== undefined && value.parent !== null && typeof value.parent !== "string") {
    diagnostics.push(invalid(`${path}.parent`, "parent is a foreign id or null"));
  }
  const ends = value.ends === undefined ? undefined : readEnds(value.ends, `${path}.ends`, diagnostics);
  if (diagnostics.length > before) return undefined;
  return Object.freeze({
    foreignId: value.foreignId,
    ...(value.tag === undefined ? {} : { tag: value.tag as string }),
    ...(value.ref === undefined ? {} : { ref: value.ref as string }),
    ...(value.text === undefined ? {} : { text: value.text as string }),
    ...(value.placement === undefined ? {} : { placement: value.placement as Placement }),
    ...(value.parent === undefined ? {} : { parent: value.parent as string | null }),
    ...(ends === undefined ? {} : { ends }),
    ...(value.style === undefined ? {} : { style: value.style as string }),
  });
}

/** Reads one extract: the objects of a container, in the order the file gave. */
export function readObservation(value: unknown): ObservationRead {
  if (!isRecord(value)) return refuse([invalid("", "an observation is an object")]);
  const diagnostics: CodecDiagnostic[] = [];
  unknownFields(value, OBSERVATION_FIELDS, "", diagnostics);
  if (value.format !== OBSERVATION_FORMAT) {
    diagnostics.push(invalid("format", `format must be ${OBSERVATION_FORMAT}`));
  }
  for (const field of ["codec", "sectionId", "viewId", "frame"] as const) {
    nonBlank(value[field], field, diagnostics);
  }
  const objects: ObservedObject[] = [];
  if (!Array.isArray(value.objects)) {
    diagnostics.push(invalid("objects", "objects is an array"));
  } else {
    value.objects.forEach((candidate, index) => {
      const object = readObject(candidate, `objects[${index}]`, diagnostics);
      if (object) objects.push(object);
    });
  }
  if (diagnostics.length > 0) return refuse(diagnostics);
  return {
    status: "ok",
    observation: Object.freeze({
      format: OBSERVATION_FORMAT,
      codec: value.codec as string,
      sectionId: value.sectionId as string,
      viewId: value.viewId as string,
      frame: value.frame as string,
      objects: Object.freeze(objects),
    }),
  };
}
