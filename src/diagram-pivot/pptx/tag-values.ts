import { invalid, refuse } from "../check-internal.js";
import type { Refused } from "../port.js";
import type { XmlElement } from "../xml-read.js";
import { writeXml } from "../xml-write.js";
import type { Bindings, By, Diagram, Drawing, Part, Slide } from "./contracts.js";
import { shapeOwners } from "./shape-ids.js";
import { element as el, P, R } from "./xml.js";

const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const utf8 = new TextEncoder();

/** PowerPoint can uppercase values. Encode the original bytes in unpadded RFC 4648 base32. */
function encode(value: string): string {
  let bits = 0, buffer = 0, text = "";
  for (const byte of utf8.encode(value)) {
    buffer = (buffer << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      text += alphabet[(buffer >>> bits) & 31];
    }
  }
  return bits ? text + alphabet[(buffer << (5 - bits)) & 31] : text;
}

function tagPart(slideId: number, id: number, fields: By<string>): Part | Refused {
  const tags = Object.entries(fields).map(([name, value]) => el("p:tag", { name, val: encode(value) }));
  const xml = writeXml(el("p:tagLst", { "xmlns:p": P }, tags));
  if (xml.status !== "ok") return xml;
  return {
    name: `ppt/tags/tag${slideId}-${id}.xml`, bytes: xml.bytes, relId: "tag" + id, relType: R + "/tags",
    contentType: "application/vnd.openxmlformats-officedocument.presentationml.tags+xml",
  };
}

function metadata(diagram: Diagram, keyOf: By<string>) {
  const { pivot, viewId } = diagram;
  const view = pivot.views.find(v => v.view === viewId);
  const entities = new Map(pivot.elements.map(e => [e.entity, e]));
  const relations = new Map(pivot.relations.map(r => [r.relation, r]));
  const fields = new Map<string, By<string>>();
  if (!view) return fields;
  for (const item of [...view.nodes, ...view.edges]) {
    const record = "entity" in item ? entities.get(item.entity) : relations.get(item.relation);
    if (!record) continue;
    fields.set(keyOf[item.occurrence]!, {
      OCCURRENCE: item.occurrence, PROFILE: record.profile, TYPE: record.type,
      ...("entity" in item ? { ENTITY: item.entity } : { RELATION: item.relation }),
    });
  }
  return fields;
}

function child(parent: XmlElement | undefined, name: string) {
  return parent?.children.find((x): x is XmlElement => typeof x !== "string" && x.namespaceURI === P && x.name === name);
}

/** Attach one part per emitted shape, leaving paint order and the drawing evidence intact. */
export function tagDrawing(drawing: Drawing, bindings: Bindings, diagram: Diagram, carrierDigest: string):
  Pick<Slide, "objects" | "tagParts"> | Refused {
  const { slideId, ids, slot } = bindings;
  const owners = shapeOwners(ids);
  const refs = metadata(diagram, ids.keyOf);
  const objects: XmlElement[] = [], tagParts: Part[] = [];
  const used = new Set<number>();
  for (const object of drawing.objects) {
    const nv = child(object, object.name === "p:cxnSp" ? "p:nvCxnSpPr" : "p:nvSpPr");
    const props = child(nv, "p:cNvPr"), application = child(nv, "p:nvPr");
    const id = Number(props?.attributes.find(a => a.name === "id")?.value);
    const owner = owners.get(id);
    if (!nv || !props || !application || !owner || used.has(id) || child(application, "p:custDataLst")) {
      return refuse([invalid("drawing.objects", "expected a unique bound shape with untagged nonvisual properties")]);
    }
    used.add(id);
    const { key, role } = owner;
    const fields = role === "zone" ? {} : refs.get(key);
    if (!fields) return refuse([invalid("drawing.objects", "missing semantic record for shape")]);
    const part = tagPart(slideId, id, {
      SECTION: slot.sectionId, KEY: key, ROLE: role, ...fields,
      CARRIER_DIGEST: carrierDigest, FOREIGN_ID: `${slideId}:${id}`,
    });
    if ("status" in part) return part;
    tagParts.push(part);
    const marker = role === "primary" ? key : `${key}:${role}`;
    const attrs = el("p:cNvPr", { name: "engram-" + marker, descr: "[engram:" + marker + "]" }).attributes;
    const attributes = [...props.attributes.filter(a => a.name !== "name" && a.name !== "descr"), ...attrs];
    const link = el("p:custDataLst", {}, [el("p:tags", { "r:id": part.relId })]);
    const children = nv.children.map(item => item === props ? { ...props, attributes }
      : item === application ? { ...application, children: [...application.children, link] } : item);
    objects.push({ ...object, children: object.children.map(item => item === nv ? { ...nv, children } : item) });
  }
  return { objects, tagParts };
}
