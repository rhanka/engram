// engram.sparx-bridge/0.1 — hash-pinned document extensions and tagged values (lot SH3).
// Opaque extension payloads are document-owned and hash-pinned here, never in
// CodecState (plan §0, §SH3). Tagged values are mapped, kept as typed properties,
// or refused by name in strict mode — never silently dropped.
import { digestOfPreimage } from "../ontology-guardian/canonical.js";
import type { CodecDiagnosticCode } from "./codes.js";
import { deepFreeze, isRecord, join } from "./check-internal.js";
import { DIGEST_PATTERN } from "./keys.js";
import { compareCodePoints } from "./order.js";
import { openSparxState } from "./sparx-state.js";
import type { StateExpect } from "./state.js";

export const SPARX_EXT_FORMAT = "engram.sparx-extensions/0.1" as const;
export const CODEC_EXTENSION_TAMPER = "codec-extension-tamper" as const;
export type SparxExtCode = CodecDiagnosticCode | typeof CODEC_EXTENSION_TAMPER;
export interface SparxExtDiagnostic { readonly kind: "refused"; readonly code: SparxExtCode; readonly path: string; readonly message: string }
export type SparxExtRefused = { readonly status: "refused"; readonly diagnostics: readonly SparxExtDiagnostic[] };
export interface DocumentExtensionInput { readonly id: string; readonly namespace: string; readonly bytes: Uint8Array }
export interface DocumentExtension { readonly id: string; readonly namespace: string; readonly payload: string; readonly digest: string }
export interface DocumentExtensionHolder { readonly format: typeof SPARX_EXT_FORMAT; readonly extensions: readonly DocumentExtension[]; readonly digest: string }
export interface OpenedDocumentExtension { readonly id: string; readonly namespace: string; readonly bytes: Uint8Array; readonly digest: string }
export interface TaggedValue { readonly name: string; readonly value: string; readonly type?: string }
export interface TypedProperty { readonly name: string; readonly type: string; readonly value: string }
export interface TaggedValuePolicy { readonly mapped: Readonly<Record<string, string>>; readonly typed?: Readonly<Record<string, string>>; readonly strict?: boolean }
export type ExtensionSealResult = { readonly status: "ok"; readonly holder: DocumentExtensionHolder } | SparxExtRefused;

const HEX_BYTES = /^(?:[0-9a-f]{2})*$/;
const F = { input: ["bytes", "id", "namespace"], entry: ["digest", "id", "namespace", "payload"], holder: ["digest", "extensions", "format"], tag: ["name", "type", "value"], policy: ["mapped", "strict", "typed"] } as const;

export const extDiag = (code: SparxExtCode, path: string, message: string): SparxExtDiagnostic => ({ kind: "refused", code, path, message });
export const refuseExt = (out: readonly SparxExtDiagnostic[]): SparxExtRefused =>
  deepFreeze({ status: "refused" as const, diagnostics: [...out].sort((a, b) => compareCodePoints(a.path, b.path) || compareCodePoints(a.code, b.code)) });
const bad = (path: string, message: string): SparxExtDiagnostic => extDiag("codec-input-invalid", path, message);
const checkRec = (v: unknown, fields: readonly string[], base: string, out: SparxExtDiagnostic[]): Record<string, unknown> | null => {
  if (!isRecord(v)) { out.push(bad(base || "holder", `${base || "value"} is an object`)); return null; }
  for (const k of Object.keys(v)) if (!fields.includes(k)) out.push(bad(join(base, k), `unknown field: ${k}`));
  return v;
};
const nonBlank = (v: unknown, path: string, out: SparxExtDiagnostic[]): string | null =>
  typeof v === "string" && v.trim().length > 0 ? v : (out.push(bad(path, `${path} is a non-blank string`)), null);
const toHex = (bytes: Uint8Array): string => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
const fromHex = (hex: string): Uint8Array | null => HEX_BYTES.test(hex) ? Uint8Array.from({ length: hex.length / 2 }, (_, i) => Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16)) : null;

