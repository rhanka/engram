import { isDeepStrictEqual } from "node:util";
import { READ_BOUNDS } from "../diagram-pivot/bounds.js";
import type { XmlAttribute, XmlElement, XmlNode } from "../diagram-pivot/xml-read.js";
import { writeXml } from "../diagram-pivot/xml-write.js";
import { decode } from "./decode.js";
import { prefixOf, registryPrefixes, splitName, XML, XMLNS } from "./codec-names.js";
import { closed, reject, unwrap, type CodecOptions, type MessageElement, type MessageResult, type MessageValue } from "./codec-types.js";

class MessageWriter {
  private readonly bindings: ReadonlyMap<string, string>;
  private readonly order: ReadonlyMap<string, number>;
  private readonly inScope = new Set([XML]);
  private count = 0;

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

  private element(tree: MessageElement, depth = 1): XmlElement {
    const limits = READ_BOUNDS.xml;
    if (depth > limits.depth || ++this.count > limits.elementsPerPart ||
        !Array.isArray(tree.attributes) || tree.attributes.length > limits.attributesPerElement ||
        !Array.isArray(tree.children) || tree.children.length > limits.tokensPerFile) {
      return reject("refstd-xml-invalid", "Message tree exceeds XML bounds or has invalid lists");
    }
    const used = new Set<string>();
    const tag = this.format(tree.name, used);
    const attributes: XmlAttribute[] = tree.attributes.map((attr) => ({
      ...this.format(attr.name, used), value: this.value(attr.value, used),
    }));
    // Collect the node's own QName bindings before opening its scope for descendants.
    const childText = tree.children.map((child) =>
      typeof child === "string" || "qname" in child ? this.value(child, used) : undefined);
    const opened = [...used].filter((uri) => !this.inScope.has(uri))
      .sort((a, b) => this.order.get(a)! - this.order.get(b)!);
    const declarations = opened.map((uri) => ({
      name: "xmlns:" + prefixOf(this.bindings, uri), value: uri, namespaceURI: XMLNS,
    }));
    for (const uri of opened) this.inScope.add(uri);
    const children: XmlNode[] = tree.children.map((child, index) => {
      const text = childText[index];
      return text === undefined ? this.element(child as MessageElement, depth + 1) : text;
    });
    for (const uri of opened) this.inScope.delete(uri);
    return { ...tag, attributes: [...declarations, ...attributes], children };
  }

  write(tree: MessageElement): Uint8Array {
    const output = writeXml(this.element(tree));
    if (output.status === "refused") {
      return reject("refstd-xml-invalid", output.diagnostics[0]?.message ?? "XML writer refused the message");
    }
    return output.bytes;
  }
}

/** Serialize a tree already validated by decode. */
export function writeMessage(tree: MessageElement, options: CodecOptions): MessageResult<Uint8Array> {
  return closed(() => new MessageWriter(options).write(tree));
}

export function encode(tree: MessageElement, options: CodecOptions): MessageResult<Uint8Array> {
  return closed(() => {
    const output = unwrap(writeMessage(tree, options));
    const rebuilt = unwrap(decode(output, options));
    if (!isDeepStrictEqual(rebuilt, tree)) return reject("refstd-codec-invalid", "Tree differs from the registry-derived message");
    return output;
  });
}
