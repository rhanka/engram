import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { METAMODEL_DIAGNOSTIC_CODES } from "../../src/metamodel/diagnostics.js";
import { VALID_LINEAGES } from "../../src/metamodel/validate-common.js";
import {
  THIRD_PARTY_DOMAIN_MAX_LENGTH,
  THIRD_PARTY_LINEAGE_MAX_LENGTH,
  THIRD_PARTY_LINEAGE_RE,
  THIRD_PARTY_PUBLISHER_MAX_LENGTH,
} from "../../src/lineage-registry/third-party/contracts.js";
import { THIRD_PARTY_DIAGNOSTIC_CODES } from "../../src/lineage-registry/third-party/diagnostics.js";
import {
  BUILTIN_LINEAGE_IDS,
  THIRD_PARTY_RESERVED_DOMAIN_TOKENS,
  THIRD_PARTY_RESERVED_PUBLISHER_TOKENS,
  THIRD_PARTY_SPOOF_PUBLISHER_PREFIXES,
  checkImportAliasShadow,
  isBuiltinLineageId,
  isReservedPublisherToken,
  isThirdPartyLineageId,
  validateThirdPartyLineageId,
} from "../../src/lineage-registry/third-party/identity.js";

const identityUrl = new URL("../../src/lineage-registry/third-party/identity.ts", import.meta.url);

function codeOf(raw: unknown, options?: Parameters<typeof validateThirdPartyLineageId>[1]): string {
  const result = validateThirdPartyLineageId(raw, options);
  return result.ok ? "ok" : result.diagnostic.code;
}

function countedLines(text: string): number {
  let inBlock = false;
  let count = 0;
  for (const rawLine of text.split("\n")) {
    const line = rawLine.trim();
    if (inBlock) {
      if (line.includes("*/")) inBlock = false;
      continue;
    }
    if (line === "" || line.startsWith("//")) continue;
    if (line.startsWith("/*")) {
      if (!line.includes("*/")) inBlock = true;
      continue;
    }
    count += 1;
  }
  return count;
}

