import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { DetectionResult } from "./types.js";
import { engramEnv } from "./env.js";
import { parseConvertedFrontmatter } from "./converted-provenance.js";
import { extractPdfTextLayer, pdfOcrSidecarStem, parsePdfOcrMode, preflightPdf, type PdfOcrMode, type PdfPreflightResult } from "./pdf-preflight.js";
import { buildPdfOcrPagesSidecar } from "./pdf-ocr-refs.js";
import { checkPdfPageRenderer, preparePdfPageImages, type PdfPageImageResult } from "./pdf-page-images.js";

const DEFAULT_OCR_MODEL = "mistral-ocr-latest";
const PDF_IMAGE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif"]);
const OCR_PAGE_SEPARATOR = "\n\n<!-- engram-ocr-page-break -->\n\n";

export interface PdfPreparationArtifact extends Partial<PdfPageImageResult> {
  sourceFile: string;
  markdownPath?: string;
  imagePaths?: string[];
  provider: "unpdf" | "pdftotext" | "mistral-ocr" | "none";
  mode: PdfOcrMode;
  status: "converted" | "cached" | "skipped" | "failed";
  reason: string;
  preflight: PdfPreflightResult;
  warning?: string;
}

export interface PdfPreparationOptions {
  outputDir?: string;
  mode?: PdfOcrMode;
  incremental?: boolean;
  apiKey?: string;
  model?: string;
  failOnExplicitOcr?: boolean;
  fullPageScreenshotVision?: boolean;
}

interface MistralOcrModule {
  convertPdf(input: string, options?: {
    apiKey?: string;
    model?: string;
    markdownPath?: string;
    imageOutputDir?: string;
    pageSeparator?: string;
    generateDocx?: boolean;
    logger?: false | { log(message: string): void; warn?(message: string): void };
  }): Promise<{ markdown: string; markdownPath?: string; images?: unknown[]; ocrResponse?: unknown }>;
}

let mistralOcrModulePromise: Promise<MistralOcrModule> | null = null;

function cloneDetection(detection: DetectionResult): DetectionResult {
  return JSON.parse(JSON.stringify(detection)) as DetectionResult;
}

