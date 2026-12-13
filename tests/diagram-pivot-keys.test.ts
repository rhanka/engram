import { describe, expect, it, vi } from "vitest";
import * as canonical from "../src/ontology-guardian/canonical.js";
import {
  OP_STEPS,
  OCCURRENCE_KEY_PATTERN,
  RUN_PATTERN,
  checkKeyTuples,
  codecKindOf,
  idempotencyKeyOf,
  occurrenceKey,
  opIdOf,
  verifyOccurrenceKey,
} from "../src/diagram-pivot/codecs.js";
import type { Refused } from "../src/diagram-pivot/codecs.js";

// RED `codec-keys` (NOTE-diagram-pivot.r4.md §8 E2 row, r5 §2.2 and §5.1,
// ERRATUM-r5.1 M5): `k1`, `op1` and `ik1` are recomputed, never trusted; a key
// travels with its tuple and two tuples under one key are refused. Owner
// decision 12/12: repeats (n > 0) are designed, not built — `n > 0` is refused
// with `codec-occurrence-repeated`, and the golden vectors below pin the
// derivation of §2.2 (unpadded lower-case RFC 4648 base32, first 26 chars).

const OCCURRENCE = "k1ynfzf4hgxc3msuueynevyfpsde";
const OCCURRENCE_ENT2 = "k1fwhyxmybj3rjdyg7wyqzu37a2h";
const OP_ID = "op1s2ud7doog6uhffxvcqrydwiobb";
const OP_ID_SECTION_B = "op1d36g4xlkdqc77s3favzggmkk5s";
const RUN = "run-token-0123456789ab";
const RUN_ALT = "run-token-ba9876543210zz";
const BODY_DIGEST = "a7c3b7744baec3bf474ba6be78e38858965e4b88b240ba2f06642335f6d22ccf";
const KEY = "ik1grid6eapduhxnq3w7uqrfa7js2";
const KEY_ALT = "ik1b7eanxznomfrohytqeb56m2epr";

function refusalOf(result: unknown): Refused {
  expect(result).toMatchObject({ status: "refused" });
  return result as Refused;
}

function codesOf(result: unknown): string[] {
  return refusalOf(result).diagnostics.map((diagnostic) => diagnostic.code);
}

function keyOf(result: unknown): string {
  expect(result).toMatchObject({ status: "ok" });
  return (result as { key: string }).key;
}

