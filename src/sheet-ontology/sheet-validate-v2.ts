// Opt-in mixed workbook validation. The legacy result type represents one view per tab only.
import { canonicalBytes } from "../ontology-guardian/canonical.js";
import { DiPaintRefusal } from "../bpmn-profile/di-paint.js";
import { assembleBookLinks, resolveBookSource } from "./book-links.js";
import { assembleBookSlots, type BookSlot } from "./book-slots.js";
import { NODE_SHEET_CRYPTO_PORT } from "./node-crypto.js";
import { isSemantic, markerOf } from "./shared-semantics-marker.js";
import { liftSheetImportV2 } from "./sheet-import-v2.js";
import { decodeTab, checkBindings, SheetV2Refusal } from "./sheet-rows-v2.js";
import type { SheetDiagnostic, SheetTab } from "./types.js";

export type ValidateSheetTabsV2Result = { ok: true; slots: readonly BookSlot[]; diagnostics: readonly SheetDiagnostic[] } | DiPaintRefusal | SheetV2Refusal;
export function validateSheetTabsV2(tabs: readonly SheetTab[], crypto = NODE_SHEET_CRYPTO_PORT): ValidateSheetTabsV2Result {
  try {
    const decoded = tabs.map(t => decodeTab(t, crypto, markerOf(t)?.value.format === "engram.sheet-diagram/1"));
    const names = new Map(decoded.map(t => [t.tab, t]));
    const resolved = decoded.map(t => {
      const source = resolveBookSource(names, t);
      if (typeof source === "string") throw new SheetV2Refusal(source, t.tab, t.sourceTab);
      const local = t.sourceTab === undefined ? undefined : t.rows.find(r => isSemantic(r.type, r.key));
      if (local) throw new SheetV2Refusal("local-semantic-beside-link", t.tab, local.key, local.row);
      return { ...t, document: source.document, graphBytes: canonicalBytes(source.document) };
    });
    const links = assembleBookLinks(resolved.map(t => ({ ...t, version: t.format })));
    if (!links.ok) return new SheetV2Refusal(links.code, links.tab, links.subjectRef);
    // A cross-version source supplies only the graph. Its own view is checked in its original grammar.
    const modern = resolved.filter(t => !t.legacy);
    const result = liftSheetImportV2(modern.map(t => t.sourceTab && names.get(t.sourceTab)?.legacy ? { ...t, sourceTab: undefined } : t), { crypto });
    if (!result.ok) return result instanceof DiPaintRefusal ? result : new SheetV2Refusal(result.code, result.tab, result.subjectRef, result.row);
    result.bundles.forEach((b, i) => checkBindings(b, modern[i]!.tab));
    const slots = assembleBookSlots(resolved.flatMap(({ tab, documentId, format: version, graphBytes, rows, legacy, sourceTab }) => {
      const ids = legacy ? (legacy.view ? [legacy.view.viewId] : []) : rows.filter(r => r.type === "view" && r.key.startsWith("view:")).map(r => r.key.slice(5));
      if (sourceTab && !ids.length) throw new SheetV2Refusal("linked-without-view", tab, sourceTab);
      const base = { tab, documentId, version, graphBytes };
      return ids.length ? ids.map(viewId => ({ ...base, viewId })) : [base];
    }));
    return slots.ok ? { ok: true, slots: slots.slots, diagnostics: decoded.flatMap(t => t.diagnostics) } : new SheetV2Refusal(slots.code, slots.tab, slots.subjectRef);
  } catch (e) { return e instanceof SheetV2Refusal ? e : new SheetV2Refusal("invalid-sheet-import-v2", ""); }
}
