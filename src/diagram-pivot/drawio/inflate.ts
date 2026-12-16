// The diagram part of a drawio file: plain mxGraphModel, or the deflated
// form a draw.io save writes (base64 text in place of the model). Inflating
// runs through the host's injected port under the same budgets (r4 §7.2),
// and the inflated XML then takes the bounded reader and its vocabulary
// refusals like any other part.
import { checkLimit, forbiddenRefusal, READ_BOUNDS } from "../bounds.js";
import type { CodecDiagnostic } from "../port.js";
import { readXml } from "../xml-read.js";
import type { XmlAdvisory, XmlElement } from "../xml-read.js";
import { isRefused } from "../zip-closed.js";
import type { DrawioFailedExtract, DrawioReadOptions } from "./codec.js";

const malformed = (path: string, message: string): CodecDiagnostic =>
  ({ kind: "refused", code: "codec-read-malformed", message, path });
const failed = (diagnostics: DrawioFailedExtract["diagnostics"]): DrawioFailedExtract =>
  ({ status: "refused", diagnostics });

export function elementsOf(element: XmlElement, name?: string): XmlElement[] {
  return element.children.filter(
    (child): child is XmlElement => typeof child !== "string" && (name === undefined || child.name === name),
  );
}
export const textOf = (element: XmlElement): string =>
  element.children.filter((child): child is string => typeof child === "string").join("");

/** Vocabulary-aware rejection (xml-read contract): an advisory hint in this
 * vocabulary is a named forbidden construct, refused closed. */
export function advisoryRefusal(advisories: readonly XmlAdvisory[]): DrawioFailedExtract | undefined {
  const first = advisories[0];
  if (first === undefined) return undefined;
  return failed(forbiddenRefusal(first.code === "include-element-hint" ? "xinclude" : "external-target").diagnostics);
}

const BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function base64Decode(text: string): Uint8Array | undefined {
  const clean = text.replace(/\s/g, "");
  if (clean.length % 4 === 1) return undefined;
  const padding = clean.endsWith("==") ? 2 : clean.endsWith("=") ? 1 : 0;
  if (padding > 0 && clean.length % 4 !== 0) return undefined;
  const body = padding > 0 ? clean.slice(0, -padding) : clean;
  if ([...body].some((char) => !BASE64.includes(char))) return undefined;
  const bytes: number[] = [];
  for (let index = 0; index < body.length; index += 4) {
    const group = body.slice(index, index + 4);
    const values = [...group].map((char) => BASE64.indexOf(char));
    const triple = [(values[0]! << 2) | (values[1]! >> 4), ((values[1]! & 15) << 4) | (values[2]! >> 2), ((values[2]! & 3) << 6) | values[3]!];
    bytes.push(...triple.slice(0, group.length === 4 ? 3 : group.length - 1));
  }
  return new Uint8Array(bytes);
}

export type ModelRead = { readonly status: "ok"; readonly model: XmlElement } | DrawioFailedExtract;

function inflatedModel(text: string, options: DrawioReadOptions): ModelRead {
  if (options.inflateRaw === undefined) {
    return failed([malformed("diagram", "a deflated draw.io diagram requires an inflateRaw port")]);
  }
  const compressed = base64Decode(text);
  if (compressed === undefined) return failed([malformed("diagram", "the deflated diagram is not base64")]);
  let inflated: unknown;
  try { inflated = options.inflateRaw(compressed, READ_BOUNDS.archive.inflatedPerEntryBytes); }
  catch { return failed([malformed("diagram.inflate", "deflate decompression failed")]); }
  if (!(inflated instanceof Uint8Array)) {
    return isRefused(inflated) ? failed(inflated.diagnostics)
      : failed([malformed("diagram.inflate", "the inflateRaw port returned an invalid result")]);
  }
  const bound = checkLimit("archive.inflatedPerEntryBytes", inflated.byteLength);
  if (bound.status !== "ok") return failed(bound.diagnostics);
  let decodedXml: string;
  try { decodedXml = new TextDecoder("utf-8", { fatal: true }).decode(inflated); }
  catch { return failed([malformed("diagram", "the inflated diagram is not UTF-8")]); }
  let xmlText = decodedXml;
  if (!decodedXml.replace(/^\uFEFF/, "").trimStart().startsWith("<")) {
    try { xmlText = decodeURIComponent(decodedXml); }
    catch { return failed([malformed("diagram", "the inflated diagram is not URL-encoded XML")]); }
  }
  const read = readXml(new TextEncoder().encode(xmlText));
  if (read.status !== "ok") return failed(read.diagnostics);
  const refused = advisoryRefusal(read.advisories);
  if (refused) return refused;
  if (read.root.name !== "mxGraphModel") return failed([malformed("diagram", "the inflated diagram root is not mxGraphModel")]);
  return { status: "ok", model: read.root };
}

export function modelOf(root: XmlElement, options: DrawioReadOptions): ModelRead {
  const diagrams = elementsOf(root, "diagram");
  if (diagrams.length !== 1) return failed([malformed("diagram", "the file carries exactly one diagram")]);
  const diagram = diagrams[0]!;
  const models = elementsOf(diagram, "mxGraphModel");
  if (models.length === 1) return { status: "ok", model: models[0]! };
  if (models.length > 1) return failed([malformed("diagram", "the diagram carries more than one model")]);
  const text = textOf(diagram).trim();
  if (text.length === 0) return failed([malformed("diagram", "the diagram is empty")]);
  return inflatedModel(text, options);
}