function checkEntryMeta(raw: unknown, fields: readonly string[], at: string, seen: Set<string>, out: SparxExtDiagnostic[]): { id: string; namespace: string; rec: Record<string, unknown> } | null {
  const rec = checkRec(raw, fields, at, out);
  if (!rec) return null;
  const id = nonBlank(rec.id, `${at}.id`, out), namespace = nonBlank(rec.namespace, `${at}.namespace`, out);
  if (id !== null && seen.has(id)) { out.push(bad(`${at}.id`, `duplicate extension id: ${id}`)); return null; }
  if (id !== null) seen.add(id);
  return id !== null && namespace !== null ? { id, namespace, rec } : null;
}

export function sealDocumentExtensions(entries: readonly DocumentExtensionInput[]): ExtensionSealResult {
  if (!Array.isArray(entries)) return refuseExt([bad("extensions", "extensions is an array")]);
  const out: SparxExtDiagnostic[] = [], seen = new Set<string>(), built: DocumentExtension[] = [];
  entries.forEach((raw, i) => {
    const meta = checkEntryMeta(raw, F.input, `extensions[${i}]`, seen, out);
    if (!meta) return;
    if (!(meta.rec.bytes instanceof Uint8Array)) { out.push(bad(`extensions[${i}].bytes`, "bytes is a Uint8Array")); return; }
    const payload = toHex(meta.rec.bytes);
    built.push({ id: meta.id, namespace: meta.namespace, payload, digest: digestOfPreimage([meta.namespace, meta.id, payload]) });
  });
  if (out.length > 0) return refuseExt(out);
  built.sort((a, b) => compareCodePoints(a.id, b.id));
  return deepFreeze({ status: "ok", holder: { format: SPARX_EXT_FORMAT, extensions: built, digest: digestOfPreimage([SPARX_EXT_FORMAT, built]) } });
}

export function openDocumentExtensions(holder: unknown): { readonly status: "ok"; readonly extensions: readonly OpenedDocumentExtension[] } | SparxExtRefused {
  const out: SparxExtDiagnostic[] = [], rec = checkRec(holder, F.holder, "", out);
  if (!rec) return refuseExt(out);
  if (rec.format !== SPARX_EXT_FORMAT) out.push(bad("format", `format must be ${SPARX_EXT_FORMAT}`));
  if (typeof rec.digest !== "string" || !DIGEST_PATTERN.test(rec.digest)) out.push(bad("digest", "digest is 64 hex chars"));
  if (!Array.isArray(rec.extensions)) out.push(bad("extensions", "extensions is an array"));
  if (out.length > 0) return refuseExt(out);
  const seen = new Set<string>(), verified: DocumentExtension[] = [];
  (rec.extensions as unknown[]).forEach((raw, i) => {
    const at = `extensions[${i}]`, meta = checkEntryMeta(raw, F.entry, at, seen, out);
    if (!meta) return;
    const payOk = typeof meta.rec.payload === "string", digOk = typeof meta.rec.digest === "string" && DIGEST_PATTERN.test(meta.rec.digest);
    if (!payOk) out.push(bad(`${at}.payload`, "payload is a string"));
    if (!digOk) out.push(bad(`${at}.digest`, "digest is 64 hex chars"));
    if (!payOk || !digOk) return;
    const payload = meta.rec.payload as string, digest = meta.rec.digest as string;
    if (digestOfPreimage([meta.namespace, meta.id, payload]) !== digest) out.push(extDiag(CODEC_EXTENSION_TAMPER, `${at}.digest`, `digest mismatch for extension ${meta.id}`));
    else verified.push({ id: meta.id, namespace: meta.namespace, payload, digest });
  });
  if (out.length > 0) return refuseExt(out);
  if (digestOfPreimage([SPARX_EXT_FORMAT, verified]) !== rec.digest) return refuseExt([extDiag(CODEC_EXTENSION_TAMPER, "digest", "extension holder digest mismatch")]);
  const opened = verified.map((e, i) => {
    const bytes = fromHex(e.payload) ?? (out.push(bad(`extensions[${i}].payload`, "payload is not canonical hex bytes")), new Uint8Array(0));
    return Object.freeze({ id: e.id, namespace: e.namespace, bytes, digest: e.digest });
  });
  return out.length > 0 ? refuseExt(out) : Object.freeze({ status: "ok", extensions: Object.freeze(opened) });
}

