// engram.codec-request/0.1 — the runtime validator (G-EN-A, r3 §3).
// It walks the same field tables the published schema declares, refuses an
// unknown field at every level, and names absent required inputs. It is pure:
// the same value gives byte-equal diagnostics, in code-point order.
import type { CodecDiagnostic, CodecRequest, Refused } from "./port.js";
import { compareCodePoints, sortDiagnostics } from "./order.js";
import { DIAGRAM_FIELDS, DIAGRAM_REQUIRED, RANK_FIELDS, REQUEST_FIELDS, REQUEST_REQUIRED } from "./request-schema.js";

export type RequestValidation =
  | { readonly status: "ok"; readonly request: CodecRequest }
  | Refused;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function invalid(path: string, message: string): CodecDiagnostic {
  return { kind: "refused", code: "codec-input-invalid", message, path };
}

function missing(path: string, message: string): CodecDiagnostic {
  return { kind: "refused", code: "codec-input-missing", message, path };
}

function refuse(diagnostics: readonly CodecDiagnostic[]): Refused {
  return { status: "refused", diagnostics: sortDiagnostics(diagnostics) };
}

function join(base: string, key: string): string {
  return base === "" ? key : `${base}.${key}`;
}

function unknownFields(
  value: Record<string, unknown>,
  fields: readonly string[],
  base: string,
  diagnostics: CodecDiagnostic[],
): void {
  for (const key of Object.keys(value)) {
    if (!fields.includes(key)) diagnostics.push(invalid(join(base, key), `unknown field: ${key}`));
  }
}

function readRank(value: unknown, path: string, diagnostics: CodecDiagnostic[]): void {
  if (!isRecord(value)) {
    diagnostics.push(invalid(path, "a rank is an object"));
    return;
  }
  unknownFields(value, RANK_FIELDS, path, diagnostics);
  if (typeof value.recordRef !== "string" || value.recordRef.length === 0) {
    diagnostics.push(invalid(`${path}.recordRef`, "recordRef is a non-empty string"));
  }
  const live = value.live;
  let liveOk = false;
  if (!Array.isArray(live)) {
    diagnostics.push(invalid(`${path}.live`, "live is an array of ranks"));
  } else {
    liveOk = live.every((rank) => Number.isInteger(rank) && rank >= 0);
    for (let index = 1; index < live.length; index += 1) {
      if (!(live[index]! > live[index - 1]!)) liveOk = false;
    }
    if (!liveOk) diagnostics.push(invalid(`${path}.live`, "live ranks are distinct integers from 0, ascending"));
  }
  const highWater = value.highWater;
  const highWaterOk = Number.isInteger(highWater) && (highWater as number) >= -1;
  if (!highWaterOk) {
    diagnostics.push(invalid(`${path}.highWater`, "highWater is an integer from -1"));
  }
  if (liveOk && highWaterOk) {
    const ranks = live as number[];
    const highest = ranks.length === 0 ? -1 : Math.max(...ranks);
    if (highest > (highWater as number)) {
      diagnostics.push(invalid(`${path}.highWater`, "highWater covers every live rank"));
    }
    if (ranks.length === 1 && ranks[0] === 0 && highWater === 0) {
      diagnostics.push(invalid(`${path}.live`, "the default rank entry is omitted"));
    }
  }
}

function readDiagram(value: unknown, path: string, diagnostics: CodecDiagnostic[]): void {
  if (!isRecord(value)) {
    diagnostics.push(invalid(path, "a diagram input is an object"));
    return;
  }
  unknownFields(value, DIAGRAM_FIELDS, path, diagnostics);
  for (const field of DIAGRAM_REQUIRED) {
    if (!Object.hasOwn(value, field) || value[field] === undefined) {
      diagnostics.push(missing(`${path}.${field}`, `${field} is required`));
      continue;
    }
    if (field === "frame" && (typeof value.frame !== "string" || value.frame.length === 0)) {
      diagnostics.push(invalid(`${path}.frame`, "frame is a non-empty string"));
    }
    if (field === "ranks") {
      if (!Array.isArray(value.ranks)) {
        diagnostics.push(invalid(`${path}.ranks`, "ranks is an array"));
        continue;
      }
      value.ranks.forEach((rank, index) => readRank(rank, `${path}.ranks[${index}]`, diagnostics));
      let previous: string | undefined;
      for (const [index, rank] of value.ranks.entries()) {
        if (!isRecord(rank) || typeof rank.recordRef !== "string") continue;
        if (previous !== undefined && compareCodePoints(rank.recordRef, previous) <= 0) {
          diagnostics.push(invalid(`${path}.ranks[${index}].recordRef`, "ranks are ordered by recordRef"));
        }
        previous = rank.recordRef;
      }
    }
  }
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
  if (Object.hasOwn(value, "codec") && value.codec !== undefined) {
    if (typeof value.codec !== "string" || value.codec.trim().length === 0) {
      diagnostics.push(invalid("codec", "codec is a non-empty string"));
    }
  }
  if (Object.hasOwn(value, "strict") && typeof value.strict !== "boolean") {
    diagnostics.push(invalid("strict", "strict is a boolean"));
  }
  if (Object.hasOwn(value, "diagrams") && value.diagrams !== undefined) {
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
