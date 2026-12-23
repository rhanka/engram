import { parseAndProjectInput } from "../../metamodel/validate-syntax.js";
import { isSha256Digest, type ValidationSink } from "../../metamodel/validate-common.js";
import { canonicalBytes, digestOfPreimage, sha256Hex } from "../../ontology-guardian/canonical.js";
import type { Receipt } from "../../ontology-guardian/catalog.js";
import { fromInternalDigest } from "../../ontology-guardian/digests.js";
import { deepFreeze } from "../../ontology-profile.js";
import { isRecord } from "../../profile-validate.js";
import type { Sha256Digest } from "../../metamodel-contracts.js";
import type { ThirdPartyAdmissionResult } from "./admit.js";
import { IntegrityRefused, Refused, VISIBILITY_RE, checkProvenance, diag, snapshot, unknownKey } from "./admit-input.js";
import { isPinnedSourceRevision, thirdPartyRegistrationRight } from "./auth.js";
import { isStrictInstant } from "./charter.js";
import { THIRD_PARTY_ALLOWED_LICENCES, THIRD_PARTY_MAX_TEMPLATE_BYTES, THIRD_PARTY_REGISTRY_SCHEMA_VERSION, type ThirdPartyLineageStoredRow, type ThirdPartyPublisherCharter } from "./contracts.js";
import { admittingReceipt, deriveTemplate, gateTemplate, type Push, type TemplateDocument } from "./derivation.js";
import type { ThirdPartyDiagnostic } from "./diagnostics.js";
import { isThirdPartyLineageGrammarId } from "./identity.js";
import { appendEvent, isNonBlank, replayHistory, type ThirdPartyLifecycleEvent, type ThirdPartyStoredEntry } from "./lifecycle.js";

type Row = ThirdPartyLineageStoredRow;
/** The natural key of a stored version. */
export type ThirdPartyLineageKey = Pick<Row, "lineage" | "templateId" | "templateVersion">;

/** An entry read from storage and recomputed: the only thing the store answers or reasons from. */
export interface ThirdPartyLineageRecord extends ThirdPartyStoredEntry {
  /** External (§3.1): hold it outside the registry to detect a rollback of the whole entry. */
  readonly entryDigest: Sha256Digest;
  /** The template; for a reference-only row, its portable projection kept in the bundle. */
  readonly document: Readonly<TemplateDocument>;
}

const REQUIRED_COLUMNS: readonly (keyof Row)[] = [
  "registrySchemaVersion", "lineage", "templateId", "templateVersion", "metamodelVersion", "profileRole", "family", "publisherId", "charterDigest", "visibility", "lifecycle",
  "templateDigestSha256", "presentationDigest", "rawSha256", "pinsDigest", "bundleDigest", "mappingDigestSha256", "parentPin", "mappingPin", "composedLineagePins", "nodeTypeIds",
  "locked", "pinnedRawBytes", "pinnedBundleJson", "provenance", "writerMandate", "admissionReceipts", "coReviewSignoffs", "registeredAtIso", "originTxId",
];
const OPTIONAL_COLUMNS: readonly (keyof Row)[] = ["deprecatedReason", "deprecatedAtIso", "supersededBy", "migrationRef", "revocationReason"];
const publisherOf = (lineage: string): string => lineage.split(".")[1]!;

/**
 * The entry a registration writes (§3.2): the admitted columns, what the request states, and the registration event.
 * A public row keeps its exact bytes; a private one is reference-only (OD-4): `rawSha256` still pins the bytes.
 */
