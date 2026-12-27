import { readFileSync } from "node:fs";
import { canonicalBytes } from "../ontology-guardian/canonical-core.js";
import { digestFor } from "./identity.js";
import { learningReceipt, type LearningBinding } from "./learning.js";
import { learningReceiptWithLineage, type LearningLineage } from "./learning-lineage.js";
import { isDigest, same } from "./session-handoff-wire.js";
import { createWireValidator, type CheckedWire, type WireEnvelope } from "./wire.js";

const schemaRoot = new URL(import.meta.url.endsWith("/dream-handoff-learning.ts")
  ? "../../tests/fixtures/corpus/l04/" : "./corpus-wire/", import.meta.url);
let validate: ReturnType<typeof createWireValidator>;

const scenarios = [
  ["observed", "observedReply", "eligible"], ["changedOutcome", "changedOutcomeReply", "eligible"],
  ["missingOutcome", "censoredReply", "censored"], ["withheld", "withheldReply", "withheld"],
  ["observed", "revokedReply", "revoked"], ["observed", "expiredReply", "expired"],
] as const;
type Message = (typeof scenarios)[number][0 | 1];
export type DreamReply = (typeof scenarios)[number][1];

const publishedRoots = new Set([
  "sha256:0df35fc640268eebd53ea2ae3b4dac8e433503d2094cc23c697c33f947d0781f",
  "sha256:4928fee11a0a928f435fe9d92eba202f8693a39004f849e763b607853676f6ce",
]);

export function isPublishedLearningRoot(root: string): boolean {
  return publishedRoots.has(root);
}

export interface DreamLearningCapture {
  readonly messages: Readonly<Record<Message, WireEnvelope>>;
  readonly binding: LearningBinding;
  readonly nowMs: string;
  readonly lineage: LearningLineage;
}

export function requireDream(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`Dream handoff: ${message}`);
}

export function checkDreamLearning({ messages: supplied, binding, nowMs, lineage }: DreamLearningCapture) {
  requireDream(supplied && binding && lineage, "missing learning capture data");
  requireDream(typeof nowMs === "string" && /^[0-9]{1,20}$/.test(nowMs) &&
    BigInt(nowMs).toString() === nowMs && BigInt(nowMs) < 2n ** 64n, "invalid nowMs");
  const { producer, scope, purpose, policyDigest } = binding;
  requireDream(typeof producer === "string" && !/^graphlm/i.test(producer.trimStart()) && scope !== "repo/demo" &&
    policyDigest !== "sha256:e5f8b5273e2b1563b3be9cc5c00680b76b5a2c0a8139044d608a85481c481254", "published L04 identity");
  requireDream(binding.features, "missing learning features");
  const { cutoff, tokens, selected } = binding.features;
  requireDream(Array.isArray(tokens) && tokens.every((t) => Number.isInteger(t) && t >= 0 && t <= 0xFFFFFFFF) &&
    Array.isArray(selected) && selected.every(isDigest), "invalid pre-cutoff features");
  validate ??= createWireValidator((path) => readFileSync(new URL(path, schemaRoot)));
  const observed = validate("learning", "request", supplied.observed);
  const { envelope: { body: base, domain, bodyDigest } } = observed;
  requireDream(bodyDigest !== "sha256:25032cc1167932049ab71f88c087f7575c585c41b6875b983493adb1dc5f7c5c",
    "published L04 observed request");
  requireDream(lineage.withdrawnRoots && lineage.rootEdges, "missing learning lineage roots");
  const [withdrawnRoot] = lineage.withdrawnRoots;
  const roots = base.roots as string[];
  requireDream(!roots.some(isPublishedLearningRoot), "published L04 learning root");
  const remaining = roots.filter((root) => root !== withdrawnRoot);
  requireDream(isDigest(withdrawnRoot) && lineage.withdrawnRoots.size === 1 && roots.length === 2 && remaining.length === 1, "invalid withdrawal scenario");
  const independentRoot = remaining[0]!;
  const seal = (body: WireEnvelope["body"]) => ({ domain, body, bodyDigest: digestFor(domain, body) });
  // The remaining root can survive even when the episode's dependent manifest is revoked.
  const rootEdges = new Map([...lineage.rootEdges].map(([root, edges]) =>
    [root, { ...edges, manifests: [] }] as const));
  const independent = learningReceiptWithLineage(validate, seal({ ...base, roots: remaining }), binding, BigInt(nowMs),
    { ...lineage, rootEdges, manifestEdges: new Map() });
  requireDream(independent.envelope.body.eligibility === "eligible", "withdrawal also affects the independent root");

  const messages = {} as Record<Message, CheckedWire>;
  for (const [requestName, replyName, eligibility] of scenarios) {
    const request = validate("learning", "request", supplied[requestName]);
    const { body } = request.envelope;
    requireDream(same(body, { ...base, assignment: requestName === "withheld" ? "withheld" : "exposed",
      outcome: requestName === "missingOutcome" ? null : requestName === "changedOutcome" ? body.outcome : base.outcome }),
    `unrelated ${requestName} request`);
    if (requestName === "changedOutcome") requireDream(body.outcome && !same(body.outcome, base.outcome), "outcome did not change");
    const checked = validate("learning", "receipt", supplied[replyName]);
    const now = BigInt(replyName === "expiredReply" ? base.expiresMs as string : nowMs);
    const expected = replyName === "revokedReply"
      ? learningReceiptWithLineage(validate, request.envelope, binding, now, lineage)
      : learningReceipt(validate, request.envelope, binding, now);
    requireDream(expected.envelope.body.eligibility === eligibility && same(checked, expected), `mismatched ${replyName}`);
    messages[requestName] = request;
    messages[replyName] = checked;
  }
  const affectedManifests = messages.revokedReply.envelope.body.affectedManifests;
  requireDream(same(affectedManifests, [base.dependentManifest]), "revocation is incompatible with GraphLM v1");

  const entry = (envelope: WireEnvelope) => ({ envelope, canonicalPreimage: canonicalBytes(envelope.body) });
  const negative = (body: WireEnvelope["body"]) => {
    const envelope = seal(body);
    return { envelope, canonicalPreimage: canonicalBytes(body) };
  };
  return { producer, scope, purpose, policyDigest, learning: {
    context: { nowMs, features: { cutoff, tokens, selected }, withdrawnRoot, independentRoot, affectedManifests },
    messages: { ...messages, earlyOutcome: negative({ ...base, outcome: { ...(base.outcome as object), cursor: cutoff } }),
      repeatedRoots: negative({ ...base, roots: [roots[0], roots[0]] }), invalidProbability: negative({ ...base, assignmentProbability: 0 }) },
  }, negatives: { learning: { wrongEnvelope: entry({ ...observed.envelope, domain: "engram/invalid" }),
    wrongHash: entry({ ...observed.envelope, bodyDigest: `sha256:${"0".repeat(64)}` }),
    unknownFeature: negative({ ...base, requiredFeatures: ["unknown-feature"] }) } } };
}
