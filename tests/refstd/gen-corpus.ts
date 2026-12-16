import { generateKeyPairSync } from "node:crypto";
import type { CodecOptions, MessageResult } from "../../src/refstd/codec-types.js";
import { decode } from "../../src/refstd/decode.js";
import { digestOf, fakeOracle, type OraclePort, type Verdict } from "../../src/refstd/oracle.js";
import type { DeclarationRecord } from "../../src/refstd/record.js";

export const NS = "urn:std-a";
export const CODES = "urn:family-x";
export const FAMILY = "family-x";
export const PIN = digestOf("synthetic-closure-a");
export const VAL_KEYS = generateKeyPairSync("ed25519");
export const OTHER_KEYS = generateKeyPairSync("ed25519");

export const qn = (local: string) => `{${NS}}${local}`;
const DOC = `T{${NS}}Doc`;
const ITEM = `T{${NS}}Item`;
const CODE = `T{${NS}}Code`;
const COUNT = `T{${NS}}Count`;
const EMPTY = `T{${NS}}Mark`;

export const el = (
  path: string,
  local: string,
  type: string,
  min = 1,
  max: number | "unbounded" = 1,
  extra: Partial<Extract<DeclarationRecord, { kind: "element" }>> = {},
): DeclarationRecord => ({ kind: "element", path, name: qn(local), type, min, max, nillable: false, ...extra });

export const SYNTH_RECORDS: readonly DeclarationRecord[] = [
  { kind: "element", path: `E${qn("packet")}`, name: qn("packet"), type: DOC, min: "", max: "", nillable: false },
  { kind: "type", path: DOC, content: "element-only", datatype: "" },
  { kind: "compositor", path: `${DOC}/1`, model: "sequence", min: 1, max: 1 },
  el(`${DOC}/1/1`, "item", ITEM, 1, "unbounded"),
  { kind: "compositor", path: `${DOC}/1/2`, model: "choice", min: 1, max: 1 },
  el(`${DOC}/1/2/1`, "code", CODE, 1, 1),
  el(`${DOC}/1/2/2`, "mark", EMPTY, 1, 1),
  el(`${DOC}/1/3`, "count", COUNT, 0, 2, { nillable: true }),
  el(`${DOC}/1/4`, "tag", "string", 1, 1, { fixed: "v1" }),
  { kind: "type", path: ITEM, content: "element-only", datatype: "" },
  { kind: "compositor", path: `${ITEM}/1`, model: "all", min: 1, max: 1 },
  el(`${ITEM}/1/1`, "ref", "QName", 1, 1),
  el(`${ITEM}/1/2`, "flag", "boolean", 0, 1),
  { kind: "attribute", path: `${ITEM}/@{}id`, name: "{}id", type: "string|minLength=2|maxLength=6", use: "required" },
  { kind: "attribute", path: `${ITEM}/@{}opt`, name: "{}opt", type: "string", use: "optional" },
  { kind: "attribute", path: `${ITEM}/@{}old`, name: "{}old", type: "string", use: "prohibited" },
  { kind: "type", path: CODE, content: "simple", datatype: "token" },
  { kind: "enum-value", path: `${CODE}/#1`, value: "A1" },
  { kind: "enum-value", path: `${CODE}/#2`, value: "B2" },
  { kind: "type", path: COUNT, content: "simple", datatype: "integer|minInclusive=1|maxInclusive=9" },
  { kind: "type", path: EMPTY, content: "empty", datatype: "" },
];

export function synthCanonValue(
  datatype: string,
  value: string,
  ctx: { readonly nsBindings: Readonly<Record<string, string>>; readonly enumValues?: readonly string[] },
): MessageResult<string> {
  const [base, ...parts] = datatype.split("|");
  const facets = Object.fromEntries(parts.map((p) => p.split("=", 2)));
  if (ctx.enumValues?.length && !ctx.enumValues.includes(value)) {
    return { ok: false, code: "refstd-lexical-invalid", message: "value not in enumeration" };
  }
  if (base === "boolean") {
    return value === "true" || value === "false"
      ? { ok: true, value }
      : { ok: false, code: "refstd-lexical-invalid", message: "invalid boolean" };
  }
  if (base === "integer") {
    if (!/^-?\d+$/.test(value)) return { ok: false, code: "refstd-lexical-invalid", message: "invalid integer" };
    const n = Number(value);
    if (facets.minInclusive !== undefined && n < Number(facets.minInclusive)) {
      return { ok: false, code: "refstd-lexical-invalid", message: "below minInclusive" };
    }
    if (facets.maxInclusive !== undefined && n > Number(facets.maxInclusive)) {
      return { ok: false, code: "refstd-lexical-invalid", message: "above maxInclusive" };
    }
    return { ok: true, value: String(n) };
  }
  if (base === "QName") {
    const m = /^(?:([\w-]+):)?([\w-]+)$/.exec(value.trim());
    if (!m) return { ok: false, code: "refstd-lexical-invalid", message: "invalid QName" };
    const uri = ctx.nsBindings[m[1] ?? ""];
    if (m[1] && uri === undefined) return { ok: false, code: "refstd-datatype-unsupported", message: "unbound prefix" };
    return { ok: true, value: `{${uri ?? ""}}${m[2]}` };
  }
  if (facets.minLength !== undefined && value.length < Number(facets.minLength)) {
    return { ok: false, code: "refstd-lexical-invalid", message: "below minLength" };
  }
  if (facets.maxLength !== undefined && value.length > Number(facets.maxLength)) {
    return { ok: false, code: "refstd-lexical-invalid", message: "above maxLength" };
  }
  return { ok: true, value };
}

export function synthCodec(records: readonly DeclarationRecord[] = SYNTH_RECORDS): CodecOptions {
  return {
    records,
    rootPath: `E${qn("packet")}`,
    namespaces: [{ uri: NS, prefix: "s" }, { uri: CODES, prefix: "v" }],
    canonValue: synthCanonValue,
  };
}

export function codecOracle(
  codec: CodecOptions,
  override?: (candidate: string, decodedOk: boolean) => Verdict | "none" | "unavailable",
): OraclePort {
  return {
    check(request) {
      const decoded = decode(new TextEncoder().encode(request.candidate), codec);
      const decision = override ? override(request.candidate, decoded.ok) : (decoded.ok ? "valid" : "invalid");
      if (decision === "none") return fakeOracle({ validator: "validator-a", privateKey: VAL_KEYS.privateKey, rules: [] }).check(request);
      if (decision === "unavailable") {
        return fakeOracle({ validator: "validator-a", privateKey: VAL_KEYS.privateKey, rules: [], unavailable: [request.candidate] }).check(request);
      }
      return fakeOracle({ validator: "validator-a", privateKey: VAL_KEYS.privateKey, rules: [{ candidate: request.candidate, verdict: decision }] }).check(request);
    },
  };
}

export const oracleCtx = (port: OraclePort, over: Partial<{ family: string; pin: string; publicKey: unknown }> = {}) => ({
  port,
  family: over.family ?? FAMILY,
  pin: over.pin ?? PIN,
  publicKey: (over.publicKey ?? VAL_KEYS.publicKey) as typeof VAL_KEYS.publicKey,
});
