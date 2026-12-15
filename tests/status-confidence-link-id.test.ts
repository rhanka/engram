// Lot SC6: generated link identity — ordered preimage (not JCS), golden vectors, UTF-8 sort (§SC6).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Result } from "../src/status-confidence/diagnostics.js";
import { compareLinks, computeLinkId, linkIdPreimage, type Link, type LinkRel, type LinkValidationContext } from "../src/status-confidence/link-id.js";
import { buildLink } from "../src/status-confidence/links.js";

const fixture = (name: string): Record<string, unknown> =>
  JSON.parse(readFileSync(new URL(`./fixtures/status-confidence/${name}`, import.meta.url), "utf8")) as Record<string, unknown>;
interface GoldenVector {
  name: string; kind: "internal" | "external"; ontology: string; registry: string; prefix: string;
  sourceId: string; rel: LinkRel; target: string; locator: Record<string, unknown> | null;
  preimage: string; expectedId: string;
}
const vectors = (fixture("F-links-golden.json").vectors) as GoldenVector[];
const F = fixture("F-links.json");
const ctx = F.ctx as LinkValidationContext;
const linkOf = (r: Result<Link>): Link => {
  if (!r.ok) throw new Error(`link refused: ${r.diagnostics.map((d) => d.code).join(",")}`);
  return r.value;
};
const builtFrom = (link: unknown): Link => linkOf(buildLink({ ctx, link: link as Omit<Link, "id"> }));
const codes = (r: Result<unknown>): readonly string[] => (r.ok ? [] : r.diagnostics.map((d) => d.code));

