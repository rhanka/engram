import { describe, expect, it } from "vitest";
import { digestOfPreimage } from "../../src/ontology-guardian/canonical.js";
import { FOCUS_COMPOSITION_PIN, FOCUS_COMPOSITION_SCHEMA } from "../../src/diagram-pivot/composition-schema.js";
import { readComposition } from "../../src/diagram-pivot/composition-read.js";

// h2a d429631ee, packages/focus/src/composition.generated.ts
const published = {
  id: "focus-composition",
  version: 1,
  contentDigest: "sha256:6d31c008d7919f52383456f03ab8770f79daa2a5c215a9378522d3cc4871f4a4",
};

describe("composition-pin", () => {
  it("matches the published pin and the RFC 8785 SHA-256 of the frozen schema", () => {
    expect(FOCUS_COMPOSITION_PIN).toStrictEqual(published);
    expect(FOCUS_COMPOSITION_SCHEMA.$id).toBe("urn:sentropic:focus:focus-composition:1");
    expect(`sha256:${digestOfPreimage(FOCUS_COMPOSITION_SCHEMA)}`).toBe(published.contentDigest);
    expect(readComposition({ pages: [] }, published)).toStrictEqual({ status: "ok", pages: [] });
  });

  it("refuses a null pin at the first pin field", () => {
    // @ts-expect-error A caller outside TypeScript can pass null.
    const result = readComposition({ pages: [] }, null);
    expect(result).toMatchObject({
      status: "refused",
      diagnostics: [{ kind: "refused", code: "codec-contract-unsupported", path: "$.pin.id" }],
    });
  });

  it.each([
    ["id", "other"],
    ["version", 2],
    ["version", "1"],
    ["contentDigest", published.contentDigest.slice(7)],
    ["contentDigest", published.contentDigest.replace(/.$/, "0")],
  ] as const)("refuses a mismatch at pin.%s (%s)", (field, value) => {
    const result = readComposition({ pages: [] }, { ...published, [field]: value });
    expect(result).toMatchObject({
      status: "refused",
      diagnostics: [{ kind: "refused", code: "codec-contract-unsupported", path: `$.pin.${field}` }],
    });
  });
});
