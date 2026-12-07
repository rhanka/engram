import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, it } from "vitest";
import { convertedProvenance, createCitationResolver, dedupeCitations, directCaptureProvenance, readFrozenSnapshot } from "../src/citation-validator/resolve.js";
import { extractionCitationKey } from "../src/citations.js";
import type { ConvertedOrigin } from "../src/converted-provenance.js";

const PAGE = `<html><head><script type="application/ld+json">{"streetAddress": "77  Rue   Cachée"}</script></head><body><p>Correspondence: 100 Rue Synthétique, Ville-Exemple, QC H0H 0H0</p><p>R&amp;D&nbsp;Lab\nfloor 3</p></body></html>`;
const sha = (b: string): string => createHash("sha256").update(b).digest("hex"), SHA = sha(PAGE), BAD = sha("other bytes"), GONE = sha("absent capture");
const dir = mkdtempSync(join(tmpdir(), "cv-resolve-")), snap = (h: string, body: string) => writeFileSync(join(dir, "snapshots", `${h}.html`), body);
mkdirSync(join(dir, "snapshots")); snap(SHA, PAGE); snap(BAD, "tampered");
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const resolve = createCitationResolver(dir), thrown = (f: () => unknown): unknown => { try { f(); } catch (e) { return e; } return undefined; };

