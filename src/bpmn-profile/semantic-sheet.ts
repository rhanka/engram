// D2: private DI-free exchange. r3.3 shares the semantic row codec with r3.2.
import { canonicalBytes, tryCanonicalBytes } from "../ontology-guardian/canonical.js"; import { contentDiagramPreimage } from "../ontology-guardian/digests.js";
import { checkSemanticShape, checkSemanticShape0xy } from "../ontology-guardian/diagram-document-shape.js"; import type { NativeSemanticDocument, NativeSemanticDocument0xy } from "../ontology-guardian/diagram-native-types.js";
import { LinkedRefusal } from "../retrieval/linked/refusal.js";
import { comparisonProfile, deriveComparisonDocument, reconstructSemanticTree } from "../sheet-ontology/bpmn-comparison/index.js";
import { boundedDocumentIdOf, localIdOf } from "../sheet-ontology/bpmn-comparison/record-keys.js";
import { decodeTab, checkBindings, SheetV2Refusal } from "../sheet-ontology/sheet-rows-v2.js";
import { exportDiagramToSheetRows, exportSemanticRows0xy } from "../sheet-ontology/diagram-export.js"; import { buildDocument } from "../sheet-ontology/diagram-import-assemble.js";
import { checkLimits, groupRows, type Mk } from "../sheet-ontology/diagram-import-rows.js";
import { resolveNativeExactPin, type NativePinRefusalCode } from "../sheet-ontology/native-exact-pins.js";
import { liftSheetImportV2, type SheetImportV2Bundle, type SheetImportV2Options, type SheetImportV2Refusal } from "../sheet-ontology/sheet-import-v2.js";
import type { ResolvedMetamodel, SheetDiagnosticCode } from "../sheet-ontology/types.js";
import { BPMN_PROFILE_ID_0_3_0 } from "./pins-constants.js";
import { getTreeIndex } from "./tree-index.js";
import { BPMN_BUNDLE_0_3_0, BPMN_V2 } from "./bundle.js";
import { BpmnLoweringError } from "./lower-tables.js"; import { lowerToSemanticXml } from "./lower.js";
import { DiPaintRefusal } from "./di-paint.js"; import { appendDiViewRows } from "./di-sheet-rows.js"; import { readBpmnDiXml } from "./di-xml-read.js"; import type { BpmnXmlRefusalCode } from "./xml-read.js";
import { assignRefusalDetail, type BpmnRefusalDetail } from "./xml-refusal.js";
type Reason = BpmnXmlRefusalCode | DiPaintRefusal["reason"] | NativePinRefusalCode | SheetDiagnosticCode | SheetImportV2Refusal | "noncanonical-tree" | "noncanonical-document" | "invalid-document";
/** X1: where and why the reader or the sheet codec refused; `reason` stays the closed code. */
export type SemanticSheetRefusalDetail = BpmnRefusalDetail;
/** `path`, `rule` and `message` come from the first reader finding or sheet diagnostic; without one, `message` stays the code. */
export class SemanticSheetRefusal extends LinkedRefusal {
  readonly ok = false; declare readonly path?: string; declare readonly rule?: string;
  constructor(readonly reason: Reason, detail: SemanticSheetRefusalDetail = {}) { super("invalid_input"); assignRefusalDetail(this, detail); }
}
/** `completeDefaults` (X1, opt-in): fill omitted attributes that the pinned bpmn@2 descriptor declares with a default. */
export type SemanticSheetOptions = SheetImportV2Options & { readonly maxRows?: number; readonly completeDefaults?: boolean; readonly current?: boolean }; type Options = SemanticSheetOptions;
const refuse = (d: SemanticSheetRefusalDetail & { readonly code: Reason }) => new SemanticSheetRefusal(d.code, d);
const mk: Mk = (code, subjectRef, message, path = "", row = 2) => ({ origin: "engram", severity: "error", code, nativeCode: code, subjectRef, message, path, row });
export function importSemanticSheet(bytes: Uint8Array, options: Options): { ok: true; bundle: SheetImportV2Bundle; rows: string[][] } | SemanticSheetRefusal {
  try {
    const parsed = readBpmnDiXml(bytes, { completeDefaults: options?.completeDefaults }); if (!parsed.ok) return refuse({ code: parsed.reason, path: parsed.path, message: parsed.message, rule: parsed.rule });
    const index = parsed.model, documentId = boundedDocumentIdOf(index.definitions.id);
    if (documentId === undefined) return new SemanticSheetRefusal("sheet-meta-field-invalid");
    const current = options?.current === true, pin = comparisonProfile(current);
    const derived = deriveComparisonDocument(index, documentId, pin.profileId);
    const document0xy = { ...derived, schemaVersion: "0.2.0" } as const;
    const document = current ? document0xy as unknown as NativeSemanticDocument : derived;
    const projection = { ...(current ? BPMN_BUNDLE_0_3_0.profile.declaration : BPMN_V2.declaration), profile: pin.profileId };
    const primary: ResolvedMetamodel = { ...pin, pin, projection, nativeStatus: "native-draft", sheetColumns: [], mapping: [], baseRef: null };
    const resolver = { resolve: () => null, resolveByProfileId: (id: string) => [primary].filter(p => p.profileId === id), listPins: () => [pin] };
    const encoded = current ? exportSemanticRows0xy(document0xy, resolver) : exportDiagramToSheetRows({ document }, resolver); if (!encoded.ok) return refuse(encoded.diagnostics[0]!);
    const merged = appendDiViewRows(encoded.rows, parsed.views, document, undefined, current); if (!merged.ok) return new SemanticSheetRefusal(merged.reason);
    const format = "engram.sheet-diagram/0.2.0", rows = merged.rows, [limit] = checkLimits(rows.length - 1, options, mk); if (limit) return refuse(limit);
    if (current) {
      const decoded = decodeTab({ name: "BPMN", rows }, options.crypto, "current");
      const lifted = liftSheetImportV2([decoded], { crypto: options.crypto });
      if (!lifted.ok) return new SemanticSheetRefusal(lifted instanceof DiPaintRefusal ? lifted.reason : lifted.code);
      const bundle = lifted.bundles[0]!;
      checkBindings(bundle, decoded.tab, true);
      if (canonicalBytes(reconstructSemanticTree(bundle.document, { index: getTreeIndex({ profileId: BPMN_PROFILE_ID_0_3_0 }) })) !== canonicalBytes(parsed.tree))
        return new SemanticSheetRefusal("noncanonical-tree");
      return canonicalBytes(bundle.document) === canonicalBytes(document) ? { ok: true, bundle, rows } : new SemanticSheetRefusal("noncanonical-document");
    }
    rows[1]![2] = rows[1]![2]!.replace("engram.sheet-diagram/1", format);
    const grouped = groupRows(rows.slice(1).map((cells, i) => ({ cells, row: i + 2 })), rows[0]!, mk, undefined, true);
    if (!grouped.ok) return refuse(grouped.diagnostics[0]!);
    const decoded = grouped.value.rows, { metamodel, ref, contentDigest } = pin, { profileRefs, schemaVersion, revision } = document;
    const meta = { documentId, metamodel, ref, contentDigest, profileRefs, schemaVersion, revision, format: "engram.sheet-diagram/1" as const };
    if (canonicalBytes(decoded[0]!.value) !== canonicalBytes({ ...meta, format })) return new SemanticSheetRefusal("sheet-meta-field-invalid");
    const built = buildDocument(decoded, primary, resolver, new Map([[pin.profileId, primary]]), meta, mk);
    if (!built.ok) return refuse(built.diagnostics[0]!);
    const host = options?.crypto, hash = host?.sha256Hex; let hashFailed = false;
    // P4 closes hash exceptions as digest mismatches. Preserve the distinction for D2.
    const crypto = typeof hash !== "function" ? host : { sha256Hex(text: string) { try { return hash.call(host, text); } catch { hashFailed = true; return ""; } } };
    const lifted = liftSheetImportV2([{ tab: "BPMN", format, documentId, pin, ...(parsed.views.length ? { pins: [{ claim: { metamodel, ref } }] } : {}), rows: decoded, document: built.value.document }], { crypto });
    if (!lifted.ok) return new SemanticSheetRefusal(hashFailed ? "internal-error" : lifted instanceof DiPaintRefusal ? lifted.reason : lifted.code);
    const verified = resolveNativeExactPin(pin, crypto, { content: canonicalBytes(contentDiagramPreimage(projection)), declaration: canonicalBytes(BPMN_V2.declaration) });
    if (!verified.ok) return new SemanticSheetRefusal(hashFailed ? "internal-error" : verified.code);
    const bundle = lifted.bundles[0]!;
    if (canonicalBytes(reconstructSemanticTree(bundle.document)) !== canonicalBytes(parsed.tree)) return new SemanticSheetRefusal("noncanonical-tree");
    return canonicalBytes(bundle.document) === canonicalBytes(document) ? { ok: true, bundle, rows } : new SemanticSheetRefusal("noncanonical-document");
  } catch (error) {
    if (error instanceof SheetV2Refusal) return new SemanticSheetRefusal(error.reason);
    return new SemanticSheetRefusal("internal-error", { message: "unexpected BPMN semantic sheet import failure" });
  }
}
export function exportSemanticSheet(document: NativeSemanticDocument | NativeSemanticDocument0xy, options: Options): { ok: true; xml: string } | SemanticSheetRefusal {
  try {
    const original = tryCanonicalBytes(document); if (original === null || (options?.current ? checkSemanticShape0xy(document) : checkSemanticShape(document)) !== null) return new SemanticSheetRefusal("invalid-document");
    const root = `entity:${localIdOf(document.documentId)}`; if (document.entities[root]?.id !== root) return new SemanticSheetRefusal("invalid-document");
    const profile = options?.current ? { profileId: BPMN_PROFILE_ID_0_3_0 } : undefined;
    const { xml } = lowerToSemanticXml(reconstructSemanticTree(document, { index: getTreeIndex(profile) }), profile), checked = importSemanticSheet(new TextEncoder().encode(xml), options);
    if (!checked.ok) return checked;
    return canonicalBytes(checked.bundle.document) === original ? { ok: true, xml } : new SemanticSheetRefusal("noncanonical-document");
  } catch (error) {
    try { if (error instanceof BpmnLoweringError && error.findings.length) return new SemanticSheetRefusal("invalid-document"); } catch { /* untrusted throw */ }
    return new SemanticSheetRefusal("internal-error", { message: "unexpected BPMN semantic sheet export failure" });
  }
}
