// Bounded schema loader — lot N5b. No network, no filesystem, no XML parser of
// its own: each document comes from the caller's set and is read through the
// bounded reader of lot E4. A document that is reached but unpinned is never
// read; a document whose bytes differ from its pin is never read either. Each
// document is snapshotted once at intake, so the pin, the digest and the parse
// all see the same private copy and no accessor can swap it in between.
import { bytesOf, digestOf, fieldsOf, listOf } from "./xsd-input.js";
import { parseDocument, references, type SchemaDoc, type SchemaDocument } from "./xsd-documents.js";
import { xsdFail, type XsdResult } from "./xsd-result.js";

export { digestOf };
export { SCHEMA_VOCAB } from "./xsd-vocab.js";
export { xsdFail };
export type { XsdErrorCode, XsdFailure, XsdResult } from "./xsd-result.js";
export type { SchemaDoc, SchemaDocument } from "./xsd-documents.js";

/** A document's bytes are admitted only when this digest names them. */
export interface SchemaPin {
  readonly href: string;
  readonly sha256: string;
}

export interface SchemaClosure {
  readonly root: string;
  readonly documents: readonly SchemaDoc[];
  readonly namespaces: readonly string[];
}

const PIN = /^[0-9a-f]{64}$/;

interface Intake {
  readonly root: string;
  readonly documents: Map<string, SchemaDocument>;
  readonly pins: Map<string, string>;
}

/** The document set and the pin set, read once into private byte copies. */
function intake(input: unknown): XsdResult<Intake> {
  const fields = fieldsOf(input);
  const documents = fields === null ? null : listOf(fields.get("documents"));
  const pins = fields === null ? null : listOf(fields.get("pins"));
  const root = fields === null ? undefined : fields.get("root");
  if (documents === null || pins === null || typeof root !== "string" || root.length === 0) {
    return xsdFail("refstd-xsd-invalid", "loadClosure expects a root href, documents and pins");
  }
  const available = new Map<string, SchemaDocument>();
  for (const entry of documents) {
    const document = fieldsOf(entry);
    const href = document === null ? undefined : document.get("href");
    const bytes = document === null ? null : bytesOf(document.get("bytes"));
    if (typeof href !== "string" || bytes === null) {
      return xsdFail("refstd-xsd-invalid", "document without an href or bytes", typeof href === "string" ? href : undefined);
    }
    if (available.has(href)) return xsdFail("refstd-xsd-duplicate", `duplicate document: ${href}`, href);
    available.set(href, { href, bytes });
  }
  const pinned = new Map<string, string>();
  for (const entry of pins) {
    const pin = fieldsOf(entry);
    const href = pin === null ? undefined : pin.get("href");
    const sha256 = pin === null ? undefined : pin.get("sha256");
    if (typeof href !== "string" || typeof sha256 !== "string" || !PIN.test(sha256)) {
      return xsdFail("refstd-xsd-invalid", "a pin is not a sha256 digest");
    }
    if (pinned.has(href)) return xsdFail("refstd-xsd-duplicate", `duplicate pin: ${href}`, href);
    pinned.set(href, sha256);
  }
  return { ok: true, value: { root, documents: available, pins: pinned } };
}

function closureOf(input: unknown): XsdResult<SchemaClosure> {
  const admitted = intake(input);
  if (!admitted.ok) return admitted;
  const { root, documents, pins } = admitted.value;
  const loaded = new Map<string, SchemaDoc>();
  const pending: string[] = [root];
  while (pending.length > 0) {
    const href = pending.shift()!;
    if (loaded.has(href)) continue;
    const document = documents.get(href);
    if (document === undefined) return xsdFail("refstd-xsd-unresolved", `document absent from the set: ${href}`, href);
    if (href !== root) {
      const pin = pins.get(href);
      if (pin === undefined) return xsdFail("refstd-xsd-unpinned", `document is not pinned: ${href}`, href);
      if (pin !== digestOf(document.bytes)) return xsdFail("refstd-xsd-pin-mismatch", `pin does not name the bytes: ${href}`, href);
    }
    const parsed = parseDocument(document);
    if (!parsed.ok) return parsed;
    loaded.set(href, parsed.value);
    const next = references(parsed.value.element);
    if (!next.ok) return next;
    pending.push(...next.value);
  }
  const docs = [...loaded.values()].sort((a, b) => (a.href < b.href ? -1 : a.href > b.href ? 1 : 0));
  const namespaces = [...new Set(docs.map((document) => document.targetNamespace))].sort();
  return { ok: true, value: { root, documents: docs, namespaces } };
}

export function loadClosure(input: {
  readonly root: string;
  readonly documents: readonly SchemaDocument[];
  readonly pins: readonly SchemaPin[];
}): XsdResult<SchemaClosure> {
  try {
    return closureOf(input);
  } catch {
    return xsdFail("refstd-xsd-invalid", "loadClosure refused a hostile input");
  }
}
