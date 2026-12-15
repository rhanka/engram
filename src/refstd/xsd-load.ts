// Bounded schema loader — lot N5b. No network, no filesystem, no XML parser of
// its own: each document comes from the caller's set and is read through the
// bounded reader of lot E4. A document that is reached but unpinned is never
// read; a document whose bytes differ from its pin is never read either.
import { createHash } from "node:crypto";
import { readXml, type XmlElement } from "../diagram-pivot/xml-read.js";
import type { RefstdErrorCode } from "./record-types.js";

export type XsdErrorCode =
  | RefstdErrorCode
  | "refstd-xsd-invalid"
  | "refstd-xsd-duplicate"
  | "refstd-xsd-unresolved"
  | "refstd-xsd-unresolved-ref"
  | "refstd-xsd-unpinned"
  | "refstd-xsd-pin-mismatch"
  | "refstd-xsd-unsupported"
  | "refstd-xsd-cycle"
  | "refstd-datatype-unsupported";

export interface XsdFailure {
  readonly ok: false;
  readonly code: XsdErrorCode;
  readonly message: string;
  readonly path?: string;
}

export type XsdResult<T> = { readonly ok: true; readonly value: T } | XsdFailure;

export function xsdFail(code: XsdErrorCode, message: string, path?: string): XsdFailure {
  return path === undefined ? { ok: false, code, message } : { ok: false, code, message, path };
}

/** The one vocabulary this lot reads; no other namespace names a construct. */
export const SCHEMA_VOCAB = "urn:example:schema-vocab";

export interface SchemaDocument {
  readonly href: string;
  readonly bytes: Uint8Array;
}

/** A document's bytes are admitted only when this digest names them. */
export interface SchemaPin {
  readonly href: string;
  readonly sha256: string;
}

export interface SchemaDoc {
  readonly href: string;
  readonly sha256: string;
  readonly targetNamespace: string;
  readonly element: XmlElement;
}

export interface SchemaClosure {
  readonly root: string;
  readonly documents: readonly SchemaDoc[];
  readonly namespaces: readonly string[];
}

const PIN = /^[0-9a-f]{64}$/;

export function digestOf(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function localName(name: string): string {
  const colon = name.indexOf(":");
  return colon < 0 ? name : name.slice(colon + 1);
}

function attr(element: XmlElement, name: string): string | null {
  for (const attribute of element.attributes) {
    if (attribute.namespaceURI === null && localName(attribute.name) === name) return attribute.value;
  }
  return null;
}

/** The vocabulary element behind a node, or null for text and foreign markup. */
function vocabNode(node: unknown): XmlElement | null {
  if (typeof node !== "object" || node === null) return null;
  const element = node as XmlElement;
  return element.namespaceURI === SCHEMA_VOCAB && typeof element.name === "string" ? element : null;
}

/** The references of one document. A redefinition is refused here, so no
 * document of the closure depends on one being merged. */
function references(element: XmlElement): XsdResult<readonly string[]> {
  const hrefs: string[] = [];
  for (const node of element.children) {
    const child = vocabNode(node);
    if (child === null) continue;
    const local = localName(child.name);
    if (local === "redefine") return xsdFail("refstd-xsd-unsupported", "redefinition is outside the subset", "redefine");
    if (local !== "import" && local !== "include") continue;
    const location = attr(child, "schemaLocation");
    if (location === null || location.length === 0) {
      return xsdFail("refstd-xsd-unresolved", `${local} without schemaLocation`, local);
    }
    hrefs.push(location);
  }
  return { ok: true, value: hrefs };
}

function parseDocument(document: SchemaDocument): XsdResult<SchemaDoc> {
  if (!(document.bytes instanceof Uint8Array)) return xsdFail("refstd-xsd-invalid", "document without bytes", document.href);
  const read = readXml(document.bytes);
  if (read.status !== "ok") {
    return xsdFail("refstd-xsd-invalid", read.diagnostics[0]?.message ?? "malformed document", document.href);
  }
  if (read.root.namespaceURI !== SCHEMA_VOCAB || localName(read.root.name) !== "schema") {
    return xsdFail("refstd-xsd-invalid", "document element is not a schema", document.href);
  }
  const targetNamespace = attr(read.root, "targetNamespace");
  if (targetNamespace === null || targetNamespace.length === 0) {
    return xsdFail("refstd-xsd-invalid", "schema without targetNamespace", document.href);
  }
  return {
    ok: true,
    value: { href: document.href, sha256: digestOf(document.bytes), targetNamespace, element: read.root },
  };
}

export function loadClosure(input: {
  readonly root: string;
  readonly documents: readonly SchemaDocument[];
  readonly pins: readonly SchemaPin[];
}): XsdResult<SchemaClosure> {
  if (input === null || typeof input !== "object" || typeof input.root !== "string" || input.root.length === 0) {
    return xsdFail("refstd-xsd-invalid", "loadClosure expects a root href");
  }
  if (!Array.isArray(input.documents) || !Array.isArray(input.pins)) {
    return xsdFail("refstd-xsd-invalid", "loadClosure expects documents and pins");
  }
  const available = new Map<string, SchemaDocument>();
  for (const document of input.documents) {
    if (typeof document?.href !== "string") return xsdFail("refstd-xsd-invalid", "document without an href");
    if (available.has(document.href)) return xsdFail("refstd-xsd-duplicate", `duplicate document: ${document.href}`, document.href);
    available.set(document.href, document);
  }
  const pins = new Map<string, string>();
  for (const pin of input.pins) {
    const valid = typeof pin?.href === "string" && typeof pin.sha256 === "string" && PIN.test(pin.sha256);
    if (!valid) return xsdFail("refstd-xsd-invalid", "a pin is not a sha256 digest");
    if (pins.has(pin.href)) return xsdFail("refstd-xsd-duplicate", `duplicate pin: ${pin.href}`, pin.href);
    pins.set(pin.href, pin.sha256);
  }
  const loaded = new Map<string, SchemaDoc>();
  const pending: string[] = [input.root];
  while (pending.length > 0) {
    const href = pending.shift()!;
    if (loaded.has(href)) continue;
    const document = available.get(href);
    if (document === undefined) return xsdFail("refstd-xsd-unresolved", `document absent from the set: ${href}`, href);
    if (href !== input.root) {
      const pinned = pins.get(href);
      if (pinned === undefined) return xsdFail("refstd-xsd-unpinned", `document is not pinned: ${href}`, href);
      if (pinned !== digestOf(document.bytes)) return xsdFail("refstd-xsd-pin-mismatch", `pin does not name the bytes: ${href}`, href);
    }
    const parsed = parseDocument(document);
    if (!parsed.ok) return parsed;
    loaded.set(href, parsed.value);
    const hrefs = references(parsed.value.element);
    if (!hrefs.ok) return hrefs;
    for (const next of hrefs.value) pending.push(next);
  }
  const documents = [...loaded.values()].sort((a, b) => (a.href < b.href ? -1 : a.href > b.href ? 1 : 0));
  const namespaces = [...new Set(documents.map((document) => document.targetNamespace))].sort();
  return { ok: true, value: { root: input.root, documents, namespaces } };
}
