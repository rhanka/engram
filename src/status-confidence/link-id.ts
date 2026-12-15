// Lot SC6: typed link values, the ordered-array generated id (never JCS), and the UTF-8 link order (§SC6).
import { canonicalBytes, sha256Hex } from "../ontology-guardian/canonical.js";

export const LINK_RELS = ["source", "definition", "see-also", "drill-down", "appears-in", "decomposes", "realised-by-doc"] as const;
export type LinkRel = (typeof LINK_RELS)[number];
export type LinkKind = "internal" | "external";

/** The citation locator shape reused by links: 1-based numbers and a non-empty tab (§SC6, G0-verified in src/types.ts). */
export interface LinkLocator {
  readonly page?: number;
  readonly slide?: number;
  readonly tab?: string;
  readonly line?: number;
}

/** A validated link value. `sourceId` is the typed source association, carried verbatim (§SC6). */
export interface Link {
  readonly kind: LinkKind;
  readonly sourceId: string;
  readonly target: string;
  readonly label: string;
  readonly rel: LinkRel;
  readonly locator?: LinkLocator;
  readonly id: string;
}

/** The one validation context shared by SC6, SC8 and SC9; `prefix` defaults to `link-` when unset. */
export interface LinkValidationContext {
  readonly ontology: string;
  readonly registry: string;
  readonly prefix: string;
  readonly allowedHosts: readonly string[];
}

export interface LinkIdInput {
  readonly ontology: string;
  readonly registry: string;
  readonly prefix?: string;
  readonly sourceId: string;
  readonly rel: LinkRel;
  readonly target: string;
  readonly locator?: LinkLocator;
}

export type LinkIdPreimage = readonly [
  "engram.link-id/v1", string, string, string, LinkRel, string,
  readonly [number | null, number | null, string | null, number | null],
];

/** The ordered digest input: array order is the contract, object key order never enters it (§SC6). */
export function linkIdPreimage(i: LinkIdInput): LinkIdPreimage {
  const loc = i.locator;
  return ["engram.link-id/v1", i.ontology, i.registry, i.sourceId, i.rel, i.target,
    [loc?.page ?? null, loc?.slide ?? null, loc?.tab ?? null, loc?.line ?? null]];
}

/** `prefix + first 20 hex of SHA-256(JSON.stringify(preimage))`; an unset or empty prefix is `link-`. */
export function computeLinkId(i: LinkIdInput): string {
  const prefix = typeof i.prefix === "string" && i.prefix !== "" ? i.prefix : "link-";
  return `${prefix}${sha256Hex(JSON.stringify(linkIdPreimage(i))).slice(0, 20)}`;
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
