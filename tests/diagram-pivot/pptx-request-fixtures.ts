import { bare, block, deck, diagram, focus, mixed, page, pin, prose, second, unknownDeck } from "./pptx-request-decks.js";
export { bare, block, deck, diagram, page, unknownDeck };
export const roots = ["themePin", "composition", "compositionPin", "locale"] as const;
export const members = ["id", "version", "contentDigest"] as const;
export const invalid = "codec-input-invalid", missing = "codec-input-missing", unsupported = "codec-contract-unsupported";

type Issue = { code: string; path: string };
type Case = { name: string; value: unknown; schema: boolean } & (
  | { status: "ok" }
  | { status: "refused"; diagnostics: Issue[] }
);

function examples() {
  const rows: Case[] = [];
  function accept(name: string, value: unknown) { rows.push({ name, value, schema: true, status: "ok" }); }
  function reject(value: unknown, path: string, code = invalid, schema = false, ...other: Issue[]) {
    const name = rows.length + " " + code + " " + path;
    rows.push({ name, value, schema, status: "refused", diagnostics: [{ code, path }, ...other] });
  }
  accept("French", deck);
  accept("English", { ...deck, locale: "en", strict: true });
  for (const locale of ["fr", "en"]) {
    accept("text only " + locale, { ...prose, locale });
    accept("all six block kinds " + locale, { ...mixed, locale });
  }
  accept("unknown", unknownDeck);
  accept("Unicode", { ...deck, themePin: { ...pin, id: "🚀", version: "v\n🚀" } });
  accept("opaque shapes", { ...deck, diagrams: { A: { ...bare, shapes: null } } });
  for (const codec of ["carrier-json", "my-extension", "PPTX", "pptx "]) {
    const other = { codec, diagrams: { A: bare } };
    accept(codec, other);
    accept(codec + " with shapes", { codec, diagrams: { A: diagram } });
    reject({ codec, diagrams: {} }, "diagrams", missing);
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
    const { contentDigest, ...pair } = deck[field];
    reject({ ...deck, [field]: { ...deck[field], digest: contentDigest } }, field + ".digest");
    const alias = { ...deck, [field]: { ...pair, digest: contentDigest } };
    if (field === "compositionPin") {
      reject(alias, "compositionPin.contentDigest", missing, false, { code: invalid, path: "compositionPin.digest" });
    } else reject(alias, "themePin.contentDigest", missing);
  }
  for (const version of ["^1.0.0", "~1", ">=1 <2", "*", "1.x", "1.2.X", "1 || 2", "1.0 - 2.0"]) {
    reject({ ...deck, themePin: { ...pin, version } }, "themePin.version");
  }
  accept("literal prerelease", { ...deck, themePin: { ...pin, version: "1.0.0-rc.2+build" } });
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
  for (const contentDigest of [focus.contentDigest.slice(7), "sha256:" + "0".repeat(64), [focus.contentDigest]]) {
    reject({ ...deck, compositionPin: { ...focus, contentDigest } }, "compositionPin.contentDigest", unsupported);
  }
  reject({ ...deck, compositionPin: { ...focus, id: " focus-composition" } }, "compositionPin.id", unsupported);
  reject({ ...deck, composition: { composition: deck.composition } }, "composition.composition");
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
  for (const locale of ["FR", "EN", "fr-CA", "de", ["fr"]]) reject({ ...deck, locale }, "locale");
  const { diagrams, ...noMap } = prose;
  reject(noMap, "diagrams", missing);
  const { codec, ...noCodec } = { codec: "carrier-json", diagrams: { A: diagram } };
  reject(noCodec, "codec", missing);
  for (const key of ["envelope", "frame", "ranks", "shapes"] as const) {
    const { [key]: omitted, ...rest } = diagram;
    reject({ ...mixed, diagrams: { A: diagram, B: rest } }, "diagrams.B." + key, missing);
  }
  reject({ ...mixed, diagrams: { A: bare, B: diagram } }, "diagrams.A.shapes", missing);
  reject({ ...deck, diagrams: {} }, "diagrams.A", missing);
  reject({ ...prose, diagrams: deck.diagrams }, "diagrams.A");
  // Draft 2020-12 can test emptiness but cannot join arbitrary section IDs and frames.
  reject({ ...deck, diagrams: { C: diagram, B: diagram } }, "diagrams.A", missing, true,
    { code: invalid, path: "diagrams.B" }, { code: invalid, path: "diagrams.C" });
  reject({ ...mixed, diagrams: deck.diagrams }, "diagrams.B", missing, true);
  reject({ ...deck, diagrams: mixed.diagrams }, "diagrams.B", invalid, true);
  const duplicate = { ...second, blocks: [block] };
  reject({ ...deck, composition: { pages: [page, duplicate] } }, "composition.pages[1].blocks[0].sectionId", invalid, true);
  reject({ ...deck, diagrams: { A: { ...diagram, frame: "column-992" } } }, "diagrams.A.frame", "codec-frame-unsupported", true);
  reject({ ...blocks({ ...block, sectionId: "constructor" }), diagrams: {} }, "diagrams.constructor", missing);
  accept("own prototype name", { ...blocks({ ...block, sectionId: "__proto__" }), diagrams: { ["__proto__"]: diagram } });
  reject({ ...deck, diagrams: { A: { ...diagram, frame: "" } } }, "diagrams.A.frame");
  reject({ ...deck, diagrams: { A: { ...diagram, ranks: [1] } } }, "diagrams.A.ranks[0]");
  reject({ ...deck, state: 1 }, "state");
  const prior = { codec: "pptx", version: "0.1.0", payload: "{}", digest: "0".repeat(64) };
  accept("unopened state", { ...deck, state: prior });
  for (const key of ["codec", "version", "digest", "payload"] as const) {
    const { [key]: omitted, ...rest } = prior;
    reject({ ...deck, state: rest }, "state." + key, missing);
    reject({ ...deck, state: { ...prior, [key]: 1 } }, "state." + key);
  }
  reject({ ...deck, state: { ...prior, codec: "" } }, "state.codec");
  const rank = { recordRef: "a", live: [1], highWater: 1 };
  for (const key of ["recordRef", "live", "highWater"] as const) {
    const { [key]: omitted, ...rest } = rank;
    reject({ ...deck, diagrams: { A: { ...diagram, ranks: [rest] } } }, "diagrams.A.ranks[0]." + key);
  }
  reject({ ...deck, format: "engram.codec-request/0.2" }, "format");
  return rows;
}

export const manifest = { format: "engram.codec-request/0.2", stage: "request", cases: examples() };
