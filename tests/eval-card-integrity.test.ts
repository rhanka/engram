// EM-M1a2 (L10b, SPEC §2; REVIEW A-M2, A-M3): card integrity. Boundary-rule lockstep across
// classes[*].boundaryRules, the toleranceSeed lines and every J-CLASS rubric manifest; promptDigest
// recomputed from the compiled prompt bytes (fake port, no filesystem); cardVersion succession
// against the predecessor card. Digests are built here with node:crypto, so the validators are
// checked against bytes the fixture owns rather than against their own helper.
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { JUDGE_TYPES } from "../src/eval/judge-types.js";
import type { SeatRow } from "../src/eval/seat-registry.js";
import {
  assertCardIntegrity,
  verifyCardSuccession,
  verifyPromptPinning,
  verifyRuleLockstep,
  type CompiledPromptPort,
  type IntegrityRefusal,
  type PromptRef,
} from "../src/eval/card-integrity.js";

const sha = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex");
const dig = (digit: string): string => digit.repeat(64);
interface Rule {
  readonly ruleId: string;
  readonly ruleText: string;
}
const RULE_A: Rule = { ruleId: "boundary-control-above-50", ruleText: "Corporate control passes strictly above 50 percent." };
const RULE_B: Rule = { ruleId: "boundary-secondary-only-transfer", ruleText: "A 100 percent secondary-only transfer stays out." };
const ruleRow = (rule: Rule, digest: string = sha(rule.ruleText)): Record<string, unknown> =>
  ({ ruleId: rule.ruleId, ruleText: rule.ruleText, ruleTextDigest: digest });
const ruleIds = (): string[] => [RULE_A.ruleId, RULE_B.ruleId];
const ruleDigests = (): Record<string, string> => ({ [RULE_A.ruleId]: sha(RULE_A.ruleText), [RULE_B.ruleId]: sha(RULE_B.ruleText) });
const manifest = (): Record<string, unknown> => ({ rubricRuleIds: ruleIds(), rubricRuleDigests: ruleDigests() });
const TYPES: readonly string[] = JUDGE_TYPES.map((entry) => entry.type);
const compiled = (judgeType: string, seatId: string): string => `compiled ${judgeType} prompt for ${seatId}\n`;
const pinFor = (judgeType: string, seatId: string): Record<string, unknown> =>
  ({ promptId: `prompt-${judgeType}`, promptDigest: sha(compiled(judgeType, seatId)), rubricVersion: "r1",
    ...(judgeType === "J-CLASS" ? manifest() : {}) });
const promptsFor = (seatId: string): Record<string, Record<string, unknown>> =>
  Object.fromEntries(TYPES.map((judgeType) => [judgeType, pinFor(judgeType, seatId)]));
const seatFor = (seatId: string, model: string, modelVersion: string): Record<string, unknown> =>
  ({ provider: "mesh", seatId, identity: { model, modelVersion, prompts: promptsFor(seatId) } });
const row = (seatId: string, maker: string, model: string | null, modelVersion: string | null): SeatRow =>
  ({ provider: "mesh", seatId, maker, model, modelVersion });
