// EM-M1b2 (L11b fix r1) B1, B2, B4 and M1 (NOTE D-L11b §1): the source-pass evidence covers the
// manifest blocks one-for-one, the custodian attestation is bound by the manifest commitment (never
// by a digest travelling in the evidence), the DEV freeze instant is the manifest's own member, and
// the ledger reads the kernel instant parser.
import { expect, it } from "vitest";
import { digest } from "./eval-dataset-fixture.js";
import {
  bound, cleanLedger, frozenAt, makeCard, manifestFor, pass, passBlock, passRow, refusalCode,
} from "./eval-dataset-provenance-fixture.js";
import { devIds } from "./eval-dataset-provenance-fields-fixture.js";
import { isFreshDev, sourcePassAttestationDigestOf, verifyProvenance } from "../src/eval/dataset-provenance.js";

const items = ["a1", "a2"];
const disagreements = ["a2"];

function withOnePass(over: { evidenceOver?: Record<string, unknown>; attestationOver?: Record<string, unknown> } = {}) {
  const card = makeCard();
  const block = passBlock(items, disagreements);
  const row = passRow(block, items, disagreements);
  const pod = bound(manifestFor(card, { goldProvenance: { sourcePasses: [block] } }), {
    attestationOver: { sourcePassAttestationDigests: [sourcePassAttestationDigestOf(row.attestation as never)],
      ...over.attestationOver },
    evidenceOver: { sourcePasses: [row], ...over.evidenceOver },
  });
  return { card, block, row, ...pod };
}

it("source_pass_evidence_covers_every_manifest_block", () => {
  const { card, block, row } = withOnePass();
  const at = (evidenceOver: Record<string, unknown>) => {
    const pod = bound(manifestFor(card, { goldProvenance: { sourcePasses: [block] } }), {
      attestationOver: { sourcePassAttestationDigests: [sourcePassAttestationDigestOf(row.attestation as never)] },
      evidenceOver,
    });
    return refusalCode(() => verifyProvenance(pod.manifest, pod.evidence, card));
  };
  expect(at({ sourcePasses: [] })).toBe("SOURCE_PASS_COVERAGE");
  expect(at({ sourcePasses: [row, row] })).toBe("SOURCE_PASS_COVERAGE");
  expect(at({ sourcePasses: [pass(["a1"], [], digest("8")).row] })).toBe("SOURCE_PASS_COVERAGE");
});

it("source_pass_evidence_is_ordered_like_the_manifest_blocks", () => {
  const card = makeCard();
  const first = passBlock(items, disagreements);
  const second = passBlock(["a3"], [], { sourcePassManifestDigest: digest("8") });
  const firstRow = passRow(first, items, disagreements);
  const secondRow = passRow(second, ["a3"], []);
  const { manifest, evidence } = bound(manifestFor(card, { goldProvenance: { sourcePasses: [first, second] } }), {
    attestationOver: { sourcePassAttestationDigests: [sourcePassAttestationDigestOf(firstRow.attestation as never),
      sourcePassAttestationDigestOf(secondRow.attestation as never)].sort() },
    evidenceOver: { sourcePasses: [firstRow, secondRow] },
  });
  expect(verifyProvenance(manifest, evidence, card).sourcePasses.blocks).toHaveLength(2);
  const swapped = bound(manifest, { evidenceOver: { sourcePasses: [secondRow, firstRow] } });
  expect(refusalCode(() => verifyProvenance(swapped.manifest, swapped.evidence, card))).toBe("SOURCE_PASS_COVERAGE");
});

it("evidence_blocks_member_refused", () => {
  const { card, manifest, evidence } = withOnePass();
  const accepted = verifyProvenance(manifest, evidence, card);
  expect(accepted.sourcePasses.blocks).toHaveLength(1);
  for (const member of [
    { sourcePassEvidence: { blocks: [], lists: [], attestations: [] } },
    { replayPredecessor: { manifest: {}, blocks: [] } },
    { custodianAttestationDigest: digest("6") },
  ]) {
    expect(refusalCode(() => verifyProvenance(manifest, { ...evidence, ...member }, card))).toBe("closed");
  }
});

