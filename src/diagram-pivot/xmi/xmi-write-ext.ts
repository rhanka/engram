// Extension-side helpers for the XMI 2.5.1 writer (lot M5): metadata sheets
// (the A-M3 export rows) and hash-pinned document-extension re-emission.
// Payloads are verified against their holder digests, identifier substitution
// is reversed per extender, and pivot-generated sheets stay authoritative.
import type { CodecDiagnostic } from "../port.js";
import { invalid } from "../check-internal.js";
import type { XmlElement } from "../xml-read.js";
import { readXml } from "../xml-read.js";
import type { MetadataBindings } from "../metadata-bind.js";
import { restoreMetadataIdentifiers } from "../metadata-bind.js";
import { openDocumentExtensions, type DocumentExtensionHolder, type SparxExtDiagnostic } from "../sparx-ext.js";
import { deriveSourceId } from "../sparx-ids.js";
import type { PivotMetadataEntry } from "../metadata-fields.js";
import { collectExtensionIdentifiers, refusedDiag } from "./xmi-admit-metadata.js";
import { XMI_PINNED_XMI_NS, XML_NS, at, hasToken, kid } from "./xmi-write-helpers.js";
import { ownedDiagramIds, stripOwnedSections } from "./xmi-write-views-helpers.js";

export type XmiWriteDiagnostic = CodecDiagnostic | SparxExtDiagnostic;
export interface XmiSheetOptions {
  readonly forcedStereotype?: string; readonly strict?: boolean; readonly mappedTagKeys?: readonly string[];
  readonly skipConstraintText?: string; readonly leakIds?: ReadonlySet<string>;
}
const SCALARS = ["alias", "status", "version", "phase", "author", "created", "modified"] as const;

/** Sheet children for one subject: properties, per-language documentation,
 * tags, documents and constraints, in facet order. Diagnostics refuse, never
 * drop: a comma in a keyword and a strict-unmapped tag are named, and a bound
 * tool identifier inside any value is a leak refusal. */
export function sheetChildren(entry: PivotMetadataEntry | undefined, subjectKey: string, opts: XmiSheetOptions, diags: CodecDiagnostic[]): XmlElement[] {
  const f = entry?.fields, values: string[] = [];
  const attrs = [f?.stereotype ?? opts.forcedStereotype, f?.alias, f?.status, f?.version, f?.phase, f?.author, f?.created, f?.modified];
  const propAttrs = SCALARS.map((name, i) => [name, attrs[i + 1]] as const).filter(([, v]) => v !== undefined);
  if (attrs[0] !== undefined) values.push(attrs[0]);
  for (const [, v] of propAttrs) values.push(v as string);
  let keywords: string | undefined;
  for (const kw of f?.keywords ?? []) { values.push(kw); if (kw.includes(",")) diags.push({ kind: "refused", code: "codec-metadata-invalid-value", path: `metadata{${subjectKey}}.keywords`, message: `keyword cannot be exported through a comma list: ${kw}` }); }
  if ((f?.keywords ?? []).length > 0) keywords = f!.keywords!.join(",");
  const propList = [...(attrs[0] !== undefined ? [at("stereotype", attrs[0])] : []), ...propAttrs.map(([n, v]) => at(n, v as string)), ...(keywords !== undefined ? [at("keywords", keywords)] : [])];
  const out: XmlElement[] = [];
  if (propList.length > 0) out.push(kid("properties", propList));
  for (const d of f?.description ?? []) { values.push(d.text); out.push(kid("documentation", [at("value", d.text), ...(d.lang !== undefined ? [at("xml:lang", d.lang, XML_NS)] : [])])); }
  if ((f?.taggedValues ?? []).length > 0) {
    const tags: XmlElement[] = [];
    for (const t of f!.taggedValues!) {
      values.push(t.key, t.value, t.definitionRef ?? "", t.valueKind ?? "", t.lang ?? "");
      if (opts.strict === true && !(opts.mappedTagKeys ?? []).includes(t.key)) diags.push({ kind: "refused", code: "codec-metadata-tagged-unmapped", path: `metadata{${subjectKey}}.taggedValues.${t.key}`, message: `unmapped tagged value in strict mode: ${t.key}` });
      tags.push(kid("tag", [at("name", t.key), at("value", t.value), ...(t.definitionRef !== undefined ? [at("definitionRef", t.definitionRef)] : []), ...(t.valueKind !== undefined ? [at("valueKind", t.valueKind)] : []), ...(t.lang !== undefined ? [at("xml:lang", t.lang, XML_NS)] : [])]));
    }
    out.push(kid("tags", [], tags));
  }
  if ((f?.documents ?? []).length > 0) out.push(kid("documents", [], f!.documents!.map((d) => { values.push(d.title, d.reference); return kid("document", [at("title", d.title), at("reference", d.reference)]); })));
  let skipped = false;
  const constraints = (f?.constraints ?? []).filter((c) => { if (!skipped && opts.skipConstraintText !== undefined && c.text === opts.skipConstraintText) { skipped = true; return false; } return true; });
  if (constraints.length > 0) out.push(kid("constraints", [], constraints.map((c) => { values.push(c.text); return kid("constraint", [at("kind", c.kind), at("text", c.text)]); })));
  if (opts.leakIds !== undefined) for (const id of opts.leakIds) {
    if (values.some((v) => hasToken(v, id))) { diags.push({ kind: "refused", code: "codec-metadata-guid-leaked", path: `metadata{${subjectKey}}`, message: "a bound tool identifier would leak into the exported sheet" }); break; }
  }
  return out;
}

