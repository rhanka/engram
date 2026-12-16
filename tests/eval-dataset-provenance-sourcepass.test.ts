// EM-M1b2 (L11b fix r1) R54-2 consistency and M3 (NOTE D-L11b §1, §3): each manifest block is bound
// to exactly one evidence row, the item digests and the disagreement total are recomputed from the
// canonical lists, the attestation set equals the custodian's list, and the verified blocks and
// their governing-item mapping are exposed frozen instead of a re-derivable index over raw lists.
import { expect, it } from "vitest";
import { digest } from "./eval-dataset-fixture.js";
import {
  arbitration, bound, makeCard, manifestFor, pass, passAttestation, passSet, refusalCode,
} from "./eval-dataset-provenance-fixture.js";
import type { Pass } from "./eval-dataset-provenance-fixture.js";
import { parseDatasetManifest } from "../src/eval/dataset.js";
import { verifyProvenance } from "../src/eval/dataset-provenance.js";
import type { TaskCard } from "../src/eval/task-card-card-types.js";

function pod(card: TaskCard, passes: readonly Pass[]) {
  const set = passSet(...passes);
  return bound(manifestFor(card, { goldProvenance: { sourcePasses: set.blocks } }), {
    attestationOver: { sourcePassAttestationDigests: set.digests },
    evidenceOver: { sourcePasses: set.rows },
  });
}

const codeOf = (run: () => unknown): string => refusalCode(run);

it("source_pass_block_dev_only", () => {
  const card = makeCard();
  const outside = pod(card, [pass(["a1", "b1"], ["a1"], digest("7")), pass(["a1"], [], digest("8"))]);
  const sealedMembership = pod(card, [pass(["a1", "c1"], [], digest("7"))]);
  expect(codeOf(() => verifyProvenance(outside.manifest, outside.evidence, card))).toBe("SOURCE_PASS_DEV_ONLY");
  expect(codeOf(() => verifyProvenance(sealedMembership.manifest, sealedMembership.evidence, card)))
    .toBe("SOURCE_PASS_DEV_ONLY");
  const clean = pod(card, [pass(["a1", "a2"], ["a2"], digest("7"))]);
  expect(verifyProvenance(clean.manifest, clean.evidence, card).splitProvenanceVerified).toBe(true);
});

it("item_digests_recomputed", () => {
  const card = makeCard();
  const items = pod(card, [pass(["a1", "a2"], ["a2"], digest("7"), { passItemsDigest: digest("3") })]);
  expect(codeOf(() => verifyProvenance(items.manifest, items.evidence, card))).toBe("SOURCE_PASS_DIGEST");
  const disagreements = pod(card, [pass(["a1", "a2"], ["a2"], digest("7"), { disagreementItemsDigest: digest("3") })]);
  expect(codeOf(() => verifyProvenance(disagreements.manifest, disagreements.evidence, card))).toBe("SOURCE_PASS_DIGEST");
});

it("disagreement_items_subset_of_pass_items", () => {
  const card = makeCard();
  const outside = pod(card, [pass(["a1"], ["a2"], digest("7"))]);
  expect(codeOf(() => verifyProvenance(outside.manifest, outside.evidence, card))).toBe("SOURCE_PASS_CONSISTENCY");
});

it("items_consistent_with_total", () => {
  const card = makeCard();
  const tooMany = pod(card, [pass(["a1", "a2"], ["a2"], digest("7"), { arbitration: arbitration(0) })]);
  expect(codeOf(() => verifyProvenance(tooMany.manifest, tooMany.evidence, card))).toBe("SOURCE_PASS_CONSISTENCY");
  const zeroItems = pod(card, [pass(["a1"], [], digest("7"), { arbitration: arbitration(2) })]);
  expect(codeOf(() => verifyProvenance(zeroItems.manifest, zeroItems.evidence, card))).toBe("SOURCE_PASS_CONSISTENCY");
  const zeroTotal = pod(card, [pass(["a1"], ["a1"], digest("7"), { arbitration: arbitration(0) })]);
  expect(codeOf(() => verifyProvenance(zeroTotal.manifest, zeroTotal.evidence, card))).toBe("SOURCE_PASS_CONSISTENCY");
  const counted = pod(card, [pass(["a1", "a2"], ["a2"], digest("7"), { arbitration: arbitration(6) })]);
  expect(verifyProvenance(counted.manifest, counted.evidence, card).splitProvenanceVerified).toBe(true);
});

