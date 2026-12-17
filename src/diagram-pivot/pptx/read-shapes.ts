import type { XmlElement } from "../xml-read.js";
import { malformed } from "../zip-binary.js";
import type { PartGraph, SectionRecord } from "./contracts.js";
import { uncertain } from "./read-custom.js";
import { attr, named } from "./read-rels.js";
import { child, children, markers, tagReader, type Role, type Tags } from "./read-tags.js";
import { shapeOwners } from "./shape-ids.js";
import { A, P } from "./xml.js";

type Binding = Readonly<{ key: string; role: Role; record: SectionRecord }>;
export type Shape = Readonly<{
  element: XmlElement; nv: XmlElement; connector: boolean; slideId: number; foreignId: string;
  record: SectionRecord; binding?: Binding; tags?: Tags; key?: string; role: Role;
  markers: ReturnType<typeof markers>;
}>;

function paragraph(p: XmlElement) {
  let text = "";
  for (const run of p.children) {
    if (typeof run === "string") continue;
    if (named(run, A, "br")) text += "\n";
    if (named(run, A, "r") || named(run, A, "fld")) {
      for (const t of children(run, A, "t")) text += t.children.join("");
    }
  }
  return text;
}

/** C3 gives every diagram node a caption, and only compensating edge labels a caption. */
export function nameOf(shape: Shape) {
  const { element, key, record, role } = shape;
  const paragraphs = children(child(element, P, "txBody"), A, "p");
  const caption = key && (role === "edge-label"
    ? record.approximations[key]?.includes("end-approximated") : Object.hasOwn(record.ids.primary, key));
  if (caption) paragraphs.shift();
  return paragraphs.length ? paragraphs.map(paragraph).join("\n") : undefined;
}

function indices(records: readonly SectionRecord[]) {
  const bindings = new Map<string, Binding>();
  const sections = new Map<string, SectionRecord>();
  const unique = new Map<number, SectionRecord | undefined>();
  for (const record of records) {
    const { slideId, sectionId } = record;
    unique.set(slideId, unique.has(slideId) ? undefined : record);
    sections.set(sectionId, record);
    for (const [id, owner] of shapeOwners(record.ids)) bindings.set(slideId + ":" + id, { ...owner, record });
  }
  return { bindings, sections, unique };
}

export function readShapes(graph: PartGraph, records: readonly SectionRecord[]) {
  const { bindings, sections, unique } = indices(records);
  const readTags = tagReader(graph);
  const shapes: Shape[] = [];
  const seen = new Set<string>();
  for (const { id: slideId, name } of graph.slides) {
    const root = graph.parts.get(name)?.root;
    const tree = child(child(root, P, "cSld"), P, "spTree");
    if (!tree) return malformed("missing slide shape tree", name);
    for (const element of tree.children) {
      if (typeof element === "string" || named(element, P, "nvGrpSpPr") || named(element, P, "grpSpPr")) continue;
      const connector = named(element, P, "cxnSp");
      if (!connector && !named(element, P, "sp")) return uncertain(name, "unsupported slide object");
      const nv = child(element, P, connector ? "nvCxnSpPr" : "nvSpPr");
      const props = child(nv, P, "cNvPr");
      const raw = props && attr(props, "id");
      if (!nv || !props || !raw || !/^[1-9]\d*$/.test(raw) || Number(raw) > 0xffffffff) {
        return malformed("invalid shape identity", name);
      }
      const foreignId = slideId + ":" + raw;
      if (seen.has(foreignId)) return uncertain(foreignId, "repeated shape ID", "codec-instance-indistinct");
      seen.add(foreignId);
      const binding = bindings.get(foreignId);
      const result = readTags(name, nv);
      if (result.status !== "ok") return result;
      const { tags } = result;
      if (!connector && !binding && !tags && attr(props, "name") === "deck-" + raw) continue;
      const record = tags ? sections.get(tags.SECTION) : binding?.record ?? unique.get(slideId);
      // A valid primary tag identifies the section. Preserve a competing binding for quarantine.
      if (!record || (binding && binding.record !== record && binding.role !== "primary")) {
        return uncertain(foreignId, "ambiguous section ownership");
      }
      if (tags && tags.CARRIER_DIGEST !== record.carrier.carrierDigest) return uncertain(foreignId, "wrong tag digest");
      if (binding && tags && (binding.role !== tags.ROLE || (binding.role !== "primary" &&
        (tags.KEY !== binding.key || tags.FOREIGN_ID !== foreignId)))) {
        return uncertain(foreignId, "inconsistent helper binding");
      }
      const role = tags?.ROLE ?? binding?.role ?? "primary";
      const key = tags?.KEY ?? binding?.key;
      shapes.push({ element, nv, connector, slideId, foreignId, record, binding, tags, role, key, markers: markers(props) });
    }
  }
  return { status: "ok" as const, shapes };
}
