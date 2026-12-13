// engram.diagram-change-list/0.2.0 — the baseline a diff trusts (P5).
// Design: r5 §3 (pinned provenance, verified texts, `codec-baseline`), r5 §4
// (`ChangeList.baselines` carries the verified texts). The carrier is verified
// before a byte of it is read: a failing verified digest, a missing baseline or
// a prior state naming other digests leave the list `unverified`, and a read
// that cannot be placed in the baseline's frame is refused. What the carrier
// states is read in `diff-facts`.
import type { BaselineBytes, CodecDiagnostic, CodecState } from "./port.js";
import type { ImportResult } from "./port-change.js";
import type { PivotCarrier } from "./carrier-types.js";
import { verifyDiffCarrier } from "./diff-carrier.js";
import type { LedgerEntry } from "./ledger.js";
import { invalid, isRecord } from "./check-internal.js";
import { openState } from "./state.js";
import { sortDiagnostics } from "./order.js";
import { readFacts } from "./diff-facts.js";
import type { BaselineFacts } from "./diff-facts.js";
import type { Observation } from "./observation.js";

export interface DiffSection {
  readonly sectionId: string;
  /** The verified baseline carrier of this section: the bytes a codec wrote. */
  readonly carrier: unknown;
  /** Style tokens by occurrence key; a pivot carries none, so optional. */
  readonly styles?: Readonly<Record<string, string>>;
  /** Parent occurrence keys by child occurrence key; absent entries are roots. */
  readonly parents?: Readonly<Record<string, string>>;
}

export interface DiffBaseline extends BaselineFacts {
  readonly carrier: PivotCarrier;
  readonly styles: ReadonlyMap<string, string>;
  readonly parents: ReadonlyMap<string, string>;
  readonly bytes: BaselineBytes;
}

type Unverified = Extract<ImportResult, { readonly changeList: null }>;

export type BaselineRead =
  | { readonly status: "ok"; readonly baseline: DiffBaseline }
  | Unverified;

function verdict(status: "refused" | "unverified", diagnostics: readonly CodecDiagnostic[]): Unverified {
  return { status, changeList: null, diagnostics: sortDiagnostics(diagnostics) };
}

function stateBindings(
  state: CodecState | undefined,
  codec: string,
  sectionId: string,
  carrier: PivotCarrier,
): { readonly status: "ok"; readonly bindings: readonly LedgerEntry[] } | Unverified {
  if (state === undefined) return { status: "ok", bindings: [] };
  if (!isRecord(state)) return verdict("refused", [invalid("state", "a codec state is an object")]);
  const opened = openState(state, { codec, version: typeof state.version === "string" ? state.version : "" }, true);
  if (opened.status !== "ok") return verdict("refused", opened.diagnostics);
  const prior = opened.body.baselines.find((entry) => entry.sectionId === sectionId);
  if (prior === undefined) {
    return verdict("unverified", [{
      kind: "unverified", code: "codec-carrier-missing", path: "state.payload.baselines",
      message: `the prior state has no baseline for ${sectionId}`,
    }]);
  }
  const same = prior.viewId === carrier.viewId
    && prior.documentDigest === carrier.documentDigest
    && prior.projectionDigest === carrier.projectionDigest
    && prior.semanticDigest === carrier.semanticDigest
    && prior.viewDigest === carrier.viewDigest;
  if (same) return { status: "ok", bindings: opened.body.bindings };
  return verdict("unverified", [{
    kind: "unverified", code: "codec-carrier-mismatch", path: "state.payload.baselines",
    message: "the prior state names other baseline digests than the carrier carries",
  }]);
}

function bytesOf(sectionId: string, carrier: PivotCarrier): BaselineBytes {
  return {
    sectionId,
    viewId: carrier.viewId,
    documentDigest: carrier.documentDigest,
    projectionDigest: carrier.projectionDigest,
    semanticDigest: carrier.semanticDigest,
    viewDigest: carrier.viewDigest,
    semantic: carrier.semantic,
    view: carrier.view,
  };
}

function codecMismatch(path: string, actual: string, expected: string): Unverified {
  return verdict("unverified", [{
    kind: "unverified", code: "codec-carrier-mismatch", path,
    message: `codec ${actual} differs from the requested codec ${expected}`,
  }]);
}

/** Reads one section's baseline against the observation it must explain. */
export function readDiffBaseline(
  section: DiffSection,
  observation: Observation,
  codec: string,
  state?: CodecState,
): BaselineRead {
  if (observation.codec !== codec) return codecMismatch("observation.codec", observation.codec, codec);
  const verified = verifyDiffCarrier(section.carrier);
  if (verified.status !== "ok") return verdict("unverified", verified.diagnostics);
  const carrier = verified.carrier;
  if (carrier.codec !== codec) return codecMismatch("carrier.codec", carrier.codec, codec);
  if (carrier.frame !== observation.frame) {
    return verdict("refused", [{
      kind: "refused", code: "codec-frame-unsupported", path: "observation.frame",
      message: `${observation.frame} is not the baseline frame ${carrier.frame}`,
    }]);
  }
  if (carrier.viewId !== observation.viewId) {
    return verdict("refused", [invalid("observation.viewId", "the observation draws another view than the baseline")]);
  }
  const prior = stateBindings(state, codec, section.sectionId, carrier);
  if (prior.status !== "ok") return prior;
  const read = readFacts(carrier, carrier.ledger ?? prior.bindings);
  if (read.status !== "ok") return verdict(read.status, read.diagnostics);
  return {
    status: "ok",
    baseline: {
      carrier,
      ...read.facts,
      styles: new Map<string, string>(Object.entries(section.styles ?? {})),
      parents: new Map<string, string>(Object.entries(section.parents ?? {})),
      bytes: bytesOf(section.sectionId, carrier),
    },
  };
}
