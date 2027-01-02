// D1 — the typed refusal surface of the BPMN XML reader (semver note r2 §6 row D1): every failure is a
// returned value, so a caller that hands a throwing callback still receives a closed refusal.
import type { BpmnDescriptor } from "./descriptor.js";
import type { BpmnTreeRuleCode } from "./tree-types.js";
import type { BpmnProfileIdentity } from "./pins-constants.js";

export type BpmnXmlRefusalCode = "malformed-xml" | "external-entity" | "malformed-element" | "duplicate-slot"
  | "descriptor-mismatch" | "descriptor-digest-mismatch" | "unsupported-namespace" | "unsupported-element"
  | "reference-type-mismatch" | "invalid-tree" | "internal-error";
/** `completeDefaults` (X1, opt-in): fill every omitted attribute that the pinned descriptor declares with a default. */
export interface BpmnXmlReadOptions {
  readonly profileId?: BpmnProfileIdentity;
  readonly descriptor?: BpmnDescriptor;
  readonly descriptorBytes?: string;
  readonly sha256Hex?: (text: string) => string;
  readonly completeDefaults?: boolean;
}
export type BpmnXmlReadResult = { readonly ok: true; readonly tree: Record<string, unknown> }
  | { readonly ok: false; readonly code: BpmnXmlRefusalCode; readonly path: string; readonly message: string; readonly rule?: BpmnTreeRuleCode };
/** Thrown to unwind to the single refusal return; readBpmnXml never lets it escape. */
export class Refusal { constructor(readonly result: BpmnXmlReadResult) {} }
export function stop(code: BpmnXmlRefusalCode, path: string, message: string): never { throw new Refusal({ ok: false, code, path, message }); }
/** X1: where and why a BPMN read refused; the closed reason stays beside it. */
export interface BpmnRefusalDetail { readonly path?: string; readonly message?: string; readonly rule?: string }
/** Sets only the supplied detail keys, so a refusal without a finding keeps `message` as its code and owns no `path`/`rule`. */
export function assignRefusalDetail(target: Error, { path, message, rule }: BpmnRefusalDetail): void {
  const self = target as { path?: string; message: string; rule?: string };
  if (path !== undefined) self.path = path; if (message !== undefined) self.message = message; if (rule !== undefined) self.rule = rule;
}
