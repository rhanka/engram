import { canonicalBytes } from "../ontology-guardian/canonical-core.js";
import { digestFor } from "./identity.js";
import type { CheckedWire, createWireValidator } from "./wire.js";

type Direction = "forward" | "reverse";
type Evidence = Readonly<{ evidenceId: string; handle: string }>;
type Selection = { logicalId: string; score: number; evidence: readonly Evidence[] };
type BindingLimit = "visits" | "bytes" | "candidates";
type Refusal = "wrong-scorer" | "later-prefix" | "deadline";
interface QueryView {
  schemaMajor: 1;
  producer: string;
  scope: string;
  purpose: string;
  policyDigest: string;
  requiredFeatures: readonly [];
  release: string;
  frameRoot: string | null;
  validTimeMs: string;
  systemCursors: ReadonlyArray<{ authority: string; cursor: string }>;
  fieldViewDigest: string;
}

interface QueryRequest extends QueryView {
  kind: "request";
  prefixFence: string;
  depth: number;
  scorerDigest: string;
  encoderDigest: string;
  addressF32Le: string;
  relationBiases: Array<{ predicate: string; direction: Direction; bias: number }>;
  frontier: string[];
  limits: { k: number; visits: string; bytes: string; deadlineMs: string };
}

export interface LatentEdge {
  readonly next: string | null;
  readonly logicalId: string;
  readonly predicate: string;
  readonly direction: Direction;
  readonly prefix: bigint;
  readonly evidence: readonly Evidence[];
  readonly bytes: bigint;
}

export interface LatentBinding {
  // The fixture supplies an immutable adjacency view already screened by these pins.
  readonly view: Readonly<QueryView>;
  readonly prefixFence: bigint;
  // Each list is ordered by ascending prefix so suffix entries do not consume visits.
  readonly adjacency: ReadonlyMap<string, readonly LatentEdge[]>;
}

interface LatentScorer {
  readonly scorerDigest: string;
  readonly encoderDigest: string;
  score(address: Readonly<Float32Array>, logicalId: string): number;
}

export function latentQuery(
  validate: ReturnType<typeof createWireValidator>,
  input: unknown,
  binding: LatentBinding,
  scorer: LatentScorer,
  nowMs: () => bigint = () => process.hrtime.bigint() / 1_000_000n,
): CheckedWire {
  const startedAt = nowMs();
  const { envelope } = validate("query", "request", input);
  const {
    kind, addressF32Le, frontier, relationBiases, limits, prefixFence, depth,
    scorerDigest, encoderDigest, ...view
  } = envelope.body as unknown as QueryRequest;
  const fence = BigInt(prefixFence);
  const deadline = startedAt + BigInt(limits.deadlineMs);
  const expired = () => nowMs() >= deadline;
  let visits = 0n;

  function receipt(selected: Selection[], bytes: bigint, bindingLimit: BindingLimit | null, error: Refusal | null) {
    const body = {
      ...view, kind: "receipt", prefixFence, depth, scorerDigest, encoderDigest,
      requestDigest: envelope.bodyDigest, selected, bytes: bytes.toString(), visits: visits.toString(),
      status: error ? "error" : bindingLimit ? "truncated" : selected.length ? "ok" : "empty",
      coverage: error ? "unknown" : bindingLimit ? "partial" : "complete",
      bindingLimit, error, revalidation: error ? "unchecked" : "eligible",
    };
    return validate("query", "receipt", {
      domain: envelope.domain, body, bodyDigest: digestFor(envelope.domain, body),
    });
  }
  const refuse = (error: Refusal) => receipt([], 0n, null, error);

  if (canonicalBytes(view) !== canonicalBytes(binding.view)) throw new Error("Latent query view binding mismatch");
  if (scorerDigest !== scorer.scorerDigest || encoderDigest !== scorer.encoderDigest) return refuse("wrong-scorer");
  if (fence > binding.prefixFence) return refuse("later-prefix");
  if (expired()) return refuse("deadline");

  // W01 validates the exact encoding and rejects nonfinite values before dispatch.
  const addressBytes = Buffer.from(addressF32Le, "base64url");
  const address = Float32Array.from({ length: 128 }, (_, index) => addressBytes.readFloatLE(index * 4));
  const biases = new Map<string, number>();
  for (const { predicate, direction, bias } of relationBiases) {
    const key = `${direction}:${predicate}`;
    biases.set(key, (biases.get(key) ?? 0) + bias);
  }
  const visitCap = BigInt(limits.visits);
  const candidates = new Map<string, { edge: LatentEdge; score: number }>();
  const queue = frontier.map((node) => ({ node, distance: 0 }));
  const seen = new Set(frontier);
  let bindingLimit: BindingLimit | null = null;
  walk: for (let index = 0; index < queue.length; index += 1) {
    if (expired()) return refuse("deadline");
    const { node, distance } = queue[index]!;
    for (const edge of binding.adjacency.get(node) ?? []) {
      if (edge.prefix > fence) break;
      if (visits === visitCap) {
        bindingLimit = "visits";
        break walk;
      }
      if (expired()) return refuse("deadline");
      visits += 1n;
      const bias = biases.get(`${edge.direction}:${edge.predicate}`) ?? 0;
      const score = scorer.score(address, edge.logicalId) + bias;
      if (!Number.isFinite(score)) throw new Error("Latent query received a nonfinite score");
      const previous = candidates.get(edge.logicalId);
      if (!previous || score > previous.score) candidates.set(edge.logicalId, { edge, score });
      if (edge.next !== null && distance + 1 < depth && !seen.has(edge.next)) {
        seen.add(edge.next);
        queue.push({ node: edge.next, distance: distance + 1 });
      }
    }
  }

  // Fixed-width lowercase hexadecimal orders the same way as the digest bytes.
  const ranked = [...candidates.values()].sort((a, b) => b.score - a.score ||
    Number(a.edge.logicalId > b.edge.logicalId) - Number(a.edge.logicalId < b.edge.logicalId));
  const byteCap = BigInt(limits.bytes);
  const selected: Selection[] = [];
  let bytes = 0n;
  for (const { edge, score } of ranked) {
    if (expired()) return refuse("deadline");
    if (selected.length === limits.k) { bindingLimit ??= "candidates"; break; }
    if (edge.bytes < 0n) throw new Error("Latent query evidence byte size must be nonnegative");
    if (bytes + edge.bytes > byteCap) { bindingLimit ??= "bytes"; break; }
    bytes += edge.bytes;
    selected.push({ logicalId: edge.logicalId, score, evidence: edge.evidence });
  }
  if (expired()) return refuse("deadline");
  const result = receipt(selected, bytes, bindingLimit, null);
  return expired() ? refuse("deadline") : result;
}
