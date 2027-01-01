import * as childProcess from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { deflateSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { checkSemanticCache, saveSemanticCache } from "../src/cache.js";
import { runConfiguredDataprep } from "../src/configured-dataprep.js";
import { buildImageDataprepManifest } from "../src/image-dataprep.js";
import { augmentDetectionWithPdfPreflight } from "../src/pdf-ocr.js";
import { buildProfileChunkPrompt, buildProfileExtractionPrompt } from "../src/profile-prompts.js";
import { validateProfileExtraction } from "../src/profile-validate.js";
import { mergeSemanticArtifacts } from "../src/skill-runtime.js";
import type { DetectionResult, Extraction } from "../src/types.js";

const { convertPdf, rejectUnpdf, renderPdfPage, readPdfText } = vi.hoisted(() => ({
  convertPdf: vi.fn(), rejectUnpdf: vi.fn(), renderPdfPage: vi.fn(), readPdfText: vi.fn(),
}));
vi.mock("mistral-ocr", () => ({ convertPdf }));
vi.mock("node:child_process", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:child_process")>();
  return {
    ...actual,
    spawnSync: (command: string, args: string[], options: childProcess.SpawnSyncOptions) =>
      (command === "pdftoppm" && renderPdfPage(args)) ||
      (command === "pdftotext" && readPdfText(args)) || actual.spawnSync(command, args, options),
  };
});
vi.mock("unpdf", async (importOriginal) => {
  const actual = await importOriginal<typeof import("unpdf")>();
  return {
    ...actual,
    getDocumentProxy: (...args: Parameters<typeof actual.getDocumentProxy>) =>
      rejectUnpdf() ? Promise.reject(new Error("unpdf unavailable")) : actual.getDocumentProxy(...args),
  };
});

const fixture = resolve("tests/fixtures/description-demo");
const firstPageText = "The bakery starts the counter process when a customer requests bread.";
const statement = "In the Counter lane, Take the Order used Order Desk to write the Order Form.";
const popplerAvailable = childProcess.spawnSync("pdftoppm", ["-v"]).status === 0;
const pngSignature = Buffer.from("89504e470d0a1a0a", "hex");

function fakeRenderer(args: string[]) {
  if (args.includes("-png")) writeFileSync(`${args.at(-1)}.png`, pngSignature);
  return { status: 0 };
}

function twoPagePdf(drawing: "vector" | "raster" = "vector"): Buffer {
  const text = (line: string) => Array.from({ length: 7 }, (_, i) =>
    `BT /F1 11 Tf 24 ${400 - i * 16} Td (${line}) Tj ET`).join("\n");
  const graphics = drawing === "vector"
    ? "24 194 112 36 re S 182 194 112 36 re S 136 212 m 182 212 l S 174 208 m 182 212 l 174 216 l S"
    : "q 56 0 0 56 24 194 cm BI /W 1 /H 1 /CS /RGB /BPC 8 ID abc EI Q";
  const stream = (value: string) => {
    const zip = deflateSync(value);
    return Buffer.concat([Buffer.from(`<< /Length ${zip.length} /Filter /FlateDecode >>\nstream\n`),
      zip, Buffer.from("\nendstream")]);
  };
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 /MediaBox [0 0 480 480] /Resources << /Font << /F1 5 0 R >> >> >>",
    "<< /Type /Page /Parent 2 0 R /Contents 6 0 R >>",
    "<< /Type /Page /Parent 2 0 R /Contents 7 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    stream(text(firstPageText)),
    stream(text(statement) + "\n" + graphics),
  ];
  const parts = [Buffer.from("%PDF-1.4\n")];
  const offsets = objects.map((object, i) => {
    const offset = parts.reduce((length, part) => length + part.length, 0);
    parts.push(Buffer.from(`${i + 1} 0 obj\n`), Buffer.from(object), Buffer.from("\nendobj\n"));
    return String(offset).padStart(10, "0") + " 00000 n \n";
  });
  const xref = parts.reduce((length, part) => length + part.length, 0);
  return Buffer.concat([...parts, Buffer.from(
    `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.join("")}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`,
  )]);
}

