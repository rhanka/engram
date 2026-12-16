// EM-M1b2 (L11b fix r1) B3 (NOTE D-L11b §1, §3; R54-V.3-4): the replay prefix is read from the
// digest-verified predecessor manifest, never from a supplied block list. The ancestor chain holds
// several `replay` blocks (v1 -> v2 -> v3), only the appended block is new, and a genesis card may
// carry none.
import { expect, it } from "vitest";
import { digest } from "./eval-dataset-fixture.js";
import { arbitration, bound, makeCard, manifestFor, pass, passAttestation, passSet, refusalCode } from "./eval-dataset-provenance-fixture.js";
import type { Pass, Rec } from "./eval-dataset-provenance-fixture.js";
import { sourcePassAttestationDigestOf, verifyProvenance } from "../src/eval/dataset-provenance.js";
import { cardDigestOf } from "../src/eval/task-card-card-types.js";
import type { TaskCard } from "../src/eval/task-card-card-types.js";

interface Version {
  readonly manifest: Rec;
  readonly evidence: Rec;
}

function version(card: TaskCard, passes: readonly Pass[], evidenceOver: Rec = {}): Version {
  const set = passSet(...passes);
  return bound(manifestFor(card, { goldProvenance: { sourcePasses: set.blocks } }), {
    attestationOver: { sourcePassAttestationDigests: set.digests },
    evidenceOver: { sourcePasses: set.rows, ...evidenceOver },
  });
}

const genesis = (): Pass => pass(["a1"], [], digest("7"));
const appended = (predecessor: string, successorCard: string, rule: string, passDigest = digest("8")): Pass =>
  pass(["a2"], [], passDigest, { replay: { predecessorDatasetDigest: predecessor,
    successorCardDigest: successorCard, selectionRuleDigest: rule } });

function chain() {
  const card1 = makeCard();
  const card2 = makeCard({ predecessorCardDigest: cardDigestOf(card1) });
  const card3 = makeCard({ predecessorCardDigest: cardDigestOf(card2) });
  const first = genesis();
  const v1 = version(card1, [first]);
  const second = appended(String(v1.manifest.manifestDigest), cardDigestOf(card2), digest("2"));
  const v2 = version(card2, [first, second], { predecessorManifest: v1.manifest });
  const third = appended(String(v2.manifest.manifestDigest), cardDigestOf(card3), digest("3"), digest("9"));
  const v3 = version(card3, [first, second, third], { predecessorManifest: v2.manifest });
  return { card1, card2, card3, first, second, third, v1, v2, v3 };
}

it("successive_replays_accepted", () => {
  const { card1, card2, card3, v1, v2, v3 } = chain();
  const first = verifyProvenance(v1.manifest, v1.evidence, card1);
  expect(first.sourcePasses.blocks).toHaveLength(1);
  const second = verifyProvenance(v2.manifest, v2.evidence, card2);
  expect(second.splitProvenanceVerified).toBe(true);
  expect(second.sourcePasses.blocks).toHaveLength(2);
  expect(second.sourcePasses.blocks[0]).toEqual(first.sourcePasses.blocks[0]);
  const third = verifyProvenance(v3.manifest, v3.evidence, card3);
  expect(third.splitProvenanceVerified).toBe(true);
  expect(third.sourcePasses.blocks).toHaveLength(3);
  expect(third.sourcePasses.blocks.filter((block) => block.replay !== undefined)).toHaveLength(2);
  expect(third.sourcePasses.governing.map((row) => row.blockIndex)).toEqual([0, 2]);
});

it("replay_prefix_from_verified_predecessor_manifest", () => {
  const { card2, card1, first, second, v1 } = chain();
  const mutated = pass(["a1"], [], digest("7"), { arbitration: {
    arbiterIdentity: { model: "arbiter-model", modelVersion: "2", effort: "low" }, disagreementTotal: 0 } });
  const substituted = version(card2, [mutated, second], { predecessorManifest: v1.manifest });
  expect(refusalCode(() => verifyProvenance(substituted.manifest, substituted.evidence, card2))).toBe("SOURCE_PASS_REPLAY");
  const truncated = version(card2, [second], { predecessorManifest: v1.manifest });
  expect(refusalCode(() => verifyProvenance(truncated.manifest, truncated.evidence, card2))).toBe("SOURCE_PASS_REPLAY");
  const wrongPredecessor = version(card2, [first, appended(digest("9"), cardDigestOf(card2), digest("2"))],
    { predecessorManifest: v1.manifest });
  expect(refusalCode(() => verifyProvenance(wrongPredecessor.manifest, wrongPredecessor.evidence, card2)))
    .toBe("SOURCE_PASS_REPLAY");
  const missingPredecessor = version(card2, [first, second]);
  expect(refusalCode(() => verifyProvenance(missingPredecessor.manifest, missingPredecessor.evidence, card2)))
    .toBe("SOURCE_PASS_REPLAY");
  expect(card1.predecessorCardDigest).toBeNull();
});

