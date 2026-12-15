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
// Hostile inputs close the same way (REVIEW-P8-r3): the subject and corpus are
// read once into a local snapshot and their lists are snapshot arrays, so a
// hidden key, a lying array method or an accessor that changes its answer
// cannot pass validation; bytes a script or tamper callback returns are
// copied inside the guarded call, so a detached or shared buffer closes its
// case instead of throwing here or reaching the codec as the retained buffer.
import type { CodecPort } from "./port-surface.js"; import type { Change } from "./port-change.js";
import type { BaselineBytes, CodecDescriptor, CodecDiagnostic, CodecDirection, CodecRequest, CodecState, Diags, PivotClass } from "./port.js";
import { CODEC_DIRECTIONS, PIVOT_CLASSES } from "./port.js";
import { tryCanonicalBytes } from "../ontology-guardian/canonical.js";
import { deepFreeze, invalid, missing } from "./check-internal.js";
import { compareCodePoints, sortDiagnostics } from "./order.js";
import { attempt, detection, exported, failure, mismatch, snapshotArray, snapshotObject, type Attempt, type ExportCheck } from "./gate-check.js"; export { snapshotArray };

export const GATE_CASES = Object.freeze(["G1", "G2", "G3"] as const); export type GateCase = (typeof GATE_CASES)[number];
/** Every fault the corpus may plant, in code-point order. */
export const TAMPER_FAULTS = Object.freeze(["binding-removed", "carrier-stripped", "digest-altered"] as const); const arrSort = Array.prototype.sort; export type TamperFault = (typeof TAMPER_FAULTS)[number];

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
export interface GateCaseResult { readonly case: GateCase; readonly status: "passed" | "failed" | "absent"; readonly diagnostics: Diags;
  readonly changes?: readonly Change[];
}

/** `directions` holds `import` only when every case passed (guarantee 8). */
export interface GateVerdict { readonly status: "ok" | "refused"; readonly pivot: PivotClass; readonly directions: readonly CodecDirection[];
  readonly cases: readonly GateCaseResult[]; readonly diagnostics: Diags;
}

const result = (one: GateCase, status: "passed" | "failed" | "absent", diagnostics: Diags = [], changes?: readonly Change[]): GateCaseResult => ({ case: one, status, diagnostics: sortDiagnostics(diagnostics), ...(changes === undefined ? {} : { changes }) }); const absent = (one: GateCase): GateCaseResult => result(one, "absent");
/** Two detached values are equal when their RFC 8785 texts are. */
const same = (left: unknown, right: unknown): boolean => { const one = tryCanonicalBytes(left); return one !== null && one === tryCanonicalBytes(right); };
const has = (values: readonly unknown[], wanted: unknown): boolean => { for (let i = 0; i < values.length; i += 1) if (values[i] === wanted) return true; return false; };
const stringsOf = (values: readonly unknown[]): string[] => { const out: string[] = []; for (let i = 0; i < values.length; i += 1) { const one = values[i]; if (typeof one === "string" && !has(out, one)) out.push(one); } return out; };
const sortedStrings = (values: readonly string[]): string[] => { const out: string[] = []; for (let i = 0; i < values.length; i += 1) out.push(values[i]!); arrSort.call(out, compareCodePoints); return out; };
const absentFrom = (from: readonly string[], to: readonly string[]): string[] => { const out: string[] = []; for (let i = 0; i < from.length; i += 1) if (!has(to, from[i]!)) out.push(from[i]!); return sortedStrings(out); };

/** Closed order and declared set: `import` only when the class is not `none`. */
const directions = (declared: readonly unknown[], pivot: PivotClass): readonly CodecDirection[] => { const out: CodecDirection[] = []; for (let i = 0; i < CODEC_DIRECTIONS.length; i += 1) { const one = CODEC_DIRECTIONS[i]!; if (has(declared, one) && (one !== "import" || pivot !== "none")) out.push(one); } return Object.freeze(out); };

/** A case's own copy of the written bytes: `Uint8Array.from`, never `slice`
 * (a `Buffer` slice shares memory, so a scribbling callback would zero the
 * export), or null when the export wrote nothing (M3) or the copy throws. */
