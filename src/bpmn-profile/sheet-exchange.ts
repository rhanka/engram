// E5b (semver note r2 §3 "BPMN (§6)", §6 row E5): public BPMN 2.0 <-> 0.2.0 Sheet exchange combining
// E5a import (with optional DI), E4 export (one tab, one lifted bundle, or split/linked Sheet tabs),
// exact projection P(X) = P(E(I(X))), and byte-for-byte fixed point E(I(E(I(X)))) = E(I(X)).
import { canonicalBytes } from "../ontology-guardian/canonical.js";
import { LinkedRefusal } from "../retrieval/linked/refusal.js";
import { cmp } from "../sheet-ontology/diagram-export-guards.js";
import { importSheetTabsV2, importSheetTabs0xy, type ImportSheetTabsV2Result } from "../sheet-ontology/sheet-export-v2.js";
import type { SheetImportV2Bundle, SheetImportV2View } from "../sheet-ontology/sheet-import-v2.js";
import { SheetV2Refusal } from "../sheet-ontology/sheet-rows-v2.js";
import { SHEET_DIAGNOSTIC_CODES, type SheetCryptoPort, type SheetDiagnosticCode, type SheetTab } from "../sheet-ontology/types.js";
import type { EdgeView } from "./di-edges.js";
import { DiPaintRefusal } from "./di-paint.js";
import { readBpmnDiXml } from "./di-xml-read.js";
import { DiWriteRefusal, writeBpmnDiXml, type DiWriteReason } from "./di-xml-write.js";
import { importSemanticSheet, type SemanticSheetOptions } from "./semantic-sheet.js"; import type { BpmnRefusalDetail } from "./xml-refusal.js";

export type BpmnExchangeReason = DiWriteReason;
export class BpmnExchangeRefusal extends DiWriteRefusal {}
export type BpmnExchangeOptions = SemanticSheetOptions;
export type BpmnSheetExportInput = SheetImportV2Bundle | SheetTab | readonly SheetTab[];
export interface BpmnProjection { readonly tree: Record<string, unknown>; readonly views: readonly EdgeView[] }
export type BpmnProjectionResult = { readonly ok: true; readonly projection: BpmnProjection } | BpmnExchangeRefusal;
export type BpmnSheetImportResult = { readonly ok: true; readonly bundle: SheetImportV2Bundle; readonly rows: string[][] } | BpmnExchangeRefusal;
export type BpmnSheetExportResult = { readonly ok: true; readonly xml: string } | BpmnExchangeRefusal;
export type BpmnExchangeResult = {
  readonly ok: true; readonly xml: string; readonly bundle: SheetImportV2Bundle;
  readonly rows: string[][]; readonly projection: BpmnProjection;
} | BpmnExchangeRefusal;

// Closed-union runtime gate: every BpmnExchangeReason (tsc checks both directions); a forwarded unknown reason is collapsed.
const OTHER_REASONS = [
  "ambiguous-layout-key", "chained-link", "cross-view-binding", "cyclic-parent", "dangling-id", "dangling-link", "descriptor-digest-mismatch", "descriptor-mismatch",
  "digest-mismatch", "divergent-graph-bytes", "duplicate-layout-key", "duplicate-slot", "duplicate-view-column", "duplicate-view-header", "duplicate-view-row", "external-entity",
  "foreign-auto-endpoint", "foreign-parent", "inexact-live-range", "inline-sheet-entity", "inline-summary-labels", "internal-error", "invalid-auto-value", "invalid-binding",
  "invalid-bounds", "invalid-document", "invalid-edge", "invalid-entity-box", "invalid-entity-text", "invalid-entity-value", "invalid-flag", "invalid-id",
  "invalid-layout-camera", "invalid-layout-edge", "invalid-layout-fold", "invalid-layout-group", "invalid-layout-guardian", "invalid-layout-key", "invalid-layout-port", "invalid-layout-summary",
  "invalid-layout-view", "invalid-link", "invalid-manual-frame", "invalid-manual-mode", "invalid-manual-route", "invalid-member", "invalid-model", "invalid-nesting-value",
  "invalid-plane", "invalid-route", "invalid-shape", "invalid-sheet-import-v2", "invalid-slot", "invalid-tree", "invalid-view", "invalid-view-column-decl",
  "invalid-view-column-leaf", "invalid-view-column-pointer", "invalid-view-key", "invalid_input", "layout-conflict", "linked-without-view", "local-semantic-beside-link", "malformed-element",
  "malformed-xml", "manual-legend-incomplete", "manual-missing-box", "manual-terminal-mismatch", "missing-document", "missing-inverse", "missing-native-pin", "namespace-mismatch",
  "native-shape-refused", "noncanonical-document", "noncanonical-tree", "orphan-layout-binding", "orphan-view-row", "patch-mismatch", "pin-mismatch", "promoted-view-column",
  "reference-type-mismatch", "unaligned-layout-endpoints", "unknown-legend-slot", "unknown-native-pin", "unpopulated-legend-slot", "unrepresentable-native-field", "unsupported-auto-endpoints", "unsupported-element",
  "unsupported-layout-field", "unsupported-namespace", "unsupported-sheet-format", "view-column-cell-mismatch", "zero-view-not-self-contained",
] as const satisfies readonly Exclude<BpmnExchangeReason, SheetDiagnosticCode>[];
type UnlistedReason = Exclude<BpmnExchangeReason, SheetDiagnosticCode | (typeof OTHER_REASONS)[number]>;
const exhaustive: [UnlistedReason] extends [never] ? true : UnlistedReason = true; void exhaustive;
const KNOWN_REASONS: ReadonlySet<unknown> = new Set<string>([...SHEET_DIAGNOSTIC_CODES, ...OTHER_REASONS]);

