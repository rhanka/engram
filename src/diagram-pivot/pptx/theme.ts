import { invalid, refuse } from "../check-internal.js";
import type { Refused } from "../port.js";
import type { XmlElement } from "../xml-read.js";
import { A, element as el } from "./xml.js";

export const SLOTS = Object.freeze([
  "dk1", "lt1", "dk2", "lt2", "accent1", "accent2", "accent3", "accent4",
  "accent5", "accent6", "hlink", "folHlink",
] as const);

export interface ThemeSlots {
  readonly colours: Readonly<Record<typeof SLOTS[number], string>>;
  readonly majorFont: string;
  readonly minorFont: string;
}

function font(name: string, typeface: string): XmlElement {
  return el(name, {}, [
    el("a:latin", { typeface }), el("a:ea", { typeface: "" }), el("a:cs", { typeface: "" }),
  ]);
}

// The four DrawingML style lists each require at least three entries.
function formatScheme(): XmlElement {
  const fill = el("a:solidFill", {}, [el("a:schemeClr", { val: "phClr" })]);
  const line = (w: number) => el("a:ln", { w }, [fill, el("a:prstDash", { val: "solid" })]);
  const effect = el("a:effectStyle", {}, [el("a:effectLst")]);
  return el("a:fmtScheme", { name: "Engram" }, [
    el("a:fillStyleLst", {}, [fill, fill, fill]),
    el("a:lnStyleLst", {}, [line(6350), line(12700), line(19050)]),
    el("a:effectStyleLst", {}, [effect, effect, effect]),
    el("a:bgFillStyleLst", {}, [fill, fill, fill]),
  ]);
}

export function themeXml(theme: ThemeSlots): XmlElement | Refused {
  for (const key of SLOTS) {
    if (!/^[0-9a-fA-F]{6}$/.test(theme.colours[key])) {
      return refuse([invalid(`theme.colours.${key}`, "expected six hexadecimal RGB digits")]);
    }
  }
  if (!theme.majorFont || !theme.minorFont) return refuse([invalid("theme", "missing font typeface")]);
  const colours = SLOTS.map((key) => el(`a:${key}`, {}, [el("a:srgbClr", { val: theme.colours[key] })]));
  return el("a:theme", { "xmlns:a": A, name: "Engram" }, [
    el("a:themeElements", {}, [
      el("a:clrScheme", { name: "Engram" }, colours),
      el("a:fontScheme", { name: "Engram" }, [
        font("a:majorFont", theme.majorFont), font("a:minorFont", theme.minorFont),
      ]),
      formatScheme(),
    ]),
  ]);
}
