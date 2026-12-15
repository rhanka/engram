import { expect, it } from "vitest";
import { sha256Hex } from "../../src/ontology-guardian/canonical.js";
import { XML, descriptor, descriptorText as text, outcome } from "./xml-fixture.js";
it("keeps a throwing hash callback in a closed refusal", () => {
  const revoked = (): string => { throw new Error("digest unavailable"); };
  expect(outcome(XML, { descriptor, descriptorBytes: text, sha256Hex: revoked })).toBe("internal-error");
});
it("rf_ keeps a revoked-proxy throw from the hash callback a closed refusal", () => {
  const { proxy, revoke } = Proxy.revocable<Record<string, never>>({}, {});
  revoke();
  const revoked = (): string => { throw proxy; };
  expect(outcome(XML, { descriptor, descriptorBytes: text, sha256Hex: revoked })).toBe("internal-error");
});
it("rf_ snapshots descriptorBytes once, so a getter cannot swap bytes after hashing", () => {
  const altered = { ...descriptor, name: "bpmn-evil" };
  let reads = 0;
  const options = { descriptor: altered, sha256Hex, get descriptorBytes() { reads += 1; return reads === 1 ? text : JSON.stringify(altered); } };
  expect(outcome(XML, options)).toBe("descriptor-mismatch");
  expect(reads).toBe(1);
});
it("refuses a descriptor that is not its pinned bytes", () => {
  const altered = { ...descriptor, types: descriptor.types.filter((type) => type.name !== "Task") };
  expect(outcome(XML, { descriptor: altered, descriptorBytes: text, sha256Hex })).toBe("descriptor-mismatch");
  expect(outcome(XML, { descriptor: { ...descriptor, name: "bpmn-evil" }, descriptorBytes: text, sha256Hex })).toBe("descriptor-mismatch");
  expect(outcome(XML, { descriptor, descriptorBytes: text, sha256Hex })).toBe("ok");
});