export interface HolderContext {
  readonly tool: string; readonly extender: string; readonly keys: ReadonlySet<string>; readonly sourceIds: ReadonlySet<string>;
  readonly bindings: MetadataBindings | undefined;
}
export type HolderResult =
  | { readonly status: "ok"; readonly stripped: readonly XmlElement[]; readonly rawRoots: readonly XmlElement[] }
  | { readonly status: "refused"; readonly diagnostics: readonly XmiWriteDiagnostic[] };
const refused = (diagnostics: readonly XmiWriteDiagnostic[]): HolderResult => ({ status: "refused", diagnostics });
const localOf = (name: string): string => name.slice(name.indexOf(":") + 1);
const attrOf = (el: XmlElement, local: string): string | undefined => el.attributes.find((a) => localOf(a.name) === local)?.value;

/** Opens the holder (tamper refuses), then proves every extracted identifier
 * per extender: a bound pivot key restores, a proven derived or current tool
 * identifier and an owned diagram identifier of the writer's own extender
 * pass unchanged, and anything else — a deleted or custom pivot key with no
 * binding included — refuses codec-binding-missing. No shape heuristic. */
export function restoreHolderExtensions(holder: DocumentExtensionHolder, ctx: HolderContext): HolderResult {
  const opened = openDocumentExtensions(holder);
  if (opened.status !== "ok") return refused(opened.diagnostics);
  const decoder = new TextDecoder("utf-8", { fatal: true }), encoder = new TextEncoder();
  const bindings = ctx.bindings ?? [];
  const scoped = (extender: string) => bindings.filter((b) => b.dialect === "xmi-2.5.1" && b.tool === ctx.tool && b.extender === extender);
  const derivedVals = new Set<string>();
  for (const k of ctx.keys) if (!bindings.some((b) => b.dialect === "xmi-2.5.1" && b.tool === ctx.tool && b.pivotKey === k)) derivedVals.add(deriveSourceId("xmi-2.5.1", [k]));
  type Item = { extender: string; text: string; root: XmlElement; boundIds: readonly string[] };
  const items: Item[] = [], diags: XmiWriteDiagnostic[] = [];
  for (const entry of opened.extensions) {
    if (entry.namespace !== XMI_PINNED_XMI_NS) continue;
    let text: string;
    try { text = decoder.decode(entry.bytes); } catch { diags.push(invalid(`extension.${entry.id}`, "extension payload is not valid UTF-8")); continue; }
    const read = readXml(entry.bytes);
    if (read.status !== "ok") { diags.push(...read.diagnostics); continue; }
    if (localOf(read.root.name) !== "Extension" || read.root.namespaceURI !== XMI_PINNED_XMI_NS) { diags.push(invalid(`extension.${entry.id}`, "extension payload root is not xmi:Extension")); continue; }
    const extender = (attrOf(read.root, "extender") ?? entry.id).trim();
    if (extender === "") { diags.push(refusedDiag("codec-metadata-binding-opaque", `extension.${entry.id}`, "xmi:Extension requires non-blank extender")); continue; }
    const extracted = collectExtensionIdentifiers(read.root, extender, ctx.tool, 0).extracted;
    const pivots = new Set(scoped(extender).map((b) => b.pivotKey));
    const diagramIds = extender === ctx.extender ? new Set(ownedDiagramIds(read.root)) : new Set<string>();
    const proven = (v: string): boolean => pivots.has(v) || derivedVals.has(v) || ctx.sourceIds.has(v) || diagramIds.has(v);
    for (const v of new Set(extracted.filter((v) => !proven(v)))) diags.push({ kind: "unverified" as const, code: "codec-binding-missing" as const, path: `extension.${entry.id}`, message: `no binding restores this identifier for export: ${v}` });
    const boundIds = extracted.filter((v) => pivots.has(v));
    if (boundIds.length > 0) for (const b of scoped(extender)) if (hasToken(text, b.sourceId)) { diags.push({ kind: "refused", code: "codec-metadata-guid-leaked", path: `extension.${entry.id}`, message: "a bound tool identifier is present in a substituted extension payload" }); break; }
    items.push({ extender, text, root: read.root, boundIds });
  }
  if (diags.length > 0) return refused(diags);
  const restored = new Map<Item, string>();
  for (const item of items) {
    if (item.boundIds.length === 0) continue;
    const swapped = restoreMetadataIdentifiers([{ extender: item.extender, text: item.text, identifiers: item.boundIds }], bindings, { dialect: "xmi-2.5.1", tool: ctx.tool });
    if (swapped.status !== "ok") return refused(swapped.diagnostics);
    restored.set(item, swapped.fragments[0]!.text);
  }
  const stripped: XmlElement[] = [], rawRoots: XmlElement[] = [];
  for (const item of items) {
    let root = item.root;
    if (item.boundIds.length > 0) {
      const read = readXml(encoder.encode(restored.get(item)!));
      if (read.status !== "ok") return refused(read.diagnostics);
      root = read.root;
    }
    rawRoots.push(root);
    stripped.push(item.extender === ctx.extender ? stripOwnedSections(root) : root);
  }
  return { status: "ok", stripped, rawRoots };
}