const encode = (xml: string): Uint8Array => new TextEncoder().encode(xml), graphOf = ({ meta: _meta, ...rest }: SheetImportV2Bundle) => rest;
const isBytes = (v: unknown): v is Uint8Array => ArrayBuffer.isView(v) && Object.prototype.toString.call(v) === "[object Uint8Array]";
// Single refusal factory: own and forwarded reasons pass the membership gate; X2: a forwarded refusal keeps path/message/rule.
const fail = (reason: unknown, from?: BpmnRefusalDetail & { readonly code?: string }) => new BpmnExchangeRefusal(KNOWN_REASONS.has(reason) ? reason as BpmnExchangeReason : "invalid-sheet-import-v2", from && { path: from.path, rule: from.rule, message: from.message === from.code ? undefined : from.message });

function readOptions(options: BpmnExchangeOptions): { readonly ok: true; readonly crypto: SheetCryptoPort; readonly opts: BpmnExchangeOptions } | BpmnExchangeRefusal {
  const crypto = options?.crypto;
  if (typeof crypto?.sha256Hex !== "function") return fail("invalid-sheet-import-v2");
  return { ok: true, crypto, opts: { ...options, crypto } };
}

function liftTabs(tabs: readonly SheetTab[], crypto: SheetCryptoPort, current: boolean): { readonly ok: true; readonly bundle: SheetImportV2Bundle } | BpmnExchangeRefusal {
  if (tabs.length === 0) return fail("invalid-sheet-import-v2");
  const lifted = current ? importSheetTabs0xy(tabs, crypto) as unknown as ImportSheetTabsV2Result : importSheetTabsV2(tabs, crypto);
  if (lifted instanceof LinkedRefusal) {
    return lifted instanceof DiPaintRefusal ? fail(lifted.reason, lifted) : fail(lifted instanceof SheetV2Refusal ? lifted.reason : undefined);
  }
  const { bundles } = lifted;
  if (bundles.length === 0) return fail("invalid-sheet-import-v2");
  if (bundles.length === 1) return { ok: true, bundle: bundles[0]! };
  const first = bundles[0]!, docId = first.meta.documentId, spelling = first.meta.spelling, docBytes = canonicalBytes(first.document);
  const views: Record<string, SheetImportV2View> = Object.create(null);
  for (const b of bundles) {
    if (b.meta.documentId !== docId || b.meta.spelling !== spelling) return fail("invalid-sheet-import-v2");
    if (canonicalBytes(b.document) !== docBytes) return fail("divergent-graph-bytes");
    if (b.layoutHints !== undefined || b.folds !== undefined || Object.keys(b).some(k => k !== "document" && k !== "meta" && k !== "views")) {
      return fail("missing-inverse");
    }
    for (const [viewId, view] of Object.entries(b.views)) {
      if (Object.hasOwn(views, viewId)) return fail("duplicate-slot");
      views[viewId] = view;
    }
  }
  return {
    ok: true,
    bundle: Object.freeze({ document: first.document, meta: Object.freeze({ format: "0.2.0", spelling, documentId: docId }), views: Object.freeze(views) }),
  };
}

function resolveBundle(input: BpmnSheetExportInput, crypto: SheetCryptoPort, current: boolean): { readonly ok: true; readonly bundle: SheetImportV2Bundle } | BpmnExchangeRefusal {
  if (input === null || typeof input !== "object") return fail("invalid-sheet-import-v2");
  if (Array.isArray(input)) return liftTabs(input, crypto, current);
  const hasRows = "rows" in input, hasDoc = "document" in input;
  if (hasRows && hasDoc) return fail("invalid-sheet-import-v2");
  if (hasRows) return liftTabs([input as SheetTab], crypto, current);
  if (hasDoc && "views" in input) return { ok: true, bundle: input as SheetImportV2Bundle };
  return fail("invalid-sheet-import-v2");
}

