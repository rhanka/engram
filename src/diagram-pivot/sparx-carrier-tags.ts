// engram.sparx-row/0.1 — the row preimage, the two carrier tags and the reserved namespace (D3, lot L2).
// The hash covers the FULL pivot record plus the subject's metadata fields, so an accessType flip, a
// deleted part or an owner change reads `hash-mismatch`, never `present` (B3). What it does not cover is
// exactly the envelope's sealed notCovered list: provenance, promotedKeys, descriptionSync, geometry,
// placements and view membership never enter the preimage. `parts` and `ends` stay positional, a swapped
// part being a real change; only the record's keys are key-order-free, and the D4 facet sorts are the next
// lot's. The tags are an index, never evidence (B2). Design: NOTE-sparx-carrier.md r3 §D3/§D4, D7 lot L2.
import { digestOfPreimage } from "../ontology-guardian/canonical.js";
import type { Refused } from "./port.js";
import type { CheckResult } from "./port-check.js";
import { invalid, isRecord, refuse } from "./check-internal.js";
import { occurrenceKey } from "./keys.js";
import { METADATA_FIELDS } from "./metadata-fields.js";
import type { PivotMetadataEntry, PivotMetadataFields } from "./metadata-fields.js";
import type { PivotElement, PivotRelation } from "./contract-fields.js";
import type { SparxRecordKind } from "./sparx-carrier.js";

export const SPARX_ROW_PREIMAGE = "engram.sparx-row/0.1";
export const SPARX_TAG_ID = "engram_id";
export const SPARX_TAG_HASH = "engram_hash";
/** D3: the two names the carrier owns on elements and connectors; user input may not claim them. */
export const RESERVED_TAG_NAMES = Object.freeze([SPARX_TAG_ID, SPARX_TAG_HASH] as const);
/** D3's record shape, field by field (contract-fields.ts); an optional field absent in the pivot is absent here. */
export const SPARX_ELEMENT_FIELDS = Object.freeze(["entity", "owner", "profile", "type", "name", "attributes", "parts"] as const);
export const SPARX_CONNECTOR_FIELDS = Object.freeze(["relation", "owner", "profile", "type", "name", "attributes", "ends"] as const);
export const SPARX_PART_FIELDS = Object.freeze(["id", "name", "attributes"] as const);
export const SPARX_END_FIELDS = Object.freeze(["role", "entity", "part", "multiplicity", "roleName"] as const);

export interface SparxRowSubject {
  readonly kind: SparxRecordKind;
  readonly engram_id: string;
  readonly record: PivotElement | PivotRelation;
  /** The subject's metadata entry: only its `fields` are hashed, its provenance and promoted keys are not. */
  readonly entry?: PivotMetadataEntry;
}
export interface SparxRowMintInput {
  readonly viewId: string;
  readonly kind: SparxRecordKind;
  readonly record: PivotElement | PivotRelation;
  readonly entry?: PivotMetadataEntry;
}
export type SparxRowMint = { readonly status: "ok"; readonly engram_id: string; readonly engram_hash: string } | Refused;
/** D4.1: one carrier tag exactly as observed — the `(name, value, type)` triple the L3 collapse compares. */
export interface SparxCarrierTag { readonly name: string; readonly value: string; readonly type?: string }
/** D3: the carrier tags of one rebuilt record, triples kept whole and in observation order (the collapse is L3). */
export interface SparxCarrierTags { readonly ids: readonly SparxCarrierTag[]; readonly hashes: readonly SparxCarrierTag[] }
/** The two shapes the tags arrive in: a Sparx tag (`name`) and a pivot tagged value (`key`). */
export type SparxTagName = { readonly name: string } | { readonly key: string };

function pick(record: Record<string, unknown>, fields: readonly string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const field of fields) if (record[field] !== undefined) out[field] = record[field];
  return out;
}

/** D3: a part is projected field by field, never sorted — an ERD column order is a real change. */
function projectParts(value: unknown): unknown {
  if (!Array.isArray(value)) return value;
  return value.map((part) => (isRecord(part) ? pick(part, SPARX_PART_FIELDS) : part));
}

/** D3: the record as the preimage states it, `ends` positional (`source` then `target`) and never sorted. */
export function sparxRecordOf(kind: SparxRecordKind, record: unknown): Record<string, unknown> | undefined {
  if (!isRecord(record)) return undefined;
  if (kind === "element") {
    const out = pick(record, SPARX_ELEMENT_FIELDS);
    if (out.parts !== undefined) out.parts = projectParts(out.parts);
    return out;
  }
  const out = pick(record, SPARX_CONNECTOR_FIELDS);
  if (Array.isArray(out.ends)) out.ends = out.ends.map((end) => (isRecord(end) ? pick(end, SPARX_END_FIELDS) : end));
  return out;
}

function metadataFieldsOf(entry: PivotMetadataEntry | undefined): Readonly<Record<string, unknown>> | null {
  if (!isRecord(entry) || !isRecord(entry.fields)) return null;
  return pick(entry.fields, METADATA_FIELDS);
}

