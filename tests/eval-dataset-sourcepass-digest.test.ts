import { expect, it } from "vitest";
import { digestOfPreimage } from "../src/ontology-guardian/canonical.js";
import { sourcePassBlockDigestOf } from "../src/eval/dataset.js";
import type { SourcePassBlock } from "../src/eval/dataset.js";
import { digest } from "./eval-dataset-fixture.js";
import { gold, identity, parseGold, passBlock, replay } from "./eval-dataset-sourcepass-fixture.js";
import type { Rec } from "./eval-dataset-sourcepass-fixture.js";

const blockOf = (value: Rec): SourcePassBlock => parseGold(gold([value])).sourcePasses[0]!;
const digestOf = (value: Rec) => sourcePassBlockDigestOf(blockOf(value));

it("block_digest_pins_the_documented_preimage", () => {
  const preimage = {
    kind: "engram.eval.dataset.source-pass-block/v1",
    arbitration: { arbiterIdentity: { model: "arbiter-model", modelVersion: "2", effort: "max" }, disagreementTotal: 1 },
    passItemsDigest: digest("a"),
    disagreementItemsDigest: digest("b"),
    sourcePassManifestDigest: digest("7"),
    replay: { predecessorDatasetDigest: digest("1"), successorCardDigest: digest("2"), selectionRuleDigest: digest("3") },
  };
  expect(sourcePassBlockDigestOf(blockOf(passBlock({ replay: replay() })))).toBe(digestOfPreimage(preimage));
});

it("block_digest_changes_for_every_field", () => {
  const base = digestOf(passBlock());
  const variants: readonly (readonly [string, Rec])[] = [
    ["arbiterIdentity.model", passBlock({ arbitration: { arbiterIdentity: identity({ model: "other" }), disagreementTotal: 1 } })],
    ["arbiterIdentity.modelVersion", passBlock({ arbitration: { arbiterIdentity: identity({ modelVersion: "3" }), disagreementTotal: 1 } })],
    ["arbiterIdentity.modelVersion absent", passBlock({ arbitration: { arbiterIdentity: { model: "arbiter-model", effort: "max" }, disagreementTotal: 1 } })],
    ["arbiterIdentity.effort", passBlock({ arbitration: { arbiterIdentity: identity({ effort: "low" }), disagreementTotal: 1 } })],
    ["disagreementTotal", passBlock({ arbitration: { arbiterIdentity: identity(), disagreementTotal: 2 } })],
    ["passItemsDigest", passBlock({ passItemsDigest: digest("c") })],
    ["disagreementItemsDigest", passBlock({ disagreementItemsDigest: digest("d") })],
    ["sourcePassManifestDigest", passBlock({ sourcePassManifestDigest: digest("8") })],
    ["replay", passBlock({ replay: replay() })],
    ["replay.predecessorDatasetDigest", passBlock({ replay: replay({ predecessorDatasetDigest: digest("4") }) })],
    ["replay.successorCardDigest", passBlock({ replay: replay({ successorCardDigest: digest("5") }) })],
    ["replay.selectionRuleDigest", passBlock({ replay: replay({ selectionRuleDigest: digest("6") }) })],
  ];
  for (const [field, variant] of variants) {
    expect(`${field}: ${digestOf(variant) === base}`).toBe(`${field}: false`);
  }
});
