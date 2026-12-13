import { describe, expect, it } from "vitest";
import {
  CODEC_DIAGNOSTICS,
  LOSS_CODES,
  clampPivot,
  codecKindOf,
  lossVerdicts,
  missingReport,
  plannedReport,
  verifiedReport,
} from "../src/diagram-pivot/codecs.js";
import type { CodecReport, LossFault, Refused } from "../src/diagram-pivot/codecs.js";

// RED `codec-loss` (NOTE-diagram-pivot.r3.md §3 guarantee 4, r4 §7.1, r5 §7.1):
// expected keys come from the request alone; the codec's own `extract` re-reads
// the written bytes and every expected key is found exactly once or the export
// refuses; two approximations of one object share one entry; `strict` refuses
// per line; `planned` is the plan's ceiling and `missing` the failed or
// abandoned key; a stray or repeated key in a verify read is `codec-remote-drift`
// and the report claims no pivot. The three loss verdicts keep their own names
// and each is refused under its own ratified code (`LOSS_CODES`), added to the
// closed inventory by the conductor's E2 ruling.

const KEY_A = "k1ynfzf4hgxc3msuueynevyfpsde";
const KEY_B = "k1fwhyxmybj3rjdyg7wyqzu37a2h";
const KEY_C = "k1aaaaaaaaaaaaaaaaaaaaaaaaaa";
const KEY_STRAY = "k1" + "b".repeat(26);

const EXPECTED = [
  { sectionId: "section-a", key: KEY_A },
  { sectionId: "section-a", key: KEY_B },
  { sectionId: "section-b", key: KEY_C },
];

function refusalOf(result: unknown): Refused {
  expect(result).toMatchObject({ status: "refused" });
  return result as Refused;
}

function codesOf(result: unknown): string[] {
  return refusalOf(result).diagnostics.map((diagnostic) => diagnostic.code);
}

function reportOf(result: unknown): CodecReport {
  expect(result).toMatchObject({ status: "ok" });
  return (result as { report: CodecReport }).report;
}

function verdictsOf(expected: readonly { sectionId: string; key: string }[], found: readonly { sectionId: string; key: string }[]) {
  return lossVerdicts(expected, found).map((fault: LossFault) => `${fault.verdict}/${fault.key}/${fault.count}`);
}

