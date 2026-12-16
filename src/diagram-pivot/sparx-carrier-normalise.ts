// D4 closed-list canonicalisation for the Sparx carrier (lot L3): applied on both sides
// before the D3 row hash is built, after tag extraction, before verify. Anything
// unlisted is left exactly as observed, so it verifies or it mismatches (M4). Rule 9
// (SQL-escaped notes) is not built: it waits for an EA-written fixture (R3-1).
import { compareCodePoints } from "./order.js";
import type { Refused } from "./port.js";
import type { PivotElement, PivotRelation } from "./contract-fields.js";
import type { PivotMetadataEntry, PivotMetadataFields } from "./metadata-fields.js";
import type { SparxCarrierEnvelope, SparxRecordKind } from "./sparx-carrier.js";
import type { SparxCarrierTag, SparxCarrierTags } from "./sparx-carrier-tags.js";

export interface SparxNormaliseOptions { readonly forcedStereotype?: string }
export interface SparxNormaliseInput {
  readonly kind: SparxRecordKind; readonly engram_id: string;
  readonly record: PivotElement | PivotRelation; readonly entry?: PivotMetadataEntry;
  readonly tags?: SparxCarrierTags;
}
export interface SparxNormalisedSubject {
  readonly kind: SparxRecordKind; readonly engram_id: string;
  readonly record: PivotElement | PivotRelation; readonly entry?: PivotMetadataEntry;
  readonly tags: SparxCarrierTags;
}
/** D4.8 input: the written bytes and the envelope they claim to carry (wired in L4/L5). */
export interface SparxExportSelfCheckInput { readonly bytes: Uint8Array; readonly envelope: SparxCarrierEnvelope }
export type SparxExportSelfCheckResult = { readonly status: "ok" } | Refused;

/** D4.2: carrier payload text only — strip one leading BOM, CRLF and CR to LF. */
export function normaliseCarrierText(text: string): string {
  const body = text.startsWith("\uFEFF") ? text.slice(1) : text;
  return body.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
}

/** D4.5: an EA GUID as a join key only — braces stripped, case folded. Never a digest. */
export function normaliseEaGuid(guid: string): string {
  const trimmed = guid.trim();
  const inner = trimmed.startsWith("{") && trimmed.endsWith("}") ? trimmed.slice(1, -1) : trimmed;
  return inner.toLowerCase();
}

function collapseTags(tags: readonly SparxCarrierTag[]): SparxCarrierTag[] {
  const seen = new Set<string>();
  const out: SparxCarrierTag[] = [];
  for (const tag of tags) {
    const trimmed: SparxCarrierTag = {
      name: tag.name, value: tag.value.trim(),
      ...(tag.type !== undefined ? { type: tag.type } : {}),
    };
    const key = JSON.stringify([trimmed.name, trimmed.value, trimmed.type ?? null]);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
  }
  return out;
}

/** D4.1 + D4.4: trim the two carrier values, then collapse exact triples only. */
export function normaliseCarrierTags(tags: SparxCarrierTags): SparxCarrierTags {
  return { ids: collapseTags(tags.ids), hashes: collapseTags(tags.hashes) };
}

/** D4.3: blank element name to "", blank relation name to omitted; no other trim. */
export function normaliseSparxRecord(
  kind: SparxRecordKind, record: PivotElement | PivotRelation,
): PivotElement | PivotRelation {
  if (kind === "element") {
    const el = record as PivotElement;
    return typeof el.name === "string" && el.name.trim() === "" ? { ...el, name: "" } : record;
  }
  const rel = record as PivotRelation;
  if (rel.name !== undefined && (typeof rel.name !== "string" || rel.name.trim() !== "")) return record;
  if (!Object.hasOwn(rel, "name")) return record;
  const out: Record<string, unknown> = { ...rel };
  delete out.name;
  return out as unknown as PivotRelation;
}

const langOrder = (a: string | undefined, b: string | undefined): number =>
  (a === undefined ? 0 : 1) - (b === undefined ? 0 : 1) || compareCodePoints(a ?? "", b ?? "");

/** D4.6 + D4.7: drop the forced stereotype, sort the facet lists as metadata-project. */
export function normaliseMetadataFields(
  fields: PivotMetadataFields | null | undefined, forcedStereotype?: string,
): PivotMetadataFields | null {
  if (fields === null || fields === undefined) return null;
  const out: Record<string, unknown> = { ...fields };
  if (forcedStereotype !== undefined && out.stereotype === forcedStereotype) delete out.stereotype;
  if (Array.isArray(out.description)) {
    out.description = [...out.description].sort((a, b) => langOrder(a.lang, b.lang));
  }
  if (Array.isArray(out.keywords)) out.keywords = [...out.keywords].sort(compareCodePoints);
  if (Array.isArray(out.taggedValues)) {
    out.taggedValues = [...out.taggedValues].sort((a, b) =>
      compareCodePoints(a.definitionRef ?? a.key, b.definitionRef ?? b.key) || langOrder(a.lang, b.lang));
  }
  if (Array.isArray(out.documents)) {
    out.documents = [...out.documents].sort((a, b) =>
      compareCodePoints(a.title, b.title) || compareCodePoints(a.reference, b.reference));
  }
  if (Array.isArray(out.constraints)) {
    out.constraints = [...out.constraints].sort((a, b) =>
      compareCodePoints(a.kind, b.kind) || compareCodePoints(a.text, b.text));
  }
  return out as unknown as PivotMetadataFields;
}

/** The D4 list over one row subject: record name, facet order, tag trim and collapse. */
export function normaliseSparxSubject(
  input: SparxNormaliseInput, options?: SparxNormaliseOptions,
): SparxNormalisedSubject {
  const fields = input.entry === undefined
    ? null : normaliseMetadataFields(input.entry.fields, options?.forcedStereotype);
  // One normal form for "no metadata": omit the entry, so it hashes as null on both sides.
  const hasFields = fields !== null && Object.values(fields).some((value) => value !== undefined);
  const entry = input.entry === undefined || !hasFields ? undefined : { ...input.entry, fields };
  return {
    kind: input.kind,
    engram_id: typeof input.engram_id === "string" ? input.engram_id.trim() : input.engram_id,
    record: normaliseSparxRecord(input.kind, input.record),
    ...(entry === undefined ? {} : { entry }),
    tags: normaliseCarrierTags(input.tags ?? { ids: [], hashes: [] }),
  };
}

/** D4.8: signature only in L3 — the re-projection is wired by the L4/L5 writers. */
export function sparxExportSelfCheck(_input: SparxExportSelfCheckInput): SparxExportSelfCheckResult {
  throw new Error("sparx export self-check is wired in L4/L5, not in L3 (D4.8)");
}
