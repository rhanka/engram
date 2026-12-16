// engram.sparx-bridge/0.1 — closed admission of an exchange file (lot O2).
// Design: PLAN-sparx-codec-lots-wonder.r2 §3.1 lot O2, with row A-O2 of
// NOTE-metadata-hover-r2 §5 and ERRATUM-metadata-hover-r3 E3. A file is admitted
// only against the closed inventory: every element name and every attribute is
// read from `OEF_INVENTORY` and nowhere else, so content outside it is refused
// by name rather than tolerated. Detection is O1's (namespace and pinned
// version) and the bytes go through the shared bounded reader; no parser, writer
// or gate is written here.
//
// The three handling routes are recorded, not performed: a projected construct
// names its pivot slot, a typed-property construct names its typed slot, and an
// extension point is sealed into the document-extension holder (SH3) instead of
// being refused. Projection itself is O3.
//
// An extension point is foreign markup, so its subtree is not walked: it is
// pinned whole. The reader exposes a namespace-resolved tree and no source span,
// so the payload is a self-contained re-serialization of that subtree by the
// shared writer, carrying the namespace declarations an ancestor held. SH3's
// byte-identity holds from the holder onward; a source-byte copy is not
// reachable from this reader and is not claimed here.
import { refuse } from "../check-internal.js";
import { compareCodePoints } from "../order.js";
import type { CodecDiagnostic, Refused } from "../port.js";
import { sealDocumentExtensions } from "../sparx-ext.js";
import type { DocumentExtensionHolder, DocumentExtensionInput } from "../sparx-ext.js";
import { readXml } from "../xml-read.js";
import type { XmlAttribute, XmlElement } from "../xml-read.js";
import { writeXml } from "../xml-write.js";
import { documentationObservations, isMetadataField, propertyObservations } from "./oef-admit-metadata.js";
import type { OefCounters, OefDefinition } from "./oef-admit-metadata.js";
import { OEF_NAMESPACE, detectOef } from "./oef-detect.js";
import { entryFor } from "./oef-inventory.js";
import type { OefInventoryEntry, OefObservation } from "./oef-inventory.js";

export type { OefObservation } from "./oef-inventory.js";

export interface OefAdmissionOptions {
  /** Strict mode names every unmapped tagged key instead of keeping it (§E3). */
  readonly strict?: boolean;
}

export type OefAdmission =
  | Refused
  | {
    readonly status: "ok";
    /** Every admitted entry id, sorted, so a repeat call is byte-equal. */
    readonly seen: readonly string[];
    readonly observations: readonly OefObservation[];
    /** Document-owned, hash-pinned; never state (plan §0 state law). */
    readonly extensions: DocumentExtensionHolder;
  };

const XMLNS = "http://www.w3.org/2000/xmlns/";
const XML = "http://www.w3.org/XML/1998/namespace";

const local = (name: string): string => name.slice(name.indexOf(":") + 1), prefixOf = (name: string): string => (name.includes(":") ? name.slice(0, name.indexOf(":")) : "");
const textOf = (node: XmlElement): string => node.children.filter((child): child is string => typeof child === "string").join("");
const attributeOf = (node: XmlElement, name: string): string | undefined => node.attributes.find((one) => local(one.name) === name)?.value;

interface Walk {
  readonly strict: boolean;
  readonly definitions: Map<string, OefDefinition>;
  readonly counters: OefCounters;
  readonly diagnostics: CodecDiagnostic[];
  readonly seen: Set<string>;
  readonly observations: OefObservation[];
  readonly extensions: DocumentExtensionInput[];
}

const plain = (entry: OefInventoryEntry, text?: string): OefObservation =>
  Object.freeze({ entry: entry.id, target: entry.target, handling: entry.handling, ...(text === undefined ? {} : { text }) });

function push(walk: Walk, ...list: readonly OefObservation[]): void {
  for (const one of list) { walk.seen.add(one.entry); walk.observations.push(one); }
}

/** Property definitions are read before properties, so a definition-typed
 * property keeps its declared name and kind wherever it appears. */
function collect(walk: Walk, node: XmlElement): void {
  if (node.namespaceURI === OEF_NAMESPACE && local(node.name) === "propertyDefinition") {
    const id = attributeOf(node, "identifier");
    const declared = node.children.find((child): child is XmlElement => typeof child !== "string" && local(child.name) === "name");
    if (id !== undefined) walk.definitions.set(id, { name: declared ? textOf(declared) : id, type: attributeOf(node, "type") ?? "string" });
  }
  for (const child of node.children) if (typeof child !== "string") collect(walk, child);
}

/** The declarations a sealed subtree needs to stand alone: whatever its own root
 * does not already declare, one per prefix, the empty prefix included. */
