import { expect, it, vi } from "vitest";
import { digest, fixture, seal } from "./eval-dataset-fixture.js";
import { datasetManifestDigest, parseDatasetManifest, sourcePassBlockDigestOf } from "../src/eval/dataset.js";
import type { SourcePassBlock } from "../src/eval/dataset.js";

type Rec = Record<string, unknown>;

function identity(over: Rec = {}): Rec {
  return Object.assign({ model: "arbiter-model", modelVersion: "2", effort: "max" }, over);
}

function passBlock(over: Rec = {}): Rec {
  const base: Rec = {
    arbitration: { arbiterIdentity: identity(), disagreementTotal: 1 },
    passItemsDigest: digest("a"),
    disagreementItemsDigest: digest("b"),
    sourcePassManifestDigest: digest("7"),
  };
  return Object.assign(base, over);
}

const withBlocks = (sourcePasses: Rec[]) => seal({ ...fixture(), goldProvenance: { sourcePasses: sourcePasses as unknown as SourcePassBlock[] } });
const parseBlocks = (sourcePasses: Rec[]) => () => parseDatasetManifest(withBlocks(sourcePasses));

it("arbiter_identity_refuses_seat_members", () => {
  for (const extra of [{ promptDigest: digest("1") }, { rubricVersion: "r1" }, { promptId: "p1" }]) {
    const block = passBlock({ arbitration: { arbiterIdentity: identity(extra), disagreementTotal: 1 } });
    expect(parseBlocks([block])).toThrow(/closed/);
  }
  const nullVersion = passBlock({ arbitration: { arbiterIdentity: identity({ modelVersion: null }), disagreementTotal: 1 } });
  expect(parseBlocks([nullVersion])).toThrow(/modelVersion/);
});

it("arbitration_closed_two_members", () => {
  const missingTotal = passBlock({ arbitration: { arbiterIdentity: identity() } });
  expect(parseBlocks([missingTotal])).toThrow(/closed/);
  const extra = passBlock({ arbitration: { arbiterIdentity: identity(), disagreementTotal: 1, note: "x" } });
  expect(parseBlocks([extra])).toThrow(/closed/);
  const missingIdentity = passBlock({ arbitration: { disagreementTotal: 1 } });
  expect(parseBlocks([missingIdentity])).toThrow(/closed/);
});

it("disagreement_total_safe_integer", () => {
  for (const total of [-1, 1.5, 2 ** 53]) {
    const block = passBlock({ arbitration: { arbiterIdentity: identity(), disagreementTotal: total } });
    expect(parseBlocks([block])).toThrow(/disagreementTotal/);
  }
  const nanSealed = withBlocks([passBlock()]);
  (nanSealed.goldProvenance.sourcePasses[0]!.arbitration as unknown as Rec).disagreementTotal = Number.NaN;
  expect(() => parseDatasetManifest(nanSealed)).toThrow(/disagreementTotal/);
  const zero = passBlock({ arbitration: { arbiterIdentity: identity(), disagreementTotal: 0 } });
  expect(parseDatasetManifest(withBlocks([zero])).goldProvenance.sourcePasses[0]!.arbitration.disagreementTotal).toBe(0);
});

it("single_arbiter_per_pass", () => {
  const asArray = passBlock({ arbitration: { arbiterIdentity: [identity()], disagreementTotal: 1 } });
  expect(parseBlocks([asArray])).toThrow(/plain object/);
  const asString = passBlock({ arbitration: { arbiterIdentity: "arbiter-model", disagreementTotal: 1 } });
  expect(parseBlocks([asString])).toThrow(/plain object/);
  const second = passBlock({ arbitration: { arbiterIdentity: identity({ secondArbiter: identity() }), disagreementTotal: 1 } });
  expect(parseBlocks([second])).toThrow(/closed/);
});

it("arbiter_not_validated_against_total", () => {
  const small = passBlock({ arbitration: { arbiterIdentity: { model: "Fable 5.2", effort: "max" }, disagreementTotal: 0 } });
  const large = passBlock({
    arbitration: { arbiterIdentity: { model: "Opus 5.5", effort: "xhigh" }, disagreementTotal: 51 },
    sourcePassManifestDigest: digest("8"),
  });
  const sameModel = passBlock({
    arbitration: { arbiterIdentity: { model: "Fable 5.2", effort: "max" }, disagreementTotal: 999 },
    sourcePassManifestDigest: digest("9"),
  });
  const parsed = parseDatasetManifest(withBlocks([small, large, sameModel]));
  expect(parsed.goldProvenance.sourcePasses.map((block) => block.arbitration.disagreementTotal)).toEqual([0, 51, 999]);
});

