import { invalid, missing, refuse } from "../check-internal.js";
import { readComposition, type CheckedComposition, type CompositionBlock } from "../composition-read.js";
import { FOCUS_COMPOSITION_PIN } from "../composition-schema.js";
import type { Refused } from "../port.js";
import type { By, Heading, Metrics, PlacedFragment, Plan, Runs } from "./contracts.js";
import { sourceText, validRange } from "./cuts.js";
import { slideIds } from "./ids.js";
import { own } from "./own.js";
import { placeFragment } from "./plan-fragments.js";

function textRuns(block: CompositionBlock): Runs {
  if (block.kind === "heading") return [{ text: block.text }];
  if (block.kind !== "paragraph") return [];
  return block.runs.map(run => {
    const { text } = run;
    switch (run.kind) {
      case "strong": return { text, bold: true };
      case "emphasis": return { text, italic: true };
      case "plain": return { text };
      case "link": return { text: `${text} (${run.href})` };
    }
  });
}

function extent(block: CompositionBlock, source: string): number {
  switch (block.kind) {
    case "list": return block.items.length;
    case "references": return block.citationRefs.length;
    case "table": return block.rows.length;
    case "diagram": return 1;
    default: return source.length;
  }
}

function unfit(path: string): Refused {
  return refuse([{ kind: "refused", code: "codec-content-unfit", path, message: "cannot place declared fragment" }]);
}

/** Each declared interior boundary starts a continuation, even if the block fits whole. */
export function plan(c: CheckedComposition, metricsByRoleAndFrame: By<By<Metrics>>): Plan | Refused {
  // E5 is structural. Read own data fields and recheck the pages with its pinned reader.
  if (Object.getOwnPropertyDescriptor(c ?? {}, "status")?.value !== "ok") {
    return refuse([invalid("$", "expected a checked composition")]);
  }
  const pages = Object.getOwnPropertyDescriptor(c, "pages")?.value;
  const checked = readComposition({ pages }, FOCUS_COMPOSITION_PIN);
  if (checked.status === "refused") return checked;
  const slides: Plan[number][] = [];
  for (const { id: pageId, role, blocks } of checked.pages) {
    const frames = own(metricsByRoleAndFrame, role);
    const path = `metricsByRoleAndFrame.${role}`;
    if (!frames) return refuse([missing(path, "missing role metrics")]);
    let continuationIndex = 0;
    let title: Heading | undefined;
    let fragments: PlacedFragment[] = [];
    const used = new Map<string, number>();
    function finishSlide() {
      const slideKey = JSON.stringify([pageId, continuationIndex]);
      slides.push({ pageId, role, continuationIndex, slideKey, ...(title && { title }), fragments });
      continuationIndex++;
      title = undefined;
      fragments = [];
      used.clear();
    }

    for (const [index, block] of blocks.entries()) {
      // Only diagrams name a frame in focus-composition/1.
      const frame = block.kind === "diagram" ? block.frame : block.kind;
      const metrics = own(frames, frame);
      if (!metrics) return refuse([missing(`${path}.${frame}`, "missing frame metrics")]);
      const runs = textRuns(block);
      const source = sourceText(runs);
      const length = extent(block, source);
      const columns = block.kind === "table"
        ? block.rows.reduce((n, row) => Math.max(n, row.length), block.columns.length) : 0;
      const cuts = [...(block.splitPoints ?? [])].sort((a, b) => a - b);
      if (cuts.some(end => end >= length)) return unfit(block.sectionId);
      let start = 0;
      for (const end of [...cuts, length]) {
        if (source && !validRange(source, [start, end])) return unfit(block.sectionId);
        const part = placeFragment({ block, runs, columns }, [start, end], metrics, used.get(frame) ?? 0);
        if (!part.fits) return unfit(block.sectionId);
        used.set(frame, part.lines);
        for (const fragment of part.fragments) {
          if (index === 0 && fragment.kind === "heading") title = fragment;
          else fragments.push(fragment);
        }
        if (end < length) finishSlide();
        start = end;
      }
    }
    finishSlide();
  }
  const ids = slideIds(slides);
  return ids.status === "refused" ? ids : slides;
}
