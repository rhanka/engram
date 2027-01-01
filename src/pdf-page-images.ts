import * as childProcess from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readPdfPageCount } from "./pdf-preflight.js";

export interface PdfPageImage {
  path: string;
  page: number;
}

export interface PdfPageImageResult {
  pageImages: PdfPageImage[];
  pagesWithoutImages: Array<{ page?: number; reason: string }>;
}

type PdfPagePlan = { page: number; reason?: string };

export function checkPdfPageRenderer(): void {
  const result = childProcess.spawnSync("pdftoppm", ["-v"], { encoding: "utf8" });
  if (result.error || result.status !== 0) {
    throw new Error("PDF page images require pdftoppm (Poppler). Install it or disable full_page_screenshot_vision.");
  }
}

async function* inspectPdfPages(sourceFile: string, buffer: Buffer, unconverted: boolean): AsyncGenerator<PdfPagePlan> {
  const pageCount = unconverted ? readPdfPageCount(sourceFile) : undefined;
  if (pageCount !== undefined) {
    for (let page = 1; page <= pageCount; page++) yield { page };
    return;
  }

  const { getDocumentProxy, getResolvedPDFJS } = await import("unpdf");
  const pdf = await getDocumentProxy(new Uint8Array(buffer));
  try {
    const { OPS } = await getResolvedPDFJS();
    const vectorPaint = new Set([
      OPS.stroke, OPS.closeStroke, OPS.fill, OPS.eoFill, OPS.fillStroke,
      OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke, OPS.shadingFill,
    ]);
    const imagePaint = new Set([
      OPS.paintImageXObject, OPS.paintImageXObjectRepeat, OPS.paintInlineImageXObject,
      OPS.paintInlineImageXObjectGroup, OPS.paintImageMaskXObject, OPS.paintImageMaskXObjectGroup,
      OPS.paintImageMaskXObjectRepeat, OPS.paintSolidColorImageMask,
    ]);
    for (let page = 1; page <= pdf.numPages; page++) {
      if (unconverted) {
        yield { page };
        continue;
      }
      try {
        const operators = await (await pdf.getPage(page)).getOperatorList();
        const hasDrawing = operators.fnArray.some((op, index) => {
          if (imagePaint.has(op) || vectorPaint.has(op)) return true;
          // Current PDF.js folds path painting into constructPath. Clipping alone does not paint.
          const paint = operators.argsArray[index]?.[0];
          return op === OPS.constructPath && typeof paint === "number" && vectorPaint.has(paint);
        });
        yield { page, reason: hasDrawing ? undefined : "text only or blank" };
      } catch {
        yield { page, reason: "could not inspect drawing operators" };
      }
    }
  } finally {
    await pdf.destroy();
  }
}

function renderPage(sourceFile: string, directory: string, page: number): PdfPageImage | string {
  const stem = join(directory, `page-${page}`);
  const path = stem + ".png";
  if (!existsSync(path)) {
    const scratch = mkdtempSync(join(directory, ".render-"));
    try {
      const output = join(scratch, "page");
      const result = childProcess.spawnSync("pdftoppm", [
        "-f", String(page), "-l", String(page), "-scale-to", "1800", "-singlefile", "-png", sourceFile, output,
      ], { encoding: "utf8" });
      if ((result.error as NodeJS.ErrnoException | undefined)?.code === "ENOENT") {
        throw new Error("pdftoppm is no longer available");
      }
      if (result.status !== 0 || !existsSync(output + ".png")) {
        return result.error?.message || result.stderr?.trim() || "pdftoppm did not produce an image";
      }
      renameSync(output + ".png", path);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  }
  writeFileSync(stem + ".prep.json", JSON.stringify({ source_file: sourceFile, page, provider: "pdftoppm" }), "utf8");
  return { path, page };
}

export async function preparePdfPageImages(
  sourceFile: string, buffer: Buffer, directory: string, unconverted: boolean,
): Promise<PdfPageImageResult> {
  const result: PdfPageImageResult = { pageImages: [], pagesWithoutImages: [] };
  const pages: PdfPagePlan[] = [];
  try {
    for await (const page of inspectPdfPages(sourceFile, buffer, unconverted)) pages.push(page);
  } catch {
    const pageCount = readPdfPageCount(sourceFile);
    if (pageCount === undefined) {
      result.pagesWithoutImages.push({ reason: "could not determine PDF page count" });
      return result;
    }
    pages.length = 0;
    for (let page = 1; page <= pageCount; page++) {
      pages.push({ page, reason: unconverted ? undefined : "could not inspect drawing operators" });
    }
  }
  for (const { page, reason } of pages) {
    if (reason) {
      result.pagesWithoutImages.push({ page, reason });
      continue;
    }
    mkdirSync(directory, { recursive: true });
    const image = renderPage(sourceFile, directory, page);
    if (typeof image === "string") result.pagesWithoutImages.push({ page, reason: image });
    else result.pageImages.push(image);
  }
  return result;
}