function countWords(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

function prepMetadataPath(markdownPath: string): string {
  return markdownPath.replace(/\.md$/i, ".prep.json");
}

function ocrPagesSidecarPath(markdownPath: string): string {
  return markdownPath.replace(/\.md$/i, ".ocr.json");
}

function listImageArtifacts(imageOutputDir: string): string[] {
  if (!existsSync(imageOutputDir)) return [];
  return readdirSync(imageOutputDir)
    .map((entry) => join(imageOutputDir, entry))
    .filter((entryPath) => {
      try {
        const extension = entryPath.slice(entryPath.lastIndexOf(".")).toLowerCase();
        return PDF_IMAGE_EXTENSIONS.has(extension) && statSync(entryPath).isFile();
      } catch {
        return false;
      }
    })
    .sort();
}

function markPages(pages: string[], pageNumbers?: number[]): string {
  return pages.map((text, index) =>
    `<!-- engram-page: ${pageNumbers?.[index] ?? index + 1} -->\n${text.trim()}`).join("\n\n");
}

function textMarkdown(sourceFile: string, text: string, provider: PdfPreparationArtifact["provider"]): string {
  return [
    "---",
    "engram_source_file: " + JSON.stringify(sourceFile),
    "engram_conversion: " + provider,
    "---",
    "",
    text.trim(),
    "",
  ].join("\n");
}

async function loadMistralOcrModule(): Promise<MistralOcrModule> {
  if (!mistralOcrModulePromise) {
    mistralOcrModulePromise = import("mistral-ocr")
      .then((imported) => {
        const convertPdf = Reflect.get(imported, "convertPdf");
        if (typeof convertPdf !== "function") {
          throw new Error("mistral-ocr did not expose convertPdf");
        }
        return { convertPdf } as MistralOcrModule;
      })
      .catch((error) => {
        mistralOcrModulePromise = null;
        const detail = error instanceof Error ? error.message : String(error);
        throw new Error(
          "PDF OCR requires the bundled dependency mistral-ocr, but it could not be loaded. " +
          "Reinstall it globally with `npm install -g @sentropic/engram`, then retry. " + detail,
        );
      });
  }
  return mistralOcrModulePromise;
}

function writeMetadata(path: string, artifact: PdfPreparationArtifact): void {
  writeFileSync(path, JSON.stringify({
    source_file: artifact.sourceFile,
    markdown_path: artifact.markdownPath,
    image_paths: artifact.imagePaths,
    provider: artifact.provider,
    mode: artifact.mode,
    status: artifact.status,
    reason: artifact.reason,
    preflight: artifact.preflight,
  }, null, 2), "utf-8");
}

function shouldFail(mode: PdfOcrMode, options: PdfPreparationOptions): boolean {
  return mode === "always" || options.failOnExplicitOcr === true;
}

async function preparePdf(
  filePath: string,
  outputDir: string,
  buffer: Buffer,
  options: PdfPreparationOptions,
): Promise<PdfPreparationArtifact> {
  const mode = options.mode ?? parsePdfOcrMode();
  const identity = await preflightPdf(filePath, "off", {}, buffer);
  const stem = pdfOcrSidecarStem(filePath, identity.sha256);
  const markdownPath = join(outputDir, stem + ".md");
  const imageOutputDir = join(outputDir, stem + "_images");
  const prepPath = prepMetadataPath(markdownPath);

  if (existsSync(markdownPath)) {
    const markdown = readFileSync(markdownPath, "utf8");
    const conversion = parseConvertedFrontmatter(markdown).conversion;
    // The existing sidecar is authoritative even when today's OCR mode changed.
    let preflight = identity;
    try {
      const previous = JSON.parse(readFileSync(prepPath, "utf8")).preflight as PdfPreflightResult | undefined;
      if (previous?.sha256 === identity.sha256) preflight = { ...previous, filePath: identity.filePath };
    } catch {
      // The markdown may have been copied without its preparation record.
    }
    const artifact: PdfPreparationArtifact = {
      sourceFile: resolve(filePath),
      markdownPath,
      imagePaths: listImageArtifacts(imageOutputDir),
      provider: conversion === "pdftotext" || conversion === "mistral-ocr" ? conversion : "unpdf",
      mode,
      status: "cached",
      reason: "sidecar_exists",
      preflight,
      ...(!/^<!-- engram-page: \d+ -->$/m.test(markdown) ? {
        warning: "Cached text has no page markers. Cite a section when available.",
      } : {}),
    };
    writeMetadata(prepPath, artifact);
    return artifact;
  }

  const preflight = mode === "off" ? identity : await preflightPdf(filePath, mode, {}, buffer);
  if (!preflight.shouldOcr) {
    if (preflight.reason === "text_extractable") {
      const preferredTextProvider = preflight.textLayerProvider === "none" ? undefined : preflight.textLayerProvider;
      const textLayer = await extractPdfTextLayer(filePath, buffer, preferredTextProvider);
      const text = textLayer.text;
      if (countWords(text) > 0 && textLayer.provider !== "none") {
        writeFileSync(markdownPath, textMarkdown(resolve(filePath),
          textLayer.pages ? markPages(textLayer.pages) : text, textLayer.provider), "utf-8");
        const artifact: PdfPreparationArtifact = {
          sourceFile: resolve(filePath),
          markdownPath,
          provider: textLayer.provider,
          mode,
          status: "converted",
          reason: preflight.reason,
          preflight,
        };
        writeMetadata(prepPath, artifact);
        return artifact;
      }
    }

    return {
      sourceFile: resolve(filePath),
      provider: "none",
      mode,
      status: "skipped",
      reason: preflight.reason,
      preflight,
    };
  }

  const apiKey = options.apiKey ?? process.env.MISTRAL_API_KEY;
  if (!apiKey) {
    const artifact: PdfPreparationArtifact = {
      sourceFile: resolve(filePath),
      provider: "mistral-ocr",
      mode,
      status: "skipped",
      reason: "missing_mistral_api_key",
      preflight,
    };
    if (shouldFail(mode, options)) {
      throw new Error("MISTRAL_API_KEY is required for PDF OCR with mistral-ocr.");
    }
    return artifact;
  }

  try {
    const mistralOcr = await loadMistralOcrModule();
    const ocrModel = options.model ?? engramEnv("ENGRAM_PDF_OCR_MODEL") ?? DEFAULT_OCR_MODEL;
    const conversion = await mistralOcr.convertPdf(resolve(filePath), {
      apiKey,
      model: ocrModel,
      markdownPath,
      imageOutputDir,
      pageSeparator: OCR_PAGE_SEPARATOR,
      generateDocx: false,
      logger: false,
    });
    // Preserve OCR text geometry alongside the marked markdown when available.
    const ocrPagesSidecar = buildPdfOcrPagesSidecar({
      ocrResponse: conversion.ocrResponse,
      source_file: resolve(filePath),
      sha256: preflight.sha256,
      model: ocrModel,
    });
    if (ocrPagesSidecar) {
      writeFileSync(ocrPagesSidecarPath(markdownPath), JSON.stringify(ocrPagesSidecar, null, 2), "utf-8");
    }
    const pages = conversion.markdown.split(OCR_PAGE_SEPARATOR);
    const pageNumbers = ocrPagesSidecar?.pages.map(({ page }) => page);
    const markdown = markPages(pages, pageNumbers?.length === pages.length ? pageNumbers : undefined);
    writeFileSync(markdownPath, textMarkdown(resolve(filePath), markdown, "mistral-ocr"), "utf8");
    const artifact: PdfPreparationArtifact = {
      sourceFile: resolve(filePath),
      markdownPath,
      imagePaths: listImageArtifacts(imageOutputDir),
      provider: "mistral-ocr",
      mode,
      status: "converted",
      reason: preflight.reason,
      preflight,
    };
    writeMetadata(prepPath, artifact);
    return artifact;
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    if (shouldFail(mode, options)) {
      throw error;
    }
    return {
      sourceFile: resolve(filePath),
      provider: "mistral-ocr",
      mode,
      status: "failed",
      reason: detail,
      preflight,
    };
  }
}

function dedupe(values: string[]): string[] {
  return [...new Set(values)];
}

export async function augmentDetectionWithPdfPreflight(
  detection: DetectionResult,
  options: PdfPreparationOptions = {},
): Promise<{ detection: DetectionResult; pdfArtifacts: PdfPreparationArtifact[] }> {
  const nextDetection = cloneDetection(detection);
  const source = options.incremental && nextDetection.new_files ? nextDetection.new_files : nextDetection.files;
  const paperFiles = [...(source.paper ?? [])];
  if (paperFiles.length === 0) {
    return { detection: nextDetection, pdfArtifacts: [] };
  }
  if (options.fullPageScreenshotVision) checkPdfPageRenderer();

  const outputDir = resolve(options.outputDir ?? join(".engram", "converted", "pdf"));
  mkdirSync(outputDir, { recursive: true });

  const pdfArtifacts: PdfPreparationArtifact[] = [];
  const convertedSources = new Set<string>();
  const markdownPaths: string[] = [];
  const imagePaths: string[] = [];

  for (const paperFile of paperFiles) {
    const buffer = readFileSync(paperFile);
    const artifact = await preparePdf(paperFile, outputDir, buffer, options);
    if (options.fullPageScreenshotVision) {
      const stem = pdfOcrSidecarStem(paperFile, artifact.preflight.sha256);
      const sourceKey = createHash("sha256").update(artifact.sourceFile).digest("hex").slice(0, 12);
      const pages = await preparePdfPageImages(artifact.sourceFile, buffer,
        join(outputDir, "full-page-screenshots", `${stem}_${sourceKey}`), !artifact.markdownPath);
      Object.assign(artifact, pages);
      imagePaths.push(...pages.pageImages.map(({ path }) => path));
    }
    pdfArtifacts.push(artifact);
    if (artifact.warning) console.log(`  warning: ${paperFile}: ${artifact.warning}`);
    if (artifact.markdownPath && (artifact.status === "converted" || artifact.status === "cached")) {
      convertedSources.add(resolve(paperFile));
      markdownPaths.push(artifact.markdownPath);
      if (!options.fullPageScreenshotVision) imagePaths.push(...(artifact.imagePaths ?? []));
    } else if (artifact.status === "failed") {
      console.log("  warning: PDF OCR failed for " + paperFile + ": " + artifact.reason);
    } else if (artifact.status === "skipped" && artifact.reason === "missing_mistral_api_key") {
      console.log("  warning: PDF OCR skipped for " + paperFile + ": MISTRAL_API_KEY is not set");
    }
  }

  source.paper = options.fullPageScreenshotVision
    ? [] : paperFiles.filter((paperFile) => !convertedSources.has(resolve(paperFile)));
  source.document = dedupe([...(source.document ?? []), ...markdownPaths]);
  source.image = dedupe([...(source.image ?? []), ...imagePaths]);

  return { detection: nextDetection, pdfArtifacts };
}