it("attestation_bound_to_manifest_commitment", () => {
  const card = makeCard();
  const stale = bound(manifestFor(card), { manifestOver: { custodianAttestationDigest: digest("e") } });
  expect(refusalCode(() => verifyProvenance(stale.manifest, stale.evidence, card))).toBe("CUSTODIAN_ATTESTATION");
  const rebinding = bound(manifestFor(card), { attestationOver: { frameDefinitionDigest: digest("8") },
    manifestOver: { custodianAttestationDigest: digest("e") } });
  expect(refusalCode(() => verifyProvenance(rebinding.manifest, rebinding.evidence, card))).toBe("CUSTODIAN_ATTESTATION");
  const rebound = bound(manifestFor(card));
  expect(verifyProvenance(rebound.manifest, rebound.evidence, card).splitProvenanceVerified).toBe(true);
});

it("attestation_digest_set_equals_block_attestations", () => {
  const { card, row } = withOnePass();
  const digestOfRow = sourcePassAttestationDigestOf(row.attestation as never);
  const block = passBlock(items, disagreements);
  const withList = (sourcePassAttestationDigests: string[]) => {
    const pass = bound(manifestFor(card, { goldProvenance: { sourcePasses: [block] } }), {
      attestationOver: { sourcePassAttestationDigests },
      evidenceOver: { sourcePasses: [row] },
    });
    return refusalCode(() => verifyProvenance(pass.manifest, pass.evidence, card));
  };
  expect(withList([])).toBe("SOURCE_PASS_ATTESTATION");
  expect(withList([digestOfRow, digest("9")].sort())).toBe("SOURCE_PASS_ATTESTATION");
  expect(withList([digest("9")])).toBe("SOURCE_PASS_ATTESTATION");
  expect(withList([digestOfRow])).toBe("no-refusal");
});

it("evidence_dev_freeze_member_refused", () => {
  const card = makeCard();
  const { manifest, evidence } = bound(manifestFor(card));
  for (const member of [
    { devFreeze: { frozenAt: frozenAt, cardFrozenDevItemDigest: (manifest.partitions as Record<string, unknown>[])[0]!.itemIdsDigest } },
    { fieldEvidence: { fieldSupportPopulationDigest: digest("5"), populationEventIds: [], cells: [] } },
  ]) {
    expect(refusalCode(() => verifyProvenance(manifest, { ...evidence, ...member }, card))).toBe("closed");
  }
});

it("dev_frozen_at_bound_by_manifest_digest", () => {
  const card = makeCard();
  const { manifest, evidence } = bound(manifestFor(card));
  expect(refusalCode(() => verifyProvenance({ ...manifest, devFrozenAt: "2026-03-01T00:00:00.000Z" }, evidence, card)))
    .toBe("digest");
  const ledger = [...cleanLedger, { itemId: "b1", exposedAt: "2026-02-15T00:00:00.000Z" }];
  const stale = bound(manifestFor(card), { ledger });
  expect(verifyProvenance(stale.manifest, stale.evidence, card).devFresh).toBe(false);
  const later = bound(manifestFor(card, { devFrozenAt: "2026-03-01T00:00:00.000Z" }), { ledger });
  expect(verifyProvenance(later.manifest, later.evidence, card).devFresh).toBe(true);
});

it("dev_freshness_requires_frozen_digest", () => {
  const card = makeCard();
  const { manifest, evidence } = bound(manifestFor(card));
  const result = verifyProvenance(manifest, evidence, card);
  expect(isFreshDev(result, devIds)).toBe(true);
  expect(isFreshDev(result, ["a1", "a2"])).toBe(false);
  const stale = bound(manifestFor(card), { ledger: [...cleanLedger, { itemId: "b1", exposedAt: "2026-03-01T00:00:00.000Z" }] });
  const staleResult = verifyProvenance(stale.manifest, stale.evidence, card);
  expect(isFreshDev(staleResult, devIds)).toBe(false);
});

it("ledger_instant_uses_kernel_parser", () => {
  const card = makeCard();
  for (const exposedAt of ["2026-01-01T00:00:00Z", "2026-01-01T00:00:00.1Z", "2026-02-30T00:00:00.000Z",
    "2026-01-01 00:00:00.000Z", "2026-01-01T24:00:00.000Z"]) {
    const { manifest, evidence } = bound(manifestFor(card), { ledger: [{ itemId: "a1", exposedAt }] });
    expect(`${exposedAt}: ${refusalCode(() => verifyProvenance(manifest, evidence, card))}`).toBe(`${exposedAt}: instant`);
  }
});
