import { checkLimit, forbiddenRefusal } from "./bounds.js";
import type { CheckResult } from "./port-check.js";
import { decodeXml } from "./xml-encoding.js";
import { decodeXmlValue, normalizeXmlLines } from "./xml-entities.js";
import { malformed, XML_SPACE, XmlFailure, xmlLimit } from "./xml-limits.js";
import { XmlCursor } from "./xml-tags.js";
import type { XmlTag } from "./xml-tags.js";

export type XmlToken = XmlTag
  | { readonly kind: "text"; readonly value: string; readonly whitespace: boolean; readonly sourceBytes: number }
  | { readonly kind: "cdata"; readonly value: string; readonly sourceBytes: number }
  | { readonly kind: "comment" | "instruction" | "declaration" };

function checkStylesheet(cursor: XmlCursor, end: number): void {
  while (cursor.at < end) {
    const { name, value } = cursor.attribute();
    if (cursor.at > end) return malformed("invalid stylesheet pseudo-attribute");
    if (name === "href" && !value.trim().startsWith("#")) {
      throw new XmlFailure(forbiddenRefusal("external-target"));
    }
    if (cursor.at < end && !cursor.space()) return malformed("expected space between stylesheet pseudo-attributes");
  }
}

function processingInstruction(cursor: XmlCursor): XmlToken {
  const name = cursor.name(false).toLowerCase();
  if (name === "xml") return malformed("misplaced or invalid XML declaration");
  const separated = cursor.space();
  if (!separated && !cursor.source.startsWith("?>", cursor.at)) return malformed("invalid processing instruction");
  const end = cursor.source.indexOf("?>", cursor.at);
  if (end < 0) return malformed("unterminated processing instruction");
  if (name === "xml-stylesheet") checkStylesheet(cursor, end);
  cursor.at = end + 2;
  return { kind: "instruction" };
}

function markup(cursor: XmlCursor): XmlToken {
  const { source } = cursor;
  if (cursor.take("<!--")) {
    const end = source.indexOf("--", cursor.at);
    if (end < 0 || !source.startsWith("-->", end)) return malformed("invalid XML comment");
    cursor.at = end + 3;
    return { kind: "comment" };
  }
  if (cursor.take("<![CDATA[")) {
    const end = source.indexOf("]]>", cursor.at);
    if (end < 0) return malformed("unterminated CDATA");
    const raw = source.slice(cursor.at, end);
    const sourceBytes = cursor.bytes(raw);
    xmlLimit("textBytes", sourceBytes);
    cursor.at = end + 3;
    return { kind: "cdata", value: normalizeXmlLines(raw), sourceBytes };
  }
  if (cursor.take("<!DOCTYPE")) throw new XmlFailure(forbiddenRefusal("doctype"));
  if (cursor.take("<?")) return processingInstruction(cursor);
  return cursor.tag();
}

function text(cursor: XmlCursor): XmlToken {
  const { source, at } = cursor;
  const next = source.indexOf("<", at);
  cursor.at = next < 0 ? source.length : next;
  const raw = source.slice(at, cursor.at);
  const sourceBytes = cursor.bytes(raw);
  xmlLimit("textBytes", sourceBytes);
  if (raw.includes("]]>")) return malformed("CDATA terminator in text");
  return { kind: "text", value: decodeXmlValue(raw), whitespace: XML_SPACE.test(raw), sourceBytes };
}

/** Scans lexical tokens in source order. Empty tags, comments, PIs and the
 * declaration each count as one token. readXml adds document structure checks. */
export function tokenizeXml(bytes: Uint8Array, visit: (token: XmlToken) => void = () => {}): CheckResult {
  try {
    if (!(bytes instanceof Uint8Array)) return malformed("expected XML bytes");
    const file = checkLimit("file.bytes", bytes.byteLength);
    if (file.status === "refused") return file;
    const { source, declaration, singleByte } = decodeXml(bytes);
    const cursor = new XmlCursor(source, singleByte);
    cursor.at = declaration;
    let tokens = 0;
    if (declaration) {
      xmlLimit("tokensPerFile", ++tokens);
      visit({ kind: "declaration" });
    }
    while (cursor.at < source.length) {
      xmlLimit("tokensPerFile", ++tokens);
      visit(source[cursor.at] === "<" ? markup(cursor) : text(cursor));
    }
    return { status: "ok" };
  } catch (error) {
    if (error instanceof XmlFailure) return error.result;
    throw error;
  }
}
