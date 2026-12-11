// S5: profile + typeDefinitions NativeAttributeValue & endpoint bijection
// §3.2, §3.3, §3.4 #22. Zero node:* imports.
import type { NativeAttributeSchema, NativeAttributeValue } from "../ontology-guardian/diagram-native-types.js";
import { parseDocument } from "yaml";
export interface RoleSchema { readonly role: string; readonly cardinality?: { readonly min?: number; readonly max?: number }; readonly targets?: readonly string[]; readonly entityTypes?: readonly string[] }
export type StructResolver = (typeId: string) => readonly NativeAttributeSchema[] | null;
export type CodecResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly code: "sheet-attribute-codec-error"; readonly message: string; readonly path: string };
const RESERVED = new Set(["profile", "type", "attributes", "endpoints"]);
/** §3.2: a reserved role name never has a shorthand form — its key in a relation mapping is structural. */
export const isReservedRoleName = (role: string): boolean => RESERVED.has(role);
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const fail = (path: string, message: string): CodecResult<never> => ({ ok: false, code: "sheet-attribute-codec-error", message, path });
export const attributeSchemasOf = (item: unknown): readonly NativeAttributeSchema[] => isRecord(item) && Array.isArray(item["attributes"]) ? (item["attributes"] as readonly NativeAttributeSchema[]) : [];
export const roleSchemasOf = (item: unknown): readonly RoleSchema[] => isRecord(item) && Array.isArray(item["roles"]) ? (item["roles"] as readonly RoleSchema[]) : [];
export function forbiddenNumericSpelling(raw: string): string | null {
  let hit: string | null = null;
  const NUMERIC_SPELLING = /^(?:[-+]?\.inf|\.nan)$/i;
  const flag = (n: unknown): void => { if (hit !== null) return; const x = n as { source?: unknown; format?: unknown; value?: unknown }; const src = typeof x?.source === "string" ? x.source : ""; if (x?.format === "HEX" || x?.format === "OCT" || NUMERIC_SPELLING.test(src) || (typeof x?.value === "number" && !Number.isFinite(x.value))) hit = src; };
  const walk = (node: unknown): void => { if (hit !== null || node === null || typeof node !== "object") return; const n = node as { items?: unknown[] }; if (!Array.isArray(n.items)) { flag(node); return; } for (const item of n.items) { const pair = item as { key?: unknown; value?: unknown }; walk(Object.prototype.hasOwnProperty.call(pair, "key") ? pair.value : item); if (hit !== null) return; } };
  try { walk(parseDocument(raw, { version: "1.2", schema: "core" }).contents); } catch { return null; }
  return hit;
}
type S = Record<string, unknown>;
function decodeValue(y: unknown, s: S | null, p: string, R: StructResolver): CodecResult<NativeAttributeValue> {
  const tag = isRecord(y) && typeof y["$kind"] === "string" ? (y["$kind"] as string) : null;
  const K = typeof s?.["kind"] === "string" ? (s["kind"] as string) : tag;
  if (K === null) return fail(p, `no kind at ${p}`);
  if (s === null && tag === null) return fail(p, `unknown attr at ${p} requires $kind`);
  if (s !== null && tag !== null && tag !== K) return fail(p, `$kind ${tag} != ${K} at ${p}`);
  if (K === "text" || K === "enum" || K === "reference" || K === "date") { const v = tag !== null && isRecord(y) ? y["value"] : y; if (typeof v !== "string") return fail(p, `${p} needs string ${K}`); return { ok: true, value: { kind: K, value: v } as unknown as NativeAttributeValue }; }
  if (K === "boolean") { const v = tag !== null && isRecord(y) ? y["value"] : y; if (typeof v !== "boolean") return fail(p, `${p} needs boolean`); return { ok: true, value: { kind: "boolean", value: v } }; }
  // belt-and-braces: yaml 1.2 parses -0 to +0; normalises direct-JS -0 callers (S5 #6)
  if (K === "quantity") { if (!isRecord(y)) return fail(p, `${p} needs quantity map`); const v = y["value"], u = y["unit"]; if (typeof v !== "number" || !Number.isFinite(v) || typeof u !== "string") return fail(p, `${p} needs finite value+unit`); return { ok: true, value: { kind: "quantity", value: Object.is(v, -0) ? 0 : v, unit: u } }; }
  if (K === "struct") { if (!isRecord(y) || typeof y["type"] !== "string" || !isRecord(y["fields"])) return fail(p, `${p} needs struct {type,fields}`); const t = y["type"] as string, f = y["fields"] as Record<string, unknown>; const fs = new Map((R(t) ?? []).map((x) => [x.name, x as unknown as S])); const out: Record<string, NativeAttributeValue> = {}; for (const [fn, fv] of Object.entries(f)) { const sch = fs.get(fn) ?? null; if (sch === null && !(isRecord(fv) && typeof fv["$kind"] === "string")) return fail(`${p}/fields/${fn}`, `struct field ${fn} requires $kind`); const d = decodeValue(fv, sch, `${p}/fields/${fn}`, R); if (!d.ok) return d; out[fn] = d.value; } return { ok: true, value: { kind: "struct", type: t, fields: out } }; }
  if (K === "collection") { const items = Array.isArray(y) ? y : tag !== null && isRecord(y) && Array.isArray(y["items"]) ? (y["items"] as unknown[]) : null; if (items === null) return fail(p, `${p} needs collection sequence`); const it = (s !== null && isRecord(s["item"]) ? s["item"] : null) as S | null; const out: NativeAttributeValue[] = []; for (let i = 0; i < items.length; i++) { const d = decodeValue(items[i], it, `${p}[${i}]`, R); if (!d.ok) return d; out.push(d.value); } return { ok: true, value: { kind: "collection", items: out } }; }
  return fail(p, `unknown kind ${K} at ${p}`);
}
function encodeValue(n: NativeAttributeValue, s: S | null, p: string, R: StructResolver): CodecResult<unknown> {
  const K = s === null ? n.kind : (typeof s["kind"] === "string" ? (s["kind"] as string) : null);
  if (K === null || n.kind !== K) return fail(p, `kind mismatch at ${p}`);
  if (K === "text" || K === "enum" || K === "reference" || K === "date") { if (n.kind === "text" || n.kind === "enum" || n.kind === "reference" || n.kind === "date") { return s === null ? { ok: true, value: { $kind: K, value: n.value } } : { ok: true, value: n.value }; } return fail(p, `${p} needs string ${K}`); }
  if (K === "boolean") { if (n.kind !== "boolean") return fail(p, `${p} needs boolean`); return s === null ? { ok: true, value: { $kind: "boolean", value: n.value } } : { ok: true, value: n.value }; }
  if (K === "quantity") { if (n.kind !== "quantity" || !Number.isFinite(n.value)) return fail(p, `${p} needs finite quantity`); const v = Object.is(n.value, -0) ? 0 : n.value; return s === null ? { ok: true, value: { $kind: "quantity", value: v, unit: n.unit } } : { ok: true, value: { value: v, unit: n.unit } }; }
  if (K === "struct") { if (n.kind !== "struct") return fail(p, `${p} needs struct`); const fs = new Map((R(n.type) ?? []).map((x) => [x.name, x as unknown as S])); const fields: Record<string, unknown> = {}; for (const [fn, fv] of Object.entries(n.fields)) { const e = encodeValue(fv, fs.get(fn) ?? null, `${p}/fields/${fn}`, R); if (!e.ok) return e; fields[fn] = e.value; } return s === null ? { ok: true, value: { $kind: "struct", type: n.type, fields } } : { ok: true, value: { type: n.type, fields } }; }
  if (K === "collection") { if (n.kind !== "collection") return fail(p, `${p} needs collection`); const it = (s !== null && isRecord(s["item"]) ? s["item"] : null) as S | null; const out: unknown[] = []; for (let i = 0; i < n.items.length; i++) { const e = encodeValue(n.items[i]!, it, `${p}[${i}]`, R); if (!e.ok) return e; out.push(e.value); } return s === null ? { ok: true, value: { $kind: "collection", items: out } } : { ok: true, value: out }; }
  return fail(p, `unknown kind ${K} at ${p}`);
}
export function decodeAttributes(y: unknown, schemas: readonly NativeAttributeSchema[], R: StructResolver = () => null): CodecResult<Readonly<Record<string, NativeAttributeValue>>> {
  if (!isRecord(y)) return fail("", "attributes must be a mapping");
  const m = new Map(schemas.map((x) => [x.name, x as unknown as S]));
  const out: Record<string, NativeAttributeValue> = {};
  for (const [k, v] of Object.entries(y)) { const d = decodeValue(v, m.get(k) ?? null, `/${k}`, R); if (!d.ok) return d; out[k] = d.value; }
  return { ok: true, value: out };
}
export function encodeAttributes(n: Readonly<Record<string, NativeAttributeValue>>, schemas: readonly NativeAttributeSchema[], R: StructResolver = () => null): CodecResult<Record<string, unknown>> {
  const m = new Map(schemas.map((x) => [x.name, x as unknown as S]));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(n)) { const e = encodeValue(v, m.get(k) ?? null, `/${k}`, R); if (!e.ok) return e; out[k] = e.value; }
  return { ok: true, value: out };
}
/** §3.2: only a non-reserved role name can be shorthand beside `endpoints`; a reserved one is structural. */
const shorthandKeys = (y: Record<string, unknown>, names: readonly string[]): readonly string[] => names.filter((n) => !RESERVED.has(n) && Object.prototype.hasOwnProperty.call(y, n));
export function decodeEndpoints(y: unknown, roles: readonly RoleSchema[], p = ""): CodecResult<readonly { readonly role: string; readonly target: string }[]> {
  if (!isRecord(y)) return fail("", "relation value must be a mapping");
  const names = roles.map((r) => r.role);
  if (Object.prototype.hasOwnProperty.call(y, "endpoints")) { if (shorthandKeys(y, names).length > 0) return fail(`${p}/endpoints`, "shorthand combined with endpoints"); const eps = y["endpoints"]; if (!Array.isArray(eps)) return fail(`${p}/endpoints`, "endpoints must be a sequence"); const ok = new Set(names); const out: { role: string; target: string }[] = []; for (const e of eps) { if (!isRecord(e) || typeof e["role"] !== "string" || typeof e["target"] !== "string" || !ok.has(e["role"] as string)) return fail(`${p}/endpoints`, "bad endpoint"); out.push({ role: e["role"] as string, target: e["target"] as string }); } return { ok: true, value: out }; }
  if (roles.length !== 2 || roles[0]!.role === roles[1]!.role) return fail(p, "shorthand needs distinct binary roles");
  const reservedKey = names.find((n) => RESERVED.has(n) && Object.prototype.hasOwnProperty.call(y, n)) ?? names.find((n) => RESERVED.has(n));
  if (reservedKey !== undefined) return fail(`${p}/${reservedKey}`, "shorthand on reserved role");
  const allowed = new Set([...names, "type", "profile", "attributes"]);
  for (const k of Object.keys(y)) if (!allowed.has(k)) return fail(`${p}/${k}`, "extra role key");
  for (const n of names) if (!Object.prototype.hasOwnProperty.call(y, n) || typeof y[n] !== "string") return fail(`${p}/${n}`, "missing role");
  return { ok: true, value: names.map((n) => ({ role: n, target: y[n] as string })) };
}
export function encodeEndpoints(eps: readonly { readonly role: string; readonly target: string }[], roles: readonly RoleSchema[]): CodecResult<Record<string, unknown>> {
  const ok = new Set(roles.map((r) => r.role));
  for (const e of eps) if (!ok.has(e.role) || typeof e.target !== "string") return fail("/endpoints", "bad endpoint");
  const elig = roles.length === 2 && roles[0]!.role !== roles[1]!.role && !RESERVED.has(roles[0]!.role) && !RESERVED.has(roles[1]!.role) && eps.length === 2 && eps[0]!.role === roles[0]!.role && eps[1]!.role === roles[1]!.role;
  if (elig) return { ok: true, value: { [roles[0]!.role]: eps[0]!.target, [roles[1]!.role]: eps[1]!.target } };
  return { ok: true, value: { endpoints: eps.map((e) => ({ role: e.role, target: e.target })) } };
}
