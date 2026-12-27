import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { loadLock, verifyContractAssets } from "../../src/corpus/contract-assets.js";
import { createWireValidator, type WireFamily, type WireKind } from "../../src/corpus/wire.js";

type Body = { kind: WireKind } & Record<string, unknown>;
type Envelope = { domain: string; body: Body; bodyDigest: string };
type Vector = { envelope: Envelope; canonicalPreimage: string };
type Messages = Record<string, Vector>;
const root = resolve(import.meta.dirname, "../..");
const lock = loadLock(root);
const asset = (upstream: string) => readFileSync(resolve(root, lock.files.find((file) => file.upstream === upstream)!.vendored));
const vectors = JSON.parse(asset("fixtures/memory/wire-vectors.json").toString("utf8")) as
  Record<WireFamily, { messages: Messages }> & {
    query: { context: { prefixFence: string } };
    negatives: Record<WireFamily, Messages>;
  };

let validator: ReturnType<typeof createWireValidator>;
function validate(...args: Parameters<ReturnType<typeof createWireValidator>>) {
  validator ??= createWireValidator(asset);
  return validator(...args);
}
const hash = (domain: string, preimage: string) =>
  "sha256:" + createHash("sha256").update(domain).update("\0").update(preimage).digest("hex");
const seal = (envelope: Envelope, changes: Record<string, unknown>): Envelope => {
  const body = { ...envelope.body, ...changes };
  // Independently canonicalize the whole mutated body so a schema failure cannot pass as a digest failure.
  const keys = new Set<string>();
  JSON.stringify(body, (key, value: unknown) => { keys.add(key); return value; });
  const preimage = JSON.stringify(body, [...keys].sort());
  return { ...envelope, body, bodyDigest: hash(envelope.domain, preimage) };
};

const samples = [
  ["frame", "genesis", "bd158a7f471bb7b9755ada0eedc6a7ee84c2fd972c142c9c8e748b296fbaa0be"],
  ["query", "read", "4e35cec7534435fdb62fc0d92e14c540a553fd28f0f29791667e8e768d112c0b"],
  ["learning", "observed", "25032cc1167932049ab71f88c087f7575c585c41b6875b983493adb1dc5f7c5c"],
] as const;

it("uses the nine-file lock and refuses schema bytes altered after pinning", () => {
  expect(verifyContractAssets(root)).toHaveLength(10);
  expect(() => createWireValidator((path) => Buffer.concat([asset(path), Buffer.from("\n")]))).toThrow(/schema pin/i);
});

const invalidLearning = { earlyOutcome: /cutoff/i, repeatedRoots: /schema/i, invalidProbability: /schema/i };
const contextual = new Set(["conflictingRetryAcknowledged", "laterPrefixDisclosure"]);
for (const [family, sample, digest] of samples) {
  describe(family, () => {
    it("matches the independent request digest", () => {
      expect(validate(family, "request", vectors[family].messages[sample].envelope).envelope.bodyDigest)
        .toBe("sha256:" + digest);
    });

    for (const [name, vector] of Object.entries(vectors[family].messages)) {
      const { envelope } = vector;
      it(`replays ${name}`, () => {
        if (family === "learning" && Object.hasOwn(invalidLearning, name)) {
          expect(() => validate(family, "request", envelope)).toThrow(invalidLearning[name as keyof typeof invalidLearning]);
          expect(hash(envelope.domain, vector.canonicalPreimage)).toBe(envelope.bodyDigest);
          return;
        }
        const checked = validate(family, envelope.body.kind, envelope);
        expect(checked.envelope).toEqual(envelope);
        expect(checked.canonicalPreimage).toBe(vector.canonicalPreimage);
      });
    }

    for (const [name, vector] of Object.entries(vectors.negatives[family])) {
      if (contextual.has(name)) continue;
      it(`refuses ${name} before dispatch`, () => {
        const dispatch = vi.fn();
        expect(() => dispatch(validate(family, vector.envelope.body.kind, vector.envelope)))
          .toThrow(({ wrongEnvelope: /domain/i, wrongHash: /digest/i } as Record<string, RegExp>)[name] ?? /schema|range|address/i);
        expect(dispatch).not.toHaveBeenCalled();
        if (name !== "wrongEnvelope" && name !== "wrongHash") {
          expect(hash(vector.envelope.domain, vector.canonicalPreimage)).toBe(vector.envelope.bodyDigest);
        }
      });
    }
  });
}

