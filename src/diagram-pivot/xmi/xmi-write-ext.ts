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
import { rawDiagramIds, stripOwnedSections } from "./xmi-write-views-helpers.js";

export type XmiWriteDiagnostic = CodecDiagnostic | SparxExtDiagnostic;
export interface XmiSheetOptions {
  readonly forcedStereotype?: string; readonly strict?: boolean; readonly mappedTagKeys?: readonly string[];
  readonly skipConstraintText?: string; readonly leakIds?: ReadonlySet<string>;
}
const PIVOT_KEY_RE = /^(?:model|entity|relation|view|part|ext|occ)\//;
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

/** Opens the holder (tamper refuses), restores identifier substitution per
 * extender using actual bindings or proven derivation, and strips only
 * recognized owned sections from the writer's own extender. */
export function restoreHolderExtensions(holder: DocumentExtensionHolder, ctx: HolderContext): HolderResult {
  const opened = openDocumentExtensions(holder);
  if (opened.status !== "ok") return refused(opened.diagnostics);
  const decoder = new TextDecoder("utf-8", { fatal: true }), encoder = new TextEncoder();
  const bindingPivots = new Set((ctx.bindings ?? []).map((b) => b.pivotKey));
  const isPivotKey = (v: string): boolean => ctx.keys.has(v) || bindingPivots.has(v) || PIVOT_KEY_RE.test(v);
  const items: { extender: string; text: string; identifiers: readonly string[]; root: XmlElement; substituted: boolean }[] = [], diags: XmiWriteDiagnostic[] = [];
  for (const entry of opened.extensions) {
    if (entry.namespace !== XMI_PINNED_XMI_NS) continue;
    let text: string;
    try { text = decoder.decode(entry.bytes); } catch { diags.push(invalid(`extension.${entry.id}`, "extension payload is not valid UTF-8")); continue; }
    const read = readXml(entry.bytes);
    if (read.status !== "ok") { diags.push(...read.diagnostics); continue; }
    if (localOf(read.root.name) !== "Extension") { diags.push(invalid(`extension.${entry.id}`, "extension payload root is not xmi:Extension")); continue; }
    const extender = (attrOf(read.root, "extender") ?? entry.id).trim();
    if (extender === "") { diags.push(refusedDiag("codec-metadata-binding-opaque", `extension.${entry.id}`, "xmi:Extension requires non-blank extender")); continue; }
    const extracted = collectExtensionIdentifiers(read.root, extender, ctx.tool, 0).extracted;
    const substituted = extracted.some(isPivotKey);
    if (substituted) for (const b of ctx.bindings ?? []) if (b.dialect === "xmi-2.5.1" && b.tool === ctx.tool && b.extender === extender && hasToken(text, b.sourceId)) { diags.push({ kind: "refused", code: "codec-metadata-guid-leaked", path: `extension.${entry.id}`, message: "a bound tool identifier is present in a substituted extension payload" }); break; }
    items.push({ extender, text, identifiers: extracted, root: read.root, substituted });
  }
  if (diags.length > 0) return refused(diags);
  const subs = items.filter((i) => i.substituted);
  let restored = new Map<typeof items[number], string>();
  if (subs.length > 0) {
    const derived = new Set<string>();
    for (const k of ctx.keys) if (!(ctx.bindings ?? []).some((b) => b.dialect === "xmi-2.5.1" && b.tool === ctx.tool && b.pivotKey === k)) derived.add(deriveSourceId("xmi-2.5.1", [k]));
    for (const s of subs) if (s.extender === ctx.extender) for (const id of rawDiagramIds(s.root, (v) => isPivotKey(v) || ctx.sourceIds.has(v))) derived.add(id);
    const swapped = restoreMetadataIdentifiers(subs.map((s) => ({ extender: s.extender, text: s.text, identifiers: s.identifiers })), ctx.bindings ?? [], { dialect: "xmi-2.5.1", tool: ctx.tool, derived: [...derived] });
    if (swapped.status !== "ok") return refused(swapped.diagnostics);
    restored = new Map(subs.map((s, i) => [s, swapped.fragments[i]!.text] as const));
  }
  const stripped: XmlElement[] = [], rawRoots: XmlElement[] = [];
  for (const item of items) {
    let root = item.root;
    if (item.substituted) {
      const read = readXml(encoder.encode(restored.get(item)!));
      if (read.status !== "ok") return refused(read.diagnostics);
      root = read.root;
    }
    rawRoots.push(root);
    stripped.push(item.extender === ctx.extender ? stripOwnedSections(root) : root);
  }
  return { status: "ok", stripped, rawRoots };
}
