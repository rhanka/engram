import { LinkedRefusal, lockPins, parseKey, type EntryPin, type PinDefinition } from "./index.js";

export interface CatalogMember {
  readonly key: string;
  readonly definition: PinDefinition;
  readonly citations?: readonly { readonly target: string; readonly required?: boolean }[];
  /** Canonical endpoints in owner block order. Offsets are assigned after projection. */
  readonly cross?: readonly Readonly<{ source: string; target: string; block: string; required?: boolean }>[];
}

export interface ClosureRequest {
  readonly mode: "closure" | "exact-list";
  readonly roots: readonly string[];
  readonly overlays?: readonly string[];
  readonly allowedExport: ReadonlySet<string>;
  readonly audience: ReadonlySet<string>;
  readonly visible: ReadonlySet<string>;
  readonly external?: ReadonlySet<string>;
  readonly members: readonly CatalogMember[];
}

export interface Incident {
  readonly owner: string;
  readonly block: string;
  readonly offset: number;
  readonly direction: "out" | "in";
}
export interface Closure {
  readonly roots: readonly string[];
  readonly overlays: readonly string[];
  readonly pins: readonly EntryPin[];
  readonly stubs: readonly string[];
  readonly dependencies: ReadonlyMap<string, readonly string[]>;
  readonly incidents: ReadonlyMap<string, readonly Incident[]>;
  readonly diagnostics: { readonly entryCount: number };
}
export class ClosureRefusal extends LinkedRefusal {
  constructor(readonly conflicts: readonly string[], readonly missing: readonly string[]) {
    super(conflicts.length ? "integrity_failure" : "unavailable_data");
  }
}

function ordered<T>(map: Map<string, T>): Map<string, T> {
  return new Map([...map.keys()].sort().map(key => [key, map.get(key)!]));
}

/** Policy, roots, citations and member keys use canonical entry keys. */
export function resolveClosure(request: ClosureRequest): Closure {
  const { mode, allowedExport, audience, visible, external } = request;
  if (mode !== "closure" && mode !== "exact-list") throw new LinkedRefusal("invalid_input");
  // Only authorized keys exist in this map. Undefined means missing, null means duplicate.
  const allowed = new Map<string, CatalogMember | null | undefined>();
  const catalog = new Map<string, Map<string, string>>();
  for (const key of allowedExport) {
    if (!audience.has(key) || !visible.has(key)) continue;
    const { namespace, entryId, kind } = parseKey(key);
    if (kind !== "entry") throw new LinkedRefusal("invalid_input");
    const entries = catalog.get(namespace) ?? new Map<string, string>();
    entries.set(entryId, key);
    catalog.set(namespace, entries);
    allowed.set(key, undefined);
  }
  function endpoint(key: string) {
    const { namespace, entryId } = parseKey(key);
    return catalog.get(namespace)?.get(entryId);
  }

  for (const member of request.members) {
    const { key } = member;
    if (allowed.has(key)) allowed.set(key, allowed.get(key) === undefined ? member : null);
  }
  const project = (keys: readonly string[]) => [...new Set(keys.filter(key => allowed.has(key)))];
  const roots = project(request.roots), overlays = project(request.overlays ?? []);
  const selected = new Set([...roots, ...overlays]);
  const pending = new Set(selected);
  const conflicts = new Set<string>(), missing = new Set<string>(), stubs = new Set<string>();
  const pins = new Map<string, EntryPin>();
  const dependencies = new Map<string, string[]>();
  const incidents = new Map<string, Incident[]>();

  // Set iteration includes appended keys, visiting even cyclic dependencies just once.
  for (const owner of pending) {
    const member = allowed.get(owner);
    if (member === undefined) { missing.add(owner); continue; }
    if (member === null) { conflicts.add(owner); continue; }
    const { namespace, entryId } = parseKey(owner);
    try {
      const pin = lockPins([member.definition])[0]!;
      if (pin.namespace !== namespace || pin.pin.id !== entryId) throw new LinkedRefusal("integrity_failure");
      if (stubs.has(owner)) continue;
      pins.set(owner, pin);
    } catch (error) {
      if (!(error instanceof LinkedRefusal)) throw error;
      conflicts.add(owner);
      continue;
    }

    const targets = new Set<string>();
    function include(keys: string[], required = true): boolean {
      const incomplete = keys.some(key => allowed.get(key) === undefined && !external?.has(key));
      // Queue both required endpoints so a missing sibling cannot hide other failures.
      if (incomplete && !required) return false;
      for (const key of keys) {
        targets.add(key);
        if (selected.has(key)) continue;
        if (mode === "exact-list" || external?.has(key)) stubs.add(key);
        if (!external?.has(key)) pending.add(key);
      }
      return !incomplete;
    }
    for (const { target, required } of member.citations ?? []) if (allowed.has(target)) include([target], required);
    const offsets = new Map<string, number>();
    for (const row of member.cross ?? []) {
      const { source, target } = row;
      const from = endpoint(source), to = endpoint(target);
      if (!from || !to || !include([from, to], row.required)) continue;
      const block = row.block, offset = offsets.get(block) ?? 0;
      offsets.set(block, offset + 1);
      for (const direction of ["out", "in"] as const) {
        const key = direction === "out" ? source : target;
        const list = incidents.get(key) ?? [];
        list.push({ owner, block, offset, direction });
        incidents.set(key, list);
      }
    }
    dependencies.set(owner, [...targets].sort());
  }
  if (conflicts.size || missing.size) throw new ClosureRefusal([...conflicts].sort(), [...missing].sort());
  for (const list of incidents.values()) list.sort((a, b) => a.owner < b.owner ? -1 : a.owner > b.owner ? 1 : 0);
  return {
    roots, overlays, pins: [...ordered(pins).values()], stubs: [...stubs].sort(),
    dependencies: ordered(dependencies), incidents: ordered(incidents), diagnostics: { entryCount: pins.size },
  };
}
