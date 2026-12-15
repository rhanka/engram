// Lot SC6: buildLink — typed source association, external policy, citation identity, locator JCS (§SC6, erratum E2).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Result } from "../src/status-confidence/diagnostics.js";
import { linkLocatorOf, type Link, type LinkValidationContext } from "../src/status-confidence/link-id.js";
import { buildLink, parseLinkLocatorJcs } from "../src/status-confidence/links.js";

const codes = (r: Result<unknown>): readonly string[] => (r.ok ? [] : r.diagnostics.map((d) => d.code));
const fixture = (name: string): Record<string, unknown> =>
  JSON.parse(readFileSync(new URL(`./fixtures/status-confidence/${name}`, import.meta.url), "utf8")) as Record<string, unknown>;
const F = fixture("F-links.json");
const ctx = F.ctx as LinkValidationContext;
type Extra = { citationId?: string; ctx?: LinkValidationContext };
const build = (link: unknown, extra?: Extra): Result<Link> =>
  buildLink({ ctx: extra?.ctx ?? ctx, citationId: extra?.citationId, link: link as Omit<Link, "id"> });
const built = (link: unknown, extra?: Extra): Link => {
  const r = build(link, extra);
  if (!r.ok) throw new Error(`link refused: ${codes(r).join(",")}`);
  return r.value;
};
const internal = F.internal as Record<string, unknown>;
const external = F.external as Record<string, unknown>;