const ROWS: readonly SeatRow[] = [
  row("atlas-seat-1", "atlas", "model-a", "va"),
  row("boreal-seat-1", "boreal", "model-b", "vb"),
  row("cobalt-seat-1", "cobalt", "model-c", "vc"),
];
const CARD: Record<string, unknown> = {
  schema: "engram.eval.task-card/v1",
  cardVersion: "1.0.0",
  predecessorCardDigest: null,
  classes: [
    { id: "fundraising", boundaryRules: [ruleRow(RULE_A)] },
    { id: "acquisition", boundaryRules: [ruleRow(RULE_B)] },
  ],
  toleranceSeed: {
    whatMatters_MustReject: [ruleRow(RULE_A), "Co-equal mergers stay out (free text: carries no rule id)."],
    tolerableFuzziness_MustAccept: [ruleRow(RULE_B)],
  },
  judges: {
    judgeConfigs: {
      "cfg-1": {
        primaryA: seatFor("atlas-seat-1", "model-a", "va"),
        primaryB: seatFor("boreal-seat-1", "model-b", "vb"),
        tieBreaker: seatFor("cobalt-seat-1", "model-c", "vc"),
      },
    },
  },
};
type Rec = Record<string, unknown>;
const clone = (input: Rec): Rec => JSON.parse(JSON.stringify(input)) as Rec;
const value = (mutate?: (card: Rec) => void): Rec => {
  const card = clone(CARD);
  if (mutate) mutate(card);
  return card;
};
const classOf = (card: Rec, index: number): Rec => (card.classes as Rec[])[index] as Rec;
const rulesOf = (card: Rec, index: number): Rec[] => classOf(card, index).boundaryRules as Rec[];
interface Seed {
  whatMatters_MustReject: unknown[];
  tolerableFuzziness_MustAccept: unknown[];
}
const seedOf = (card: Rec): Seed => card.toleranceSeed as Seed;
const configOf = (card: Rec): Rec => ((card.judges as Rec).judgeConfigs as Rec)["cfg-1"] as Rec;
const seatOf = (card: Rec, seatKey: string): Rec => configOf(card)[seatKey] as Rec;
const pinsOf = (card: Rec, seatKey: string): Record<string, Rec> =>
  (seatOf(card, seatKey).identity as Rec).prompts as Record<string, Rec>;
const pinOf = (card: Rec, seatKey: string, judgeType: string): Rec => pinsOf(card, seatKey)[judgeType] as Rec;
const classPins = (): Array<[string, string]> => [["primaryA", "atlas-seat-1"], ["primaryB", "boreal-seat-1"], ["tieBreaker", "cobalt-seat-1"]];
const defaultBytes = (ref: PromptRef): string | null => compiled(ref.judgeType, ref.seatId);
type PortSpy = CompiledPromptPort & { readonly seen: readonly PromptRef[] };
const portOf = (bytes: (ref: PromptRef) => string | null = defaultBytes): PortSpy => {
  const seen: PromptRef[] = [];
  const port = (ref: PromptRef): string | null => {
    seen.push(ref);
    return bytes(ref);
  };
  return Object.assign(port, { seen });
};
const refusalOf = (verdict: { readonly ok: boolean }): IntegrityRefusal => {
  if (verdict.ok) throw new Error("validator accepted a card it must refuse");
  return verdict as IntegrityRefusal;
};
const lockstepRefusal = (card: unknown): IntegrityRefusal => refusalOf(verifyRuleLockstep(card));
const digestOf = (card: Rec): string => {
  const verdict = verifyCardSuccession(card, card);
  if (!verdict.ok) throw new Error(`fixture card refused as its own predecessor: ${verdict.reason}`);
  return verdict.cardDigest;
};

