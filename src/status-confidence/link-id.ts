// Lot SC6: typed link values, the link locator, the ordered-array generated id (never JCS), and the UTF-8 link order (§SC6).
import { isRecord } from "../profile-validate.js";
import { canonicalBytes, sha256Hex } from "../ontology-guardian/canonical.js";
import { ok, refuse, refusal, type Result } from "./diagnostics.js";

export const LINK_RELS = ["source", "definition", "see-also", "drill-down", "appears-in", "decomposes", "realised-by-doc"] as const;
export type LinkRel = (typeof LINK_RELS)[number];
export type LinkKind = "internal" | "external";

/** The citation locator shape reused by links: 1-based numbers and a non-empty tab (§SC6, G0-verified in src/types.ts). */
export interface LinkLocator { readonly page?: number; readonly slide?: number; readonly tab?: string; readonly line?: number }

/** A validated link value. `sourceId` is the typed source association, carried verbatim (§SC6). */
export interface Link { readonly kind: LinkKind; readonly sourceId: string; readonly target: string; readonly label: string; readonly rel: LinkRel; readonly locator?: LinkLocator; readonly id: string }

/** The one validation context shared by SC6, SC8 and SC9; `prefix` defaults to `link-` when unset. */
export interface LinkValidationContext { readonly ontology: string; readonly registry: string; readonly prefix: string; readonly allowedHosts: readonly string[] }

export type LinkIdInput = Pick<Link, "sourceId" | "rel" | "target" | "locator">
  & { readonly ontology: string; readonly registry: string; readonly prefix?: string };

export type LinkIdPreimage = readonly [
  "engram.link-id/v1", string, string, string, LinkRel, string,
  readonly [number | null, number | null, string | null, number | null],
];

const LOCATOR_KEYS = new Set(["page", "slide", "tab", "line"]);
const RELS = new Set<string>(LINK_RELS);
const malformed = (path: string, detail: string): Result<never> => refusal("SC_LINK_MALFORMED", path, detail);

/** §0: a cyclic value is malformed — every boundary here carries plain, acyclic data, a record no reader may walk. */
export function acyclic(root: unknown): boolean {
  const path = new Set<object>();
  const done = new WeakSet<object>();
  const walk = (value: unknown): boolean => {
    if (typeof value !== "object" || value === null) return true;
    if (path.has(value)) return false;
    if (done.has(value)) return true;
    path.add(value);
    const plain = Object.keys(value).every((key) => walk((value as Record<string, unknown>)[key]));
    path.delete(value);
    if (plain) done.add(value);
    return plain;
  };
  return walk(root);
}

/** §SC6 locator boundary over plain data: page, slide and line are positive integers, tab a non-empty string (§0). */
export function linkLocatorOf(raw: unknown): Result<LinkLocator> {
  if (!isRecord(raw)) return malformed("locator", "a locator is an object");
  if (Object.keys(raw).some((key) => !LOCATOR_KEYS.has(key))) return malformed("locator", "a locator carries page, slide, tab and line only");
  const out: { page?: number; slide?: number; tab?: string; line?: number } = {};
  for (const field of ["page", "slide", "line"] as const) {
    const value = raw[field];
    if (value === undefined) continue;
    if (typeof value !== "number" || !Number.isInteger(value) || value < 1) return malformed(`locator.${field}`, "a locator number is a positive integer");
    out[field] = value;
  }
  if (raw.tab !== undefined && (typeof raw.tab !== "string" || raw.tab === "")) return malformed("locator.tab", "a locator tab is a non-empty string");
  if (typeof raw.tab === "string") out.tab = raw.tab;
  return ok(Object.freeze(out) as LinkLocator);
}

/** The typed id input, or SC_LINK_MALFORMED: the digest reads these scalars and the locator, nothing else (§0). */
function checkedIdInput(raw: unknown): Result<LinkIdInput> {
  if (!isRecord(raw) || !acyclic(raw)) return malformed("linkId", "a link id input is a plain, acyclic record");
  for (const field of ["ontology", "registry", "sourceId", "target"] as const) {
    if (typeof raw[field] !== "string" || raw[field] === "") return malformed(`linkId.${field}`, "a link id input field is a non-empty string");
  }
  if (typeof raw.rel !== "string" || !RELS.has(raw.rel)) return malformed("linkId.rel", "a relation outside the closed set");
  if (raw.prefix !== undefined && typeof raw.prefix !== "string") return malformed("linkId.prefix", "a link id prefix is a string");
  if (raw.locator === undefined) return ok(raw as unknown as LinkIdInput);
  const locator = linkLocatorOf(raw.locator);
  if (!locator.ok) return malformed("linkId.locator", locator.diagnostics[0]!.detail);
  return ok(Object.freeze({ ...raw, locator: locator.value }) as unknown as LinkIdInput);
}

/** The ordered digest input: array order is the contract, object key order never enters it (§SC6, §0 Result boundary). */
export function linkIdPreimage(i: unknown): Result<LinkIdPreimage> {
  const checked = checkedIdInput(i);
  if (!checked.ok) return refuse<LinkIdPreimage>(...checked.diagnostics);
  const { ontology, registry, sourceId, rel, target, locator } = checked.value;
  return ok(["engram.link-id/v1", ontology, registry, sourceId, rel, target,
    [locator?.page ?? null, locator?.slide ?? null, locator?.tab ?? null, locator?.line ?? null]]);
}

/** `prefix + first 20 hex of SHA-256(JSON.stringify(preimage))`; an unset or empty prefix is `link-` (§SC6). */
export function computeLinkId(i: unknown): Result<string> {
  const checked = checkedIdInput(i);
  if (!checked.ok) return refuse<string>(...checked.diagnostics);
  const preimage = linkIdPreimage(checked.value);
  if (!preimage.ok) return refuse<string>(...preimage.diagnostics);
  const prefix = checked.value.prefix || "link-";
  return ok(`${prefix}${sha256Hex(JSON.stringify(preimage.value)).slice(0, 20)}`);
}

function compareUtf8(a: string, b: string): number {
  return Buffer.from(a, "utf8").compare(Buffer.from(b, "utf8"));
}

function locatorKey(link: Link): string {
  return link.locator === undefined ? "null" : canonicalBytes(link.locator);
}

/** §SC6 sort over already-validated links only: `(rel, target, JCS(locator), id)` as UTF-8 bytes (§0 exception). */
export function compareLinks(a: Link, b: Link): number {
  return compareUtf8(a.rel, b.rel)
    || compareUtf8(a.target, b.target)
    || compareUtf8(locatorKey(a), locatorKey(b))
    || compareUtf8(a.id, b.id);
}
