// engram.diagram-pivot/0.1.0 — the provenance trace of a projection (P2).
// Every pivot leaf records the envelope leaf it copies (`copy`), a pure function
// of one (`stringified`, `sha256`, `profile-pin`), the closed default of a leaf
// the envelope does not carry (`absent`), an unusable label (`invalid-text`),
// an empty collection (`empty`), or the pivot contract's own tag (`contract`).
// Design: r2 §3 "Status", r1 §1 identity,
// r5 §3 (pinned and verified digests).
import { pathKey } from "./project-leaves.js";
import type { TraceSegment } from "./project-leaves.js";

export type TraceRule =
  | { readonly kind: "copy"; readonly from: readonly TraceSegment[] }
  | { readonly kind: "stringified"; readonly from: readonly TraceSegment[] }
  | { readonly kind: "text"; readonly from: readonly TraceSegment[] }
  | { readonly kind: "sha256"; readonly from: readonly TraceSegment[] }
  | { readonly kind: "profile-pin"; readonly from: readonly TraceSegment[]; readonly profile: string }
  | { readonly kind: "absent"; readonly from: readonly TraceSegment[] }
  | { readonly kind: "invalid-text"; readonly from: readonly TraceSegment[] }
  | { readonly kind: "empty"; readonly from?: readonly TraceSegment[] }
  | { readonly kind: "contract"; readonly value: string };

export interface TraceEntry {
  readonly at: readonly TraceSegment[];
  readonly rule: TraceRule;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The projection's trace, built as the pivot is built, sorted by path. */
export class TraceLog {
  private readonly recorded: TraceEntry[] = [];

  private add(at: readonly TraceSegment[], rule: TraceRule): void {
    this.recorded.push({ at: [...at], rule });
  }

  copy<T>(at: readonly TraceSegment[], from: readonly TraceSegment[], value: T): T {
    this.add(at, { kind: "copy", from: [...from] });
    return value;
  }

  stringified(at: readonly TraceSegment[], from: readonly TraceSegment[], value: string): string {
    this.add(at, { kind: "stringified", from: [...from] });
    return value;
  }

  text(at: readonly TraceSegment[], from: readonly TraceSegment[], value: string): string {
    this.add(at, { kind: "text", from: [...from] });
    return value;
  }

  sha256(at: readonly TraceSegment[], from: readonly TraceSegment[], value: string): string {
    this.add(at, { kind: "sha256", from: [...from] });
    return value;
  }

  profilePin(at: readonly TraceSegment[], from: readonly TraceSegment[], profile: string, value: string): string {
    this.add(at, { kind: "profile-pin", from: [...from], profile });
    return value;
  }

  absent<T>(at: readonly TraceSegment[], from: readonly TraceSegment[], value: T): T {
    this.add(at, { kind: "absent", from: [...from] });
    return value;
  }

  invalidText(at: readonly TraceSegment[], from: readonly TraceSegment[]): string {
    this.add(at, { kind: "invalid-text", from: [...from] });
    return "";
  }

  empty(at: readonly TraceSegment[], from?: readonly TraceSegment[]): readonly unknown[] {
    this.add(at, from === undefined ? { kind: "empty" } : { kind: "empty", from: [...from] });
    return Object.freeze([]);
  }

  contract(at: readonly TraceSegment[], value: string): string {
    this.add(at, { kind: "contract", value });
    return value;
  }

  /** Copies a whole JSON subtree, one trace entry per leaf it reaches. */
  deepCopy(at: readonly TraceSegment[], from: readonly TraceSegment[], value: unknown): unknown {
    if (Array.isArray(value) && value.length > 0) {
      return value.map((item, index) => this.deepCopy([...at, index], [...from, index], item));
    }
    if (isObject(value) && Object.keys(value).length > 0) {
      const source = value as Record<string, unknown>;
      return Object.fromEntries(
        Object.keys(source).map((key) => [key, this.deepCopy([...at, key], [...from, key], source[key])]),
      );
    }
    return this.copy(at, from, value);
  }

  /** The trace, sorted so a repeat run is byte-equal (guarantee 2). */
  entries(): readonly TraceEntry[] {
    return [...this.recorded].sort((left, right) => {
      const [a, b] = [pathKey(left.at), pathKey(right.at)];
      return a < b ? -1 : a > b ? 1 : 0;
    });
  }
}
