import { checkLimit, READ_BOUNDS } from "./bounds.js";
import { refuse } from "./check-internal.js";
import type { Refused } from "./port.js";

export class XmlFailure {
  constructor(readonly result: Refused) {}
}

export function malformedXml(message: string): Refused {
  return refuse([{ kind: "refused", code: "codec-read-malformed", message, path: "xml" }]);
}

export function malformed(message: string): never {
  throw new XmlFailure(malformedXml(message));
}

export function xmlLimit(name: keyof typeof READ_BOUNDS.xml, count: number): void {
  if (count <= READ_BOUNDS.xml[name]) return;
  const result = checkLimit(`xml.${name}`, count);
  if (result.status === "refused") throw new XmlFailure(result);
}

export const XML_SPACE = /^[\t\n\r ]*$/;
const INVALID_CHAR = /[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/u;

export function validXmlChars(value: string): boolean {
  return !INVALID_CHAR.test(value);
}

export function utf8Bytes(value: string): number {
  let bytes = value.length;
  for (let i = 0; i < value.length; i++) {
    const unit = value.charCodeAt(i);
    if (unit < 0x80) continue;
    if (unit < 0x800) bytes++;
    else if (unit >= 0xd800 && unit <= 0xdbff && value.charCodeAt(i + 1) >= 0xdc00 && value.charCodeAt(i + 1) <= 0xdfff) {
      bytes += 2;
      i++;
    } else bytes += 2;
  }
  return bytes;
}
