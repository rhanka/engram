import { malformed, validXmlChars } from "./xml-limits.js";

const UTF8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
const WINDOWS_1252 = "€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008DŽ\u008F\u0090‘’“”•–—˜™š›œ\u009DžŸ";

// XMLDecl allows these pseudo-attributes in this order, with XML whitespace.
const DECLARATION = /^<\?xml[\t\n\r ]+version[\t\n\r ]*=[\t\n\r ]*(["'])1\.0\1(?:[\t\n\r ]+encoding[\t\n\r ]*=[\t\n\r ]*(["'])([A-Za-z][A-Za-z0-9._-]*)\2)?(?:[\t\n\r ]+standalone[\t\n\r ]*=[\t\n\r ]*(["'])(?:yes|no)\4)?[\t\n\r ]*\?>$/;

function utf8(input: Uint8Array): string {
  try {
    return UTF8.decode(input);
  } catch {
    return malformed("invalid UTF-8");
  }
}

function windows1252(input: Uint8Array): string {
  const chunks: string[] = [];
  const chunkSize = 4096;
  for (let i = 0; i < input.length; i += chunkSize) {
    chunks.push(String.fromCharCode(...input.subarray(i, i + chunkSize))
      .replace(/[\u0080-\u009F]/g, (character) => WINDOWS_1252[character.charCodeAt(0) - 0x80]!));
  }
  return chunks.join("");
}

function declarationEnd(input: Uint8Array): number {
  const next = input[5];
  if (input[0] !== 60 || input[1] !== 63 || input[2] !== 120 || input[3] !== 109 || input[4] !== 108 ||
      (next !== 9 && next !== 10 && next !== 13 && next !== 32)) return 0;
  for (let i = 6; i < input.length - 1; i++) {
    if (input[i] === 63 && input[i + 1] === 62) return i + 2;
  }
  return malformed("unterminated XML declaration");
}

export function decodeXml(bytes: Uint8Array): { source: string; declaration: number; singleByte: boolean } {
  const bom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
  const input = bom ? bytes.subarray(3) : bytes;
  const declaration = declarationEnd(input);
  let singleByte = false;
  if (declaration) {
    const match = DECLARATION.exec(utf8(input.subarray(0, declaration)));
    if (!match) return malformed("invalid XML 1.0 declaration");
    const encoding = match[3]?.toLowerCase() ?? "utf-8";
    singleByte = encoding === "windows-1252";
    if ((!singleByte && encoding !== "utf-8") || (singleByte && bom)) return malformed("unsupported XML encoding");
  }

  const source = singleByte ? windows1252(input) : utf8(input);
  if (!validXmlChars(source)) return malformed("invalid XML character");
  return { source, declaration, singleByte };
}
