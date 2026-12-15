// engram.sparx-bridge/0.1 — hash-pinned document extensions and tagged values (lot SH3).
// Opaque extension payloads are document-owned and hash-pinned here, never in
// CodecState (plan §0, §SH3). Tagged values are mapped, kept as typed properties,
// or refused by name in strict mode — never silently dropped.
import { digestOfPreimage } from "../ontology-guardian/canonical.js";
import { deepFreeze } from "./check-internal.js";
import { DIGEST_PATTERN } from "./keys.js";
import { compareCodePoints } from "./order.js";
import { openSparxState } from "./sparx-state.js";
import type { StateExpect } from "./state.js";
import {
  CODEC_EXTENSION_TAMPER,
  badExt,
  checkExtRec,
  extDiag,
  nonBlankExt,
  refuseExt,
  resolveTaggedValues,
} from "./sparx-ext-tags.js";
import type {
  SparxExtCode,
  SparxExtDiagnostic,
  SparxExtRefused,
  TaggedValue,
  TaggedValuePolicy,
  TypedProperty,
} from "./sparx-ext-tags.js";

export { CODEC_EXTENSION_TAMPER, extDiag, refuseExt, resolveTaggedValues };
export type { SparxExtCode, SparxExtDiagnostic, SparxExtRefused, TaggedValue, TaggedValuePolicy, TypedProperty };

export const SPARX_EXT_FORMAT = "engram.sparx-extensions/0.1" as const;
export interface DocumentExtensionInput { readonly id: string; readonly namespace: string; readonly bytes: Uint8Array }
export interface DocumentExtension { readonly id: string; readonly namespace: string; readonly payload: string; readonly digest: string }
export interface DocumentExtensionHolder { readonly format: typeof SPARX_EXT_FORMAT; readonly extensions: readonly DocumentExtension[]; readonly digest: string }
export interface OpenedDocumentExtension { readonly id: string; readonly namespace: string; readonly bytes: Uint8Array; readonly digest: string }
export type ExtensionSealResult = { readonly status: "ok"; readonly holder: DocumentExtensionHolder } | SparxExtRefused;

const HEX_BYTES = /^(?:[0-9a-f]{2})*$/;
const F = { input: ["bytes", "id", "namespace"], entry: ["digest", "id", "namespace", "payload"], holder: ["digest", "extensions", "format"] } as const;

const toHex = (bytes: Uint8Array): string => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
const fromHex = (hex: string): Uint8Array | null => HEX_BYTES.test(hex) ? Uint8Array.from({ length: hex.length / 2 }, (_, i) => Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16)) : null;

function checkEntryMeta(raw: unknown, fields: readonly string[], at: string, seen: Set<string>, out: SparxExtDiagnostic[]): { id: string; namespace: string; rec: Record<string, unknown> } | null {
  const rec = checkExtRec(raw, fields, at, out);
  if (!rec) return null;
  const id = nonBlankExt(rec.id, `${at}.id`, out), namespace = nonBlankExt(rec.namespace, `${at}.namespace`, out);
  if (id !== null && seen.has(id)) { out.push(badExt(`${at}.id`, `duplicate extension id: ${id}`)); return null; }
  if (id !== null) seen.add(id);
  return id !== null && namespace !== null ? { id, namespace, rec } : null;
}

export function sealDocumentExtensions(entries: readonly DocumentExtensionInput[]): ExtensionSealResult {
  if (!Array.isArray(entries)) return refuseExt([badExt("extensions", "extensions is an array")]);
  const out: SparxExtDiagnostic[] = [], seen = new Set<string>(), built: DocumentExtension[] = [];
  for (let i = 0; i < entries.length; i += 1) {
    const at = `extensions[${i}]`;
    if (!Object.hasOwn(entries, i)) { out.push(badExt(at, "extension entry is missing")); continue; }
    const meta = checkEntryMeta(entries[i], F.input, at, seen, out);
    if (!meta) continue;
    if (!(meta.rec.bytes instanceof Uint8Array)) { out.push(badExt(`${at}.bytes`, "bytes is a Uint8Array")); continue; }
    const payload = toHex(meta.rec.bytes);
    built.push({ id: meta.id, namespace: meta.namespace, payload, digest: digestOfPreimage([meta.namespace, meta.id, payload]) });
  }
  if (out.length > 0) return refuseExt(out);
  built.sort((a, b) => compareCodePoints(a.id, b.id));
  return deepFreeze({ status: "ok", holder: { format: SPARX_EXT_FORMAT, extensions: built, digest: digestOfPreimage([SPARX_EXT_FORMAT, built]) } });
}

