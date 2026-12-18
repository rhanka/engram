import type { PptxRequest } from "../../src/diagram-pivot/port.js";
import { pin } from "./pptx-theme-fixture.js";

export const focus = {
  id: "focus-composition", version: 1,
  contentDigest: "sha256:6d31c008d7919f52383456f03ab8770f79daa2a5c215a9378522d3cc4871f4a4",
} as const;
export const block = { kind: "diagram", sectionId: "A", frame: "wide" } as const;
export const page = { id: "one", role: "diagram", blocks: [block] } as const;
export const bare = { envelope: {}, frame: "wide", ranks: [] };
export const diagram = { ...bare, shapes: { opaque: true } };
export const deck = {
  codec: "pptx", diagrams: { A: diagram }, themePin: pin, composition: { pages: [page] },
  compositionPin: focus, locale: "fr",
} satisfies PptxRequest;
export const unknownDeck = { ...deck, themePin: { ...pin, id: "Sent-tech.light" } };
export const roots = ["themePin", "composition", "compositionPin", "locale"] as const;
export const members = ["id", "version", "contentDigest"] as const;
export const invalid = "codec-input-invalid", missing = "codec-input-missing", unsupported = "codec-contract-unsupported";

export function examples() {
  const rows: { name: string; value: unknown; code?: string; path?: string }[] = [];
  function accept(name: string, value: unknown) { rows.push({ name, value }); }
  function reject(value: unknown, path: string, code = invalid) {
    rows.push({ name: rows.length + " " + code + " " + path, value, code, path });
  }
  accept("French", deck);
  accept("English", { ...deck, locale: "en", strict: true });
  accept("unknown", unknownDeck);
  accept("Unicode", { ...deck, themePin: { ...pin, id: "🚀", version: "v\n🚀" } });
  accept("opaque shapes", { ...deck, diagrams: { A: { ...bare, shapes: null } } });
  for (const codec of ["carrier-json", "my-extension", "PPTX", "pptx "]) {
    const other = { codec, diagrams: { A: bare } };
    accept(codec, other);
    for (const key of roots) reject({ ...other, [key]: deck[key] }, key);
  }
  for (const key of roots) {
    const { [key]: omitted, ...rest } = deck;
    reject(rest, key, missing);
    reject({ ...deck, diagrams: { A: { ...diagram, [key]: deck[key] } } }, "diagrams.A." + key);
  }
  for (const field of ["themePin", "compositionPin"] as const) {
    reject({ ...deck, [field]: null }, field);
    reject({ ...deck, [field]: { ...deck[field], extra: 1 } }, field + ".extra");
    for (const key of members) {
      const { [key]: omitted, ...rest } = deck[field];
      reject({ ...deck, [field]: rest }, field + "." + key, missing);
    }
  }
  for (const key of ["id", "version"]) {
    for (const bad of [1, "", " ", " a", "b\t", "\udfff", "a\ud800b"]) {
      reject({ ...deck, themePin: { ...pin, [key]: bad } }, "themePin." + key);
    }
  }
  const hex = pin.contentDigest;
  for (const contentDigest of ["sha256:" + hex, hex.toUpperCase(), hex.slice(1), hex + "0", [hex]]) {
    reject({ ...deck, themePin: { ...pin, contentDigest } }, "themePin.contentDigest");
  }
  for (const key of members) {
    const compositionPin = { ...focus, [key]: key === "version" ? "1" : "other" };
    reject({ ...deck, compositionPin }, "compositionPin." + key, unsupported);
  }
  reject({ ...deck, compositionPin: { contentDigest: "", version: 2, id: "" } }, "compositionPin.id", unsupported);
  reject({ ...deck, composition: { status: "ok", pages: [] } }, "composition.status");
  reject({ ...deck, composition: { pages: [], pin: {} } }, "composition.pin");
  reject({ ...deck, composition: null }, "composition");
  reject({ ...deck, composition: {} }, "composition.pages", missing);
  const blocks = (item: unknown) => ({ ...deck, composition: { pages: [{ ...page, blocks: [item] }] } });
  const at = "composition.pages[0].blocks[0].";
  reject(blocks({ ...block, kind: "drawing" }), at + "kind");
  reject(blocks({ ...block, themePin: pin }), at + "themePin");
  reject(blocks({ ...block, frame: "" }), at + "frame");
  reject(blocks({ ...block, splitPoints: [1, 1] }), at + "splitPoints[1]");
  for (const locale of ["FR", "de", ["fr"]]) reject({ ...deck, locale }, "locale");
  reject({ ...deck, diagrams: { A: diagram, B: bare } }, "diagrams.B.shapes", missing);
  reject({ ...deck, diagrams: { A: { ...diagram, frame: "" } } }, "diagrams.A.frame");
  reject({ ...deck, diagrams: { A: { ...diagram, ranks: [1] } } }, "diagrams.A.ranks[0]");
  reject({ ...deck, state: 1 }, "state");
  reject({ ...deck, format: "engram.codec-request/0.2" }, "format");
  return rows;
}
