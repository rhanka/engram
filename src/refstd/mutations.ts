import { writeMessage } from "./encode.js";
import { digestOf } from "./oracle.js";
import { compareCodePoints } from "./record.js";
import { analyzeGrammar } from "./gen-grammar.js";
import { buildTree } from "./gen-tree.js";
import {
  checkOracle, snapshotGenOptions,
  type DroppedCandidate, type MutationCase, type MutationOptions, type MutationReport,
} from "./gen-types.js";
import { collectMutationTargets } from "./mutation-targets.js";

export type { DroppedCandidate, MutationCase, MutationOptions, MutationReport };

export type MutationFailure = {
  readonly ok: false;
  readonly code: string;
  readonly message: string;
  readonly path?: string;
  readonly uncovered?: readonly string[];
  readonly dropped?: readonly DroppedCandidate[];
  readonly keptCount?: number;
  readonly mutations?: readonly MutationCase[];
};
export type MutationResult = { readonly ok: true; readonly value: MutationReport } | MutationFailure;

const dec = (b: Uint8Array): string => new TextDecoder().decode(b);

export function buildMutations(options: MutationOptions): MutationResult {
  try {
    const snap = snapshotGenOptions(options, "mutation", false);
    if (!snap.ok) return snap;
    const { codec, oracle, bound, values } = snap.value;
    const grammar = analyzeGrammar(codec.records, codec.rootPath, bound, "refstd-mutation-bound-invalid");
    if (!grammar.ok) return grammar;
    const targets = collectMutationTargets(grammar.value, codec, values);
    const constraints = [
      ...targets.map((t) => `${t.recordPath}::${t.constraint}`),
      ...grammar.value.unreachableRecords.map((p) => `record:${p}::unreachable`),
    ].sort(compareCodePoints);
    const kept: MutationCase[] = [];
    const dropped: DroppedCandidate[] = [];
    const coveredSet = new Set<string>();
    let idx = 0;
    for (const t of targets) {
      const key = `${t.recordPath}::${t.constraint}`;
      const tree = buildTree(grammar.value, codec, values, t.override);
      if (!tree) continue;
      const written = writeMessage(tree, codec);
      if (!written.ok) continue;
      const xml = dec(written.value);
      const verdict = checkOracle("mutations", xml, oracle);
      if (!verdict.ok) {
        dropped.push({ target: key, candidate: xml, digest: digestOf(xml), code: verdict.code, reason: verdict.reason });
        continue;
      }
      coveredSet.add(key);
      kept.push({ id: `mut-${++idx}`, recordPath: t.recordPath, constraint: t.constraint, xml, digest: digestOf(xml), receipt: verdict.receipt });
    }
    const uncovered = constraints.filter((c) => !coveredSet.has(c));
    if (uncovered.length > 0) {
      return {
        ok: false,
        code: "refstd-mutation-uncovered",
        message: `${uncovered.length} mutation constraint(s) or record(s) reached by no invalid mutation`,
        uncovered,
        dropped,
        keptCount: kept.length,
        mutations: kept,
      };
    }
    const covered = constraints.filter((c) => coveredSet.has(c));
    return {
      ok: true,
      value: {
        bound,
        count: kept.length,
        mutations: kept,
        constraints,
        covered,
        dropped,
        summary: `mutations: ${kept.length} of ${kept.length} constraints refused, bound ${bound}`,
      },
    };
  } catch {
    return { ok: false, code: "refstd-mutation-invalid", message: "Unexpected error building mutations" };
  }
}