const copyOf = (bytes: Uint8Array | null): Uint8Array | null => { try { return bytes === null ? null : Uint8Array.from(bytes); } catch { return null; } };

/** What one gate run reads, taken once from the subject and the corpus. */
interface GateInputs { readonly id: string; readonly pivot: PivotClass; readonly declared: readonly unknown[];
  readonly exportFiles: GateCodec["exportFiles"]; readonly importFile: GateCodec["importFile"];
  readonly ontology: readonly unknown[]; readonly rows: readonly unknown[]; readonly baselines: readonly unknown[];
  readonly request: unknown; readonly state: CodecState | undefined; readonly scriptBytes: unknown;
  readonly scriptChanges: readonly unknown[]; readonly tamper: unknown;
}

/** The subject and corpus read once each into a snapshot, or null when the
 * subject carries no usable descriptor and codec (r3: an accessor that
 * changes its answer, a hidden array method or a non-array list closes the
 * gate instead of passing validation). */
function inputsOf(subject: unknown, corpus: unknown): GateInputs | null { const { descriptor, ontology, codec } = (subject ?? {}) as GateSubject; const { rows, request, baselines, state, script, tamper } = (corpus ?? {}) as GateCorpus;
  const { id, pivot, directions: declaredRows } = (descriptor ?? {}) as CodecDescriptor;
  const exportFiles: unknown = (codec as GateCodec | null | undefined)?.exportFiles; const importFile: unknown = (codec as GateCodec | null | undefined)?.importFile;
  const scriptBytes: unknown = script?.bytes; const scriptChanges = snapshotArray(script?.changes) ?? [];
  const ontologyList = snapshotArray(ontology); const rowList = snapshotArray(rows); const declared = snapshotArray(declaredRows); const baselineList = snapshotArray(baselines);
  const stateCopy = state === undefined ? undefined : snapshotObject(state);
  if (!has(PIVOT_CLASSES, pivot) || typeof id !== "string" || typeof exportFiles !== "function" || typeof importFile !== "function") return null; if (ontologyList === null || rowList === null || declared === null || baselineList === null || stateCopy === null) return null;
  return { id, pivot: pivot as PivotClass, declared, exportFiles: exportFiles as GateCodec["exportFiles"], importFile: importFile as GateCodec["importFile"], ontology: ontologyList, rows: rowList, baselines: baselineList, request, state: stateCopy as unknown as CodecState | undefined, scriptBytes, scriptChanges, tamper };
}

/** A read of one file, on the state the descriptor allows: r4 §7.4, G1 runs
 * without state for `full` while a `partial` codec reads with its own copy,
 * and `bytes` is always the calling case's own copy (M3). */
function readOf(inputs: GateInputs, bytes: Uint8Array): Attempt { const state = inputs.pivot === "full" || inputs.state === undefined ? undefined : { ...inputs.state };
  return attempt(() => inputs.importFile({ codec: inputs.id, bytes, ...(state === undefined ? {} : { state }) }));
}

function caseG1(inputs: GateInputs, written: Uint8Array | null, refusals: Diags): GateCaseResult { if (written === null) return result("G1", "failed", refusals);
  const outcome = readOf(inputs, written); const facts = outcome.kind === "status" ? outcome.facts : null;
  if (facts === null || facts.changes === null) return result("G1", "failed", failure(outcome));
  if (facts.changes.length > 0) return result("G1", "failed", [mismatch("changes", "the untouched file returned a change")], facts.changes);
  if (!same(facts.baselines, inputs.baselines)) return result("G1", "failed", [mismatch("baselines", "the document or the view differs from the one written")], facts.changes);
  return result("G1", "passed", [], facts.changes); }

function caseG2(inputs: GateInputs, written: Uint8Array | null): GateCaseResult { if (written === null) return absent("G2");
  if (inputs.scriptBytes === undefined) return result("G2", "failed", [missing("script", "no scripted edit to gate G2")]);
  let out: Uint8Array | undefined; try { const raw = (inputs.scriptBytes as (written: Uint8Array) => Uint8Array | undefined)(Uint8Array.from(written)); out = raw instanceof Uint8Array ? Uint8Array.from(raw) : undefined; } catch { out = undefined; }
  if (out === undefined) return result("G2", "failed", [missing("script.bytes", "the script produced no bytes")]);
  const outcome = readOf(inputs, out); const changes = outcome.kind === "status" ? outcome.facts.changes : null;
  if (changes === null || changes.length === 0 || !same(changes, inputs.scriptChanges)) { return result("G2", "failed", [mismatch("changes", "the change list is not the one the tool made")], changes ?? undefined);
  }
  return result("G2", "passed", [], changes); }

