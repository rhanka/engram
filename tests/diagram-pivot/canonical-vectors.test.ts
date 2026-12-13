import { expect, it } from "vitest";
import { canonicalBytes, digestOfPreimage, tryCanonicalBytes } from "../../src/ontology-guardian/canonical.js";

// Canonical text from RFC 8785 §3.2.2–3.2.3 and Appendix B.
// SHA-256 values were computed with OpenSSL from the literal UTF-8 bytes.
it.each([
  {
    name: "primitive serialization sample",
    value: {
      numbers: [333333333.33333329, 1e30, 4.50, 2e-3, 1e-27],
      string: "€$\u000f\nA'B\"\\\"/",
      literals: [null, true, false],
    },
    bytes: String.raw`{"literals":[null,true,false],"numbers":[333333333.3333333,1e+30,4.5,0.002,1e-27],"string":"€$\u000f\nA'B\"\\\"/"}`,
    digest: "6d77565c0fe51d7346bd5debb08f2eebbe9bde01eade30b34e2011f360f91b0e",
  },
  {
    name: "UTF-16 property ordering sample",
    value: {
      "€": "Euro Sign", "\r": "Carriage Return", "דּ": "Hebrew Letter Dalet With Dagesh",
      "1": "One", "😀": "Emoji: Grinning Face", "\u0080": "Control", "ö": "Latin Small Letter O With Diaeresis",
    },
    bytes: '{"\\r":"Carriage Return","1":"One","\u0080":"Control","ö":"Latin Small Letter O With Diaeresis","€":"Euro Sign","😀":"Emoji: Grinning Face","דּ":"Hebrew Letter Dalet With Dagesh"}',
    digest: "5e321556d22018a9656991a9e94f77ec175fa193e52a2429d312f8419ec8b08c",
  },
  {
    name: "binary64 boundaries and negative zero",
    value: [0, -0, Number.MIN_VALUE, Number.MAX_VALUE, 9007199254740992, 1e-7, 1e-6, 1e20, 1e21],
    bytes: "[0,0,5e-324,1.7976931348623157e+308,9007199254740992,1e-7,0.000001,100000000000000000000,1e+21]",
    digest: "8135fa52902fe5eeecaf01c9d83cc964b627f27ba44132c5d494e809a019cd53",
  },
])("matches RFC 8785 $name", ({ value, bytes, digest }) => {
  expect(canonicalBytes(value)).toBe(bytes);
  expect(digestOfPreimage(value)).toBe(digest);
});

it.each(["\ud800", "\udfff", ["\ud800x"], { ["\udfff"]: 0 }])("refuses invalid Unicode %#", (value) => {
  expect(tryCanonicalBytes(value)).toBeNull();
});
