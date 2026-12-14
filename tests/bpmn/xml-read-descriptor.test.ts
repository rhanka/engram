import { expect, it } from "vitest";
import { sha256Hex } from "../../src/ontology-guardian/canonical.js";
import { XML, descriptor, descriptorText as text, outcome } from "./xml-fixture.js";
it("keeps a throwing hash callback in a closed refusal", () => {
  const revoked = (): string => { throw new Error("digest unavailable"); };
  expect(outcome(XML, { descriptor, descriptorBytes: text, sha256Hex: revoked })).toBe("internal-error");
});
it("refuses a descriptor that is not its pinned bytes", () => {
  const altered = { ...descriptor, types: descriptor.types.filter((type) => type.name !== "Task") };
  expect(outcome(XML, { descriptor: altered, descriptorBytes: text, sha256Hex })).toBe("descriptor-mismatch");
  expect(outcome(XML, { descriptor: { ...descriptor, name: "bpmn-evil" }, descriptorBytes: text, sha256Hex })).toBe("descriptor-mismatch");
  expect(outcome(XML, { descriptor, descriptorBytes: text, sha256Hex })).toBe("ok");
});
