// engram.sparx-carrier/0.1 in XMI 2.5.1 (D1, D3, D4 rule 8, lot L4): the carrier Artifact and its
// extension sheet, extract-first on read, emit-last on write, carrier tags stripped from projection.
import { invalid, isRecord, refuse } from "./check-internal.js";
import type { CodecDiagnostic, Refused } from "./port.js";
import { readXml, type XmlElement } from "./xml-read.js";
import { SPARX_CARRIER_NAME, sparxViewId, type SparxCarrierEnvelope } from "./sparx-carrier.js";
import { sealSparxCarrier } from "./sparx-carrier-seal.js";
import { frameSparxCarrier, readSparxCarrier, recognisesSparxCarrier } from "./sparx-carrier-read.js";
import { checkReservedTags, extractSparxTags, isReservedTagName, reservedTagsIn, sparxRowHash, type SparxCarrierTags } from "./sparx-carrier-tags.js";
import { normaliseCarrierTags, normaliseCarrierText, normaliseSparxSubject, type SparxNormalisedSubject } from "./sparx-carrier-normalise.js";
import { occurrenceKey } from "./keys.js";
import { mismatch } from "./carrier-types.js";
import type { PivotElement, PivotRelation } from "./contract-fields.js";
import type { PivotMetadataEntry } from "./metadata-fields.js";
import { attr, bodyOf, kids } from "./xmi/xmi-map-metadata-helpers.js";
import { localNameOf } from "./xmi/xmi-admit-metadata.js";
import { subjectOf } from "./xmi/xmi-map-shared.js";
import { at, forcedStereotype, kid, xat } from "./xmi/xmi-write-helpers.js";
import type { XmiAdmitResult } from "./xmi/xmi-admit-options.js";
import type { XmiArchiResult } from "./xmi/xmi-map-archi.js";
export interface XmiCarrierExtraction { readonly status: "missing" | "ok" | "unverified"; readonly envelope?: SparxCarrierEnvelope; readonly diagnostics: readonly CodecDiagnostic[]; readonly carrierIds: ReadonlySet<string>; readonly sheetElements: ReadonlySet<XmlElement> }
export interface XmiCarrierPlan { readonly envelope: SparxCarrierEnvelope; readonly viewId: string; readonly framed: string; readonly tagsByRef: ReadonlyMap<string, { readonly engram_id: string; readonly engram_hash: string }> }
export interface XmiCarrierObserved { readonly elements: readonly PivotElement[]; readonly relations: readonly PivotRelation[]; readonly metadata: readonly PivotMetadataEntry[] }
export interface XmiCarrierReprojection extends XmiCarrierObserved { readonly status: "ok"; readonly root: XmlElement; readonly bound: readonly { readonly sourceId: string; readonly pivotKey: string }[]; readonly carrier?: SparxCarrierEnvelope }
const localOf = (el: XmlElement): string => localNameOf(el.name);
const sheetIdOf = (el: XmlElement): string => (attr(el, "xmi:idref") ?? attr(el, "xmi:id") ?? "").trim();
const hashOf = (n: SparxNormalisedSubject): string | undefined => sparxRowHash({ kind: n.kind, engram_id: n.engram_id, record: n.record, ...(n.entry ? { entry: n.entry } : {}) });
function walk(el: XmlElement, fn: (el: XmlElement) => void): void { fn(el); for (const c of el.children) if (typeof c !== "string") walk(c, fn); }
/** D1: reserved name plus header marker, before counting or stereotype resolution; two or more is unverified. */
export function extractXmiCarrier(root: XmlElement): XmiCarrierExtraction {
  try {
    const sheets = new Map<string, XmlElement[]>(), found: { id: string; sheets: XmlElement[]; texts: string[] }[] = [];
    walk(root, (el) => { const id = sheetIdOf(el); if ((localOf(el) === "element" || localOf(el) === "connector") && id !== "") sheets.set(id, [...(sheets.get(id) ?? []), el]); });
    walk(root, (el) => { const id = attr(el, "xmi:id")?.trim() ?? ""; if (localOf(el) === "packagedElement" && attr(el, "name") === SPARX_CARRIER_NAME && attr(el, "xmi:type") === "uml:Artifact" && id !== "") { const mine = sheets.get(id) ?? []; found.push({ id, sheets: mine, texts: mine.flatMap((s) => [...kids(s, "notes"), ...kids(s, "documentation")].map((n) => bodyOf(n)).filter((t): t is string => t !== undefined)) }); } });
    const recognised = found.filter((a) => a.texts.some((t) => recognisesSparxCarrier(SPARX_CARRIER_NAME, normaliseCarrierText(t))));
    if (recognised.length === 0) return { status: "missing", diagnostics: [], carrierIds: new Set(), sheetElements: new Set() };
    const carrierIds = new Set(recognised.map((a) => a.id)), sheetElements = new Set(recognised.flatMap((a) => a.sheets));
    if (recognised.length > 1) return { status: "unverified", diagnostics: [mismatch("carrier", "two or more recognised carrier Artifacts")], carrierIds, sheetElements };
    const read = readSparxCarrier(normaliseCarrierText(recognised[0]!.texts.find((t) => recognisesSparxCarrier(SPARX_CARRIER_NAME, normaliseCarrierText(t)))!));
    return read.status === "ok" ? { status: "ok", envelope: read.envelope, diagnostics: [], carrierIds, sheetElements }
      : { status: "unverified", diagnostics: read.status === "unverified" ? read.diagnostics : [mismatch("carrier", "recognised carrier payload could not be read")], carrierIds, sheetElements };
  } catch { return { status: "unverified", diagnostics: [mismatch("carrier", "carrier extraction failed")], carrierIds: new Set(), sheetElements: new Set() }; }
}
/** M2: the two carrier tags leave a sheet before metadata projection, in strict mode too. */
export function stripXmiCarrierTags(sheet: XmlElement): XmlElement {
  let changed = false;
  const children = sheet.children.flatMap((child) => { if (typeof child === "string" || localOf(child) !== "tags") return [child]; const kept = child.children.filter((tag) => typeof tag === "string" || !isReservedTagName((attr(tag, "name") ?? attr(tag, "key") ?? "").trim())); if (kept.length === child.children.length) return [child]; changed = true; return kept.some((c) => typeof c !== "string") ? [{ ...child, children: kept }] : []; });
  return changed ? { ...sheet, children } : sheet;
}
/** Admission holder hygiene: the carrier sheet and the carrier tags never seal into the holder. */
export function withoutXmiCarrierSheets<T extends { readonly element: XmlElement; readonly extracted: readonly string[] }>(extensions: readonly T[], carrierIds: ReadonlySet<string>): T[] {
  return extensions.map((item) => { const children = item.element.children.flatMap((child) => { if (typeof child === "string" || !["elements", "connectors", "diagrams"].includes(localOf(child))) return [child]; const kept = child.children.filter((s): s is XmlElement => typeof s !== "string" && !carrierIds.has(sheetIdOf(s))).map(stripXmiCarrierTags); return kept.some((c) => typeof c !== "string") || child.children.length === 0 ? [{ ...child, children: kept }] : []; }); return { ...item, element: { ...item.element, children }, extracted: item.extracted.filter((id) => !carrierIds.has(id)) }; });
}
/** Admission counting hygiene: carrier identifiers are discounted before keys or bindings are counted. */
export function discountXmiCarrierIds<T extends { readonly defining: readonly { readonly ref: { readonly sourceId: string } }[]; readonly extracted: readonly string[] }>(collected: T, carrierIds: ReadonlySet<string>): T {
  return { ...collected, defining: collected.defining.filter((d) => !carrierIds.has(d.ref.sourceId)), extracted: collected.extracted.filter((id) => !carrierIds.has(id)) };
}
const labelOf = (kind: string): string => (kind === "element" ? "entity" : "relation");
const entryOf = (metadata: readonly PivotMetadataEntry[] | undefined, kind: string, ref: string): PivotMetadataEntry | undefined => (metadata ?? []).find((e) => e.subject === subjectOf(labelOf(kind), ref));
/** D2/D3: seals one ArchiMate model's carrier, minting each row over its D4-normalised record. */
export function planXmiCarrier(input: { readonly elements: readonly PivotElement[]; readonly relations: readonly PivotRelation[]; readonly metadata?: readonly PivotMetadataEntry[] }): { readonly status: "ok"; readonly plan: XmiCarrierPlan } | Refused {
  try {
    if (!isRecord(input) || !Array.isArray(input.elements) || !Array.isArray(input.relations)) return refuse([invalid("input", "carrier input carries elements and relations")]);
    const records = [...input.elements.map((record) => ({ kind: "element" as const, record, ref: record.entity })), ...input.relations.map((record) => ({ kind: "connector" as const, record, ref: record.relation }))];
    for (const r of records) { const entry = entryOf(input.metadata, r.kind, r.ref); if (entry && reservedTagsIn(entry.fields).length > 0) { const chk = checkReservedTags(entry.fields.taggedValues ?? []); if (chk.status !== "ok") return chk; } }
    const viewId = sparxViewId(records.map((r) => r.ref)), tagsByRef = new Map<string, { engram_id: string; engram_hash: string }>(), rows: { recordRef: string; kind: "element" | "connector"; engram_hash: string }[] = [];
    for (const r of records) {
      const minted = occurrenceKey({ viewId, recordRef: r.ref, n: 0 }); if (minted.status !== "ok") return minted;
      const entry = entryOf(input.metadata, r.kind, r.ref); const norm = normaliseSparxSubject({ kind: r.kind, engram_id: minted.key, record: r.record, ...(entry ? { entry } : {}) }, { forcedStereotype: forcedStereotype(() => undefined, r.record) });
      const hash = hashOf(norm); if (hash === undefined) return refuse([invalid("record", "the row preimage is canonical JSON")]);
      tagsByRef.set(r.ref, { engram_id: minted.key, engram_hash: hash }); rows.push({ recordRef: r.ref, kind: r.kind, engram_hash: hash });
    }
    const semantic = { entities: input.elements.map((e) => ({ id: e.entity, name: e.name })), relations: input.relations.map((r) => ({ id: r.relation, ...(r.name !== undefined ? { name: r.name } : {}), profile: r.profile, type: r.type, ends: r.ends.map((end) => ({ role: end.role, entity: end.entity })) as [never, never] })) };
    const sealed = sealSparxCarrier({ semanticSubgraph: semantic as never, rows }); if (sealed.status !== "ok") return sealed;
    return { status: "ok", plan: { envelope: sealed.envelope, viewId, framed: frameSparxCarrier(sealed.envelope), tagsByRef } };
  } catch { return refuse([invalid("input", "the sparx XMI carrier could not be planned")]); }
}
/** Writer hook: the two carrier tags join one user sheet, after its own tags. */
export function withXmiCarrierTags(sheet: XmlElement, plan: XmiCarrierPlan | undefined, recordRef: string): XmlElement {
  const tags = plan?.tagsByRef.get(recordRef); if (tags === undefined) return sheet;
  const added = [kid("tag", [at("name", "engram_id"), at("value", tags.engram_id)]), kid("tag", [at("name", "engram_hash"), at("value", tags.engram_hash)])], atTags = sheet.children.findIndex((c) => typeof c !== "string" && localOf(c) === "tags");
  return atTags < 0 ? { ...sheet, children: [...sheet.children, kid("tags", [], added)] } : { ...sheet, children: sheet.children.map((c, i) => (i === atTags && typeof c !== "string" ? { ...c, children: [...c.children, ...added] } : c)) };
}
/** Writer hook: the carrier Artifact is the last model child, and its sheet carries the framed payload as text. */
export function addXmiCarrier(plan: XmiCarrierPlan, modelKids: XmlElement[], elementSheets: XmlElement[], guidOf: (key: string) => string): void {
  const guid = guidOf(`sparx-carrier/${plan.envelope.envelopeDigest}`);
  modelKids.push(kid("packagedElement", [xat("type", "uml:Artifact"), xat("id", guid), at("name", SPARX_CARRIER_NAME)], []));
  elementSheets.push(kid("element", [xat("idref", guid), at("name", SPARX_CARRIER_NAME)], [{ name: "notes", namespaceURI: null, attributes: [], children: [plan.framed] }]));
}
export function xmiTagsByKey(root: XmlElement, bound: readonly { sourceId: string; pivotKey: string }[]): Map<string, SparxCarrierTags> {
  const byGuid = new Map(bound.map((b) => [b.sourceId, b.pivotKey] as const)), out = new Map<string, SparxCarrierTags>();
  for (const ext of kids(root, "Extension")) for (const [holder, local] of [["elements", "element"], ["connectors", "connector"]] as const) for (const holderEl of kids(ext, holder)) for (const sheet of kids(holderEl, local)) { const key = byGuid.get(sheetIdOf(sheet)); if (key === undefined) continue; const next = extractSparxTags(kids(sheet, "tags").flatMap((t) => kids(t, "tag").map((tag) => ({ name: (attr(tag, "name") ?? attr(tag, "key") ?? "").trim(), value: attr(tag, "value") ?? "", ...(attr(tag, "type") !== undefined ? { type: attr(tag, "type")! } : {}) })))); const prev = out.get(key); out.set(key, prev ? { ids: [...prev.ids, ...next.ids], hashes: [...prev.hashes, ...next.hashes] } : next); }
  return out;
}
/** D3 join + D4: every sealed row reads present on the observed side, or the check refuses. */
export function verifyXmiCarrierRecords(envelope: SparxCarrierEnvelope, root: XmlElement, bound: readonly { sourceId: string; pivotKey: string }[], observed: XmiCarrierObserved): { readonly status: "ok" } | Refused {
  try {
    const diags: CodecDiagnostic[] = [], tuples = new Map(envelope.carrier.tuples.map((t) => [t.key, t] as const)), tags = xmiTagsByKey(root, bound), claimed = new Set<string>();
    for (const row of envelope.rows) {
      const atPath = `carrier.rows[${row.engram_id}]`, tuple = tuples.get(row.engram_id); if (tuple === undefined) { diags.push(invalid(atPath, "the row names no sealed tuple")); continue; }
      const claimant = [...tags.entries()].find(([, t]) => normaliseCarrierTags(t).ids.some((x) => x.value === row.engram_id))?.[0]; if (claimant === undefined) { diags.push(invalid(atPath, "no observed record claims the row")); continue; }
      claimed.add(claimant);
      const found = row.kind === "element" ? observed.elements.find((e) => e.entity === claimant) : observed.relations.find((r) => r.relation === claimant); if (found === undefined) { diags.push(invalid(atPath, "the claiming record is absent or of another kind")); continue; }
      const seen = normaliseCarrierTags(tags.get(claimant)!);
      if (seen.ids.length !== 1 || seen.ids[0]!.value !== row.engram_id || seen.hashes.length !== 1 || seen.hashes[0]!.value !== row.engram_hash) diags.push(invalid(atPath, "the observed carrier tags disagree with the row"));
      const endRef = (key: string): string => { const id = tags.get(key) ? normaliseCarrierTags(tags.get(key)!).ids[0]?.value : undefined; return id ? tuples.get(id)?.recordRef ?? "" : ""; };
      const rebuilt: PivotElement | PivotRelation = row.kind === "element" ? { ...(found as PivotElement), entity: tuple.recordRef } : { ...(found as PivotRelation), relation: tuple.recordRef, ends: (found as PivotRelation).ends.map((end) => ({ ...end, entity: endRef(end.entity) })) as unknown as PivotRelation["ends"] };
      if (row.kind === "connector" && (rebuilt as PivotRelation).ends.some((end) => end.entity === "")) { diags.push(invalid(atPath, "a connector end joins no carried element")); continue; }
      const entry = entryOf(observed.metadata, row.kind, claimant), norm = normaliseSparxSubject({ kind: row.kind, engram_id: row.engram_id, record: rebuilt, ...(entry ? { entry } : {}), tags: seen }, { forcedStereotype: forcedStereotype(() => undefined, found) });
      if (hashOf(norm) !== row.engram_hash) diags.push(invalid(atPath, "the rebuilt record hash disagrees with the row"));
    }
    const keys = [...observed.elements.map((e) => e.entity), ...observed.relations.map((r) => r.relation)];
    if (keys.length !== envelope.rows.length) diags.push(invalid("carrier.rows", "observed records and sealed rows are not one-to-one"));
    for (const key of keys) if (!claimed.has(key)) diags.push(invalid(`carrier.rows[${key}]`, "an observed record claims no sealed row"));
    return diags.length > 0 ? refuse(diags) : { status: "ok" };
  } catch { return refuse([invalid("carrier", "the carrier records could not be verified")]); }
}
/** Re-projection for the self-check: the generated extension only, foreign holder payloads staying opaque. */
export function makeXmiCarrierReproject(project: (admitted: Extract<XmiAdmitResult, { status: "ok" }>) => XmiArchiResult): (bytes: Uint8Array) => XmiCarrierReprojection | Refused {
  return (bytes) => {
    const read = readXml(bytes); if (read.status !== "ok") return read;
    const carrier = extractXmiCarrier(read.root);
    const hasCarrier = (el: XmlElement): boolean => { let hit = false; walk(el, (n) => { if (carrier.sheetElements.has(n)) hit = true; }); return hit; };
    const kept = read.root.children.filter((c) => typeof c === "string" || localOf(c) !== "Extension" || hasCarrier(c));
    const root: XmlElement = { ...read.root, children: kept }, bound: { sourceId: string; pivotKey: string }[] = [];
    let counted = 0; const count = (el: XmlElement): void => { if (localOf(el) === "Extension") return; const id = attr(el, "xmi:id"); if (id !== undefined && id.trim() !== "" && !carrier.carrierIds.has(id)) { const pos = counted++; if (localOf(el) === "packagedElement") bound.push({ sourceId: id, pivotKey: `model/${localOf(el)}/${pos}` }); } for (const c of el.children) if (typeof c !== "string") count(c); };
    count(root);
    const proj = project({ status: "ok", root, bound } as unknown as Extract<XmiAdmitResult, { status: "ok" }>);
    return proj.status !== "ok" ? proj : { status: "ok", root, bound, elements: proj.elements, relations: proj.relations, metadata: proj.metadata, ...(proj.carrier ? { carrier: proj.carrier } : {}) };
  };
}
/** D4 rule 8: re-project the written bytes and require every sealed record present. */
export function sparxXmiSelfCheck(input: { bytes: Uint8Array; envelope: SparxCarrierEnvelope; reproject: (bytes: Uint8Array) => XmiCarrierReprojection | Refused }): { readonly status: "ok" } | Refused {
  try {
    const observed = input.reproject(input.bytes); if (observed.status !== "ok") return refuse(observed.diagnostics);
    const diags: CodecDiagnostic[] = [];
    if (observed.carrier?.envelopeDigest !== input.envelope.envelopeDigest) diags.push(invalid("carrier", "the re-projected carrier digest differs from the written one"));
    const verified = verifyXmiCarrierRecords(input.envelope, observed.root, observed.bound, observed); if (verified.status !== "ok") diags.push(...verified.diagnostics);
    return diags.length > 0 ? refuse(diags) : { status: "ok" };
  } catch { return refuse([invalid("carrier", "the export self-check could not run")]); }
}
