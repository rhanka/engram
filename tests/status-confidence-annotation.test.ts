// Lot SC2: typed subject keys — injective segment encoding (erratum E3) and its exact decode (§SC2).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Result } from "../src/status-confidence/diagnostics.js";
import { parseSubjectKey, subjectKeyOf } from "../src/status-confidence/annotation.js";
import * as annotationModule from "../src/status-confidence/annotation.js";

const codes = (r: Result<unknown>): readonly string[] => (r.ok ? [] : r.diagnostics.map((d) => d.code));
const fixture = (name: string): Record<string, unknown> =>
  JSON.parse(readFileSync(new URL(`./fixtures/status-confidence/${name}`, import.meta.url), "utf8")) as Record<string, unknown>;
const keyOf = (r: Result<string>): string => {
  if (!r.ok) throw new Error(`fixture key refused: ${codes(r).join(",")}`);
  return r.value;
};

describe("subjectKeyOf", () => {
  it("typed-key", () => {
    expect(keyOf(subjectKeyOf("document", "DOC-1"))).toBe("document/DOC-1");
    expect(keyOf(subjectKeyOf("diagram", "DIA-1"))).toBe("diagram/DIA-1");
    expect(keyOf(subjectKeyOf("view", "VIEW-1"))).toBe("view/VIEW-1");
    expect(keyOf(subjectKeyOf("entity", "ENT-1"))).toBe("entity/ENT-1");
    expect(keyOf(subjectKeyOf("relation", "REL-1"))).toBe("relation/REL-1");
  });

  it("occurrence-key", () => {
    const built = subjectKeyOf("occurrence", "ENT-1", { parent: "view/VIEW-1", kind: "entity", id: "ENT-1" });
    expect(keyOf(built)).toBe("view/VIEW-1/occurrence/entity/ENT-1");
    const byRelation = subjectKeyOf("occurrence", "REL-1", { parent: "view/VIEW-1", kind: "relation", id: "REL-1" });
    expect(keyOf(byRelation)).toBe("view/VIEW-1/occurrence/relation/REL-1");
    expect(codes(subjectKeyOf("occurrence", "ENT-1", { parent: "document/DOC-1", kind: "entity", id: "ENT-1" }))).toEqual([
      "SC_ANN_BAD_SUBJECT_KEY",
    ]);
    expect(codes(subjectKeyOf("occurrence", "ENT-1"))).toEqual(["SC_ANN_BAD_SUBJECT_KEY"]);
    expect(codes(subjectKeyOf("view", ""))).toEqual(["SC_ANN_BAD_SUBJECT_KEY"]);
  });

  it("subject-keys-injective-view-vs-occurrence", () => {
    const viewKey = keyOf(subjectKeyOf("view", "a/occurrence/entity/b"));
    const occurrenceKey = keyOf(subjectKeyOf("occurrence", "b", { parent: "view/a", kind: "entity", id: "b" }));
    expect(viewKey).toBe("view/a%2Foccurrence%2Fentity%2Fb");
    expect(occurrenceKey).toBe("view/a/occurrence/entity/b");
    expect(viewKey).not.toBe(occurrenceKey);
    expect(keyOf(subjectKeyOf("entity", "a/b"))).toBe("entity/a%2Fb");
    expect(keyOf(subjectKeyOf("entity", "a%2Fb"))).toBe("entity/a%252Fb");
    expect(keyOf(subjectKeyOf("entity", "a%b"))).toBe("entity/a%25b");
  });

  it("encode-decode-roundtrip-fixtures", () => {
    const view = fixture("F-annotation.json");
    const viewKey = keyOf(subjectKeyOf(view.subject_type as "view", view.subject_id as string));
    expect(parseSubjectKey(viewKey)).toEqual({ ok: true, value: { subjectType: "view", subjectId: "VIEW-1" } });
    const occ = fixture("F-annotation-occurrence.json");
    const occRaw = occ.occurrence as { parent: string; kind: "entity"; id: string };
    const occKey = keyOf(subjectKeyOf("occurrence", occ.subject_id as string, occRaw));
    expect(parseSubjectKey(occKey)).toEqual({
      ok: true,
      value: { subjectType: "occurrence", subjectId: "ENT-1", viewId: "VIEW-1", kind: "entity", occurrenceId: "ENT-1" },
    });
    for (const id of ["a/b", "a%b", "a%2Fb", "%2F", "x/y%z"]) {
      const parts = parseSubjectKey(keyOf(subjectKeyOf("entity", id)));
      expect(parts).toEqual({ ok: true, value: { subjectType: "entity", subjectId: id } });
    }
    expect(codes(parseSubjectKey("view/a/b"))).toEqual(["SC_ANN_BAD_SUBJECT_KEY"]);
    expect(codes(parseSubjectKey("view/%2G"))).toEqual(["SC_ANN_BAD_SUBJECT_KEY"]);
  });

  it("r1-segment-helpers-are-module-private", () => {
    const moduleRecord = annotationModule as unknown as Record<string, unknown>;
    expect(moduleRecord.encodeSubjectSegment).toBeUndefined();
    expect(moduleRecord.decodeSubjectSegment).toBeUndefined();
    expect(() => subjectKeyOf(null as unknown as "view", null as unknown as string)).not.toThrow();
  });

  it("r1-occurrence-ids-must-agree-nonempty-strings", () => {
    const parent = { parent: "view/a", kind: "entity" as const, id: "b" };
    expect(codes(subjectKeyOf("occurrence", "", parent))).toEqual(["SC_ANN_BAD_SUBJECT_KEY"]);
    expect(codes(subjectKeyOf("occurrence", "b", { ...parent, id: "" }))).toEqual(["SC_ANN_BAD_SUBJECT_KEY"]);
    expect(codes(subjectKeyOf("occurrence", 42 as unknown as string, parent))).toEqual(["SC_ANN_BAD_SUBJECT_KEY"]);
    expect(codes(subjectKeyOf("occurrence", "b", { ...parent, id: 42 as unknown as string }))).toEqual(["SC_ANN_BAD_SUBJECT_KEY"]);
    expect(codes(subjectKeyOf("occurrence", "x", parent))).toEqual(["SC_ANN_BAD_SUBJECT_KEY"]);
  });

  it("sc2-never-throws-malformed", () => {
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    const badKeys: readonly unknown[] = [null, undefined, 42, "x", [], cyclic, "", "view/", "entity", "view/%", "scent/X-1"];
    for (const input of badKeys) {
      let keyResult: Result<string> | undefined;
      let partsResult: Result<unknown> | undefined;
      expect(() => {
        keyResult = subjectKeyOf(input as "view", input as string);
        partsResult = parseSubjectKey(input);
      }).not.toThrow();
      if (input === "entity") expect(keyOf(keyResult!)).toBe("entity/entity");
      else expect(keyResult?.ok).toBe(false);
      if (input !== "entity") expect(codes(keyResult!)).toEqual(["SC_ANN_BAD_SUBJECT_KEY"]);
      expect(partsResult?.ok).toBe(false);
    }
  });
});
