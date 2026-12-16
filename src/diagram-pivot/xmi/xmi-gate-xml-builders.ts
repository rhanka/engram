// engram.sparx-bridge/0.1 — shared XMI gate XML builders (lot M6 helper).
// Small document constructors for the synthetic gate corpora and the
// coverage witnesses, authored in the merged writer emission shapes. Pure.
import { XMI_PINNED_UML_NS, XMI_PINNED_XMI_NS } from "./xmi-inventory.js";

export const enc = new TextEncoder();
export const wrap = (modelBody: string, extBody = ""): Uint8Array => enc.encode(
  `<xmi:XMI xmlns:xmi="${XMI_PINNED_XMI_NS}" xmlns:uml="${XMI_PINNED_UML_NS}" xmi:version="2.5.1">` +
  `<xmi:Documentation exporter="SparxEA" exporterVersion="16.1"/>` +
  `<uml:Model xmi:type="uml:Model" xmi:id="GUID-MODEL" name="Root">${modelBody}</uml:Model>${extBody}</xmi:XMI>`);
export const ext = (body: string): string => `<xmi:Extension extender="ea">${body}</xmi:Extension>`;
export const cls = (id: string, name: string, inner = ""): string =>
  `<packagedElement xmi:type="uml:Class" xmi:id="${id}" name="${name}">${inner}</packagedElement>`;
export const dep = (id: string, client: string, supplier: string, name?: string): string =>
  `<packagedElement xmi:type="uml:Dependency" xmi:id="${id}"${name === undefined ? "" : ` name="${name}"`}>` +
  `<client xmi:idref="${client}"/><supplier xmi:idref="${supplier}"/></packagedElement>`;
export const sheet = (id: string, name: string, stereo: string, inner = "", props = ""): string =>
  `<element xmi:idref="${id}" name="${name}"><properties${stereo === "" ? "" : ` stereotype="${stereo}"`}${props}/>${inner}</element>`;
export const conn = (id: string, src: string, tgt: string, stereo: string, inner = "", props = "", name?: string): string =>
  `<connector xmi:idref="${id}"${name === undefined ? "" : ` name="${name}"`}><source xmi:idref="${src}"/><target xmi:idref="${tgt}"/>` +
  `<properties${stereo === "" ? "" : ` stereotype="${stereo}"`}${props}/>${inner}</connector>`;
export const box = (subject: string, l: number, t: number, r: number, b: number): string =>
  `<element subject="${subject}" geometry="Left=${l};Top=${t};Right=${r};Bottom=${b}"/>`;
export const route = (subject: string, pts?: string): string =>
  `<element subject="${subject}"${pts === undefined ? "" : ` geometry="EDGE=1$${pts}"`}/>`;
export const diagram = (id: string, name: string, type: string, items: string, sheetKids = ""): string =>
  `<diagram xmi:id="${id}" name="${name}" type="${type}">${sheetKids}<elements>${items}</elements></diagram>`;

// NOTE: no lower/upperValue elements here — the merged writer emits them
// without xmi:id, so id-counted positional keys would shift on a stateless
// re-read. Multiplicity admission stays covered by M4 and the gate
// discriminators (uml.low/uml.up), whose export observation is by element.
export const part = (id: string, name: string, dt: string, _low: string, _up: string, _mid: string, flags = ""): string =>
  `<ownedAttribute xmi:type="uml:Property" xmi:id="${id}" name="${name}"${flags}>${dt === "" ? "" : `<type xmi:idref="${dt}"/>`}</ownedAttribute>`;

