import type { CompositionBlock } from "../composition-read.js";
import type { Metrics, Pair, PlacedFragment, Row, Runs, TextBox } from "./contracts.js";
import { sliceRuns } from "./cuts.js";
import { fit } from "./fit.js";
import { capacity, hundredths } from "./typography.js";

interface Content {
  readonly block: CompositionBlock;
  readonly runs: Runs;
  readonly columns: number;
}

/** Place one already delimited fragment. Lines consumed in this frame carry across blocks. */
export function placeFragment({ block, runs, columns }: Content, range: Pair, frame: Metrics, lines: number) {
  const { sectionId } = block;
  const { boxEMU: box, ...metrics } = frame;
  const fragments: PlacedFragment[] = [];
  if (block.kind === "diagram") {
    fragments.push({ kind: "diagram", blockId: sectionId, sectionId, frame: block.frame, boxEMU: box });
    const fits = lines === 0 && [box.width, box.height].every(n => Number.isSafeInteger(n) && n > 0);
    return { fragments, lines: Math.max(1, frame.maxLines), fits };
  }

  // Empty collections skip cell fitting but still need an available narrative frame.
  if (capacity(frame).lines <= lines) return { fragments, lines, fits: false };
  const [start, end] = range;
  const lineHeight = hundredths(frame.lineHeightPt) * 127;
  let fits = true;
  let rowLines = 0;
  function cell(original: Runs, selection: Pair, offset: number, width: number): TextBox {
    const y = lines * lineHeight;
    const available = { x: box.x + offset, y: box.y + y, width, height: box.height - y };
    const remaining = { ...metrics, boxEMU: available, maxLines: metrics.maxLines - lines };
    // Wrapping inside the selected range is fine. No page cuts are legal inside it.
    const result = fit(sliceRuns(original, selection), remaining, []);
    if (result.status !== "full") fits = false;
    rowLines = Math.max(rowLines, result.lines.length);
    const boxEMU = { ...available, height: lineHeight * result.lines.length };
    return { blockId: sectionId, runs: original, range: selection, boxEMU, metrics };
  }

  function literal(text: string, offset = 0, width = box.width) {
    return cell([{ text }], [0, text.length], offset, width);
  }

  function nextRow() {
    lines += rowLines;
    rowLines = 0;
  }

  switch (block.kind) {
    case "heading":
    case "paragraph": {
      const text = cell(runs, range, 0, box.width);
      fragments.push(block.kind === "heading"
        ? { ...text, sectionId, kind: "heading", level: 1 }
        : { ...text, sectionId, kind: "paragraph" });
      nextRow();
      break;
    }
    case "list": {
      const indent = hundredths(frame.fontSizePt) * 127;
      for (let itemIndex = start; itemIndex < end; itemIndex++) {
        const marker = literal("•", 0, indent);
        const text = literal(block.items[itemIndex]!, indent, box.width - indent);
        fragments.push({ ...text, sectionId, kind: "list-item", itemIndex, level: 0, listStyle: "bullet", marker });
        nextRow();
      }
      break;
    }
    case "references":
      for (const ref of block.citationRefs.slice(start, end)) {
        fragments.push({ ...literal(ref), sectionId, kind: "reference", ref });
        nextRow();
      }
      break;
    case "table": {
      const top = lines;
      function row(values: readonly string[]): Row {
        const cells = values.map((value, i) => {
          const x = Math.floor(i * box.width / columns);
          return literal(value, x, Math.floor((i + 1) * box.width / columns) - x);
        });
        nextRow();
        return cells;
      }
      const headers = row(block.columns);
      const rows = block.rows.slice(start, end).map(row);
      const boxEMU = { ...box, y: box.y + top * lineHeight, height: (lines - top) * lineHeight };
      fragments.push({ kind: "table", blockId: sectionId, sectionId, rowRange: range, headers, rows, boxEMU });
      break;
    }
  }
  return { fragments, lines, fits };
}
