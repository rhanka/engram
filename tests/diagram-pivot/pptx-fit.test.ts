import { describe, expect, it } from "vitest";
import { fit } from "../../src/diagram-pivot/pptx/fit.js";
import type { Metrics } from "../../src/diagram-pivot/pptx/typography.js";
import { verifiedReport } from "../../src/diagram-pivot/report.js";

const em = 127000; // 10 pt in EMU
function metrics(width: number, maxLines = 1): Metrics {
  return {
    boxEMU: { x: 0, y: 0, width: Math.round(width * em), height: 100 * em },
    fontSizePt: 10, lineHeightPt: 12, maxLines, typeface: "Fixture", knownFont: true,
  };
}

function estimate(text: string, width: number, maxLines = 1, offsets: number[] = []) {
  return fit([{ text }], metrics(width, maxLines), offsets);
}

describe("pptx-fit (engram.deck-typography/1)", () => {
  it.each([
    ["abcé", 2.4], ["AZÉ9", 3], ["漢界", 2], ["Ａ", 1], ["🙂", 1], ["Ω", 1], ["aA4界🙂", 4.1],
  ] as const)("fits %s exactly at %s em and refuses one EMU less", (text, width) => {
    expect(estimate(text, width)).toMatchObject({ status: "full", cut: null, fit: "estimated" });
    expect(estimate(text, width - 1 / em).status).toBe("no-fit");
  });

  it("uses one em per character without known font metrics", () => {
    const unknown = { ...metrics(2), typeface: "Unlisted", knownFont: false };
    expect(fit([{ text: "aaA" }], unknown, [1, 2])).toMatchObject({ status: "cut", cut: 2 });
    expect(fit([{ text: "aa" }], unknown, []).status).toBe("full");
  });

  it("keeps hard paragraphs including empty ones, with CRLF spanning runs", () => {
    const runs = [{ text: "ab\r" }, { text: "\n\nc\n" }];
    const result = fit(runs, metrics(3, 4), []);
    expect(result.status).toBe("full");
    expect(result.lines.map(line => [line.start, line.end])).toEqual([[0, 2], [4, 4], [5, 6], [7, 7]]);
    expect(fit(runs, metrics(3, 3), []).status).toBe("no-fit");
    expect(fit(runs, metrics(3, 2), [3]).status).toBe("no-fit");
  });

  it("prefers spaces and hyphens to character breaks, independently of run boundaries", () => {
    const runs = [{ text: "ab cd" }, { text: "-e", bold: true }, { text: "fg" }];
    const result = fit(runs, metrics(2.4, 3), []);
    expect(result.lines.map(line => [line.start, line.end])).toEqual([[0, 3], [3, 6], [6, 9]]);
    expect(result).toEqual(estimate("ab cd-efg", 2.4, 3));
    expect(fit(runs, metrics(2.4, 3), [])).toEqual(result);
  });

  it("keeps a separating space with a word that fills the line", () => {
    const result = estimate("abc def", 1.8, 2);
    expect(result.lines.map(line => [line.start, line.end])).toEqual([[0, 4], [4, 7]]);
    expect(estimate("abc def", 1.8, 1, []).status).toBe("no-fit");
  });

  it("returns the same cut as checking each permitted prefix separately", () => {
    const text = "Ab-c d🙂a\n漢字 a-bc";
    const allowed = [1, 3, 5, 8, 9, 10, 11, 12, 13, 15];
    for (const width of [0.75, 1, 1.8, 2.4, 3, 4]) {
      for (const count of [1, 2, 3, 4]) {
        const result = estimate(text, width, count, allowed);
        if (estimate(text, width, count).status === "full") {
          expect(result.status).toBe("full");
          continue;
        }
        const fits = allowed.filter(end => estimate(text.slice(0, end), width, count).status === "full");
        const last = fits.at(-1);
        expect(result.cut).toBe(last ?? null);
        expect(result.lines).toEqual(last ? estimate(text.slice(0, last), width, count).lines : []);
      }
    }
  });

  it("wraps a 300-character word exactly and never promotes a wrap to a page cut", () => {
    const word = "a".repeat(300);
    const result = estimate(word, 6, 30);
    expect(result.status).toBe("full");
    expect(result.lines.map(line => line.end)).toEqual(Array.from({ length: 30 }, (_, i) => (i + 1) * 10));
    expect(estimate(word, 6, 29)).toMatchObject({ status: "no-fit", cut: null });
    expect(estimate(word, 6, 29, [291, 180, 289, 180])).toMatchObject({ status: "cut", cut: 289 });
  });

  it("chooses the last legal fitting prefix even inside a word displaced by wrapping", () => {
    const offsets = Object.freeze([6, 5, 3, 0, 5, 4.5, -1]);
    const result = fit([{ text: "abc def" }], metrics(3), offsets);
    expect(result).toMatchObject({ status: "cut", cut: 5, lines: [{ start: 0, end: 5 }] });
    expect(estimate("abc def", 3, 1, [3])).toMatchObject({ status: "cut", cut: 3 });
    expect(estimate("abc def", 3, 1, [6, 7, 9, 0, 1.5, -2])).toMatchObject({ status: "no-fit", cut: null });
    expect(estimate("abc def", 3, 2, [3])).toMatchObject({ status: "full", cut: null });
  });

  it("keeps supplementary characters intact at line and source boundaries", () => {
    expect(estimate("🙂a", 1, 1, [1]).status).toBe("no-fit");
    expect(estimate("🙂a", 1, 1, [2])).toMatchObject({ status: "cut", cut: 2 });
    expect(estimate("🙂a", 1, 2).lines.map(line => line.end)).toEqual([2, 3]);
  });

  it("enforces both the box height and line count without shrinking", () => {
    const m = metrics(2, 3);
    const runs = [{ text: "a\nb" }];
    const box = { ...m.boxEMU, height: 24 * 12700 };
    expect(fit(runs, { ...m, boxEMU: box }, []).status).toBe("full");
    expect(fit(runs, { ...m, boxEMU: { ...box, height: box.height - 1 } }, []).status).toBe("no-fit");
    expect(fit(runs, { ...m, maxLines: 0 }, [1]).status).toBe("no-fit");
    expect(estimate("a界", 0.6, 3, [1])).toMatchObject({ status: "cut", cut: 1 });
    expect(estimate("界", 0.6, 3, [1]).status).toBe("no-fit");
  });

  it("reports only estimated fit to the codec ledger", () => {
    const result = estimate("ab", 2);
    expect(verifiedReport({ expected: [], found: [], pivot: "none", fit: result.fit }))
      .toMatchObject({ status: "ok", report: { fit: "estimated" } });
  });
});
