// engram.codec-port/0.1 — the formal round-trip gate (`gate-pivot`, lot P8).
// Design: NOTE-diagram-pivot.r5.md §8 level 1 (P8 tests the gate on fakes and
// planted codecs: it proves the gate, not a codec), r4 §7.4 (G1 to G3 fix
// `pivot`; G1 runs without `state` for `full`, so a codec declaring `full` that
// needs its state fails), r2 §4 (G1: document and view byte-equal with an empty
// change list; G2: a scripted move is listed, never applied; G3: tamper reads
// `unverified`, never a silent match), r2 §6 P8 (a codec failing on its ontology
// is an export, with its `R` ids) and r3 guarantee 8 (a codec failing G1 cannot
// declare a `pivot` above `none` nor the direction `import`).
// The engine reads no file, no network and no host module. It is total: a codec
// that throws fails its case, it never throws, and two runs give byte-equal
// verdicts in the frozen G1, G2, G3 order.
import type { CodecPort } from "./port-surface.js";
import type { Change, ImportResult } from "./port-change.js";
import type { BaselineBytes, CodecDescriptor, CodecDiagnostic, CodecDirection, CodecRequest, CodecState, Diags, PivotClass } from "./port.js";
import { CODEC_DIRECTIONS, PIVOT_CLASSES } from "./port.js";
import { tryCanonicalBytes } from "../ontology-guardian/canonical.js";
import { deepFreeze, invalid } from "./check-internal.js";
import { compareCodePoints, sortDiagnostics } from "./order.js";

export const GATE_CASES = Object.freeze(["G1", "G2", "G3"] as const);
export type GateCase = (typeof GATE_CASES)[number];
/** Every fault the corpus may plant, in code-point order. */
export const TAMPER_FAULTS = Object.freeze(["binding-removed", "carrier-stripped", "digest-altered"] as const);
export type TamperFault = (typeof TAMPER_FAULTS)[number];

/** The two entries the gate calls: a codec's write and its read. */
export type GateCodec = Pick<CodecPort, "exportFiles" | "importFile">;

/** `ontology` holds the `R` ids the codec declares; `codec` its write and read. */
export interface GateSubject { readonly descriptor: CodecDescriptor; readonly ontology: readonly string[]; readonly codec: GateCodec }

export interface GateCorpus {
  /** The `R` ids the neutral corpus exercises, the request it writes, and the
   * document and view texts (with their digests) the read must return. */
  readonly rows: readonly string[]; readonly request: CodecRequest; readonly baselines: readonly BaselineBytes[];
  /** The prior state of a `partial` codec; a `full` one never reads with it. */
  readonly state?: CodecState;
  /** G2: the tool's scripted edit and the list it must be read back as. */
  readonly script?: { readonly bytes: (written: Uint8Array) => Uint8Array | undefined; readonly changes: readonly Change[] };
  /** G3: the tampered copies, one per fault the codec can plant. */
  readonly tamper?: (written: Uint8Array, fault: TamperFault) => Uint8Array | undefined;
}

/** `changes` is the list the case read: empty at G1, the scripted one at G2. */
export interface GateCaseResult {
  readonly case: GateCase; readonly status: "passed" | "failed" | "absent"; readonly diagnostics: Diags;
  readonly changes?: readonly Change[];
}

/** `directions` holds `import` only when every case passed (guarantee 8). */
export interface GateVerdict {
  readonly status: "ok" | "refused"; readonly pivot: PivotClass; readonly directions: readonly CodecDirection[];
  readonly cases: readonly GateCaseResult[]; readonly diagnostics: Diags;
}

const result = (one: GateCase, status: "passed" | "failed" | "absent", diagnostics: Diags = [], changes?: readonly Change[]): GateCaseResult =>
  ({ case: one, status, diagnostics, ...(changes === undefined ? {} : { changes }) });

const mismatch = (path: string, message: string): CodecDiagnostic => ({ kind: "unverified", code: "codec-carrier-mismatch", path, message });
const missing = (path: string, message: string): CodecDiagnostic => ({ kind: "refused", code: "codec-input-missing", path, message });
const absent = (one: GateCase): GateCaseResult => result(one, "absent");

/** Two detached values are equal when their RFC 8785 texts are. */
const same = (left: unknown, right: unknown): boolean => { const one = tryCanonicalBytes(left); return one !== null && one === tryCanonicalBytes(right); };

/** Closed order and declared set: `import` only when the class is not `none`. */
const directions = (declared: readonly CodecDirection[], pivot: PivotClass): readonly CodecDirection[] =>
  Object.freeze(CODEC_DIRECTIONS.filter((one) => declared.includes(one) && (one !== "import" || pivot !== "none")));

/** r4 §7.4: G1 runs without state for `full`; a `partial` codec reads with its own. */
const stateOf = (descriptor: CodecDescriptor, corpus: GateCorpus): CodecState | undefined => (descriptor.pivot === "full" ? undefined : corpus?.state);

function write(subject: GateSubject, request: CodecRequest): { readonly bytes: Uint8Array | null; readonly diagnostics: Diags } {
  try {
    const out = subject.codec.exportFiles(request);
    if (out.status !== "ok") return { bytes: null, diagnostics: out.diagnostics };
    const file = out.files[0];
    return file === undefined ? { bytes: null, diagnostics: [missing("files", "the export wrote no file")] } : { bytes: file.bytes, diagnostics: [] };
  } catch {
    return { bytes: null, diagnostics: [invalid("", "the export threw")] };
  }
}