function declarations(root: XmlElement): XmlAttribute[] {
  const declared = new Set<string>();
  const out: XmlAttribute[] = [];
  const add = (prefix: string, uri: string | null): void => {
    if (uri === null || uri === "" || prefix === "xml" || declared.has(prefix)) return;
    declared.add(prefix);
    out.push({ name: prefix === "" ? "xmlns" : `xmlns:${prefix}`, value: uri, namespaceURI: XMLNS });
  };
  const scan = (one: XmlElement): void => {
    add(prefixOf(one.name), one.namespaceURI);
    for (const attribute of one.attributes) add(prefixOf(attribute.name), attribute.namespaceURI);
    for (const child of one.children) if (typeof child !== "string") scan(child);
  };
  for (const attribute of root.attributes) if (attribute.namespaceURI === XMLNS) declared.add(prefixOf(attribute.name));
  scan(root);
  return out;
}

/** A foreign subtree is pinned whole, never walked: its vocabulary is not ours. */
function seal(walk: Walk, node: XmlElement): void {
  const entry = entryFor("extension", "extension");
  const written = writeXml({ name: node.name, namespaceURI: node.namespaceURI, attributes: [...node.attributes, ...declarations(node)], children: node.children });
  if (written.status === "refused") {
    walk.diagnostics.push(...written.diagnostics);
    return;
  }
  if (entry) push(walk, plain(entry, node.namespaceURI ?? ""));
  walk.extensions.push({ id: `oef-extension#${walk.extensions.length}`, namespace: node.namespaceURI ?? "", bytes: written.bytes });
}

/** Refusal is for content the closed inventory does not name: a metadata-shaped
 * construct takes the A-O2 refusal, everything else is out of scope. */
function unknown(walk: Walk, path: string, name: string): void {
  walk.diagnostics.push(isMetadataField(name)
    ? { kind: "refused", code: "codec-metadata-unknown-field", path, message: `metadata-shaped construct the inventory does not name: ${name}` }
    : { kind: "refused", code: "graph-codec-out-of-scope", path, message: `construct outside the closed OEF inventory: ${path}` });
}

function walkNode(walk: Walk, node: XmlElement, subject: string): void {
  if (node.namespaceURI !== OEF_NAMESPACE) {
    seal(walk, node);
    return;
  }
  const name = local(node.name);
  if (name === "documentation") {
    push(walk, ...documentationObservations(node, subject, walk.counters));
    return;
  }
  if (name === "property") {
    push(walk, ...propertyObservations(node, walk.definitions, walk.strict, subject, walk.counters, walk.diagnostics));
    return;
  }
  const found = entryFor("element", name);
  if (!found) {
    unknown(walk, name, name);
    return;
  }
  const text = textOf(node);
  push(walk, plain(found, text === "" ? undefined : text));
  for (const attribute of node.attributes) {
    if (attribute.namespaceURI === XMLNS) continue;
    const attributeName = local(attribute.name);
    const path = `${name}/@${attributeName}`;
    const entry = attribute.namespaceURI === XML && attributeName === "lang" ? entryFor("attribute", "@xml:lang") : entryFor("attribute", path);
    if (!entry) unknown(walk, path, attributeName);
    else push(walk, plain(entry, attribute.value));
  }
  const inner = name === "element" || name === "relationship" || name === "diagram" ? attributeOf(node, "identifier") ?? subject : subject;
  for (const child of node.children) if (typeof child !== "string") walkNode(walk, child, inner);
}

/** Closed admission: detection, the shared reader, the closed inventory, and the
 * extension holder. A refusal is closed; no partial admission is returned. */
export function admitOef(bytes: Uint8Array, options: OefAdmissionOptions = {}): OefAdmission {
  const detected = detectOef(bytes);
  if (detected.status === "refused") return detected;
  const read = readXml(bytes);
  if (read.status === "refused") return read;
  const walk: Walk = { strict: options.strict === true, definitions: new Map(), counters: new Map(), diagnostics: [], seen: new Set(), observations: [], extensions: [] };
  collect(walk, read.root);
  walkNode(walk, read.root, "");
  if (walk.diagnostics.length > 0) return refuse(walk.diagnostics);
  const sealed = sealDocumentExtensions(walk.extensions);
  if (sealed.status !== "ok") {
    return refuse(sealed.diagnostics.map((one) => ({ kind: "refused" as const, code: "codec-input-invalid" as const, path: one.path, message: one.message })));
  }
  return Object.freeze({
    status: "ok" as const,
    seen: Object.freeze([...walk.seen].sort(compareCodePoints)),
    observations: Object.freeze(walk.observations),
    extensions: sealed.holder,
  });
}
