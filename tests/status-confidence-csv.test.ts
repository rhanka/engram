// Lot SC8: the CSV carrier — annotation and link tables, RFC 4180 quoting, boundary-specific header rules (§SC8).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseAnnotation } from "../src/status-confidence/annotation-parse.js";
import type { AnnotationRecord } from "../src/status-confidence/annotation.js";
import { annotationsToCsv, csvToAnnotations, csvToLinks, linksToCsv } from "../src/status-confidence/csv.js";
import type { Result } from "../src/status-confidence/diagnostics.js";
import type { Link, LinkValidationContext } from "../src/status-confidence/link-id.js";
import { buildLink } from "../src/status-confidence/links.js";
import { loadVocabulary, type VocabularyDoc } from "../src/status-confidence/vocabulary.js";

const fixture = (name: string): Record<string, unknown> => JSON.parse(readFileSync(new URL(`./fixtures/status-confidence/${name}`, import.meta.url), "utf8")) as Record<string, unknown>;
const codes = (r: Result<unknown>): readonly string[] => (r.ok ? [] : r.diagnostics.map((d) => d.code));
const value = <T>(r: Result<T>): T => {
  if (!r.ok) throw new Error(`refused: ${codes(r).join(",")}`);
  return r.value;
};
const vocab = (): VocabularyDoc => value(loadVocabulary(fixture("F-vocab.json")));
const F = fixture("F-links.json");
const ctx = F.ctx as LinkValidationContext;
const builtLink = (raw: unknown, citationId?: string): Link => value(buildLink({ ctx, citationId, link: raw as Omit<Link, "id"> }));
const internal = builtLink(F.internal);
const external = builtLink(F.external);
const sourceCase = F.source as Record<string, unknown>;
const source = builtLink(sourceCase.link, sourceCase.citationId as string);
const twinA = builtLink(F.twinA);
const twinB = builtLink(F.twinB);
const ann = (over: Record<string, unknown> = {}): AnnotationRecord => value(parseAnnotation({ ...fixture("F-annotation.json"), ...over }, vocab()));
const occurrence = (): AnnotationRecord => value(parseAnnotation(fixture("F-annotation-occurrence.json"), vocab()));
const lines = (csv: string): readonly string[] => csv.trimEnd().split("\r\n");
const quote = (text: string): string => `"${text.replaceAll('"', '""')}"`;
const ANN_HEADER = "subject_type,subject_id,subject_key,revision,context_jcs,axes_jcs";
const LINK_HEADER = "id,kind,rel,target,label,source_id,citation_id,ontology,registry,locator_jcs";

describe("csv annotations", () => {
  it("row-per-revision", () => {
    const csv = value(annotationsToCsv([ann({ revision: 2 }), ann({ revision: 3 }), occurrence()]));
    const rows = lines(csv);
    expect(rows[0]).toBe(ANN_HEADER);
    expect(rows).toHaveLength(4);
    expect(rows.slice(1).map((row) => row.split(",")[3])).toEqual(["2", "3", "1"]);
  });

  it("annotations-roundtrip", () => {
    const records = [ann(), ann({ revision: 3 }), occurrence()];
    expect(value(csvToAnnotations(value(annotationsToCsv(records)), vocab()))).toEqual(records);
  });

  it("quotes-jcs", () => {
    const quoted = ann({ context: '{"k":"a,b \\"c\\""}' });
    const csv = value(annotationsToCsv([quoted]));
    const row = lines(csv)[1]!;
    expect(row.startsWith("view,VIEW-1,view/VIEW-1,2,")).toBe(true);
    expect(row).toContain(quote(quoted.contextJcs));
    expect(value(csvToAnnotations(csv, vocab()))[0]!.contextJcs).toBe(quoted.contextJcs);
  });

  it("refuses-no-header", () => {
    expect(codes(csvToAnnotations("", vocab()))).toEqual(["SC_CSV_HEADER"]);
    expect(codes(csvToLinks("", ctx))).toEqual(["SC_CSV_HEADER"]);
    expect(codes(csvToAnnotations("view,VIEW-1,view/VIEW-1,2,a,b\r\n", vocab()))).toEqual(["SC_CSV_HEADER"]);
  });

  it("refuses-duplicate-header-column", () => {
    const header = "subject_type,subject_type,subject_key,revision,context_jcs,axes_jcs";
    expect(codes(csvToAnnotations(`${header}\r\nview,VIEW-1,view/VIEW-1,2,{},{}`, vocab()))).toEqual(["SC_CSV_DUPLICATE_KEY"]);
    const renamed = "subject_type,subject_id,subject_key,revision,context_jcs,axes_jcs ";
    expect(codes(csvToAnnotations(`${renamed}\r\nview,VIEW-1,view/VIEW-1,2,{},{}`, vocab()))).toEqual(["SC_CSV_HEADER"]);
  });

  it("header-not-json-scanned", () => {
    const row = 'view,VIEW-1,view/VIEW-1,2,"{}","{""scope"":{""value"":""general""},""scope"":{""value"":""single""}}"';
    expect(codes(csvToAnnotations(`${ANN_HEADER}\r\n${row}`, vocab()))).toEqual(["SC_ANN_DUPLICATE_AXIS"]);
    const contextDup = 'view,VIEW-1,view/VIEW-1,2,"{""k"":1,""k"":2}","{}"';
    expect(codes(csvToAnnotations(`${ANN_HEADER}\r\n${contextDup}`, vocab()))).toEqual(["SC_ANN_DUPLICATE_KEY"]);
  });
});