it("fails closed with an exit-2 error on a digest mismatch and reads direct captures from snapshots/<sha256>.html", () => {
  for (const f of [() => readFrozenSnapshot(dir, BAD), () => resolve({ sha256: BAD, quote: "tampered" }), () => readFrozenSnapshot(dir, "../escape")]) expect(thrown(f)).toMatchObject({ name: "SnapshotIntegrityError", exitCode: 2 });
  expect(Buffer.from(readFrozenSnapshot(dir, SHA)!).toString("utf8")).toBe(PAGE);
  expect(directCaptureProvenance(SHA)).toEqual({ sourceFile: `snapshots/${SHA}.html`, docSha: SHA });
});
it("grounds a literal plainText substring as exact with textSpan, ~24-char prefix/suffix and a frozen-capture ontologyCitation", () => {
  expect(resolve({ sha256: SHA, quote: "100 Rue Synthétique", confidence: "EXTRACTED" })).toMatchObject({ sourceId: SHA, sourceSha256: SHA, quote: "100 Rue Synthétique", groundingStatus: "exact", confidence: "EXTRACTED",
    locators: { prefix: "Correspondence: ", suffix: ", Ville-Exemple, QC H0H ", textSpan: [16, 35] },
    ontologyCitation: { source_file: `snapshots/${SHA}.html`, docSha: SHA, modality: "html", quote: "100 Rue Synthétique", quoteSpan: [16, 35], confidence: "EXTRACTED" } });
});
it("grounds &amp;, &nbsp; and newline claims as normalized with a span mapped back to plainText", () => {
  for (const [quote, end] of [["R&amp;D Lab", 70], ["R&D Lab", 70], ["R&D Lab\nfloor  3", 78]] as const)
    expect(resolve({ sha256: SHA, quote })).toMatchObject({ sourceId: SHA, groundingStatus: "normalized", locators: { prefix: "lle-Exemple, QC H0H 0H0 ", textSpan: [63, end] }, ontologyCitation: { quote, quoteSpan: [63, end] } });
});
it("grounds a JSON-LD-only claim (exact then whitespace-normalized) as jsonld with a block locator and no plainText span", () => {
  for (const quote of ["77  Rue   Cachée", "77 Rue Cachée"]) {
    const r = resolve({ sha256: SHA, quote });
    expect(r).toMatchObject({ sourceId: SHA, groundingStatus: "jsonld", locators: { jsonLd: { blockIndex: 0, start: 19, end: 35 } }, ontologyCitation: { source_file: `snapshots/${SHA}.html`, quote } });
    expect([r.locators.textSpan, r.ontologyCitation?.quoteSpan]).toEqual([undefined, undefined]);
  }
});
it("grounds …/[…]/[...] elided quotes as elided on the first segment once every segment matches, else unverified", () => {
  for (const [quote, locators] of [["Correspondence: … Ville-Exemple", { suffix: " 100 Rue Synthétique, Vi", textSpan: [0, 15] }], ["100 Rue Synthétique […] QC H0H 0H0", { prefix: "Correspondence: ", textSpan: [16, 35] }], ["100   Rue [...] R&amp;D", { textSpan: [16, 23] }]] as const) {
    const r = resolve({ sha256: SHA, quote });
    expect(r).toMatchObject({ sourceId: SHA, groundingStatus: "elided", locators, ontologyCitation: { quote } });
    expect(r.ontologyCitation?.quoteSpan).toBeUndefined();
  }
  expect(resolve({ sha256: SHA, quote: "Correspondence: … Ville-Absente" }).groundingStatus).toBe("unverified");
});
it("keeps absent quotes unverified, a missing file missing-snapshot with its raw quote, and every null source without an ontologyCitation", () => {
  const none = { sourceId: null, sourceSha256: null, locators: {}, ontologyCitation: null };
  expect(resolve({ sha256: SHA, quote: "Rue Absente" })).toMatchObject({ ...none, quote: "Rue Absente", groundingStatus: "unverified" });
  expect(resolve({ sha256: GONE, quote: "100 Rue Synthétique" })).toMatchObject({ ...none, quote: "100 Rue Synthétique", groundingStatus: "missing-snapshot" });
  for (const input of [{ sha256: null, quote: "100 Rue Synthétique" }, { sha256: SHA, quote: null }]) expect(resolve(input)).toMatchObject({ ...none, quote: input.quote, groundingStatus: "unverified" });
});
it("collapses annotators citing the same (docSha, quoteSpan|excerpt) through the EN-L2 extractionCitationKey, keeping the first record", () => {
  const records = ["100 Rue Synthétique", "100  Rue\nSynthétique", "Rue Absente", " Rue Absente "].map((quote) => resolve({ sha256: SHA, quote }));
  expect(records.map((r) => r.citationId)).toEqual([0, 0, 1, 1].map((i) => extractionCitationKey(i === 0 ? { source_file: "", docSha: SHA, quoteSpan: [16, 35] } : { source_file: "", docSha: SHA, quote: "Rue Absente" })));
  expect(dedupeCitations(records)).toEqual([records[0], records[2]]);
});
const XAY = "<html><body><p>x alpha y</p></body></html>", JLD = `<html><head><script type="application/ld+json">{"name": "Atelier A&amp;B", "brand": "C&D"}</script></head><body><p>Suite ... fin</p></body></html>`;
snap(sha(XAY), XAY); snap(sha(JLD), JLD);
it("R2-09: rejects non-string, uppercase, wrong-length and traversal refs with exit 2 before any path construction or reader call", () => {
  const paths: string[] = [], readSnapshot = (path: string): Uint8Array => { paths.push(path); return readFileSync(path); }, cv = createCitationResolver(dir, { readSnapshot });
  for (const ref of [["a".repeat(64)], { toString: () => "a".repeat(64) }, Symbol("a"), "A".repeat(64), "a".repeat(63), "a".repeat(65), `../${"a".repeat(61)}`, "../escape"] as unknown[])
    for (const f of [() => readFrozenSnapshot(dir, ref as never, readSnapshot), () => cv({ sha256: ref as never, quote: "100 Rue Synthétique" })]) {
      const e = thrown(f);
      expect(e).toMatchObject({ name: "SnapshotIntegrityError", exitCode: 2 });
      expect((e as Error).message).not.toMatch(/aaaa|AAAA|escape/);
    }
  expect(paths).toEqual([]);
  for (const quote of ["100 Rue Synthétique", "Ville-Exemple"]) expect(cv({ sha256: SHA, quote }).groundingStatus).toBe("exact");
  expect(paths).toEqual([join(dir, "snapshots", `${SHA}.html`)]);
});
it("maps a ConvertedOrigin onto bundle-relative provenance, omitting an original outside every bundle root", () => {
  const origin = (original: string): ConvertedOrigin => ({ original, conversion: "pdf-ocr", via: "prep-json" }), md = "converted/pdf/paper.md";
  expect(convertedProvenance(md, origin(join(dir, "corpus", "paper.pdf")), [dir])).toStrictEqual({ sourceFile: md, originalRef: "corpus/paper.pdf", convertedVia: "pdf-ocr" });
  for (const original of [join(dir, "..", "host-only", "paper.pdf"), dir]) expect(convertedProvenance(md, origin(original), [dir])).toStrictEqual({ sourceFile: md, convertedVia: "pdf-ocr" });
  expect(convertedProvenance("notes.md", null, [dir])).toStrictEqual({ sourceFile: "notes.md" });
});
it("M07: pins locators toStrictEqual({}) on unverified, missing-snapshot, null and blank/whitespace-only quotes", () => {
  for (const input of [{ sha256: SHA, quote: "Rue Absente" }, { sha256: GONE, quote: "100 Rue Synthétique" }, { sha256: null, quote: "100 Rue Synthétique" }, { sha256: SHA, quote: null }, { sha256: SHA, quote: "" }, { sha256: SHA, quote: "   " }]) {
    const r = resolve(input);
    expect([r.groundingStatus, r.locators, r.sourceId, r.ontologyCitation]).toStrictEqual([input.sha256 === GONE ? "missing-snapshot" : "unverified", {}, null, null]);
  }
});
it("M17: Pass 1 matches the raw untrimmed quote and omits the suffix at the end of plainText", () => {
  expect(resolve({ sha256: sha(XAY), quote: " alpha " })).toMatchObject({ groundingStatus: "exact", ontologyCitation: { quoteSpan: [1, 8] } });
  expect(resolve({ sha256: sha(XAY), quote: " alpha " }).locators).toStrictEqual({ prefix: "x", suffix: "y", textSpan: [1, 8] });
  expect(resolve({ sha256: sha(XAY), quote: "alpha y" }).locators).toStrictEqual({ prefix: "x ", textSpan: [2, 9] });
});
it("Pass 3 searches JSON-LD verbatim without entity-decoding the claim", () => {
  expect(resolve({ sha256: sha(JLD), quote: "Atelier A&amp;B" })).toMatchObject({ groundingStatus: "jsonld", locators: { jsonLd: { blockIndex: 0, start: 10, end: 25 } } });
  for (const quote of ["Atelier A&B", "C&amp;D"]) expect(resolve({ sha256: sha(JLD), quote }).groundingStatus).toBe("unverified");
});
it("Q5/R2-11.2: Pass 4 accepts ... and reversed order, rejects marker-only and accent/case-only quotes, and keeps a literal ... exact", () => {
  expect(resolve({ sha256: SHA, quote: "Correspondence: ... Ville-Exemple" })).toMatchObject({ groundingStatus: "elided", locators: { textSpan: [0, 15] } });
  expect(resolve({ sha256: SHA, quote: "Ville-Exemple … Correspondence:" })).toMatchObject({ groundingStatus: "elided", locators: { textSpan: [37, 50] } });
  for (const quote of ["…", "[...] ...", "100 rue synthetique", "CORRESPONDENCE: … Ville-Exemple"]) expect(resolve({ sha256: SHA, quote }).locators).toStrictEqual({});
  expect(resolve({ sha256: sha(JLD), quote: "..." })).toMatchObject({ groundingStatus: "exact", locators: { prefix: "Suite ", suffix: " fin", textSpan: [6, 9] } });
});
it("Q3: jsonld and elided records omit quoteSpan, key citationId on the trimmed quote and dedupe to the first record", () => {
  for (const [quote, twin, status] of [["77 Rue Cachée", "77 Rue Cachée", "jsonld"], ["Correspondence: … Ville-Exemple", " Correspondence: … Ville-Exemple ", "elided"]] as const) {
    const records = (["EXTRACTED", "INFERRED"] as const).map((confidence, i) => resolve({ sha256: SHA, quote: i ? twin : quote, confidence }));
    expect(records.map((r) => [r.groundingStatus, r.citationId, r.ontologyCitation && "quoteSpan" in r.ontologyCitation])).toEqual(Array(2).fill([status, extractionCitationKey({ source_file: "", docSha: SHA, quote }), false]));
    expect(dedupeCitations(records)).toStrictEqual([records[0]]);
  }
});