export function openDocumentExtensions(holder: unknown): { readonly status: "ok"; readonly extensions: readonly OpenedDocumentExtension[] } | SparxExtRefused {
  const out: SparxExtDiagnostic[] = [], rec = checkExtRec(holder, F.holder, "", out);
  if (!rec) return refuseExt(out);
  if (rec.format !== SPARX_EXT_FORMAT) out.push(badExt("format", `format must be ${SPARX_EXT_FORMAT}`));
  if (typeof rec.digest !== "string" || !DIGEST_PATTERN.test(rec.digest)) out.push(badExt("digest", "digest is 64 hex chars"));
  if (!Array.isArray(rec.extensions)) out.push(badExt("extensions", "extensions is an array"));
  if (out.length > 0) return refuseExt(out);
  const exts = rec.extensions as unknown[], seen = new Set<string>(), verified: DocumentExtension[] = [];
  for (let i = 0; i < exts.length; i += 1) {
    const at = `extensions[${i}]`;
    if (!Object.hasOwn(exts, i)) { out.push(badExt(at, "extension entry is missing")); continue; }
    const meta = checkEntryMeta(exts[i], F.entry, at, seen, out);
    if (!meta) continue;
    const payOk = typeof meta.rec.payload === "string", digOk = typeof meta.rec.digest === "string" && DIGEST_PATTERN.test(meta.rec.digest);
    if (!payOk) out.push(badExt(`${at}.payload`, "payload is a string"));
    if (!digOk) out.push(badExt(`${at}.digest`, "digest is 64 hex chars"));
    if (!payOk || !digOk) continue;
    const payload = meta.rec.payload as string, digest = meta.rec.digest as string;
    if (digestOfPreimage([meta.namespace, meta.id, payload]) !== digest) out.push(extDiag(CODEC_EXTENSION_TAMPER, `${at}.digest`, `digest mismatch for extension ${meta.id}`));
    else verified.push({ id: meta.id, namespace: meta.namespace, payload, digest });
  }
  if (out.length > 0) return refuseExt(out);
  if (digestOfPreimage([SPARX_EXT_FORMAT, verified]) !== rec.digest) return refuseExt([extDiag(CODEC_EXTENSION_TAMPER, "digest", "extension holder digest mismatch")]);
  const opened = verified.map((e, i) => {
    const bytes = fromHex(e.payload) ?? (out.push(badExt(`extensions[${i}].payload`, "payload is not canonical hex bytes")), new Uint8Array(0));
    return Object.freeze({ id: e.id, namespace: e.namespace, bytes, digest: e.digest });
  });
  return out.length > 0 ? refuseExt(out) : Object.freeze({ status: "ok", extensions: Object.freeze(opened) });
}

export function readDocumentExtension(holder: unknown, id: string): { readonly status: "ok"; readonly extension: OpenedDocumentExtension | undefined } | SparxExtRefused {
  if (typeof id !== "string" || id.trim().length === 0) return refuseExt([badExt("id", "id is a non-blank string")]);
  const opened = openDocumentExtensions(holder);
  return opened.status !== "ok" ? opened : Object.freeze({ status: "ok", extension: opened.extensions.find((e) => e.id === id) });
}

export function upsertDocumentExtension(holder: unknown, entry: DocumentExtensionInput): ExtensionSealResult {
  if (holder === undefined) return sealDocumentExtensions([entry]);
  const opened = openDocumentExtensions(holder);
  if (opened.status !== "ok") return opened;
  const checked = sealDocumentExtensions([entry]);
  if (checked.status !== "ok") return checked;
  const existing = opened.extensions.find((e) => e.id === entry.id);
  if (existing && existing.namespace !== entry.namespace) {
    return refuseExt([extDiag("codec-key-collision", `extensions.${entry.id}`, `extension ${entry.id} belongs to namespace ${existing.namespace}`)]);
  }
  return sealDocumentExtensions([...opened.extensions.filter((e) => e.id !== entry.id).map((e) => ({ id: e.id, namespace: e.namespace, bytes: e.bytes })), entry]);
}

export function assertStateHasNoExtensions(state: unknown, expect: StateExpect): { readonly status: "ok" } | SparxExtRefused {
  if (state === undefined) return Object.freeze({ status: "ok" });
  const opened = openSparxState(state, expect);
  return opened.status === "ok" ? Object.freeze({ status: "ok" }) : refuseExt(opened.diagnostics.map((d) => extDiag(d.code, d.path ?? "state", d.message)));
}