describe("eval card integrity (EM-M1a2, SPEC §2; REVIEW A-M2, A-M3)", () => {
  it("lockstep_rule_sets_must_match_across_classes_seed_and_rubric", () => {
    const accepted = verifyRuleLockstep(value());
    expect(accepted.ok).toBe(true);
    expect(accepted.ok && accepted.ruleIds).toEqual(ruleIds());
    const emptySeed = lockstepRefusal(value((card) => {
      seedOf(card).whatMatters_MustReject = [];
      seedOf(card).tolerableFuzziness_MustAccept = [];
    }));
    expect(emptySeed.code).toBe("LOCKSTEP_RULE_SET_MISMATCH");
    expect(emptySeed.conflictingRuleIds).toEqual(ruleIds());
    const droppedManifest = lockstepRefusal(value((card) => {
      pinOf(card, "tieBreaker", "J-CLASS").rubricRuleIds = [RULE_A.ruleId];
      pinOf(card, "tieBreaker", "J-CLASS").rubricRuleDigests = { [RULE_A.ruleId]: sha(RULE_A.ruleText) };
    }));
    expect(droppedManifest.code).toBe("LOCKSTEP_RULE_SET_MISMATCH");
    expect(droppedManifest.conflictingRuleIds).toEqual([RULE_B.ruleId]);
    const incoherentManifest = lockstepRefusal(value((card) => {
      pinOf(card, "primaryB", "J-CLASS").rubricRuleDigests = { [RULE_A.ruleId]: sha(RULE_A.ruleText) };
    }));
    expect(incoherentManifest.code).toBe("CARD_SHAPE_REFUSED");
    const extraManifest = lockstepRefusal(value((card) => {
      pinOf(card, "primaryA", "J-CLASS").rubricRuleIds = [...ruleIds(), "boundary-only-in-rubric"];
      pinOf(card, "primaryA", "J-CLASS").rubricRuleDigests = { ...ruleDigests(), "boundary-only-in-rubric": dig("f") };
    }));
    expect(extraManifest.code).toBe("LOCKSTEP_RULE_SET_MISMATCH");
    expect(extraManifest.conflictingRuleIds).toEqual(["boundary-only-in-rubric"]);
    const extraClass = lockstepRefusal(value((card) => {
      rulesOf(card, 0).push(ruleRow({ ruleId: "boundary-only-in-class", ruleText: "Declared by a class alone." }));
    }));
    expect(extraClass.code).toBe("LOCKSTEP_RULE_SET_MISMATCH");
    expect(extraClass.conflictingRuleIds).toEqual(["boundary-only-in-class"]);
    const noRules = verifyRuleLockstep(value((card) => {
      delete classOf(card, 0).boundaryRules;
      delete classOf(card, 1).boundaryRules;
      seedOf(card).whatMatters_MustReject = ["Free text only."];
      seedOf(card).tolerableFuzziness_MustAccept = ["Free text only, on the tolerable side."];
      for (const [seatKey] of classPins()) {
        delete pinOf(card, seatKey, "J-CLASS").rubricRuleIds;
        delete pinOf(card, seatKey, "J-CLASS").rubricRuleDigests;
      }
    }));
    expect(noRules.ok).toBe(true);
    expect(noRules.ok && noRules.ruleIds).toEqual([]);
  });

  it("lockstep_rule_rows_are_closed_and_refuse_non_plain_or_inherited_entries", () => {
    const cases: Array<[string, (card: Rec) => void]> = [
      ["unknown key in a rule row", (card) => { rulesOf(card, 0)[0]!.severity = "hard"; }],
      ["unknown key in a rubric id list", (card) => { pinOf(card, "primaryA", "J-CLASS").rubricRules = []; }],
      ["array used as a rule row", (card) => { rulesOf(card, 0)[0] = [RULE_A.ruleId, RULE_A.ruleText] as unknown as Rec; }],
      ["inherited ruleId", (card) => { rulesOf(card, 0)[0] = Object.create(ruleRow(RULE_A)) as Rec; }],
      ["class instance as a rule row", (card) => { rulesOf(card, 0)[0] = new (class Row { ruleId = RULE_A.ruleId; })() as unknown as Rec; }],
      ["date as a rule row", (card) => { rulesOf(card, 0)[0] = new Date(0) as unknown as Rec; }],
      ["padded ruleTextDigest", (card) => { rulesOf(card, 0)[0]!.ruleTextDigest = ` ${sha(RULE_A.ruleText)}`; }],
      ["rubric digest for an unlisted id", (card) => {
        pinOf(card, "primaryA", "J-CLASS").rubricRuleDigests = { ...ruleDigests(), "boundary-stray": dig("f") };
      }],
      ["rubric digests not an object", (card) => { pinOf(card, "primaryA", "J-CLASS").rubricRuleDigests = ruleIds(); }],
    ];
    for (const [label, mutate] of cases) {
      const verdict = verifyRuleLockstep(value(mutate));
      expect([label, verdict.ok]).toEqual([label, false]);
      expect([label, refusalOf(verdict).code]).toEqual([label, "CARD_SHAPE_REFUSED"]);
    }
    for (const broken of [[], new Map(), new Date(0), Object.create(CARD)]) {
      expect(refusalOf(verifyRuleLockstep(broken)).code).toBe("CARD_SHAPE_REFUSED");
    }
  });

  it("lockstep_rule_text_digest_mismatch_refused", () => {
    const editedText = lockstepRefusal(value((card) => {
      rulesOf(card, 0)[0]!.ruleText = `${RULE_A.ruleText} Amended after S0.`;
    }));
    expect(editedText.code).toBe("LOCKSTEP_RULE_DIGEST_MISMATCH");
    expect(editedText.conflictingRuleIds).toEqual([RULE_A.ruleId]);
    const redigested = lockstepRefusal(value((card) => {
      seedOf(card).whatMatters_MustReject[0] = ruleRow({ ruleId: RULE_A.ruleId, ruleText: "Co-equal mergers stay out." });
    }));
    expect(redigested.code).toBe("LOCKSTEP_RULE_DIGEST_MISMATCH");
    expect(redigested.conflictingRuleIds).toEqual([RULE_A.ruleId]);
    const stale = lockstepRefusal(value((card) => {
      rulesOf(card, 1)[0]!.ruleTextDigest = dig("a");
      seedOf(card).tolerableFuzziness_MustAccept[0] = ruleRow(RULE_B, dig("a"));
      for (const [seatKey] of classPins()) {
        pinOf(card, seatKey, "J-CLASS").rubricRuleDigests = { ...ruleDigests(), [RULE_B.ruleId]: dig("a") };
      }
    }));
    expect(stale.code).toBe("LOCKSTEP_RULE_DIGEST_MISMATCH");
    expect(stale.conflictingRuleIds).toEqual([RULE_B.ruleId]);
    const sameIdTwoTexts = lockstepRefusal(value((card) => {
      rulesOf(card, 1).push(ruleRow({ ruleId: RULE_B.ruleId, ruleText: "A rival wording for the same id." }));
    }));
    expect(sameIdTwoTexts.code).toBe("LOCKSTEP_RULE_DIGEST_MISMATCH");
    expect(sameIdTwoTexts.conflictingRuleIds).toEqual([RULE_B.ruleId]);
    expect(lockstepRefusal(value((card) => {
      rulesOf(card, 0)[0]!.ruleText = `${RULE_A.ruleText} Amended.`;
      rulesOf(card, 1)[0]!.ruleText = `${RULE_B.ruleText} Amended.`;
    })).conflictingRuleIds).toEqual(ruleIds());
  });

  it("prompt_digest_recomputed_from_compiled_bytes", () => {
    const port = portOf();
    const verdict = verifyPromptPinning(value(), { rows: ROWS, readPrompt: port });
    expect(verdict.ok).toBe(true);
    expect(verdict.ok && verdict.verifiedPromptCount).toBe(TYPES.length * 3);
    expect(port.seen.length).toBe(TYPES.length * 3);
    expect(port.seen[0]).toEqual({
      judgeConfigId: "cfg-1",
      seatId: "atlas-seat-1",
      judgeType: "J-CITE",
      promptId: "prompt-J-CITE",
      promptDigest: sha(compiled("J-CITE", "atlas-seat-1")),
      rubricVersion: "r1",
      promptPath: null,
    });
    const edited = refusalOf(verifyPromptPinning(value(), { rows: ROWS, readPrompt: portOf((ref) => `${defaultBytes(ref)}edited`) }));
    expect(edited.code).toBe("PROMPT_DIGEST_UNVERIFIED");
    expect(edited.reason).toMatch(/prompt-J-CITE/);
    const unbacked = refusalOf(verifyPromptPinning(value((card) => {
      pinOf(card, "primaryB", "J-ABSENCE").promptDigest = dig("0");
    }), { rows: ROWS, readPrompt: portOf() }));
    expect(unbacked.code).toBe("PROMPT_DIGEST_UNVERIFIED");
    const missing = refusalOf(verifyPromptPinning(value(), {
      rows: ROWS,
      readPrompt: portOf((ref) => (ref.judgeType === "J-EQUIV" && ref.seatId === "cobalt-seat-1" ? null : defaultBytes(ref))),
    }));
    expect(missing.code).toBe("PROMPT_DIGEST_UNVERIFIED");
    expect(missing.reason).toMatch(/cobalt-seat-1/);
    const strayKey = refusalOf(verifyPromptPinning(value((card) => {
      pinOf(card, "primaryA", "J-CITE").rubricVersion = "r2";
      pinOf(card, "primaryA", "J-CITE").auditSampleSeed = dig("b");
    }), { rows: ROWS, readPrompt: portOf() }));
    expect(strayKey.code).toBe("CARD_SHAPE_REFUSED");
    const manifestOnWrongType = refusalOf(verifyPromptPinning(value((card) => {
      pinOf(card, "primaryA", "J-CITE").rubricRuleIds = [];
      pinOf(card, "primaryA", "J-CITE").rubricRuleDigests = {};
    }), { rows: ROWS, readPrompt: portOf() }));
    expect(manifestOnWrongType.code).toBe("CARD_SHAPE_REFUSED");
    const halfManifest = refusalOf(verifyPromptPinning(value((card) => {
      delete pinOf(card, "tieBreaker", "J-CLASS").rubricRuleDigests;
    }), { rows: ROWS, readPrompt: portOf() }));
    expect(halfManifest.code).toBe("CARD_SHAPE_REFUSED");
    const withPath = value((card) => {
      pinOf(card, "primaryA", "J-CITE").promptPath = "prompts/jcite-atlas.txt";
    });
    const pathPort = portOf();
    expect(verifyPromptPinning(withPath, { rows: ROWS, readPrompt: pathPort }).ok).toBe(true);
    const pathRef = pathPort.seen.find((ref) => ref.seatId === "atlas-seat-1" && ref.judgeType === "J-CITE");
    expect(pathRef?.promptPath).toBe("prompts/jcite-atlas.txt");
    const paddedPath = refusalOf(verifyPromptPinning(value((card) => {
      pinOf(card, "primaryA", "J-CITE").promptPath = " prompts/jcite-atlas.txt ";
    }), { rows: ROWS, readPrompt: portOf() }));
    expect(paddedPath.code).toBe("CARD_SHAPE_REFUSED");
    const unknownType = refusalOf(verifyPromptPinning(value((card) => {
      pinsOf(card, "primaryA")["J-FOO"] = pinFor("J-FOO", "atlas-seat-1");
    }), { rows: ROWS, readPrompt: portOf() }));
    expect(unknownType.code).toBe("CARD_SHAPE_REFUSED");
    expect(unknownType.reason).toMatch(/J-FOO/);
  });

  it("seat_identity_must_match_production_registry", () => {
    const production = refusalOf(assertCardIntegrity(value(), portOf()));
    expect(production.code).toBe("SEAT_IDENTITY_UNREGISTERED");
    expect(production.reason).toMatch(/atlas-seat-1/);
    expect(verifyPromptPinning(value(), { rows: ROWS, readPrompt: portOf() }).ok).toBe(true);
    const relabelledModel = refusalOf(verifyPromptPinning(value((card) => {
      (seatOf(card, "primaryA").identity as Rec).model = "model-z";
    }), { rows: ROWS, readPrompt: portOf() }));
    expect(relabelledModel.code).toBe("SEAT_IDENTITY_UNREGISTERED");
    expect(relabelledModel.reason).toMatch(/model-z/);
    const relabelledVersion = refusalOf(verifyPromptPinning(value((card) => {
      (seatOf(card, "tieBreaker").identity as Rec).modelVersion = "vc-next";
    }), { rows: ROWS, readPrompt: portOf() }));
    expect(relabelledVersion.code).toBe("SEAT_IDENTITY_UNREGISTERED");
    const unmapped = refusalOf(verifyPromptPinning(value((card) => {
      seatOf(card, "primaryB").seatId = "unnamed-seat-9";
    }), { rows: ROWS, readPrompt: portOf() }));
    expect(unmapped.code).toBe("SEAT_IDENTITY_UNREGISTERED");
    expect(unmapped.reason).toMatch(/unnamed-seat-9/);
    const unpinnedRow = refusalOf(verifyPromptPinning(value(), {
      rows: [row("atlas-seat-1", "atlas", "model-a", null), row("boreal-seat-1", "boreal", "model-b", "vb")],
      readPrompt: portOf(),
    }));
    expect(unpinnedRow.code).toBe("SEAT_IDENTITY_UNREGISTERED");
    expect(unpinnedRow.reason).toMatch(/unpinned/);
    const port = portOf();
    const lockstepFirst = refusalOf(assertCardIntegrity(value((card) => {
      seedOf(card).tolerableFuzziness_MustAccept = [];
    }), port));
    expect(lockstepFirst.code).toBe("LOCKSTEP_RULE_SET_MISMATCH");
    expect(port.seen.length).toBe(0);
  });

  it("card_version_bump_checked_against_predecessor", () => {
    const prev = value();
    const prevDigest = digestOf(prev);
    const unchanged = verifyCardSuccession(prev, value());
    expect(unchanged.ok).toBe(true);
    expect(unchanged.ok && unchanged.cardDigest).toBe(prevDigest);
    const bumped = verifyCardSuccession(prev, value((card) => {
      card.cardVersion = "1.1.0";
      card.predecessorCardDigest = prevDigest;
      rulesOf(card, 0)[0]!.ruleText = `${RULE_A.ruleText} Amended.`;
    }));
    expect(bumped.ok).toBe(true);
    expect(bumped.ok && bumped.cardVersion).toBe("1.1.0");
    const noBump = refusalOf(verifyCardSuccession(prev, value((card) => {
      card.predecessorCardDigest = prevDigest;
      rulesOf(card, 0)[0]!.ruleText = `${RULE_A.ruleText} Amended.`;
    })));
    expect(noBump.code).toBe("CARD_SUCCESSION_UNBOUND");
    expect(noBump.reason).toMatch(/cardVersion/);
    const similarVersion = refusalOf(verifyCardSuccession(prev, value((card) => {
      card.cardVersion = "1.0.0";
      card.predecessorCardDigest = prevDigest;
      card.classes = [];
    })));
    expect(similarVersion.code).toBe("CARD_SUCCESSION_UNBOUND");
    const unbound = refusalOf(verifyCardSuccession(prev, value((card) => {
      card.cardVersion = "1.1.0";
    })));
    expect(unbound.code).toBe("CARD_SUCCESSION_UNBOUND");
    expect(unbound.reason).toMatch(/predecessorCardDigest/);
    const wrongPredecessor = refusalOf(verifyCardSuccession(prev, value((card) => {
      card.cardVersion = "1.1.0";
      card.predecessorCardDigest = dig("f");
    })));
    expect(wrongPredecessor.code).toBe("CARD_SUCCESSION_UNBOUND");
    const numeric = value((card) => { card.cardVersion = "1.9.0"; });
    const numericNext = value((card) => {
      card.cardVersion = "1.10.0";
      card.predecessorCardDigest = digestOf(numeric);
      rulesOf(card, 0)[0]!.ruleText = `${RULE_A.ruleText} Amended.`;
    });
    expect(verifyCardSuccession(numeric, numericNext).ok).toBe(true);
    const downgrade = refusalOf(verifyCardSuccession(numeric, value((card) => {
      card.cardVersion = "1.8.9";
      card.predecessorCardDigest = digestOf(numeric);
      card.classes = [];
    })));
    expect(downgrade.code).toBe("CARD_SUCCESSION_UNBOUND");
    const registeredDigest = verifyCardSuccession({ cardDigest: digestOf(numeric), cardVersion: "1.9.0" }, numericNext);
    expect(registeredDigest.ok).toBe(true);
    const registeredNext = verifyCardSuccession(numeric, {
      cardDigest: dig("c"),
      cardVersion: "1.10.0",
      predecessorCardDigest: digestOf(numeric),
    });
    expect(registeredNext.ok).toBe(true);
    expect(registeredNext.ok && registeredNext.cardDigest).toBe(dig("c"));
    const cyclic: Rec = { cardVersion: "2.0.0", predecessorCardDigest: prevDigest };
    cyclic.self = cyclic;
    expect(refusalOf(verifyCardSuccession(prev, cyclic)).code).toBe("CARD_SHAPE_REFUSED");
    for (const cardVersion of ["1.0", "v1.0.0", "1.0.0-rc.1", ""]) {
      const verdict = verifyCardSuccession(prev, value((card) => {
        card.cardVersion = cardVersion;
        card.predecessorCardDigest = prevDigest;
      }));
      expect([cardVersion, refusalOf(verdict).code]).toEqual([cardVersion, "CARD_SHAPE_REFUSED"]);
    }
    expect(digestOf(value())).not.toBe(digestOf(value((card) => { card.classes = []; })));
  });
});