it("block_bound_by_dataset_digest", () => {
  const sealed = withBlocks([passBlock()]);
  const parsed = parseDatasetManifest(sealed);
  expect(parsed.goldProvenance.sourcePasses).toHaveLength(1);
  const block = parsed.goldProvenance.sourcePasses[0]!;
  for (const container of [parsed.goldProvenance, parsed.goldProvenance.sourcePasses, block, block.arbitration, block.arbitration.arbiterIdentity]) {
    expect(Object.isFrozen(container)).toBe(true);
  }
  const tampered = passBlock({ arbitration: { arbiterIdentity: identity({ effort: "low" }), disagreementTotal: 1 } });
  expect(() => parseDatasetManifest({ ...sealed, goldProvenance: { sourcePasses: [tampered] } })).toThrow(/manifestDigest mismatch/);
  expect(parseDatasetManifest(withBlocks([tampered])).manifestDigest).not.toBe(sealed.manifestDigest);
  const replayBlock = passBlock({ replay: { predecessorDatasetDigest: digest("1"), successorCardDigest: digest("2"), selectionRuleDigest: digest("3") } });
  const replayParsed = parseDatasetManifest(withBlocks([replayBlock]));
  expect(replayParsed.goldProvenance.sourcePasses[0]!.replay?.selectionRuleDigest).toBe(digest("3"));
  expect(sourcePassBlockDigestOf(replayParsed.goldProvenance.sourcePasses[0]!)).not.toBe(sourcePassBlockDigestOf(block));
  expect(parseBlocks([passBlock({ replay: { predecessorDatasetDigest: digest("1"), successorCardDigest: digest("2") } })])).toThrow(/closed/);
});

it("duplicate_source_pass_manifest_refused", () => {
  const block = passBlock();
  expect(parseBlocks([block, passBlock()])).toThrow(/duplicate sourcePassManifestDigest/);
  const conflicting = passBlock({ passItemsDigest: digest("d") });
  expect(parseBlocks([block, conflicting])).toThrow(/duplicate sourcePassManifestDigest/);
});

it("source_pass_reorder_changes_manifest_digest", () => {
  const first = passBlock();
  const second = passBlock({ passItemsDigest: digest("c"), sourcePassManifestDigest: digest("8") });
  const forward = withBlocks([first, second]);
  const reversed = withBlocks([second, first]);
  expect(datasetManifestDigest(reversed)).not.toBe(datasetManifestDigest(forward));
  expect(datasetManifestDigest(withBlocks([first]))).not.toBe(datasetManifestDigest(forward));
  const replaced = passBlock({ arbitration: { arbiterIdentity: identity({ effort: "low" }), disagreementTotal: 1 }, sourcePassManifestDigest: digest("8") });
  expect(datasetManifestDigest(withBlocks([first, replaced]))).not.toBe(datasetManifestDigest(forward));
  expect(parseDatasetManifest(forward).goldProvenance.sourcePasses.map((block: SourcePassBlock) => block.sourcePassManifestDigest))
    .toEqual([digest("7"), digest("8")]);
  expect(parseDatasetManifest(reversed).goldProvenance.sourcePasses.map((block: SourcePassBlock) => block.sourcePassManifestDigest))
    .toEqual([digest("8"), digest("7")]);
});

it("source_pass_parser_refuses_inherited_symbol_and_accessor_keys", () => {
  for (const key of ["extra", Symbol("extra")]) {
    const brokenGold = withBlocks([passBlock()]);
    Object.defineProperty(brokenGold.goldProvenance, key, { value: true, configurable: true });
    expect(() => parseDatasetManifest(brokenGold)).toThrow(/closed/);
    const brokenBlock = withBlocks([passBlock()]);
    Object.defineProperty(brokenBlock.goldProvenance.sourcePasses[0]!, key, { value: true, configurable: true });
    expect(() => parseDatasetManifest(brokenBlock)).toThrow(/closed/);
  }
  const get = vi.fn(() => "arbiter-model");
  const accessor = withBlocks([passBlock()]);
  Object.defineProperty(accessor.goldProvenance.sourcePasses[0]!.arbitration.arbiterIdentity, "model", { get, configurable: true });
  expect(() => parseDatasetManifest(accessor)).toThrow(/data properties/);
  expect(get).not.toHaveBeenCalled();
  const inherited = withBlocks([passBlock()]);
  const inheritedBlock = inherited.goldProvenance.sourcePasses[0]!;
  (inheritedBlock.arbitration as unknown as Rec).arbiterIdentity = Object.create(inheritedBlock.arbitration.arbiterIdentity);
  expect(() => parseDatasetManifest(inherited)).toThrow(/plain object/);
});