export function sealEntry(admission: Extract<ThirdPartyAdmissionResult, { ok: true }>, stated: { readonly lifecycle: "draft" | "published"; readonly originTxId: string }, atIso: string): ThirdPartyStoredEntry {
  const { lineage, visibility, provenance, auth, receipt, templateBytes, digests } = admission;
  const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(templateBytes);
  const { columns } = deriveTemplate(text, admission.template as TemplateDocument, admission.composedLineagePins);
  const data = {
    registrySchemaVersion: THIRD_PARTY_REGISTRY_SCHEMA_VERSION, lineage, ...columns, family: "EXT", publisherId: auth.charter.publisherId, charterDigest: fromInternalDigest(digestOfPreimage(auth.charter)),
    visibility, rawSha256: digests.rawSha256, locked: false, provenance, writerMandate: auth.mandate, admissionReceipts: [receipt], coReviewSignoffs: [], registeredAtIso: atIso, originTxId: stated.originTxId,
  };
  // The JSON round trip drops members stated as undefined, which have no canonical form.
  const row = { ...(JSON.parse(JSON.stringify(data)) as Row), pinnedRawBytes: visibility === "public" ? templateBytes.slice() : null };
  const event: ThirdPartyLifecycleEvent = { from: null, to: stated.lifecycle, atIso, initiator: "publisher", authorityRef: auth.envelopeDigest, originTxId: stated.originTxId, previousEntryDigest: null };
  return appendEvent({ row, events: [] }, event);
}

/** The template text a row pins: its exact bytes, or for a private row the projection its bundle holds. */
function pinnedText(row: Row, refuse: (name: string, why: string) => never): string {
  const { pinnedRawBytes: bytes } = row;
  if (bytes === null) {
    if (row.visibility === "public") return refuse("pinnedRawBytes", "a public row keeps its exact bytes");
    return canonicalBytes((JSON.parse(row.pinnedBundleJson) as TemplateDocument).documentProjection);
  }
  if (!(bytes instanceof Uint8Array) || bytes.byteLength > THIRD_PARTY_MAX_TEMPLATE_BYTES) return refuse("pinnedRawBytes", "must be bounded bytes");
  const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  if (fromInternalDigest(sha256Hex(text)) !== row.rawSha256) return refuse("rawSha256", "is not the SHA-256 of pinnedRawBytes");
  return text;
}

