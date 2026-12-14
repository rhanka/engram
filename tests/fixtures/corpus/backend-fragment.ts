// C01 fixture producer (GC:146): reads the committed @defaultBackend tag and its single
// direct return call, then submits the semantic default_backend fragment through P08.
// A missing annotation, pin or unique binding withholds the replacement (no fragment).
import { createHash } from "node:crypto";
import type { SupportInput } from "../../../src/corpus/assertion-rows.js";
import {
  BACKEND_PREDICATE, validateBackendPin, validateBackendTemplate, type BackendTemplatePin,
} from "../../../src/corpus/edits.js";
import { snapshotFragment, type FragmentPayload, type FragmentPins, type VersionedFragment } from "../../../src/corpus/fragment-input.js";
import { utf16RangeToUtf8 } from "../../../src/corpus/spans.js";

export type BackendWithholdReason =
  | "missing-pin" | "missing-annotation" | "ambiguous-return" | "unresolved-binding" | "ambiguous-binding" | "invalid-source";
export type BackendGrounding =
  | {
      status: "grounded"; subject: string; callee: string; subjectId: string; calleeId: string;
      occurrence: string; startUtf8: number; endUtf8: number; sliceSha256: string;
      support: SupportInput; fragment: VersionedFragment; pin: BackendTemplatePin;
    }
  | { status: "withheld"; reason: BackendWithholdReason; detail: string };
export interface BackendGroundingInput {
  sourceBytes: Buffer | string; sourceRef: string; fragmentId: string;
  bindings: Readonly<Record<string, string>>; template?: unknown; pin?: unknown; pins: FragmentPins;
}
const sha256 = (data: Buffer | string): string => `sha256:${createHash("sha256").update(data).digest("hex")}`;
const withheld = (reason: BackendWithholdReason, detail: string): BackendGrounding => ({ status: "withheld", reason, detail });
const ident = /[A-Za-z_$][\w$]*/;
const escape = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function resolvePin(input: BackendGroundingInput): BackendTemplatePin | null {
  try {
    if (input.pin !== undefined) return validateBackendPin(input.pin);
    if (input.template !== undefined) return validateBackendTemplate(input.template);
    return null;
  } catch { return null; }
}
function bodySpan(text: string, from: number): [number, number] | null {
  const open = text.indexOf("{", from);
  if (open < 0) return null;
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === "{") depth++;
    else if (text[i] === "}" && --depth === 0) return [open + 1, i];
  }
  return null;
}
export function groundBackend(input: BackendGroundingInput): BackendGrounding {
  const pin = resolvePin(input);
  if (pin === null) return withheld("missing-pin", "no valid engram/engram.corpus-backend@1.0.0 pin was supplied");
  const bytes = Buffer.isBuffer(input.sourceBytes) ? input.sourceBytes : Buffer.from(input.sourceBytes, "utf8");
  let text: string;
  try { text = new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
  catch { return withheld("invalid-source", "permitted source bytes are not valid UTF-8"); }
  const annotated = [...text.matchAll(new RegExp(
    `/\\*\\*[\\s\\S]*?@defaultBackend[\\s\\S]*?\\*/\\s*(?:export\\s+)?(?:async\\s+)?function\\s+(${ident.source})\\s*\\(`, "g"))];
  if (annotated.length === 0) return withheld("missing-annotation", "no @defaultBackend annotated function");
  if (annotated.length > 1) return withheld("ambiguous-binding", "more than one @defaultBackend annotated function");
  const subject = annotated[0]![1] as string;
  const span = bodySpan(text, (annotated[0]!.index as number) + annotated[0]![0].length);
  if (span === null) return withheld("ambiguous-return", `${subject} has no readable body`);
  const body = text.slice(span[0], span[1]);
  const returns = [...body.matchAll(/\breturn\b([^;]*);/g)];
  const direct = returns.length === 1 ? /^\s*([A-Za-z_$][\w$]*)\s*\(\s*\)\s*$/.exec(returns[0]![1] as string) : null;
  if (direct === null) return withheld("ambiguous-return", `${subject} must have exactly one direct return call`);
  const callee = direct[1] as string;
  const calleeUtf16 = span[0] + (returns[0]!.index as number) + (returns[0]![0].indexOf(callee, 6));
  const declarations = [...text.matchAll(new RegExp(`\\bfunction\\s+${escape(callee)}\\s*\\(`, "g"))];
  if (declarations.length === 0) return withheld("unresolved-binding", `${callee} has no function declaration in the permitted source`);
  if (declarations.length > 1) return withheld("ambiguous-binding", `${callee} has ${declarations.length} function declarations`);
  const subjectId = input.bindings[subject], calleeId = input.bindings[callee];
  if (!subjectId || !calleeId) return withheld("unresolved-binding", "subject or callee has no scoped entity binding");
  let range: { startUtf8: number; endUtf8: number };
  try { range = utf16RangeToUtf8(bytes, calleeUtf16, calleeUtf16 + callee.length); }
  catch { return withheld("invalid-source", "callee token range does not map onto the permitted bytes"); }
  const slice = bytes.subarray(range.startUtf8, range.endUtf8);
  if (slice.toString("utf8") !== callee) return withheld("ambiguous-return", "callee token slice differs from the direct return");
  const occurrence = `${BACKEND_PREDICATE}@${range.startUtf8}-${range.endUtf8}`;
  const support: SupportInput = {
    fragment_id: input.fragmentId, source_ref: input.sourceRef, occurrence, predicate: BACKEND_PREDICATE,
    subject_id: subjectId, object: { kind: "entity", id: calleeId },
    evidence: [{ source_ref: input.sourceRef, role: "callee", start: range.startUtf8, end: range.endUtf8 }],
    basis_label: "EXTRACTED", raw_score: null, score_origin: "unknown", review_status: "unreviewed",
  };
  const line = text.slice(0, calleeUtf16).split("\n").length;
  const payload: FragmentPayload = {
    nodes: [
      { id: subjectId, label: subject, source_file: input.sourceRef, file_type: "code" },
      { id: calleeId, label: callee, source_file: input.sourceRef, file_type: "code" },
    ],
    edges: [{
      source: subjectId, target: calleeId, relation: BACKEND_PREDICATE, confidence: "EXTRACTED",
      source_file: input.sourceRef, source_location: `L${line}`, weight: 1,
    }],
    extensions: {
      backend_binding: {
        predicate: BACKEND_PREDICATE, subject, callee, occurrence,
        templateId: pin.templateId, templateVersion: pin.templateVersion, templateDigestSha256: pin.templateDigestSha256,
      },
    },
  };
  const fragment = snapshotFragment({
    fragment_id: input.fragmentId, origin: input.sourceRef, mode: "semantic", sourceBytes: bytes,
    extraction: payload, diagnostics: [],
    coveredRanges: [{ sourceRef: input.sourceRef, startUtf8: range.startUtf8, endUtf8: range.endUtf8 }],
    pins: input.pins,
  });
  return {
    status: "grounded", subject, callee, subjectId, calleeId, occurrence,
    startUtf8: range.startUtf8, endUtf8: range.endUtf8, sliceSha256: sha256(slice),
    support, fragment, pin,
  };
}