describe("description profile PDF pages", () => {
  let scratch: string;
  let root: string;
  let pdf: string;
  let config: string;

  beforeEach(() => {
    scratch = mkdtempSync(resolve(".tmp/description-pages-"));
    root = join(scratch, "ordering");
    cpSync(join(fixture, "ordering"), root, { recursive: true });
    cpSync(join(fixture, "references"), join(scratch, "references"), { recursive: true });
    pdf = join(root, "documents", "ordering.pdf");
    writeFileSync(pdf, twoPagePdf());
    config = readFileSync(join(root, "engram.yaml"), "utf8");
    vi.stubEnv("MISTRAL_API_KEY", "");
    convertPdf.mockReset();
    rejectUnpdf.mockReturnValue(false);
    renderPdfPage.mockImplementation(fakeRenderer);
    readPdfText.mockReturnValue({ status: 0, stdout: `${(firstPageText + "\n").repeat(7)}\f${(statement + "\n").repeat(7)}\f` });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    rmSync(scratch, { recursive: true, force: true });
  });

  function prepare() {
    return runConfiguredDataprep(root, { scope: "all" });
  }

  function step(source_file: string, page?: number) {
    const fixtureExtraction = JSON.parse(readFileSync(join(root, "extraction.json"), "utf8")) as Extraction;
    const task = fixtureExtraction.nodes.find(({ id }) => id === "ordering_take_order")!;
    return {
      ...task, source_file, citations: [{ source_file, ...(page === undefined ? {} : { page }) }],
    };
  }

  it.each(["unpdf", "pdftotext", "mistral-ocr"] as const)("anchors the bakery step on page 2 with %s", async (provider) => {
    rejectUnpdf.mockReturnValue(provider === "pdftotext");
    if (provider === "mistral-ocr") {
      convertPdf.mockImplementation(async (_input, { pageSeparator }) => {
        const pages = [{ index: 0, markdown: "The bakery takes an order." }, { index: 1, markdown: statement }];
        return { markdown: pages.map(({ markdown }) => markdown).join(pageSeparator ?? "\n\n---\n\n"), ocrResponse: { pages } };
      });
    }
    const result = await augmentDetectionWithPdfPreflight({
      files: { paper: [pdf] }, skipped_sensitive: [], total_files: 1, total_words: 0,
      needs_graph: false, warning: null,
    } satisfies DetectionResult, {
      mode: provider === "mistral-ocr" ? "always" : "dry-run",
      apiKey: "mocked",
      outputDir: join(scratch, "converted"),
    });
    const artifact = result.pdfArtifacts[0]!;
    expect(artifact.provider).toBe(provider);
    const markdown = readFileSync(artifact.markdownPath!, "utf8");
    expect(markdown).toMatch(/<!-- engram-page: 1 -->[\s\S]*<!-- engram-page: 2 -->/);
    expect(markdown.split("<!-- engram-page: 2 -->")[0]).not.toContain(statement);
    expect(markdown.split("<!-- engram-page: 2 -->")[1]).toContain(statement);

    const state = await prepare();
    const prompt = buildProfileChunkPrompt(state, { filePath: artifact.markdownPath!, fileType: "document", text: markdown });
    expect(prompt).toContain("cite the numbered page");
    const extraction = { nodes: [step(artifact.markdownPath!, 2)], edges: [] };
    expect(validateProfileExtraction(extraction, state)).toMatchObject({ valid: true, issues: [] });
  });

  it("reuses old markdown and warns when the original PDF has no page citation", async () => {
    const first = await prepare();
    const markdownPath = first.semanticPreparation.pdfArtifacts[0]!.markdownPath!;
    const legacy = readFileSync(markdownPath, "utf8").replace(/^<!-- engram-page: \d+ -->\n/gm, "");
    writeFileSync(markdownPath, legacy);
    const second = await prepare();
    expect(second.semanticPreparation.pdfArtifacts[0]).toMatchObject({ status: "cached", markdownPath });
    expect(readFileSync(markdownPath, "utf8")).toBe(legacy);
    expect(readFileSync(second.paths.profile.dataprepReport, "utf8")).toMatch(/ordering\.pdf.*page markers/i);
    expect(validateProfileExtraction({ nodes: [step(markdownPath)], edges: [] }, second)).toMatchObject({
      valid: true,
      issues: [expect.objectContaining({ severity: "warning", code: "missing_citation_page" })],
    });
  });

  it.each(["vector", "raster"] as const)("queues only the %s drawing page of a converted PDF", async (drawing) => {
    writeFileSync(pdf, twoPagePdf(drawing));
    const state = await prepare();
    const artifact = state.semanticPreparation.pdfArtifacts[0]!;
    const [image] = state.semanticDetection.files.image!;
    expect(state.semanticDetection.files.image).toEqual([expect.stringMatching(/page-2\.png$/)]);
    const manifest = buildImageDataprepManifest({
      root, mode: "assistant", detection: state.semanticDetection, pdfArtifacts: [artifact], includeFullPageScreenshots: true,
    });
    expect(manifest.artifacts).toEqual([expect.objectContaining({
      source_kind: "pdf_page", source_file: pdf, source_page: 2, path: image,
    })]);
    expect(readFileSync(state.paths.profile.dataprepReport, "utf8")).toMatch(/ordering\.pdf.*page 1.*text only/i);
  });

  it.skipIf(!popplerAvailable).each(["vector", "raster"] as const)(
    "renders a real PNG for the %s drawing page (requires pdftoppm from Poppler)", async (drawing) => {
      renderPdfPage.mockReset();
      writeFileSync(pdf, twoPagePdf(drawing));
      const state = await prepare();
      expect(state.semanticDetection.files.image).toEqual([expect.stringMatching(/page-2\.png$/)]);
      const image = readFileSync(state.semanticDetection.files.image![0]!);
      expect(image.subarray(0, pngSignature.length)).toEqual(pngSignature);
      expect(image.length).toBeGreaterThan(pngSignature.length);
    },
  );

  it("uses all pages of an unconverted PDF without queuing the raw PDF", async () => {
    writeFileSync(join(root, "engram.yaml"), config.replace("dry-run", "off"));
    const state = await prepare();
    expect(state.semanticDetection.files.paper).toEqual([]);
    expect(state.semanticDetection.files.image).toEqual([
      expect.stringMatching(/page-1\.png$/), expect.stringMatching(/page-2\.png$/),
    ]);
  });

  it("provides registry IDs for image and chunk-less prompts with more than three records", async () => {
    const registry = join(scratch, "references", "applications.csv");
    writeFileSync(registry, readFileSync(registry, "utf8") +
      "APP-02,Stock Board,inventory,applications\nAPP-03,Baking Planner,oven planner,applications\nAPP-04,Recipe Book,recipe catalogue,applications\n");
    const state = await prepare();
    expect(state.registries.applications.length).toBeGreaterThan(3);
    const image = state.semanticDetection.files.image![0]!;
    for (const prompt of [
      buildProfileChunkPrompt(state, { filePath: image, fileType: "image" }),
      buildProfileExtractionPrompt(state),
    ]) {
      expect(prompt).toContain("APP-04: Recipe Book aliases=recipe catalogue node_id=registry_applications_APP_04");
    }
  });

  it("resolves project-relative PDF artifacts for prompting and citation validation", async () => {
    const state = await prepare();
    const markdown = relative(root, state.semanticPreparation.pdfArtifacts[0]!.markdownPath!);
    const image = relative(root, state.semanticDetection.files.image![0]!);
    expect(buildProfileChunkPrompt(state, { filePath: image, fileType: "image" }))
      .toContain('PDF node ID prefix: "ordering_"');
    expect(validateProfileExtraction({ nodes: [step(markdown)], edges: [] }, state).issues)
      .toEqual(expect.arrayContaining([expect.objectContaining({ severity: "warning", code: "missing_citation_page" })]));
    expect(validateProfileExtraction({ nodes: [step(image, 1)], edges: [] }, state).issues)
      .toEqual(expect.arrayContaining([expect.objectContaining({ severity: "error", code: "invalid_citation_page" })]));
  });

  it("stops dataprep when pdftoppm is missing", async () => {
    renderPdfPage.mockReturnValue({ status: null, error: Object.assign(new Error("missing renderer"), { code: "ENOENT" }) });
    await expect(prepare()).rejects.toThrow(/PDF page images require pdftoppm \(Poppler\)/);
  });

  it("reports a page whose renderer failed and keeps the pages that succeeded", async () => {
    writeFileSync(join(root, "engram.yaml"), config.replace("dry-run", "off"));
    renderPdfPage.mockImplementation((args: string[]) =>
      args[args.indexOf("-f") + 1] === "2" ? { status: 1, stderr: "broken page" } : fakeRenderer(args));
    const state = await prepare();
    expect(state.semanticDetection.files.image).toEqual([expect.stringMatching(/page-1\.png$/)]);
    expect(readFileSync(state.paths.profile.dataprepReport, "utf8")).toMatch(/ordering\.pdf.*page 2.*broken page/i);
  });

  it("adds only uncached images when enabled later and merges text and drawing citations", async () => {
    writeFileSync(join(root, "engram.yaml"), config.replace("vision: true", "vision: false"));
    const first = await prepare();
    expect(first.semanticDetection.files.image).toEqual([]);
    const markdown = first.semanticPreparation.pdfArtifacts[0]!.markdownPath!;
    const text = readFileSync(markdown, "utf8");
    const textNode = step(markdown, 2);
    expect(saveSemanticCache([textNode], [], null, root)).toBe(1);

    writeFileSync(join(root, "engram.yaml"), config);
    const second = await prepare();
    const [image] = second.semanticDetection.files.image!;
    expect(image).toMatch(/page-2\.png$/);
    expect(second.profile.profile_hash).toBe(first.profile.profile_hash);
    expect(second.semanticPreparation.pdfArtifacts[0]).toMatchObject({ status: "cached", markdownPath: markdown });
    expect(readFileSync(markdown, "utf8")).toBe(text);
    expect(convertPdf).not.toHaveBeenCalled();

    const [cached, , , uncached] = checkSemanticCache([markdown, image!], root);
    expect(uncached).toEqual([image]);
    const drawingNode = step(image!, 2);
    for (const prompt of [
      buildProfileChunkPrompt(second, { filePath: markdown, fileType: "document", text }),
      buildProfileChunkPrompt(second, { filePath: image!, fileType: "image" }),
    ]) {
      expect(prompt).toContain('PDF node ID prefix: "ordering_"');
    }
    expect(validateProfileExtraction({ nodes: [drawingNode], edges: [] }, second)).toMatchObject({ valid: true, issues: [] });
    const merged = mergeSemanticArtifacts({ nodes: cached as Extraction["nodes"] }, { nodes: [drawingNode] });
    expect(merged.nodes).toHaveLength(1);
    expect(merged.nodes[0]?.id).toBe("ordering_take_order");
    expect(merged.nodes[0]?.citations).toHaveLength(2);
    expect(merged.nodes[0]?.citations).toEqual(expect.arrayContaining([
      textNode.citations[0], drawingNode.citations[0],
    ]));
  });
});
