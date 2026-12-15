// D1 — the pinned `bpmn@2` descriptor identity (spec §2.2, §6): the four metadata fields name the
// descriptor, and the object must be, in RFC 8785 form, exactly the JSON of the bytes the caller verified —
// otherwise an altered object rides on genuine pinned bytes while the default index answers for it.
import { tryCanonicalBytes } from "../ontology-guardian/canonical.js";
import type { BpmnDescriptor } from "./descriptor.js";
import { BPMN_XML_NAMESPACE } from "./nx.js";
import { BPMN_PROFILE_ID, BPMN_RESOURCE_SHA256 } from "./pins-constants.js";

export const PINNED_PREFIX = BPMN_PROFILE_ID.slice(0, BPMN_PROFILE_ID.indexOf("@"));
export const PINNED_TYPE_PREFIX = "t";
export const PINNED_DESCRIPTOR_SHA256 = BPMN_RESOURCE_SHA256["resources/bpmn/json/bpmn.json"];

/** True when `descriptor` carries the four pinned metadata fields of `bpmn@2`. */
export function hasPinnedIdentity(descriptor: BpmnDescriptor): boolean {
  return descriptor.uri === BPMN_XML_NAMESPACE && descriptor.prefix === PINNED_PREFIX
    && descriptor.xml.tagAlias === "lowerCase" && descriptor.xml.typePrefix === PINNED_TYPE_PREFIX;
}

/** True when `descriptor` is the JSON document in `bytes`, both taken to RFC 8785 canonical form. */
export function isPinnedBytesImage(descriptor: BpmnDescriptor, bytes: string): boolean {
  let source: unknown;
  try { source = JSON.parse(bytes); } catch { return false; }
  const image = tryCanonicalBytes(descriptor), pinned = tryCanonicalBytes(source);
  return image !== null && image === pinned;
}
