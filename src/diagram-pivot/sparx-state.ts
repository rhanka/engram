// engram.sparx-bridge/0.1 — the sparx codec state (lot SH1, plan section 0).
// The sealed spine state (state.ts) is reused, narrowed to the sparx shape:
// bindings, baselines and the record bindings are the only payload fields
// carrying data, beside the spine's format tag and its required-but-empty keys
// seal field. `recordBindings` is the sparx identifier map — a binding key of
// the quadruple (dialect, tool, extender, sourceId) to a record ref (lot SH2) —
// so two foreign ids may reach one record, which the occurrence ledger cannot
// express. A generic body carrying a run, sealed keys or any other field — an
// opaque extension payload above all — is refused here, because opaque payloads
// are hash-pinned extensions of the graph document (lot SH3), never state.
import { CODEC_STATE_FORMAT } from "./codes.js";
import type { Baseline, CodecDiagnostic, CodecState, Refused } from "./port.js";
import { isRecord, refuse } from "./check-internal.js";
import type { LedgerEntry } from "./ledger.js";
import { bodyDiagnostics } from "./state-body.js";
import { openState, sealState } from "./state.js";
import type { SealedKey, StateExpect } from "./state.js";
import { nonEmpty, stateInvalid, unknownFields } from "./state-shape.js";

export const SPARX_STATE_FIELDS = Object.freeze(["baselines", "bindings", "format", "keys", "recordBindings"] as const);

export interface SparxStateBody {
  readonly format: typeof CODEC_STATE_FORMAT;
  readonly bindings: readonly LedgerEntry[];
  readonly baselines: readonly Baseline[];
  readonly keys: readonly SealedKey[];
  readonly recordBindings: Readonly<Record<string, string>>;
}

export interface SparxStateSeal {
  readonly codec: string;
  readonly version: string;
  readonly bindings: readonly LedgerEntry[];
  readonly baselines: readonly Baseline[];
  readonly recordBindings?: Readonly<Record<string, string>>;
}

export type SparxSealedState = { readonly status: "ok"; readonly state: CodecState } | Refused;
export type SparxOpenedState = { readonly status: "ok"; readonly body: SparxStateBody } | Refused;

const SPARX_CODECS = Object.freeze(["oef", "xmi"] as const);
const SEAL_FIELDS = Object.freeze(["baselines", "bindings", "codec", "recordBindings", "version"] as const);

// Every sparx body fault under `path`: a field outside the sparx set is
// refused, sealed keys must stay the spine's empty seal field (they carry no
// sparx data), the record bindings are the sparx identifier map, then the spine
// body rules apply to the bindings, baselines and format.
export function validateSparxStateBody(value: unknown, path: string): CodecDiagnostic[] {
  if (!isRecord(value)) return [stateInvalid(path, "the sparx state payload is a canonical JSON object")];
  const diagnostics: CodecDiagnostic[] = [];
  unknownFields(value, SPARX_STATE_FIELDS, path, diagnostics);
  if (value.keys !== undefined && (!Array.isArray(value.keys) || value.keys.length > 0)) {
    diagnostics.push(stateInvalid(`${path}.keys`, "a sparx state seals no execution keys"));
  }
  if (value.recordBindings !== undefined && !isRecord(value.recordBindings)) {
    diagnostics.push(stateInvalid(`${path}.recordBindings`, "record bindings map a binding key to a record ref"));
  } else if (isRecord(value.recordBindings)) {
    for (const [bindingKey, ref] of Object.entries(value.recordBindings)) {
      const at = `${path}.recordBindings[${JSON.stringify(bindingKey)}]`;
      nonEmpty(bindingKey, at, diagnostics);
      nonEmpty(ref, at, diagnostics);
    }
  }
  diagnostics.push(...bodyDiagnostics(value, path).filter((d) => d.path !== `${path}.keys` && d.path !== `${path}.recordBindings`));
  if (diagnostics.length === 0) {
    const { baselines, bindings } = value as unknown as SparxStateBody;
    if (baselines.length > 1) {
      diagnostics.push(stateInvalid(`${path}.baselines`, "a sparx state carries at most one lineage baseline"));
    } else if (bindings.some((entry) => entry.viewId !== baselines[0]?.viewId)) {
      diagnostics.push(stateInvalid(`${path}.bindings`, "all bindings belong to the baseline view"));
    }
  }
  // Both validators name an unknown field once; a repeat is one fault, not two.
  return diagnostics.filter((d, i) => diagnostics.findIndex((o) => o.path === d.path && o.message === d.message) === i);
}

// Checks the public seal shape before projecting it into the spine body.
export function sealSparxState(seal: SparxStateSeal): SparxSealedState {
  if (!isRecord(seal)) return refuse([stateInvalid("state", "a sparx state seal is an object")]);
  const diagnostics: CodecDiagnostic[] = [];
  unknownFields(seal, SEAL_FIELDS, "state", diagnostics);
  if (diagnostics.length > 0) return refuse(diagnostics);
  const body: SparxStateBody = { format: CODEC_STATE_FORMAT, keys: [], recordBindings: seal.recordBindings ?? {}, bindings: seal.bindings, baselines: seal.baselines };
  const bodyFaults = validateSparxStateBody(body, "state.payload");
  if (bodyFaults.length > 0) return refuse(bodyFaults);
  return sealState({ codec: seal.codec, version: seal.version, body });
}

// Opens a sealed state for a sparx codec and narrows its body to the sparx
// shape: integrity and spine rules first, then the closed sparx field set.
export function openSparxState(state: unknown, expect: StateExpect): SparxOpenedState {
  const opened = openState(state, expect);
  if (opened.status !== "ok") return opened;
  if (!(SPARX_CODECS as readonly string[]).includes(expect.codec)) {
    return refuse([stateInvalid("state.codec", "a sparx state belongs to the oef or xmi codec")]);
  }
  const diagnostics = validateSparxStateBody(opened.body, "state.payload");
  if (diagnostics.length > 0) return refuse(diagnostics);
  const body: SparxStateBody = { format: CODEC_STATE_FORMAT, keys: opened.body.keys, recordBindings: opened.body.recordBindings, bindings: opened.body.bindings, baselines: opened.body.baselines };
  return { status: "ok", body: Object.freeze(body) };
}