describe("codec-loss: every drawn object is exact or named", () => {
  it("reports one verified disposition per expected key, in key order", () => {
    const report = reportOf(verifiedReport({ expected: EXPECTED, found: [...EXPECTED].reverse(), pivot: "full" }));
    expect(report.formalPivot).toBe("full");
    expect(report.fit).toBe("not-applicable");
    expect(report.dispositions).toHaveLength(EXPECTED.length);
    // Sorted by (sectionId, key) in code point order: KEY_B sorts before KEY_A.
    expect(report.dispositions.map((entry) => `${entry.sectionId}/${entry.key}`)).toEqual([
      `section-a/${KEY_B}`,
      `section-a/${KEY_A}`,
      `section-b/${KEY_C}`,
    ]);
    for (const disposition of report.dispositions) {
      expect(disposition.state).toBe("verified");
      expect(disposition.approximations).toEqual([]);
    }
  });

  it("carries two approximations of one object in one entry", () => {
    const report = reportOf(verifiedReport({
      expected: EXPECTED,
      found: [
        { ...EXPECTED[0]!, approximations: ["icon-dropped", "style-dropped"] as const },
        EXPECTED[1]!,
        EXPECTED[2]!,
      ],
      pivot: "partial",
    }));
    expect(report.formalPivot).toBe("partial");
    const approximated = report.dispositions.find((entry) => entry.key === KEY_A);
    expect(approximated?.approximations).toEqual(["icon-dropped", "style-dropped"]);
    expect(report.dispositions).toHaveLength(3);
  });

  it("refuses a missing, a repeated and a stray key, each under its ratified code", () => {
    const missing = verifiedReport({ expected: EXPECTED, found: [EXPECTED[0]!, EXPECTED[1]!], pivot: "full" });
    expect(codesOf(missing)).toEqual([LOSS_CODES.missing]);
    expect(codecKindOf(LOSS_CODES.missing)).toBe("refused");
    expect(refusalOf(missing).diagnostics[0]!.key).toBe(KEY_C);
    expect(refusalOf(missing).diagnostics[0]!.message).toContain("missing");
    expect(refusalOf(missing).diagnostics[0]!.path).toBe("found");
    const repeated = verifiedReport({ expected: EXPECTED, found: [...EXPECTED, EXPECTED[0]!], pivot: "full" });
    expect(codesOf(repeated)).toEqual([LOSS_CODES.repeated]);
    expect(refusalOf(repeated).diagnostics[0]!.key).toBe(KEY_A);
    expect(refusalOf(repeated).diagnostics[0]!.message).toContain("repeated");
    const stray = verifiedReport({
      expected: EXPECTED,
      found: [...EXPECTED, { sectionId: "section-b", key: "k1" + "b".repeat(26) }],
      pivot: "full",
    });
    expect(codesOf(stray)).toEqual([LOSS_CODES.stray]);
    expect(refusalOf(stray).diagnostics[0]!.key).toBe("k1" + "b".repeat(26));
    expect(refusalOf(stray).diagnostics[0]!.message).toContain("stray");
    const pair = EXPECTED.slice(0, 2);
    const all = verifiedReport({
      expected: pair,
      found: [pair[0]!, pair[0]!, { sectionId: "section-b", key: "k1" + "b".repeat(26) }],
      pivot: "full",
    });
    // `refuse` sorts by (path, code) — E1 guarantee 2 — so the three verdicts
    // arrive in code order, which the ratified names make the verdict table's
    // own order; `lossVerdicts` is what keeps the plan's order.
    expect(codesOf(all)).toEqual([LOSS_CODES.missing, LOSS_CODES.repeated, LOSS_CODES.stray]);
    expect(verdictsOf(pair, [pair[0]!, pair[0]!, { sectionId: "section-b", key: KEY_STRAY }])).toEqual([
      `repeated/${KEY_A}/2`,
      `missing/${KEY_B}/0`,
      `stray/${KEY_STRAY}/1`,
    ]);
  });

  it("names each loss under its own ratified code and publishes all three", () => {
    expect(Object.isFrozen(LOSS_CODES)).toBe(true);
    expect(Object.keys(LOSS_CODES)).toEqual(["missing", "repeated", "stray"]);
    expect(Object.values(LOSS_CODES)).toEqual([
      "codec-loss-missing",
      "codec-loss-repeated",
      "codec-loss-stray",
    ]);
    const published = CODEC_DIAGNOSTICS.map((entry) => entry.code);
    for (const code of Object.values(LOSS_CODES)) {
      expect(published).toContain(code);
      expect(codecKindOf(code)).toBe("refused");
    }
    // A loss keeps its own code: the projection and content refusals the port
    // borrowed before ratification stay published and unused here.
    expect(published).toContain("codec-projection-incomplete");
    expect(published).toContain("codec-content-unfit");
    expect(new Set(Object.values(LOSS_CODES)).size).toBe(3);
  });

  it("refuses a duplicate expected key and a malformed entry", () => {
    expect(codesOf(verifiedReport({ expected: [...EXPECTED, EXPECTED[0]!], found: EXPECTED, pivot: "full" })))
      .toEqual(["codec-input-invalid"]);
    expect(codesOf(verifiedReport({ expected: [{ sectionId: "", key: KEY_A }], found: [], pivot: "full" })))
      .toEqual(["codec-input-invalid"]);
    expect(codesOf(verifiedReport({
      expected: EXPECTED,
      found: [{ sectionId: "section-a", key: "" }],
      pivot: "full",
    }))).toEqual(["codec-input-invalid"]);
  });

  it("refuses an approximated object under strict, one diagnostic per line", () => {
    const found = [
      { ...EXPECTED[0]!, approximations: ["icon-dropped"] as const },
      { ...EXPECTED[1]!, approximations: ["style-dropped"] as const },
      EXPECTED[2]!,
    ];
    const strict = verifiedReport({ expected: EXPECTED, found, pivot: "full", strict: true });
    const refused = refusalOf(strict);
    expect(refused.diagnostics.map((diagnostic) => diagnostic.code)).toEqual(["codec-strict", "codec-strict"]);
    expect(refused.diagnostics.map((diagnostic) => diagnostic.key)).toEqual([KEY_A, KEY_B]);
    expect(verifiedReport({ expected: EXPECTED, found, pivot: "full", strict: false }))
      .toMatchObject({ status: "ok" });
    expect(verifiedReport({ expected: EXPECTED, found: EXPECTED, pivot: "full", strict: true }))
      .toMatchObject({ status: "ok" });
  });
});

