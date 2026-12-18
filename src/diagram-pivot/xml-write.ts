import { decodeXml } from "./xml-encoding.js";
import { tokenizeXml } from "./xml-tokens.js";
import { checkLimit, READ_BOUNDS } from "./bounds.js";
import { isRecord } from "./check-internal.js";
import { XmlNameTable } from "./xml-intern.js";
import { malformed, malformedXml, utf8Bytes, validXmlChars, XmlFailure, xmlLimit } from "./xml-limits.js";
import { XML_QNAME } from "./xml-names.js";
import { NamespaceBindings, resolveElement } from "./xml-namespaces.js";
import type { XmlAttribute } from "./xml-namespaces.js";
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
  private readonly table = new XmlNameTable();
  private readonly namespace = new NamespaceBindings();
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

  /** Recursion is bounded before it starts: a frame exists only at depth
   * ≤ READ_BOUNDS.xml.depth (64, frozen), far below the runtime stack limit. */
  write(input: unknown, depth = 1): void {
    xmlLimit("depth", depth);
    xmlLimit("elementsPerPart", ++this.elements);
    xmlLimit("tokensPerFile", ++this.tokens);
    if (!isRecord(input) || !Array.isArray(input.attributes) || !Array.isArray(input.children)) {
      return malformed("invalid XML element");
    }

    const name = checkedName(input.name);
    // The count is charged first and the captured list is then read by index: no
    // iterator can outrun the bound, since Symbol.iterator is never consulted.
    const list: readonly unknown[] = input.attributes;
    const length = list.length;
    xmlLimit("attributesPerElement", length);
    const attributes: XmlAttribute[] = [];
    for (let index = 0; index < length; index++) attributes.push(checkedAttribute(list[index]));
    this.namespace.open(attributes);
    try {
      this.tag(name, attributes, input.children, input.namespaceURI, depth);
    } finally {
      this.namespace.close();
    }
  }

  private tag(
    name: string,
    attributes: readonly XmlAttribute[],
    children: readonly unknown[],
    namespaceURI: unknown,
    depth: number,
  ): void {
    const resolved = resolveElement(name, attributes, this.namespace, this.table);
    if (namespaceURI !== resolved.namespaceURI) return malformed("inconsistent element namespace");

    this.append(`<${name}`);
    for (const [index, attribute] of attributes.entries()) {
      if (this.table.idOf(attribute.namespaceURI) !== this.table.idOf(resolved.attributes[index]?.namespaceURI ?? null)) {
        return malformed("inconsistent attribute namespace");
      }
      this.append(` ${attribute.name}="${escapeValue(attribute.value, "attributeBytes")}"`);
    }
    if (!children.length) {
      this.append("/>");
      return;
    }

    this.append(">");
    let previousText = false;
    for (const child of children) {
      if (typeof child === "string") {
        if (!child || previousText) return malformed("XML text nodes must be nonempty and coalesced");
        xmlLimit("tokensPerFile", ++this.tokens);
        this.append(escapeValue(child, "textBytes"));
      } else this.write(child, depth + 1);
      previousText = typeof child === "string";
    }
    xmlLimit("tokensPerFile", ++this.tokens);
    this.append(`</${name}>`);
  }

  finish(): Uint8Array {
    return new TextEncoder().encode(this.chunks.join(""));
  }
}

function writerFailure(error: unknown): Refused {
  if (error instanceof XmlFailure) return error.result;
  return malformedXml("unexpected XML writer failure");
}

/** Writes a namespace-resolved tree in the canonical shape returned by readXml. */
export function writeXml(root: unknown): XmlWriteResult {
  try {
    const writer = new XmlWriter();
    writer.write(root);
    return { status: "ok", bytes: writer.finish() };
  } catch (error) {
    return writerFailure(error);
  }
}

/** Replace values on a previously read document without reformatting unrelated
 * bytes. Token offsets refer to decoded text, excluding any UTF-8 BOM. */
export function writeXmlEdits(bytes: Uint8Array, rows: readonly ReadonlyMap<string, string>[]): XmlWriteResult {
  try {
    return applyXmlEdits(bytes, rows);
  } catch (error) {
    return writerFailure(error);
  }
}

function applyXmlEdits(bytes: Uint8Array, rows: readonly ReadonlyMap<string, string>[]): XmlWriteResult {
  const { source, singleByte } = decodeXml(bytes);
  const chunks: Uint8Array[] = [], enc = new TextEncoder();
  let row = 0, last = 0, offset = bytes[0] === 0xef && !singleByte ? 3 : 0;
  const scanned = tokenizeXml(bytes, token => {
    if (token.kind !== "start") return;
    const changes = rows[row++]!;
    for (const { start, end, name, value } of token.attributes) {
      const replacement = changes.get(name);
      if (replacement === undefined || replacement === value) continue;
      const from = singleByte ? start : offset + utf8Bytes(source.slice(last, start));
      chunks.push(bytes.subarray(last === 0 ? 0 : offset, from));
      const escaped = escapeValue(replacement, "attributeBytes").replaceAll("'", "&apos;");
      chunks.push(enc.encode(singleByte ? escaped.replace(/[^\x00-\x7f]/gu, c => "&#" + c.codePointAt(0) + ";") : escaped));
      offset = singleByte ? end : from + utf8Bytes(source.slice(start, end));
      last = end;
    }
  });
  if (scanned.status === "refused") return scanned;
  chunks.push(bytes.subarray(last === 0 ? 0 : offset));
  const output = new Uint8Array(chunks.reduce((sum, c) => sum + c.length, 0));
  let at = 0;
  for (const c of chunks) { output.set(c, at); at += c.length; }
  return { status: "ok", bytes: output };
}