it("replays the wire-valid receipts that require a journal or prefix binding to refuse", () => {
  const { frame, query } = vectors.negatives;
  const retry = validate("frame", "receipt", frame.conflictingRetryAcknowledged.envelope);
  const disclosure = validate("query", "receipt", query.laterPrefixDisclosure.envelope);
  expect(retry.canonicalPreimage).toBe(frame.conflictingRetryAcknowledged.canonicalPreimage);
  expect(disclosure.canonicalPreimage).toBe(query.laterPrefixDisclosure.canonicalPreimage);
  expect(retry.envelope.body.payloadDigest).toBe(vectors.frame.messages.conflictingRetry.envelope.bodyDigest);
  expect(retry.envelope.body.status).toBe("committed");
  expect(disclosure.envelope.body.requestDigest).toBe(vectors.query.messages.laterPrefix.envelope.bodyDigest);
  expect(BigInt(String(disclosure.envelope.body.prefixFence))).toBeGreaterThan(BigInt(vectors.query.context.prefixFence));
  expect(disclosure.envelope.body.selected).not.toEqual([]);
});

it("rejects a valid envelope routed to the wrong domain or kind", () => {
  const message = vectors.frame.messages.genesis.envelope;
  expect(() => validate("query", "request", message)).toThrow(/domain/i);
  expect(() => validate("frame", "receipt", message)).toThrow(/kind/i);
});

it("enforces closed nested shapes and rejects non-JSON wire input", () => {
  const envelope = vectors.query.messages.read.envelope;
  expect(() => validate("query", "request", seal(envelope, { limits: { ...(envelope.body.limits as object), extra: 1 } })))
    .toThrow(/schema/i);
  expect(() => validate("query", "request", { ...envelope, body: { ...envelope.body, relationBiases: undefined } })).toThrow(/JSON/i);
});

it.each(["0", "18446744073709551615"])("accepts canonical UInt64 boundary %s", (visibleThrough) => {
  expect(validate("frame", "request", seal(vectors.frame.messages.genesis.envelope, { visibleThrough }))
    .envelope.body.visibleThrough).toBe(visibleThrough);
});

it.each(["18446744073709551616", "00", "-1", "+1", "1.0", "1e0", "1\n", 1])("rejects an invalid UInt64 %j", (visibleThrough) => {
  expect(() => validate("frame", "request", seal(vectors.frame.messages.genesis.envelope, { visibleThrough }))).toThrow(/schema/i);
});

it.each(["-9223372036854775808", "9223372036854775807"])("accepts canonical Int64 boundary %s", (validTimeMs) => {
  expect(validate("query", "request", seal(vectors.query.messages.read.envelope, { validTimeMs }))
    .envelope.body.validTimeMs).toBe(validTimeMs);
});

it.each(["-9223372036854775809", "9223372036854775808", "-0"])("rejects an invalid Int64 %s", (validTimeMs) => {
  expect(() => validate("query", "request", seal(vectors.query.messages.read.envelope, { validTimeMs }))).toThrow(/schema/i);
});

it("rejects noncanonical base64url pad bits", () => {
  const envelope = vectors.query.messages.read.envelope;
  const address = String(envelope.body.addressF32Le);
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  const noncanonical = address.slice(0, -1) + alphabet[alphabet.indexOf(address.at(-1)!) + 1];
  expect(Buffer.from(noncanonical, "base64url")).toEqual(Buffer.from(address, "base64url"));
  expect(() => validate("query", "request", seal(envelope, { addressF32Le: noncanonical }))).toThrow(/address/i);
});
