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
// Round 1: admission matches expanded names (a foreign `ext:identifier` never
// satisfies an ordinary attribute lookup, and `xsi:type` is matched in its own
// namespace against the closed type vocabulary), enforces the contextual
// constraints the inventory declares (parent vocabulary, the `repeats`
// cardinality, text only on text-bearing constructs), seals a foreign subtree
// only at an extension point of a subject-bearing construct, and collects
// property definitions without ever descending into opaque markup. Definition
// collection and sealing live in oef-admit-ext.ts, the admission tables in
// oef-admit-tables.ts (split at the counted-line ceilings).
//
// An extension point is foreign markup, so its subtree is not walked: it is
// pinned whole. The reader exposes a namespace-resolved tree and no source span,
// so the payload is a self-contained re-serialization of that subtree by the
// shared writer, carrying the complete effective namespace context of its root.
// SH3's byte-identity holds from the holder onward; a source-byte copy is not
// reachable from this reader and is not claimed here.
import { invalid, refuse } from "../check-internal.js";
import { compareCodePoints } from "../order.js";
import type { CodecDiagnostic, Refused } from "../port.js";
import { sealDocumentExtensions } from "../sparx-ext.js";
import type { DocumentExtensionHolder, DocumentExtensionInput } from "../sparx-ext.js";
import { readXml } from "../xml-read.js";
import type { XmlElement } from "../xml-read.js";
import { collectDefinitions, namespaceAt, sealForeign } from "./oef-admit-ext.js";
import type { OefNamespaces } from "./oef-admit-ext.js";
import { documentationObservations, propertyObservations } from "./oef-admit-metadata.js";
import type { OefCounters, OefDefinition } from "./oef-admit-metadata.js";
import { attributeAllowed, childAllowed, isExtensionParent, isMetadataField, isTextBearing } from "./oef-admit-tables.js";
import { OEF_NAMESPACE, detectOef } from "./oef-detect.js";
import { entryFor, requiredAttributesOf } from "./oef-inventory.js";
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

const XMLNS = "http://www.w3.org/2000/xmlns/", XML = "http://www.w3.org/XML/1998/namespace", XSI = "http://www.w3.org/2001/XMLSchema-instance", NCNAME = /^[A-Za-z_][\w.-]*$/;
const local = (name: string): string => name.slice(name.indexOf(":") + 1);
const textOf = (node: XmlElement): string => node.children.filter((child): child is string => typeof child === "string").join("");
const attributeOf = (node: XmlElement, name: string): string | undefined =>
  node.attributes.find((one) => one.namespaceURI === null && local(one.name) === name)?.value;

interface Walk {
  readonly views: boolean;
  readonly strict: boolean;
  readonly definitions: ReadonlyMap<string, OefDefinition>;
  readonly counters: OefCounters;
  readonly diagnostics: CodecDiagnostic[];
  readonly seen: Set<string>;
  readonly observations: OefObservation[];
  readonly extensions: DocumentExtensionInput[];
}

const plain = (entry: OefInventoryEntry, text: string | undefined, subject: string): OefObservation =>
  Object.freeze({ entry: entry.id, target: entry.target, handling: entry.handling, subject, ...(text === undefined ? {} : { text }) });

function push(walk: Walk, ...list: readonly OefObservation[]): void {
  for (const one of list) { walk.seen.add(one.entry); walk.observations.push(one); }
}

/** Refusal is for content the closed inventory does not name: a metadata-shaped
 * construct takes the A-O2 refusal, everything else is out of scope. */
function unknown(walk: Walk, path: string, name: string): void {
  walk.diagnostics.push(isMetadataField(name)
    ? { kind: "refused", code: "codec-metadata-unknown-field", path, message: `metadata-shaped construct the inventory does not name: ${name}` }
    : { kind: "refused", code: "graph-codec-out-of-scope", path, message: `construct outside the closed OEF inventory: ${path}` });
}