describe("codec-keys: occurrenceKey addresses an occurrence", () => {
  it("derives k1 + 26 base32 chars of the RFC 8785 tuple, n = 0 omitted", () => {
    expect(keyOf(occurrenceKey({ viewId: "view-1", recordRef: "ent-1" }))).toBe(OCCURRENCE);
    expect(keyOf(occurrenceKey({ viewId: "view-1", recordRef: "ent-1", n: 0 }))).toBe(OCCURRENCE);
    expect(OCCURRENCE_KEY_PATTERN.test(OCCURRENCE)).toBe(true);
    expect(keyOf(occurrenceKey({ viewId: "view-1", recordRef: "ent-2" }))).toBe(OCCURRENCE_ENT2);
    expect(keyOf(occurrenceKey({ viewId: "view-1", recordRef: "ent-1" }))).toBe(OCCURRENCE);
  });

  it("gives distinct keys for a distinct view, record or rank", () => {
    const other = keyOf(occurrenceKey({ viewId: "view-2", recordRef: "ent-1" }));
    expect(other).not.toBe(OCCURRENCE);
    expect(OCCURRENCE_KEY_PATTERN.test(other)).toBe(true);
  });

  it("refuses n > 0 with the closed repeat code (owner decision 12/12)", () => {
    const repeated = refusalOf(occurrenceKey({ viewId: "view-1", recordRef: "ent-1", n: 1 }));
    expect(repeated.diagnostics[0]!.code).toBe("codec-occurrence-repeated");
    expect(codecKindOf(repeated.diagnostics[0]!.code)).toBe("refused");
    expect(repeated.diagnostics[0]!.path).toBe("n");
  });

  it("refuses an unsound rank or an empty part by name", () => {
    expect(codesOf(occurrenceKey({ viewId: "view-1", recordRef: "ent-1", n: -1 }))).toEqual(["codec-input-invalid"]);
    expect(codesOf(occurrenceKey({ viewId: "view-1", recordRef: "ent-1", n: 1.5 }))).toEqual(["codec-input-invalid"]);
    expect(codesOf(occurrenceKey({ viewId: "", recordRef: "ent-1" }))).toEqual(["codec-input-invalid"]);
    expect(codesOf(occurrenceKey({ viewId: "view-1", recordRef: "  " }))).toEqual(["codec-input-invalid"]);
    expect(refusalOf(occurrenceKey({ viewId: "view-1", recordRef: "" })).diagnostics[0]!.path).toBe("recordRef");
  });

  it("recomputes a presented key and refuses one minted for another tuple", () => {
    expect(verifyOccurrenceKey(OCCURRENCE, { viewId: "view-1", recordRef: "ent-1" })).toMatchObject({ status: "ok" });
    expect(verifyOccurrenceKey(OCCURRENCE_ENT2, { viewId: "view-1", recordRef: "ent-1" }))
      .toMatchObject({ status: "refused" });
    expect(codesOf(verifyOccurrenceKey(OCCURRENCE_ENT2, { viewId: "view-1", recordRef: "ent-1" })))
      .toEqual(["codec-key-collision"]);
    const tampered = `${OCCURRENCE.slice(0, -1)}a`;
    expect(codesOf(verifyOccurrenceKey(tampered, { viewId: "view-1", recordRef: "ent-1" })))
      .toEqual(["codec-key-collision"]);
    expect(codesOf(verifyOccurrenceKey("k1short", { viewId: "view-1", recordRef: "ent-1" })))
      .toEqual(["codec-input-invalid"]);
  });

  it("refuses two tuples under one key, and accepts one tuple repeated", () => {
    const collided = checkKeyTuples([
      { key: OCCURRENCE, viewId: "view-1", recordRef: "ent-1", n: 0 },
      { key: OCCURRENCE, viewId: "view-1", recordRef: "ent-2", n: 0 },
    ]);
    expect(codesOf(collided)).toEqual(["codec-key-collision"]);
    expect(checkKeyTuples([
      { key: OCCURRENCE, viewId: "view-1", recordRef: "ent-1", n: 0 },
      { key: OCCURRENCE, viewId: "view-1", recordRef: "ent-1", n: 0 },
    ])).toMatchObject({ status: "ok" });
    expect(codesOf(checkKeyTuples([
      { key: OCCURRENCE_ENT2, viewId: "view-1", recordRef: "ent-1", n: 0 },
    ]))).toEqual(["codec-key-collision"]);
  });

  it("refuses a genuine truncated collision between verified tuples", () => {
    const digest = vi.spyOn(canonical, "digestOfPreimage")
      .mockImplementation((tuple) => "0".repeat(63) + ((tuple as string[])[1] === "ent-1" ? "1" : "2"));
    try {
      const first = { viewId: "view-1", recordRef: "ent-1" };
      const second = { viewId: "view-1", recordRef: "ent-2" };
      const key = keyOf(occurrenceKey(first));
      expect(key).toBe("k1" + "a".repeat(26));
      expect(verifyOccurrenceKey(key, second)).toEqual({ status: "ok" });
      expect(checkKeyTuples([{ ...first, key }, { ...first, key, n: 0 }])).toEqual({ status: "ok" });
      expect(checkKeyTuples([{ ...first, key }, { ...second, key }])).toMatchObject({
        status: "refused",
        diagnostics: [{ code: "codec-key-collision", path: "tuples[1].key" }],
      });
    } finally {
      digest.mockRestore();
    }
  });
});

