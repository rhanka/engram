// Port ordering (NOTE-diagram-pivot.r5.md §5.1): strings compare by Unicode
// code point, never by UTF-16 code unit. Diagnostics are reported in a stable
// order so a repeat call is byte-equal (guarantee 2).
import type { CodecDiagnostic } from "./port.js";

export function compareCodePoints(left: string, right: string): number {
  const a = Array.from(left);
  const b = Array.from(right);
  const size = Math.min(a.length, b.length);
  for (let index = 0; index < size; index += 1) {
    const difference = (a[index]!.codePointAt(0) ?? 0) - (b[index]!.codePointAt(0) ?? 0);
    if (difference !== 0) return difference < 0 ? -1 : 1;
  }
  if (a.length === b.length) return 0;
  return a.length < b.length ? -1 : 1;
}

export function sortDiagnostics(diagnostics: readonly CodecDiagnostic[]): CodecDiagnostic[] {
  return [...diagnostics].sort(
    (left, right) =>
      compareCodePoints(left.path ?? "", right.path ?? "") || compareCodePoints(left.code, right.code),
  );
}
