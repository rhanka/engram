import { expect, it, vi } from "vitest";
import { toPivot } from "../../src/diagram-pivot/to-pivot.js";
import { makeDeckAdapter } from "../../src/diagram-pivot/pptx/variant.js";
import { style } from "./pptx-node-fixture.js";
import { adapter, digest, expected, fixture, missing, pin, read, refused, rejected, section, unsupported } from "./pptx-theme-fixture.js";

it("reproduces the note's exact SHA-256 by independent sorted string-leaf serialization", () => {
  expect(digest(fixture())).toBe("2763f4b3d25623cfbd4c3e7b597c5cbde9832d4f7c9b01b30340dcbfdab13f86");
  const reverse = (o: object) => Object.fromEntries(Object.entries(o).reverse());
  const body = fixture();
  expect(adapter(reverse({ ...body, rgb: reverse(body.rgb), layers: reverse(body.layers) }), reverse(pin)).style)
    .toStrictEqual(expected);
});

it("requires an own, well-formed selector before consulting the registry", () => {
  rejected(makeDeckAdapter(toPivot, read, [], undefined, style.sizeEMU, "en"), "themePin", missing);
  rejected(adapter(fixture(), null), "themePin");
  rejected(adapter(fixture(), { ...pin, extra: true }), "themePin.extra");
  rejected(adapter(fixture(), Object.create(pin)), "themePin.id");
  rejected(adapter(fixture(), Object.defineProperty({ ...pin }, "id", { get: () => { throw Error("getter"); } })),
    "themePin.id");
  rejected(adapter(fixture(), { ...pin, id: "other", contentDigest: "invalid" }), "themePin.contentDigest");
});

it.each(["id", "version", "contentDigest"] as const)("selects by %s, in pin order", key => {
  const partial = { ...pin };
  Reflect.deleteProperty(partial, key);
  rejected(adapter(fixture(), partial), "themePin." + key, missing);
  for (const bad of ["\ud800", 42, false, "", " ", " padded "]) rejected(adapter(fixture(), { ...pin, [key]: bad }), "themePin." + key);
  const value = { id: "other", version: "0.1.1", contentDigest: "0".repeat(64) }[key];
  rejected(adapter(fixture(), { ...pin, [key]: value }), "themePin." + key, unsupported);
});

it("matches one exact entry and reports the first unmatched member across all candidates", () => {
  const entry = { pin, body: fixture() }, other = { pin: { ...pin, id: "other" }, body: {} };
  rejected(adapter({}, pin, [entry, entry]), "themePin");
  rejected(adapter({}, pin, []), "themePin.id", unsupported);
  rejected(adapter({}, { ...pin, version: "1" }, [other, entry]), "themePin.version", unsupported);
  expect(adapter({}, pin, [other, entry]).style).toStrictEqual(expected);
});

it("refuses changed bindings under the old pin and under a self-issued replacement", () => {
  const b = fixture();
  [b.layers.business, b.layers.application] = [b.layers.application!, b.layers.business!];
  rejected(adapter(b), "theme.body");
  rejected(adapter(b, { ...pin, contentDigest: digest(b) }), "themePin.contentDigest", unsupported);
  rejected(adapter({ ...fixture(), source: { ...b.source, mode: "dark" } }), "theme.body");
});

it("checks the body identity, provenance and P3 independently of the digest", () => {
  const b = fixture();
  rejected(adapter(null), "theme.body");
  rejected(adapter({ ...b, extra: 1 }), "theme.extra");
  rejected(adapter({ ...b, id: "other" }), "theme.id");
  rejected(adapter({ ...b, version: "2" }), "theme.version");
  rejected(adapter({ ...b, notationPin: { ...b.notationPin, version: "3" } }), "theme.notationPin");
  rejected(adapter({ ...b, source: { ...b.source, theme: 42 } }), "theme.source.theme");
  rejected(adapter({ ...b, source: { ...b.source, tokens: "" } }), "theme.source.tokens");
  rejected(adapter({ ...b, source: { ...b.source, mode: "\ud800" } }), "theme.body");
  rejected(adapter({ ...b, source: { ...b.source, extra: "x" } }), "theme.source.extra");
});

it("never invokes accessors while matching registry entries", () => {
  const get = () => { throw Error("getter"); };
  const entry = { pin: Object.defineProperty({ ...pin }, "version", { get }), body: fixture() };
  rejected(adapter({}, pin, [entry]), "themePin.version");
  rejected(adapter({}, pin, Object.defineProperty([entry], 0, { get })), "themePin");
  rejected(adapter({}, pin, [{ pin, body: Object.defineProperty(fixture(), "id", { get }) }]), "theme.id");
});

it("returns one frozen refusal before either injected reader can inspect a section", () => {
  const project = vi.fn(toPivot), reader = vi.fn(read), body = fixture();
  body.fonts.minorFont = "--st-font-missing";
  const deck = makeDeckAdapter(project, reader, [{ pin, body }], pin, style.sizeEMU, "en");
  rejected(deck, "theme.fonts.minorFont");
  const result = deck.variant({ ...section(), shapes: undefined });
  refused(result, "theme.fonts.minorFont");
  expect(result).toBe(deck.style);
  expect(Object.isFrozen(result)).toBe(true);
  expect(project).not.toHaveBeenCalled();
  expect(reader).not.toHaveBeenCalled();
});

it("selects independently approved bodies sharing an ID and version without a global cache", () => {
  const body = fixture();
  body.faces["--st-font-sans"] = "Aptos";
  const selected = { ...pin, contentDigest: digest(body) };
  const registry = [{ pin, body: fixture() }, { pin: selected, body }] as const;
  const first = adapter({}, pin, registry), second = adapter({}, selected, registry);
  expect(second.style).toStrictEqual({ ...expected, theme: { ...expected.theme, minorFont: "Aptos" } });
  expect(first.style).toStrictEqual(expected);
});