/** D3: `[marker, kind, engram_id, record, metadataFields]`, the metadata fields `null` when the subject has none. */
export function sparxRowPreimage(subject: SparxRowSubject): readonly unknown[] {
  return [SPARX_ROW_PREIMAGE, subject.kind, subject.engram_id, sparxRecordOf(subject.kind, subject.record), metadataFieldsOf(subject.entry)];
}

/** D3: the row hash, or `undefined` when the record is not canonical JSON (the seal then refuses). */
export function sparxRowHash(subject: SparxRowSubject): string | undefined {
  try {
    return digestOfPreimage(sparxRowPreimage(subject));
  } catch {
    return undefined;
  }
}

/** D3: `engram_id` is `occurrenceKey` over the view and the record's own pivot id — recomputed, never trusted. */
export function mintSparxRow(input: SparxRowMintInput): SparxRowMint {
  if (!isRecord(input) || (input.kind !== "element" && input.kind !== "connector")) {
    return refuse([invalid("kind", "kind is element or connector")]);
  }
  const record: unknown = input.record;
  const field = input.kind === "element" ? "entity" : "relation";
  const recordRef = isRecord(record) ? record[field] : undefined;
  if (typeof recordRef !== "string" || recordRef.trim() === "") {
    return refuse([invalid(`record.${field}`, "the record carries the pivot id its row names")]);
  }
  const minted = occurrenceKey({ viewId: input.viewId, recordRef, n: 0 });
  if (minted.status !== "ok") return minted;
  const engram_hash = sparxRowHash({
    kind: input.kind, engram_id: minted.key, record: input.record,
    ...(input.entry === undefined ? {} : { entry: input.entry }),
  });
  if (engram_hash === undefined) return refuse([invalid("record", "the row preimage is canonical JSON")]);
  return { status: "ok", engram_id: minted.key, engram_hash };
}

/** D3: the carrier tags of a rebuilt record; each keeps its type, so L3 can collapse exact triples (D4.1). A value
 * that is not a string names neither a key nor a hash, so it is not a carrier tag and is left to the facet. */
export function extractSparxTags(tags: unknown): SparxCarrierTags {
  const ids: SparxCarrierTag[] = [];
  const hashes: SparxCarrierTag[] = [];
  for (const tag of Array.isArray(tags) ? tags : []) {
    if (!isRecord(tag) || typeof tag.name !== "string" || typeof tag.value !== "string") continue;
    const observed: SparxCarrierTag = {
      name: tag.name, value: tag.value, ...(typeof tag.type === "string" ? { type: tag.type } : {}),
    };
    if (tag.name === SPARX_TAG_ID) ids.push(observed);
    else if (tag.name === SPARX_TAG_HASH) hashes.push(observed);
  }
  return { ids, hashes };
}

/** D3: exact names, exactly — `engram_idaho` is a user tag, `Engram_id` is not the reserved one. */
export function isReservedTagName(name: unknown): boolean {
  return typeof name === "string" && (RESERVED_TAG_NAMES as readonly string[]).includes(name);
}

/** D3: a reserved name on user input refuses the export, never renamed and never silently dropped. */
export function checkReservedTags(tags: readonly SparxTagName[]): CheckResult {
  const diags = (Array.isArray(tags) ? tags : []).flatMap((tag, index) => {
    if (!isRecord(tag)) return [];
    const name: unknown = "name" in tag ? tag.name : tag.key;
    return isReservedTagName(name) ? [invalid(`tags[${index}].name`, `the name ${String(name)} is reserved to the carrier`)] : [];
  });
  return diags.length === 0 ? { status: "ok" } : refuse(diags);
}

/** D3: the writer hook's view of a metadata facet — every tagged value whose key the carrier owns. */
export function reservedTagsIn(fields: PivotMetadataFields | null | undefined): readonly string[] {
  const tags: unknown = isRecord(fields) ? fields.taggedValues : undefined;
  return (Array.isArray(tags) ? tags : []).flatMap((tag) => (isRecord(tag) && isReservedTagName(tag.key) ? [String(tag.key)] : []));
}

/** D3/M2: the names a subject presents however they are padded — its facet's tagged values plus the attribute
 * keys a caller promotes into the same property namespace — so the seal refuses them instead of a trimmed read
 * deleting them later under status ok. The attribute keys are the caller's, never a format-wide assumption. */
export function paddedReservedNames(fields: PivotMetadataFields | null | undefined, attributeKeys: readonly string[] = []): readonly string[] {
  const tags: unknown = isRecord(fields) ? fields.taggedValues : undefined;
  const keys = Array.isArray(tags) ? tags.flatMap((tag) => (isRecord(tag) && typeof tag.key === "string" ? [tag.key] : [])) : [];
  return [...keys, ...attributeKeys].filter((name) => isReservedTagName(name.trim()));
}
