// One document of the closure of lot N5b: how it is parsed through the bounded
// reader of lot E4, and the import/include references it names. A redefinition
// is refused here, so no document of the closure depends on one being merged.
// Both helpers read a document the loader already snapshotted and validated.
import { readXml, type XmlElement } from "../diagram-pivot/xml-read.js";
import { digestOf } from "./xsd-input.js";
import { xsdFail, type XsdResult } from "./xsd-result.js";
import { SCHEMA_VOCAB, attr, localName, vocabNode } from "./xsd-vocab.js";

export interface SchemaDocument {
  readonly href: string;
  readonly bytes: Uint8Array;
}

export interface SchemaDoc {
  readonly href: string;
  readonly sha256: string;
  readonly targetNamespace: string;
  readonly element: XmlElement;
}

export function references(element: XmlElement): XsdResult<readonly string[]> {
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

export function parseDocument(document: SchemaDocument): XsdResult<SchemaDoc> {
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
