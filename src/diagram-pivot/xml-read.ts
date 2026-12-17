// Bounded XML 1.0 reader — the public surface of lot E4. Purity: no I/O, no host
// capability, no dependency on the caller's runtime beyond ES2022.
//
// NON-RESOLUTION is the contract. This reader never fetches, includes, expands or
// resolves anything: DOCTYPE is refused, the only entities are the five
// predefined ones plus character references, comments and processing
// instructions are dropped. An XInclude element or an external-looking target is
// read as ordinary markup and reported as an advisory HINT (xml-advisory.ts):
// that heuristic is NOT a guarantee, and vocabulary-aware rejection belongs to
// each codec (C1–C4), which knows its own vocabulary. The lexical tokenizer is
// internal; readXml is the whole documented read surface.
import { readXmlPart, type XmlReadResult } from "./xml-read-core.js";

export { XML_ADVISORY_CODES } from "./xml-advisory.js";
export type { XmlAdvisory, XmlAdvisoryCode } from "./xml-advisory.js";
export type { XmlAttribute } from "./xml-namespaces.js";
export type { XmlElement, XmlNode, XmlReadResult } from "./xml-read-core.js";

export function readXml(bytes: Uint8Array): XmlReadResult {
  return readXmlPart(bytes);
}
