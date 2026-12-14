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
// verdicts in the frozen G1, G2, G3 order. Every structure a codec returns is
// checked in `gate-check.ts` before the gate reads it (REVIEW-P8-r2 B1, M1), every
// case gets its own `Uint8Array.from` copy of the bytes (M3: a `Buffer` slice
// would share memory), only a genuine `unverified` read is
// tamper detection (M1), a corpus that leaves a declared `R` id unexercised caps
// the codec (M2), and case diagnostics are ordered like the aggregate (m1).
import type { CodecPort } from "./port-surface.js";
import type { Change } from "./port-change.js";
import type { BaselineBytes, CodecDescriptor, CodecDiagnostic, CodecDirection, CodecRequest, CodecState, Diags, PivotClass } from "./port.js";
import { CODEC_DIRECTIONS, PIVOT_CLASSES } from "./port.js";
import { tryCanonicalBytes } from "../ontology-guardian/canonical.js";
import { deepFreeze, invalid, missing } from "./check-internal.js";
import { compareCodePoints, sortDiagnostics } from "./order.js";
import { attempt, detection, exported, failure, mismatch, type Attempt, type ExportCheck } from "./gate-check.js";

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

const result = (one: GateCase, status: "passed" | "failed" | "absent", diagnostics: Diags = [], changes?: readonly Change[]): GateCaseResult => ({ case: one, status, diagnostics: sortDiagnostics(diagnostics), ...(changes === undefined ? {} : { changes }) });

const absent = (one: GateCase): GateCaseResult => result(one, "absent");

/** Two detached values are equal when their RFC 8785 texts are. */
const same = (left: unknown, right: unknown): boolean => { const one = tryCanonicalBytes(left); return one !== null && one === tryCanonicalBytes(right); };

/** Closed order and declared set: `import` only when the class is not `none`. */
const directions = (declared: readonly CodecDirection[], pivot: PivotClass): readonly CodecDirection[] => Object.freeze(CODEC_DIRECTIONS.filter((one) => declared.includes(one) && (one !== "import" || pivot !== "none")));

/** A case's own copy of the written bytes: `Uint8Array.from`, never `slice`
 * (a `Buffer` slice shares memory, so a scribbling callback would zero the
 * export), or null when the export wrote nothing (M3). */
const copyOf = (bytes: Uint8Array | null): Uint8Array | null => (bytes === null ? null : Uint8Array.from(bytes));

/** A read of one file, on the state the descriptor allows: r4 §7.4, G1 runs
 * without state for `full` while a `partial` codec reads with its own, and
 * `bytes` is always the calling case's own copy (M3). */
function readOf(subject: GateSubject, corpus: GateCorpus, bytes: Uint8Array): Attempt {
  const state = subject.descriptor.pivot === "full" ? undefined : corpus?.state;
  return attempt(() => subject.codec.importFile({ codec: subject.descriptor.id, bytes, ...(state === undefined ? {} : { state }) }));
}

function caseG1(subject: GateSubject, corpus: GateCorpus, written: Uint8Array | null, refusals: Diags): GateCaseResult {
  if (written === null) return result("G1", "failed", refusals);
  const outcome = readOf(subject, corpus, written); const facts = outcome.kind === "status" ? outcome.facts : null;
  if (facts === null || facts.changes === null) return result("G1", "failed", failure(outcome));
  if (facts.changes.length > 0) return result("G1", "failed", [mismatch("changes", "the untouched file returned a change")], facts.changes);
  if (!same(facts.baselines, corpus?.baselines)) return result("G1", "failed", [mismatch("baselines", "the document or the view differs from the one written")], facts.changes);
  return result("G1", "passed", [], facts.changes);
}

function caseG2(subject: GateSubject, corpus: GateCorpus, written: Uint8Array | null): GateCaseResult {
  if (written === null) return absent("G2");
  const script = corpus?.script;
  if (script === undefined) return result("G2", "failed", [missing("script", "no scripted edit to gate G2")]);
  let out: unknown;
  try { out = script.bytes(Uint8Array.from(written)); } catch { out = undefined; }
  if (!(out instanceof Uint8Array)) return result("G2", "failed", [missing("script.bytes", "the script produced no bytes")]);
  const outcome = readOf(subject, corpus, out);
  const changes = outcome.kind === "status" ? outcome.facts.changes : null;
  if (changes === null || changes.length === 0 || !same(changes, script.changes)) {
    return result("G2", "failed", [mismatch("changes", "the change list is not the one the tool made")], changes ?? undefined);
  }
  return result("G2", "passed", [], changes);
}