describe("third-party lineage TP-1 identity and reserved names", () => {
  it("accepts valid ext.<publisher>.<domain> identifiers and returns their parsed segments", () => {
    for (const id of ["ext.sentropic-ds.ui", "ext.sentropic.ecosystem", "ext.acme.ui-kit", "ext.ab.x", "ext.p4.d2"]) {
      const result = validateThirdPartyLineageId(id);
      expect(result.ok, id).toBe(true);
      expect(isThirdPartyLineageId(id)).toBe(true);
    }
    const parsed = validateThirdPartyLineageId("ext.sentropic-ds.ui");
    expect(parsed).toEqual({ ok: true, lineage: "ext.sentropic-ds.ui", publisherId: "sentropic-ds", domain: "ui" });
    expect(Object.isFrozen(parsed)).toBe(true);
  });

  it("refuses the four built-in lineages and any identifier lacking the ext. prefix as a built-in collision", () => {
    expect([...BUILTIN_LINEAGE_IDS]).toEqual([...VALID_LINEAGES]);
    for (const id of ["archi", "h2a", "track", "engram"]) {
      expect(isBuiltinLineageId(id)).toBe(true);
      const result = validateThirdPartyLineageId(id);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.diagnostic).toMatchObject({
          code: "MM_TP_LINEAGE_COLLISION_BUILTIN",
          severity: "error",
          path: "lineage",
          lineage: id,
        });
        expect(Object.isFrozen(result.diagnostic)).toBe(true);
      }
    }
    for (const id of ["sentropic-ds", "sentropic.ui", "Ext.acme.ui", "ext", "", "x.ext.acme.ui", " ext.acme.ui"]) {
      expect(codeOf(id), id).toBe("MM_TP_LINEAGE_COLLISION_BUILTIN");
    }
    expect(isBuiltinLineageId("ext.acme.ui")).toBe(false);
    expect(isBuiltinLineageId("ARCHI")).toBe(false);
  });

  it("refuses non-string input and every shape outside THIRD_PARTY_LINEAGE_RE as invalid syntax", () => {
    for (const raw of [undefined, null, 42, {}, ["ext.acme.ui"], Symbol("ext.acme.ui")]) {
      expect(codeOf(raw)).toBe("MM_TP_LINEAGE_INVALID_SYNTAX");
    }
    for (const id of [
      "ext.acme",
      "ext.acme.ui.extra",
      "ext.a.ui",
      "ext.1acme.ui",
      "ext.acme.1ui",
      "ext.Acme.ui",
      "ext.acme--x.ui",
      "ext.acme-.ui",
      "ext.acme.ui-",
      "ext.acme_x.ui",
      "ext.acme:x.ui",
      "ext.acme/x.ui",
      "ext.acme.u\\i",
      "ext.acme@x.ui",
      "ext.acme#x.ui",
      "ext.acme.u\u0000i",
      "ext.acme.ui ",
      "ext.acme.ui\n",
      "ext.acme.u\ti",
      "ext..ui",
    ]) {
      expect(codeOf(id), JSON.stringify(id)).toBe("MM_TP_LINEAGE_INVALID_SYNTAX");
    }
  });

  it("refuses Unicode homoglyphs and non-NFC input without coercion", () => {
    const cyrillicA = "\u0430";
    const fullwidthE = "\uff45";
    expect(codeOf(`ext.${cyrillicA}cme.ui`)).toBe("MM_TP_LINEAGE_INVALID_SYNTAX");
    expect(codeOf(`ext.acme.u${"\u0131"}`)).toBe("MM_TP_LINEAGE_INVALID_SYNTAX");
    expect(codeOf(`ext.${fullwidthE}ngram.ui`)).toBe("MM_TP_LINEAGE_INVALID_SYNTAX");
    expect(codeOf("ext.acme.ui\u200b")).toBe("MM_TP_LINEAGE_INVALID_SYNTAX");
    const decomposed = "ext.acme.cafe\u0301";
    expect(decomposed).not.toBe(decomposed.normalize("NFC"));
    expect(codeOf(decomposed)).toBe("MM_TP_LINEAGE_INVALID_SYNTAX");
    expect(codeOf("ext.acme.caf\u00e9")).toBe("MM_TP_LINEAGE_INVALID_SYNTAX");
    expect(codeOf(`${"\u0435"}xt.acme.ui`)).toBe("MM_TP_LINEAGE_COLLISION_BUILTIN");
  });

  it("enforces length bounds via the exported constants where the regex alone does not", () => {
    expect(THIRD_PARTY_PUBLISHER_MAX_LENGTH).toBe(32);
    expect(THIRD_PARTY_LINEAGE_MAX_LENGTH).toBe(96);
    const publisher32 = "abcdefghij-abcdefghij-abcdefghij";
    expect(publisher32).toHaveLength(32);
    expect(codeOf(`ext.${publisher32}.ui`)).toBe("ok");
    const publisher33 = `${publisher32}x`;
    expect(THIRD_PARTY_LINEAGE_RE.test(`ext.${publisher33}.ui`)).toBe(true);
    expect(codeOf(`ext.${publisher33}.ui`)).toBe("MM_TP_LINEAGE_INVALID_SYNTAX");

    const domain32 = "abcdefghij-abcdefghij-abcdefghij";
    expect(domain32).toHaveLength(THIRD_PARTY_DOMAIN_MAX_LENGTH);
    expect(codeOf(`ext.acme.${domain32}`)).toBe("ok");
    const domain33 = "abcdefghij-abcdefghij-abcdefghijk";
    expect(domain33).toHaveLength(THIRD_PARTY_DOMAIN_MAX_LENGTH + 1);
    expect(THIRD_PARTY_LINEAGE_RE.test(`ext.acme.${domain33}`)).toBe(true);
    expect(codeOf(`ext.acme.${domain33}`)).toBe("MM_TP_LINEAGE_INVALID_SYNTAX");

    const longId = `ext.acme.${"ab-".repeat(40)}z`;
    expect(longId.length).toBeGreaterThan(96);
    expect(THIRD_PARTY_LINEAGE_RE.test(longId)).toBe(true);
    expect(codeOf(longId)).toBe("MM_TP_LINEAGE_INVALID_SYNTAX");
    const huge = `ext.acme.${"a".repeat(2 ** 20)}`;
    const refused = validateThirdPartyLineageId(huge);
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.diagnostic.subject.length).toBeLessThanOrEqual(THIRD_PARTY_LINEAGE_MAX_LENGTH + 1);
  });

  it("refuses every reserved publisher token verbatim", () => {
    expect(THIRD_PARTY_RESERVED_PUBLISHER_TOKENS).toEqual(expect.arrayContaining([
      "archi", "archimate", "h2a", "track", "trk", "engram", "eng", "graphify", "mem", "memory", "hrn", "rpk",
      "dia", "mech", "d2d", "system", "core", "meta", "metamodel", "bridge", "bridges", "internal", "builtin",
      "default", "global", "local", "root", "admin", "owner", "control", "mandate", "registry", "catalog",
      "catalogue", "public", "private", "ext", "self", "test", "tests", "example", "sample", "mock", "stub",
      "null", "undefined", "true", "false", "prototype", "constructor", "proto", "tostring", "valueof",
    ]));
    expect(THIRD_PARTY_RESERVED_PUBLISHER_TOKENS).toHaveLength(53);
    for (const token of THIRD_PARTY_RESERVED_PUBLISHER_TOKENS) {
      expect(isReservedPublisherToken(token), token).toBe(true);
      const result = validateThirdPartyLineageId(`ext.${token}.ui`);
      expect(result.ok, token).toBe(false);
      if (!result.ok) {
        expect(result.diagnostic.code).toBe("MM_TP_LINEAGE_RESERVED_NAME");
        expect(result.diagnostic.path).toBe("lineage");
      }
    }
  });

  it("refuses reserved publisher tokens after stripping hyphens/digits and folding 0->o, 1->l|i, 3->e, 5->s", () => {
    for (const publisher of [
      "arch1", "archi2", "ar-chi", "engram2", "engr-am3", "eng-ram", "c0re", "pr0t0", "t3st5", "te-st", "sy5tem",
      "interna1", "g1oba1", "r00t", "nu11", "h2-a", "h2a2", "d2-d", "tra-ck9", "m3m0ry", "adm1n", "s3lf",
      "examp1e", "va1ue0f", "t0str1ng",
    ]) {
      expect(isReservedPublisherToken(publisher), publisher).toBe(true);
      expect(codeOf(`ext.${publisher}.ui`), publisher).toBe("MM_TP_LINEAGE_RESERVED_NAME");
    }
    for (const publisher of ["sentropic", "sentropic-ds", "acme", "archive", "tracker", "engrave", "coreo", "memos"]) {
      expect(isReservedPublisherToken(publisher), publisher).toBe(false);
    }
  });

  it("refuses spoof prefixes archi-*, engram-*, track-*, h2a-* unless the publisher is explicitly chartered", () => {
    expect([...THIRD_PARTY_SPOOF_PUBLISHER_PREFIXES]).toEqual(["archi", "engram", "track", "h2a"]);
    for (const publisher of ["archi-ui", "engram-ui", "track-x", "h2a-labs", "arch1-ui", "en-gram-ui", "engram5-ui", "h2-a-x"]) {
      expect(codeOf(`ext.${publisher}.ui`), publisher).toBe("MM_TP_LINEAGE_RESERVED_NAME");
    }
    const chartered = { charteredPublisherIds: ["engram-ui"] };
    expect(codeOf("ext.engram-ui.widgets", chartered)).toBe("ok");
    expect(codeOf("ext.archi-ui.widgets", chartered)).toBe("MM_TP_LINEAGE_RESERVED_NAME");
    expect(codeOf("ext.engram.widgets", { charteredPublisherIds: ["engram"] })).toBe("MM_TP_LINEAGE_RESERVED_NAME");
    expect(codeOf("ext.sentropic.ui")).toBe("ok");
    expect(codeOf("ext.sentropic-ds.ui")).toBe("ok");
  });

  it("refuses reserved domain tokens verbatim", () => {
    expect([...THIRD_PARTY_RESERVED_DOMAIN_TOKENS]).toEqual([
      "internal", "admin", "bridge", "bridges", "registry", "catalog", "meta", "root", "default", "all", "latest",
    ]);
    for (const domain of THIRD_PARTY_RESERVED_DOMAIN_TOKENS) {
      expect(codeOf(`ext.acme.${domain}`), domain).toBe("MM_TP_LINEAGE_RESERVED_NAME");
    }
    expect(codeOf("ext.acme.ui-bridge")).toBe("ok");
    expect(codeOf("ext.acme.catalogs")).toBe("ok");
  });

  it("refuses an importAlias that shadows a built-in lineage while pinning a different lineage", () => {
    const shadow = checkImportAliasShadow("archi", "ext.acme.ui", 2);
    expect(shadow).toMatchObject({
      code: "MM_TP_IMPORT_ALIAS_SHADOW",
      severity: "error",
      path: "composed_lineage_pins[2].importAlias",
      lineage: "ext.acme.ui",
      subject: "archi",
    });
    expect(Object.isFrozen(shadow)).toBe(true);
    expect(checkImportAliasShadow("engram", "track", 0)?.code).toBe("MM_TP_IMPORT_ALIAS_SHADOW");
    expect(checkImportAliasShadow("archi", "archi", 0)).toBeNull();
    expect(checkImportAliasShadow("ui", "ext.acme.ui", 0)).toBeNull();
    expect(checkImportAliasShadow("acme", "engram", 1)).toBeNull();
  });

  it("emits only TP-0 diagnostic codes and leaves the 40 metamodel codes untouched", () => {
    expect(METAMODEL_DIAGNOSTIC_CODES).toHaveLength(40);
    const emitted = new Set<string>();
    for (const raw of ["archi", 7, "ext.acme", "ext.core.ui", "ext.acme.ui"]) {
      const result = validateThirdPartyLineageId(raw);
      if (!result.ok) emitted.add(result.diagnostic.code);
    }
    emitted.add(checkImportAliasShadow("h2a", "ext.acme.ui", 0)!.code);
    for (const code of emitted) expect(THIRD_PARTY_DIAGNOSTIC_CODES).toContain(code);
    expect(emitted.size).toBe(4);
  });

  it("keeps identity.ts within the 150 counted-line cap and free of dynamic loading", () => {
    const text = readFileSync(identityUrl, "utf8");
    expect(countedLines(text)).toBeLessThanOrEqual(150);
    expect(text).not.toMatch(/\bimport\s*\(|\brequire\s*\(|\beval\s*\(|new\s+Function\b/);
    expect(text).not.toMatch(/\.trim\(\)|\.toLowerCase\(\)/);
  });
});
