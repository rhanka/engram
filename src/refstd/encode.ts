import { isDeepStrictEqual } from "node:util";
import { READ_BOUNDS } from "../diagram-pivot/bounds.js";
import type { XmlAttribute, XmlElement, XmlNode } from "../diagram-pivot/xml-read.js";
import { writeXml } from "../diagram-pivot/xml-write.js";
import { decodeMessage } from "./decode.js";
import { prefixOf, registryPrefixes, snapshotOptions, splitName, XML, XMLNS } from "./codec-names.js";
import {
  closed, copyList, hasFields, listLength, ownFields, reject, unwrap,
  type CodecOptions, type MessageAttribute, type MessageElement, type MessageResult, type MessageValue, type QNameValue,
} from "./codec-types.js";

type PendingChild = string | { child: Record<string, unknown> } | { text: string; value: QNameValue };

function qname(fields: Record<string, unknown>): QNameValue {
  if (!hasFields(fields, ["qname"]) || typeof fields.qname !== "string") {
    return reject("refstd-codec-invalid", "Invalid message QName");
  }
  return { qname: fields.qname };
}

class MessageWriter {
  private readonly bindings: ReadonlyMap<string, string>;
  private readonly order: ReadonlyMap<string, number>;
  private readonly inScope = new Set([XML]);
  private count = 0;
  private tokens = 1; // The root start token has no parent to charge it.

  constructor(options: CodecOptions) {
    this.bindings = registryPrefixes(options.namespaces);
    this.order = new Map([...this.bindings.keys()].map((uri, index) => [uri, index]));
  }

  private format(expanded: string, used: Set<string>): { name: string; namespaceURI: string | null } {
    const { local, uri } = splitName(expanded);
    if (uri === null) return { name: local, namespaceURI: null };
    used.add(uri);
    return { name: prefixOf(this.bindings, uri) + ":" + local, namespaceURI: uri };
  }

  private value(value: MessageValue, used: Set<string>): string {
    return typeof value === "string" ? value : this.format(value.qname, used).name;
  }

  private attribute(input: MessageAttribute): MessageAttribute {
    const fields = ownFields(input);
    const { name, value } = fields;
    if (!hasFields(fields, ["name", "value"]) || typeof name !== "string") {
      return reject("refstd-codec-invalid", "Invalid message attribute");
    }
    return { name, value: typeof value === "string" ? value : qname(ownFields(value)) };
  }

  private element(fields: Record<string, unknown>, depth: number): { xml: XmlElement; tree: MessageElement } {
    const limits = READ_BOUNDS.xml;
    if (depth > limits.depth || ++this.count > limits.elementsPerPart) {
      return reject("refstd-xml-invalid", "Message tree exceeds XML element bounds");
    }
    const { name, path, carried } = fields;
    if (!hasFields(fields, ["name", "path", "carried", "attributes", "children"]) ||
        typeof name !== "string" || typeof path !== "string" || typeof carried !== "boolean") {
      return reject("refstd-codec-invalid", "Invalid message element");
    }
    const attributeList = fields.attributes as MessageElement["attributes"];
    const childList = fields.children as MessageElement["children"];
    const attributeCount = listLength(attributeList);
    const childCount = listLength(childList);
    if (attributeCount > limits.attributesPerElement) return reject("refstd-xml-invalid", "Too many message attributes");
    // Each child contributes a text or start token. A nonempty element also has an end token.
    this.tokens += childCount + Number(childCount > 0);
    if (this.tokens > limits.tokensPerFile) return reject("refstd-xml-invalid", "Message exceeds XML tokensPerFile bound");

    const used = new Set<string>();
    const tag = this.format(name, used);
    const treeAttributes = copyList(attributeList, (attr) => this.attribute(attr), attributeCount);
    const attributes: XmlAttribute[] = treeAttributes.map((attr) => ({
      ...this.format(attr.name, used), value: this.value(attr.value, used),
    }));
    // Collect the node's own QName bindings before opening its scope for descendants.
    const pending = copyList(childList, (item): PendingChild => {
      if (typeof item === "string") return item;
      const child = ownFields(item);
      if (!Object.hasOwn(child, "qname")) return { child };
      const value = qname(child);
      return { text: this.value(value, used), value };
    }, childCount);
    const opened = [...used].filter((uri) => !this.inScope.has(uri))
      .sort((a, b) => this.order.get(a)! - this.order.get(b)!);
    const declarations = opened.map((uri) => ({
      name: "xmlns:" + prefixOf(this.bindings, uri), value: uri, namespaceURI: XMLNS,
    }));
    for (const uri of opened) this.inScope.add(uri);
    const children: XmlNode[] = [];
    const treeChildren: MessageElement["children"][number][] = [];
    for (const entry of pending) {
      if (typeof entry === "string") {
        children.push(entry);
        treeChildren.push(entry);
      } else if ("child" in entry) {
        const child = this.element(entry.child, depth + 1);
        children.push(child.xml);
        treeChildren.push(child.tree);
      } else {
        children.push(entry.text);
        treeChildren.push(entry.value);
      }
    }
    for (const uri of opened) this.inScope.delete(uri);
    return {
      xml: { ...tag, attributes: [...declarations, ...attributes], children },
      tree: { name, path, carried, attributes: treeAttributes, children: treeChildren },
    };
  }

  write(input: MessageElement): { bytes: Uint8Array; tree: MessageElement } {
    const { xml, tree } = this.element(ownFields(input), 1);
    const output = writeXml(xml);
    if (output.status === "refused") {
      return reject("refstd-xml-invalid", output.diagnostics[0]?.message ?? "XML writer refused the message");
    }
    return { bytes: output.bytes, tree };
  }
}

/** Serialize a tree already validated by decode. */
export function writeMessage(tree: MessageElement, options: CodecOptions): MessageResult<Uint8Array> {
  return closed(() => new MessageWriter(snapshotOptions(options)).write(tree).bytes);
}

export function encode(tree: MessageElement, options: CodecOptions): MessageResult<Uint8Array> {
  return closed(() => {
    const snapshot = snapshotOptions(options);
    const output = new MessageWriter(snapshot).write(tree);
    const rebuilt = unwrap(decodeMessage(output.bytes, snapshot));
    if (!isDeepStrictEqual(rebuilt, output.tree)) return reject("refstd-codec-invalid", "Tree differs from the registry-derived message");
    return output.bytes;
  });
}
