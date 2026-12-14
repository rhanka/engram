// engram.diagram-pivot/0.1.0 — leaf flattening of a projection (P2).
// A projection returns its provenance trace beside its pivot; `flattenLeaves`
// is what a caller reconciles the two with: every pivot leaf names an input
// leaf, a pure function of one, or a closed rule (see `project-trace.ts`).
// Design: r2 §3 "Status" (`toPivot` only), r4 §3 (pinned and verified digests).

export type TraceSegment = string | number;

export interface PivotLeaf {
  readonly at: readonly TraceSegment[];
  readonly value: unknown;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Scalars, and empty containers: the leaves a pivot must account for. */
function isLeaf(value: unknown): boolean {
  if (Array.isArray(value)) return value.length === 0;
  if (isObject(value)) return Object.keys(value).length === 0;
  return true;
}

export function pathKey(at: readonly TraceSegment[]): string {
  return at.map((segment) => String(segment)).join("\u0000");
}

/** Every leaf of a JSON value, with its path from the root. */
export function flattenLeaves(value: unknown, at: TraceSegment[] = []): PivotLeaf[] {
  if (isLeaf(value)) return [{ at, value }];
  if (Array.isArray(value)) return value.flatMap((item, index) => flattenLeaves(item, [...at, index]));
  const source = value as Record<string, unknown>;
  return Object.keys(source).flatMap((key) => flattenLeaves(source[key], [...at, key]));
}
