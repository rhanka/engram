import { expect, it, vi } from "vitest";
import { deepFreeze } from "../../src/diagram-pivot/check-internal.js";
import { checkRequest } from "../../src/diagram-pivot/request.js";
import { exportFiles, validateCodecRequest, type CodecRequest } from "../../src/diagram-pivot/codecs.js";
import { adapter, fixture, pin } from "./pptx-theme-fixture.js";
import { bare, block, deck, diagram, invalid, members, missing, page, roots, unknownDeck, unsupported } from "./pptx-request-fixtures.js";

function diagnostic(code: string, path: string) {
  return { kind: "refused", code, path, message: expect.any(String) };
}

function both(value: unknown, code = invalid, path = "") {
  const entry = diagnostic(code, path);
  if (path === "") entry.message = "a codec request is a readable plain JSON value";
  const expected = { status: "refused", diagnostics: [entry] };
  expect(validateCodecRequest(value)).toStrictEqual(expected);
  expect(exportFiles(value as CodecRequest)).toStrictEqual(expected);
}

it("does not silently upgrade a 0.1 PPTX request", () => {
  const expected = { status: "refused", diagnostics: [
    diagnostic(missing, "composition"), diagnostic(missing, "compositionPin"),
    diagnostic(missing, "diagrams.A.shapes"), diagnostic(missing, "locale"), diagnostic(missing, "themePin"),
  ] };
  const value = { codec: "pptx", diagrams: { A: bare } };
  expect(validateCodecRequest(value)).toStrictEqual(expected);
  expect(exportFiles(value)).toStrictEqual(expected);
});

it("keeps registry approval in the existing export adapter", () => {
  expect(validateCodecRequest(unknownDeck).status).toBe("ok");
  const registry = deepFreeze([{ pin: { ...pin }, body: fixture() }]);
  expect(adapter({}, unknownDeck.themePin, registry).style).toStrictEqual({
    status: "refused", diagnostics: [diagnostic(unsupported, "themePin.id")],
  });
});

it("reports explicit undefined according to required and optional fields", () => {
  for (const key of roots) {
    both({ ...deck, [key]: undefined }, missing, key);
    both({ codec: "extension", diagrams: { A: bare }, [key]: undefined }, invalid, key);
  }
  for (const key of members) {
    for (const field of ["themePin", "compositionPin"] as const) {
      both({ ...deck, [field]: { ...deck[field], [key]: undefined } }, missing, field + "." + key);
    }
  }
  both({ ...deck, diagrams: { A: { ...diagram, shapes: undefined } } }, missing, "diagrams.A.shapes");
  both({ ...deck, composition: { pages: undefined } }, missing, "composition.pages");
  both({ ...deck, diagrams: undefined }, missing, "diagrams");
  both({ ...deck, state: undefined }, invalid, "state");
  both({ ...deck, strict: undefined }, invalid, "strict");
});

it("rejects non-data, inherited or unreadable inputs at the root without calling getters", () => {
  const get = vi.fn(() => pin.id);
  const keys = vi.fn(Reflect.ownKeys);
  const cycle: Record<string, unknown> = new Proxy({}, { ownKeys: keys });
  cycle.child = cycle;
  for (const themePin of [
    Object.create(pin), { ...pin, [Symbol()]: true }, cycle,
    Object.defineProperty({ ...pin }, "id", { get }),
    Object.defineProperty({ ...pin }, "hidden", { value: 1 }),
    new Proxy(pin, { ownKeys() { throw Error("unreadable"); } }),
  ]) both({ ...deck, themePin });
  expect(keys).toHaveBeenCalledTimes(2);
  both(Object.defineProperty({ ...deck }, "codec", { get }));
  expect(get).not.toHaveBeenCalled();
});

it("rejects missing array slots and non-index keys even inside opaque shapes", () => {
  for (const shapes of [Infinity, () => 1, Array(1), [1, ,], [, 1], [undefined], Object.assign(Array(1), { x: 1 })]) {
    both({ ...deck, diagrams: { A: { ...diagram, shapes } } });
  }
});