/** Exact projection P(X): typed semantic tree + DI views sorted by UTF-16 viewId, preserving plane order; `completeDefaults` as on import. */
export function projectBpmnXml(bytes: Uint8Array, options?: Pick<BpmnExchangeOptions, "completeDefaults">): BpmnProjectionResult {
  try {
    const parsed = readBpmnDiXml(bytes, { completeDefaults: options?.completeDefaults });
    if (!parsed.ok) return fail(parsed.reason, parsed);
    const views = [...parsed.views].sort((a, b) => cmp(a.viewId, b.viewId));
    return { ok: true, projection: { tree: parsed.tree, views } };
  } catch { return fail("internal-error"); }
}

/** Import I: BPMN 2.0 XML (with or without DI) -> 0.2.0 Sheet bundle and rows. Byte-identical to 0.33.0 without DI. */
export function importBpmnSheet(bytes: Uint8Array, options: BpmnExchangeOptions): BpmnSheetImportResult {
  try {
    const cfg = readOptions(options);
    if (!cfg.ok) return cfg;
    const res = importSemanticSheet(bytes, cfg.opts);
    return res.ok ? res : fail(res.reason, res);
  } catch { return fail("internal-error"); }
}

/** Export E: one tab, one lifted bundle, or split/linked Sheet tabs -> BPMN 2.0 XML. Shares E4's single inverse check. */
export function exportBpmnSheet(input: BpmnSheetExportInput, options: BpmnExchangeOptions): BpmnSheetExportResult {
  try {
    const cfg = readOptions(options);
    if (!cfg.ok) return cfg;
    const resolved = resolveBundle(input, cfg.crypto, cfg.opts.current === true);
    if (!resolved.ok) return resolved;
    const out = writeBpmnDiXml(resolved.bundle, cfg.opts);
    return out.ok ? out : fail(out.reason, out);
  } catch { return fail("internal-error"); }
}

/** Combined public exchange entry verifying exact projection P(X) = P(E(I(X))) and fixed point E(I(E(I(X)))) = E(I(X)). */
export function exchangeBpmnSheet(input: Uint8Array | BpmnSheetExportInput, options: BpmnExchangeOptions): BpmnExchangeResult {
  try {
    const cfg = readOptions(options);
    if (!cfg.ok) return cfg;
    if (isBytes(input)) {
      const p0 = projectBpmnXml(input, cfg.opts); if (!p0.ok) return p0;
      const first = importSemanticSheet(input, cfg.opts); if (!first.ok) return fail(first.reason, first);
      const out1 = writeBpmnDiXml(first.bundle, cfg.opts); if (!out1.ok) return fail(out1.reason, out1);
      const bytes1 = encode(out1.xml);
      const p1 = projectBpmnXml(bytes1, cfg.opts); if (!p1.ok) return p1;
      if (canonicalBytes(p0.projection) !== canonicalBytes(p1.projection)) return fail("missing-inverse");
      const second = importSemanticSheet(bytes1, cfg.opts); if (!second.ok) return fail(second.reason, second);
      if (canonicalBytes(second.rows) !== canonicalBytes(first.rows) || canonicalBytes(graphOf(second.bundle)) !== canonicalBytes(graphOf(first.bundle))) {
        return fail("missing-inverse");
      }
      const out2 = writeBpmnDiXml(second.bundle, cfg.opts); if (!out2.ok) return fail(out2.reason, out2);
      if (out2.xml !== out1.xml) return fail("missing-inverse");
      return { ok: true, xml: out1.xml, bundle: first.bundle, rows: first.rows, projection: p0.projection };
    }
    const resolved = resolveBundle(input, cfg.crypto, cfg.opts.current === true); if (!resolved.ok) return resolved;
    const out1 = writeBpmnDiXml(resolved.bundle, cfg.opts); if (!out1.ok) return fail(out1.reason, out1);
    const bytes1 = encode(out1.xml);
    const p1 = projectBpmnXml(bytes1, cfg.opts); if (!p1.ok) return p1;
    const back = importSemanticSheet(bytes1, cfg.opts); if (!back.ok) return fail(back.reason, back);
    if (canonicalBytes(graphOf(back.bundle)) !== canonicalBytes(graphOf(resolved.bundle))) return fail("missing-inverse");
    const out2 = writeBpmnDiXml(back.bundle, cfg.opts); if (!out2.ok) return fail(out2.reason, out2);
    if (out2.xml !== out1.xml) return fail("missing-inverse");
    return { ok: true, xml: out1.xml, bundle: back.bundle, rows: back.rows, projection: p1.projection };
  } catch { return fail("internal-error"); }
}
