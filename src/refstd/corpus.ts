import { canon } from "./canon.js";
import type { CodecOptions } from "./codec-types.js";
import { decode } from "./decode.js";
import { encode } from "./encode.js";
import type { ParticleNode } from "./grammar.js";
import { digestOf } from "./oracle.js";
import { compareCodePoints } from "./record.js";
import { analyzeGrammar, type GrammarAnalysis } from "./gen-grammar.js";
import { observeTree } from "./gen-observe.js";
import { buildTree, type BuildOverride } from "./gen-tree.js";
import {
  checkOracle, sha256Bytes, snapshotGenOptions,
  type CorpusMessage, type CorpusOptions, type CorpusReport, type DroppedCandidate, type ValueHints,
} from "./gen-types.js";
import { validValueFor } from "./gen-values.js";

export type { CorpusMessage, CorpusOptions, CorpusReport, DroppedCandidate };

export type CorpusFailure = {
  readonly ok: false;
  readonly code: string;
  readonly message: string;
  readonly path?: string;
  readonly uncovered?: readonly string[];
  readonly dropped?: readonly DroppedCandidate[];
  readonly keptCount?: number;
  readonly messages?: readonly CorpusMessage[];
};
export type CorpusResult = { readonly ok: true; readonly value: CorpusReport } | CorpusFailure;

interface PlanItem { readonly target: string; readonly override?: BuildOverride }

const dec = (b: Uint8Array): string => new TextDecoder().decode(b);
const enc = (s: string): Uint8Array => new TextEncoder().encode(s);

function walkParticle(node: ParticleNode, bound: number, criteria: Set<string>, plan: PlanItem[]): void {
  const effMax = node.max === "unbounded" ? bound : node.max;
  const counts = new Set<number>([node.min, effMax]);
  if (node.min + 1 <= effMax) counts.add(node.min + 1);
  for (const k of [...counts].sort((a, b) => a - b)) {
    criteria.add(`occur:${node.path}:${k}`);
    plan.push({ target: `occur:${node.path}:${k}`, override: { kind: "occur", path: node.path, count: k } });
  }
  if (node.kind === "element") {
    if (node.nillable && node.fixed == null) plan.push({ target: `nil:${node.path}`, override: { kind: "elem-nil", elemPath: node.path, withContent: false } });
    return;
  }
  if (node.model === "choice") {
    for (const c of node.children) {
      if (c.max === 0) continue;
      criteria.add(`choice:${node.path}:${c.path}`);
      plan.push({ target: `choice:${node.path}:${c.path}`, override: { kind: "choice", path: node.path, childPath: c.path } });
    }
  }
  if (node.model !== "choice" || effMax >= 2) {
    for (let i = 0; i < node.children.length; i++) {
      for (let j = i + 1; j < node.children.length; j++) {
        const a = node.children[i]!;
        const b = node.children[j]!;
        if (a.max === 0 || b.max === 0) continue;
        const key = `pair:${node.path}:${a.path}+${b.path}`;
        criteria.add(key);
        plan.push({
          target: key,
          override: node.model === "choice"
            ? { kind: "choice-pair", path: node.path, childA: a.path, childB: b.path }
            : { kind: "pair", path: node.path, childA: a.path, childB: b.path },
        });
      }
    }
  }
  for (const c of node.children) walkParticle(c, bound, criteria, plan);
}

