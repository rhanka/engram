import { compareSemVer, parseSemVer } from "../../metamodel/validate-common.js";
import { IntegrityRefused, snapshot } from "./admit-input.js";
import { isThirdPartyLineageGrammarId } from "./identity.js";
import type { ThirdPartyStoredEntry } from "./lifecycle.js";
import { hydrateEntry, type ThirdPartyLineageKey, type ThirdPartyLineageRecord } from "./row.js";

type Awaitable<T> = T | Promise<T>;
/** Untrusted storage of third-party entries: whatever it answers is recomputed before use. It offers no deletion (§5.2). */
export interface ThirdPartyStoragePort {
  getEntry(key: ThirdPartyLineageKey): Awaitable<ThirdPartyStoredEntry | null>;
  /** Atomic compare-and-set: stores `entry` only if the key now holds exactly `revision` events (0: absent), and says whether it did. */
  putEntry(entry: ThirdPartyStoredEntry, revision: number): Awaitable<boolean>;
  listEntries(): Awaitable<readonly ThirdPartyStoredEntry[]>;
}

const keyText = (key: ThirdPartyLineageKey): string => `${key.lineage}\0${key.templateId}\0${key.templateVersion}`;
const order = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** An isolated in-memory storage, sharing no object or byte with its callers. */
export function createInMemoryThirdPartyStorage(): ThirdPartyStoragePort {
  const entries = new Map<string, ThirdPartyStoredEntry>();
  const copy = (entry: ThirdPartyStoredEntry): ThirdPartyStoredEntry => snapshot(entry, "storedEntry", 0, { size: 0 }) as ThirdPartyStoredEntry;
  return Object.freeze({
    getEntry: (key: ThirdPartyLineageKey) => { const held = entries.get(keyText(key)); return held === undefined ? null : copy(held); },
    putEntry: (entry: ThirdPartyStoredEntry, revision: number) => {
      if ((entries.get(keyText(entry.row))?.events.length ?? 0) !== revision) return false;
      entries.set(keyText(entry.row), copy(entry));
      return true;
    },
    listEntries: () => [...entries.values()].map(copy),
  });
}


/** Lineage, then template, then version by SemVer precedence (matching `byKey` of the v1 registry). */
const byKey = ({ row: a }: ThirdPartyLineageRecord, { row: b }: ThirdPartyLineageRecord): number =>
  order(a.lineage, b.lineage) || order(a.templateId, b.templateId) || compareSemVer(parseSemVer(a.templateVersion)!, parseSemVer(b.templateVersion)!) || order(a.templateVersion, b.templateVersion);

/** The versions of this storage a row names: its parent, its successor, and the third-party targets it composes. */
const namedBy = ({ row }: ThirdPartyLineageRecord): readonly ThirdPartyLineageKey[] => [
  ...[row.parentPin, row.supersededBy].flatMap((pin) => (pin ? [{ lineage: row.lineage, templateId: pin.id, templateVersion: pin.version }] : [])),
  ...row.composedLineagePins.flatMap(({ lineage, templateId, templateVersion }) => (isThirdPartyLineageGrammarId(lineage) ? [{ lineage, templateId, templateVersion }] : [])),
];

export interface ThirdPartyEntryAccess {
  readEntry(key: ThirdPartyLineageKey): Promise<ThirdPartyLineageRecord | null>;
  load(): Promise<ThirdPartyLineageRecord[]>;
  persist(entry: ThirdPartyStoredEntry, revision: number): Promise<ThirdPartyLineageRecord>;
}

/** Stage 12: the only access of the store to its storage. Every entry read is bound to the key asked and recomputed. */
export function openThirdPartyStorage(storage: ThirdPartyStoragePort): ThirdPartyEntryAccess {
  const readEntry = async ({ lineage, templateId, templateVersion }: ThirdPartyLineageKey): Promise<ThirdPartyLineageRecord | null> => {
    const key = Object.freeze({ lineage, templateId, templateVersion });
    const held: unknown = await storage.getEntry(key);
    return held === null ? null : hydrateEntry(held, key);
  };
  /** Every record. No row is ever deleted, so a version that a registered one names and that is absent was dropped. */
  const load = async (): Promise<ThirdPartyLineageRecord[]> => {
    const listed: unknown = await storage.listEntries();
    if (!Array.isArray(listed)) throw new IntegrityRefused("storage.listEntries", "must answer an array");
    const records = listed.map((entry) => hydrateEntry(entry));
    const keys = new Set(records.map(({ row }) => keyText(row)));
    if (keys.size !== records.length) throw new IntegrityRefused("storage.listEntries", "answers one key twice");
    const dropped = records.flatMap(namedBy).find((key) => !keys.has(keyText(key)));
    if (dropped !== undefined) throw new IntegrityRefused("storage.listEntries", `no longer holds ${dropped.templateId}@${dropped.templateVersion}, which a registered version names`);
    return records.sort(byKey);
  };
  /** Nothing unreadable is written, the write is a compare-and-set, and the answer is what the storage then holds. */
  const persist = async (entry: ThirdPartyStoredEntry, revision: number): Promise<ThirdPartyLineageRecord> => {
    const { entryDigest } = hydrateEntry(entry);
    const written: unknown = await storage.putEntry(entry, revision);
    const kept = written === true ? await readEntry(entry.row) : null;
    if (kept?.entryDigest !== entryDigest) throw new IntegrityRefused("storage.putEntry", "did not keep the entry it was given, or another writer came first");
    return kept;
  };
  return { readEntry, load, persist };
}
