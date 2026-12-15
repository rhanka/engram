// Lot SC8: the CSV carrier — one row per subject revision and one per link, RFC 4180, boundary-specific duplicate rules.
import { tryCanonicalBytes } from "../ontology-guardian/canonical.js";
import { isRecord } from "../profile-validate.js";
import { parseAnnotationText } from "./annotation-parse.js";
import { parseSubjectKey, subjectKeyOf, type AnnotationRecord } from "./annotation.js";
import { ok, refuse, refusal, type Result } from "./diagnostics.js";
import { acyclic, type Link, type LinkValidationContext } from "./link-id.js";
import { buildLink, parseLinkLocatorJcs } from "./links.js";
import type { VocabularyDoc } from "./vocabulary.js";

const ANN_HEADER = ["subject_type", "subject_id", "subject_key", "revision", "context_jcs", "axes_jcs"] as const;
const LINK_HEADER = ["id", "kind", "rel", "target", "label", "source_id", "citation_id", "ontology", "registry", "locator_jcs"] as const;
type Rows = readonly (readonly string[])[];
type Rec = Record<string, unknown>;
const malformed = (path: string, detail: string): Result<never> => refusal("SC_CSV_MALFORMED", path, detail);

/** §0: every boundary here turns a throw into its own malformed refusal; nothing escapes as an exception. */
const guarded = <T>(path: string, detail: string, run: () => Result<T>): Result<T> => {
  try { return run(); } catch { return malformed(path, detail); }
};

/** §SC8: the context is read inside `guarded`, so a throwing getter (or a junk context) refuses at every row count. */
const contextOk = (ctx: unknown): boolean => isRecord(ctx) && typeof ctx.ontology === "string" && typeof ctx.registry === "string";
const checkedContext = (ctx: unknown): Result<boolean> => guarded("ctx", "a validation context carries its ontology and registry", () => (contextOk(ctx) ? ok(true) : malformed("ctx", "a validation context carries its ontology and registry")));

/** RFC 4180: a cell carrying a quote, a comma or a line break is quoted and its quotes are doubled. */
function table(header: readonly string[], rows: Rows): string {
  const cell = (text: string): string => (/[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text);
  return `${[header, ...rows].map((row) => row.map(cell).join(",")).join("\r\n")}\r\n`;
}

/** RFC 4180 records: a quoted cell keeps its commas, CR/LF and doubled quotes; a stray or open quote is malformed. */
function parseTable(text: unknown): Result<Rows> {
  if (typeof text !== "string") return malformed("csv", "csv input is text");
  const quoted = /"((?:[^"]|"")*)"(?=[,\r\n]|$)/y;
  const records: string[][] = [];
  let record: string[] = [];
  let field = "";
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]!;
    if (char === '"') {
      if (field !== "") return malformed("csv", "a quote opens a cell, it never continues one");
      quoted.lastIndex = index;
      const match = quoted.exec(text);
      if (match === null) return malformed("csv", "a quoted cell ends at a delimiter, a record end or the end of text");
      field = match[1]!.replaceAll('""', '"');
      index += match[0].length - 1;
    } else if (char === "," || char === "\r" || char === "\n") {
      record.push(field); field = "";
      if (char === ",") continue;
      if (char === "\r" && text[index + 1] === "\n") index += 1;
      records.push(record); record = [];
    } else field += char;
  }
  if (field !== "" || record.length > 0) { record.push(field); records.push(record); }
  return ok(records);
}

/** §SC8 header rules: decoded names byte-exact, a repeated name first (`SC_CSV_DUPLICATE_KEY`), then the exact sequence; never JSON-scanned. */
function readRows<T>(text: unknown, header: readonly string[], rowOf: (row: readonly string[]) => Result<T>): Result<readonly T[]> {
  const parsed = parseTable(text);
  if (!parsed.ok) return refuse<readonly T[]>(...parsed.diagnostics);
  const [found, ...body] = parsed.value;
  if (found === undefined) return refusal("SC_CSV_HEADER", "csv", "a header row is required");
  if (new Set(found).size !== found.length) return refusal("SC_CSV_DUPLICATE_KEY", "csv.header", "a column name repeats byte-exactly");
  if (found.length !== header.length || found.some((name, index) => name !== header[index])) return refusal("SC_CSV_HEADER", "csv.header", `the header is ${header.join(",")}`);
  if (body.some((row) => row.length !== header.length)) return refusal("SC_CSV_ROW", "csv", "every row carries the header's columns");
  const values: T[] = [];
  for (const row of body) {
    const read = rowOf(row); if (!read.ok) return refuse<readonly T[]>(...read.diagnostics);
    values.push(read.value);
  }
  return ok(Object.freeze(values));
}