function caseG3(subject: GateSubject, corpus: GateCorpus, written: Uint8Array | null): GateCaseResult {
  if (written === null) return absent("G3");
  const tamper = corpus?.tamper;
  if (tamper === undefined) return result("G3", "failed", [missing("tamper", "no tampered copy to gate G3")]);
  const faults: CodecDiagnostic[] = []; let planted = 0;
  for (const fault of TAMPER_FAULTS) {
    let out: unknown;
    try { out = tamper(Uint8Array.from(written), fault); } catch { out = undefined; }
    if (!(out instanceof Uint8Array)) continue;
    planted += 1;
    const faulted = detection(`tamper.${fault}`, readOf(subject, corpus, out));
    if (faulted !== null) faults.push(faulted);
  }
  if (faults.length > 0) return result("G3", "failed", faults);
  return planted === 0 ? result("G3", "failed", [missing("tamper", "no fault could be planted")]) : result("G3", "passed");
}

/** Both directions of the ontology: a row the codec omits, and one it never proves. */
function ontologyOf(subject: GateSubject, corpus: GateCorpus): readonly CodecDiagnostic[] {
  const texts = (value: unknown): readonly string[] => (Array.isArray(value) ? value.filter((one): one is string => typeof one === "string") : []);
  const declared = [...new Set(texts(subject?.ontology))]; const exercised = [...new Set(texts(corpus?.rows))];
  const aside = exercised.filter((row) => !declared.includes(row)).sort(compareCodePoints);
  const unproven = declared.filter((row) => !exercised.includes(row)).sort(compareCodePoints);
  const found: CodecDiagnostic[] = [];
  if (aside.length > 0) found.push({ kind: "refused", code: "graph-codec-out-of-scope", path: "ontology", message: `outside the codec's declared ontology: ${aside.join(", ")}` });
  if (unproven.length > 0) found.push({ kind: "refused", code: "codec-projection-incomplete", path: "ontology", message: `unproven by the corpus: ${unproven.join(", ")}` });
  return found;
}

const refused = (diagnostics: Diags, cases?: readonly GateCaseResult[]): GateVerdict => deepFreeze({ status: "refused", pivot: "none", directions: directions(["export"], "none"), cases: cases ?? GATE_CASES.map(absent), diagnostics: sortDiagnostics(diagnostics) }) as GateVerdict;

/** Runs G1 to G3 on one planted codec and returns the class they fix. */
export function runGate(subject: GateSubject, corpus: GateCorpus): GateVerdict {
  const { descriptor, codec } = subject ?? ({} as GateSubject);
  const usable = typeof descriptor?.id === "string" && typeof codec?.exportFiles === "function" && typeof codec?.importFile === "function" && (PIVOT_CLASSES as readonly unknown[]).includes(descriptor.pivot);
  if (!usable) return refused([invalid("", "a gate subject carries a descriptor with a pivot and a codec")]);
  const aside = ontologyOf(subject, corpus);
  if (aside.length > 0) return refused(aside);
  const declared: readonly CodecDirection[] = Array.isArray(descriptor.directions) ? descriptor.directions : [];
  if (descriptor.pivot === "none") return deepFreeze({ status: "ok", pivot: "none", directions: directions(declared, "none"), cases: GATE_CASES.map(absent), diagnostics: [] }) as GateVerdict;
  const written: ExportCheck = exported(() => subject.codec.exportFiles(corpus?.request));
  const bytes = written.ok ? written.bytes : null; const refusals: Diags = written.ok ? [] : written.diagnostics;
  const cases = [caseG1(subject, corpus, copyOf(bytes), refusals), caseG2(subject, corpus, copyOf(bytes)), caseG3(subject, corpus, copyOf(bytes))];
  if (cases.some((one) => one.status === "failed")) return refused(cases.flatMap((one) => [...one.diagnostics]), cases);
  return deepFreeze({ status: "ok", pivot: descriptor.pivot, directions: directions(declared, descriptor.pivot), cases, diagnostics: [] }) as GateVerdict;
}
