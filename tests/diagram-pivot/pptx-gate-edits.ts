import assert from "node:assert/strict";
import { canonicalBytes, digestOfPreimage } from "../../src/ontology-guardian/canonical.js";
import type { TamperFault } from "../../src/diagram-pivot/gate.js";
import type { Part, SectionRecord } from "../../src/diagram-pivot/pptx/contracts.js";
import { pack } from "../../src/diagram-pivot/pptx/opc.js";
import { R } from "../../src/diagram-pivot/pptx/xml.js";
import { readXml, type XmlElement } from "../../src/diagram-pivot/xml-read.js";
import { writeXml } from "../../src/diagram-pivot/xml-write.js";
import { idOf, metadata } from "./pptx-edge-fixture.js";
import { archiveOf, key, slideId } from "./pptx-gate-fixtures.js";
import { attr, child, style } from "./pptx-node-fixture.js";

type Page = { id: number; objects: XmlElement[]; tagParts: Part[] };

export function rewrite(node: XmlElement, edit: (item: XmlElement) => XmlElement): XmlElement {
  return edit({ ...node, children: node.children.map(c => typeof c === "string" ? c : rewrite(c, edit)) });
}

export function set(node: XmlElement, changes: Record<string, string>) {
  return { ...node, attributes: node.attributes.map(a => ({ ...a, value: changes[a.name] ?? a.value })) };
}

function xml(root: XmlElement) {
  const result = writeXml(root);
  assert(result.status === "ok");
  return result.bytes;
}

// Recover slides and relationships from the gate's actual copy. C2a writes the edited trees through E4.
export function repack(bytes: Uint8Array, edit: (page: Page) => void, fault?: TamperFault, theme = style.theme) {
  const graph = archiveOf(bytes);
  function parts(source: string, type: string): Part[] {
    const parts: Part[] = [];
    for (const [relId, link] of graph.relationships.get(source)!) {
      if (link.type !== R + "/" + type) continue;
      const { name, contentType, bytes } = graph.parts.get(link.target)!;
      assert(contentType);
      parts.push({ name, contentType, bytes, relId, relType: link.type });
    }
    return parts;
  }
  const slides = graph.slides.map(({ name, id }) => {
    const root = graph.parts.get(name)!.root!;
    const tree = child(child(root, "p:cSld"), "p:spTree");
    const objects = tree.children.filter((c): c is XmlElement =>
      typeof c !== "string" && (c.name === "p:sp" || c.name === "p:cxnSp"));
    const page = { id, objects, tagParts: parts(name, "tags") };
    edit(page);
    return page;
  });
  let custom = parts(graph.presentation, "customXml")[0]!;
  if (fault === "binding-removed" || fault === "digest-altered") {
    const root = graph.parts.get(custom.name)!.root!;
    const { body } = JSON.parse(root.children.join(""));
    if (fault === "binding-removed") {
      const record: SectionRecord = body.records[0];
      const { carrierDigest, ...carrier } = record.carrier;
      const reduced = { ...carrier, ledger: carrier.ledger.slice(1) };
      const digest = digestOfPreimage(reduced);
      body.records[0] = { ...record, carrier: { ...reduced, carrierDigest: digest } };
      const page = slides.find(s => s.id === record.slideId)!;
      page.tagParts = page.tagParts.map(p => tagged(p, { CARRIER_DIGEST: digest }));
    }
    const digest = fault === "digest-altered" ? "0".repeat(64) : digestOfPreimage(body);
    custom = { ...custom, bytes: xml({ ...root, children: [canonicalBytes({ body, digest })] }) };
  }
  const result = pack(style.sizeEMU, theme, slides, fault === "carrier-stripped" ? undefined : custom);
  assert(result instanceof Uint8Array);
  return result;
}

function base32(text: string) {
  const bits = [...new TextEncoder().encode(text)].map(b => b.toString(2).padStart(8, "0")).join("");
  return bits.match(/.{1,5}/g)!.map(b => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"[parseInt(b.padEnd(5, "0"), 2)]).join("");
}

function tagged(part: Part, fields: Record<string, string>) {
  const parsed = readXml(part.bytes);
  assert(parsed.status === "ok");
  const bytes = xml(rewrite(parsed.root, node => {
    const value = fields[attr(node, "name") ?? ""];
    return value ? set(node, { val: base32(value) }) : node;
  }));
  return { ...part, bytes };
}

function shape(page: Page, section: string, ref: string) {
  return page.objects.find(o => attr(metadata(o), "name") === "engram-" + key(section, ref))!;
}

function insert(page: Page, template: XmlElement, id: string, ref: string) {
  const tag = page.tagParts.find(p => p.relId === "tag" + idOf(template))!;
  const occurrence = key("B", ref);
  const part = tagged(tag, {
    KEY: occurrence, FOREIGN_ID: page.id + ":" + id, ENTITY: ref, OCCURRENCE: ref, TYPE: "grouping",
  });
  page.tagParts.push({ ...part, name: "ppt/tags/new" + id + ".xml", relId: "new" + id });
  page.objects.push(rewrite(template, node => {
    if (node.name === "p:cNvPr") return set(node, { id, name: "engram-" + occurrence, descr: "[engram:" + occurrence + "]" });
    if (node.name === "p:tags") return set(node, { "r:id": "new" + id });
    if (node.name === "p:txBody") return { ...node, children: node.children.slice(0, 2).concat(node.children.slice(-1)) };
    return node.name === "a:t" ? { ...node, children: [ref] } : node;
  }));
}

export function script(bytes: Uint8Array) {
  return editDiagrams(bytes, slideId("A"), slideId("B"), 81920, style.theme);
}

export function editDiagrams(bytes: Uint8Array, a: number, b: number, dx: number, theme: typeof style.theme, prefix = "") {
  return repack(bytes, page => {
    if (page.id === a) {
      const beta = shape(page, "A", prefix + "Beta"), alpha = shape(page, "A", prefix + "Alpha");
      page.objects = page.objects.filter(o => o !== beta).map(o => rewrite(o, node => {
        if (node.name === "a:endCxn") return set(node, { id: idOf(alpha)! });
        if (node.name !== "p:cNvCxnSpPr") return node;
        return { ...node, children: [child(node, "a:endCxn")] };
      }));
      return;
    }
    if (page.id !== b) return;
    const alpha = shape(page, "B", prefix + "Alpha");
    page.objects.push(rewrite(alpha, n => n.name === "p:cNvPr" ? set(n, { id: "91" }) : n));
    insert(page, shape(page, "B", prefix + "Beta"), "92", prefix + "Other");
    insert(page, shape(page, "B", prefix + "Beta"), "93", prefix + "Unknown");
    page.objects[page.objects.indexOf(alpha)] = rewrite(alpha, node => {
      if (node.name === "a:t" && node.children[0] === "Alpha") return { ...node, children: ["Renamed"] };
      if (node.name === "a:off") return set(node, { x: String(Number(attr(node, "x")) + dx) });
      return node.name === "a:srgbClr" ? set(node, { val: "00AA00" }) : node;
    });
  }, undefined, theme);
}
