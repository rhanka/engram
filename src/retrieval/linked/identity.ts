import { LinkedRefusal, parseKey, QUERY_LIMITS } from "./index.js";

export interface CatalogSymbol {
  /** Canonical formatKey output. */
  readonly key: string;
  /** An additional verified ID scoped to this entry. */
  readonly shortId?: string;
  readonly iris?: readonly string[];
}

export interface Redirect {
  readonly from: string;
  readonly to: string;
}

export type Resolution = { readonly trace: readonly Redirect[] } & (
  | { readonly key: string }
  | { readonly diagnostic: "unavailable_data" | "ambiguous_reference" | "ambiguous_redirect"
      | "redirect_loop" | "redirect_overflow" }
);

function validId(value: string): boolean {
  return typeof value === "string" && value.length > 0 && !/[\uD800-\uDFFF]/u.test(value);
}

/** Supply the result to formatKey as one opaque localId. */
export function registryLocalId(registry: string, id: string): string {
  if (!validId(registry) || !validId(id)) throw new LinkedRefusal("invalid_input");
  return JSON.stringify([registry, id]);
}

// Absent means unknown. Null permanently marks multiple distinct bindings.
type Bindings = Map<string, string | null>;
function bind(table: Bindings, ref: string, key: string): void {
  const prior = table.get(ref);
  table.set(ref, prior === undefined || prior === key ? key : null);
}

const scheme = /^[A-Za-z][A-Za-z0-9+.-]*:/;
const invalidIri = /[\u0000-\u0020\u007F-\u009F<>"{}|\\^`]|%(?![\da-fA-F]{2})/u;
function corrupt(): never { throw new LinkedRefusal("integrity_failure"); }

/** Index one verified, audience-filtered catalog. Redirect endpoints are canonical keys. */
export function createCatalogResolver(
  namespace: string, symbols: readonly CatalogSymbol[], redirects: readonly Redirect[] = [],
): (ref: string) => Resolution {
  if (!validId(namespace)) throw new LinkedRefusal("invalid_input");
  const keys = new Set<string>();
  const references: Bindings = new Map();
  const targets: Bindings = new Map();
  for (const { key, shortId, iris = [] } of symbols) {
    const { namespace: owner, entryId, kind, localId } = parseKey(key);
    if (owner !== namespace) corrupt();
    keys.add(key);
    bind(references, key, key);
    // Never interpret an IRI or a path as a bare entry identifier.
    const addressable = !entryId.includes("/") && !scheme.test(entryId);
    if (addressable) {
      bind(references, kind === "entry" ? entryId : entryId + "/" + localId, key);
    }
    if (shortId !== undefined) {
      if (!addressable || kind === "entry" || !validId(shortId)) corrupt();
      bind(references, entryId + "/" + shortId, key);
    }
    for (const iri of iris) {
      if (!validId(iri) || !scheme.test(iri) || /^engram:/i.test(iri) || invalidIri.test(iri)) corrupt();
      bind(references, iri, key);
    }
  }
  for (const { from, to } of redirects) {
    if (!keys.has(from) || !keys.has(to)) corrupt();
    bind(targets, from, to);
  }

  return ref => {
    const trace: Redirect[] = [];
    let key = references.get(ref);
    if (key === undefined) return { diagnostic: "unavailable_data", trace };
    if (key === null) return { diagnostic: "ambiguous_reference", trace };
    const visited = new Set([key]);
    for (;;) {
      const to = targets.get(key);
      if (to === undefined) return { key, trace };
      if (to === null) return { diagnostic: "ambiguous_redirect", trace };
      if (trace.length === QUERY_LIMITS.redirects) return { diagnostic: "redirect_overflow", trace };
      trace.push({ from: key, to });
      if (visited.has(to)) return { diagnostic: "redirect_loop", trace };
      visited.add(to);
      key = to;
    }
  };
}
