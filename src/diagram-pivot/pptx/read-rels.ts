import { forbiddenRefusal } from "../bounds.js";
import type { Refused } from "../port.js";
import { XML_NAME } from "../xml-names.js";
import type { XmlElement } from "../xml-read.js";
import { malformed } from "../zip-binary.js";

export const OFFICE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PACKAGE = "http://schemas.openxmlformats.org/package/2006/relationships";
const SCHEME = /^[a-z][a-z\d+.-]*:/i;

export interface Relationship {
  readonly type: string;
  readonly target: string;
}
export type Links = ReadonlyMap<string, Relationship>;
export type Relationships = ReadonlyMap<string, Links>;

export function named(element: XmlElement, ns: string, local: string): boolean {
  return element.namespaceURI === ns && element.name.slice(element.name.indexOf(":") + 1) === local;
}

export function attr(element: XmlElement, local: string, ns: string | null = null): string | undefined {
  return element.attributes.find(a => a.namespaceURI === ns && a.name.slice(a.name.indexOf(":") + 1) === local)?.value;
}

// Reject disguised separators and dot segments before doing any path arithmetic.
// Keep valid escapes in OPC names (e.g. %20) as written in the ZIP.
export function safePath(path: string): boolean {
  if (/[\\:\u0000-\u001f\u007f]/.test(path)) return false;
  // OPC forbids escaping unreserved characters, so %64eck and deck can't alias.
  for (const match of path.matchAll(/%([\da-f]{2})/gi)) {
    const ch = String.fromCharCode(parseInt(match[1]!, 16));
    if (/[\w.~/\\:\u0000-\u001f\u007f-]/.test(ch)) return false;
  }
  return true;
}

function resolveTarget(source: string, target: string): string | Refused {
  if (SCHEME.test(target.trimStart()) || /^[\\/]{2}/.test(target.trimStart())) return forbiddenRefusal("external-target");
  if (!safePath(target)) return forbiddenRefusal("unsafe-name");
  if (/[?#\s]|%(?![\da-f]{2})/i.test(target)) return malformed("invalid part URI", source);
  const absolute = target.startsWith("/");
  const path = absolute ? [] : source.split("/").slice(0, -1);
  const segments = (absolute ? target.slice(1) : target).split("/");
  for (const segment of segments) {
    if (!segment) return malformed("empty target segment", source);
    if (segment === "..") {
      if (!path.pop()) return forbiddenRefusal("unsafe-name");
    } else if (segment !== ".") path.push(segment);
  }
  if ([".", ".."].includes(segments.at(-1)!)) return malformed("target names a directory", source);
  return path.join("/");
}

// The package scope is the empty string. A part's relationship file sits
// under _rels beside the part, never beside the target.
function sourceOf(name: string): string | undefined {
  if (name === "_rels/.rels") return "";
  const match = /^(.*\/)?_rels\/([^/]+)\.rels$/i.exec(name);
  return match ? (match[1] ?? "") + match[2] : undefined;
}

function parseLinks(source: string, root: XmlElement, names: ReadonlySet<string>): Links | Refused {
  if (!named(root, PACKAGE, "Relationships")) return malformed("invalid relationship root", source);
  const links = new Map<string, Relationship>();
  for (const child of root.children) {
    if (typeof child === "string" && !child.trim()) continue;
    if (typeof child === "string" || !named(child, PACKAGE, "Relationship") || child.children.some(c => typeof c !== "string" || c.trim())) {
      return malformed("invalid relationship element", source);
    }
    const mode = attr(child, "TargetMode") ?? "Internal";
    const external = mode.trim().toLowerCase() === "external";
    if (!external && mode !== "Internal") return malformed("invalid relationship mode", source);
    if (external) return forbiddenRefusal("external-target");
    const id = attr(child, "Id"), type = attr(child, "Type"), raw = attr(child, "Target");
    if (!id || id.includes(":") || !XML_NAME.test(id) || links.has(id) ||
        !type || !SCHEME.test(type) || /\s/.test(type) || !raw) return malformed("invalid relationship fields", source);
    const target = resolveTarget(source, raw);
    if (typeof target !== "string") return target;
    if (!names.has(target) || /\.rels$/i.test(target) || target === "[Content_Types].xml") {
      return malformed("invalid relationship destination", source);
    }
    links.set(id, { type, target });
  }
  return links;
}

function hasDanglingReference(element: XmlElement, links: Links | undefined): boolean {
  for (const a of element.attributes) {
    if (a.namespaceURI === OFFICE && !links?.has(a.value)) return true;
  }
  for (const child of element.children) {
    if (typeof child !== "string" && hasDanglingReference(child, links)) return true;
  }
  return false;
}

// Index by source instead of recursively following links. Master/layout cycles,
// shared targets and unreachable relationship files are all checked once.
export function readRels(roots: ReadonlyMap<string, XmlElement>, names: ReadonlySet<string>): Relationships | Refused {
  const relationships = new Map<string, Links>();
  for (const [name, root] of roots) {
    if (!/\.rels$/i.test(name)) continue;
    const source = sourceOf(name);
    if (source === undefined || (source && !names.has(source)) || /\.rels$/i.test(source) ||
        source === "[Content_Types].xml" || relationships.has(source)) {
      return malformed("invalid relationship source", name);
    }
    const links = parseLinks(source, root, names);
    if ("status" in links) return links;
    relationships.set(source, links);
  }
  for (const [name, root] of roots) {
    if (hasDanglingReference(root, relationships.get(name))) return malformed("unknown relationship ID", name);
  }
  return relationships;
}