it("reads descriptors once per request and never dispatches on live property reads", () => {
  for (const run of [validateCodecRequest, exportFiles]) {
    const ownKeys = vi.fn(Reflect.ownKeys), get = vi.fn(Reflect.get);
    const value = new Proxy({ ...deck, locale: "xx" }, { ownKeys, get });
    expect(run(value as CodecRequest)).toStrictEqual({ status: "refused", diagnostics: [diagnostic(invalid, "locale")] });
    expect(ownKeys).toHaveBeenCalledTimes(1);
    expect(get).not.toHaveBeenCalled();
  }
});

it("orders section errors by code point", () => {
  for (const keys of [["😀", "�"], ["�", "😀"]]) {
    const diagrams = Object.fromEntries(keys.map(key => [key, bare]));
    expect(validateCodecRequest({ ...deck, diagrams })).toStrictEqual({ status: "refused", diagnostics: [
      diagnostic(missing, "diagrams.�.shapes"), diagnostic(missing, "diagrams.😀.shapes"),
    ] });
  }
});

it("uses the lowest code point when a selector has multiple unexpected keys", () => {
  both({ ...deck, themePin: { ...pin, "😀": 1, "�": 1 } }, invalid, "themePin.�");
});

it("rejects hidden pin members in the independent adapter too", () => {
  const selected = Object.defineProperty({ ...pin }, "version", { enumerable: false });
  expect(adapter(fixture(), selected).style).toStrictEqual({
    status: "refused", diagnostics: [diagnostic(invalid, "themePin.version")],
  });
});

it("rejects a callable even with a null prototype and no own fields", () => {
  const shapes = () => 1;
  Reflect.deleteProperty(shapes, "name");
  Reflect.deleteProperty(shapes, "length");
  Object.setPrototypeOf(shapes, null);
  both({ ...deck, diagrams: { A: { ...diagram, shapes } } });
});

it("gives dispatch a detached request and the checked Focus pages", () => {
  const input = structuredClone(deck);
  const checked = checkRequest(input);
  input.themePin.version = "changed";
  input.diagrams.A.shapes.opaque = false;
  expect(checked).toStrictEqual({ status: "ok", request: deck, composition: { status: "ok", pages: deck.composition.pages } });
  if (checked.status !== "ok" || !checked.composition) throw Error("missing checked deck");
  expect(checked.request).not.toBe(input);
  expect(Object.isFrozen(checked.composition.pages)).toBe(true);
});

it("distinguishes undefined required block inputs from optional split points", () => {
  const withBlock = (item: unknown) => ({ ...deck, composition: { pages: [{ ...page, blocks: [item] }] } });
  const base = "composition.pages[0].blocks[0].";
  both(withBlock({ ...block, kind: undefined }), missing, base + "kind");
  both(withBlock({ ...block, frame: undefined }), missing, base + "frame");
  both(withBlock({ ...block, splitPoints: undefined }), invalid, base + "splitPoints");
});

it("never satisfies a required input from Object.prototype", () => {
  function inherited(key: string, value: unknown, input: unknown, path: string) {
    const previous = Object.getOwnPropertyDescriptor(Object.prototype, key);
    let result;
    try {
      Object.defineProperty(Object.prototype, key, { configurable: true, writable: true, value });
      result = validateCodecRequest(input);
    } finally {
      if (previous) Object.defineProperty(Object.prototype, key, previous);
      else Reflect.deleteProperty(Object.prototype, key);
    }
    expect(result).toStrictEqual({ status: "refused", diagnostics: [diagnostic(missing, path)] });
  }
  for (const key of roots) {
    const { [key]: value, ...rest } = deck;
    inherited(key, value, rest, key);
  }
  const { contentDigest, ...compositionPin } = deck.compositionPin;
  inherited("contentDigest", contentDigest, { ...deck, compositionPin }, "compositionPin.contentDigest");
  inherited("shapes", diagram.shapes, { ...deck, diagrams: { A: bare } }, "diagrams.A.shapes");
  const { diagrams, ...rest } = deck;
  inherited("diagrams", diagrams, rest, "diagrams");
});
