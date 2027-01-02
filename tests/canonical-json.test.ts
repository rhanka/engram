import { describe, expect, it } from "vitest";

import { canonicalizeJcs, CanonicalJsonError } from "../src/canonical-json.js";
import {
  canonicalizeJcs as memoryCanonicalizeJcs,
  CanonicalJsonError as MemoryCanonicalJsonError,
} from "../engram-memory/canonical-json.js";

describe("canonical JSON arrays", () => {
  it("refuses a sparse array instead of emitting invalid JSON", () => {
    const sparse = [1, 2, 3];
    delete sparse[1];

    expect(() => canonicalizeJcs(sparse)).toThrow(CanonicalJsonError);
    expect(() => canonicalizeJcs(sparse)).toThrow("array has holes and is not JSON");
    expect(() => memoryCanonicalizeJcs(sparse)).toThrow(MemoryCanonicalJsonError);
    expect(() => memoryCanonicalizeJcs(sparse)).toThrow("array has holes and is not JSON");
  });

  it("refuses a sparse array nested in an object", () => {
    const sparse: unknown[] = [];
    sparse.length = 2;

    expect(() => canonicalizeJcs({ values: sparse })).toThrow(CanonicalJsonError);
    expect(() => memoryCanonicalizeJcs({ values: sparse })).toThrow(MemoryCanonicalJsonError);
  });

  it("still canonicalizes dense arrays", () => {
    expect(canonicalizeJcs([3, 1])).toBe("[3,1]");
    expect(canonicalizeJcs([])).toBe("[]");
    expect(memoryCanonicalizeJcs([3, 1])).toBe("[3,1]");
  });
});
