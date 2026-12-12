// engram.codec-request/0.1 — the runtime validator (G-EN-A, r3 §3).
// It walks the same field tables the published schema declares, refuses an
// unknown field at every level, and names absent required inputs. The rank rules
// JSON Schema cannot state live in `request-rank`, which applies exactly the
// schema's `x-engram-rules` list. It is pure: the same value gives byte-equal
// diagnostics, in code-point order.
import type { CodecDiagnostic, CodecRequest, Refused } from "./port.js";
import { DIAGRAM_FIELDS, DIAGRAM_REQUIRED, REQUEST_FIELDS, REQUEST_REQUIRED } from "./request-schema.js";
import { invalid, isRecord, missing, refuse, unknownFields } from "./check-internal.js";
import { readRanks } from "./request-rank.js";
import { readState } from "./request-state.js";

export type RequestValidation =
  | { readonly status: "ok"; readonly request: CodecRequest }
  | Refused;

function readDiagram(value: unknown, path: string, diagnostics: CodecDiagnostic[]): void {
  if (!isRecord(value)) {
    diagnostics.push(invalid(path, "a diagram input is an object"));
    return;
  }
  unknownFields(value, DIAGRAM_FIELDS, path, diagnostics);
  for (const field of DIAGRAM_REQUIRED) {
    if (!Object.hasOwn(value, field) || value[field] === undefined) {
      diagnostics.push(missing(`${path}.${field}`, `${field} is required`));
    }
  }
  if (value.frame !== undefined && (typeof value.frame !== "string" || value.frame.length === 0)) {
    diagnostics.push(invalid(`${path}.frame`, "frame is a non-empty string"));
  }
  if (value.ranks !== undefined) readRanks(value.ranks, `${path}.ranks`, diagnostics);
}

export function validateCodecRequest(value: unknown): RequestValidation {
  if (!isRecord(value)) return refuse([invalid("", "a codec request is an object")]);
  const diagnostics: CodecDiagnostic[] = [];
  unknownFields(value, REQUEST_FIELDS, "", diagnostics);
  for (const field of REQUEST_REQUIRED) {
    if (!Object.hasOwn(value, field) || value[field] === undefined) {
      diagnostics.push(missing(field, `${field} is required`));
    }
  }
  if (value.codec !== undefined && (typeof value.codec !== "string" || value.codec.trim().length === 0)) {
    diagnostics.push(invalid("codec", "codec is a non-empty string"));
  }
  // A field the request carries is a field the schema checks: an explicit
  // `undefined` is not absent, so the schema refuses it and so does this walk.
  if (Object.hasOwn(value, "strict") && typeof value.strict !== "boolean") {
    diagnostics.push(invalid("strict", "strict is a boolean"));
  }
  if (Object.hasOwn(value, "state")) readState(value.state, diagnostics);
  if (value.diagrams !== undefined) {
    if (!isRecord(value.diagrams)) {
      diagnostics.push(invalid("diagrams", "diagrams is a record of sections"));
    } else if (Object.keys(value.diagrams).length === 0) {
      diagnostics.push(missing("diagrams", "at least one section is required"));
    } else {
      for (const [sectionId, diagram] of Object.entries(value.diagrams)) {
        readDiagram(diagram, `diagrams.${sectionId}`, diagnostics);
      }
    }
  }
  if (diagnostics.length > 0) return refuse(diagnostics);
  return { status: "ok", request: value as unknown as CodecRequest };
}
