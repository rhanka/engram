// engram.codec-port/0.1 — the sealed state (r3 §3 guarantee 3, r5 §2.6/§3/§4).
// `CodecState.payload` is the RFC 8785 text of the body and `digest` its SHA-256:
// one changed byte is `codec-state-invalid`, another codec's state is refused,
// an older codec version is read and a newer one is `codec-state-version`.
import { sha256Hex, tryCanonicalBytes } from "../ontology-guardian/canonical.js";
import { CODEC_STATE_FORMAT } from "./codes.js";
import type { Baseline, CodecDiagnostic, CodecState, Refused } from "./port.js";
import { STATE_FIELDS } from "./request-schema.js";
import { invalid, isRecord, refuse } from "./check-internal.js";
import { DIGEST_PATTERN } from "./keys.js";
import { bodyDiagnostics } from "./state-body.js";
import { nonEmpty, stateInvalid, unknownFields } from "./state-shape.js";
import type { LedgerEntry } from "./ledger.js";

export interface SealedKey {
  readonly opId: string;
  readonly idempotencyKey: string;
  readonly bodyDigest: string;
}

export interface CodecStateBody {
  readonly format: typeof CODEC_STATE_FORMAT;
  readonly run?: string;
  readonly keys: readonly SealedKey[];
  readonly recordBindings: Readonly<Record<string, string>>;
  readonly bindings: readonly LedgerEntry[];
  readonly baselines: readonly Baseline[];
}

export interface StateSeal {
  readonly codec: string;
  readonly version: string;
  readonly body: CodecStateBody;
}

export type StateExpect = { readonly codec: string; readonly version: string };

export type StateOpen = { readonly status: "ok"; readonly body: CodecStateBody } | Refused;

const VERSION_PATTERN = /^\d+(\.\d+)*$/;

function compareVersions(left: string, right: string): number {
  const a = left.split(".").map(BigInt);
  const b = right.split(".").map(BigInt);
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    const first = a[index] ?? 0n;
    const second = b[index] ?? 0n;
    if (first !== second) return first > second ? 1 : -1;
  }
  return 0;
}

/** Seals the body under its canonical text and digest; refuses a malformed body. */
export function sealState(seal: StateSeal): { readonly status: "ok"; readonly state: CodecState } | Refused {
  const diagnostics: CodecDiagnostic[] = [];
  if (typeof seal.codec !== "string" || seal.codec.trim().length === 0) {
    diagnostics.push(stateInvalid("codec", "codec is a non-empty string"));
  }
  if (typeof seal.version !== "string" || !VERSION_PATTERN.test(seal.version)) {
    diagnostics.push(stateInvalid("version", "version is a dotted numeric codec version"));
  }
  const payload = tryCanonicalBytes(seal.body);
  if (payload === null) {
    return refuse([...diagnostics, stateInvalid("state.payload", "the payload is not an RFC 8785 value")]);
  }
  diagnostics.push(...bodyDiagnostics(seal.body, "state.payload"));
  if (diagnostics.length > 0) return refuse(diagnostics);
  return {
    status: "ok",
    state: Object.freeze({ codec: seal.codec, version: seal.version, payload, digest: sha256Hex(payload) }),
  };
}

/** Opens a state for a codec: integrity, canonical form, codec and version first. */
export function openState(state: unknown, expect: StateExpect, allowRanks = false): StateOpen {
  if (!isRecord(state)) return refuse([stateInvalid("state", "a codec state is an object")]);
  const diagnostics: CodecDiagnostic[] = [];
  unknownFields(state, STATE_FIELDS, "state", diagnostics);
  nonEmpty(state.codec, "state.codec", diagnostics);
  nonEmpty(state.version, "state.version", diagnostics);
  if (typeof state.payload !== "string") diagnostics.push(stateInvalid("state.payload", "payload is a string"));
  if (typeof state.digest !== "string" || !DIGEST_PATTERN.test(state.digest)) {
    diagnostics.push(stateInvalid("state.digest", "digest is 64 lower-case hex characters"));
  }
  if (diagnostics.length > 0) return refuse(diagnostics);
  if (typeof expect?.version !== "string" || !VERSION_PATTERN.test(expect.version)) {
    return refuse([invalid("expect.version", "expect.version is a dotted numeric codec version")]);
  }
  if (expect.codec !== state.codec) {
    return refuse([stateInvalid("state.codec", `this state belongs to ${String(state.codec)}`)]);
  }
  if (!VERSION_PATTERN.test(state.version as string)) {
    return refuse([stateInvalid("state.version", "version is a dotted numeric codec version")]);
  }
  if (compareVersions(state.version as string, expect.version) > 0) {
    return refuse([{
      kind: "refused",
      code: "codec-state-version",
      message: `the state is newer than ${expect.version}`,
      path: "state.version",
    }]);
  }
  const payload = state.payload as string;
  if (sha256Hex(payload) !== state.digest) {
    return refuse([stateInvalid("state.digest", "the digest does not seal these bytes")]);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(payload);
  } catch {
    return refuse([stateInvalid("state.payload", "the payload is not JSON")]);
  }
  if (tryCanonicalBytes(parsed) !== payload) {
    return refuse([stateInvalid("state.payload", "the payload is not RFC 8785 canonical")]);
  }
  const body = bodyDiagnostics(parsed, "state.payload", allowRanks);
  if (body.length > 0) return refuse(body);
  return { status: "ok", body: parsed as CodecStateBody };
}