/** §SC8 writer boundary: a row set is plain data — a non-array input or a non-plain entry refuses, never throws. An entry is an own data descriptor: a hole, an inherited slot and a getter all refuse. */
function writeTable(name: string, header: readonly string[], input: unknown, rowOf: (raw: Rec) => Result<readonly string[]>): Result<string> {
  return guarded(name, `a ${name} set is plain data`, () => {
    if (!Array.isArray(input)) return malformed(name, `a ${name} set is an array of entries`);
    const rows: (readonly string[])[] = [];
    for (let index = 0; index < input.length; index += 1) {
      const entry: unknown = Object.getOwnPropertyDescriptor(input, index)?.value; if (!isRecord(entry) || !acyclic(entry)) return malformed(`${name}[]`, "an entry is its own, plain, acyclic data");
      const row = rowOf(entry); if (!row.ok) return refuse<string>(...row.diagnostics);
      rows.push(row.value);
    }
    return ok(table(header, rows));
  });
}

/** The axes cell: one `{value, basis?}` object per present axis, carrying the axis discriminator that names it, serialised as RFC 8785 canonical text. */
function axesJcs(axes: Rec): Result<string> {
  const projected: Rec = {};
  for (const [axis, entry] of Object.entries(axes)) {
    if (!isRecord(entry) || typeof entry.value !== "string" || entry.axis !== axis) return malformed(`axes.${axis}`, "an axis cell names its own axis and carries a code");
    projected[axis] = typeof entry.basis === "string" ? { value: entry.value, basis: entry.basis } : { value: entry.value };
  }
  const jcs = tryCanonicalBytes(projected);
  return jcs === null ? malformed("axes", "axes are canonical JSON") : ok(jcs);
}

/** §SC8 annotation table: one row per subject revision; a repeated (subject key, revision) pair is refused, never merged. */
export function annotationsToCsv(r: readonly AnnotationRecord[]): Result<string> {
  const seen = new Set<string>();
  return writeTable("annotations", ANN_HEADER, r, (raw) => {
    const { subjectType, subjectId, subjectKey, revision, contextJcs, axes } = raw;
    if (typeof subjectType !== "string" || typeof subjectId !== "string" || typeof subjectKey !== "string") return malformed("annotations[]", "a record carries its subject type, id and key");
    if (typeof contextJcs !== "string" || !isRecord(axes)) return malformed("annotations[]", "a record carries its context and axes");
    if (typeof revision !== "number" || !Number.isInteger(revision) || revision < 1) return refusal("SC_ANN_BAD_REVISION", "annotations[].revision", "a revision is an integer at least 1");
    const pair = JSON.stringify([subjectKey, revision]);
    if (seen.has(pair)) return refusal("SC_ANN_DUPLICATE_RECORD", "annotations[]", "one row per subject revision, never a merge");
    seen.add(pair);
    const axesText = axesJcs(axes); if (!axesText.ok) return refuse<readonly string[]>(...axesText.diagnostics);
    return ok([subjectType, subjectId, subjectKey, String(revision), contextJcs, axesText.value]);
  });
}

/** §SC8 re-import: the row composes an SC2 record text, so the JSON cells keep SC2's duplicate-key and code rules. */
function rowToAnnotation(row: readonly string[], v: VocabularyDoc): Result<AnnotationRecord> {
  const [subjectType, subjectId, subjectKey, revision, context, axes] = row as [string, string, string, string, string, string];
  const parts = parseSubjectKey(subjectKey);
  if (!parts.ok) return refuse<AnnotationRecord>(...parts.diagnostics);
  const key = parts.value;
  if (key.subjectType !== subjectType || key.subjectId !== subjectId) return refusal("SC_CSV_ROW", "subject_key", "the key column disagrees with the type and id columns");
  let occurrence = "";
  if (key.subjectType === "occurrence") {
    const parent = subjectKeyOf("view", key.viewId);
    if (!parent.ok) return refuse<AnnotationRecord>(...parent.diagnostics);
    occurrence = `,"occurrence":{"parent":${JSON.stringify(parent.value)},"kind":${JSON.stringify(key.kind)},"id":${JSON.stringify(key.occurrenceId)}}`;
  }
  const revisionText = /^(0|[1-9]\d*)$/.test(revision) ? revision : JSON.stringify(revision);
  return parseAnnotationText(`{"format":"engram.annotation/v1","subject_type":${JSON.stringify(subjectType)},"subject_id":${JSON.stringify(subjectId)},"revision":${revisionText}${occurrence},"context":${JSON.stringify(context)},"axes":${axes}}`, v);
}

