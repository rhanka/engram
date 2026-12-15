// engram.sparx-bridge/0.1 — tagged-value policy resolution (helper for sparx-ext.ts).
// Tagged values are mapped, kept as typed properties, or refused by name in strict mode.
import { deepFreeze, isRecord, join } from "./check-internal.js";
import { compareCodePoints } from "./order.js";
import type { CodecDiagnosticCode } from "./codes.js";

export const CODEC_EXTENSION_TAMPER = "codec-extension-tamper" as const;
export type SparxExtCode = CodecDiagnosticCode | typeof CODEC_EXTENSION_TAMPER;
export interface SparxExtDiagnostic { readonly kind: "refused"; readonly code: SparxExtCode; readonly path: string; readonly message: string }
export type SparxExtRefused = { readonly status: "refused"; readonly diagnostics: readonly SparxExtDiagnostic[] };
export interface TaggedValue { readonly name: string; readonly value: string; readonly type?: string }
export interface TypedProperty { readonly name: string; readonly type: string; readonly value: string }
export interface TaggedValuePolicy { readonly mapped: Readonly<Record<string, string>>; readonly typed?: Readonly<Record<string, string>>; readonly strict?: boolean }

const TAG_FIELDS = ["name", "type", "value"] as const;
const POLICY_FIELDS = ["mapped", "strict", "typed"] as const;

export const extDiag = (code: SparxExtCode, path: string, message: string): SparxExtDiagnostic => ({ kind: "refused", code, path, message });
export const refuseExt = (out: readonly SparxExtDiagnostic[]): SparxExtRefused =>
  deepFreeze({ status: "refused" as const, diagnostics: [...out].sort((a, b) => compareCodePoints(a.path, b.path) || compareCodePoints(a.code, b.code)) });
export const badExt = (path: string, message: string): SparxExtDiagnostic => extDiag("codec-input-invalid", path, message);

export const checkExtRec = (v: unknown, fields: readonly string[], base: string, out: SparxExtDiagnostic[]): Record<string, unknown> | null => {
  if (!isRecord(v)) { out.push(badExt(base || "holder", `${base || "value"} is an object`)); return null; }
  for (const k of Object.keys(v)) if (!fields.includes(k)) out.push(badExt(join(base, k), `unknown field: ${k}`));
  return v;
};

export const nonBlankExt = (v: unknown, path: string, out: SparxExtDiagnostic[]): string | null =>
  typeof v === "string" && v.trim().length > 0 ? v : (out.push(badExt(path, `${path} is a non-blank string`)), null);

export const setOwn = <T>(target: Record<string, T>, key: string, value: T): void => {
  Object.defineProperty(target, key, { value, enumerable: true, configurable: true, writable: true });
};

export function resolveTaggedValues(tags: readonly TaggedValue[], policy: TaggedValuePolicy): { readonly status: "ok"; readonly mapped: Readonly<Record<string, string>>; readonly properties: readonly TypedProperty[] } | SparxExtRefused {
  const out: SparxExtDiagnostic[] = [];
  if (!Array.isArray(tags)) out.push(badExt("tags", "tags is an array"));
  const pol = checkExtRec(policy, POLICY_FIELDS, "policy", out);
  if (pol && !isRecord(pol.mapped)) out.push(badExt("policy.mapped", "policy.mapped is an object"));
  if (pol && pol.typed !== undefined && !isRecord(pol.typed)) out.push(badExt("policy.typed", "policy.typed is an object"));
  if (pol && pol.strict !== undefined && typeof pol.strict !== "boolean") out.push(badExt("policy.strict", "policy.strict is a boolean"));
  if (out.length > 0) return refuseExt(out);
  const seen = new Set<string>(), mapped: Record<string, string> = {}, properties: TypedProperty[] = [];
  for (let i = 0; i < tags.length; i += 1) {
    const at = `tags[${i}]`;
    if (!Object.hasOwn(tags, i)) { out.push(badExt(at, "tag entry is missing")); continue; }
    const rec = checkExtRec(tags[i], TAG_FIELDS, at, out);
    if (!rec) continue;
    const name = nonBlankExt(rec.name, `${at}.name`, out), valOk = typeof rec.value === "string";
    const tagType = rec.type === undefined ? undefined : nonBlankExt(rec.type, `${at}.type`, out);
    if (!valOk) out.push(badExt(`${at}.value`, "value is a string"));
    if (name !== null && seen.has(name)) { out.push(badExt(`${at}.name`, `duplicate tagged value: ${name}`)); continue; }
    if (name !== null) seen.add(name);
    if (name === null || !valOk || tagType === null) continue;
    const value = rec.value as string;
    if (Object.hasOwn(policy.mapped, name)) {
      const target = nonBlankExt(policy.mapped[name], `policy.mapped.${name}`, out);
      if (target === null) continue;
      if (Object.hasOwn(mapped, target)) out.push(badExt(`${at}.name`, `mapped attribute collision: ${target}`));
      else setOwn(mapped, target, value);
    } else if (policy.typed && Object.hasOwn(policy.typed, name)) {
      const fb = nonBlankExt(policy.typed[name], `policy.typed.${name}`, out);
      if (fb !== null) properties.push({ name, type: tagType ?? fb, value });
    } else if (policy.strict === true) {
      out.push(extDiag("codec-strict", `tags.${name}`, `unmapped tagged value refused in strict mode: ${name}`));
    } else {
      properties.push({ name, type: tagType ?? "string", value });
    }
  }
  return out.length > 0 ? refuseExt(out) : deepFreeze({ status: "ok", mapped, properties });
}
