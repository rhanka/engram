// C02 as-of selection (plan/11 C02; GC:153, GC:387): fold per-authority cursors
// inclusively through C01 projectEdits, then apply per-support closed intervals. No git, no files written.
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it, vi } from "vitest";
import {
  AsOfError, selectAsOf, type AsOfEditEvent, type AsOfOptions, type AsOfQuery, type AsOfSupport,
} from "../../src/corpus/as-of.js";
import { BACKEND_TEMPLATE_DIGEST, validateBackendTemplate } from "../../src/corpus/edits.js";
import { digestFor, slotKeyFor } from "../../src/corpus/identity.js";

function refused(action: () => unknown, suffix: string): void {
  let failure: unknown;
  try { action(); } catch (error) { failure = error; }
  expect(failure).toBeInstanceOf(AsOfError);
  expect(failure).toMatchObject({ code: `corpus-asof-${suffix}` });
}

type Over = Partial<AsOfSupport>;
const interval = (over: Over): AsOfSupport => ({
  assertion_id: "a1", authority: "auth-a", system_cursor: "1", validity_kind: "interval_ms",
  source_version: null, valid_from_ms: "1", valid_to_ms: "2", ...over,
});
const revision = (over: Over): AsOfSupport => ({
  assertion_id: "r1", authority: "auth-a", system_cursor: "1", validity_kind: "source_revision",
  source_version: "v1", valid_from_ms: null, valid_to_ms: null, ...over,
});
const query = (valid_as_of_ms: string, pins: [string, string][]): AsOfQuery => ({
  valid_as_of_ms, system_cursors: pins.map(([authority, cursor]) => ({ authority, cursor })),
});
const ids = (supports: readonly AsOfSupport[]): string[] => supports.map((s) => s.assertion_id);

