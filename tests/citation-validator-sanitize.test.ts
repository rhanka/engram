import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { ALLOWED_HTML_ATTRS, HTML_PLAIN_TEXT_PROJECTION, HTML_SANITIZED_PROJECTION, sanitizeHtml } from "../src/citation-validator/sanitize.js";
import { packetPrompt } from "../src/scrap/extract.js";
import { createHtmlSnapshotPrefixer, projectHtmlSnapshot, projectionUtf8Bytes, searchHtmlSnapshotPrefix } from "../src/scrap/html-snapshot.js";
import { quoteMatches, quoteMatchesPredecoded } from "../src/scrap/quote-match.js";

type Loc = { kind: "plainText"; quote: { exact: string; prefix?: string; suffix?: string }; span: { projection: { name: string; version: string; artifactSha256: string }; start: number; end: number }; normalized?: boolean; displayed: boolean } | { kind: "jsonLd"; exact: string; jsonLd: { blockIndex: number; start: number; end: number } };
type Vec = { id: string; rawHtmlBase64: string; artifactSha256: string; plainText: string; sanitizedHtml: string; jsonLdBlocks: string[]; truncated: false; locators: Loc[] };
const fixture = JSON.parse(readFileSync(new URL("./fixtures/citation-validator/html-projection.v1.json", import.meta.url), "utf8")) as { plainTextProjection: { name: string; version: string }; sanitizedProjection: { name: string; version: string }; vectors: Vec[] };
const byId = new Map(fixture.vectors.map((v) => [v.id, v])), rawOf = (v: Vec): Uint8Array => new Uint8Array(Buffer.from(v.rawHtmlBase64, "base64"));
const capturePrompt = (raw: Uint8Array, cap = 24_000) => {
  const dir = mkdtempSync(join(tmpdir(), "e4a-"));
  try { mkdirSync(join(dir, "snapshots")); writeFileSync(join(dir, "snapshots", "snap.html"), raw); return packetPrompt(dir, { id: "p", url: "https://example.test", status: "ok", pages: [{ sha256: "snap" }] }, { fields: ["x"], instruction: "Extract." }, ["x"], cap); }
  finally { rmSync(dir, { recursive: true, force: true }); }
};
const checkSanitize = (ids: string[], asBytes = false): void => { for (const id of ids) { const v = byId.get(id)!, raw = rawOf(v); expect(sanitizeHtml(asBytes ? raw : Buffer.from(raw).toString("utf8")), id).toEqual({ plainText: v.plainText, sanitizedHtml: v.sanitizedHtml, jsonLdBlocks: v.jsonLdBlocks, truncated: false }); } };

