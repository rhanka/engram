import { checkLimit, READ_BOUNDS } from "./bounds.js";
import { isRecord } from "./check-internal.js";
import { malformed, utf8Bytes, validXmlChars, XmlFailure, xmlLimit } from "./xml-limits.js";
import { XML_QNAME } from "./xml-names.js";
import { resolveElement } from "./xml-namespaces.js";
import type { NamespaceScope, XmlAttribute } from "./xml-namespaces.js";
import type { Refused } from "./port.js";

export type XmlWriteResult = Refused | { readonly status: "ok"; readonly bytes: Uint8Array };

const ESCAPES = new Map([["&", "&amp;"], ["<", "&lt;"], [">", "&gt;"], ['"', "&quot;"]]);

function checkedName(name: unknown): string {
  if (typeof name !== "string") return malformed("expected XML name");
  xmlLimit("nameBytes", utf8Bytes(name));
  if (!XML_QNAME.test(name)) return malformed("invalid qualified XML name");
  return name;
}

function escapeValue(value: string, bound: "attributeBytes" | "textBytes"): string {
  xmlLimit(bound, utf8Bytes(value));
  if (!validXmlChars(value)) return malformed("invalid XML character");
  const escaped = value.replace(/[&<>"\t\n\r\u007F-\u009F]/g, (char) =>
    ESCAPES.get(char) ?? `&#${char.charCodeAt(0)};`);
  xmlLimit(bound, utf8Bytes(escaped));
  return escaped;
}

function checkedAttribute(input: unknown): XmlAttribute {
  if (!isRecord(input) || typeof input.value !== "string" ||
      (input.namespaceURI !== null && typeof input.namespaceURI !== "string")) {
    return malformed("invalid XML attribute");
  }
  return { name: checkedName(input.name), value: input.value, namespaceURI: input.namespaceURI };
}

class XmlWriter {
  private readonly chunks: string[] = [];
  private bytes = 0;
  private elements = 0;
  private tokens = 0;

  private append(chunk: string): void {
    this.bytes += utf8Bytes(chunk);
    if (this.bytes > READ_BOUNDS.file.bytes) {
      const result = checkLimit("file.bytes", this.bytes);
      if (result.status === "refused") throw new XmlFailure(result);
    }
    this.chunks.push(chunk);
  }

  write(input: unknown, depth = 1, parent?: NamespaceScope): void {
    xmlLimit("depth", depth);
    xmlLimit("elementsPerPart", ++this.elements);
    xmlLimit("tokensPerFile", ++this.tokens);
    if (!isRecord(input) || !Array.isArray(input.attributes) || !Array.isArray(input.children)) {
      return malformed("invalid XML element");
    }

    const name = checkedName(input.name);
    xmlLimit("attributesPerElement", input.attributes.length);
    const attributes = Array.from(input.attributes, checkedAttribute);
    const resolved = resolveElement(name, attributes, parent);
    if (input.namespaceURI !== resolved.namespaceURI) return malformed("inconsistent element namespace");

    this.append(`<${name}`);
    for (const [index, attribute] of attributes.entries()) {
      if (attribute.namespaceURI !== resolved.attributes[index]?.namespaceURI) return malformed("inconsistent attribute namespace");
      this.append(` ${attribute.name}="${escapeValue(attribute.value, "attributeBytes")}"`);
    }
    if (!input.children.length) {
      this.append("/>");
      return;
    }

    this.append(">");
    let previousText = false;
    for (const child of input.children) {
      if (typeof child === "string") {
        if (!child || previousText) return malformed("XML text nodes must be nonempty and coalesced");
        xmlLimit("tokensPerFile", ++this.tokens);
        this.append(escapeValue(child, "textBytes"));
      } else this.write(child, depth + 1, resolved.scope);
      previousText = typeof child === "string";
    }
    xmlLimit("tokensPerFile", ++this.tokens);
    this.append(`</${name}>`);
  }

  finish(): Uint8Array {
    return new TextEncoder().encode(this.chunks.join(""));
  }
}

/** Writes a namespace-resolved tree in the canonical shape returned by readXml. */
export function writeXml(root: unknown): XmlWriteResult {
  try {
    const writer = new XmlWriter();
    writer.write(root);
    return { status: "ok", bytes: writer.finish() };
  } catch (error) {
    if (error instanceof XmlFailure) return error.result;
    throw error;
  }
}
