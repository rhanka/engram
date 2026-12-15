import { canon } from "./canon.js";
import { decode } from "./decode.js";
import { encode } from "./encode.js";
import { digestOf } from "./oracle.js";
import { compareCodePoints } from "./record.js";
import { collectPlan } from "./corpus-plan.js";
import { analyzeGrammar } from "./gen-grammar.js";
import { observeTree } from "./gen-observe.js";
import { buildTree } from "./gen-tree.js";
import {
  checkOracle, sha256Bytes, snapshotGenOptions,
  type CorpusMessage, type CorpusOptions, type CorpusReport, type DroppedCandidate,
} from "./gen-types.js";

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

const dec = (b: Uint8Array): string => new TextDecoder().decode(b);
const enc = (s: string): Uint8Array => new TextEncoder().encode(s);

export function buildCorpus(options: CorpusOptions): CorpusResult {
  try {
    const snap = snapshotGenOptions(options, "corpus", true);
    if (!snap.ok) return snap;
    const { codec, oracle, samples, values } = snap.value;
    const grammar = analyzeGrammar(codec.records, codec.rootPath, snap.value.bound, "refstd-corpus-bound-invalid");
    if (!grammar.ok) return grammar;
    const { bound } = grammar.value;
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
