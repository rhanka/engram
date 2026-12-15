import { writeMessage } from "./encode.js";
import { digestOf } from "./oracle.js";
import { compareCodePoints } from "./record.js";
import { analyzeGrammar } from "./gen-grammar.js";
import { buildTree } from "./gen-tree.js";
import {
  checkOracle, snapshotGenOptions,
  type DroppedCandidate, type MutationCase, type MutationOptions, type MutationReport,
} from "./gen-types.js";
import { collectMutationPlan } from "./mutation-targets.js";
import { decodeRejects, hasValidBaseline, reachesRecord, reconcileDenominator } from "./mutation-denominator.js";
import { LEXICAL_CONSTRAINTS, verifyLexical } from "./mutation-verify.js";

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
    const { codec, oracle, values } = snap.value;
    const grammar = analyzeGrammar(codec.records, codec.rootPath, snap.value.bound, "refstd-mutation-bound-invalid");
    if (!grammar.ok) return grammar;
    const { bound } = grammar.value;
    const plan = collectMutationPlan(grammar.value, codec, values);
    const planPaths = new Set([...plan.values()].map((t) => t.recordPath));
    const denominator = reconcileDenominator(grammar.value, plan.keys(), planPaths);
    const constraints = denominator.keys;
    const baselineValid = hasValidBaseline(grammar.value, codec, values);
    const kept: MutationCase[] = [];
    const dropped: DroppedCandidate[] = [];
    const coveredSet = new Set<string>();
    for (const key of [...plan.keys()].sort(compareCodePoints)) {
      const target = plan.get(key)!;
      const attempted = new Set<string>();
      for (const override of target.overrides) {
        const tree = buildTree(grammar.value, codec, values, override, true);
        if (!tree) continue;
        const written = writeMessage(tree, codec);
        if (!written.ok) continue;
        const xml = dec(written.value);
        if (attempted.has(xml)) continue;
        attempted.add(xml);
        const verified = LEXICAL_CONSTRAINTS.has(target.constraint)
          ? verifyLexical(grammar.value, codec, target, override, tree)
          : baselineValid && decodeRejects(codec, xml);
        if (!verified) {
          dropped.push({ target: key, candidate: xml, digest: digestOf(xml), code: "refstd-mutation-unverified", reason: "candidate does not violate the targeted constraint" });
          continue;
        }
        const verdict = checkOracle("mutations", xml, oracle);
        if (!verdict.ok) {
          dropped.push({ target: key, candidate: xml, digest: digestOf(xml), code: verdict.code, reason: verdict.reason });
          continue;
        }
        coveredSet.add(key);
        if (target.constraint === "enumeration") {
          for (const enumKey of denominator.enumKeysByType.get(target.recordPath) ?? []) coveredSet.add(enumKey);
        }
        for (const recordPath of denominator.recordPaths) {
          if (!coveredSet.has(`${recordPath}::record`) && reachesRecord(grammar.value, codec, tree, recordPath)) coveredSet.add(`${recordPath}::record`);
        }
        kept.push({
          id: `mut-${kept.length + 1}`, recordPath: target.recordPath, constraint: target.constraint,
          xml, digest: digestOf(xml), receipt: verdict.receipt,
        });
        break;
      }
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
        summary: `mutations: ${kept.length} of ${constraints.length} constraints refused, bound ${bound}`,
      },
    };
  } catch {
    return { ok: false, code: "refstd-mutation-invalid", message: "Unexpected error building mutations" };
  }
}