describe("C02 as-of selection", () => {
  it("folds per-authority cursors inclusively before applying intervals", () => {
    const supports: AsOfSupport[] = [
      interval({ assertion_id: "a-at-pin", authority: "auth-a", system_cursor: "5" }),
      interval({ assertion_id: "a-beyond", authority: "auth-a", system_cursor: "6" }),
      interval({ assertion_id: "b-at-pin", authority: "auth-b", system_cursor: "2" }),
      interval({ assertion_id: "b-beyond", authority: "auth-b", system_cursor: "3" }),
      interval({ assertion_id: "c-unpinned", authority: "auth-c", system_cursor: "1" }),
    ];
    const atOne = selectAsOf(supports, query("1", [["auth-a", "5"], ["auth-b", "2"]]));
    expect(ids(atOne.eligible)).toEqual(["a-at-pin", "b-at-pin"]);
    expect(atOne.eligible_assertion_ids).toEqual(["a-at-pin", "b-at-pin"]);
    const raised = selectAsOf(supports, query("1", [["auth-a", "6"], ["auth-b", "3"], ["auth-c", "1"]]));
    expect(ids(raised.eligible)).toEqual(["a-at-pin", "a-beyond", "b-at-pin", "b-beyond", "c-unpinned"]);
  });

  it("contains a point interval only at its instant and an open interval from its start", () => {
    const point = interval({ assertion_id: "point", valid_from_ms: "5", valid_to_ms: "5" });
    const open = interval({ assertion_id: "open", system_cursor: "2", valid_from_ms: "4", valid_to_ms: null });
    const pins: [string, string][] = [["auth-a", "9"]];
    expect(ids(selectAsOf([point], query("4", pins)).eligible)).toEqual([]);
    expect(ids(selectAsOf([point], query("5", pins)).eligible)).toEqual(["point"]);
    expect(ids(selectAsOf([point], query("6", pins)).eligible)).toEqual([]);
    expect(ids(selectAsOf([open], query("3", pins)).eligible)).toEqual([]);
    expect(ids(selectAsOf([open], query("4", pins)).eligible)).toEqual(["open"]);
    expect(ids(selectAsOf([open], query("999999999999", pins)).eligible)).toEqual(["open"]);
    const negative = interval({ assertion_id: "neg", valid_from_ms: "-5", valid_to_ms: "-1" });
    expect(ids(selectAsOf([negative], query("-3", pins)).eligible)).toEqual(["neg"]);
    expect(ids(selectAsOf([negative], query("0", pins)).eligible)).toEqual([]);
  });

  it("leaves a hole at 3 between [1,2] and [4,5]", () => {
    const supports = [
      interval({ assertion_id: "first", valid_from_ms: "1", valid_to_ms: "2" }),
      interval({ assertion_id: "second", system_cursor: "2", valid_from_ms: "4", valid_to_ms: "5" }),
    ];
    const pins: [string, string][] = [["auth-a", "9"]];
    expect(ids(selectAsOf(supports, query("0", pins)).eligible)).toEqual([]);
    expect(ids(selectAsOf(supports, query("1", pins)).eligible)).toEqual(["first"]);
    expect(ids(selectAsOf(supports, query("2", pins)).eligible)).toEqual(["first"]);
    expect(ids(selectAsOf(supports, query("3", pins)).eligible)).toEqual([]);
    expect(ids(selectAsOf(supports, query("4", pins)).eligible)).toEqual(["second"]);
    expect(ids(selectAsOf(supports, query("5", pins)).eligible)).toEqual(["second"]);
    expect(ids(selectAsOf(supports, query("6", pins)).eligible)).toEqual([]);
  });

  it("keeps a source-revision support with unknown world time out of every world-time selection", () => {
    const supports = [
      revision({ assertion_id: "rev" }),
      interval({ assertion_id: "timed", system_cursor: "2" }),
    ];
    const pins: [string, string][] = [["auth-a", "9"]];
    for (const t of ["-999999999999", "0", "1", "999999999999"]) {
      const picked = selectAsOf(supports, query(t, pins));
      expect(ids(picked.revision_only)).toEqual(["rev"]);
      expect(ids(picked.eligible)).not.toContain("rev");
    }
    expect(ids(selectAsOf(supports, query("1", pins)).eligible)).toEqual(["timed"]);
    const unfolded = selectAsOf(supports, query("1", [["auth-a", "0"]]));
    expect(unfolded.revision_only).toEqual([]);
    expect(unfolded.eligible).toEqual([]);
  });

  it("applies each assertion's closed intervals per individual support", () => {
    const supports = [
      interval({ assertion_id: "shared", system_cursor: "1", valid_from_ms: "1", valid_to_ms: "2" }),
      interval({ assertion_id: "shared", system_cursor: "2", valid_from_ms: "4", valid_to_ms: "5" }),
    ];
    const pins: [string, string][] = [["auth-a", "9"]];
    const atOne = selectAsOf(supports, query("1", pins));
    expect(atOne.eligible).toHaveLength(1);
    expect(atOne.eligible[0]!.system_cursor).toBe("1");
    expect(atOne.eligible_assertion_ids).toEqual(["shared"]);
    expect(selectAsOf(supports, query("4", pins)).eligible[0]!.system_cursor).toBe("2");
    expect(selectAsOf(supports, query("3", pins)).eligible).toEqual([]);
  });

  it("collapses an identical replay and refuses two different records at one journal position", () => {
    const support = interval({ assertion_id: "dup" });
    const pins: [string, string][] = [["auth-a", "9"]];
    expect(selectAsOf([support, { ...support }], query("1", pins)).eligible).toEqual([support]);
    refused(() => selectAsOf([support, interval({ assertion_id: "dup", valid_to_ms: "7" })], query("1", pins)), "duplicate-key");
    refused(() => selectAsOf([support, { ...support, value: "green" }], query("1", pins)), "duplicate-key");
  });

  it("returns one selection whatever order the supports arrive in", () => {
    const supports = [
      interval({ assertion_id: "a", system_cursor: "1", valid_from_ms: "1", valid_to_ms: "2" }),
      interval({ assertion_id: "b", system_cursor: "2", valid_from_ms: "1", valid_to_ms: "5" }),
      revision({ assertion_id: "r", system_cursor: "2" }),
      interval({ assertion_id: "c", authority: "auth-b", system_cursor: "1", valid_from_ms: "-4", valid_to_ms: "3" }),
    ];
    const pins: [string, string][] = [["auth-a", "2"], ["auth-b", "1"]];
    const forward = selectAsOf(supports, query("1", pins));
    expect(selectAsOf([...supports].reverse(), query("1", pins))).toEqual(forward);
    expect(ids(forward.eligible)).toEqual(["a", "b", "c"]);
    expect(ids(forward.revision_only)).toEqual(["r"]);
    expect(ids(selectAsOf(supports, query("0", pins)).eligible)).toEqual(["c"]);
  });

  it("refuses malformed queries instead of guessing an as-of point", () => {
    const pins: [string, string][] = [["auth-a", "9"]];
    refused(() => selectAsOf([], query("01", pins)), "bad-query");
    refused(() => selectAsOf([], query("9223372036854775808", pins)), "bad-query");
    refused(() => selectAsOf([], query("1.5", pins)), "bad-query");
    refused(() => selectAsOf([], { valid_as_of_ms: 1, system_cursors: [] } as never), "bad-query");
    refused(() => selectAsOf([], query("1", [["auth-a", "01"]])), "bad-query");
    refused(() => selectAsOf([], query("1", [["auth-a", "-1"]])), "bad-query");
    refused(() => selectAsOf([], query("1", [["auth-a", "18446744073709551616"]])), "bad-query");
    refused(() => selectAsOf([], { valid_as_of_ms: "1", system_cursors: [{ authority: "auth-a", cursor: 5 }] } as never), "bad-query");
    refused(() => selectAsOf([], { valid_as_of_ms: "1", system_cursors: [{ authority: "auth-a" }] } as never), "bad-query");
    refused(() => selectAsOf([], query("1", [["auth-a", "1"], ["auth-a", "2"]])), "duplicate-authority");
  });

  it("refuses malformed supports and contradictory validity shapes", () => {
    const pins: [string, string][] = [["auth-a", "9"]];
    const bad = (support: unknown, suffix: string) =>
      refused(() => selectAsOf([support as AsOfSupport], query("1", pins)), suffix);
    bad(interval({ assertion_id: "" }), "bad-support");
    bad(interval({ authority: "" }), "bad-support");
    bad(interval({ system_cursor: "01" }), "bad-support");
    bad(interval({ system_cursor: "18446744073709551616" }), "bad-support");
    bad(interval({ valid_from_ms: null }), "bad-validity");
    bad(interval({ valid_from_ms: "3", valid_to_ms: "2" }), "bad-validity");
    bad(interval({ source_version: "v1" }), "bad-validity");
    bad(interval({ valid_from_ms: "9223372036854775808" }), "bad-validity");
    bad(revision({ valid_from_ms: "1" }), "bad-validity");
    bad(revision({ valid_to_ms: "2" }), "bad-validity");
    bad(revision({ source_version: null }), "bad-validity");
    bad({ ...interval({}), validity_kind: "weekly" }, "bad-validity");
    bad(null, "bad-support");
  });

  it("bridges engram-memory dual-as-of and C01 through the product entry without test-side memory imports", () => {
    const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
    const specifiersOf = (rel: string): string[] => {
      const sf = ts.createSourceFile(rel, readFileSync(join(repo, rel), "utf8"), ts.ScriptTarget.Latest, true);
      const out: string[] = [];
      sf.forEachChild((node) => {
        if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier))
          out.push(node.moduleSpecifier.text);
      });
      return out;
    };
    expect(specifiersOf("tests/corpus/as-of.test.ts").some((s) => s.includes("engram-memory"))).toBe(false);
    expect(specifiersOf("src/corpus/as-of.ts").some((s) => s.includes("engram-memory"))).toBe(true);
    expect(specifiersOf("src/corpus/as-of.ts")).toContain("./edits.js");

    const maxSafe = interval({ assertion_id: "safe", valid_from_ms: "9007199254740990", valid_to_ms: "9007199254740991" });
    const wide = interval({
      assertion_id: "i64", system_cursor: "18446744073709551615",
      valid_from_ms: "-9223372036854775808", valid_to_ms: "9223372036854775807",
    });
    const maxPins: [string, string][] = [["auth-a", "18446744073709551615"]];
    expect(ids(selectAsOf([maxSafe, wide], query("9007199254740991", maxPins)).eligible)).toEqual(["safe", "i64"]);
    expect(ids(selectAsOf([maxSafe, wide], query("9007199254740992", maxPins)).eligible)).toEqual(["i64"]);
  });

  it("folds withdrawals across cursor boundaries so assertions introduced at 1 vanish at pin 2", () => {
    const supports: AsOfSupport[] = [
      interval({ assertion_id: "a1", authority: "auth-a", system_cursor: "1", valid_from_ms: "1", valid_to_ms: "10" }),
      interval({ assertion_id: "aKeep", authority: "auth-a", system_cursor: "1", valid_from_ms: "1", valid_to_ms: "10" }),
      revision({ assertion_id: "r1", authority: "auth-a", system_cursor: "1" }),
    ];
    const edits: AsOfEditEvent[] = [
      { authority: "auth-a", system_cursor: "2", withdraw_assertion_ids: ["a1", "r1"] },
    ];
    const atPin1 = selectAsOf(supports, query("5", [["auth-a", "1"]]), { edits });
    expect(atPin1.eligible_assertion_ids).toEqual(["a1", "aKeep"]);
    expect(ids(atPin1.revision_only)).toEqual(["r1"]);
    expect(atPin1.withdrawn_assertion_ids).toEqual([]);

    const atPin2 = selectAsOf(supports, query("5", [["auth-a", "2"]]), { edits });
    expect(atPin2.eligible_assertion_ids).toEqual(["aKeep"]);
    expect(atPin2.revision_only).toEqual([]);
    expect(atPin2.withdrawn_assertion_ids).toEqual(["a1", "r1"]);
    expect(selectAsOf([...supports].reverse(), query("5", [["auth-a", "2"]]), { edits })).toEqual(atPin2);
  });

  it("r3_executes the injected memory visibility port through the product entry", async () => {
    // The fixture port stands in for the memory contract: the product entry must load it
    // exactly once and let its verdict, never a test-side import, decide visibility.
    const calls: { interval: unknown; cursor: string; asOf: unknown }[] = [];
    let factories = 0;
    vi.doMock("../../engram-memory/dist/index.js", () => {
      factories += 1;
      return {
        isVisibleAtDualAsOf: (interval: unknown, cursor: string, asOf: unknown) => {
          calls.push({ interval, cursor, asOf });
          return cursor === "1";
        },
      };
    });
    vi.resetModules();
    try {
      const product = await import("../../src/corpus/as-of.js");
      const supports = [
        interval({ assertion_id: "a1", authority: "auth-a", system_cursor: "1", valid_from_ms: "1", valid_to_ms: "10" }),
        interval({ assertion_id: "a2", authority: "auth-a", system_cursor: "2", valid_from_ms: "1", valid_to_ms: "10" }),
      ];
      const picked = product.selectAsOf(supports, query("5", [["auth-a", "9"]]));
      expect(factories).toBe(1);
      expect(calls[0]).toEqual({ interval: { t: 1, t_end: 10 }, cursor: "1", asOf: { valid_as_of: 5, system_as_of: "9" } });
      // Both supports satisfy the interval, yet only the port's own verdict survives.
      expect(picked.eligible_assertion_ids).toEqual(["a1"]);
    } finally {
      vi.doUnmock("../../engram-memory/dist/index.js");
      vi.resetModules();
    }
  });

  it("r3_refuses a withdrawal that forward-references an assertion introduced at a later cursor", () => {
    const supports: AsOfSupport[] = [
      interval({ assertion_id: "early", authority: "auth-a", system_cursor: "1", valid_from_ms: "1", valid_to_ms: "10" }),
      interval({ assertion_id: "late", authority: "auth-a", system_cursor: "2", valid_from_ms: "1", valid_to_ms: "10" }),
    ];
    const forward: AsOfEditEvent[] = [{ authority: "auth-a", system_cursor: "1", withdraw_assertion_ids: ["late"] }];
    // At cursor 1 `late` is not introduced yet: closed refusal at pin 2, never a silent collapse.
    refused(() => selectAsOf(supports, query("5", [["auth-a", "2"]]), { edits: forward }), "unknown-withdrawal");
    refused(() => selectAsOf(supports, query("5", [["auth-a", "1"]]), { edits: forward }), "unknown-withdrawal");
    // A backward reference stays admitted at its own position and inert before it.
    const backward: AsOfEditEvent[] = [{ authority: "auth-a", system_cursor: "2", withdraw_assertion_ids: ["early"] }];
    expect(selectAsOf(supports, query("5", [["auth-a", "2"]]), { edits: backward }).eligible_assertion_ids).toEqual(["late"]);
    expect(selectAsOf(supports, query("5", [["auth-a", "1"]]), { edits: backward }).eligible_assertion_ids).toEqual(["early"]);
  });

  it("r3_applies successive replacements at their own journal positions", () => {
    const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
    const pin = validateBackendTemplate(readFileSync(join(repo, "tests/fixtures/corpus/backend-template-v1.json"), "utf8"));
    const slotKey = slotKeyFor("default_backend", ["default_backend"], "tiny", "route_dispatch", []);
    const slotSupport = (id: string, obj: string, cursor: string): AsOfSupport => ({
      ...interval({ assertion_id: id, authority: "auth-a", system_cursor: cursor, valid_from_ms: "1", valid_to_ms: "10" }),
      fact_key: digestFor("engram-corpus/fact/v1", ["tiny", "route_dispatch", "default_backend", ["entity", obj], []]),
      slot_key: slotKey, scope_ref: "tiny", subject_id: "route_dispatch", predicate: "default_backend",
    });
    const supports = [slotSupport("b-blue", "route_blue", "1"), slotSupport("b-green", "route_green", "2"), slotSupport("b-red", "route_red", "3")];
    const edits: AsOfEditEvent[] = [
      { authority: "auth-a", system_cursor: "2", replacements: [{ assertion_id: "b-green", expected_predecessor_assertion_id: "b-blue", withdraw_assertion_ids: ["b-blue"] }] },
      { authority: "auth-a", system_cursor: "3", replacements: [{ assertion_id: "b-red", expected_predecessor_assertion_id: "b-green", withdraw_assertion_ids: ["b-green"] }] },
    ];
    const at = (cursor: string) => selectAsOf(supports, query("5", [["auth-a", cursor]]), { pin, edits });
    expect(at("1").eligible_assertion_ids).toEqual(["b-blue"]);
    expect(at("2").eligible_assertion_ids).toEqual(["b-green"]);
    expect(at("2").withdrawn_assertion_ids).toEqual(["b-blue"]);
    const last = at("3");
    expect(last.eligible_assertion_ids).toEqual(["b-red"]);
    expect(last.withdrawn_assertion_ids).toEqual(["b-blue", "b-green"]);
    expect(last.applied_replacement_assertion_ids).toEqual(["b-green", "b-red"]);
    // Journal order, not array order, chains the replacements.
    expect(selectAsOf(supports, query("5", [["auth-a", "3"]]), { pin, edits: [...edits].reverse() })).toEqual(last);
  });

  it("folds C01 slot replacements across cursor boundaries and refuses conflicting or unauthorized slots", () => {
    const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
    const pin = validateBackendTemplate(readFileSync(join(repo, "tests/fixtures/corpus/backend-template-v1.json"), "utf8"));
    const slotKey = slotKeyFor("default_backend", ["default_backend"], "tiny", "route_dispatch", []);
    const factOf = (obj: string) => digestFor("engram-corpus/fact/v1", ["tiny", "route_dispatch", "default_backend", ["entity", obj], []]);
    const slotSupport = (id: string, obj: string, authority: string, cursor: string, from = "1", to = "10"): AsOfSupport => ({
      ...interval({ assertion_id: id, authority, system_cursor: cursor, valid_from_ms: from, valid_to_ms: to }),
      fact_key: factOf(obj), slot_key: slotKey, scope_ref: "tiny", subject_id: "route_dispatch", predicate: "default_backend",
    });
    const blue = slotSupport("b-blue", "route_blue", "auth-a", "1");
    const green = slotSupport("b-green", "route_green", "auth-a", "2", "1", "10");
    const call: AsOfSupport = {
      ...interval({ assertion_id: "call-1", authority: "auth-a", system_cursor: "1", valid_from_ms: "1", valid_to_ms: "10" }),
      fact_key: digestFor("engram-corpus/fact/v1", ["tiny", "entry_main", "calls", ["entity", "route_dispatch"], []]),
      slot_key: null, scope_ref: "tiny", subject_id: "entry_main", predicate: "calls",
    };
    const edits: AsOfEditEvent[] = [{
      authority: "auth-a", system_cursor: "2",
      replacements: [{ assertion_id: "b-green", expected_predecessor_assertion_id: "b-blue", withdraw_assertion_ids: ["b-blue"] }],
    }];

    const atPin1 = selectAsOf([blue, green, call], query("5", [["auth-a", "1"]]), { pin, edits });
    expect(atPin1.eligible_assertion_ids).toEqual(["b-blue", "call-1"]);
    expect(atPin1.applied_replacement_assertion_ids).toEqual([]);

    const atPin2 = selectAsOf([blue, green, call], query("5", [["auth-a", "2"]]), { pin, edits });
    expect(atPin2.eligible_assertion_ids).toEqual(["b-green", "call-1"]);
    expect(atPin2.withdrawn_assertion_ids).toEqual(["b-blue"]);
    expect(atPin2.applied_replacement_assertion_ids).toEqual(["b-green"]);

    // Independent authority cursor controls when the replacement takes effect.
    const crossGreen = slotSupport("b-green", "route_green", "auth-b", "1");
    const crossEdits: AsOfEditEvent[] = [{
      authority: "auth-b", system_cursor: "1",
      replacements: [{ assertion_id: "b-green", expected_predecessor_assertion_id: "b-blue", withdraw_assertion_ids: ["b-blue"] }],
    }];
    expect(selectAsOf([blue, crossGreen], query("5", [["auth-a", "1"], ["auth-b", "0"]]), { pin, edits: crossEdits }).eligible_assertion_ids)
      .toEqual(["b-blue"]);
    expect(selectAsOf([blue, crossGreen], query("5", [["auth-a", "1"], ["auth-b", "1"]]), { pin, edits: crossEdits }).eligible_assertion_ids)
      .toEqual(["b-green"]);

    // Without replacement directive at pin 2, two facts in one slot refuse as slot-conflict; pin 1 remains eligible.
    expect(selectAsOf([blue, green], query("5", [["auth-a", "1"]]), { pin }).eligible_assertion_ids).toEqual(["b-blue"]);
    refused(() => selectAsOf([blue, green], query("5", [["auth-a", "2"]]), { pin }), "slot-conflict");
    refused(() => selectAsOf([blue, green], query("5", [["auth-a", "2"]]), {
      pin, edits: [{ authority: "auth-a", system_cursor: "2", replacements: [{ assertion_id: "b-green", expected_predecessor_assertion_id: "b-blue" }] }],
    }), "predecessor-not-withdrawn");
    refused(() => selectAsOf([blue], query("5", [["auth-a", "2"]]), {
      pin, edits: [{ authority: "auth-a", system_cursor: "2", withdraw_assertion_ids: ["missing"] }],
    }), "unknown-withdrawal");
    refused(() => selectAsOf([{ ...blue, slot_key: BACKEND_TEMPLATE_DIGEST }], query("5", [["auth-a", "1"]]), { pin }), "slot-identity");
    refused(() => selectAsOf([blue], query("5", [["auth-a", "1"]]), {
      pin: { ...pin, templateDigestSha256: "sha256:0000000000000000000000000000000000000000000000000000000000000000" },
    }), "bad-pin");
  });

  it("refuses malformed supports, query and edit collections instead of throwing TypeError or returning empty", () => {
    const pins: [string, string][] = [["auth-a", "9"]];
    refused(() => selectAsOf(null as never, query("1", pins)), "bad-support");
    refused(() => selectAsOf("" as never, query("1", pins)), "bad-support");
    refused(() => selectAsOf(undefined as never, query("1", pins)), "bad-support");
    refused(() => selectAsOf("abc" as never, query("1", pins)), "bad-support");
    refused(() => selectAsOf({} as never, query("1", pins)), "bad-support");
    refused(() => selectAsOf(42 as never, query("1", pins)), "bad-support");
    refused(() => selectAsOf([], null as never), "bad-query");
    refused(() => selectAsOf([], "" as never), "bad-query");
    refused(() => selectAsOf([], [] as never), "bad-query");
    refused(() => selectAsOf([], query("1", pins), null as never), "bad-edit");
    refused(() => selectAsOf([], query("1", pins), "" as never), "bad-edit");
    refused(() => selectAsOf([], query("1", pins), [] as never), "bad-edit");
    refused(() => selectAsOf([], query("1", pins), { extra: 1 } as never as AsOfOptions), "bad-edit");
    refused(() => selectAsOf([], query("1", pins), { edits: null } as never), "bad-edit");
    refused(() => selectAsOf([], query("1", pins), { edits: "" } as never), "bad-edit");
    refused(() => selectAsOf([], query("1", pins), { edits: [null] } as never), "bad-edit");
    refused(() => selectAsOf([], query("1", pins), { edits: [{ authority: "", system_cursor: "1" }] }), "bad-edit");
    refused(() => selectAsOf([], query("1", pins), { edits: [{ authority: "auth-a", system_cursor: "01" }] }), "bad-edit");
    refused(() => selectAsOf([], query("1", pins), { edits: [{ authority: "auth-a", system_cursor: "99", withdraw_assertion_ids: "x" }] } as never), "bad-edit");
  });
});
