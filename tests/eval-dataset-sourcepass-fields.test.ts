import { expect, it } from "vitest";
import { digest } from "./eval-dataset-fixture.js";
import { codeOf, gold, identity, parseGold, passBlock, refusalOf, replay } from "./eval-dataset-sourcepass-fixture.js";
import type { Rec } from "./eval-dataset-sourcepass-fixture.js";

type BlockOf = (value: unknown) => Rec;

function arbitrated(arbiterIdentity: unknown): Rec {
  return passBlock({ arbitration: { arbiterIdentity, disagreementTotal: 1 } });
}

const DIGEST_SITES: readonly (readonly [string, BlockOf])[] = [
  ["passItemsDigest", (value) => passBlock({ passItemsDigest: value })],
  ["disagreementItemsDigest", (value) => passBlock({ disagreementItemsDigest: value })],
  ["sourcePassManifestDigest", (value) => passBlock({ sourcePassManifestDigest: value })],
  ["replay.predecessorDatasetDigest", (value) => passBlock({ replay: replay({ predecessorDatasetDigest: value }) })],
  ["replay.successorCardDigest", (value) => passBlock({ replay: replay({ successorCardDigest: value }) })],
  ["replay.selectionRuleDigest", (value) => passBlock({ replay: replay({ selectionRuleDigest: value }) })],
];

const TEXT_SITES: readonly (readonly [string, BlockOf])[] = [
  ["model", (value) => arbitrated(identity({ model: value }))],
  ["effort", (value) => arbitrated(identity({ effort: value }))],
  ["modelVersion", (value) => arbitrated(identity({ modelVersion: value }))],
];

const digestOf = (sourcePasses: unknown) => parseGold(gold(sourcePasses)).sourcePasses[0]!;

it("every_digest_field_refuses_non_64_hex", () => {
  const bad: unknown[] = [digest("a").slice(0, 63), digest("A"), `${digest("a")}0`, 7, null];
  for (const [field, blockWith] of DIGEST_SITES) {
    for (const value of bad) {
      expect(`${field}: ${codeOf(() => parseGold(gold([blockWith(value)])))}`).toBe(`${field}: source_pass`);
    }
  }
  expect(digestOf([passBlock({ replay: replay() })]).replay?.successorCardDigest).toBe(digest("2"));
});

it("arbiter_text_fields_require_trimmed_strings", () => {
  const bad: unknown[] = [" model ", "", "  ", "2\n", 7, null, undefined, {}];
  for (const [field, blockWith] of TEXT_SITES) {
    for (const value of bad) {
      expect(`${field}: ${codeOf(() => parseGold(gold([blockWith(value)])))}`).toBe(`${field}: source_pass`);
    }
  }
  const absent = arbitrated({ model: "m", effort: "e" });
  expect(Object.hasOwn(digestOf([absent]).arbitration.arbiterIdentity, "modelVersion")).toBe(false);
});

it("optional_keys_present_with_undefined_refused", () => {
  expect(codeOf(() => parseGold(gold([passBlock({ replay: undefined })])))).toBe("closed");
  expect(codeOf(() => parseGold(gold([arbitrated(identity({ modelVersion: undefined }))])))).toBe("source_pass");
  expect(Object.hasOwn(digestOf([passBlock()]), "replay")).toBe(false);
  expect(Object.hasOwn(digestOf([passBlock({ replay: replay() })]), "replay")).toBe(true);
});

it("required_keys_absent_refused", () => {
  const without = (value: Rec, key: string): Rec => {
    const copy: Rec = { ...value };
    Reflect.deleteProperty(copy, key);
    return copy;
  };
  expect(codeOf(() => parseGold(gold([without(passBlock(), "passItemsDigest")])))).toBe("closed");
  expect(codeOf(() => parseGold(gold([without(passBlock(), "arbitration")])))).toBe("closed");
  expect(codeOf(() => parseGold(gold([arbitrated(without(identity(), "effort"))])))).toBe("closed");
  expect(codeOf(() => parseGold(gold([arbitrated(without(identity(), "model"))])))).toBe("closed");
});

it("parsed_arbiter_identity_is_frozen", () => {
  expect(Object.isFrozen(digestOf([passBlock()]).arbitration.arbiterIdentity)).toBe(true);
  const withoutVersion = digestOf([arbitrated({ model: "m", effort: "e" })]).arbitration.arbiterIdentity;
  expect(Object.isFrozen(withoutVersion)).toBe(true);
});

it("parsed_replay_binding_is_frozen", () => {
  const block = digestOf([passBlock({ replay: replay() })]);
  expect(Object.isFrozen(block.replay)).toBe(true);
  expect(block.replay?.predecessorDatasetDigest).toBe(digest("1"));
  expect(Object.isFrozen(block)).toBe(true);
});

it("source_passes_must_be_a_closed_dense_array", () => {
  const trailing = [passBlock()];
  trailing.length = 2;
  const leading: Rec[] = [];
  leading[1] = passBlock();
  const extra = Object.assign([passBlock()], { extra: true });
  const arrayLike: Rec = { 0: passBlock(), length: 1 };
  const cases: readonly (readonly [string, unknown])[] = [
    ["string", "x"], ["object", {}], ["null", null], ["undefined", undefined],
    ["trailing hole", trailing], ["leading hole", leading], ["extra property", extra], ["array-like", arrayLike],
  ];
  for (const [label, sourcePasses] of cases) {
    expect(`${label}: ${codeOf(() => parseGold(gold(sourcePasses)))}`).toBe(`${label}: closed`);
  }
  expect(parseGold(gold([passBlock()])).sourcePasses).toHaveLength(1);
});

it("closed_opt_message_names_the_defect", () => {
  const hiddenVersion = Object.defineProperty(identity(), "modelVersion", { value: "2", enumerable: false, configurable: true });
  const version = refusalOf(() => parseGold(gold([arbitrated(hiddenVersion)])));
  expect(version.code).toBe("closed");
  expect(version.message).toBe("eval-dataset: closed: arbiter identity.modelVersion must be an own enumerable data property");
  const hiddenItems = Object.defineProperty(passBlock(), "passItemsDigest", { value: digest("a"), enumerable: false, configurable: true });
  const items = refusalOf(() => parseGold(gold([hiddenItems])));
  expect(items.code).toBe("closed");
  expect(items.message).toBe("eval-dataset: closed: source pass block.passItemsDigest must be an own enumerable data property");
  const nullPrototype = Object.assign(Object.create(null) as Rec, { model: "arbiter-model", effort: "max" });
  const prototype = refusalOf(() => parseGold(gold([arbitrated(nullPrototype)])));
  expect(prototype.code).toBe("closed");
  expect(prototype.message).toBe("eval-dataset: closed: arbiter identity must be a plain object");
});
