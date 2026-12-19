import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { buildAbsenceUnit, type AbsenceRegistration } from "../src/eval/judge-absence.js";
import { readUnresolvedRegistry, writeUnresolvedRegistry } from "../src/eval/unresolved-registry.js";
import { LinkedRefusal } from "../src/retrieval/linked/refusal.js";

const TOKEN = "ABSENT_CONFIRMED_SHAPE", CARD = "a".repeat(64), SOURCE = "b".repeat(64), OTHER = "c".repeat(64);
const registration = { cardDigest: CARD, sourceSha256s: new Set([SOURCE, OTHER]), fieldPaths: new Set(["sample"]) };
const scope: AbsenceRegistration = {
  source: "α🌱\nchecked",
  sourceSha256: "e55306065c5904b03babd509e8c5f38235fa0b15dab30dba2926f3a1bb031968",
  cardDigest: CARD,
  registeredCardDigests: new Set([CARD]),
  absenceTokens: new Set([TOKEN, "ABSENT_NO_EVIDENCE", "REGISTERED_OTHER"]),
  verifiedRegion: { start: 4, end: 11, text: "checked" },
};
const row = {
  schema: "engram.eval.deterministic-unresolved/v1", kind: "class", unitId: "u1", cardDigest: CARD,
  sourceSha256: SOURCE, code: "UNBOUND_NO_NUCLEUS", endpointIds: ["e1"], loci: [],
};
const pair = {
  ...row, kind: "event-pair", unitId: "u2", code: "ENDPOINT_UNRESOLVED", endpointIds: ["e0", "e1"], relatedClassUnitIds: ["u1"],
};
const bytes = '{"cardDigest":"' + CARD + '","code":"UNBOUND_NO_NUCLEUS","endpointIds":["e1"],"kind":"class","loci":[],' +
  '"schema":"engram.eval.deterministic-unresolved/v1","sourceSha256":"' + SOURCE + '","unitId":"u1"}\n';
let directory: string;
let path: string;
beforeEach(() => {
  directory = mkdtempSync(join(process.cwd(), ".tmp", "L17-test-"));
  path = join(directory, "deterministic-unresolved.jsonl");
});
afterEach(() => rmSync(directory, { recursive: true, force: true }));

function refusal(result: unknown, reason = "INVALID_DETERMINISTIC_UNRESOLVED"): void {
  expect(result).toBeInstanceOf(LinkedRefusal);
  expect(result).toMatchObject({ ok: false, code: "invalid_input", reason });
}

it("absence_judged_only_for_confirmed_shape_token", () => {
  expect(buildAbsenceUnit("ABSENT_NO_EVIDENCE", "whole-source", scope)).toEqual({ ok: true, unit: null });
  expect(buildAbsenceUnit("REGISTERED_OTHER", "whole-source", scope)).toEqual({ ok: true, unit: null });
  const early = buildAbsenceUnit("ABSENT_NO_EVIDENCE", "excerpt", { ...scope, sourceSha256: OTHER, cardDigest: OTHER, verifiedRegion: undefined });
  expect(early).toEqual({ ok: true, unit: null });
  expect(Object.isFrozen(early)).toBe(true);
  for (const [tok, reg] of [["n/a", scope], [" ", { ...scope, absenceTokens: new Set([" "]) }],
    ["ABSENT_\ud800", { ...scope, absenceTokens: new Set(["ABSENT_\ud800"]) }], [TOKEN, { ...scope, absenceTokens: new Set<string>() }]] as const) {
    refusal(buildAbsenceUnit(tok, "whole-source", reg), "INVALID_JUDGE_EXT_UNIT");
  }
});

it("absence_payload_carries_full_checked_region", () => {
  const whole = buildAbsenceUnit(TOKEN, "whole-source", scope);
  expect(whole).toEqual({
    ok: true, payload: { kind: "absence", token: TOKEN, scope: "whole-source", checkedRegion: { start: 0, end: 11, text: "α🌱\nchecked" } },
    unit: { kind: "absence", token: TOKEN, scope: "whole-source", cardDigest: CARD, sourceSha256: scope.sourceSha256,
      regionDigest: "48a8578120cb4c5f3772937ffccfa970197a51c52ea2bc6a189cc98cff13578b" },
  });
  const verified = buildAbsenceUnit(TOKEN, "verified-region", scope);
  expect(verified).toEqual({
    ok: true, payload: { kind: "absence", token: TOKEN, scope: "verified-region", checkedRegion: { start: 4, end: 11, text: "checked" } },
    unit: { kind: "absence", token: TOKEN, scope: "verified-region", cardDigest: CARD, sourceSha256: scope.sourceSha256,
      regionDigest: "7708395fcee4c959fb8848f3e5ba405d86c2d1a9e64399e1847b34df28696fac" },
  });
  for (const res of [whole, verified]) {
    if (!res.ok || res.unit === null) throw new Error("expected judged absence unit");
    expect([res, res.payload, res.payload.checkedRegion, res.unit].every(Object.isFrozen)).toBe(true);
  }
});