it("successor_card_without_replay_refused", () => {
  const { card2, first, v1 } = chain();
  const noReplay = version(card2, [first], { predecessorManifest: v1.manifest });
  expect(refusalCode(() => verifyProvenance(noReplay.manifest, noReplay.evidence, card2))).toBe("SOURCE_PASS_REPLAY");
});

it("genesis_card_with_replay_refused", () => {
  const card1 = makeCard();
  const replay = appended(digest("1"), cardDigestOf(card1), digest("2"));
  const withReplay = version(card1, [genesis(), replay]);
  expect(refusalCode(() => verifyProvenance(withReplay.manifest, withReplay.evidence, card1))).toBe("SOURCE_PASS_REPLAY");
  const { card2, v1 } = chain();
  const context = version(card1, [genesis()], { predecessorManifest: v1.manifest });
  expect(refusalCode(() => verifyProvenance(context.manifest, context.evidence, card1))).toBe("SOURCE_PASS_REPLAY");
  expect(card2.predecessorCardDigest).not.toBeNull();
});

it("replay_appends_exactly_one_block", () => {
  const { card2, card1, first, v1 } = chain();
  const replay = appended(String(v1.manifest.manifestDigest), cardDigestOf(card2), digest("2"));
  const extra = pass(["a2"], [], digest("9"));
  const twoAppended = version(card2, [first, extra, replay], { predecessorManifest: v1.manifest });
  expect(refusalCode(() => verifyProvenance(twoAppended.manifest, twoAppended.evidence, card2)))
    .toBe("SOURCE_PASS_REPLAY");
  const notLast = version(card2, [replay, extra], { predecessorManifest: v1.manifest });
  expect(refusalCode(() => verifyProvenance(notLast.manifest, notLast.evidence, card2))).toBe("SOURCE_PASS_REPLAY");
  const successorCardWrong = version(card2, [first, appended(String(v1.manifest.manifestDigest), cardDigestOf(card1), digest("2"))],
    { predecessorManifest: v1.manifest });
  expect(refusalCode(() => verifyProvenance(successorCardWrong.manifest, successorCardWrong.evidence, card2)))
    .toBe("SOURCE_PASS_REPLAY");
});

it("list_fixed_before_replay_must_match_the_block_shape", () => {
  const { card2, v1 } = chain();
  const first = genesis();
  const second = appended(String(v1.manifest.manifestDigest), cardDigestOf(card2), digest("2"));
  const set = passSet(first, second);
  const tamperings: [string, number, Rec][] = [
    ["replay block without the flag", 1, passAttestation(second.block, {}, { omitListFixedBeforeReplay: true })],
    ["non-replay block with the flag", 0, passAttestation(first.block, { listFixedBeforeReplay: true })],
  ];
  for (const [label, index, tampered] of tamperings) {
    const rows = set.rows.map((row, at) => (at === index ? { ...row, attestation: tampered } : row));
    const digests = rows.map((row) => sourcePassAttestationDigestOf(row.attestation as never)).sort();
    const pod = bound(manifestFor(card2, { goldProvenance: { sourcePasses: set.blocks } }), {
      attestationOver: { sourcePassAttestationDigests: digests },
      evidenceOver: { sourcePasses: rows, predecessorManifest: v1.manifest },
    });
    expect(`${label}: ${refusalCode(() => verifyProvenance(pod.manifest, pod.evidence, card2))}`)
      .toBe(`${label}: SOURCE_PASS_ATTESTATION`);
  }
});

it("successor_card_predecessor_digest_must_be_the_predecessor_dataset", () => {
  const { v1 } = chain();
  const stray = makeCard({ predecessorCardDigest: digest("5") });
  const first = genesis();
  const second = appended(String(v1.manifest.manifestDigest), cardDigestOf(stray), digest("2"));
  const pod = version(stray, [first, second], { predecessorManifest: v1.manifest });
  expect(refusalCode(() => verifyProvenance(pod.manifest, pod.evidence, stray))).toBe("SOURCE_PASS_REPLAY");
});
