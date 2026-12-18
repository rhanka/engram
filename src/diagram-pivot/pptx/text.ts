import { invalid, refuse } from "../check-internal.js";
import type { Refused } from "../port.js";
import { validXmlChars } from "../xml-limits.js";
import type { XmlElement, XmlNode } from "../xml-read.js";
import { sliceRuns, sourceText, validRange, type SourceRange } from "./cuts.js";
import { fit, type Line } from "./fit.js";
import { hundredths, type Metrics, type Rect, type Run, type Runs } from "./typography.js";

export interface PlacedText {
  readonly blockId: string;
  /** The half-open range selects from the original block's runs. */
  readonly range: SourceRange;
  readonly runs: Runs;
  readonly boxEMU: Rect;
}

export type TextShape = Refused | { readonly status: "ok"; readonly object: XmlElement; readonly fit: "estimated" };

const P = "http://schemas.openxmlformats.org/presentationml/2006/main";
const A = "http://schemas.openxmlformats.org/drawingml/2006/main";

function element(name: string, attrs: Record<string, string | number> = {}, children: XmlNode[] = []): XmlElement {
  const attributes = Object.entries(attrs).map(([key, value]) => ({
    name: key, value: String(value), namespaceURI: key.startsWith("xmlns:") ? "http://www.w3.org/2000/xmlns/" : null,
  }));
  return { name, namespaceURI: name.startsWith("p:") ? P : A, attributes, children };
}

function properties(metrics: Metrics, run?: Run): XmlElement {
  const attrs = { sz: hundredths(metrics.fontSizePt), b: run?.bold ? 1 : 0, i: run?.italic ? 1 : 0 };
  return element(run ? "a:rPr" : "a:defRPr", attrs, [
    element("a:solidFill", {}, [element("a:schemeClr", { val: "dk1" })]),
    element("a:latin", { typeface: metrics.typeface }),
  ]);
}

function paragraphProperties(metrics: Metrics): XmlElement {
  const spacing = (name: string, val: number) => element(name, {}, [element("a:spcPts", { val })]);
  return element("a:pPr", {}, [
    spacing("a:lnSpc", hundredths(metrics.lineHeightPt)), spacing("a:spcBef", 0), spacing("a:spcAft", 0),
    element("a:buNone"), properties(metrics),
  ]);
}

/** Walk the two ordered partitions together. Hard breaks start paragraphs,
 * soft breaks stay editable within one paragraph, even inside a styled run. */
function paragraphs(runs: Runs, lines: readonly Line[], metrics: Metrics): XmlElement[] {
  const result: XmlElement[] = [];
  let children: XmlElement[] = [];
  let index = 0;
  let start = 0;
  for (const line of lines) {
    if (line.breakBefore === "wrap") children.push(element("a:br"));
    else {
      children = [paragraphProperties(metrics)];
      result.push(element("a:p", {}, children));
    }
    if (line.start === line.end) continue;
    while (start < line.end) {
      const run = runs[index]!;
      const end = start + run.text.length;
      if (end > line.start) {
        const text = run.text.slice(Math.max(0, line.start - start), line.end - start);
        children.push(element("a:r", {}, [properties(metrics, run), element("a:t", {}, [text])]));
      }
      if (end > line.end) break;
      start = end;
      index++;
    }
  }
  return result;
}

function shape(id: number, name: string, box: Rect, content: XmlElement[]): XmlElement {
  const transform = element("a:xfrm", {}, [
    element("a:off", { x: box.x, y: box.y }), element("a:ext", { cx: box.width, cy: box.height }),
  ]);
  const body = element("a:bodyPr", { wrap: "none", lIns: 0, tIns: 0, rIns: 0, bIns: 0, anchor: "t" },
    [element("a:noAutofit")]);
  return element("p:sp", { "xmlns:p": P, "xmlns:a": A }, [
    element("p:nvSpPr", {}, [
      element("p:cNvPr", { id, name }), element("p:cNvSpPr", { txBox: 1 }), element("p:nvPr"),
    ]),
    element("p:spPr", {}, [
      transform, element("a:prstGeom", { prst: "rect" }, [element("a:avLst")]),
      element("a:noFill"), element("a:ln", {}, [element("a:noFill")]),
    ]),
    element("p:txBody", {}, [body, element("a:lstStyle"), ...content]),
  ]);
}

/** Recheck the actual placement. Rendering cannot authorize a further split. */
export function textShape(placed: PlacedText, metrics: Metrics, id: number, name = `Text ${id}`): TextShape {
  const { blockId, boxEMU, range } = placed;
  if (!validRange(sourceText(placed.runs), range)) return refuse([invalid(blockId, "invalid text range")]);
  const runs = sliceRuns(placed.runs, range);
  if (!Number.isInteger(id) || id < 1 || id > 0xffffffff || ![boxEMU.x, boxEMU.y].every(Number.isSafeInteger)
    || !validXmlChars(name) || !metrics.typeface || !validXmlChars(metrics.typeface)
    || !runs.every(run => validXmlChars(run.text))) {
    return refuse([invalid(blockId, "invalid text shape")]);
  }
  const result = fit(runs, { ...metrics, boxEMU }, []);
  if (result.status !== "full") {
    return refuse([{ kind: "refused", code: "codec-content-unfit", path: blockId, message: "text exceeds its box" }]);
  }
  const object = shape(id, name, boxEMU, paragraphs(runs, result.lines, metrics));
  return { status: "ok", object, fit: result.fit };
}
