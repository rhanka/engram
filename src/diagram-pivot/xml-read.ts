import { malformed, malformedXml, xmlLimit } from "./xml-limits.js";
import { resolveElement } from "./xml-namespaces.js";
import type { NamespaceScope, XmlAttribute } from "./xml-namespaces.js";
import { tokenizeXml } from "./xml-tokens.js";
import type { XmlToken } from "./xml-tokens.js";
import type { Refused } from "./port.js";

export type { XmlAttribute } from "./xml-namespaces.js";
export type XmlNode = XmlElement | string;

export interface XmlElement {
  readonly name: string;
  readonly namespaceURI: string | null;
  readonly attributes: readonly XmlAttribute[];
  /** Adjacent text and CDATA are coalesced into one nonempty string. */
  readonly children: readonly XmlNode[];
}

export type XmlReadResult = Refused | { readonly status: "ok"; readonly root: XmlElement };

interface Frame {
  readonly element: XmlElement;
  readonly children: XmlNode[];
  readonly scope: NamespaceScope | undefined;
  textBytes: number;
}

function appendText(frame: Frame | undefined, token: Extract<XmlToken, { kind: "text" | "cdata" }>): void {
  if (!frame) {
    if (token.kind !== "text" || !token.whitespace) malformed("character data outside the document element");
    return;
  }
  frame.textBytes += token.sourceBytes;
  xmlLimit("textBytes", frame.textBytes);
  if (!token.value) return;
  const last = frame.children.length - 1;
  const previous = frame.children[last];
  if (typeof previous === "string") frame.children[last] = previous + token.value;
  else frame.children.push(token.value);
}

export function readXml(bytes: Uint8Array): XmlReadResult {
  const stack: Frame[] = [];
  let root: XmlElement | undefined;
  let elements = 0;
  const result = tokenizeXml(bytes, (token) => {
    const parent = stack[stack.length - 1];
    switch (token.kind) {
      case "start": {
        xmlLimit("depth", stack.length + 1);
        xmlLimit("elementsPerPart", ++elements);
        if (!parent && root) return malformed("multiple document elements");
        const { namespaceURI, attributes, scope } = resolveElement(token.name, token.attributes, parent?.scope);
        const children: XmlNode[] = [];
        const element: XmlElement = { name: token.name, namespaceURI, attributes, children };
        if (parent) {
          parent.children.push(element);
          parent.textBytes = 0;
        } else root = element;
        if (!token.empty) stack.push({ element, children, scope, textBytes: 0 });
        break;
      }
      case "end":
        if (!parent || token.name !== parent.element.name) return malformed("mismatched XML end tag");
        stack.pop();
        break;
      case "text":
      case "cdata":
        appendText(parent, token);
        break;
    }
  });

  if (result.status === "refused") return result;
  if (!root || stack.length) return malformedXml(root ? "unclosed XML element" : "missing XML document element");
  return { status: "ok", root };
}
