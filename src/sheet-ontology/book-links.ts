// A5 (NOTE §6 row A5, §1 pin lookup, §3 rows, §1.7): a linked tab inherits only semantics from its flat source, so the link itself
// must prove parity whatever marker version wrote either tab: one document, one exact pin (`metamodel`, `ref`, `contentDigest`)
// and equal r3.2 canonical graph bytes. The source is flat — a chained, cyclic or self link refuses, as does a dangling one.
// Versions canonicalize through the A1 registry (`/1` is `0.1.0`, draft `/2` is `0.2.0`) and never enter the comparison, so
// public `0.2.0` stays closed until C4. Closed codes; no throw. A5 lands unwired: C3 is its caller.
import { isRecord } from "./metamodel-rows.js";
import { SHEET_FORMAT_BASELINE, SHEET_FORMAT_FAMILY } from "./sheet-format.js";

/** Closed refusals: a malformed tab, a link to no tab, a link through a linked tab, a pin or graph disagreeing with the source. */
export type BookLinkRefusal = "invalid-link" | "dangling-link" | "chained-link" | "pin-mismatch" | "divergent-graph-bytes";
/** The exact pin a tab states (§1: settled to PATCH and digest, never a range or a major fallback). */
export interface BookLinkPin { readonly metamodel: string; readonly ref: string; readonly contentDigest: string }
/** One decoded diagram tab as the link index reads it; `sourceTab` present means linked, absent means flat (its own source). */
export interface BookLinkTab { readonly tab: string; readonly documentId: string; readonly version: string; readonly graphBytes: string; readonly pin: BookLinkPin; readonly sourceTab?: string }
/** A tab with its marker version canonicalized; `graphBytes` stayed in the check and is not carried out. */
export interface BookLink { readonly tab: string; readonly documentId: string; readonly version: string; readonly pin: BookLinkPin; readonly sourceTab?: string }
export type BookLinkIndex = { readonly ok: true; readonly tabs: readonly BookLink[] } | { readonly ok: false; readonly code: BookLinkRefusal; readonly subjectRef: string; readonly tab: string };
/** Own keys only: a `Map` cannot admit an `Object.prototype` name (`constructor`, `toString`, `__proto__`) as a version. */
const CANONICAL: ReadonlyMap<string, string> = new Map<string, string>([[`${SHEET_FORMAT_FAMILY}/1`, SHEET_FORMAT_BASELINE], [`${SHEET_FORMAT_FAMILY}/2`, "0.2.0"], [`${SHEET_FORMAT_FAMILY}/0.2.0`, "0.2.0"], [SHEET_FORMAT_BASELINE, SHEET_FORMAT_BASELINE], ["0.2.0", "0.2.0"]]);
const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0), isText = (v: unknown): v is string => typeof v === "string" && v !== "";
const refuse = (code: BookLinkRefusal, subjectRef: string, tab: string): BookLinkIndex => Object.freeze({ ok: false, code, subjectRef, tab });
interface Entry extends BookLink { readonly graphBytes: string }
const pinOf = (v: unknown): BookLinkPin | null => { if (!isRecord(v)) return null; const { metamodel, ref, contentDigest } = v; return isText(metamodel) && isText(ref) && isText(contentDigest) ? Object.freeze({ metamodel, ref, contentDigest }) : null; };

/** C3 needs the same one-hop check before it can read a linked document and compute its graph bytes. */
export function resolveBookSource<T extends Pick<BookLinkTab, "sourceTab">>(byTab: ReadonlyMap<string, T>, entry: T): T | "dangling-link" | "chained-link" {
  if (entry.sourceTab === undefined) return entry;
  const source = byTab.get(entry.sourceTab);
  return source === undefined ? "dangling-link" : source.sourceTab !== undefined ? "chained-link" : source;
}
/** §1.7/§3 rows: tabs in tab-name order; every link checked against the flat tab it names, in input order. */
export function assembleBookLinks(tabs: readonly BookLinkTab[]): BookLinkIndex {
  if (!Array.isArray(tabs)) return refuse("invalid-link", "", "");
  const byTab = new Map<string, Entry>(), ordered: Entry[] = [];
  for (const item of tabs) {
    const { tab, documentId, version, graphBytes, pin, sourceTab } = isRecord(item) ? item : {};
    const readPin = pinOf(pin), canonical = isText(version) ? CANONICAL.get(version) : undefined;
    if (!isText(tab) || !isText(documentId) || canonical === undefined || typeof graphBytes !== "string" || readPin === null || (sourceTab !== undefined && !isText(sourceTab)))
      return refuse("invalid-link", isText(documentId) ? documentId : "", isText(tab) ? tab : "");
    if (byTab.has(tab)) return refuse("invalid-link", documentId, tab);
    const entry: Entry = Object.freeze({ tab, documentId, version: canonical, graphBytes, pin: readPin, ...(sourceTab === undefined ? {} : { sourceTab }) });
    byTab.set(tab, entry); ordered.push(entry);
  }
  for (const entry of ordered) {
    if (entry.sourceTab === undefined) continue;
    const source = resolveBookSource(byTab, entry);
    if (typeof source === "string") return refuse(source, entry.sourceTab, entry.tab);
    if (source.documentId !== entry.documentId || source.pin.metamodel !== entry.pin.metamodel || source.pin.ref !== entry.pin.ref || source.pin.contentDigest !== entry.pin.contentDigest)
      return refuse("pin-mismatch", entry.documentId, entry.tab);
    if (source.graphBytes !== entry.graphBytes) return refuse("divergent-graph-bytes", entry.documentId, entry.tab);
  }
  const resolved = ordered.map(({ graphBytes, ...rest }) => Object.freeze(rest)).sort((a, b) => cmp(a.tab, b.tab));
  return { ok: true, tabs: Object.freeze(resolved) };
}
