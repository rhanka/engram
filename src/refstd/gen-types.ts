import { createHash, type KeyObject } from "node:crypto";
import { snapshotOptions } from "./codec-names.js";
import { copyList, hasFields, ownFields, type CodecOptions } from "./codec-types.js";
import { keepCandidate, oracleCheck, type Consumer, type OraclePort, type SignedVerdict } from "./oracle.js";
import { edTrustRoot, IDENT, isHex64 } from "./signed.js";

export const MAX_BOUND = 64;

export interface OracleContext {
  readonly port: OraclePort;
  readonly family: string;
  readonly pin: string;
  readonly publicKey: KeyObject | string;
}
export interface PinnedSample { readonly id: string; readonly bytes: Uint8Array | string; readonly sha256: string }
export interface ValueHints {
  readonly valid?: (dt: string, ctx: { readonly typePath: string; readonly enumValues: readonly string[] }) => string | undefined;
  readonly invalid?: (dt: string, ctx: { readonly typePath: string; readonly enumValues: readonly string[] }) => string | undefined;
}
export interface DroppedCandidate { readonly target: string; readonly candidate: string; readonly digest: string; readonly code: string; readonly reason: string }
export interface CorpusOptions { readonly codec: CodecOptions; readonly oracle: OracleContext; readonly bound?: number; readonly samples?: readonly PinnedSample[]; readonly values?: ValueHints }
export interface MutationOptions { readonly codec: CodecOptions; readonly oracle: OracleContext; readonly bound?: number; readonly values?: ValueHints }
export interface CorpusMessage { readonly id: string; readonly source: "generated" | "sample"; readonly xml: string; readonly digest: string; readonly receipt: SignedVerdict; readonly criteria: readonly string[] }
export interface CorpusReport { readonly bound: number; readonly count: number; readonly messages: readonly CorpusMessage[]; readonly criteria: readonly string[]; readonly covered: readonly string[]; readonly dropped: readonly DroppedCandidate[]; readonly summary: string }
export interface MutationCase { readonly id: string; readonly recordPath: string; readonly constraint: string; readonly xml: string; readonly digest: string; readonly receipt: SignedVerdict }
export interface MutationReport { readonly bound: number; readonly count: number; readonly mutations: readonly MutationCase[]; readonly constraints: readonly string[]; readonly covered: readonly string[]; readonly dropped: readonly DroppedCandidate[]; readonly summary: string }
export interface SnapshottedSample { readonly id: string; readonly bytes: Uint8Array; readonly sha256: string }
export interface SnapshottedOptions { readonly codec: CodecOptions; readonly oracle: OracleContext; readonly bound: number | undefined; readonly samples: readonly SnapshottedSample[]; readonly values: ValueHints }
export type GenFailure = { readonly ok: false; readonly code: string; readonly message: string; readonly path?: string };

export const sha256Bytes = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");

function snapSample(raw: unknown, inv: string): SnapshottedSample | GenFailure {
  let f: Record<string, unknown>;
  try { f = ownFields(raw); } catch { return { ok: false, code: inv, message: "Invalid pinned sample" }; }
  if (!hasFields(f, ["id", "bytes", "sha256"]) || typeof f.id !== "string" || !f.id || !isHex64(f.sha256)) {
    return { ok: false, code: inv, message: "Pinned sample must have id, bytes and sha256" };
  }
  const b = f.bytes;
  if (typeof b === "string") return { id: f.id, bytes: new TextEncoder().encode(b), sha256: f.sha256 };
  if (b instanceof Uint8Array) {
    const bytes = new Uint8Array(b);
    if (Reflect.ownKeys(b).some((key, i) => i >= bytes.length || key !== String(i) ||
        !Object.getOwnPropertyDescriptor(b, key)?.enumerable)) {
      return { ok: false, code: inv, message: "Unexpected pinned sample byte fields" };
    }
    return { id: f.id, bytes, sha256: f.sha256 };
  }
  return { ok: false, code: inv, message: "Pinned sample bytes must be string or Uint8Array" };
}

