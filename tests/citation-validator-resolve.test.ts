import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, it } from "vitest";
import { capFrozenSources, convertedProvenance, createCitationResolver, dedupeCitations, directCaptureProvenance, groundQuote, readFrozenSnapshot } from "../src/citation-validator/resolve.js";
import type { CitationRecord, FrozenSourcePayload, ValidationEntityItem } from "../src/citation-validator/types.js";
import { extractionCitationKey } from "../src/citations.js";
import type { ConvertedOrigin } from "../src/converted-provenance.js";
import { projectHtmlSnapshot, projectionUtf8Bytes } from "../src/scrap/html-snapshot.js";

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
const enc = (s: string): Uint8Array => new TextEncoder().encode(s), slotState = (h: string) => ({ revision: 0, subjectVersion: h, aiRevision: null, aiValidation: null, displayedAiRevisions: [], humanHead: null, effectiveValue: null, trust: "withheld" as const, stale: false, allowedActions: ["assert" as const] });
const makeEnt = (id: string, h: string, citations: CitationRecord[]): ValidationEntityItem => ({ entityId: id, displayLabel: id, subjectVersion: h,
  sources: [{ sourceId: h, sha256: h, modality: "html", displayLabel: "Doc 1", truncated: false }],
  slots: [{ slotKey: "s", groupKey: null, fieldName: "s", subFieldName: null, fieldPath: "s", label: "S", citations, proposed: null, currentState: slotState(h) }] });
const makeHtml = (rawHtml: string) => { const h = sha(rawHtml), raw = enc(rawHtml), p = projectHtmlSnapshot(raw); snap(h, rawHtml);
  return { h, raw, p, src: { [h]: { kind: "html", sourceId: h, sha256: h, sanitizedHtml: p.sanitizedHtml, plainText: p.plainText, jsonLdBlocks: p.jsonLdBlocks } } as Record<string, FrozenSourcePayload>, cite: (quote: string) => resolve({ sha256: h, quote }) }; };
