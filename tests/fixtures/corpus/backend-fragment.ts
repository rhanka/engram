// C01 fixture producer (GC:146): reads the committed @defaultBackend tag and its single
// direct return call, then submits the semantic default_backend fragment through P08.
// A missing annotation, pin or unique binding withholds the replacement (no fragment).
import { createHash } from "node:crypto";
import ts from "typescript";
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
const TAG = /@defaultBackend(?![\w$])/;
const named = (name: ts.DeclarationName | ts.BindingName | undefined, wanted: string): boolean =>
  name !== undefined && ts.isIdentifier(name) && name.text === wanted;
/** The annotation is attached when it is the last leading comment and a doc comment: a comment cannot cross a declaration. */
function documents(sf: ts.SourceFile, node: ts.Node): boolean {
  const ranges = ts.getLeadingCommentRanges(sf.text, node.getFullStart()) ?? [];
  const last = ranges[ranges.length - 1];
  return last !== undefined && sf.text.startsWith("/**", last.pos) && TAG.test(sf.text.slice(last.pos, last.end));
}
/** The dispatcher's own returns: direct statements of its body, never a nested block or function. */
function ownReturns(fn: ts.FunctionDeclaration): ts.ReturnStatement[] {
  return fn.body === undefined ? [] : fn.body.statements.filter(ts.isReturnStatement);
}
/** The callee must name one module-scope declaration that no nearer binding shadows. */
function resolution(sf: ts.SourceFile, fn: ts.FunctionDeclaration, callee: string): BackendWithholdReason | null {
  const local = fn.parameters.some((p) => named(p.name, callee)) || (fn.body?.statements ?? []).some((statement) =>
    (ts.isFunctionDeclaration(statement) && named(statement.name, callee)) ||
    (ts.isVariableStatement(statement) && statement.declarationList.declarations.some((d) => named(d.name, callee))));
  if (local) return "unresolved-binding";
  const moduleScope = sf.statements.filter((statement) => ts.isFunctionDeclaration(statement) && named(statement.name, callee));
  return moduleScope.length === 1 ? null : moduleScope.length === 0 ? "unresolved-binding" : "ambiguous-binding";
}
function resolvePin(input: BackendGroundingInput): BackendTemplatePin | null {
  try {
    if (input.pin !== undefined) return validateBackendPin(input.pin);
    if (input.template !== undefined) return validateBackendTemplate(input.template);
    return null;
  } catch { return null; }
}
export function groundBackend(input: BackendGroundingInput): BackendGrounding {
  const pin = resolvePin(input);
  if (pin === null) return withheld("missing-pin", "no valid engram/engram.corpus-backend@1.0.0 pin was supplied");
  const bytes = Buffer.isBuffer(input.sourceBytes) ? input.sourceBytes : Buffer.from(input.sourceBytes, "utf8");
  let text: string;
  try { text = new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
  catch { return withheld("invalid-source", "permitted source bytes are not valid UTF-8"); }
  const source = ts.createSourceFile(input.sourceRef, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const annotated = source.statements.filter((statement): statement is ts.FunctionDeclaration =>
    ts.isFunctionDeclaration(statement) && statement.name !== undefined && documents(source, statement));
  if (annotated.length === 0) return withheld("missing-annotation", "no @defaultBackend annotated function");
  if (annotated.length > 1) return withheld("ambiguous-binding", "more than one @defaultBackend annotated function");
  const dispatcher = annotated[0]!, subject = (dispatcher.name as ts.Identifier).text, returns = ownReturns(dispatcher);
  const expression = returns.length === 1 ? returns[0]!.expression : undefined;
  const call = expression !== undefined && ts.isCallExpression(expression) && expression.arguments.length === 0 &&
    ts.isIdentifier(expression.expression) ? expression.expression : null;
  if (call === null) return withheld("ambiguous-return", `${subject} must have exactly one direct return call`);
  const callee = call.text, unresolved = resolution(source, dispatcher, callee);
  if (unresolved !== null) return withheld(unresolved, `${callee} does not resolve to one module-scope function declaration`);
  const subjectId = input.bindings[subject], calleeId = input.bindings[callee];
  if (!subjectId || !calleeId) return withheld("unresolved-binding", "subject or callee has no scoped entity binding");
  let range: { startUtf8: number; endUtf8: number };
  try { range = utf16RangeToUtf8(bytes, call.getStart(source), call.getStart(source) + callee.length); }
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
  const line = text.slice(0, call.getStart(source)).split("\n").length;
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