it("absence_refuses_invalid_scope_and_registration", () => {
  refusal(buildAbsenceUnit(TOKEN, "excerpt", scope), "INVALID_JUDGE_EXT_UNIT");
  refusal(buildAbsenceUnit(TOKEN, "verified-region", { ...scope, verifiedRegion: undefined }), "INVALID_JUDGE_EXT_UNIT");
  const forged = { ...scope, verifiedRegion: { start: 4, end: 11, text: "forgery" } };
  refusal(buildAbsenceUnit(TOKEN, "verified-region", forged), "JUDGE_EXT_REGISTERED_INPUT_MISMATCH");
  for (const change of [{ sourceSha256: OTHER }, { cardDigest: OTHER }]) {
    refusal(buildAbsenceUnit(TOKEN, "whole-source", { ...scope, ...change }), "JUDGE_EXT_REGISTERED_INPUT_MISMATCH");
  }
  const invalidUnicode = {
    ...scope, source: "\ud800checked", sourceSha256: "0a2647275faede77e96f3eeb8fe1d7005eca925c056f56ac3347f4d382f17d02",
    verifiedRegion: { start: 1, end: 8, text: "checked" },
  };
  for (const bad of [invalidUnicode, { ...scope, verifiedRegion: { start: 2, end: 11, text: scope.source.slice(2, 11) } },
    { ...scope, verifiedRegion: { start: 4, end: 11, text: "\ud800hecked" } }, { ...scope, sourceSha256: "\ud800" }, { ...scope, cardDigest: "\udc00" }]) {
    refusal(buildAbsenceUnit(TOKEN, "verified-region", bad), "INVALID_JUDGE_EXT_UNIT");
  }
});

it("registry_round_trip_canonical_and_closed_codes", () => {
  const result = {
    ok: true, rows: [row],
    deterministicUnresolvedDigest: "d2da581458c20a3a3d2658c5b36e7903970d892de37509db718e239c21831ed2",
    deterministicUnresolvedSha256: "5327d0789551f76cfbc231b1ada47814d87f0ede3ccef74d6d8841a65cf3f082",
  };
  expect(writeUnresolvedRegistry(directory, [row], registration)).toEqual(result);
  expect(readFileSync(path, "utf8")).toBe(bytes);
  expect(statSync(path).mode & 0o777).toBe(0o600);
  expect(readUnresolvedRegistry(directory, registration)).toEqual(result);
  refusal(writeUnresolvedRegistry(directory, [], registration));
  expect(readFileSync(path, "utf8")).toBe(bytes);
  writeFileSync(path, bytes.replace("UNBOUND_NO_NUCLEUS", "OTHER"));
  refusal(readUnresolvedRegistry(directory, registration));
});

it("registry_entries_stamp_source_and_card_digest", () => {
  refusal(writeUnresolvedRegistry(directory, [{ ...row, sourceSha256: "d".repeat(64) }], registration));
  refusal(writeUnresolvedRegistry(directory, [{ ...row, cardDigest: OTHER }], registration));
  refusal(writeUnresolvedRegistry(directory, [], { ...registration, cardDigest: "" }));
  expect(writeUnresolvedRegistry(directory, [pair, row], registration)).toMatchObject({ ok: true, rows: [row, pair] });
  expect(readFileSync(path, "utf8").startsWith(bytes)).toBe(true);
  expect(readUnresolvedRegistry(directory, registration)).toMatchObject({ ok: true, rows: [row, pair] });
});

it("registry_empty_is_zero_bytes_and_hashes_distinguish_bytes_from_rows", () => {
  const result = {
    ok: true, rows: [],
    deterministicUnresolvedDigest: "4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945",
    deterministicUnresolvedSha256: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
  };
  expect(writeUnresolvedRegistry(directory, [], registration)).toEqual(result);
  expect(statSync(path).size).toBe(0);
  expect(readUnresolvedRegistry(directory, registration)).toEqual(result);
});

it("registry_refuses_invalid_rows_and_dependencies_before_publication", () => {
  const field = { ...row, kind: "field-value", code: "AMBIGUOUS_SERIALIZATION", endpointIds: ["e0", "e1"], fieldPath: "foreign" };
  class RegistryRows extends Array {}
  const accessor = Object.defineProperty({ ...row }, "kind", { get: () => "class" });
  const missingRelated = { ...row, unitId: "u0", endpointIds: ["e0"] };
  const otherPair = { ...row, kind: "event-pair", unitId: "u2", code: "AMBIGUOUS_MULTI_TX", endpointIds: ["e0", "e1"] };
  const invalid = [[row, row], [pair], [pair, { ...row, sourceSha256: OTHER }], [pair, { ...row, endpointIds: ["e2"] }],
    [pair, row, missingRelated], [otherPair, row], [field], RegistryRows.of(row), [{ ...row, endpointIds: RegistryRows.of("e1") }], [accessor]];
  for (const entries of invalid) {
    refusal(writeUnresolvedRegistry(directory, entries, registration));
  }
  expect(writeUnresolvedRegistry(directory, [{ ...field, fieldPath: "sample" }, otherPair], registration))
    .toMatchObject({ ok: true, rows: [{ ...field, fieldPath: "sample" }, otherPair] });
});

it("registry_refuses_invalid_bytes_and_missing_file", () => {
  refusal(readUnresolvedRegistry(directory, registration));
  for (const malformed of [bytes.trimEnd(), bytes + "\n", " " + bytes, "\uFEFF" + bytes, bytes + bytes,
    bytes.replace('{"cardDigest"', '{"kind":"class","cardDigest"'), bytes.replace("e1", "\ufffd"),
    bytes.replace("u1", "u2") + bytes]) {
    const raw = malformed.includes("\ufffd") ? Buffer.from(malformed).map(b => b === 0xef ? 0xff : b) : malformed;
    writeFileSync(path, raw);
    refusal(readUnresolvedRegistry(directory, registration));
  }
});