function caseG3(inputs: GateInputs, written: Uint8Array | null): GateCaseResult { if (written === null) return absent("G3");
  if (inputs.tamper === undefined) return result("G3", "failed", [missing("tamper", "no tampered copy to gate G3")]);
  const tamper = inputs.tamper as (written: Uint8Array, fault: TamperFault) => Uint8Array | undefined; const faults: CodecDiagnostic[] = []; let planted = 0;
  for (const fault of TAMPER_FAULTS) {
    let out: Uint8Array | undefined; try { const raw = tamper(Uint8Array.from(written), fault); out = raw instanceof Uint8Array ? Uint8Array.from(raw) : undefined; } catch { out = undefined; }
    if (out === undefined) continue;
    planted += 1; const faulted = detection(`tamper.${fault}`, readOf(inputs, out));
    if (faulted !== null) faults.push(faulted);
  }
  if (faults.length > 0) return result("G3", "failed", faults); return planted === 0 ? result("G3", "failed", [missing("tamper", "no fault could be planted")]) : result("G3", "passed");
}

/** Both directions of the ontology: a row the codec omits, and one it never proves. */
function ontologyOf(inputs: GateInputs): readonly CodecDiagnostic[] { const declared = stringsOf(inputs.ontology); const exercised = stringsOf(inputs.rows);
  const aside = absentFrom(exercised, declared); const unproven = absentFrom(declared, exercised);
  const found: CodecDiagnostic[] = []; if (aside.length > 0) found.push({ kind: "refused", code: "graph-codec-out-of-scope", path: "ontology", message: `outside the codec's declared ontology: ${aside.join(", ")}` });
  if (unproven.length > 0) found.push({ kind: "refused", code: "codec-projection-incomplete", path: "ontology", message: `unproven by the corpus: ${unproven.join(", ")}` });
  return found;
}

const refused = (diagnostics: Diags, cases?: readonly GateCaseResult[]): GateVerdict => deepFreeze({ status: "refused", pivot: "none", directions: directions(["export"], "none"), cases: cases ?? GATE_CASES.map(absent), diagnostics: sortDiagnostics(diagnostics) }) as GateVerdict;

/** Runs G1 to G3 on one planted codec and returns the class they fix. */
export function runGate(subject: GateSubject, corpus: GateCorpus): GateVerdict { let inputs: GateInputs | null = null;
  try { inputs = inputsOf(subject, corpus); } catch { inputs = null; }
  if (inputs === null) return refused([invalid("", "a gate subject carries a descriptor with a pivot and a codec")]);
  const aside = ontologyOf(inputs); if (aside.length > 0) return refused(aside);
  if (inputs.pivot === "none") return deepFreeze({ status: "ok", pivot: "none", directions: directions(inputs.declared, "none"), cases: GATE_CASES.map(absent), diagnostics: [] }) as GateVerdict;
  const written: ExportCheck = exported(() => inputs.exportFiles(inputs.request as CodecRequest)); const bytes = written.ok ? written.bytes : null; const refusals: Diags = written.ok ? [] : written.diagnostics;
  const cases = [caseG1(inputs, copyOf(bytes), refusals), caseG2(inputs, copyOf(bytes)), caseG3(inputs, copyOf(bytes))];
  let failed = false; for (let i = 0; i < cases.length; i += 1) if (cases[i]!.status === "failed") failed = true;
  if (failed) { const diagnostics: CodecDiagnostic[] = []; for (let i = 0; i < cases.length; i += 1) { const one = cases[i]!.diagnostics; for (let j = 0; j < one.length; j += 1) diagnostics.push(one[j]!); } return refused(diagnostics, cases); }
  return deepFreeze({ status: "ok", pivot: inputs.pivot, directions: directions(inputs.declared, inputs.pivot), cases, diagnostics: [] }) as GateVerdict;
}