function read(subject: GateSubject, state: CodecState | undefined, bytes: Uint8Array): ImportResult {
  try {
    return subject.codec.importFile({ codec: subject.descriptor.id, bytes, ...(state === undefined ? {} : { state }) });
  } catch {
    return { status: "unverified", changeList: null, diagnostics: [invalid("", "the import threw")] };
  }
}

/** The list and baselines a verified read returned, or null when it returned none. */
const verified = (outcome: ImportResult): { readonly changes: readonly Change[]; readonly baselines: readonly BaselineBytes[] } | null => {
  if (outcome.status === "unverified" || outcome.status === "refused") return null;
  const list = outcome.changeList;
  return list === null || list === undefined || !Array.isArray(list.changes) ? null : { changes: list.changes, baselines: list.baselines };
};

function caseG1(subject: GateSubject, corpus: GateCorpus, written: Uint8Array | null, refusals: Diags): GateCaseResult {
  if (written === null) return result("G1", "failed", refusals);
  const outcome = read(subject, stateOf(subject.descriptor, corpus), written);
  const list = verified(outcome);
  if (list === null) return result("G1", "failed", outcome.diagnostics.length > 0 ? outcome.diagnostics : [mismatch("", "the read did not verify")]);
  if (list.changes.length > 0) return result("G1", "failed", [mismatch("changes", "the untouched file returned a change")], list.changes);
  if (!same(list.baselines, corpus?.baselines)) return result("G1", "failed", [mismatch("baselines", "the document or the view differs from the one written")], list.changes);
  return result("G1", "passed", [], list.changes);
}

function caseG2(subject: GateSubject, corpus: GateCorpus, written: Uint8Array | null): GateCaseResult {
  if (written === null) return absent("G2");
  const script = corpus?.script;
  if (script === undefined) return result("G2", "failed", [missing("script", "no scripted edit to gate G2")]);
  let edited: Uint8Array | undefined;
  try { edited = script.bytes(written); } catch { edited = undefined; }
  if (edited === undefined) return result("G2", "failed", [missing("script.bytes", "the script produced no bytes")]);
  const list = verified(read(subject, stateOf(subject.descriptor, corpus), edited));
  if (list === null || list.changes.length === 0 || !same(list.changes, script.changes)) {
    return result("G2", "failed", [mismatch("changes", "the change list is not the one the tool made")], list?.changes);
  }
  return result("G2", "passed", [], list.changes);
}

function caseG3(subject: GateSubject, corpus: GateCorpus, written: Uint8Array | null): GateCaseResult {
  if (written === null) return absent("G3");
  const tamper = corpus?.tamper;
  if (tamper === undefined) return result("G3", "failed", [missing("tamper", "no tampered copy to gate G3")]);
  const faults: CodecDiagnostic[] = [];
  let planted = 0;
  for (const fault of TAMPER_FAULTS) {
    let bytes: Uint8Array | undefined;
    try { bytes = tamper(written, fault); } catch { bytes = undefined; }
    if (bytes === undefined) continue;
    planted += 1;
    const status = read(subject, stateOf(subject.descriptor, corpus), bytes).status;
    if (status === "clean" || status === "changed") faults.push(mismatch(`tamper.${fault}`, "a tampered file matched silently"));
  }
  if (faults.length > 0) return result("G3", "failed", faults);
  return planted === 0 ? result("G3", "failed", [missing("tamper", "no fault could be planted")]) : result("G3", "passed");
}

function ontologyOf(subject: GateSubject, corpus: GateCorpus): readonly CodecDiagnostic[] {
  const declared: readonly string[] = Array.isArray(subject?.ontology) ? subject.ontology : [];
  const aside = (Array.isArray(corpus?.rows) ? [...new Set(corpus.rows)] : []).filter((row) => !declared.includes(row)).sort(compareCodePoints);
  return aside.length === 0 ? [] : [{ kind: "refused", code: "graph-codec-out-of-scope", path: "ontology", message: `outside the codec's declared ontology: ${aside.join(", ")}` }];
}

const refused = (diagnostics: Diags, cases?: readonly GateCaseResult[]): GateVerdict =>
  deepFreeze({ status: "refused", pivot: "none", directions: directions(["export"], "none"), cases: cases ?? GATE_CASES.map(absent), diagnostics: sortDiagnostics(diagnostics) }) as GateVerdict;

/** Runs G1 to G3 on one planted codec and returns the class they fix. */
export function runGate(subject: GateSubject, corpus: GateCorpus): GateVerdict {
  const { descriptor, codec } = subject ?? ({} as GateSubject);
  const usable = typeof descriptor?.id === "string" && typeof codec?.exportFiles === "function" && typeof codec?.importFile === "function"
    && (PIVOT_CLASSES as readonly unknown[]).includes(descriptor.pivot);
  if (!usable) return refused([invalid("", "a gate subject carries a descriptor with a pivot and a codec")]);
  const aside = ontologyOf(subject, corpus);
  if (aside.length > 0) return refused(aside);
  const declared: readonly CodecDirection[] = Array.isArray(descriptor.directions) ? descriptor.directions : [];
  if (descriptor.pivot === "none") return deepFreeze({ status: "ok", pivot: "none", directions: directions(declared, "none"), cases: GATE_CASES.map(absent), diagnostics: [] }) as GateVerdict;
  const written = write(subject, corpus?.request);
  const cases = [caseG1(subject, corpus, written.bytes, written.diagnostics), caseG2(subject, corpus, written.bytes), caseG3(subject, corpus, written.bytes)];
  if (cases.some((one) => one.status === "failed")) return refused(cases.flatMap((one) => [...one.diagnostics]), cases);
  return deepFreeze({ status: "ok", pivot: descriptor.pivot, directions: directions(declared, descriptor.pivot), cases, diagnostics: [] }) as GateVerdict;
}
