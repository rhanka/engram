import { forbiddenRefusal } from "../bounds.js";
import type { Refused } from "../port.js";
import type { XmlElement } from "../xml-read.js";
import { malformed } from "../zip-binary.js";
import { readZip, type InflateRaw, type ZipReadEntry } from "../zip-read.js";
import { attr, named, OFFICE, readRels, safePath, type Relationships } from "./read-rels.js";
import { xmlBudget } from "./xml-budget.js";

const MANIFEST = "[Content_Types].xml";
const TYPES = "http://schemas.openxmlformats.org/package/2006/content-types";
const PML = "http://schemas.openxmlformats.org/presentationml/2006/main";

export interface ReadPart extends ZipReadEntry {
  readonly contentType?: string;
  readonly root?: XmlElement;
}

export interface SlideRef {
  readonly id: number;
  readonly relId: string;
  readonly name: string;
}

export interface PartGraph {
  readonly status: "ok";
  readonly parts: ReadonlyMap<string, ReadPart>;
  readonly relationships: Relationships;
  readonly presentation: string;
  readonly slides: readonly SlideRef[];
}

function contentTypes(root: XmlElement, names: ReadonlySet<string>) {
  if (!named(root, TYPES, "Types")) return malformed("invalid content types", MANIFEST);
  const defaults = new Map<string, string>(), overrides = new Map<string, string>();
  for (const node of root.children) {
    if (typeof node === "string" && !node.trim()) continue;
    if (typeof node === "string") return malformed("unexpected text", MANIFEST);
    const type = attr(node, "ContentType")?.trim();
    const ext = attr(node, "Extension")?.toLowerCase();
    const part = attr(node, "PartName");
    if (!type) return malformed("missing content type", MANIFEST);
    if (named(node, TYPES, "Default") && ext && !defaults.has(ext)) defaults.set(ext, type);
    else if (named(node, TYPES, "Override") && part?.startsWith("/") && names.has(part.slice(1)) && !overrides.has(part)) {
      overrides.set(part, type);
    } else return malformed("invalid content type declaration", MANIFEST);
  }
  return (name: string) => {
    const base = name.slice(name.lastIndexOf("/") + 1);
    const dot = base.lastIndexOf(".");
    return overrides.get("/" + name) ?? (dot >= 0 ? defaults.get(base.slice(dot + 1).toLowerCase()) : undefined);
  };
}

function orderedSlides(presentation: string, roots: ReadonlyMap<string, XmlElement>, relationships: Relationships) {
  const root = roots.get(presentation);
  if (!root || !named(root, PML, "presentation")) return malformed("invalid presentation", presentation);
  const slides: SlideRef[] = [];
  const ids = new Set<number>(), targets = new Set<string>();
  let found = false;
  for (const list of root.children) {
    if (typeof list === "string" || !named(list, PML, "sldIdLst")) continue;
    if (found) return malformed("duplicate slide list", presentation);
    found = true;
    for (const slide of list.children) {
      if (typeof slide === "string" && !slide.trim()) continue;
      if (typeof slide === "string" || !named(slide, PML, "sldId")) return malformed("invalid slide reference", presentation);
      const raw = attr(slide, "id") ?? "", id = Number(raw);
      const relId = attr(slide, "id", OFFICE);
      const link = relId && relationships.get(presentation)?.get(relId);
      if (!/^\d+$/.test(raw) || id < 256 || id >= 2 ** 31 || ids.has(id) || !relId || !link ||
          link.type !== OFFICE + "/slide" || targets.has(link.target)) return malformed("invalid slide ID or link", presentation);
      const target = roots.get(link.target);
      if (!target || !named(target, PML, "sld")) return malformed("invalid slide part", link.target);
      ids.add(id);
      targets.add(link.target);
      slides.push({ id, relId, name: link.target });
    }
  }
  return slides;
}

/** All names are ZIP paths without a leading slash. No part escapes on refusal. */
export function readArchive(bytes: Uint8Array, inflateRaw?: InflateRaw): PartGraph | Refused {
  const zip = readZip(bytes, { inflateRaw });
  if (zip.status === "refused") return zip;
  const entries = zip.entries.filter(e => !e.name.endsWith("/"));
  const names = new Set(entries.map(e => e.name));
  for (const name of names) {
    if (!safePath(name) || /[?#]|%(?![\da-f]{2})/i.test(name)) return forbiddenRefusal("unsafe-name");
  }
  const manifest = entries.find(e => e.name === MANIFEST);
  if (!manifest) return malformed("missing content types", MANIFEST);
  const parse = xmlBudget();
  const types = parse(manifest.bytes);
  if ("status" in types) return types;
  const typeOf = contentTypes(types, names);
  if (typeof typeOf !== "function") return typeOf;

  const parts = new Map<string, ReadPart>();
  const roots = new Map<string, XmlElement>();
  for (const entry of entries) {
    const { name } = entry;
    const contentType = typeOf(name);
    if (entry !== manifest && !contentType) return malformed("undeclared part", name);
    const xml = /\.(xml|rels)$/i.test(name) || /[+/]xml\s*(?:;|$)/i.test(contentType ?? "");
    const root = entry === manifest ? types : xml ? parse(entry.bytes) : undefined;
    if (root && "status" in root) return root;
    if (root) roots.set(name, root);
    parts.set(name, { ...entry, contentType, root });
  }
  const relationships = readRels(roots, names);
  if ("status" in relationships) return relationships;
  const documents = [...(relationships.get("")?.values() ?? [])].filter(link => link.type === OFFICE + "/officeDocument");
  if (documents.length !== 1) return malformed("expected one office document", "_rels/.rels");
  const presentation = documents[0]!.target;
  const slides = orderedSlides(presentation, roots, relationships);
  if ("status" in slides) return slides;
  return { status: "ok", parts, relationships, presentation, slides };
}
