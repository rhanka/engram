import { tryCanonicalBytes } from "../../ontology-guardian/canonical-core.js";
import { assertionIdentityOf } from "../../relation-remap.js";
import type { Closure } from "./closure.js";
import { formatKey, LinkedRefusal, parseKey } from "./index.js";

interface Claim {
  readonly owner: string;
  readonly status?: string;
  readonly evidence?: string;
  readonly qualifiers?: Readonly<Record<string, string | number | boolean | null>>;
}

/** Local endpoints are opaque record IDs. Cross references must already be resolved keys. */
export type AssertionInput = Claim & { readonly id?: string } & (
  | Readonly<{ source: string; target: string; relation?: string; _src?: string; _tgt?: string }>
  | Readonly<{ source_ref: string; relation_type: string; target_ref: string }>
);

export interface Assertion extends Claim {
  readonly key: string;
  readonly source: string;
  readonly predicate: string;
  readonly target: string;
}

export interface AssertionVisit {
  readonly assertion: Assertion;
  readonly traversed: "out" | "in";
  readonly reached: string;
}

export interface AssertionIndex {
  readonly assertions: readonly Assertion[];
  neighbors(ref: string, direction?: AssertionVisit["traversed"]): readonly AssertionVisit[];
}

function invalid(): never { throw new LinkedRefusal("invalid_input"); }

function entryKey(namespace: string, entryId: string) {
  return formatKey({ namespace, entryId, kind: "entry", localId: "" });
}

function endpoints(row: AssertionInput, visible: ReadonlySet<string>) {
  if ("source_ref" in row) {
    const allowed = (key: string) => {
      const { namespace, entryId } = parseKey(key);
      return visible.has(entryKey(namespace, entryId));
    };
    if (!allowed(row.source_ref) || !allowed(row.target_ref)) return;
    if (typeof row.relation_type !== "string" || !row.relation_type) invalid();
    return { source: row.source_ref, predicate: row.relation_type, target: row.target_ref };
  }
  const owner = parseKey(row.owner);
  const record = (localId: string) => formatKey({ ...owner, kind: "record", localId });
  const { source, target, _src, _tgt, relation } = row;
  if (typeof (_src ?? source) !== "string" || typeof (_tgt ?? target) !== "string") invalid();
  const edge = assertionIdentityOf(source, target, { _src, _tgt, relation });
  return { source: record(edge.src), predicate: edge.relation, target: record(edge.tgt) };
}

function materialOf(qualifiers: Claim["qualifiers"]) {
  if (qualifiers === undefined) return;
  if (!qualifiers || typeof qualifiers !== "object" || Array.isArray(qualifiers)) invalid();
  const entries = Object.entries(qualifiers);
  if (!entries.length) return;
  for (const [, value] of entries) {
    if (value !== null && typeof value === "object") invalid();
  }
  entries.sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  return Object.freeze(Object.fromEntries(entries));
}

async function implicitId(bytes: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(bytes));
  return "sha256:" + Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, "0")).join("");
}

/** Index only locked owners. Authorized stubs may be endpoints but cannot supply claims. */
export async function buildAssertionIndex(
  scope: Pick<Closure, "pins" | "stubs">, rows: readonly AssertionInput[],
): Promise<AssertionIndex> {
  const owners = new Set(scope.pins.map(({ namespace, pin }) => entryKey(namespace, pin.id)));
  const visible = new Set([...owners, ...scope.stubs]);
  const unique = new Map<string, { bytes: string; assertion: Assertion }>();
  for (const row of rows) {
    const { owner } = row;
    if (!owners.has(owner)) continue;
    const edge = endpoints(row, visible);
    if (!edge) continue;
    const { source, predicate, target } = edge;
    const { status, evidence, qualifiers } = row;
    if (status !== undefined && typeof status !== "string" ||
        evidence !== undefined && typeof evidence !== "string") invalid();
    const bytes = tryCanonicalBytes(["linked-assertion/v1", owner, source, predicate, target,
      status ?? null, qualifiers ?? {}, evidence ?? null]);
    if (bytes === null) invalid();
    const material = materialOf(qualifiers);
    const localId = row.id === undefined ? await implicitId(bytes) : row.id;
    const key = formatKey({ ...parseKey(owner), kind: "assertion", localId });
    const prior = unique.get(key);
    if (prior) {
      if (prior.bytes !== bytes) throw new LinkedRefusal("integrity_failure");
      continue;
    }
    const assertion = Object.freeze({ key, owner, ...edge,
      ...(status !== undefined && { status }), ...(evidence !== undefined && { evidence }),
      ...(material && { qualifiers: material }),
    });
    unique.set(key, { bytes, assertion });
  }

  const assertions = [...unique.keys()].sort().map(key => unique.get(key)!.assertion);
  const incidents = new Map<string, AssertionVisit[]>();
  for (const assertion of assertions) {
    const { source, target } = assertion;
    for (const traversed of ["out", "in"] as const) {
      const ref = traversed === "out" ? source : target;
      const reached = traversed === "out" ? target : source;
      const list = incidents.get(ref) ?? [];
      list.push(Object.freeze({ assertion, traversed, reached }));
      incidents.set(ref, list);
    }
  }
  return {
    assertions: Object.freeze(assertions),
    neighbors(ref, direction) {
      const visits = incidents.get(ref) ?? [];
      return visits.filter(v => direction === undefined || v.traversed === direction);
    },
  };
}