const htmlOf = (res: { sources: Record<string, FrozenSourcePayload> }, h: string) => res.sources[h] as Extract<FrozenSourcePayload, { kind: "html" }>;
it("E4c2b: refuses --max-snapshot-bytes in blind-author mode or < 131072 bytes with exit 2", () => {
  let reads = 0; const reader = () => { reads += 1; return null; };
  for (const args of [[131_071], [131_072.5], [-1], [131_072, "blind-author"]] as const) expect(thrown(() => capFrozenSources({}, [], args[0], reader, args[1]))).toMatchObject({ exitCode: 2 });
  expect(reads).toBe(0);
});
it("E4c2b (i): applies source-wide cap across shared entities when all spans fit and skips when a late entity exceeds budget", () => {
  const fill = (n: number) => "w ".repeat(n).trim(), doc = makeHtml(`<html><body><p>EarlyTag</p><p>${fill(20_000)}</p><p>MidTag</p><p>${fill(20_000)}</p><p>VeryLateTag</p><p>${fill(5_000)}</p></body></html>`);
  const early = doc.cite("EarlyTag"), mid = doc.cite("MidTag"), late = doc.cite("VeryLateTag");
  const ok = capFrozenSources(doc.src, [makeEnt("e1", doc.h, [early]), makeEnt("e2", doc.h, [mid])], 131_072, () => doc.raw), capped = htmlOf(ok, doc.h);
  expect(ok.entities.map((e) => e.sources[0]?.truncated)).toEqual([true, true]);
  expect(projectionUtf8Bytes({ sanitizedHtml: capped.sanitizedHtml!, plainText: capped.plainText!, jsonLdBlocks: [...capped.jsonLdBlocks!] })).toBeLessThanOrEqual(131_072);
  for (const c of [early, mid]) expect(groundQuote({ plainText: capped.plainText!, jsonLdBlocks: [...capped.jsonLdBlocks!] }, c.quote!)).toEqual({ groundingStatus: c.groundingStatus, locators: c.locators });
  const skip = capFrozenSources(doc.src, [makeEnt("e1", doc.h, [early]), makeEnt("e2", doc.h, [late])], 131_072, () => doc.raw);
  expect([skip.entities.map((e) => e.sources[0]?.truncated), skip.sources[doc.h]]).toEqual([[false, false], doc.src[doc.h]]);
});
it("E4c2b (ii): includes all verified elided segments in minPlainTextEnd and preserves fitting reversed-order elided quotes", () => {
  const fill = (n: number) => "z ".repeat(n).trim(), doc = makeHtml(`<html><body><p>StartSeg</p><p>${fill(18_000)}</p><p>MidSeg</p><p>${fill(18_000)}</p><p>LateSeg</p><p>${fill(5_000)}</p></body></html>`);
  const fwdSkip = capFrozenSources(doc.src, [makeEnt("e1", doc.h, [doc.cite("StartSeg … LateSeg")])], 131_072, () => doc.raw);
  expect([fwdSkip.entities[0]?.sources[0]?.truncated, fwdSkip.sources[doc.h]]).toEqual([false, doc.src[doc.h]]);
  const revCite = doc.cite("MidSeg … StartSeg"), revOk = capFrozenSources(doc.src, [makeEnt("e2", doc.h, [revCite])], 131_072, () => doc.raw), capped = htmlOf(revOk, doc.h);
  expect([revOk.entities[0]?.sources[0]?.truncated, groundQuote({ plainText: capped.plainText!, jsonLdBlocks: [...capped.jsonLdBlocks!] }, revCite.quote!)]).toEqual([true, { groundingStatus: "elided", locators: revCite.locators }]);
  expect(capFrozenSources(doc.src, [makeEnt("e3", doc.h, [doc.cite("LateSeg … StartSeg")])], 131_072, () => doc.raw).entities[0]?.sources[0]?.truncated).toBe(false);
});
it("E4c2b (iii): enforces SHA-256 raw-accessor custody, never reconstructs AST from sanitizedHtml, and emits zero rawBytes keys", () => {
  const doc = makeHtml(`<html><head><title>HeadOnly</title></head><body><p>BodyEvidence</p><p>${"q ".repeat(40_000)}</p></body></html>`), c = doc.cite("BodyEvidence");
  expect(thrown(() => capFrozenSources(doc.src, [makeEnt("e1", doc.h, [c])], 131_072, () => enc("corrupt")))).toMatchObject({ name: "SnapshotIntegrityError", exitCode: 2 });
  let calls = 0; const badRef = { ...doc.src, bad: { kind: "html" as const, sourceId: "bad", sha256: "../bad", sanitizedHtml: "x".repeat(140_000), plainText: "x", jsonLdBlocks: [] } };
  expect(thrown(() => capFrozenSources(badRef, [], 131_072, () => { calls += 1; return null; }))).toMatchObject({ name: "SnapshotIntegrityError", exitCode: 2 });
  expect(calls).toBe(0);
  const missing = capFrozenSources(doc.src, [makeEnt("e1", doc.h, [c])], 131_072, () => null);
  expect([missing.entities[0]?.sources[0]?.truncated, missing.sources[doc.h]]).toEqual([false, doc.src[doc.h]]);
  const ok = capFrozenSources(doc.src, [makeEnt("e1", doc.h, [c])], 131_072, () => doc.raw), capped = htmlOf(ok, doc.h);
  expect([ok.entities[0]?.sources[0]?.truncated, capped.plainText?.startsWith("HeadOnly BodyEvidence"), "rawBytes" in capped, "html" in capped, "truncated" in capped, "rawBytes" in (ok.entities[0]!.sources[0] as object)]).toEqual([true, true, false, false, false, false]);
});
it("E4c2b (iv): skips truncation on <= budget, oversized JSON-LD/head, or cut suffix, while capping jsonld-only sources", () => {
  let reads = 0; const small = makeHtml("<html><body><p>Tiny</p></body></html>");
  expect([capFrozenSources(small.src, [makeEnt("e0", small.h, [small.cite("Tiny")])], 131_072, () => { reads += 1; return small.raw; }).entities[0]?.sources[0]?.truncated, reads]).toEqual([false, 0]);
  const bigJld = makeHtml(`<html><head><script type="application/ld+json">{"v":"${"a".repeat(131_100)}"}</script></head><body><p>Hi</p></body></html>`);
  expect(capFrozenSources(bigJld.src, [makeEnt("e1", bigJld.h, [bigJld.cite("Hi")])], 131_072, () => bigJld.raw).entities[0]?.sources[0]?.truncated).toBe(false);
  const bigHead = makeHtml(`<html><head><title>${"t ".repeat(70_000)}</title></head><body><p>Body</p></body></html>`);
  expect(capFrozenSources(bigHead.src, [makeEnt("e2", bigHead.h, [])], 131_072, () => bigHead.raw).entities[0]?.sources[0]?.truncated).toBe(false);
  const jldDoc = makeHtml(`<html><head><script type="application/ld+json">{"addr":"77 Rue JLD"}</script></head><body><p>${"b ".repeat(40_000)}</p></body></html>`), jldCit = jldDoc.cite("77 Rue JLD");
  const jldOk = capFrozenSources(jldDoc.src, [makeEnt("e3", jldDoc.h, [jldCit])], 131_072, () => jldDoc.raw), jldCapped = htmlOf(jldOk, jldDoc.h);
  expect([jldOk.entities[0]?.sources[0]?.truncated, jldCapped.jsonLdBlocks, groundQuote({ plainText: jldCapped.plainText!, jsonLdBlocks: [...jldCapped.jsonLdBlocks!] }, jldCit.quote!)]).toEqual([true, jldDoc.p.jsonLdBlocks, { groundingStatus: "jsonld", locators: jldCit.locators }]);
  const suf = makeHtml(`<body><p>${"p".repeat(65_520)}Target${"s".repeat(500)}</p></body>`);
  expect(capFrozenSources(suf.src, [makeEnt("e4", suf.h, [suf.cite("Target")])], 131_072, () => suf.raw).entities[0]?.sources[0]?.truncated).toBe(false);
  const diff = { [suf.h]: { ...htmlOf({ sources: suf.src }, suf.h), plainText: "OTHER " + "p".repeat(66_000) } };
  expect(capFrozenSources(diff, [makeEnt("e5", suf.h, [])], 131_072, () => suf.raw).entities[0]?.sources[0]?.truncated).toBe(false);
});