function hydrate(raw: unknown, asked: Partial<ThirdPartyLineageKey>): ThirdPartyLineageRecord {
  const entry = snapshot(raw, "storedEntry", 0, { size: 0 }) as ThirdPartyStoredEntry;
  const refuse = (name: string, why: string): never => { throw new IntegrityRefused(`storedEntry.row.${name}`, why); };
  if (!isRecord(entry) || Object.keys(entry).sort().join() !== "events,row" || !isRecord(entry.row) || !Array.isArray(entry.events)) throw new IntegrityRefused("storedEntry", "must hold a row and its events alone");
  const { row } = entry;
  const absent = REQUIRED_COLUMNS.find((name) => !Object.hasOwn(row, name)) ?? unknownKey(row, [...REQUIRED_COLUMNS, ...OPTIONAL_COLUMNS]);
  if (absent !== undefined) refuse(absent, "the row schema is closed and complete");
  for (const name of ["lineage", "templateId", "templateVersion"] as const) if (asked[name] !== undefined && asked[name] !== row[name]) refuse(name, "the row answers another key than the one asked");
  const { lineage, provenance, writerMandate: mandate, registeredAtIso } = row;
  if (!isThirdPartyLineageGrammarId(lineage)) return refuse("lineage", "is no third-party lineage");
  if (typeof row.visibility !== "string" || !VISIBILITY_RE.test(row.visibility)) refuse("visibility", "is neither public nor private:<tenant>");
  if (typeof row.pinnedBundleJson !== "string") refuse("pinnedBundleJson", "must be a string");
  if (!isSha256Digest(row.rawSha256)) refuse("rawSha256", "must be a digest");

  // Everything the template determines is recomputed through the derivation admission used, then compared.
  const text = pinnedText(row, refuse);
  const sink: ValidationSink = { diagnostics: [], lineage: null, subject: "storedEntry" };
  const found: ThirdPartyDiagnostic[] = [];
  const push: Push = (code, path, message) => { found.push(diag(code, path, message, lineage, "storedEntry")); };
  const doc = parseAndProjectInput(text, sink)?.doc ?? refuse("pinnedRawBytes", "holds no template");
  const { pins } = gateTemplate(doc, lineage, sink, found, push);
  const failed = [...sink.diagnostics, ...found].find((item) => item.severity === "error");
  if (failed !== undefined) refuse("pinnedRawBytes", `the template gates refuse the pinned template (${failed.code} at ${failed.path})`);
  const { self, columns } = deriveTemplate(text, doc, pins);
  const fixed = { ...columns, registrySchemaVersion: THIRD_PARTY_REGISTRY_SCHEMA_VERSION, family: "EXT", locked: false, publisherId: publisherOf(lineage), coReviewSignoffs: [] };
  for (const [name, value] of Object.entries(fixed)) if (canonicalBytes(row[name as keyof Row]) !== canonicalBytes(value)) refuse(name, "is not what the pinned template gives");

  // What the registration stated: shape, licences, and the mandate and receipts still backing the row.
  if (!isSha256Digest(row.charterDigest)) refuse("charterDigest", "must be a digest");
  if (!isRecord(provenance)) return refuse("provenance", "must be a record");
  checkProvenance(provenance, { licenceAllowlist: THIRD_PARTY_ALLOWED_LICENCES } as unknown as ThirdPartyPublisherCharter, row.visibility, (_code, path, message) => refuse(path, message));
  if (!isNonBlank(provenance.sourceRepo) || !isPinnedSourceRevision(provenance.sourceRevision)) refuse("provenance", "must name a repository at an exact commit");
  const rights: readonly unknown[] = isRecord(mandate) && Array.isArray(mandate.rights) ? mandate.rights : [];
  if (!rights.includes(thirdPartyRegistrationRight(lineage)) || rights.some((right) => typeof right !== "string" || right.includes("*"))) refuse("writerMandate", "does not hold the exact registration right");
  if (!isStrictInstant(registeredAtIso) || !isStrictInstant(mandate.expiresAt) || mandate.expiresAt <= registeredAtIso) refuse("writerMandate", "had expired when the row was written");
  const admits = (item: Receipt): boolean => "receiptKind" in admittingReceipt({ self, pinsDigest: columns.pinsDigest, provenance, visibility: row.visibility, corpusDigest: item.corpusDigest, resultEvidence: item.evaluatedStack.resultEvidence }, [item]);
  if (!Array.isArray(row.admissionReceipts) || row.admissionReceipts.length === 0 || !row.admissionReceipts.every(admits)) refuse("admissionReceipts", "do not admit the pinned template");
  const [registration] = entry.events;
  if (registration?.atIso !== registeredAtIso || registration.originTxId !== row.originTxId || registration.authorityRef !== mandate.envelopeDigest) refuse("registeredAtIso", "is not the registration the history starts with");
  const entryDigest = replayHistory(entry);
  return Object.freeze({ row, events: entry.events, entryDigest, document: deepFreeze(doc) });
}

/**
 * Re-validates a stored entry and hydrates it; every failure is an `IntegrityRefused`. Not detectable from the entry
 * alone: a consistent rewrite of the whole entry, or its rollback to an earlier state. Compare `entryDigest` for those.
 * The D7 deny-list is not applied again: it is host policy that changes, and history stays readable (§5.2).
 */
export function hydrateEntry(raw: unknown, asked: Partial<ThirdPartyLineageKey> = {}): ThirdPartyLineageRecord {
  try {
    return hydrate(raw, asked);
  } catch (error) {
    if (error instanceof IntegrityRefused) throw error;
    throw error instanceof Refused ? new IntegrityRefused(`storedEntry:${error.path}`, error.message) : new IntegrityRefused("storedEntry", "the entry cannot be read back");
  }
}