describe("csv links", () => {
  it("row-per-link", () => {
    const rows = lines(value(linksToCsv([internal, external, source], ctx)));
    expect(rows[0]).toBe(LINK_HEADER);
    expect(rows).toHaveLength(4);
    expect(rows.slice(1).map((row) => row.split(",")[1])).toEqual(["internal", "external", "external"]);
  });

  it("links-roundtrip", () => {
    const links = [internal, external, source];
    expect(value(csvToLinks(value(linksToCsv(links, ctx)), ctx))).toEqual(links);
  });

  it("link-csv-preserves-source-id", () => {
    const csv = value(linksToCsv([external], ctx));
    expect(lines(csv)[1]!.split(",")[5]).toBe("SRC-1");
    expect(value(csvToLinks(csv, ctx))[0]!.sourceId).toBe("SRC-1");
  });

  it("link-csv-source-association-roundtrip", () => {
    const csv = value(linksToCsv([twinA, twinB], ctx));
    expect(lines(csv)).toHaveLength(3);
    const back = value(csvToLinks(csv, ctx));
    expect(back).toEqual([twinA, twinB]);
    expect(back.map((link) => link.sourceId)).toEqual(["SRC-A", "SRC-B"]);
    expect(new Set(back.map((link) => link.id)).size).toBe(2);
  });

  it("link-csv-refuses-missing-source-id", () => {
    const csv = value(linksToCsv([internal], ctx));
    expect(codes(csvToLinks(csv.replace(",SRC-1,", ",,"), ctx))).toEqual(["SC_CSV_ROW"]);
    expect(codes(csvToLinks(value(linksToCsv([source], ctx)).replace(",SRC-1,", ",,"), ctx))).toEqual(["SC_CSV_ROW"]);
  });

  it("source-csv-keeps-citation-id", () => {
    const csv = value(linksToCsv([source], ctx));
    const row = lines(csv)[1]!.split(",");
    expect(row[0]).toBe("CIT-1");
    expect(row[6]).toBe("CIT-1");
    expect(value(csvToLinks(csv, ctx))[0]).toEqual(source);
  });

  it("link-csv-refuses-id-mismatch", () => {
    const csv = value(linksToCsv([internal], ctx));
    expect(codes(csvToLinks(csv.replace(/^link-[0-9a-f]{20}/m, `link-${"0".repeat(20)}`), ctx))).toEqual(["SC_CSV_ID_MISMATCH"]);
    const sourceTampered = value(linksToCsv([source], ctx)).replace(/^CIT-1/m, "CIT-9");
    expect(codes(csvToLinks(sourceTampered, ctx))).toEqual(["SC_CSV_ID_MISMATCH"]);
  });

  it("link-csv-refuses-ctx-mismatch", () => {
    const csv = value(linksToCsv([internal], ctx));
    expect(codes(csvToLinks(csv, { ...ctx, registry: "engram.test/other" }))).toEqual(["SC_CSV_CTX_MISMATCH"]);
  });

  it("link-csv-revalidates-host", () => {
    const csv = value(linksToCsv([external], ctx));
    expect(codes(csvToLinks(csv, { ...ctx, allowedHosts: ["other.example"] }))).toEqual(["SC_LINK_HOST"]);
    expect(codes(csvToLinks(csv, ctx))).toEqual([]);
  });

  it("refuses-duplicate-header-column-links", () => {
    expect(codes(csvToLinks("id,kind,rel,target,label,source_id,source_id,citation_id,ontology,registry,locator_jcs\r\n", ctx))).toEqual(["SC_CSV_DUPLICATE_KEY"]);
  });
});