describe("link identity", () => {
  it("id-golden-vectors", () => {
    expect(vectors.length).toBeGreaterThanOrEqual(3);
    for (const v of vectors) {
      const input = { ontology: v.ontology, registry: v.registry, prefix: v.prefix, sourceId: v.sourceId, rel: v.rel, target: v.target, locator: v.locator ?? undefined };
      const preimage = linkIdPreimage(input);
      const id = computeLinkId(input);
      if (!preimage.ok || !id.ok) throw new Error(`${v.name}: refused a validated id input`);
      expect(JSON.stringify(preimage.value), v.name).toBe(v.preimage);
      expect(id.value, v.name).toBe(v.expectedId);
      const link = linkOf(buildLink({
        ctx: { ontology: v.ontology, registry: v.registry, prefix: v.prefix, allowedHosts: ["example.com", "docs.example.org"] },
        link: { kind: v.kind, sourceId: v.sourceId, target: v.target, label: "L", rel: v.rel, ...(v.locator ? { locator: v.locator } : {}) } as Omit<Link, "id">,
      }));
      expect(link.id, v.name).toBe(v.expectedId);
    }
  });

  it("id-locator-order-fixed", () => {
    const base = { ontology: "o", registry: "r", prefix: "link-", sourceId: "SRC-1", rel: "definition" as LinkRel, target: "https://example.com/spec" };
    const ordered = computeLinkId({ ...base, locator: { page: 2, slide: 3, tab: "main", line: 7 } });
    const reordered = computeLinkId({ ...base, locator: { line: 7, tab: "main", slide: 3, page: 2 } });
    if (!ordered.ok || !reordered.ok) throw new Error("refused a validated id input");
    expect(reordered.value).toBe(ordered.value);
    const a = builtFrom({ ...(F.external as Record<string, unknown>) });
    const b = builtFrom({ ...(F.external as Record<string, unknown>), locator: { line: 7, tab: "main", slide: 3, page: 2 } });
    expect(b.id).toBe(a.id);
  });

  it("id-20hex", () => {
    const link = builtFrom(F.external);
    expect(link.id).toMatch(/^link-[0-9a-f]{20}$/);
    const noPrefix = linkOf(buildLink({ ctx: { ...ctx, prefix: undefined } as LinkValidationContext, link: F.external as Omit<Link, "id"> }));
    expect(noPrefix.id).toMatch(/^link-[0-9a-f]{20}$/);
  });

  it("r1_link-id-boundaries-refuse-malformed", () => {
    const valid = { ontology: "o", registry: "r", prefix: "link-", sourceId: "SRC-1", rel: "see-also" as LinkRel, target: "view/VIEW-1" };
    const preimage = linkIdPreimage(valid);
    const id = computeLinkId(valid);
    if (!preimage.ok || !id.ok) throw new Error("refused a validated id input");
    expect(preimage.value[0]).toBe("engram.link-id/v1");
    expect(id.value).toMatch(/^link-[0-9a-f]{20}$/);
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    const bad = [null, undefined, 42, "x", [], { ...valid, locator: '{"page":1}' }, { ...valid, sourceId: 7 }, { ...valid, rel: "points-at" }];
    for (const input of [...bad, cyclic]) {
      let results: readonly Result<unknown>[] | undefined;
      expect(() => {
        results = [linkIdPreimage(input), computeLinkId(input)];
      }).not.toThrow();
      for (const result of results!) expect(codes(result)).toEqual(["SC_LINK_MALFORMED"]);
    }
  });

  it("r3_id-boundaries-refuse-cyclic-records", () => {
    const fields = { ontology: "o", registry: "r", prefix: "link-", sourceId: "SRC-1", rel: "see-also" as LinkRel, target: "view/VIEW-1", locator: { page: 2, tab: "main" } };
    const cyclic: Record<string, unknown> = { ...fields };
    cyclic.self = cyclic;
    const nested: Record<string, unknown> = { ...fields, locator: { page: 2 } };
    (nested.locator as Record<string, unknown>).self = nested.locator;
    for (const input of [cyclic, nested]) {
      expect(codes(linkIdPreimage(input))).toEqual(["SC_LINK_MALFORMED"]);
      expect(codes(computeLinkId(input))).toEqual(["SC_LINK_MALFORMED"]);
    }
    expect(codes(linkIdPreimage(fields))).toEqual([]);
    expect(codes(computeLinkId(fields))).toEqual([]);
  });

  it("r1_compare-links-tie-order", () => {
    const external = F.external as Record<string, unknown>;
    const page2 = builtFrom({ ...external, locator: { page: 2 } });
    const page3 = builtFrom({ ...external, locator: { page: 3 } });
    const unlocated = builtFrom({ ...external, locator: undefined });
    expect(compareLinks(page2, page3)).toBe(-1);
    expect(compareLinks(page3, page2)).toBe(1);
    expect(compareLinks(page2, page2)).toBe(0);
    expect(compareLinks(unlocated, page2)).toBe(-1);
    const a = builtFrom(F.twinA);
    const b = builtFrom(F.twinB);
    const [low, high] = a.id < b.id ? [a, b] : [b, a];
    expect(compareLinks(low, high)).toBe(-1);
    expect(compareLinks(high, low)).toBe(1);
    expect([b, a].sort(compareLinks).map((link) => link.id)).toEqual([low.id, high.id]);
  });

  it("sorts-utf8", () => {
    const mk = (target: string): Link => builtFrom({ kind: "internal", sourceId: "SRC-1", target, label: "L", rel: "see-also" });
    const bmp = mk("entity/￿");
    const astral = mk("entity/𐀀");
    expect(compareLinks(bmp, astral)).toBeLessThan(0);
    expect([astral, bmp].sort(compareLinks)).toEqual([bmp, astral]);
    const definition = builtFrom(F.external);
    expect(compareLinks(definition, bmp)).toBeLessThan(0);
  });

  it("compare-links-total-on-validated", () => {
    const links = [builtFrom(F.internal), builtFrom(F.external), builtFrom(F.twinA), builtFrom(F.twinB)];
    const first = links[0]!;
    expect(compareLinks(first, first)).toBe(0);
    expect(typeof compareLinks(first, links[1]!)).toBe("number");
    for (const a of links) {
      for (const b of links) {
        expect(Math.sign(compareLinks(a, b)) + Math.sign(compareLinks(b, a))).toBe(0);
        expect(Number.isFinite(compareLinks(a, b))).toBe(true);
      }
    }
    expect([...links].reverse().sort(compareLinks)).toEqual([...links].sort(compareLinks));
  });
});