describe("buildLink", () => {
  it("normalises-once", () => {
    const first = built(internal);
    expect(first.target).toBe("entity/a%2Fb");
    const second = built({ ...internal, target: first.target });
    expect(second.target).toBe(first.target);
    expect(second.id).toBe(first.id);
    expect(built({ ...internal, target: "entity/a%2Fb" }).target).toBe("entity/a%2Fb");
    expect(built({ ...internal, target: "view/VIEW-1/occurrence/entity/ENT-1" }).target).toBe("view/VIEW-1/occurrence/entity/ENT-1");
  });

  it("refuses-unknown-rel", () => {
    expect(codes(build({ ...internal, rel: "points-at" }))).toEqual(["SC_LINK_REL_UNKNOWN"]);
  });

  it("refuses-http", () => {
    expect(codes(build({ ...external, target: "http://example.com/spec" }))).toEqual(["SC_LINK_SCHEME"]);
  });

  it("refuses-host", () => {
    expect(codes(build({ ...external, target: "https://evil.example.net/spec" }))).toEqual(["SC_LINK_HOST"]);
  });

  it("refuses-userinfo", () => {
    expect(codes(build({ ...external, target: "https://user@example.com/spec" }))).toEqual(["SC_LINK_USERINFO"]);
    expect(codes(build({ ...external, target: "https://user:secret@example.com/spec" }))).toEqual(["SC_LINK_USERINFO"]);
  });

  it("refuses-token-query", () => {
    expect(codes(build({ ...external, target: "https://example.com/spec?api_key=abc" }))).toEqual(["SC_LINK_TOKEN_QUERY"]);
    expect(codes(build({ ...external, target: "https://example.com/spec?TOKEN=abc" }))).toEqual(["SC_LINK_TOKEN_QUERY"]);
    expect(build({ ...external, target: "https://example.com/spec?page=2" }).ok).toBe(true);
  });

  it("link-carries-source-id", () => {
    expect(built(external).sourceId).toBe("SRC-1");
    expect(built({ ...external, sourceId: "SRC 9 verbatim" }).sourceId).toBe("SRC 9 verbatim");
  });

  it("refuses-missing-source-id", () => {
    expect(codes(build({ ...internal, sourceId: undefined }))).toEqual(["SC_LINK_SOURCE_MISSING"]);
  });

  it("refuses-empty-source-id", () => {
    expect(codes(build({ ...internal, sourceId: "" }))).toEqual(["SC_LINK_SOURCE_MISSING"]);
    expect(codes(build({ ...internal, sourceId: 42 }))).toEqual(["SC_LINK_SOURCE_MISSING"]);
  });

  it("distinct-source-ids-distinct-ids", () => {
    const a = built(F.twinA);
    const b = built(F.twinB);
    expect(b.target).toBe(a.target);
    expect(b.sourceId).not.toBe(a.sourceId);
    expect(b.id).not.toBe(a.id);
  });

  it("source-keeps-citation-id", () => {
    const link = built((F.source as { link: unknown }).link, { citationId: "CIT-1" });
    expect(link.id).toBe("CIT-1");
    expect(link.sourceId).toBe("SRC-1");
    expect(link.rel).toBe("source");
  });

  it("source-without-citation-id-refused", () => {
    expect(codes(build((F.source as { link: unknown }).link))).toEqual(["SC_LINK_SOURCE_ID_REQUIRED"]);
    expect(codes(build((F.source as { link: unknown }).link, { citationId: "" }))).toEqual(["SC_LINK_SOURCE_ID_REQUIRED"]);
  });

  it("citation-id-on-non-source-refused", () => {
    expect(codes(build(internal, { citationId: "CIT-1" }))).toEqual(["SC_LINK_CITATION_ID_FORBIDDEN"]);
  });

  it("refuses-id-mismatch", () => {
    expect(codes(build({ ...internal, id: "link-00000000000000000000" }))).toEqual(["SC_LINK_ID_MISMATCH"]);
  });

  it("locator-jcs-duplicate-key", () => {
    expect(codes(parseLinkLocatorJcs('{"page":1,"page":2}'))).toEqual(["SC_LINK_DUPLICATE_KEY"]);
    expect(codes(parseLinkLocatorJcs('{"page":1,"\\u0070age":2}'))).toEqual(["SC_LINK_DUPLICATE_KEY"]);
    expect(parseLinkLocatorJcs('{"page":2,"tab":"main"}')).toEqual({ ok: true, value: { page: 2, tab: "main" } });
  });

  it("refuses-bad-locator-shape", () => {
    for (const bad of [{ page: 0 }, { tab: "" }, { slide: 1.5 }, { line: -3 }, { page: 1, extra: 2 }, { page: "2" }]) {
      expect(codes(linkLocatorOf(bad))).toEqual(["SC_LINK_MALFORMED"]);
    }
    expect(codes(build({ ...external, locator: { page: 0 } }))).toEqual(["SC_LINK_MALFORMED"]);
  });

  it("r1_refuses-cyclic-link-record", () => {
    const cyclicLink: Record<string, unknown> = { ...internal };
    cyclicLink.self = cyclicLink;
    expect(codes(build(cyclicLink))).toEqual(["SC_LINK_MALFORMED"]);
    const cyclicCtx = { ...ctx } as Record<string, unknown>;
    cyclicCtx.self = cyclicCtx;
    expect(codes(build(internal, { ctx: cyclicCtx as unknown as LinkValidationContext }))).toEqual(["SC_LINK_MALFORMED"]);
    expect(build(internal).ok).toBe(true);
  });

  it("r1_locator-must-be-an-object", () => {
    expect(codes(build({ ...external, locator: '{"page":1}' }))).toEqual(["SC_LINK_MALFORMED"]);
    expect(codes(linkLocatorOf('{"page":1}'))).toEqual(["SC_LINK_MALFORMED"]);
    expect(codes(parseLinkLocatorJcs('{"page":1}'))).toEqual([]);
    expect(parseLinkLocatorJcs('{"page":1}')).toEqual({ ok: true, value: { page: 1 } });
  });

  it("sc6-never-throws-malformed", () => {
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    for (const input of [null, undefined, 42, "x", [], cyclic] as const) {
      let linkResult: Result<Link> | undefined;
      let locatorResult: Result<unknown> | undefined;
      let jcsResult: Result<unknown> | undefined;
      expect(() => {
        linkResult = buildLink(input as never);
        locatorResult = linkLocatorOf(input);
        jcsResult = parseLinkLocatorJcs(input);
      }).not.toThrow();
      expect(codes(linkResult!)).toEqual(["SC_LINK_MALFORMED"]);
      expect(codes(locatorResult!)).toEqual(["SC_LINK_MALFORMED"]);
      expect(codes(jcsResult!)).toEqual(["SC_LINK_MALFORMED"]);
    }
  });
});
