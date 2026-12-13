import { forbiddenRefusal } from "./bounds.js";
import { malformed, XmlFailure } from "./xml-limits.js";
import { XML_NAME } from "./xml-names.js";

const PREDEFINED = new Map([
  ["amp", "&"], ["lt", "<"], ["gt", ">"], ["quot", '"'], ["apos", "'"],
]);

function reference(body: string): string {
  const predefined = PREDEFINED.get(body);
  if (predefined !== undefined) return predefined;
  if (!body.startsWith("#")) {
    if (!XML_NAME.test(body)) return malformed("invalid entity reference");
    throw new XmlFailure(forbiddenRefusal("entity"));
  }

  const hex = /^#x[0-9a-fA-F]+$/.test(body);
  if (!hex && !/^#[0-9]+$/.test(body)) return malformed("invalid character reference");
  const code = Number.parseInt(body.slice(hex ? 2 : 1), hex ? 16 : 10);
  if (code === 9 || code === 10 || code === 13 ||
      (code >= 0x20 && code <= 0xd7ff) || (code >= 0xe000 && code <= 0xfffd) ||
      (code >= 0x10000 && code <= 0x10ffff)) return String.fromCodePoint(code);
  return malformed("invalid XML character reference");
}

export function normalizeXmlLines(value: string): string {
  return value.replace(/\r\n?/g, "\n");
}

export function decodeXmlValue(value: string, attribute = false): string {
  const normalized = attribute
    ? value.replace(/\r\n|[\t\r\n]/g, " ")
    : normalizeXmlLines(value);
  return normalized.replace(/&([^&;]*);|&/g, (_match, body: string | undefined) =>
    body === undefined ? malformed("unterminated entity reference") : reference(body));
}
