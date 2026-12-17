import type { Refused } from "../port.js";
import { xmlLimit } from "../xml-limits.js";
import { readXmlPart, type XmlElement } from "../xml-read-core.js";
import { forbiddenRefusal } from "../bounds.js";

const INCLUDE = "http://www.w3.org/2001/XInclude";

// The advisory log can fill up before an include. Walk the resolved namespaces
// directly. Recursion is bounded by the reader's depth check.
function includesExternalXml(element: XmlElement): boolean {
  if (element.namespaceURI === INCLUDE) return true;
  for (const child of element.children) {
    if (typeof child !== "string" && includesExternalXml(child)) return true;
  }
  return false;
}

// One counter per archive, including tokens that never reach the XML tree.
export function xmlBudget(): (bytes: Uint8Array) => XmlElement | Refused {
  let tokens = 0;
  const charge = () => xmlLimit("tokensPerFile", ++tokens);
  return bytes => {
    const tree = readXmlPart(bytes, charge);
    if (tree.status === "refused") return tree;
    return includesExternalXml(tree.root) ? forbiddenRefusal("xinclude") : tree.root;
  };
}
