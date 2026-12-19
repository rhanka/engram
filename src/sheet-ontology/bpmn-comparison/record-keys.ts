// §3.2 derived identifiers: the document id, the native key of a record and the
// three synthetic link names of M-A3, M-A4 and M-A6. No BPMN id starts with a
// digit (S-5), so a synthetic local id never collides with an authored one.
import { constantFingerprint } from "../../ontology-guardian/constant-fingerprint.js";
export const PROFILE_REF = "bpmn@2";
export const DERIVED_SCHEMA_VERSION = Object.freeze({ major: 1, minor: 1 });
export const MAX_DOCUMENT_ID_UNITS = 200;
export const DOCUMENT_ID_PREFIX = "document:";

export type BpmnRecordKind = "entity" | "port" | "relation";

/** `document:<Definitions.id>`; the caller refuses a result longer than 200 UTF-16 units. */
export function documentIdOf(definitionsId: string): string {
  return `${DOCUMENT_ID_PREFIX}${definitionsId}`;
}

/** Sheet capacity only. The BPMN reader validates the identifier alphabet separately. */
export function boundedDocumentIdOf(definitionsId: string): string | undefined {
  const id = documentIdOf(definitionsId);
  return id.length <= MAX_DOCUMENT_ID_UNITS ? id : undefined;
}

/** The local id of a native record: everything after the `<kind>:` prefix. */
export function localIdOf(recordId: string): string {
  const colon = recordId.indexOf(":");
  return colon < 0 ? recordId : recordId.slice(colon + 1);
}

/** The longest local id whose M-A3 containment key `relation:0.<localId>` stays within the 200-unit sheet key ceiling. */
export const MAX_LOCAL_ID_UNITS = MAX_DOCUMENT_ID_UNITS - "relation:0.".length;

/** M-A4: `0.<ownerLocalId>.<slotName>.<index>`; `0` is the index of a singleton slot. When that exceeds
 *  MAX_LOCAL_ID_UNITS the owner becomes `-<owner prefix>.<FNV-1a 64 of the whole owner>`, sized to the ceiling:
 *  no owner starts with `-` (S-5 letter, synthetic `0.`), so the bounded form never meets a plain one. */
export function syntheticLocalId(ownerLocalId: string, slotName: string, index: number): string {
  const tail = `.${slotName}.${index}`, plain = `0.${ownerLocalId}${tail}`;
  if (plain.length <= MAX_LOCAL_ID_UNITS) return plain;
  const keep = Math.max(0, MAX_LOCAL_ID_UNITS - "0.-.".length - 16 - tail.length);
  return `0.-${ownerLocalId.slice(0, keep)}.${constantFingerprint(ownerLocalId)}${tail}`;
}

/** M-A3: the containment link of every node but the root. */
export function containmentKey(childLocalId: string): string {
  return `relation:0.${childLocalId}`;
}

/** M-A6: one link per item of a reference slot whose usable targets span several kinds. */
export function referenceKey(holderLocalId: string, slotName: string, index: number): string {
  return `relation:1.${holderLocalId}.${slotName}.${index}`;
}

/** A local id a derived address made, never an authored BPMN id (S-5 starts with a letter). */
export function isSyntheticLocalId(localId: string): boolean {
  return /^0\./.test(localId);
}
