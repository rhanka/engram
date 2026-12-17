import { expect, it } from "vitest";
import { SLOTS } from "../../src/diagram-pivot/pptx/theme.js";
import { adapter, colours, expected, fixture, missing, rejected } from "./pptx-theme-fixture.js";

it("resolves every Office slot, both fonts and even unused P3 layers into frozen snapshots", () => {
  const deck = adapter();
  expect(deck.style).toStrictEqual(expected);
  expect(SLOTS).toEqual(Object.keys(colours));
  expect(Object.isFrozen(SLOTS)).toBe(true);
  function frozen(value: unknown) {
    if (typeof value !== "object" || !value) return;
    expect(Object.isFrozen(value)).toBe(true);
    Object.values(value).forEach(frozen);
  }
  frozen(deck);
});

type Body = ReturnType<typeof fixture>;
const cases: [string, (b: Body) => void][] = [
  ["colours.accent3", b => { b.colours.accent3 = "--st-semantic-missing"; }],
  ["layers.junction", b => { b.layers.junction = "--st-component-diagramArchimate-missingFill"; }],
  ["fonts.majorFont", b => { b.fonts.majorFont = "--st-font-missing"; }],
  ["fonts.minorFont", b => { b.fonts.minorFont = "--st-font-missing"; }],
  ["fonts.majorFont", b => { b.fonts.majorFont = b.colours.dk1!; }],
  ["layers.business", b => { b.layers.business = b.fonts.minorFont; }],
  ["colours.dk1", b => { b.colours.dk1 = "0F172A"; b.rgb["0F172A"] = "0F172A"; }],
  ["fonts.minorFont", b => { b.fonts.minorFont = "Inter"; Object.assign(b.faces, { Inter: "Inter" }); }],
  ["colours.lt1", b => { b.colours.lt1 = b.fonts.majorFont; b.rgb[b.fonts.majorFont] = "FFFFFF"; }],
  ["fonts.majorFont", b => { b.fonts.majorFont = b.layers.location!; Object.assign(b.faces, { [b.fonts.majorFont]: "Inter" }); }],
  ["colours.dk1", b => { Object.assign(b.colours, { dk1: [b.colours.dk1] }); }],
  ["layers.business", b => { Object.assign(b.rgb, { [b.layers.business!]: 123456 }); }],
  ["fonts.majorFont", b => { Object.assign(b.faces, { "--st-font-display": ["Inter"] }); }],
  ["colours.lt2", b => { delete b.rgb[b.colours.lt2!]; }],
  ["fonts.minorFont", b => { b.faces = Object.create(b.faces, {
    "--st-font-display": { value: "Inter", enumerable: true },
  }); }],
  ["layers.business", b => {
    Object.setPrototypeOf(b.rgb, { [b.layers.business!]: "FEF4B9" });
    delete b.rgb[b.layers.business!];
  }],
  ["layers.business", b => { Object.defineProperty(b.layers, "business", { get: () => { throw Error("getter"); } }); }],
  ["fonts.majorFont", b => { Object.defineProperty(b.faces, b.fonts.majorFont, { enumerable: false }); }],
  ["colours.accent7", b => { b.colours.accent7 = b.colours.accent1!; }],
  ["layers.other", b => { b.layers.other = b.layers.business!; }],
  ["fonts.other", b => { Object.assign(b.fonts, { other: b.fonts.majorFont }); }],
  ["rgb.--st-unused", b => { b.rgb["--st-unused"] = "000000"; }],
  ["faces.--st-font-extra", b => { Object.assign(b.faces, { "--st-font-extra": "Inter" }); }],
  ["rgb", b => { Object.assign(b, { rgb: [] }); }],
  ["layers", b => { Object.assign(b, { layers: null }); }],
];
it.each(cases)("refuses a bad binding at theme.%s (#%#)", (path, mutate) => {
  const b = fixture();
  mutate(b);
  rejected(adapter(b), "theme." + path);
});

it.each(["colours.dk1", "layers.junction", "fonts.minorFont"])("requires %s", path => {
  const b = fixture(), [group, slot] = path.split(".");
  Reflect.deleteProperty(b[group as keyof Body] as object, slot!);
  rejected(adapter(b), "theme." + path, missing);
});

it.each(["abcdef", "12345", "1234567", "#000000", "12345G", "--st-other", ""])("refuses RGB %j", value => {
  const b = fixture();
  b.rgb[b.colours.accent6!] = value;
  rejected(adapter(b), "theme.colours.accent6");
});

it.each(["", " ", " Inter", "Inter ", "Inter, Arial", "var(--st-font-sans)", "--st-font-sans", "'Inter'",
  "Inter\u0000", "Inter\tDisplay", "sans-serif", "inherit", "12px Inter"])("refuses face %j", value => {
  const b = fixture();
  b.faces["--st-font-display"] = value;
  rejected(adapter(b), "theme.fonts.majorFont");
});