function snapValues(raw: unknown, inv: string): ValueHints | GenFailure {
  if (raw === undefined) return {};
  let f: Record<string, unknown>;
  try { f = ownFields(raw); } catch { return { ok: false, code: inv, message: "Invalid value hints" }; }
  if (!hasFields(f, [], ["valid", "invalid"])) return { ok: false, code: inv, message: "Unexpected value hint fields" };
  if (f.valid !== undefined && typeof f.valid !== "function") return { ok: false, code: inv, message: "values.valid must be a function" };
  if (f.invalid !== undefined && typeof f.invalid !== "function") return { ok: false, code: inv, message: "values.invalid must be a function" };
  return { valid: f.valid as ValueHints["valid"], invalid: f.invalid as ValueHints["invalid"] };
}

function snapshotPort(port: unknown): OraclePort {
  let check: unknown;
  try {
    if (port !== null && (typeof port === "object" || typeof port === "function")) {
      check = Reflect.get(port, "check");
    }
  } catch { /* An unreadable port is unavailable. */ }
  return typeof check === "function"
    ? { check: (request) => Reflect.apply(check, port, [request]) }
    : { check: () => { throw new Error("No oracle port is wired"); } };
}

export function snapshotGenOptions(
  raw: unknown,
  prefix: "corpus" | "mutation",
  allowSamples: boolean,
): { readonly ok: true; readonly value: SnapshottedOptions } | GenFailure {
  const inv = `refstd-${prefix}-invalid`;
  try {
    const f = ownFields(raw);
    const opt = allowSamples ? ["bound", "samples", "values"] : ["bound", "values"];
    if (!hasFields(f, ["codec", "oracle"], opt)) return { ok: false, code: inv, message: `Invalid ${prefix} options` };
    if (f.bound !== undefined && (typeof f.bound !== "number" || !Number.isSafeInteger(f.bound) || f.bound < 1 || f.bound > MAX_BOUND)) {
      return { ok: false, code: `refstd-${prefix}-bound-invalid`, message: `bound N must be an integer in 1..${MAX_BOUND}` };
    }
    const codec = snapshotOptions(f.codec as CodecOptions);
    const o = ownFields(f.oracle);
    if (!hasFields(o, ["port", "family", "pin", "publicKey"]) || typeof o.family !== "string" || !IDENT.test(o.family) || !isHex64(o.pin)) {
      return { ok: false, code: inv, message: "Invalid oracle context" };
    }
    const pub = edTrustRoot(o.publicKey);
    if (pub === null) return { ok: false, code: "refstd-oracle-key-invalid", message: "Invalid oracle public key" };
    const values = snapValues(f.values, inv);
    if ("ok" in values) return values;
    const samples: SnapshottedSample[] = [];
    if (allowSamples && f.samples !== undefined) {
      for (const s of copyList(f.samples as readonly unknown[], (item) => snapSample(item, inv))) {
        if ("ok" in s) return s;
        samples.push(s);
      }
    }
    return {
      ok: true,
      value: { codec, oracle: { port: snapshotPort(o.port), family: o.family, pin: o.pin, publicKey: pub }, bound: f.bound, samples, values },
    };
  } catch {
    return { ok: false, code: inv, message: `Malformed ${prefix} options` };
  }
}

export function checkOracle(
  consumer: Consumer,
  candidate: string,
  oracle: OracleContext,
): { readonly ok: true; readonly receipt: SignedVerdict } | { readonly ok: false; readonly code: string; readonly reason: string } {
  const outcome = oracleCheck(oracle.port, { family: oracle.family, candidate, pin: oracle.pin }, oracle.publicKey);
  const kept = keepCandidate(consumer, outcome);
  return kept.ok ? { ok: true, receipt: kept.receipt } : { ok: false, code: kept.code, reason: kept.reason };
}