it("consumerLockCarriesTheParserClosure", () => {
  const read = (p: string) => JSON.parse(readFileSync(p, "utf8")), pkg = read("package.json"), root = read("package-lock.json"), cons = read("scripts/fixtures/substrate-consumer/package-lock.json");
  expect([pkg.dependencies.parse5, root.packages[""].dependencies.parse5, cons.packages["node_modules/@sentropic/engram"].dependencies.parse5]).toEqual(["7.3.0", "7.3.0", "7.3.0"]);
  for (const [k, version, license] of [["node_modules/parse5", "7.3.0", "MIT"], ["node_modules/entities", "6.0.1", "BSD-2-Clause"]] as const) {
    const r = root.packages[k], c = cons.packages[k];
    expect([r, c], k).toMatchObject([{ version, license }, { version, license, integrity: r.integrity }]);
    expect(r.dev !== true && c.dev !== true && /^sha512-/.test(r.integrity), k).toBe(true);
  }
});
it("captureAndGroundingShareEachScriptSnapshot", () => {
  const ids = ["r3-1-spaced-script-end", "r3-1-double-escaped-script", "r3-1-svg-cdata-style", "r3-1-svg-cdata-script"];
  checkSanitize(ids);
  for (const id of ids) { const v = byId.get(id)!, built = capturePrompt(rawOf(v)); expect(built.texts[0]?.text, id).toBe(v.plainText); expect(built.prompt.endsWith(`\n\n${v.plainText}`), id).toBe(true); }
});
it("rawTextAmpersandKeepsTheFollowingParagraph", () => checkSanitize(["r3-2-raw-xmp", "r3-2-raw-noembed", "r3-2-raw-noframes-body", "r3-2-raw-noframes-head"]));
it("integrationPointBlocksKeepTheirSourceIndices", () => checkSanitize(["r3-3-svg-foreign-object", "r3-3-math-annotation-xml", "r3-3-svg-direct-script", "m2-foster-parented-script-order"]));
it("abruptCommentsPreserveBothParagraphsAndMetadata", () => checkSanitize(["r3-4-abrupt-comment-short", "r3-4-abrupt-comment-dash"]));
it("printedScriptsDoNotCreateMetadata", () => checkSanitize(["r3-5-plaintext-printed", "r3-5-noscript-printed", "r3-5-noscript-nested", "r3-5-template-inert", "r3-5-frameset-no-body", "m2-frameset-head-noframes"]));
it("completeJsonLdAtEofRetainsVerbatimBody", () => checkSanitize(["r3-6-eof-jsonld", "r3-6-eof-jsonld-crlf"]));
it("formWrappedPageKeepsItsProse", () => checkSanitize(["r1-form-wrapper", "m2-form-inline-neighbours"]));
it("captureKeepsTitleNoscriptAndControlLabels", () => checkSanitize(["r1-title-noscript-controls"]));
it("unwrappedBlocksKeepWordBoundaries", () => checkSanitize(["r5-unwrapped-xmp-figcaption", "r5-boundaries", "r5-body-title", "m2-direct-br-guard", "m1-nested-inline-br-block"]));
it("utf8BomStripsOnceAndPreservesInteriorUfeff", () => checkSanitize(["bom-single-and-malformed", "bom-double-and-interior-ufeff"], true));
it("reproduces all html-projection.v1.json vectors, locators, constants and large tails", () => {
  expect([ALLOWED_HTML_ATTRS, fixture.plainTextProjection, fixture.sanitizedProjection]).toEqual([["colspan", "rowspan", "headers", "scope", "lang", "dir", "data-inert-link"], HTML_PLAIN_TEXT_PROJECTION, HTML_SANITIZED_PROJECTION]);
  for (const v of fixture.vectors) {
    const raw = rawOf(v), proj = projectHtmlSnapshot(raw), displayed = projectHtmlSnapshot(new TextEncoder().encode(proj.sanitizedHtml)).plainText;
    const expected = { plainText: v.plainText, sanitizedHtml: v.sanitizedHtml, jsonLdBlocks: v.jsonLdBlocks, truncated: false };
    expect([createHash("sha256").update(raw).digest("hex"), proj, sanitizeHtml(raw), capturePrompt(raw).texts[0]?.text], v.id).toEqual([v.artifactSha256, expected, expected, v.plainText]);
    for (const loc of v.locators) {
      if (loc.kind === "jsonLd") { expect(proj.jsonLdBlocks[loc.jsonLd.blockIndex]?.slice(loc.jsonLd.start, loc.jsonLd.end), v.id).toBe(loc.exact); continue; }
      const slice = proj.plainText.slice(loc.span.start, loc.span.end);
      expect(loc.span.projection).toEqual({ ...HTML_PLAIN_TEXT_PROJECTION, artifactSha256: v.artifactSha256 });
      expect(loc.normalized ? quoteMatchesPredecoded(slice, loc.quote.exact) : slice === loc.quote.exact, v.id).toBe(true);
      if (loc.quote.prefix !== undefined) expect(proj.plainText.slice(loc.span.start - loc.quote.prefix.length, loc.span.start)).toBe(loc.quote.prefix);
      if (loc.quote.suffix !== undefined) expect(proj.plainText.slice(loc.span.end, loc.span.end + loc.quote.suffix.length)).toBe(loc.quote.suffix);
      expect(displayed.includes(slice.replace(/\s+/g, " ")), `${v.id}:${loc.quote.exact}`).toBe(loc.displayed);
    }
  }
  const tail = "uncited prose ".repeat(20_000), html = `<p>${tail}</p><p>Last paragraph.</p>`; expect(sanitizeHtml(html)).toEqual({ sanitizedHtml: html, plainText: `${tail}Last paragraph.`, jsonLdBlocks: [], truncated: false });
});
it("parsedProseIsNeverDecodedTwiceInQuoteMatch", () => {
  const { plainText } = sanitizeHtml("<p>&amp;lt;tag&amp;gt;</p>");
  expect(plainText).toBe("&lt;tag&gt;");
  expect(quoteMatchesPredecoded(plainText, "<tag>")).toBe(false);
  expect(quoteMatchesPredecoded(plainText, "&lt;tag&gt;")).toBe(true);
  expect(quoteMatchesPredecoded(plainText, "&amp;lt;tag&amp;gt;")).toBe(true);
  expect(quoteMatchesPredecoded("Rooms available", "&nbsp;")).toBe(false);
  expect(quoteMatches("1705 #1 &amp; 3", "1705 #1 & 3")).toBe(true);
});
const enc = (s: string): Uint8Array => new TextEncoder().encode(s);
it("E4c2a: computes UTF-8 projection bytes and keeps E4a vectors byte-identical", () => {
  expect(projectionUtf8Bytes({ sanitizedHtml: "é", plainText: "€", jsonLdBlocks: ["🚀"] })).toBe(9);
  for (const v of fixture.vectors) {
    const raw = rawOf(v), full = projectHtmlSnapshot(raw), bytes = projectionUtf8Bytes(full);
    expect(full, v.id).toEqual({ plainText: v.plainText, sanitizedHtml: v.sanitizedHtml, jsonLdBlocks: v.jsonLdBlocks, truncated: false });
    const jsonLdBytes = full.jsonLdBlocks.reduce((n, b) => n + Buffer.byteLength(b), 0);
    expect(searchHtmlSnapshotPrefix(raw, bytes), v.id).toEqual(bytes > jsonLdBytes ? full : null);
  }
});
it("E4c2a: deterministically prunes zero-text nodes, empty body at k=0, and preserves preceding separators", () => {
  const raw = enc("<html><head><title>Hd</title></head><body><br><p>One</p><hr><div></div><p>Two</p><br><div></div><hr><!-- c --></body></html>");
  const { unitCount, prefixAt } = createHtmlSnapshotPrefixer(raw);
  expect(unitCount).toBe(6);
  expect(prefixAt(0)).toEqual({ plainText: "Hd", sanitizedHtml: "", jsonLdBlocks: [], truncated: true });
  expect(prefixAt(3)).toEqual({ plainText: "Hd One", sanitizedHtml: "<br><p>One</p>", jsonLdBlocks: [], truncated: true });
  expect(prefixAt(6)).toEqual({ plainText: "Hd One Two", sanitizedHtml: "<br><p>One</p><div></div><p>Two</p>", jsonLdBlocks: [], truncated: true });
  for (const k of [-1, unitCount + 1]) expect(() => prefixAt(k)).toThrow(RangeError);
  const inline = createHtmlSnapshotPrefixer(enc("<body>A<hr>B<br><hr></body>"));
  expect([inline.unitCount, inline.prefixAt(1), inline.prefixAt(2)]).toEqual([2, { plainText: "A", sanitizedHtml: "A", jsonLdBlocks: [], truncated: true }, { plainText: "A B", sanitizedHtml: "A B", jsonLdBlocks: [], truncated: true }]);
  const trailZero = enc("<body><p>Hi</p><div></div><div></div></body>");
  expect(searchHtmlSnapshotPrefix(trailZero, 15)).toEqual({ plainText: "Hi", sanitizedHtml: "<p>Hi</p>", jsonLdBlocks: [], truncated: true });
});
it("E4c2a: treats outer <noscript> as an atomic leaf and preserves non-displayed <title>/control prose", () => {
  const ns = createHtmlSnapshotPrefixer(enc("<body><p>Pre</p><noscript>1 &amp; 2<b>!</b></noscript><p>Post</p><noscript></noscript></body>"));
  expect(ns.unitCount).toBe(8);
  expect([ns.prefixAt(3).plainText, ns.prefixAt(4).plainText, ns.prefixAt(4).sanitizedHtml]).toEqual(["Pre", "Pre 1 & 2!", "<p>Pre</p>"]);
  expect(searchHtmlSnapshotPrefix(enc("<body><p>Pre</p><noscript>1 &amp; 2</noscript></body>"), projectionUtf8Bytes(ns.prefixAt(3)) + 3)).toEqual(ns.prefixAt(3));
  const nonDisp = enc("<html><head><title>HdT</title></head><body><p>Vis</p><title>BdT</title><noscript>Ns</noscript><button>Btn</button><textarea>Ta</textarea></body></html>");
  const p = createHtmlSnapshotPrefixer(nonDisp);
  expect([p.prefixAt(0).plainText, p.prefixAt(6).plainText, p.prefixAt(7).plainText, p.prefixAt(10).plainText, p.prefixAt(10).sanitizedHtml]).toEqual(["HdT", "HdT Vis BdT", "HdT Vis BdT Ns", "HdT Vis BdT Ns Btn", "<p>Vis</p>"]);
  expect(searchHtmlSnapshotPrefix(nonDisp, projectionUtf8Bytes(p.prefixAt(10)))).toEqual(p.prefixAt(10));
});
it("E4c2a: bisects without splitting astral surrogate pairs or multibyte UTF-8 and returns null when budgets cannot fit", () => {
  const utf8Raw = enc("<body><p>A🚀éB</p></body>"), up = createHtmlSnapshotPrefixer(utf8Raw);
  expect(up.unitCount).toBe(4);
  for (const b of [10, 16]) expect(searchHtmlSnapshotPrefix(utf8Raw, b)).toEqual({ plainText: "A", sanitizedHtml: "<p>A</p>", jsonLdBlocks: [], truncated: true });
  for (const b of [17, 20]) expect(searchHtmlSnapshotPrefix(utf8Raw, b)).toEqual({ plainText: "A🚀", sanitizedHtml: "<p>A🚀</p>", jsonLdBlocks: [], truncated: true });
  const jld = `{"k":"0123456789"}`, headRaw = enc(`<head><title>HeadProse</title><script type="application/ld+json">${jld}</script></head><body><p>Body</p></body>`);
  expect([searchHtmlSnapshotPrefix(headRaw, 18), searchHtmlSnapshotPrefix(headRaw, 10), searchHtmlSnapshotPrefix(headRaw, 26)]).toEqual([null, null, null]);
  expect(searchHtmlSnapshotPrefix(headRaw, 27)).toEqual({ plainText: "HeadProse", sanitizedHtml: "", jsonLdBlocks: [jld], truncated: true });
  const fs = enc("<frameset><noframes>FrameProse</noframes></frameset>");
  expect([searchHtmlSnapshotPrefix(fs, 9), searchHtmlSnapshotPrefix(fs, 10)]).toEqual([null, { plainText: "FrameProse", sanitizedHtml: "", jsonLdBlocks: [], truncated: false }]);
});
it("E4c2a: excludes text-bearing <script>, <style>, <template>, and <svg> subtrees inside <body>", () => {
  const { unitCount, prefixAt } = createHtmlSnapshotPrefixer(enc("<body>A<script>XX</script>B<style>YY</style>C<template>ZZ</template><svg><![CDATA[CC]]><text>TT</text></svg>DE</body>"));
  expect(unitCount).toBe(5);
  expect(prefixAt(4)).toEqual({ plainText: "ABC D", sanitizedHtml: "ABC D", jsonLdBlocks: [], truncated: true });
});
