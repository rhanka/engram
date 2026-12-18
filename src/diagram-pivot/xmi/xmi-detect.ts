import { refuse } from "../check-internal.js";
import { readXml } from "../xml-read.js";
import type { XmlElement, XmlReadResult } from "../xml-read.js";

const XMI_NAMESPACE = "http://www.omg.org/spec/XMI/20131001";
const UML_NAMESPACE_BASE = "http://www.omg.org/spec/UML/";
const OLD_UML_NAMESPACE_BASE = "http://schema.omg.org/spec/UML/";
const UML_NAMESPACE = UML_NAMESPACE_BASE + "20161101";
const VERSION = "2.5.1";

function localName(name: string): string {
  return name.slice(name.indexOf(":") + 1);
}

function versionMismatch(path: string, message: string): XmlReadResult {
  return refuse([{ kind: "refused", code: "graph-codec-out-of-scope", path, message }]);
}

function isOtherUml(namespace: string): boolean {
  if (namespace === UML_NAMESPACE + "/UMLDI" || namespace === UML_NAMESPACE + "/UMLDC") return false;
  return namespace.startsWith(UML_NAMESPACE_BASE) || namespace.startsWith(OLD_UML_NAMESPACE_BASE);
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
  const stack: XmlElement[] = [];
  for (const child of root.children) {
    if (typeof child !== "string") stack.push(child);
  }
  while (stack.length > 0) {
    const element = stack.pop()!;
    const namespace = element.namespaceURI;
    if (namespace === UML_NAMESPACE) hasPinnedUml = true;
    else if (namespace && isOtherUml(namespace)) {
      return versionMismatch("xmi.uml", "expected UML version 2.5.1");
    }
    for (const child of element.children) {
      if (typeof child !== "string") stack.push(child);
    }
  }
  if (!hasPinnedUml) return versionMismatch("xmi.uml", "expected a UML 2.5.1 element in the XMI document");
  return xml;
}