describe("codec-keys: plan identity and execution identity (M5)", () => {
  it("derives op1 over codec, section, objectKey, step and page only", () => {
    const address = { codec: "planted-file", sectionId: "section-a", objectKey: OCCURRENCE, step: "create" as const, page: 1 };
    expect(keyOf(opIdOf(address))).toBe(OP_ID);
    expect(keyOf(opIdOf(address))).toBe(OP_ID);
    expect(keyOf(opIdOf({ ...address, sectionId: "section-b" }))).toBe(OP_ID_SECTION_B);
    expect(keyOf(opIdOf({ ...address, page: 2 }))).not.toBe(OP_ID);
    expect(keyOf(opIdOf({ ...address, step: "update" }))).not.toBe(OP_ID);
    expect([...OP_STEPS].sort()).toEqual(["adopt", "create", "delete", "pull", "update", "verify"]);
  });

  it("takes no run, so one request gives one opId under every run", () => {
    const address = { codec: "planted-file", sectionId: "section-a", objectKey: OCCURRENCE, step: "create" as const, page: 1 };
    const first = keyOf(opIdOf(address));
    const second = keyOf(opIdOf({ ...address }));
    expect(first).toBe(second);
    expect(keyOf(idempotencyKeyOf({ run: RUN, opId: first, bodyDigest: BODY_DIGEST })))
      .not.toBe(keyOf(idempotencyKeyOf({ run: RUN_ALT, opId: first, bodyDigest: BODY_DIGEST })));
  });

  it("derives ik1 over run, opId and body digest, byte-equal call after call", () => {
    expect(keyOf(idempotencyKeyOf({ run: RUN, opId: OP_ID, bodyDigest: BODY_DIGEST }))).toBe(KEY);
    expect(keyOf(idempotencyKeyOf({ run: RUN_ALT, opId: OP_ID, bodyDigest: BODY_DIGEST }))).toBe(KEY_ALT);
    expect(keyOf(idempotencyKeyOf({ run: RUN, opId: OP_ID, bodyDigest: BODY_DIGEST }))).toBe(KEY);
  });

  it("refuses a malformed run, opId or body digest by name", () => {
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ run: "r".repeat(21), opId: OP_ID, bodyDigest: BODY_DIGEST }, "run"],
      [{ run: "r".repeat(65), opId: OP_ID, bodyDigest: BODY_DIGEST }, "run"],
      [{ run: `${RUN} $`, opId: OP_ID, bodyDigest: BODY_DIGEST }, "run"],
      [{ run: RUN, opId: "op1short", bodyDigest: BODY_DIGEST }, "opId"],
      [{ run: RUN, opId: OP_ID, bodyDigest: BODY_DIGEST.toUpperCase() }, "bodyDigest"],
      [{ run: RUN, opId: OP_ID, bodyDigest: BODY_DIGEST.slice(1) }, "bodyDigest"],
    ];
    for (const [input, path] of cases) {
      const result = idempotencyKeyOf(input as never);
      expect(codesOf(result)).toEqual(["codec-input-invalid"]);
      expect(refusalOf(result).diagnostics[0]!.path).toBe(path);
    }
    expect(RUN_PATTERN.test(RUN)).toBe(true);
    expect(RUN_PATTERN.test("short")).toBe(false);
  });

  it("refuses an unknown step or an unsound page", () => {
    const address = { codec: "planted-file", sectionId: "section-a", objectKey: OCCURRENCE, step: "create" as const, page: 1 };
    expect(codesOf(opIdOf({ ...address, step: "draw" as never }))).toEqual(["codec-input-invalid"]);
    expect(codesOf(opIdOf({ ...address, page: -1 }))).toEqual(["codec-input-invalid"]);
    expect(codesOf(opIdOf({ ...address, page: 1.5 }))).toEqual(["codec-input-invalid"]);
    expect(codesOf(opIdOf({ ...address, objectKey: "" }))).toEqual(["codec-input-invalid"]);
  });
});