function walkNode(walk: Walk, node: XmlElement, subject: string, parent: string | undefined, inherited: OefNamespaces): void {
  const ns = namespaceAt(node, inherited);
  if (node.namespaceURI !== OEF_NAMESPACE) {
    if (parent === undefined || !isExtensionParent(parent)) {
      walk.diagnostics.push({ kind: "refused", code: "graph-codec-out-of-scope", path: node.name, message: `extension point is not admitted inside ${parent ?? "the document root"}` });
      return;
    }
    const sealed = sealForeign(node, ns);
    if (sealed.status === "refused") { walk.diagnostics.push(...sealed.diagnostics); return; }
    const entry = entryFor("extension", "extension");
    if (entry) push(walk, plain(entry, node.namespaceURI ?? "", subject));
    walk.extensions.push({ id: `oef-extension#${walk.extensions.length}`, namespace: node.namespaceURI ?? "", bytes: sealed.bytes });
    return;
  }
  const name = local(node.name);
  if (parent === undefined) { if (name !== "model") { unknown(walk, name, name); return; } }
  else if (!childAllowed(parent, name, walk.views)) { unknown(walk, name, name); return; }
  if (name === "documentation") { push(walk, ...documentationObservations(node, subject, walk.counters, walk.diagnostics)); return; }
  if (name === "property") { push(walk, ...propertyObservations(node, walk.definitions, walk.strict, subject, walk.counters, walk.diagnostics)); return; }
  const found = entryFor("element", name);
  if (!found) { unknown(walk, name, name); return; }
  const text = textOf(node);
  if (!isTextBearing(name) && text.trim() !== "") walk.diagnostics.push(invalid(name, `text is not admitted on ${name}; found outside a text-bearing construct`));
  push(walk, plain(found, text === "" ? undefined : text, subject));
  const present = new Set<string>(), typeScoped: [string, string][] = [];
  let resolvedType: string | undefined;
  for (const attribute of node.attributes) {
    if (attribute.namespaceURI === XMLNS) continue;
    const attributeName = local(attribute.name);
    const key = attribute.namespaceURI === XSI ? `xsi:${attributeName}` : attributeName;
    const entry = attribute.namespaceURI === XML && attributeName === "lang" && isTextBearing(name) ? entryFor("attribute", "@xml:lang")
      : (attribute.namespaceURI === null || attribute.namespaceURI === XSI) && attributeAllowed(name, key, walk.views) ? entryFor("attribute", `${name}/@${key}`)
      : undefined;
    if (!entry) { unknown(walk, `${name}/@${attribute.name}`, attributeName); continue; }
    if (attribute.value.trim() !== "") present.add(key);
    const value = attribute.value.trim();
    if ((name === "fillColor" || name === "lineColor") && (!/^\+?\d+$/.test(value) || Number(value) > 255))
      walk.diagnostics.push(invalid(`${name}/@${key}`, "RGB channels range from 0 to 255"));
    if (name === "node" && ["x", "y", "w", "h"].includes(key)) {
      if (!/^[+-]?\d+$/.test(value) || !Number.isSafeInteger(Number(value)))
        walk.diagnostics.push(invalid(`node/@${key}`, "a node coordinate must be an exact integer"));
      else if ((key === "w" || key === "h") && Number(value) < 0)
        walk.diagnostics.push(invalid(`node/@${key}`, "a node dimension cannot be negative"));
    }
    if (entry.onlyType !== undefined) typeScoped.push([attributeName, entry.onlyType]);
    push(walk, plain(entry, attribute.value, subject));
    if (attribute.namespaceURI === XSI && attributeName === "type") {
      const raw = attribute.value, cut = raw.indexOf(":");
      const prefix = cut < 0 ? "" : raw.slice(0, cut), typeName = cut < 0 ? raw : raw.slice(cut + 1);
      const validQName = cut < 0 ? NCNAME.test(raw) : cut > 0 && NCNAME.test(prefix) && NCNAME.test(typeName);
      const typeEntry = !validQName ? undefined : name === "element" || name === "relationship"
        ? entryFor(name === "element" ? "element-type" : "relationship-type", typeName)
        : entryFor("view-type", `${name}/${typeName}`);
      if (!typeEntry || ns.get(prefix) !== OEF_NAMESPACE) walk.diagnostics.push(invalid(`${name}/@xsi:type`, `xsi:type outside the closed vocabulary: ${raw}`));
      else { resolvedType = typeName; push(walk, plain(typeEntry, raw, subject)); }
    }
  }
  for (const req of requiredAttributesOf(name)) if (attributeAllowed(name, req, walk.views) && !present.has(req)) walk.diagnostics.push(invalid(`${name}/@${req}`, `missing required attribute ${req} on ${name}`));
  for (const [attrName, needType] of typeScoped) if (resolvedType !== needType) walk.diagnostics.push(invalid(`${name}/@${attrName}`, `${attrName} on ${name} requires xsi:type=${needType}`));
  const inner = name === "element" || name === "relationship" || name === "diagram" || name === "view" ? attributeOf(node, "identifier") ?? subject : subject;
  const seenChildren = new Set<string>();
  for (const child of node.children) {
    if (typeof child === "string") continue;
    const childName = local(child.name);
    if (child.namespaceURI === OEF_NAMESPACE) {
      const childEntry = entryFor("element", childName);
      if (childEntry && childEntry.repeats !== true && seenChildren.has(childName)) walk.diagnostics.push(invalid(`${name}/${childName}`, `at most one ${childName} is admitted inside ${name}`));
      seenChildren.add(childName);
    }
    walkNode(walk, child, inner, name, ns);
  }
}

/** Closed admission: detection, the shared reader, the closed inventory, and the
 * extension holder. A refusal is closed; no partial admission is returned. */
export function admitOef(bytes: Uint8Array, options: OefAdmissionOptions = {}): OefAdmission {
  const detected = detectOef(bytes);
  if (detected.status === "refused") return detected;
  const read = readXml(bytes);
  if (read.status === "refused") return read;
  const views = read.root.children.some(c => typeof c !== "string" && c.namespaceURI === OEF_NAMESPACE && local(c.name) === "views");
  const walk: Walk = { views, strict: options.strict === true, definitions: collectDefinitions(read.root), counters: new Map(), diagnostics: [], seen: new Set(), observations: [], extensions: [] };
  walkNode(walk, read.root, "", undefined, new Map());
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
