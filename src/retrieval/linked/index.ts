import { isDigest, type Digest, type Pin } from "../../ontology-guardian/types.js";
export type { Digest, Pin };

export const REFUSAL_CODES = Object.freeze([
  "invalid_input", "unsupported_version", "integrity_failure", "unavailable_data", "stale_snapshot",
  "permission_loss", "cancellation", "deadline", "closed_session",
] as const);
export type RefusalCode = typeof REFUSAL_CODES[number];
export class LinkedRefusal extends Error {
  constructor(readonly code: RefusalCode) { super(code); }
}
function invalid(): never { throw new LinkedRefusal("invalid_input"); }
function validString(s: string): boolean { return typeof s === "string" && !/[\uD800-\uDFFF]/u.test(s); }

const kinds = ["entry", "record", "assertion", "presentation"] as const;
export interface LogicalKey {
  readonly namespace: string;
  readonly entryId: string;
  readonly kind: typeof kinds[number];
  readonly localId: string;
}
export function formatKey(key: LogicalKey): string {
  if (!key) invalid();
  const { namespace, entryId, kind, localId } = key;
  const parts = [namespace, entryId, kind, localId];
  if (!parts.every(validString) || !namespace || !entryId || !kinds.includes(kind) ||
      (kind === "entry") !== (localId === "")) invalid();
  return "engram:" + parts.map(s => encodeURIComponent(s).replace(/[!'()*]/g,
    c => "%" + c.charCodeAt(0).toString(16).toUpperCase())).join("/");
}
export function parseKey(input: string): LogicalKey {
  if (typeof input !== "string" || !input.startsWith("engram:")) invalid();
  const parts = input.slice(7).split("/");
  if (parts.length !== 4) invalid();
  let decoded: string[];
  try { decoded = parts.map(decodeURIComponent); } catch { return invalid(); }
  const [namespace, entryId, kind, localId] = decoded as [string, string, LogicalKey["kind"], string];
  const key = { namespace, entryId, kind, localId };
  if (formatKey(key) !== input) invalid();
  return key;
}

export type EntryPin = { readonly namespace: string; readonly pin: Pin } & (
  | { readonly kind: "guardian" }
  | { readonly kind: "catalog"; readonly verificationMethod: string }
);
export interface LinkedSource {
  readonly manifestDigest: Digest;
  readonly pins: readonly EntryPin[];
  readonly readBlock: (digest: Digest, signal?: AbortSignal) => Promise<Uint8Array>;
}
// Same exact revision grammar as Guardian admission, without importing its Node digest code.
const revision = /^(0|[1-9][0-9]*)(\.(0|[1-9][0-9]*)){0,2}(-[0-9A-Za-z]+([.-][0-9A-Za-z]+)*)?(\+[0-9A-Za-z]+([.-][0-9A-Za-z]+)*)?$/;
export type PinDefinition = EntryPin & { readonly actualDigest: Digest };
export function lockPins(definitions: readonly PinDefinition[]): readonly EntryPin[] {
  const seen = new Set<string>();
  if (!Array.isArray(definitions)) throw new LinkedRefusal("integrity_failure");
  return Object.freeze(Array.from(definitions, (def: PinDefinition) => {
    if (!def) throw new LinkedRefusal("integrity_failure");
    const { namespace, pin: raw, kind, actualDigest } = def;
    const pin = Object.freeze({ ...raw });
    if (!raw || typeof raw !== "object" || Reflect.ownKeys(raw).length !== 3 ||
        !["id", "version", "contentDigest"].every(k => Object.hasOwn(pin, k)) ||
        !validString(pin.id) || !pin.id || pin.id.trim() !== pin.id || !validString(pin.version) ||
        !revision.test(pin.version) || !isDigest(actualDigest) || pin.contentDigest !== actualDigest ||
        (kind !== "guardian" && (kind !== "catalog" || !validString(def.verificationMethod) ||
          !def.verificationMethod.trim()))) throw new LinkedRefusal("integrity_failure");
    const key = formatKey({ namespace, entryId: pin.id, kind: "entry", localId: "" });
    if (seen.has(key)) throw new LinkedRefusal("integrity_failure");
    seen.add(key);
    return Object.freeze(kind === "guardian" ? { namespace, pin, kind }
      : { namespace, pin, kind, verificationMethod: def.verificationMethod });
  }));
}

export const WALK_DEFAULTS = Object.freeze({ hops: 2, seeds: 8, nodes: 250, edges: 1000, entries: 16 });
export const WALK_MAX = Object.freeze({ hops: 4, seeds: 32, nodes: 1000, edges: 4000, entries: 32 });
export const QUERY_LIMITS = Object.freeze({
  searchDefault: 40, searchMax: 100, scalars: 256, terms: 32, subqueries: 3, redirects: 3,
});
const bounds = { ...WALK_MAX, limit: QUERY_LIMITS.searchMax, redirects: QUERY_LIMITS.redirects };
export type LimitRequest = Readonly<Partial<Record<keyof typeof bounds, number>> & {
  text?: string; subqueries?: readonly string[];
}>;
export function validateLimits(request: LimitRequest): void {
  if (!request || typeof request !== "object" || Array.isArray(request)) invalid();
  for (const field of Object.keys(bounds) as (keyof typeof bounds)[]) {
    const n = request[field];
    if (n !== undefined && (!Number.isInteger(n) || n < 0 || n > bounds[field])) invalid();
  }
  const { text = "", subqueries = [] } = request;
  if (!Array.isArray(subqueries) || subqueries.length > QUERY_LIMITS.subqueries) invalid();
  for (const s of [text, ...subqueries]) {
    if (!validString(s) || s.length > 2 * QUERY_LIMITS.scalars || [...s].length > QUERY_LIMITS.scalars) invalid();
    const normalized = s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replaceAll("œ", "oe");
    if ((normalized.match(/[a-z0-9.]+/g)?.length ?? 0) > QUERY_LIMITS.terms) invalid();
  }
}
