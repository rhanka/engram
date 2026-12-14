// engram.codec-port/0.1 — the qualification registry (lot P8, r2 §6 P8 row).
// Design: r2 §6 (a codec failing on its ontology is listed as an export, with
// its `R` ids) and r3 guarantee 8 (a codec failing G1 cannot declare a `pivot`
// above `none` nor the direction `import`). A record is what a host may
// publish: the class the gate proved, never the one the descriptor asked for.
// The `R` inventory is closed at `R01` to `R28` (m2), and the record carries the
// gate's diagnostics, so a class the corpus could not prove names its unproven
// ids instead of publishing them as qualified (M2).
import type { CodecDirection, Diags, PivotClass, Refused } from "./port.js";
import type { GateCaseResult, GateCorpus, GateSubject } from "./gate.js";
import { runGate } from "./gate.js";
import { compareCodePoints } from "./order.js";
import { deepFreeze, invalid, refuse } from "./check-internal.js";

/** The closed `R` id inventory of the diagram ontology (r2 §2): `R01` to `R28`. */
export const ONTOLOGY_ROWS: readonly string[] = Object.freeze(
  Array.from({ length: 28 }, (_, index) => `R${String(index + 1).padStart(2, "0")}`),
);

export interface QualifiedCodec {
  readonly id: string;
  readonly contract: string;
  /** The class G1 to G3 proved: the declared one, or `none`. */
  readonly pivot: PivotClass;
  /** `import` only when the gate passed it; an export otherwise. */
  readonly directions: readonly CodecDirection[];
  /** The `R` ids the codec declared, sorted, each once: kept when export-only. */
  readonly ontology: readonly string[];
  readonly cases: readonly GateCaseResult[];
  /** Why the record is capped: a corpus leaving a declared id unproven says so. */
  readonly diagnostics: Diags;
}

export type QualificationResult = { readonly status: "ok"; readonly codec: QualifiedCodec } | Refused;

/** The declared `R` ids, sorted and distinct; a malformed list is refused. */
const ontologyOf = (subject: GateSubject): { readonly status: "ok"; readonly rows: readonly string[] } | Refused => {
  const declared = subject?.ontology;
  const known = (row: unknown): row is string => typeof row === "string" && ONTOLOGY_ROWS.includes(row);
  if (!Array.isArray(declared) || declared.length === 0 || !declared.every(known)) {
    return refuse([invalid("ontology", "ontology is a non-empty array of R ids, R01 to R28")]);
  }
  return { status: "ok", rows: Object.freeze([...new Set(declared)].sort(compareCodePoints)) };
};

/** Runs the gate and seals what it proved, with the ontology it was given. */
export function qualifyCodec(subject: GateSubject, corpus: GateCorpus): QualificationResult {
  const descriptor = subject?.descriptor;
  if (typeof descriptor?.id !== "string") return refuse([invalid("", "a qualified codec carries a descriptor")]);
  const ontology = ontologyOf(subject);
  if (ontology.status !== "ok") return ontology;
  const verdict = runGate(subject, corpus);
  const codec: QualifiedCodec = {
    id: descriptor.id,
    contract: String(descriptor.contract),
    pivot: verdict.pivot,
    directions: [...verdict.directions],
    ontology: [...ontology.rows],
    cases: verdict.cases,
    diagnostics: [...verdict.diagnostics],
  };
  return { status: "ok", codec: deepFreeze(codec) };
}

export interface QualificationRegistry {
  readonly register: (subject: GateSubject, corpus: GateCorpus) => QualificationResult;
  readonly resolve: (id: string) => QualificationResult;
  readonly list: () => readonly QualifiedCodec[];
}

/** One record per codec id; the published list is frozen and code-point sorted. */
export function createQualificationRegistry(): QualificationRegistry {
  const codecs = new Map<string, QualifiedCodec>();
  return {
    register(subject, corpus) {
      const qualified = qualifyCodec(subject, corpus);
      if (qualified.status !== "ok") return qualified;
      const id = qualified.codec.id;
      if (codecs.has(id)) return refuse([{ kind: "refused", code: "codec-duplicate", message: `codec already qualified: ${id}`, path: "codec" }]);
      codecs.set(id, qualified.codec);
      return qualified;
    },
    resolve(id) {
      const found = codecs.get(id);
      return found === undefined
        ? refuse([{ kind: "refused", code: "codec-unknown", message: `unknown codec: ${id}`, path: "codec" }])
        : { status: "ok", codec: found };
    },
    list() {
      return Object.freeze([...codecs.values()].sort((left, right) => compareCodePoints(left.id, right.id)));
    },
  };
}
