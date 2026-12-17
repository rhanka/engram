import { OCCURRENCE_KEY_PATTERN } from "../keys.js";
import type { XmlElement } from "../xml-read.js";
import { malformed } from "../zip-binary.js";
import type { PartGraph } from "./contracts.js";
import { uncertain } from "./read-custom.js";
import { attr, named } from "./read-rels.js";
import { P, R } from "./xml.js";

export function children(parent: XmlElement | undefined, ns: string, local: string): XmlElement[] {
  return parent?.children.filter((child): child is XmlElement =>
    typeof child !== "string" && named(child, ns, local)) ?? [];
}

export function child(parent: XmlElement | undefined, ns: string, local: string) {
  return children(parent, ns, local)[0];
}

export function attribute(element: XmlElement | undefined, name: string) {
  return element && attr(element, name);
}

const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
function decode(value: string) {
  const bytes = new Uint8Array(Math.floor(value.length * 5 / 8));
  let bits = 0, buffer = 0, i = 0;
  for (const ch of value) {
    const n = alphabet.indexOf(ch);
    if (n < 0) return;
    buffer = (buffer << 5) | n;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes[i++] = buffer >>> bits;
    }
  }
  if (bits >= 5 || (buffer & ((1 << bits) - 1))) return;
  try { return utf8.decode(bytes); } catch { return; }
}

const fields = new Set(["SECTION", "KEY", "ROLE", "OCCURRENCE", "PROFILE", "TYPE",
  "ENTITY", "RELATION", "CARRIER_DIGEST", "FOREIGN_ID"]);
const roles = ["primary", "edge-label", "erd-row", "erd-marker", "zone"] as const;
export type Role = typeof roles[number];
export type Tags = Readonly<{
  SECTION: string; KEY: string; ROLE: Role; FOREIGN_ID: string; CARRIER_DIGEST: string;
  ENTITY?: string; RELATION?: string; OCCURRENCE?: string; PROFILE?: string; TYPE?: string;
}>;

function readPart(root: XmlElement, path: string) {
  const tags: Record<string, string> = Object.create(null);
  for (const tag of children(root, P, "tag")) {
    const key = attr(tag, "name");
    if (!key || !fields.has(key)) continue;
    const value = decode(attr(tag, "val") ?? "");
    if (Object.hasOwn(tags, key) || !value?.trim()) return uncertain(path, "invalid or repeated diagram tag");
    tags[key] = value;
  }
  if (!Object.keys(tags).length) return { status: "ok" as const, tags: undefined };
  if (!tags.SECTION || !tags.KEY || !tags.ROLE || !roles.some(role => role === tags.ROLE) || !tags.CARRIER_DIGEST || !tags.FOREIGN_ID
    || !/^[1-9]\d*:[1-9]\d*$/.test(tags.FOREIGN_ID)
    || (tags.ROLE !== "zone" && (!OCCURRENCE_KEY_PATTERN.test(tags.KEY)
      || !tags.OCCURRENCE || !tags.PROFILE || !tags.TYPE || !!tags.ENTITY === !!tags.RELATION))) {
    return uncertain(path, "incomplete diagram tags");
  }
  return { status: "ok" as const, tags: tags as Tags };
}

/** Resolve in slide scope. Copies may legitimately reuse the very same tag part. */
export function tagReader(graph: PartGraph) {
  const cache = new Map<string, ReturnType<typeof readPart>>();
  return (slide: string, nv: XmlElement) => {
    const data = children(child(nv, P, "nvPr"), P, "custDataLst");
    const refs = data.flatMap(list => children(list, P, "tags"));
    if (!refs.length) return { status: "ok" as const, tags: undefined };
    if (refs.length !== 1) return uncertain(slide, "ambiguous tag links");
    const id = attr(refs[0]!, "id", R);
    const link = id && graph.relationships.get(slide)?.get(id);
    if (!link || link.type !== R + "/tags") return malformed("invalid tag link", slide);
    const root = graph.parts.get(link.target)?.root;
    if (!root || !named(root, P, "tagLst")) return malformed("invalid tag part", link.target);
    if (!cache.has(link.target)) cache.set(link.target, readPart(root, link.target));
    return cache.get(link.target)!;
  };
}

// Only bare primary markers carry identity evidence. A helper suffix disqualifies either channel.
export function markers(props: XmlElement) {
  const name = /^engram-(.+)$/.exec(attr(props, "name") ?? "")?.[1];
  const alt = /^\[engram:(.+)\]$/.exec(attr(props, "descr") ?? "")?.[1];
  const primary = (key?: string) => key && OCCURRENCE_KEY_PATTERN.test(key) ? key : undefined;
  return { name: primary(name), alt: primary(alt) };
}
