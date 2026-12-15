// Hostile-input tests for reference-standard@1 mapping composition (lot N4 fix r1).
import { describe, expect, it } from "vitest";
import { digestOfPreimage } from "../../src/ontology-guardian/canonical.js";
import { composeMappings } from "../../src/refstd/compose.js";
import { composeMatch } from "../../src/refstd/compose-table.js";
import type { MappingMatch, MappingRow } from "../../src/refstd/mapping-types.js";

const CORE = digestOfPreimage({ kind: "synthetic-core", rev: 1 });
const REG = digestOfPreimage({ kind: "synthetic-registry", rev: 1 });

const oc = (id: string, org: string, core: string, match: MappingMatch): MappingRow => ({
  id, org_ref: org, reference_ref: core, reference_standard: "sector-core", reference_version: "1.0",
  match, basis: "structure", note: "",
});
const br = (id: string, core: string, ref: string, match: MappingMatch): MappingRow => ({
  id, org_ref: core, reference_ref: ref, reference_standard: "std-alpha", reference_version: "2.0",
  match, basis: "structure", note: "",
});
const dir = (id: string, org: string, ref: string, match: MappingMatch): MappingRow => ({
  id, org_ref: org, reference_ref: ref, reference_standard: "std-alpha", reference_version: "2.0",
  match, basis: "expert", note: "direct",
});

describe("refstd/compose hostile-input hardening (N4)", () => {
  it("reads every input field at most once across orgToCore, bridge, pins, options, and rows", () => {
    const counts: Record<string, number> = {};
    const track = <T extends Record<string, unknown>>(pfx: string, src: T): T => {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(src)) {
        Object.defineProperty(out, k, {
          enumerable: true,
          get() { counts[`${pfx}.${k}`] = (counts[`${pfx}.${k}`] ?? 0) + 1; return v; },
        });
      }
      return out as T;
    };
    const res = composeMappings(
      track("oc", { coreDigest: CORE, rows: [track("ocr", oc("oc-1", "org:a", "core:1", "same"))] }),
      track("br", {
        coreDigest: CORE,
        registryDigest: REG,
        pinnedReleases: [track("pin", { standard: "std-alpha", version: "2.0" })],
        rows: [track("brr", br("b-1", "core:1", "ext:1", "same"))],
      }),
      track("opt", { expectedCoreDigest: CORE, expectedRegistryDigest: REG, direct: [track("dr", dir("d-1", "org:a", "ext:1", "same"))] }),
    );
    expect(res.ok).toBe(true);
    expect(Object.keys(counts).length).toBeGreaterThan(20);
    expect(Object.values(counts).every((n) => n === 1)).toBe(true);
  });

  it("rejects non-enumerable and symbol extras on objects, rows, pins, options, and arrays", () => {
    const nonEnumRow = oc("oc-1", "org:a", "core:1", "same");
    Object.defineProperty(nonEnumRow, "hidden", { value: 1, enumerable: false });
    const r1 = composeMappings({ coreDigest: CORE, rows: [nonEnumRow] }, { coreDigest: CORE, registryDigest: REG, rows: [] });
    expect(r1.ok).toBe(false);
    expect(r1.rows).toEqual([]);

    const symOc: Record<PropertyKey, unknown> = { coreDigest: CORE, rows: [] };
    symOc[Symbol("extra")] = 1;
    expect(composeMappings(symOc as unknown as { coreDigest: string; rows: [] }, { coreDigest: CORE, registryDigest: REG, rows: [] }).ok).toBe(false);

    const symArr: MappingRow[] & Record<PropertyKey, unknown> = [br("b-1", "core:1", "ext:1", "same")];
    symArr[Symbol("tag")] = true;
    const rArr = composeMappings({ coreDigest: CORE, rows: [oc("oc-1", "org:a", "core:1", "same")] }, { coreDigest: CORE, registryDigest: REG, rows: symArr });
    expect(rArr.ok).toBe(false);
    expect(rArr.rows).toEqual([]);

    const hiddenOpt: Record<string, unknown> = { expectedCoreDigest: CORE };
    Object.defineProperty(hiddenOpt, "sneak", { value: 1, enumerable: false });
    expect(composeMappings({ coreDigest: CORE, rows: [] }, { coreDigest: CORE, registryDigest: REG, rows: [] }, hiddenOpt).ok).toBe(false);

    const symPin: Record<PropertyKey, unknown> = { standard: "std-alpha", version: "2.0" };
    symPin[Symbol("s")] = 1;
    const rPin = composeMappings(
      { coreDigest: CORE, rows: [oc("oc-1", "org:a", "core:1", "same")] },
      { coreDigest: CORE, registryDigest: REG, pinnedReleases: [symPin as unknown as { standard: string; version: string }], rows: [br("b-1", "core:1", "ext:1", "same")] },
    );
    expect(rPin.ok).toBe(false);
    expect(rPin.rows).toEqual([]);
  });

  it("never throws on throwing proxies or symbols and always returns fresh copies", () => {
    const trapProxy = new Proxy({}, { ownKeys() { throw new Error("proxy-trap"); } });
    expect(composeMatch(Symbol("x"), trapProxy).ok).toBe(false);
    const pRes = composeMappings(trapProxy as unknown as { coreDigest: string; rows: [] }, { coreDigest: CORE, registryDigest: REG, rows: [] });
    expect(pRes.ok).toBe(false);
    expect(pRes.rows).toEqual([]);

    const f1 = composeMappings(null as unknown as { coreDigest: string; rows: [] }, { coreDigest: CORE, registryDigest: REG, rows: [] });
    const f2 = composeMappings(null as unknown as { coreDigest: string; rows: [] }, { coreDigest: CORE, registryDigest: REG, rows: [] });
    expect(f1.summary).not.toBe(f2.summary);
    expect(f1.rows).not.toBe(f2.rows);
    expect(f1.diagnostics).not.toBe(f2.diagnostics);

    const ocIn = { coreDigest: CORE, rows: [oc("oc-1", "org:a", "core:1", "same")] };
    const brIn = { coreDigest: CORE, registryDigest: REG, rows: [br("b-1", "core:1", "ext:1", "same")] };
    const s1 = composeMappings(ocIn, brIn);
    (s1.rows as MappingRow[]).length = 0;
    const s2 = composeMappings(ocIn, brIn);
    expect(s2.rows).toHaveLength(1);
    expect(s1.summary).not.toBe(s2.summary);
  });
});
