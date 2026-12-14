// Neutral fixtures for the drawio codec (C1): the P5 baseline corpus written
// as draw.io XML, with the gate script and tamper faults over its file.
// The tool edits are tree surgery on the generated XML: a move is an
// mxGeometry change, a rename a cell value change, exactly as a draw.io
// save would rewrite those attributes and nothing else.
import { deflateRawSync, inflateRawSync } from "node:zlib";
import { expect } from "vitest";
import { canonicalBytes } from "../../src/ontology-guardian/canonical.js";
import type { GateCorpus, TamperFault } from "../../src/diagram-pivot/gate.js";
import type { CodecRequest } from "../../src/diagram-pivot/port.js";
import { readXml, writeXml } from "../../src/diagram-pivot/codecs.js";
import type { XmlElement } from "../../src/diagram-pivot/codecs.js";
import { CODEC_DIAGNOSTICS } from "../../src/diagram-pivot/codes.js";
import { exportDrawioFiles } from "../../src/diagram-pivot/drawio/files.js";
import type { ImportResult } from "../../src/diagram-pivot/port-change.js";
import { baselines, envelope, objects, ROWS } from "./carrier-json-fixtures.js";
import { FRAME, SECTION } from "./diff-fixtures.js";
import { SCRIPTED } from "./carrier-json-fixtures.js";

export { FRAME, ROWS, SECTION, objects };
export { KEY_ALPHA, KEY_BETA, KEY_LINK } from "./diff-fixtures.js";

type Mut = {
  name: string;
  namespaceURI: string | null;
  attributes: { name: string; value: string; namespaceURI: string | null }[];
  children: (Mut | string)[];
};

function toMut(element: XmlElement): Mut {
  return {
    name: element.name,
    namespaceURI: element.namespaceURI,
    attributes: element.attributes.map((attribute) => ({ ...attribute })),
    children: element.children.map((child) => (typeof child === "string" ? child : toMut(child))),
  };
}

export function parseTree(bytes: Uint8Array): Mut {
  const read = readXml(bytes);
  if (read.status !== "ok") throw new Error(`fixture XML: ${JSON.stringify(read.diagnostics)}`);
  return toMut(read.root);
}

export function writeTree(root: Mut): Uint8Array {
  const written = writeXml(root);
  if (written.status !== "ok") throw new Error(`fixture XML write: ${JSON.stringify(written.diagnostics)}`);
  return written.bytes;
}

/** Applies one simulated tool edit and re-saves the file. */
export function editXml(bytes: Uint8Array, edit: (root: Mut) => void): Uint8Array {
  const root = parseTree(bytes);
  edit(root);
  return writeTree(root);
}

export function childOf(element: Mut, name: string): Mut {
  const found = element.children.find((child): child is Mut => typeof child !== "string" && child.name === name);
  if (found === undefined) throw new Error(`fixture: no <${name}> under <${element.name}>`);
  return found;
}

export function cellById(root: Mut, id: string): Mut {
  const found = rootOf(root).children.find(
    (child): child is Mut => typeof child !== "string" && attrOf(child, "id") === id,
  );
  if (found === undefined) throw new Error(`fixture: no cell ${id}`);
  return found;
}

export function rootOf(root: Mut): Mut {
  return childOf(childOf(childOf(root, "diagram"), "mxGraphModel"), "root");
}

export function attrOf(element: Mut, name: string): string | undefined {
  return element.attributes.find((attribute) => attribute.name === name)?.value;
}

export function setAttr(element: Mut, name: string, value: string): void {
  const found = element.attributes.find((attribute) => attribute.name === name);
  if (found) found.value = value;
  else element.attributes.push({ name, value, namespaceURI: null });
}