it("over_count_against_a_nonzero_total_is_refused", () => {
  const card = makeCard();
  const overCount = pod(card, [pass(["a1", "a2"], ["a1", "a2"], digest("7"), { arbitration: arbitration(1) })]);
  expect(codeOf(() => verifyProvenance(overCount.manifest, overCount.evidence, card))).toBe("SOURCE_PASS_CONSISTENCY");
});

it("tenant_attestation_binds_arbitration_and_item_digests", () => {
  const card = makeCard();
  const base = pass(["a1", "a2"], ["a2"], digest("7"));
  const differing = passAttestation({ ...(base.block as Record<string, unknown>),
    arbitration: { arbiterIdentity: { model: "arbiter-model", modelVersion: "2", effort: "low" }, disagreementTotal: 1 } });
  const mismatched = bound(manifestFor(card, { goldProvenance: { sourcePasses: [base.block] } }), {
    attestationOver: { sourcePassAttestationDigests: [passSet({ ...base, attestation: differing }).digests[0]!] },
    evidenceOver: { sourcePasses: [{ ...base.row, attestation: differing }] },
  });
  expect(codeOf(() => verifyProvenance(mismatched.manifest, mismatched.evidence, card))).toBe("SOURCE_PASS_ATTESTATION");
  for (const [over, code] of [[{ countedBeforeArbitration: false }, "source_pass"],
    [{ singleArbiterExecuted: false }, "source_pass"],
    [{ listFixedBeforeReplay: true }, "SOURCE_PASS_ATTESTATION"]] as const) {
    const tampered = bound(manifestFor(card, { goldProvenance: { sourcePasses: [base.block] } }), {
      attestationOver: { sourcePassAttestationDigests: [passSet(base).digests[0]!] },
      evidenceOver: { sourcePasses: [{ ...base.row, attestation: { ...base.attestation, ...over } }] },
    });
    expect(`${JSON.stringify(over)}: ${codeOf(() => verifyProvenance(tampered.manifest, tampered.evidence, card))}`)
      .toBe(`${JSON.stringify(over)}: ${code}`);
  }
});

it("verified_source_passes_exposed_frozen", () => {
  const card = makeCard();
  const clean = pod(card, [pass(["a1", "a2"], ["a2"], digest("7")), pass(["a3"], [], digest("8"))]);
  const result = verifyProvenance(clean.manifest, clean.evidence, card);
  const parsed = parseDatasetManifest(clean.manifest);
  expect(result.sourcePasses.blocks).toEqual([...parsed.goldProvenance.sourcePasses]);
  expect(Object.isFrozen(result.sourcePasses)).toBe(true);
  expect(Object.isFrozen(result.sourcePasses.blocks)).toBe(true);
  expect(Object.isFrozen(result.sourcePasses.blocks[0])).toBe(true);
  expect(Object.isFrozen(result.sourcePasses.governing)).toBe(true);
  expect(Object.isFrozen(result.sourcePasses.governing[0])).toBe(true);
});

it("governing_block_is_last_reader", () => {
  const card = makeCard();
  const clean = pod(card, [
    pass(["a1"], [], digest("7")),
    pass(["a1", "a2"], ["a2"], digest("8")),
    pass(["a2", "a3"], ["a3"], digest("9")),
  ]);
  const result = verifyProvenance(clean.manifest, clean.evidence, card);
  expect(result.sourcePasses.governing).toEqual([
    { itemId: "a1", blockIndex: 1, disagreement: false },
    { itemId: "a2", blockIndex: 2, disagreement: false },
    { itemId: "a3", blockIndex: 2, disagreement: true },
  ]);
});
