import { decodeXmlValue } from "./xml-entities.js";
import { malformed, utf8Bytes, xmlLimit } from "./xml-limits.js";
import { XML_QNAME, xmlNamePattern } from "./xml-names.js";

export interface XmlRawAttribute {
  readonly name: string;
  readonly value: string;
}

interface LocatedAttribute extends XmlRawAttribute { readonly start: number; readonly end: number }

export type XmlTag =
  | { readonly kind: "start"; readonly name: string; readonly attributes: readonly LocatedAttribute[]; readonly empty: boolean }
  | { readonly kind: "end"; readonly name: string };

const NO_ATTRIBUTES: readonly LocatedAttribute[] = Object.freeze([]);

export class XmlCursor {
  at = 0;
  private readonly namePattern = xmlNamePattern();
  private readonly spaces = /[\t\n\r ]+/y;

  constructor(readonly source: string, private readonly singleByte: boolean) {}

  bytes(value: string): number {
    return this.singleByte ? value.length : utf8Bytes(value);
  }

  space(): boolean {
    this.spaces.lastIndex = this.at;
    if (!this.spaces.test(this.source)) return false;
    this.at = this.spaces.lastIndex;
    return true;
  }

  take(value: string): boolean {
    if (!this.source.startsWith(value, this.at)) return false;
    this.at += value.length;
    return true;
  }

  name(qualified = true): string {
    this.namePattern.lastIndex = this.at;
    const name = this.namePattern.exec(this.source)?.[0];
    if (name === undefined) return malformed("expected XML name");
    xmlLimit("nameBytes", this.bytes(name));
    if (qualified && !XML_QNAME.test(name)) return malformed("invalid qualified XML name");
    this.at = this.namePattern.lastIndex;
    return name;
  }

  tag(): XmlTag {
    if (this.take("</")) {
      const name = this.name();
      this.space();
      if (!this.take(">")) return malformed("invalid end tag");
      return { kind: "end", name };
    }

    this.at++;
    const name = this.name();
    let attributes: LocatedAttribute[] | undefined;
    for (;;) {
      const separated = this.space();
      if (this.take("/>")) return { kind: "start", name, attributes: attributes ?? NO_ATTRIBUTES, empty: true };
      if (this.take(">")) return { kind: "start", name, attributes: attributes ?? NO_ATTRIBUTES, empty: false };
      if (!separated) return malformed("expected attribute or end of start tag");

      attributes ??= [];
      xmlLimit("attributesPerElement", attributes.length + 1);
      attributes.push(this.attribute());
    }
  }

  attribute(): LocatedAttribute {
    const name = this.name();
    this.space();
    if (!this.take("=")) return malformed("expected attribute equals sign");
    this.space();
    const quote = this.source[this.at++];
    if (quote !== '"' && quote !== "'") return malformed("expected attribute quote");
    const end = this.source.indexOf(quote, this.at);
    if (end < 0) return malformed("unterminated attribute");
    const raw = this.source.slice(this.at, end);
    xmlLimit("attributeBytes", this.bytes(raw));
    if (raw.includes("<")) return malformed("unescaped less-than sign in attribute");
    this.at = end + 1;
    return { name, value: decodeXmlValue(raw, true), start: end - raw.length, end };
  }
}
