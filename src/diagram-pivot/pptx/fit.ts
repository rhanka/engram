import { lastLegalCut, sourceText } from "./cuts.js";
import { capacity, width20, type Metrics, type Runs } from "./typography.js";

export type { Metrics, Runs } from "./typography.js";

export interface Line {
  /** Half-open source offsets, excluding paragraph separators. */
  readonly start: number;
  readonly end: number;
  readonly breakBefore: "start" | "paragraph" | "wrap";
}

export type FitResult = {
  readonly fit: "estimated";
  readonly lines: readonly Line[];
} & (
  | { readonly status: "full" | "no-fit"; readonly cut: null }
  | { readonly status: "cut"; readonly cut: number }
);

function layout(source: string, metrics: Metrics) {
  const box = capacity(metrics);
  const lines: Line[] = [];
  if (!box.lines) return { limit: 0, lines };
  let start = 0;
  let before: Line["breakBefore"] = "start";
  let used = 0;
  let breakAt = 0;
  let breakWidth = 0;

  function finish(end: number, next: number, reason: Line["breakBefore"]): void {
    lines.push({ start, end, breakBefore: before });
    start = next;
    before = reason;
    used = 0;
    breakAt = 0;
    breakWidth = 0;
  }

  let index = 0;
  while (index < source.length) {
    const char = String.fromCodePoint(source.codePointAt(index)!);
    if (char === "\n" || char === "\r") {
      if (lines.length + 1 === box.lines) return { limit: index, lines };
      const next = index + (source.startsWith("\r\n", index) ? 2 : 1);
      finish(index, next, "paragraph");
      index = next;
      continue;
    }
    const width = width20(char, metrics.knownFont === true);
    if (width > box.width20) return { limit: index, lines };
    // A single space at the margin is a separator. Keep it in the text
    // of this line instead of wrapping it onto a line of its own.
    const separator = char === " " && index > start && source[index - 1] !== " ";
    if (used + width > box.width20 && !separator) {
      // A shorter prefix can keep part of this word on the last line.
      if (lines.length + 1 === box.lines) return { limit: index, lines };
      const end = breakAt || index;
      const carried = breakAt ? used - breakWidth : 0;
      finish(end, end, "wrap");
      used = carried;
      continue;
    }
    used += width;
    index += char.length;
    if (char === " " || char === "-") {
      breakAt = index;
      breakWidth = used;
    }
  }
  lines.push({ start, end: index, breakBefore: before });
  return { limit: index, lines };
}

/** Estimate the complete block first. Only an overflowing block needs a cut. */
export function fit(text: Runs, metrics: Metrics, legalOffsets: readonly number[]): FitResult {
  const source = sourceText(text);
  const { limit, lines } = layout(source, metrics);
  if (limit === source.length && lines.length) return { status: "full", fit: "estimated", lines, cut: null };
  const cut = lastLegalCut(source, limit, legalOffsets);
  if (cut === null) return { status: "no-fit", fit: "estimated", lines: [], cut };
  const prefix = layout(source.slice(0, cut), metrics);
  return { status: "cut", fit: "estimated", lines: prefix.lines, cut };
}
