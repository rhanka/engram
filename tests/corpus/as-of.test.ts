// C02 as-of selection (plan/11 C02; GC:153, GC:387): fold per-authority cursors
// inclusively, then apply per-support closed intervals. No git, no files.
import { describe, expect, it } from "vitest";
import { AsOfError, selectAsOf, type AsOfQuery, type AsOfSupport } from "../../src/corpus/as-of.js";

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
});
