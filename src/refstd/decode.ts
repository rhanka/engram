import { readXml, type XmlElement } from "../diagram-pivot/xml-read.js";
import { XML_SPACE } from "../diagram-pivot/xml-limits.js";
import { contentModel, type ContentModel } from "./grammar.js";
import { indexRecords } from "./record.js";
import { expandedName, prefixOf, registryPrefixes, snapshotOptions, splitName, XML } from "./codec-names.js";
import { matchContent, MAX_GRAMMAR_DEPTH } from "./codec-match.js";
import { readAttributes, readValue, scope, type Bindings } from "./codec-values.js";
import { closed, reject, unwrap, type CodecOptions, type MessageElement, type MessageResult, type MessageValue } from "./codec-types.js";

interface ElementDeclaration {
  readonly path: string;
  readonly name: string;
  readonly type: string;
  readonly nillable: boolean;
  readonly default?: string | null;
  readonly fixed?: string | null;
}

const deepParticle = new RegExp("^(?:[0-9]+/){" + MAX_GRAMMAR_DEPTH + "}[0-9]+(?:/[0-9]+)*$");

class MessageDecoder {
  private readonly models = new Map<string, ContentModel>();
  private readonly carried: ReadonlySet<string>;
  private readonly prefixes: ReadonlyMap<string, string>;
  private matchSteps = 0;

  constructor(private readonly options: CodecOptions) {
    this.carried = new Set(options.carried);
    this.prefixes = registryPrefixes(options.namespaces);
  }

  private type = (path: string): ContentModel => {
    const cached = this.models.get(path);
    if (cached) return cached;
    const model = /^[TEA]\{/.test(path) ? this.contentModel(path) :
      { typePath: path, content: "simple" as const, datatype: path, root: null, attributes: [], enumValues: [] };
    this.models.set(path, model);
    return model;
  };

  private contentModel(path: string): ContentModel {
    const prefix = path + "/";
    // Check registry paths before contentModel recursively constructs the tree.
    for (const record of this.options.records) {
      if ((record.kind === "compositor" || record.kind === "element") &&
          record.path.startsWith(prefix) && deepParticle.test(record.path.slice(prefix.length))) {
        return reject("refstd-match-limit", "Message grammar depth exceeded", record.path);
      }
    }
    return unwrap(contentModel(this.options.records, path));
  }

  private charge = (): void => {
    if (++this.matchSteps > 2_000_000) reject("refstd-match-limit", "Message grammar matching budget exceeded");
  };

  private checkNamespace(name: string): void {
    const { uri } = splitName(name);
    if (uri !== null) prefixOf(this.prefixes, uri);
  }

  private checkValue(value: MessageValue): void {
    if (typeof value !== "string") this.checkNamespace(value.qname);
  }

  private read(element: XmlElement, declaration: ElementDeclaration, inherited: Bindings): MessageElement {
    const bindings = scope(element, inherited);
    const model = this.type(declaration.type);
    const { attributes, nilled } = readAttributes(element, model, declaration, this.type, bindings, this.options);
    this.checkNamespace(declaration.name);
    for (const attr of attributes) {
      this.checkNamespace(attr.name);
      this.checkValue(attr.value);
    }
    return {
      path: declaration.path, name: declaration.name, carried: this.carried.has(declaration.path),
      attributes, children: this.children(element, declaration, model, nilled, bindings),
    };
  }

  private children(
    element: XmlElement, declaration: ElementDeclaration, model: ContentModel, nilled: boolean, bindings: Bindings,
  ): MessageElement["children"] {
    if (nilled || model.content === "empty") {
      if (element.children.length) reject("refstd-content-invalid", "Element must be empty", declaration.path);
      return [];
    }

    const elements = element.children.filter((node): node is XmlElement => typeof node !== "string");
    const text = element.children.filter((node): node is string => typeof node === "string").join("");
    if (model.root) {
      if (!XML_SPACE.test(text)) reject("refstd-content-invalid", "Unexpected text in element-only content", declaration.path);
      const particles = matchContent(model.root, elements.map((node) => expandedName(node.name, node.namespaceURI)), this.charge);
      return elements.map((child, index) => this.read(child, particles[index]!, bindings));
    }
    if (elements.length) reject("refstd-element-unknown", "Simple content cannot contain elements", declaration.path);
    // Absence is represented as absence, including when a schema supplies a value.
    if (!text && (declaration.default != null || declaration.fixed != null)) return [];
    const value = readValue(text, model, bindings, declaration.fixed, this.options);
    this.checkValue(value);
    return text ? [value] : [];
  }

  decode(bytes: Uint8Array): MessageElement {
    const parsed = readXml(bytes);
    if (parsed.status === "refused") {
      return reject("refstd-xml-invalid", parsed.diagnostics[0]?.message ?? "XML reader refused the message");
    }
    const { byPath } = unwrap(indexRecords(this.options.records));
    const root = byPath.get(this.options.rootPath);
    const name = expandedName(parsed.root.name, parsed.root.namespaceURI);
    if (root?.kind !== "element" || !root.path.startsWith("E{") || root.min !== "" || root.name !== name) {
      return reject("refstd-element-unknown", "Message root does not match the registry declaration", name);
    }
    return this.read(parsed.root, root, Object.assign(Object.create(null), { xml: XML }));
  }
}

/** Decode with an already snapshotted registry. */
export function decodeMessage(bytes: Uint8Array, options: CodecOptions): MessageResult<MessageElement> {
  return closed(() => new MessageDecoder(options).decode(bytes));
}

export function decode(bytes: Uint8Array, options: CodecOptions): MessageResult<MessageElement> {
  return closed(() => unwrap(decodeMessage(bytes, snapshotOptions(options))));
}