/** Rewrites the carrier JSON inside the metadata node, as a tamper would. */
export function editCarrier(bytes: Uint8Array, edit: (carrier: Record<string, unknown>) => void): Uint8Array {
  return editXml(bytes, (root) => {
    const node = childOf(root, "engram-carrier");
    const text = node.children.filter((child): child is string => typeof child === "string").join("");
    const carrier = JSON.parse(text) as Record<string, unknown> & { carrier: Record<string, unknown> };
    edit(carrier.carrier);
    node.children = [canonicalBytes(carrier)];
  });
}

export function request(overrides: Partial<CodecRequest> = {}): CodecRequest {
  return {
    codec: "drawio",
    diagrams: { [SECTION]: { envelope: envelope(), ranks: [], frame: FRAME } },
    ...overrides,
  };
}

/** G2: the tool moves Alpha and relabels Alpha and the relation it draws. */
export function scriptMove(bytes: Uint8Array): Uint8Array | undefined {
  return editXml(bytes, (root) => {
    const alphaCell = cellById(root, "f-alpha");
    const linkCell = cellById(root, "f-link");
    const geometry = childOf(alphaCell, "mxGeometry");
    setAttr(geometry, "x", "30");
    setAttr(geometry, "y", "25");
    setAttr(alphaCell, "value", "Alpha (renamed)");
    setAttr(linkCell, "value", "links (renamed)");
  });
}

/** G3: one tampered copy per fault the gate plants. */
export function tamperWith(bytes: Uint8Array, fault: TamperFault): Uint8Array | undefined {
  if (fault === "carrier-stripped") {
    return editXml(bytes, (root) => {
      root.children = root.children.filter((child) => typeof child === "string" || child.name !== "engram-carrier");
    });
  }
  if (fault === "digest-altered") return editCarrier(bytes, (carrier) => { carrier.semanticDigest = "f".repeat(64); });
  return editCarrier(bytes, (carrier) => { delete carrier.ledger; });
}

/** The host's inflate port, bound in tests from node:zlib (src stays pure). */
export function inflateRaw(bytes: Uint8Array, maxOutputBytes: number): Uint8Array {
  return inflateRawSync(bytes, { maxOutputLength: maxOutputBytes });
}

/** Rewrites the diagram as a real draw.io save does when compressed: the
 * mxGraphModel XML, URL-encoded, deflated and base64, as diagram text. */
export function deflatedDiagram(bytes: Uint8Array, urlEncode = true): Uint8Array {
  return editXml(bytes, (root) => {
    const diagram = childOf(root, "diagram");
    const model = childOf(diagram, "mxGraphModel");
    const written = writeXml(model);
    if (written.status !== "ok") throw new Error("fixture model write");
    const xml = new TextDecoder().decode(written.bytes);
    const payload = urlEncode ? encodeURIComponent(xml) : xml;
    const compressed = deflateRawSync(new TextEncoder().encode(payload));
    diagram.children = [Buffer.from(compressed).toString("base64")];
  });
}

export function corpus(overrides: Partial<GateCorpus> = {}): GateCorpus {
  return {
    rows: ROWS, request: request(), baselines: baselines(),
    script: { bytes: scriptMove, changes: SCRIPTED }, tamper: tamperWith, ...overrides,
  };
}

export function writtenBytes(): Uint8Array {
  const out = exportDrawioFiles(request());
  expect(out.status, JSON.stringify(out)).toBe("ok");
  if (out.status !== "ok") throw new Error("unreachable");
  return out.files[0]!.bytes;
}

export function codes(result: { diagnostics: readonly { code: string }[] }): string[] {
  return result.diagnostics.map((entry) => entry.code);
}

export function closed(result: ImportResult): void {
  expect(result.status === "clean" || result.status === "changed").toBe(false);
  expect(result.changeList).toBeNull();
  expect(result.diagnostics.length).toBeGreaterThan(0);
  for (const code of codes(result)) {
    expect(CODEC_DIAGNOSTICS.some((entry) => entry.code === code), `${code} is a closed code`).toBe(true);
  }
}
