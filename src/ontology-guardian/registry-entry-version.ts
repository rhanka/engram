import { compareVersions, parseFormatVersion } from "../sheet-ontology/format-version.js";
import { buildAliases } from "../sheet-ontology/version-aliases.js";
import type { RegistryEnvelope } from "./catalog.js";

export type RegistryEntryIdentity = Pick<RegistryEnvelope, "kind" | "id" | "entryVersion">;

const aliases = buildAliases(["1", "2", "3"].map((legacy) => ({
  family: "registry-entry-version", legacy, target: `0.${legacy}.0`,
})));
if (!aliases.ok) throw new Error(`Invalid registry entry version aliases: ${aliases.code}`);
const historicalVersions = aliases.registry.bindings;

function orderingVersion(version: string) {
  return historicalVersions.find((binding) => binding.spelling === version)?.version ?? version;
}

export function compareRegistryEntryVersions(left: string, right: string): -1 | 0 | 1 | undefined {
  const a = parseFormatVersion(orderingVersion(left));
  const b = parseFormatVersion(orderingVersion(right));
  return a.ok && b.ok ? compareVersions(a.tuple, b.tuple) : undefined;
}

function sameSeries(left: RegistryEntryIdentity, right: RegistryEntryIdentity): boolean {
  return left.kind === right.kind && left.id === right.id;
}

export function findRegistryEntry<T extends RegistryEntryIdentity>(
  entries: readonly T[], identity: RegistryEntryIdentity,
): T | undefined {
  return entries.find((entry) => sameSeries(entry, identity) && entry.entryVersion === identity.entryVersion);
}

type RefusalCode = "invalid-entry-version" | "entry-version-collision" | "unresolved-predecessor"
  | "non-increasing-entry-version" | "invalid-historical-successor";
type WriteResult<T> =
  | { readonly ok: true; readonly entry: T & { readonly predecessor?: RegistryEntryIdentity } }
  | { readonly ok: false; readonly code: RefusalCode };

export function writeCanonicalRegistryEntry<T extends RegistryEntryIdentity>(
  entries: readonly RegistryEntryIdentity[], entry: T & { readonly predecessor?: never },
  predecessor?: RegistryEntryIdentity,
): WriteResult<T> {
  const version = parseFormatVersion(entry.entryVersion);
  if (!version.ok) return { ok: false, code: "invalid-entry-version" };
  const series = entries.filter((existing) => sameSeries(existing, entry));
  if (series.some((existing) => orderingVersion(existing.entryVersion) === entry.entryVersion)) {
    return { ok: false, code: "entry-version-collision" };
  }
  const body: T & { predecessor?: RegistryEntryIdentity } = { ...entry };
  delete body.predecessor;
  if (predecessor === undefined) {
    if (series.length > 0) return { ok: false, code: "unresolved-predecessor" };
    return { ok: true, entry: body };
  }
  const previous = findRegistryEntry(entries, predecessor);
  if (previous === undefined) return { ok: false, code: "unresolved-predecessor" };
  const priorVersion = orderingVersion(previous.entryVersion);
  const prior = parseFormatVersion(priorVersion);
  if (!prior.ok) return { ok: false, code: "unresolved-predecessor" };
  if (compareVersions(version.tuple, prior.tuple) <= 0) return { ok: false, code: "non-increasing-entry-version" };
  if (previous.entryVersion !== priorVersion
    && compareVersions(version.tuple, [0, prior.tuple[1] + 1, 0]) !== 0) {
    return { ok: false, code: "invalid-historical-successor" };
  }
  const { kind, id, entryVersion } = previous;
  return { ok: true, entry: { ...body, predecessor: { kind, id, entryVersion } } };
}
