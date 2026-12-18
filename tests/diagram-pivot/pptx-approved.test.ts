import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { exportFiles, PPTX_THEME_PINS, validateCodecRequest } from "../../src/diagram-pivot/codecs.js";
import { registry } from "../../src/diagram-pivot/pptx/provider.js";
import { resolveTheme } from "../../src/diagram-pivot/pptx/tokens.js";
import { digestOfPreimage } from "../../src/ontology-guardian/canonical.js";
import { deck, unknownDeck } from "./pptx-request-decks.js";
import { expected } from "./pptx-theme-fixture.js";
import slide from "./slide-16x9.v1.json";

const light = { id: "sent-tech.light", version: "1.0.1",
  contentDigest: "3313df86a0f55fd814b5727114c6054d7dc4c2c1354f8974361a0168754062e0" };
const request = { ...deck, diagrams: { A: slide.input }, themePin: light };

function sha(file: string) {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}
it("retains the released bytes and independent canonical contract pin", () => {
  const root = "src/diagram-pivot/pptx/";
  expect(sha(root + "theme-profile.json")).toBe("aa23378d53b77cff46e1f28623e5705f52b87e89fca2f68602a5fb2af68a3848");
  expect(sha(root + "diagram-shapes.v1.json")).toBe("c513d078de301fcf1b704ec230ccdce026c6a9521ce4ce0f8a932734ea3d9025");
  expect(sha("tests/diagram-pivot/slide-16x9.v1.json")).toBe("db26156e6c52b2488716e981ddc560f3662497de7eda7415a8ff506b95bc0aa9");
  const { schema, rules } = JSON.parse(readFileSync(root + "diagram-shapes.v1.json", "utf8"));
  expect(digestOfPreimage({ schema, rules })).toBe("5ffbb36792e08f6bab2819bdce2f3b942fcb861c22af0b6686df42158ec18e38");
});

it("resolves every frozen approval and exports the actual published diagram", () => {
  expect(PPTX_THEME_PINS.map(p => p.id)).toEqual([
    "entropic.dark", "entropic.light", "forge.dark", "forge.light", "sent-tech.dark", "sent-tech.light",
  ]);
  for (const { pin, body } of registry) {
    expect(Object.isFrozen(body)).toBe(true);
    expect(body).toMatchObject({ source: { themes: "0.23.0", tokens: "0.23.0" } });
    expect(digestOfPreimage(body)).toBe(pin.contentDigest);
    expect(exportFiles({ ...request, themePin: pin }).status).toBe("ok");
  }
  expect(resolveTheme(registry, light, expected.sizeEMU, "en")).toMatchObject({ pin: light, style: expected });
});

function refusal(path: string, code = "codec-contract-unsupported") {
  return { status: "refused", diagnostics: [{ kind: "refused", path, code, message: expect.any(String) }] };
}
it("rejects swapped assignments under the old digest, an empty registry and self-issued replacements", () => {
  const data = structuredClone(registry.find(r => r.pin.id === light.id)!);
  const { colours } = data.body as { colours: { accent1: string; accent2: string } };
  [colours.accent1, colours.accent2] = [colours.accent2, colours.accent1];
  expect(resolveTheme([data], light, expected.sizeEMU, "en")).toStrictEqual(refusal("theme.body", "codec-input-invalid"));
  expect(resolveTheme([], light, expected.sizeEMU, "en")).toStrictEqual(refusal("themePin.id"));
  const themePin = { ...light, contentDigest: digestOfPreimage(data.body) };
  expect(exportFiles({ ...request, themePin })).toStrictEqual(refusal("themePin.contentDigest"));
  expect(validateCodecRequest(unknownDeck).status).toBe("ok");
  expect(exportFiles(unknownDeck)).toStrictEqual(refusal("themePin.id"));
});

it("allows corroboration only, with the public path prefixed once", () => {
  function bound(themePin: typeof light) {
    const { pin, body } = slide.input.shapes;
    const value = { pin, body: { ...body, themePin } };
    const shapes = { ...value, contentDigest: digestOfPreimage(value) };
    return exportFiles({ ...request, diagrams: { A: { ...slide.input, shapes } } });
  }
  expect(bound(light).status).toBe("ok");
  expect(bound(PPTX_THEME_PINS[0]!)).toStrictEqual(refusal("diagrams.A.shapes.themePin", "codec-input-invalid"));
  expect(bound({ ...light, version: "0.1.0" })).toStrictEqual(refusal("diagrams.A.shapes.body.themePin"));
});

it("keeps a directed association's compensation caption for Core attribute envelopes", () => {
  const data = structuredClone(slide.input);
  const relation = data.envelope.semanticSubgraph.relations["relation:usage"];
  relation.attributes = { directed: { kind: "boolean", value: true } };
  const { pin, body } = data.shapes;
  const { digest, ...geometry } = body.placement.geometry;
  const labelled = { ...geometry, labels: { "occurrence:r.usage": { x: 120, y: 120, width: 160, height: 32 } } };
  body.placement.geometry = { ...labelled, digest: digestOfPreimage(labelled) };
  data.shapes.contentDigest = digestOfPreimage({ pin, body });
  const result = exportFiles({ ...request, diagrams: { A: data } });
  expect(result).toMatchObject({ status: "ok", report: { dispositions: expect.arrayContaining([
    expect.objectContaining({ approximations: expect.arrayContaining(["notation-collision", "end-approximated"]) }),
  ]) } });
});
