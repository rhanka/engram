import { refuse } from "../check-internal.js";
import { readXml } from "../xml-read.js";
import type { XmlReadResult } from "../xml-read.js";

const XMI_NAMESPACE = "http://www.omg.org/spec/XMI/20131001";
const UML_NAMESPACE_BASE = "http://www.omg.org/spec/UML/";
const UML_NAMESPACE = UML_NAMESPACE_BASE + "20161101";
const VERSION = "2.5.1";

function localName(name: string): string {
  return name.slice(name.indexOf(":") + 1);
}

function versionMismatch(path: string, message: string): XmlReadResult {
  return refuse([{ kind: "refused", code: "graph-codec-out-of-scope", path, message }]);
}

export function detectXmi(bytes: Uint8Array): XmlReadResult {
  const xml = readXml(bytes);
  if (xml.status === "refused") return xml;

  const { root } = xml;
  if (root.namespaceURI !== XMI_NAMESPACE || localName(root.name) !== "XMI") {
    return versionMismatch("xmi", "expected an XMI 2.5.1 document element");
  }
  const version = root.attributes.find((attribute) =>
    attribute.namespaceURI === XMI_NAMESPACE && localName(attribute.name) === "version");
  if (version && version.value !== VERSION) {
    return versionMismatch("xmi.version", "expected XMI version 2.5.1");
  }

  let hasPinnedUml = false;
  for (const child of root.children) {
    if (typeof child === "string" || !child.namespaceURI) continue;
    const namespace = child.namespaceURI;
    if (namespace === UML_NAMESPACE) hasPinnedUml = true;
    else if (namespace.startsWith(UML_NAMESPACE_BASE) || namespace.startsWith("http://schema.omg.org/spec/UML/")) {
      return versionMismatch("xmi.uml", "expected UML version 2.5.1");
    }
  }
  if (!hasPinnedUml) return versionMismatch("xmi.uml", "expected a UML 2.5.1 element in the XMI document");
  return xml;
}
