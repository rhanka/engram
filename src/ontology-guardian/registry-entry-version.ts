import { compareVersions, parseFormatVersion } from "../sheet-ontology/format-version.js";
import { buildAliases } from "../sheet-ontology/version-aliases.js";
import type { RegistryEnvelope } from "./catalog.js";

export type RegistryEntryIdentity = Pick<RegistryEnvelope, "kind" | "id" | "entryVersion">;

const aliases = buildAliases(["1", "2", "3"].map((legacy) => ({
  family: "registry-entry-version", legacy, target: `0.${legacy}.0`,
})));
const historicalVersions = aliases.ok ? aliases.registry.bindings : [];

function orderingVersion(version: string) {
  return historicalVersions.find((binding) => binding.spelling === version)?.version ?? version;
}

export function compareRegistryEntryVersions(left: string, right: string): -1 | 0 | 1 | undefined {
  const a = parseFormatVersion(orderingVersion(left));
  const b = parseFormatVersion(orderingVersion(right));
  return a.ok && b.ok ? compareVersions(a.tuple, b.tuple) : undefined;
}

function sameCatalogId(left: RegistryEntryIdentity, right: RegistryEntryIdentity): boolean {
  return left.kind === right.kind && left.id === right.id;
}

function sameIdentity(left: RegistryEntryIdentity, right: RegistryEntryIdentity): boolean {
  return sameCatalogId(left, right) && left.entryVersion === right.entryVersion;
}

export function findRegistryEntry<T extends RegistryEntryIdentity>(
  entries: readonly T[], identity: RegistryEntryIdentity,
): T | undefined {
  return entries.find((entry) => sameIdentity(entry, identity));
}

export interface RegistryEntryRevisionLink {
  readonly successor: RegistryEntryIdentity;
  readonly predecessor: RegistryEntryIdentity;
}

export type RefusalCode = "invalid-entry-version" | "entry-version-collision" | "unresolved-predecessor"
  | "non-increasing-entry-version" | "invalid-historical-successor" | "predecessor-not-head";
export type WriteResult<T> =
  | { readonly ok: true; readonly entry: T; readonly link?: RegistryEntryRevisionLink }
  | { readonly ok: false; readonly code: RefusalCode };

function identityOf({ kind, id, entryVersion }: RegistryEntryIdentity): RegistryEntryIdentity {
  return { kind, id, entryVersion };
}

interface RegistryLineageSnapshot {
  readonly entries: readonly RegistryEntryIdentity[];
  readonly links: readonly RegistryEntryRevisionLink[];
}

export function writeCanonicalRegistryEntry<T extends RegistryEntryIdentity>(
  { entries, links }: RegistryLineageSnapshot, entry: T & { readonly predecessor?: never },
  predecessor?: RegistryEntryIdentity,
): WriteResult<T> {
  const version = parseFormatVersion(entry.entryVersion);
  if (!version.ok) return { ok: false, code: "invalid-entry-version" };
  if (findRegistryEntry(entries, entry)) return { ok: false, code: "entry-version-collision" };
  const body: T & { predecessor?: RegistryEntryIdentity } = { ...entry };
  delete body.predecessor;
  if (predecessor === undefined) {
    if (entries.some((existing) => sameCatalogId(existing, entry))) return { ok: false, code: "unresolved-predecessor" };
    return { ok: true, entry: body };
  }
  const previous = findRegistryEntry(entries, predecessor);
  if (previous === undefined || previous.kind !== entry.kind) return { ok: false, code: "unresolved-predecessor" };
  const seen: RegistryEntryIdentity[] = [];
  let child: RegistryEntryIdentity | undefined;
  let nonIncreasing = false;
  for (let ancestor: RegistryEntryIdentity | undefined = previous; ancestor !== undefined;) {
    const current = ancestor;
    if (current.kind !== entry.kind || seen.some((item) => sameIdentity(item, current))) {
      return { ok: false, code: "unresolved-predecessor" };
    }
    if (links.some((link) => sameIdentity(link.predecessor, current) && (!child || !sameIdentity(link.successor, child)))) {
      return { ok: false, code: "predecessor-not-head" };
    }
    const order = compareRegistryEntryVersions(entry.entryVersion, current.entryVersion);
    if (order === undefined) return { ok: false, code: "unresolved-predecessor" };
    if (order === 0) return { ok: false, code: "entry-version-collision" };
    nonIncreasing ||= order < 0;
    seen.push(current);
    const parents = links.filter((link) => sameIdentity(link.successor, current));
    if (parents.length > 1) return { ok: false, code: "unresolved-predecessor" };
    child = current;
    const parent = parents[0]?.predecessor;
    ancestor = parent && findRegistryEntry(entries, parent);
    if (parent && !ancestor) return { ok: false, code: "unresolved-predecessor" };
  }
  if (nonIncreasing) return { ok: false, code: "non-increasing-entry-version" };
  const priorVersion = orderingVersion(previous.entryVersion);
  const prior = parseFormatVersion(priorVersion);
  if (!prior.ok) return { ok: false, code: "unresolved-predecessor" };
  if (previous.entryVersion !== priorVersion
    && compareVersions(version.tuple, [0, prior.tuple[1] + 1, 0]) !== 0) {
    return { ok: false, code: "invalid-historical-successor" };
  }
  return { ok: true, entry: body, link: { successor: identityOf(entry), predecessor: identityOf(previous) } };
}
