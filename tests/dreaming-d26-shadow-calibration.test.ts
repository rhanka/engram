import { describe, expect, it } from "vitest";
import { verifyShadowVerifierPairingV1 } from "../engram-memory/dreaming-shadow.js";

function freeze<T>(v: T): T {
  return Object.freeze(v) as T;
}

describe("d26 shadow pairing", () => {
  it("a verifier of the drafter family is refused", () => {
    const res = verifyShadowVerifierPairingV1(freeze({ drafter_model_family:
      "anthropic", verifier_model_family: "anthropic", available_families:
      ["anthropic", "google"] }));
    expect(res.ok).toBe(false);
    if (res.ok === false) {
      expect(res.refusal.code).toBe("DREAMING_INVALID_SCHEMA");
      expect(res.refusal.path).toBe("pairing.verifier_model_family");
    }
  });
});
