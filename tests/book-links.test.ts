import { describe, expect, it } from "vitest";
import { assembleBookLinks, type BookLinkTab } from "../src/sheet-ontology/book-links.js";
const HEX = "aa".repeat(32), DOC = "document:demo", PIN = { metamodel: "mini", ref: "1.0.0", contentDigest: HEX };
const F1 = "engram.sheet-diagram/1", F2 = "engram.sheet-diagram/0.2.0", F2D = "engram.sheet-diagram/2";
const tab = (name: string, version: string, sourceTab?: string, over: Partial<BookLinkTab> = {}): BookLinkTab => ({ tab: name, documentId: DOC, version, graphBytes: "{}", pin: PIN, ...(sourceTab === undefined ? {} : { sourceTab }), ...over });
const links = (tabs: readonly BookLinkTab[]): unknown => { const a = assembleBookLinks(tabs); return a.ok ? a.tabs.map((t) => `${t.tab}|${t.version}|${t.sourceTab ?? "-"}`) : `${a.code}|${a.subjectRef}|${a.tab}`; };
const full = (tabs: readonly BookLinkTab[]): unknown => { const a = assembleBookLinks(tabs); return a.ok ? a.tabs : `${a.code}|${a.subjectRef}|${a.tab}`; };
describe("A5 workbook links (`book-links`)", () => {
  it.each([["tab", 42, DOC, ""], ["documentId", 42, "", "Bad"], ["version", 42, DOC, "Bad"], ["graphBytes", 42, DOC, "Bad"], ["sourceTab", 42, DOC, "Bad"],
    ["pin", null, DOC, "Bad"], ...["metamodel", "ref", "contentDigest"].map(key => ["pin", { ...PIN, [key]: 42 }, DOC, "Bad"] as const)] as const)("refuses malformed %s %j", (field, value, subjectRef, name) => {
    expect(assembleBookLinks([{ ...tab("Bad", F1), [field]: value }])).toEqual({ ok: false, code: "invalid-link", subjectRef, tab: name });
  });
  it("keeps linked/flat graph and pin parity across marker versions, canonicalizing each tab", () => {
    expect(full([tab("View", F1, "Source"), tab("Source", F2)])).toEqual([
      { tab: "Source", documentId: DOC, version: "0.2.0", pin: PIN },
      { tab: "View", documentId: DOC, version: "0.1.0", pin: PIN, sourceTab: "Source" }]);
    expect(full([tab("View", F2D, "Source"), tab("Source", F1)])).toEqual([
      { tab: "Source", documentId: DOC, version: "0.1.0", pin: PIN },
      { tab: "View", documentId: DOC, version: "0.2.0", pin: PIN, sourceTab: "Source" }]);
    expect(links([tab("View", F1, "Source"), tab("Source", F2)])).toEqual(["Source|0.2.0|-", "View|0.1.0|Source"]);
    expect(links([tab("View", F2D, "Source"), tab("Source", F1)])).toEqual(["Source|0.1.0|-", "View|0.2.0|Source"]);
    expect([links([tab("Only", "0.1.0")]), links([])]).toEqual([["Only|0.1.0|-"], []]);
  });
  it("refuses a bad pin and divergent canonical graph bytes along a link", () => {
    expect(links([tab("View", F1, "Source"), tab("Source", F2, undefined, { pin: { ...PIN, ref: "2.0.0" } })])).toBe("pin-mismatch|document:demo|View");
    expect(links([tab("View", F1, "Source"), tab("Source", F2, undefined, { pin: { ...PIN, contentDigest: "bb".repeat(32) } })])).toBe("pin-mismatch|document:demo|View");
    expect(links([tab("View", F1, "Source"), tab("Source", F2, undefined, { graphBytes: "{\"a\":1}" })])).toBe("divergent-graph-bytes|document:demo|View");
  });
  it("refuses chained, cyclic, self and dangling links and malformed tabs, never throwing", () => {
    expect(links([tab("View", F1, "Mid"), tab("Mid", F2, "Root"), tab("Root", F1)])).toBe("chained-link|Mid|View");
    expect(links([tab("A", F1, "B"), tab("B", F2, "A")])).toBe("chained-link|B|A");
    expect(links([tab("View", F1, "View")])).toBe("chained-link|View|View");
    expect(links([tab("View", F1, "Nope"), tab("Source", F2)])).toBe("dangling-link|Nope|View");
    expect([null, {}, { ...tab("Bad", F1), version: "engram.sheet-diagram/9" }].map((v) => links([v as BookLinkTab])))
      .toEqual(["invalid-link||", "invalid-link||", "invalid-link|document:demo|Bad"]);
    expect(links([tab("Dup", F1), tab("Dup", F2)])).toBe("invalid-link|document:demo|Dup");
  });
  it("refuses a metamodel or document mismatch on its own, not only a ref or digest one", () => {
    expect(links([tab("View", F1, "Source"), tab("Source", F2, undefined, { pin: { ...PIN, metamodel: "other" } })])).toBe("pin-mismatch|document:demo|View");
    expect(links([tab("View", F1, "Source"), tab("Source", F2, undefined, { documentId: "document:other" })])).toBe("pin-mismatch|document:demo|View");
  });
  it("refuses versions reachable only through the prototype chain, keeping admission closed", () => {
    for (const version of ["constructor", "toString", "__proto__"]) expect(links([tab("Bad", version)])).toBe("invalid-link|document:demo|Bad");
    expect(full([tab("Bad", "constructor")])).toBe("invalid-link|document:demo|Bad");
  });
});
