/**
 * Bounded XML authoring primitives for domain ontology packages
 * (`src/refstd` codec modules), split from `./authoring` because the
 * diagram-pivot XML reader/writer chain is a distinct concern from ontology
 * profile authoring and would otherwise pull that dependency chain into every
 * `./authoring` consumer.
 *
 * Exports only the symbols actually consumed by `src/refstd/**`. Frozen by
 * `tests/core-authoring-surface.test.ts`.
 */
export { READ_BOUNDS } from "../diagram-pivot/bounds.js";
export { XML_SPACE } from "../diagram-pivot/xml-limits.js";
export { XML_QNAME } from "../diagram-pivot/xml-names.js";
export { NamespaceBindings } from "../diagram-pivot/xml-namespaces.js";
export type { XmlAttribute } from "../diagram-pivot/xml-namespaces.js";
export { readXml } from "../diagram-pivot/xml-read.js";
export type { XmlElement, XmlNode } from "../diagram-pivot/xml-read.js";
export { writeXml } from "../diagram-pivot/xml-write.js";
