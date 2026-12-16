import { describe, expect, it } from "vitest";
import { hoverFor } from "../../src/diagram-pivot/hover-project.js";
import { canonicalBytes } from "../../src/ontology-guardian/canonical.js";
type AnyDoc = Record<string, any>;
const el = (entity: string, name = ""): AnyDoc => ({ entity, type: "box", name });
const entry = (fields: AnyDoc, provenance: AnyDoc): AnyDoc => ({ subject: "entity/ent-1", kind: "entity", fields, provenance });
const P = (origin = "tool-file", at?: string): AnyDoc => ({ origin, ...(at ? { at } : {}) });
const docWith = (e: AnyDoc, name = "First"): AnyDoc => ({ elements: [el("ent-1", name), el("ent-2")], views: [{ view: "view-main", nodes: [{ occurrence: "occ-1", entity: "ent-1" }] }], metadata: [e] });
const bytesOf = (v: unknown): number => new TextEncoder().encode(canonicalBytes(v)).length;
const hover = (doc: unknown, locale?: string): AnyDoc => hoverFor(doc as AnyDoc, "view-main", "occ-1", locale) as AnyDoc;
const cps = (v: string): string[] => Array.from(v);
const wellFormed = (v: string): boolean => {
  for (let i = 0; i < v.length; i += 1) { const unit = v.charCodeAt(i);
    if (unit >= 0xd800 && unit <= 0xdbff) { const next = v.charCodeAt(i + 1); if (!(next >= 0xdc00 && next <= 0xdfff)) return false; i += 1; }
    else if (unit >= 0xdc00 && unit <= 0xdfff) return false; }
  return true;
};
const T1 = "2026-01-02T00:00:00Z"; const T9 = "2026-01-09T00:00:00Z";
describe("MH3 review round 1", () => {
  it("r1_2049-byte candidate must lose a description code point, not just flip the truncated flag", () => {
    const boundary = (titleLen: number): AnyDoc => docWith(entry({ description: [{ text: "x".repeat(480) }] }, { "description#,0": P() }), "N".repeat(titleLen));
    const probe = hover(boundary(1));
    expect(probe.truncated).toBe(false); expect(cps(probe.description as string)).toHaveLength(480);
    const titleLen = 1 + (2049 - bytesOf(probe));
    expect(bytesOf({ ...probe, title: "N".repeat(titleLen) })).toBe(2049);
    const payload = hover(boundary(titleLen));
    expect(payload.truncated).toBe(true); expect(bytesOf(payload)).toBe(2047);
    expect(cps(payload.description as string)).toHaveLength(479); expect(payload.title).toBe("N".repeat(titleLen));
  });
  it("r1_escape-heavy candidate trims to the exact surviving prefix of whole code points", () => {
    const text = `${"\u0001".repeat(260)}${"😀".repeat(160)}${"\"\\\n".repeat(20)}`;
    const source = cps(text); expect(source).toHaveLength(480);
    const payload = hover(docWith(entry({ description: [{ text }] }, { "description#,0": P() })));
    const kept = cps(payload.description as string);
    expect(payload.truncated).toBe(true); expect(bytesOf(payload)).toBeLessThanOrEqual(2048);
    expect(source.slice(0, kept.length).join("")).toBe(payload.description); expect(kept.length).toBeLessThan(480);
    expect(wellFormed(payload.description as string)).toBe(true);
    expect(bytesOf({ ...payload, description: source.slice(0, kept.length + 1).join("") })).toBeGreaterThan(2048);
    expect(JSON.parse(canonicalBytes(payload))).toEqual(payload);
  });
  it("r1_tied and dateless provenance lines are permutation-invariant with distinct origins", () => {
    const variants = (description: AnyDoc, alias: AnyDoc): AnyDoc[] => [
      entry({ description: [{ text: "Notes" }], alias: "Alpha" }, { "description#,0": description, alias }),
      entry({ alias: "Alpha", description: [{ text: "Notes" }] }, { alias, "description#,0": description }),
    ];
    for (const c of variants(P("tool-file", T1), P("manual", T1))) expect(hover(docWith(c)).provenance).toBe(`manual ${T1}`);
    for (const c of variants(P("tool-file"), P("manual"))) expect(hover(docWith(c)).provenance).toBe("manual");
    for (const c of variants(P("manual", T9), P("web-export", T1))) expect(hover(docWith(c)).provenance).toBe(`manual ${T9}`);
  });
  it("r3_nameless element fixture yields a string name so the helper type-checks, and its title falls back to the type", () => {
    const nameless = { elements: [el("ent-1")], views: [{ view: "view-main", nodes: [{ occurrence: "occ-1", entity: "ent-1" }] }], metadata: [entry({ description: [{ text: "Notes" }] }, { "description#,0": P() })] };
    expect(el("ent-1").name).toBe("");
    expect(hover(nameless)).toMatchObject({ described: true, title: "box", description: "Notes", provenance: "tool-file", truncated: false });
  });
});