describe("csv boundaries", () => {
  it("sc8-never-throws-malformed", () => {
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    for (const input of [null, undefined, 42, {}, cyclic] as const) {
      const results: Result<unknown>[] = [];
      expect(() => {
        results.push(annotationsToCsv(input as never), csvToAnnotations(input as never, vocab()));
        results.push(linksToCsv(input as never, ctx), csvToLinks(input as never, ctx));
      }).not.toThrow();
      for (const result of results) expect(codes(result)).toEqual(["SC_CSV_MALFORMED"]);
    }
    // "x" is text, so the CSV rules judge it, not the malformed rule: a header of one named column.
    expect([codes(csvToAnnotations("x", vocab())), codes(csvToLinks("x", ctx))]).toEqual([["SC_CSV_HEADER"], ["SC_CSV_HEADER"]]);
    expect(codes(csvToAnnotations([] as never, vocab()))).toEqual(["SC_CSV_MALFORMED"]);
    expect([annotationsToCsv([]), linksToCsv([], ctx)].map((r) => r.ok)).toEqual([true, true]);
  });

  // fix r1: every witness below is the reviewer's concrete call, refused rather than thrown or silently normalised.
  it("r1_context-getter-never-throws", () => expect(codes(linksToCsv([], { get ontology(): string { throw new Error("boom"); }, registry: "engram.test/registry" } as never))).toEqual(["SC_CSV_MALFORMED"]));
  it("r1_closing-quote-suffix-refused", () => expect(codes(csvToAnnotations('"subject_"type,subject_id,subject_key,revision,context_jcs,axes_jcs', vocab()))).toEqual(["SC_CSV_MALFORMED"]));
  it("r1_writer-refuses-inherited-entry", () => expect(codes(linksToCsv(Object.setPrototypeOf(new Array(1), [internal]) as never, ctx))).toEqual(["SC_CSV_MALFORMED"]));
  it("r1_writer-refuses-foreign-axis-discriminator", () => expect(codes(annotationsToCsv([{ ...ann(), axes: { scope: { axis: "authority", value: "general" } } }] as never))).toEqual(["SC_CSV_MALFORMED"]));
  it("r1_links-context-checked-without-rows", () => expect(codes(csvToLinks(LINK_HEADER, null as never))).toEqual(["SC_CSV_MALFORMED"]));
  it("r1_writer-refuses-missing-source-id", () => expect(codes(linksToCsv([{ ...internal, sourceId: undefined }] as never, ctx))).toEqual(["SC_LINK_SOURCE_MISSING"]));
  // fix r2: own means an own *data* descriptor, and an axis cell names its axis even when the key agrees.
  it("r2_writer-refuses-accessor-entry", () => expect(codes(linksToCsv(Object.defineProperty([], "0", { get: () => internal }) as never, ctx))).toEqual(["SC_CSV_MALFORMED"]));
  it("r2_writer-refuses-axis-without-discriminator", () => expect(codes(annotationsToCsv([{ ...ann(), axes: { scope: { value: "general" } } }] as never))).toEqual(["SC_CSV_MALFORMED"]));
});