describe("codec-loss: planned, missing and the pivot ceiling", () => {
  it("reports nothing higher than planned before a byte is written", () => {
    const report = reportOf(plannedReport({ keys: EXPECTED, pivot: "full", fit: "estimated" }));
    expect(report.formalPivot).toBe("none");
    expect(report.fit).toBe("estimated");
    expect(report.dispositions.map((entry) => entry.state)).toEqual(["planned", "planned", "planned"]);
    expect(codesOf(plannedReport({ keys: [...EXPECTED, EXPECTED[0]!], pivot: "full" })))
      .toEqual(["codec-input-invalid"]);
  });

  it("reports a failed or abandoned key missing, without refusing", () => {
    const result = missingReport({
      expected: EXPECTED,
      found: [EXPECTED[0]!, EXPECTED[2]!],
      pivot: "full",
    });
    expect(result).toMatchObject({ status: "ok" });
    const report = reportOf(result);
    expect(report.dispositions.map((entry) => entry.state)).toEqual(["missing", "verified", "verified"]);
    expect(report.formalPivot).toBe("none");
  });

  it("blocks on a stray or repeated key in a verify read and claims no pivot", () => {
    const drift = missingReport({ expected: EXPECTED, found: [...EXPECTED, { ...EXPECTED[0]! }], pivot: "full" });
    expect(drift).toMatchObject({ status: "ok" });
    const blocked = (drift as { diagnostics: readonly { code: string; kind: string }[] }).diagnostics;
    expect(blocked.map((diagnostic) => diagnostic.code)).toEqual(["codec-remote-drift"]);
    expect(blocked.map((diagnostic) => diagnostic.kind)).toEqual(["blocked"]);
    expect(codecKindOf("codec-remote-drift")).toBe("blocked");
    expect(reportOf(drift).formalPivot).toBe("none");
    // A stray key leaves every expected key verified: the block is the drift
    // alone, not a missing disposition.
    const stray = missingReport({ expected: EXPECTED, found: [...EXPECTED, { sectionId: "section-b", key: KEY_STRAY }], pivot: "full" });
    expect(reportOf(stray).dispositions.map((entry) => entry.state)).toEqual(["verified", "verified", "verified"]);
    expect(reportOf(stray).formalPivot).toBe("none");
    expect((stray as { diagnostics: readonly { code: string }[] }).diagnostics.map((diagnostic) => diagnostic.code))
      .toEqual(["codec-remote-drift"]);
    const clean = missingReport({ expected: EXPECTED, found: EXPECTED, pivot: "partial" });
    expect(reportOf(clean).formalPivot).toBe("partial");
    expect((clean as { diagnostics: readonly unknown[] }).diagnostics).toEqual([]);
  });

  it("never reports a pivot above the codec's ceiling", () => {
    expect(clampPivot("full", "full")).toBe("full");
    expect(clampPivot("full", "partial")).toBe("partial");
    expect(clampPivot("partial", "full")).toBe("partial");
    expect(clampPivot("none", "full")).toBe("none");
    expect(clampPivot("full", "none")).toBe("none");
    expect(reportOf(verifiedReport({ expected: EXPECTED, found: EXPECTED, pivot: "none" })).formalPivot).toBe("none");
  });
});