/** §SC8 annotation import: fixed columns, one row per subject revision, every row validated by SC2. */
export function csvToAnnotations(c: string, v: VocabularyDoc): Result<readonly AnnotationRecord[]> {
  const seen = new Set<string>();
  return guarded("csv", "csv input is text", () => readRows(c, ANN_HEADER, (row) => {
    const record = rowToAnnotation(row, v);
    if (!record.ok) return record;
    const pair = JSON.stringify([record.value.subjectKey, record.value.revision]);
    if (seen.has(pair)) return refusal<AnnotationRecord>("SC_ANN_DUPLICATE_RECORD", "csv", "one row per subject revision, never a merge");
    seen.add(pair);
    return record;
  }));
}

/** §SC8 link table: `source_id` on every row — a link without its typed association cannot be written. */
export function linksToCsv(l: readonly Link[], ctx: LinkValidationContext): Result<string> {
  const checked = checkedContext(ctx); if (!checked.ok) return refuse<string>(...checked.diagnostics);
  return writeTable("links", LINK_HEADER, l, (raw) => {
    const { id, kind, rel, target, label, sourceId, locator } = raw;
    if (typeof sourceId !== "string" || sourceId === "") return refusal("SC_LINK_SOURCE_MISSING", "links[].source_id", "a link carries its source association");
    if (typeof id !== "string" || typeof kind !== "string" || typeof rel !== "string" || typeof target !== "string" || typeof label !== "string") return malformed("links[]", "a link carries its columns");
    const locatorText = locator === undefined ? "" : tryCanonicalBytes(locator);
    if (locatorText === null) return malformed("links[].locator", "a locator is canonical JSON");
    return ok([id, kind, rel, target, label, sourceId, rel === "source" ? id : "", ctx.ontology, ctx.registry, locatorText]);
  });
}

/** §SC8 link import: the row is revalidated by SC6 against `ctx` and its id recomputed from the row's `source_id`. */
function rowToLink(row: readonly string[], ctx: LinkValidationContext): Result<Link> {
  const [id, kind, rel, target, label, sourceId, citationId, ontology, registry, locatorText] = row as [string, string, string, string, string, string, string, string, string, string];
  if (ontology !== ctx.ontology || registry !== ctx.registry) return refusal("SC_CSV_CTX_MISMATCH", "csv.row", "the row names another ontology or registry");
  if (sourceId === "") return refusal("SC_CSV_ROW", "csv.row.source_id", "a row carries its source association");
  const loc = locatorText === "" ? ok(undefined) : parseLinkLocatorJcs(locatorText);
  if (!loc.ok) return refuse<Link>(...loc.diagnostics);
  const link = { kind, rel, target, label, sourceId, ...(loc.value === undefined ? {} : { locator: loc.value }) } as Omit<Link, "id">;
  const built = buildLink({ ctx, ...(citationId === "" ? {} : { citationId }), link });
  if (!built.ok) return built;
  if (built.value.id !== id) return refusal("SC_CSV_ID_MISMATCH", "csv.row.id", "the stored id disagrees with the recomputed id");
  return built;
}

/** §SC8 link import: fixed columns, every link restored with its source association and revalidated. */
export function csvToLinks(c: string, ctx: LinkValidationContext): Result<readonly Link[]> {
  const checked = checkedContext(ctx); if (!checked.ok) return refuse<readonly Link[]>(...checked.diagnostics);
  return guarded("csv", "csv input is text", () => readRows(c, LINK_HEADER, (row) => rowToLink(row, ctx)));
}
