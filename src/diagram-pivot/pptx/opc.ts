import { invalid, refuse } from "../check-internal.js";
import { compareCodePoints } from "../order.js";
import type { Refused } from "../port.js";
import { XML_QNAME } from "../xml-names.js";
import type { XmlElement } from "../xml-read.js";
import { archive, type Entry } from "./archive.js";
import { layout, master, presentation, slide, type Size } from "./shell.js";
import { themeXml, type ThemeSlots } from "./theme.js";
import { element as el, R } from "./xml.js";

export type { Size, ThemeSlots };

interface Link {
  readonly name: string;
  readonly relId: string;
  readonly relType: string;
}

export interface Part extends Link {
  readonly contentType: string;
  readonly bytes: Uint8Array;
}

export interface Slide {
  readonly id: number;
  readonly objects: readonly XmlElement[];
  readonly tagParts: readonly Part[];
}

const PKG = "http://schemas.openxmlformats.org/package/2006/";
const TYPES = PKG + "content-types";
const RELS = PKG + "relationships";
const MIME = "application/vnd.openxmlformats-officedocument.";
const MAIN = "ppt/presentation.xml";
const MASTER = "ppt/slideMasters/slideMaster1.xml";
const LAYOUT = "ppt/slideLayouts/slideLayout1.xml";
const THEME = "ppt/theme/theme1.xml";

interface TypedEntry extends Entry { readonly contentType: string }

function contentTypes(parts: readonly TypedEntry[]): Entry {
  const overrides = [...parts].sort(byName).map(({ name, contentType }) =>
    el("Override", { PartName: "/" + name, ContentType: contentType }, [], TYPES));
  return { name: "[Content_Types].xml", body: el("Types", { xmlns: TYPES }, [
    el("Default", { Extension: "rels", ContentType: "application/vnd.openxmlformats-package.relationships+xml" }, [], TYPES),
    el("Default", { Extension: "xml", ContentType: "application/xml" }, [], TYPES),
    ...overrides,
  ], TYPES) };
}

function byName(a: { name: string }, b: { name: string }): number {
  return compareCodePoints(a.name, b.name);
}

function relative(dir: string, target: string): string {
  const base = dir.split("/").slice(0, -1);
  const parts = target.split("/");
  let i = 0;
  while (i < base.length && base[i] === parts[i]) i++;
  return "../".repeat(base.length - i) + parts.slice(i).join("/");
}

function relationships(source: string, links: readonly Link[]): Entry {
  const split = source.lastIndexOf("/") + 1;
  const dir = source.slice(0, split);
  const name = dir + "_rels/" + source.slice(split) + ".rels";
  const children = [...links].sort(byName).map((link) => el("Relationship", {
    Id: link.relId, Type: link.relType, Target: relative(dir, link.name),
  }, [], RELS));
  return { name, body: el("Relationships", { xmlns: RELS }, children, RELS) };
}

/** Allocate only the links owned by the shell. Caller references stay unchanged. */
function allocator(reserved: ReadonlySet<string> = new Set()) {
  let next = 1;
  return (name: string, kind: string): Link => {
    while (reserved.has("rId" + next)) next++;
    return { name, relId: "rId" + next++, relType: R + "/" + kind };
  };
}

function partIds(parts: readonly Part[], kind: "tags" | "customXml"): ReadonlySet<string> | undefined {
  const ids = new Set<string>();
  for (const { name, relId, relType, contentType } of parts) {
    if (!XML_QNAME.test(relId) || relId.includes(":") || ids.has(relId)) return undefined;
    ids.add(relId);
    if (/[?#:\s%]/u.test(name) || !name.endsWith(".xml") || relType !== R + "/" + kind) return undefined;
    if (contentType !== (kind === "tags" ? MIME + "presentationml.tags+xml" : "application/xml")) return undefined;
  }
  return ids;
}

function dimension(value: number): boolean {
  return Number.isInteger(value) && value >= 914400 && value <= 51206400;
}

/** Private C2a boundary. Page order is independent of both slide IDs and ZIP order. */
export function pack(
  sizeEMU: Size, theme: ThemeSlots, slides: readonly Slide[], custom?: Part,
): Uint8Array | Refused {
  if (!dimension(sizeEMU.width) || !dimension(sizeEMU.height)) {
    return refuse([invalid("sizeEMU", "slide dimensions must be integer EMUs between 1 and 56 inches")]);
  }
  const style = themeXml(theme);
  if ("status" in style) return style;
  const extra = custom ? [custom] : [];
  const customIds = partIds(extra, "customXml");
  if (!customIds) return refuse([invalid("custom", "invalid custom XML part")]);
  const mainLink = allocator(customIds);
  const toMaster = mainLink(MASTER, "slideMaster");
  const masterLink = allocator();
  const toLayout = masterLink(LAYOUT, "slideLayout");
  const parts: TypedEntry[] = [{ name: THEME, body: style, contentType: MIME + "theme+xml" }];
  const rels = [
    relationships("", [allocator()(MAIN, "officeDocument")]),
    relationships(MASTER, [toLayout, masterLink(THEME, "theme")]),
    relationships(LAYOUT, [allocator()(MASTER, "slideMaster")]),
  ];
  function add(name: string, type: string, body: XmlElement) {
    parts.push({ name, body, contentType: MIME + "presentationml." + type + "+xml" });
  }
  add(MASTER, "slideMaster", master(toLayout.relId));
  add(LAYOUT, "slideLayout", layout());
  const seen = new Set<number>();
  const pages: (Link & { id: number })[] = [];
  for (const [i, { id, objects, tagParts }] of slides.entries()) {
    if (!Number.isInteger(id) || id < 256 || id >= 0x80000000 || seen.has(id)) {
      return refuse([invalid(`slides[${i}].id`, "invalid or duplicate slide ID")]);
    }
    seen.add(id);
    const tagIds = partIds(tagParts, "tags");
    if (!tagIds) return refuse([invalid(`slides[${i}].tagParts`, "invalid tag parts")]);
    const body = slide(objects, tagIds);
    if ("status" in body) return body;
    const name = `ppt/slides/slide${i + 1}.xml`;
    pages.push({ id, ...mainLink(name, "slide") });
    add(name, "slide", body);
    rels.push(relationships(name, [allocator(tagIds)(LAYOUT, "slideLayout"), ...tagParts]));
    for (const part of tagParts) parts.push({ ...part, body: part.bytes });
  }
  add(MAIN, "presentation.main", presentation(sizeEMU, toMaster.relId, pages));
  if (custom) parts.push({ ...custom, body: custom.bytes });
  rels.push(relationships(MAIN, [toMaster, ...pages, ...extra]));
  return archive([contentTypes(parts), ...parts, ...rels]);
}