function collectPlan(g: GrammarAnalysis, codec: CodecOptions, hints: ValueHints, bound: number): { criteria: string[]; plan: PlanItem[] } {
  const criteria = new Set<string>();
  const plan: PlanItem[] = [{ target: `record:${g.root.path}` }];
  for (const p of g.reachableRecords) criteria.add(`record:${p}`);
  for (const p of g.unreachableRecords) criteria.add(`record:${p}`);
  for (const [typePath, model] of g.models) {
    for (let i = 0; i < model.enumValues.length; i++) {
      const ep = `${typePath}/#${i + 1}`;
      criteria.add(`enum:${ep}`);
      const usage = g.typeUsers.get(typePath);
      const val = validValueFor(model, {}, codec, hints, model.enumValues[i]!);
      if (usage?.attrPath && usage.ownerTypePath) {
        plan.push({ target: `enum:${ep}`, override: { kind: "attr", typePath: usage.ownerTypePath, attrPath: usage.attrPath, mode: "value", value: val } });
      } else if (usage) {
        plan.push({ target: `enum:${ep}`, override: { kind: "elem-value", elemPath: usage.elemPath, value: val } });
      }
    }
    for (const a of model.attributes) {
      if (a.use === "prohibited") continue;
      criteria.add(`attr-present:${a.path}`);
      if (a.use === "optional") {
        criteria.add(`attr-absent:${a.path}`);
        plan.push({ target: `attr-present:${a.path}`, override: { kind: "attr", typePath, attrPath: a.path, mode: "present" } });
        plan.push({ target: `attr-absent:${a.path}`, override: { kind: "attr", typePath, attrPath: a.path, mode: "absent" } });
      }
    }
    if (model.root) walkParticle(model.root, bound, criteria, plan);
  }
  return { criteria: [...criteria].sort(compareCodePoints), plan };
}

export function buildCorpus(options: CorpusOptions): CorpusResult {
  try {
    const snap = snapshotGenOptions(options, "corpus", true);
    if (!snap.ok) return snap;
    const { codec, oracle, bound, samples, values } = snap.value;
    const grammar = analyzeGrammar(codec.records, codec.rootPath, bound, "refstd-corpus-bound-invalid");
    if (!grammar.ok) return grammar;
    const { criteria, plan } = collectPlan(grammar.value, codec, values, bound);
    const candidates = new Map<string, { id: string; source: "generated" | "sample"; target: string }>();
    let genIdx = 0;
    for (const item of plan) {
      const tree = buildTree(grammar.value, codec, values, item.override);
      if (!tree) continue;
      const encoded = encode(tree, codec);
      if (!encoded.ok) continue;
      const xml = dec(encoded.value);
      if (!candidates.has(xml)) candidates.set(xml, { id: `gen-${++genIdx}`, source: "generated", target: item.target });
    }
    for (const s of samples) {
      if (sha256Bytes(s.bytes) !== s.sha256) return { ok: false, code: "refstd-corpus-sample-mismatch", message: `Pinned sample sha256 mismatch: ${s.id}`, path: s.id };
      const c = canon(s.bytes, codec);
      if (!c.ok) return { ok: false, code: c.code, message: `Pinned sample rejected by codec: ${s.id}`, path: s.id };
      const xml = dec(c.value);
      if (!candidates.has(xml)) candidates.set(xml, { id: s.id, source: "sample", target: `sample:${s.id}` });
    }
    const kept: CorpusMessage[] = [];
    const dropped: DroppedCandidate[] = [];
    const coveredSet = new Set<string>();
    for (const [xml, meta] of [...candidates.entries()].sort((a, b) => compareCodePoints(a[0], b[0]))) {
      const verdict = checkOracle("corpus", xml, oracle);
      if (!verdict.ok) { dropped.push({ target: meta.target, candidate: xml, digest: digestOf(xml), code: verdict.code, reason: verdict.reason }); continue; }
      const decoded = decode(enc(xml), codec);
      if (!decoded.ok) { dropped.push({ target: meta.target, candidate: xml, digest: digestOf(xml), code: decoded.code, reason: decoded.message }); continue; }
      const obs = observeTree(decoded.value, grammar.value, codec, bound);
      for (const c of obs) coveredSet.add(c);
      kept.push({ id: meta.id, source: meta.source, xml, digest: digestOf(xml), receipt: verdict.receipt, criteria: [...obs].sort(compareCodePoints) });
    }
    const uncovered = criteria.filter((c) => !coveredSet.has(c));
    if (uncovered.length > 0) {
      return { ok: false, code: "refstd-corpus-uncovered", message: `${uncovered.length} corpus record(s) or criteria reached by no valid message`, uncovered, dropped, keptCount: kept.length, messages: kept };
    }
    const covered = criteria.filter((c) => coveredSet.has(c));
    return { ok: true, value: { bound, count: kept.length, messages: kept, criteria, covered, dropped, summary: `behaviour: ${kept.length} of ${kept.length} corpus messages, ${criteria.length} criteria, bound ${bound}` } };
  } catch {
    return { ok: false, code: "refstd-corpus-invalid", message: "Unexpected error building corpus" };
  }
}
