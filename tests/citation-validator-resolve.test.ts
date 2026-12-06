import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, it } from "vitest";
import { createCitationResolver, dedupeCitations, directCaptureProvenance, readFrozenSnapshot } from "../src/citation-validator/resolve.js";
import { extractionCitationKey } from "../src/citations.js";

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