export function readDocumentExtension(holder: unknown, id: string): { readonly status: "ok"; readonly extension: OpenedDocumentExtension | undefined } | SparxExtRefused {
  if (typeof id !== "string" || id.trim().length === 0) return refuseExt([bad("id", "id is a non-blank string")]);
  const opened = openDocumentExtensions(holder);
  return opened.status !== "ok" ? opened : Object.freeze({ status: "ok", extension: opened.extensions.find((e) => e.id === id) });
}

export function upsertDocumentExtension(holder: unknown, entry: DocumentExtensionInput): ExtensionSealResult {
  if (holder === undefined) return sealDocumentExtensions([entry]);
  const opened = openDocumentExtensions(holder);
  return opened.status !== "ok" ? opened : sealDocumentExtensions([...opened.extensions.filter((e) => e.id !== entry?.id).map((e) => ({ id: e.id, namespace: e.namespace, bytes: e.bytes })), entry]);
}

export function assertStateHasNoExtensions(state: unknown, expect: StateExpect): { readonly status: "ok" } | SparxExtRefused {
  if (state === undefined) return Object.freeze({ status: "ok" });
  const opened = openSparxState(state, expect);
  return opened.status === "ok" ? Object.freeze({ status: "ok" }) : refuseExt(opened.diagnostics.map((d) => extDiag(d.code, d.path ?? "state", d.message)));
}

export function resolveTaggedValues(tags: readonly TaggedValue[], policy: TaggedValuePolicy): { readonly status: "ok"; readonly mapped: Readonly<Record<string, string>>; readonly properties: readonly TypedProperty[] } | SparxExtRefused {
  const out: SparxExtDiagnostic[] = [];
  if (!Array.isArray(tags)) out.push(bad("tags", "tags is an array"));
  const pol = checkRec(policy, F.policy, "policy", out);
  if (pol && !isRecord(pol.mapped)) out.push(bad("policy.mapped", "policy.mapped is an object"));
  if (pol && pol.typed !== undefined && !isRecord(pol.typed)) out.push(bad("policy.typed", "policy.typed is an object"));
  if (pol && pol.strict !== undefined && typeof pol.strict !== "boolean") out.push(bad("policy.strict", "policy.strict is a boolean"));
  if (out.length > 0) return refuseExt(out);
  const seen = new Set<string>(), mapped: Record<string, string> = {}, properties: TypedProperty[] = [];
  tags.forEach((raw, i) => {
    const at = `tags[${i}]`, rec = checkRec(raw, F.tag, at, out);
    if (!rec) return;
    const name = nonBlank(rec.name, `${at}.name`, out), valOk = typeof rec.value === "string", tagType = rec.type === undefined ? undefined : nonBlank(rec.type, `${at}.type`, out);
    if (!valOk) out.push(bad(`${at}.value`, "value is a string"));
    if (name !== null && seen.has(name)) { out.push(bad(`${at}.name`, `duplicate tagged value: ${name}`)); return; }
    if (name !== null) seen.add(name);
    if (name === null || !valOk || tagType === null) return;
    const value = rec.value as string;
    if (Object.hasOwn(policy.mapped, name)) {
      const target = nonBlank(policy.mapped[name], `policy.mapped.${name}`, out);
      if (target === null) return;
      if (Object.hasOwn(mapped, target)) out.push(bad(`${at}.name`, `mapped attribute collision: ${target}`)); else mapped[target] = value;
    } else if (policy.typed && Object.hasOwn(policy.typed, name)) {
      const fb = nonBlank(policy.typed[name], `policy.typed.${name}`, out);
      if (fb !== null) properties.push({ name, type: tagType ?? fb, value });
    } else if (policy.strict === true) out.push(extDiag("codec-strict", `tags.${name}`, `unmapped tagged value refused in strict mode: ${name}`));
    else properties.push({ name, type: tagType ?? "string", value });
  });
  return out.length > 0 ? refuseExt(out) : deepFreeze({ status: "ok", mapped, properties });
}
