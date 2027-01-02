import { build } from "esbuild";
import { expect, it } from "vitest";
import { exports as subpaths } from "../../package.json";
import * as port from "../../src/diagram-pivot/codecs.js";
import { readVariantShapes, registry } from "../../src/diagram-pivot/pptx/provider.js";
import { prepared } from "./pptx-deck-fixtures.js";
import config from "../../tsup.config.js";
import { focus, prose } from "./pptx-request-decks.js";

const entry = "src/diagram-pivot/codecs.ts";

it("ships the Node ESM entry and dedicated declarations only", () => {
  expect(subpaths["./codecs"]).toStrictEqual({ types: "./dist/codecs.d.ts", import: "./dist/codecs.js" });
  expect(Object.keys(subpaths["./codecs"])).toEqual(["types", "import"]);
  const entries = expect.objectContaining({ codecs: entry });
  expect(config).toContainEqual(expect.objectContaining({
    entry: entries, format: ["esm"], splitting: true,
  }));
  expect(config).toContainEqual(expect.objectContaining({
    entry: { codecs: entry }, format: ["esm"], dts: expect.objectContaining({ only: true }),
  }));
  expect(config).not.toContainEqual(expect.objectContaining({ dts: expect.objectContaining({ entry: entries }) }));
  expect(config).not.toContainEqual(expect.objectContaining({ entry: entries, format: ["cjs"] }));
});

it("keeps provider, projector and codec implementation private, retaining the carrier API", () => {
  expect(port.FOCUS_COMPOSITION_PIN).toStrictEqual(focus);
  expect(Object.isFrozen(port.FOCUS_COMPOSITION_PIN)).toBe(true);
  expect(port.extractCarrierJson).toBeTypeOf("function");
  expect(port.createFileImporter).toBeTypeOf("function");
  for (const name of [
    "registry", "readVariantShapes", "readProfile", "resolveTheme", "makeDeckAdapter", "makeDeckRequest",
    "checkRequest", "makePptx", "makeExportFiles", "makeImporter", "makeImportFile", "makeExtract", "makeEncode", "changes",
    "toPivot", "plan", "layout", "fit", "readArchive", "readZip", "pack", "verifyNative", "PPTX_STATE",
  ]) expect(port, name).not.toHaveProperty(name);
});

it("ships no test approval or fallback reader", () => {
  expect(Object.isFrozen(registry)).toBe(true);
  const { pivot, frame } = prepared();
  expect(readVariantShapes({}, pivot, frame)).toStrictEqual({ status: "refused", diagnostics: [{
    kind: "refused", code: "codec-contract-unsupported", path: "shapes.pin", message: expect.any(String),
  }] });
  expect(port.listCodecs()).toEqual([]);
  expect(port.PPTX_THEME_PINS).toHaveLength(6);
  expect(Object.isFrozen(port.PPTX_THEME_PINS)).toBe(true);
  expect(port.exportFiles(prose)).toStrictEqual({ status: "refused", diagnostics: [{
    kind: "refused", code: "codec-contract-unsupported", path: "themePin.version", message: expect.any(String),
  }] });
});

it("audits the complete runtime graph including the real projection and digest", async () => {
  const { metafile, outputFiles } = await build({
    entryPoints: [entry], bundle: true, platform: "node", format: "esm", packages: "external",
    treeShaking: false, write: false, metafile: true,
  });
  const files = Object.keys(metafile.inputs);
  for (const file of ["to-pivot", "pptx/provider", "pptx/approved", "pptx/variant-shapes", "pptx/variant-geometry", "pptx/verify", "pptx/extract"]) {
    expect(files).toContain("src/diagram-pivot/" + file + ".ts");
  }
  expect(files.filter(f => !f.startsWith("src/diagram-pivot/")).sort()).toEqual([
    "src/comment-safe.ts", "src/json-value.ts", "src/model-schemas.ts", "src/ontology-guardian/archi-archimate.ts",
    "src/ontology-guardian/archi-profile.ts", "src/ontology-guardian/canonical-core.ts", "src/ontology-guardian/canonical.ts",
    "src/ontology-guardian/diagram-matrix-data.ts", "src/ontology-guardian/diagram-schemas.ts",
    "src/ontology-guardian/digests.ts", "src/ontology-guardian/pin-0xy.ts",
    "src/ontology-guardian/types.ts", "src/sheet-ontology/format-version.ts",
    "src/sheet-ontology/version-aliases.ts",
  ]);
  const external = Object.entries(metafile.inputs).flatMap(([file, meta]) =>
    meta.imports.filter(i => i.external && !i.path.startsWith(".")).map(i => [file, i.path]));
  expect(external).toEqual([["src/ontology-guardian/canonical.ts", "node:crypto"]]);
  expect(Object.values(metafile.outputs).flatMap(o => o.imports.map(i => i.path))).toEqual(["node:crypto"]);
  const code = outputFiles[0]!.text;
  expect(code).not.toMatch(/\b(?:fetch|require|setTimeout|setInterval|import)\s*\(|\b(?:process|globalThis)\s*\./);
  expect(code).not.toMatch(/\b(?:Math\.random|Date\.now|new Date|randomUUID|randomBytes)\b|2763f4b3d25623cf|16d5a4d0814a3403|pptx-packed-provider|pptx-port-fixture/);
});
