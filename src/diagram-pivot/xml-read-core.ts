import { elementAdvisories, XmlAdvisoryLog } from "./xml-advisory.js";
import type { XmlAdvisory } from "./xml-advisory.js";
import { XmlNameTable } from "./xml-intern.js";
import { malformed, malformedXml, xmlLimit } from "./xml-limits.js";
import { NamespaceBindings, resolveElement } from "./xml-namespaces.js";
import type { XmlAttribute } from "./xml-namespaces.js";
import { tokenizeXml } from "./xml-tokens.js";
import type { XmlToken } from "./xml-tokens.js";
import type { Refused } from "./port.js";

export type XmlNode = XmlElement | string;

export interface XmlElement {
  readonly name: string;
  readonly namespaceURI: string | null;
  readonly attributes: readonly XmlAttribute[];
  /** Adjacent text and CDATA are coalesced into one nonempty string. */
  readonly children: readonly XmlNode[];
}

export type XmlReadResult = Refused | {
  readonly status: "ok";
  readonly root: XmlElement;
  /** Advisory hints only: the reader resolved nothing (see xml-advisory.ts). */
  readonly advisories: readonly XmlAdvisory[];
};

interface Frame {
  readonly element: XmlElement;
  readonly children: XmlNode[];
  readonly text: string[];
  textBytes: number;
}

/** One contiguous run is joined once, so a long run never copies per token. */
function flush(frame: Frame): void {
  if (!frame.text.length) return;
  frame.children.push(frame.text.join(""));
  frame.text.length = 0;
}

function appendText(frame: Frame | undefined, token: Extract<XmlToken, { kind: "text" | "cdata" }>): void {
  if (!frame) {
    if (token.kind !== "text" || !token.whitespace) malformed("character data outside the document element");
    return;
  }
  frame.textBytes += token.sourceBytes;
  xmlLimit("textBytes", frame.textBytes);
  if (token.value) frame.text.push(token.value);
}

export function readXmlPart(bytes: Uint8Array, charge?: () => void): XmlReadResult {
  const stack: Frame[] = [];
  const advisories = new XmlAdvisoryLog();
  const namespace = new NamespaceBindings();
  const table = new XmlNameTable();
  let root: XmlElement | undefined;
  let elements = 0;
  const result = tokenizeXml(bytes, (token) => {
    const parent = stack[stack.length - 1];
    switch (token.kind) {
      case "start": {
        xmlLimit("depth", stack.length + 1);
        xmlLimit("elementsPerPart", ++elements);
        if (!parent && root) return malformed("multiple document elements");
        namespace.open(token.attributes);
        const resolved = resolveElement(token.name, token.attributes, namespace, table);
        if (!advisories.full) advisories.add(elementAdvisories(token.name, resolved.namespaceURI, resolved.attributes));
        const children: XmlNode[] = [];
        const element: XmlElement = { name: token.name, namespaceURI: resolved.namespaceURI, attributes: resolved.attributes, children };
        if (parent) {
          flush(parent);
          parent.children.push(element);
          parent.textBytes = 0;
        } else root = element;
        if (token.empty) namespace.close();
        else stack.push({ element, children, text: [], textBytes: 0 });
        break;
      }
      case "end":
        if (!parent || token.name !== parent.element.name) return malformed("mismatched XML end tag");
        flush(parent);
        stack.pop();
        namespace.close();
        break;
      case "text":
      case "cdata":
        appendText(parent, token);
        break;
      case "instruction":
        advisories.add(token.advisories);
        break;
    }
  }, charge);

  if (result.status === "refused") return result;
  if (!root || stack.length) return malformedXml(root ? "unclosed XML element" : "missing XML document element");
  return { status: "ok", root, advisories: advisories.advisories };
}
