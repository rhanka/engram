// C01 backend producer (GC:146): reads the committed @defaultBackend tag and its single
// direct return call, then submits the semantic default_backend fragment through P08.
// A missing annotation, pin or unique binding withholds the replacement (no fragment).
import { createHash } from "node:crypto";
import ts from "typescript";
import { normalizeStoreEdgeIdentity } from "../storage/types.js";
import type { SupportInput } from "./assertion-rows.js";
import {
  BACKEND_PREDICATE, validateBackendPin, validateBackendTemplate, type BackendTemplatePin,
} from "./edits.js";
import { snapshotFragment, type FragmentPayload, type FragmentPins, type VersionedFragment } from "./fragment-input.js";
import { utf16RangeToUtf8 } from "./spans.js";

export const backendGroundModuleUrl = import.meta.url;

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
const text = (v: unknown): v is string => typeof v === "string" && v.length > 0;
const withheld = (reason: BackendWithholdReason, detail: string): BackendGrounding => ({ status: "withheld", reason, detail });
const named = (name: ts.DeclarationName | ts.BindingName | undefined, wanted: string): boolean =>
  name !== undefined && ts.isIdentifier(name) && name.text === wanted;
/** The annotation qualifies only as a real JSDoc tag of exactly this name attached to the declaration. */
function documents(node: ts.Node): boolean {
  return ts.getJSDocTags(node).some((tag) => tag.tagName.text === "defaultBackend");
}
/** Every return the dispatcher itself owns, in source order, never inside a nested function. */
function ownReturns(fn: ts.FunctionDeclaration): ts.ReturnStatement[] {
  const owned: ts.ReturnStatement[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isReturnStatement(node)) owned.push(node);
    else if (!ts.isFunctionLike(node)) ts.forEachChild(node, visit);
  };
  if (fn.body !== undefined) visit(fn.body);
  return owned;
}
/** Provenance is data, never a compiler file name: the module is always parsed under this fixed virtual path. */
const VIRTUAL_SOURCE = "/engram/corpus/permitted-source.ts";
/** One in-memory program for the single permitted module, so the checker binds its exact nodes. */
function programFor(text: string): { checker: ts.TypeChecker; source: ts.SourceFile } | null {
  const options: ts.CompilerOptions = { strict: true, noLib: true, target: ts.ScriptTarget.Latest, types: [] };
  const host = ts.createCompilerHost(options);
  const getSourceFile = host.getSourceFile.bind(host);
  host.getSourceFile = (name, languageVersion, onError, create) =>
    name === VIRTUAL_SOURCE ? ts.createSourceFile(name, text, languageVersion, true, ts.ScriptKind.TS) : getSourceFile(name, languageVersion, onError, create);
  host.fileExists = (name) => name === VIRTUAL_SOURCE;
  host.readFile = (name) => (name === VIRTUAL_SOURCE ? text : undefined);
  host.getCurrentDirectory = () => "";
  host.getDefaultLibFileName = () => "";
  const program = ts.createProgram([VIRTUAL_SOURCE], options, host);
  const source = program.getSourceFiles().find((file) => file.fileName === VIRTUAL_SOURCE);
  return source === undefined ? null : { checker: program.getTypeChecker(), source };
}
/** A private copy of the permitted bytes: a detached, shared or aliased view cannot change inside the guarded boundary. */
function ownBytes(sourceBytes: unknown): Buffer | null {
  if (typeof sourceBytes === "string") return Buffer.from(sourceBytes, "utf8");
  if (!ArrayBuffer.isView(sourceBytes)) return null;
  try { return Buffer.from(sourceBytes.buffer.slice(sourceBytes.byteOffset, sourceBytes.byteOffset + sourceBytes.byteLength)); }
  catch { return null; }
}
/** The checker binds the callee token itself: destructured parameters, hoisted vars and block scopes included. */
function resolution(checker: ts.TypeChecker, call: ts.Identifier): BackendWithholdReason | null {
  const declarations = checker.getSymbolAtLocation(call)?.getDeclarations() ?? [];
  if (declarations.length === 0) return "unresolved-binding";
  if (declarations.length > 1) return "ambiguous-binding";
  const declaration = declarations[0]!;
  return ts.isFunctionDeclaration(declaration) && ts.isSourceFile(declaration.parent) && named(declaration.name, call.text)
    ? null : "unresolved-binding";
}
function resolvePin(pin: unknown, template: unknown): BackendTemplatePin | null {
  try {
    if (pin !== undefined) return validateBackendPin(pin);
    if (template !== undefined) return validateBackendTemplate(template);
    return null;
  } catch { return null; }
}
export function groundBackend(input: BackendGroundingInput): BackendGrounding {
  const { sourceBytes, sourceRef, fragmentId, bindings, template, pin, pins } = (input ?? {}) as BackendGroundingInput;
  const resolvedPin = resolvePin(pin, template);
  if (resolvedPin === null) return withheld("missing-pin", "no valid engram/engram.corpus-backend@1.0.0 pin was supplied");
  const bytes = ownBytes(sourceBytes);
  if (bytes === null) return withheld("invalid-source", "permitted source bytes are not a Buffer or a well-formed string");
  try {
    let sourceText: string;
    try { sourceText = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes); }
    catch { return withheld("invalid-source", "permitted source bytes are not valid UTF-8"); }
    const parsed = programFor(sourceText);
    if (parsed === null) return withheld("invalid-source", "permitted source bytes do not parse as one TypeScript module");
    const { checker, source } = parsed;
    const annotated = source.statements.filter((statement): statement is ts.FunctionDeclaration =>
      ts.isFunctionDeclaration(statement) && statement.name !== undefined && documents(statement));
    if (annotated.length === 0) return withheld("missing-annotation", "no @defaultBackend annotated function");
    if (annotated.length > 1) return withheld("ambiguous-binding", "more than one @defaultBackend annotated function");
    const dispatcher = annotated[0]!, subject = (dispatcher.name as ts.Identifier).text, returns = ownReturns(dispatcher);
    const calls: ts.Identifier[] = [];
    for (const statement of returns) {
      const expression = statement.expression;
      if (expression === undefined || !ts.isCallExpression(expression) || expression.arguments.length !== 0 || !ts.isIdentifier(expression.expression))
        return withheld("ambiguous-return", `${subject} must return one direct backend call on every owned return`);
      calls.push(expression.expression);
    }
    if (calls.length === 0) return withheld("ambiguous-return", `${subject} must have a direct return call`);
    for (const owned of calls) {
      const unresolved = resolution(checker, owned);
      if (unresolved !== null) return withheld(unresolved, `${owned.text} does not resolve to one module-scope function declaration`);
    }
    if (new Set(calls.map((owned) => owned.text)).size > 1)
      return withheld("ambiguous-return", `${subject} returns more than one distinct backend`);
    const call = calls[0]!, callee = call.text;
    const subjectId = Object.hasOwn(bindings, subject) ? bindings[subject] : undefined;
    const calleeId = Object.hasOwn(bindings, callee) ? bindings[callee] : undefined;
    if (!text(subjectId) || !text(calleeId)) return withheld("unresolved-binding", "subject or callee has no scoped entity binding");
    let range: { startUtf8: number; endUtf8: number };
    try { range = utf16RangeToUtf8(bytes, call.getStart(source), call.getStart(source) + callee.length); }
    catch { return withheld("invalid-source", "callee token range does not map onto the permitted bytes"); }
    const slice = bytes.subarray(range.startUtf8, range.endUtf8);
    if (slice.toString("utf8") !== callee) return withheld("ambiguous-return", "callee token slice differs from the direct return");
    const occurrence = `${BACKEND_PREDICATE}@${range.startUtf8}-${range.endUtf8}`;
    const support: SupportInput = {
      fragment_id: fragmentId, source_ref: sourceRef, occurrence, predicate: BACKEND_PREDICATE,
      subject_id: subjectId, object: { kind: "entity", id: calleeId },
      evidence: [{ source_ref: sourceRef, role: "callee", start: range.startUtf8, end: range.endUtf8 }],
      basis_label: "EXTRACTED", raw_score: null, score_origin: "unknown", review_status: "unreviewed",
    };
    const line = sourceText.slice(0, call.getStart(source)).split("\n").length;
    const payload: FragmentPayload = {
      nodes: [
        { id: subjectId, label: subject, source_file: sourceRef, file_type: "code" },
        { id: calleeId, label: callee, source_file: sourceRef, file_type: "code" },
      ],
      edges: [{
        ...normalizeStoreEdgeIdentity(subjectId, calleeId, BACKEND_PREDICATE), confidence: "EXTRACTED",
        source_file: sourceRef, source_location: `L${line}`, weight: 1,
      }],
      extensions: {
        backend_binding: {
          predicate: BACKEND_PREDICATE, subject, callee, occurrence,
          templateId: resolvedPin.templateId, templateVersion: resolvedPin.templateVersion, templateDigestSha256: resolvedPin.templateDigestSha256,
        },
      },
    };
    const fragment = snapshotFragment({
      fragment_id: fragmentId, origin: sourceRef, mode: "semantic", sourceBytes: bytes,
      extraction: payload, diagnostics: [],
      coveredRanges: [{ sourceRef, startUtf8: range.startUtf8, endUtf8: range.endUtf8 }],
      pins,
    });
    return {
      status: "grounded", subject, callee, subjectId, calleeId, occurrence,
      startUtf8: range.startUtf8, endUtf8: range.endUtf8, sliceSha256: sha256(slice),
      support, fragment, pin: resolvedPin,
    };
  } catch { return withheld("invalid-source", "the permitted source did not ground to an admissible fragment"); }
}
