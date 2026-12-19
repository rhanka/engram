import { afterEach, test, vi } from "vitest";
import { buildEquivFieldValueUnits, deterministicFieldCheck } from "../src/eval/judge-equiv-field.js";
import * as hashing from "../src/ontology-guardian/canonical.js";
import * as identity from "../src/eval/judge-ext-identity.js";
import * as key from "../src/eval/judge-ext-key.js";
import { expectRefusal, fieldBinding, fieldInput, fieldPair } from "./eval-judge-equiv-field-fixture.js";

vi.mock("../src/ontology-guardian/canonical.js", { spy: true });
vi.mock("../src/eval/judge-ext-identity.js", { spy: true });
vi.mock("../src/eval/judge-ext-key.js", { spy: true });
afterEach(() => vi.restoreAllMocks());

const throws = () => { throw new Error("injected runtime failure"); };
const integrity = { code: "integrity_failure" };
const DIGEST = "INVALID_JUDGE_EXT_DIGEST";

test("turns exceptions in source hashing, digest construction and key derivation into integrity refusals", () => {
  const sourceHash = vi.mocked(hashing.sha256Hex).mockImplementationOnce(throws);
  expectRefusal(buildEquivFieldValueUnits(fieldInput()), DIGEST, integrity);
  sourceHash.mockClear();
  vi.mocked(hashing.digestOfPreimage).mockImplementationOnce(throws);
  expectRefusal(buildEquivFieldValueUnits(fieldInput()), DIGEST, integrity);
  vi.mocked(key.extJudgeKey).mockImplementationOnce(throws);
  expectRefusal(buildEquivFieldValueUnits(fieldInput()), DIGEST, integrity);
});

test("turns canonical ordering and deterministic comparison exceptions into integrity refusals", () => {
  const canonical = vi.mocked(hashing.canonicalBytes);
  canonical.mockImplementationOnce(() => "[]").mockImplementationOnce(throws);
  expectRefusal(buildEquivFieldValueUnits(fieldInput()), DIGEST, integrity);
  canonical.mockImplementationOnce(throws);
  const { pred } = fieldPair();
  expectRefusal(deterministicFieldCheck("buyer", pred, pred, fieldBinding()), DIGEST, integrity);
});

test("turns an unexpected identity runtime failure into a closed schema refusal", () => {
  vi.mocked(identity.parseExtJudgeIdentity).mockImplementationOnce(throws);
  expectRefusal(buildEquivFieldValueUnits(fieldInput()), "INVALID_JUDGE_EXT_SCHEMA");
});
