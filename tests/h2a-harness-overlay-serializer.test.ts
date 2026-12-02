import { createHash, createPrivateKey, createPublicKey, sign } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  recordHarnessDecisionAndSerializeOverlay,
  regenerateOverlayIfTampered,
  type DecisionNodeId,
  type EngramTxId,
} from "../src/h2a-lineage/harness-overlay-serializer.js";
import type { Sha256Digest } from "../src/metamodel-contracts.js";
const NOW = "2026-05-01T10:00:00.000Z";
const EXPIRES = "2026-06-01T10:00:00.000Z";
const HARNESS_DIGEST = "sha256:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd" as Sha256Digest;
const PRIV = createPrivateKey({
  key: Buffer.from(
    "302e020100300506032b657004220420000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f",
    "hex",
  ),
  format: "der",
  type: "pkcs8",
});
const PUB_PEM = createPublicKey(PRIV).export({ type: "spki", format: "pem" }).toString();
function jcs(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v) as string;
  if (Array.isArray(v)) return `[${v.map(jcs).join(",")}]`;
  const e = Object.entries(v as Record<string, unknown>).filter(([, x]) => x !== undefined);
  e.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${e.map(([k, x]) => `${JSON.stringify(k)}:${jcs(x)}`).join(",")}}`;
}
function signedMandate(role: string, rights: readonly string[], idSuffix: string): {
  wire: unknown;
  digest: Sha256Digest;
  mandateId: string;
} {
  const mandateId = `mandate:${idSuffix}`;
  const unsigned = {
    protocol: "sentropic.h2a",
    version: "0.1",
    id: `env:${idSuffix}`,
    type: "event",
    artifactKind: "MANDATE",
    createdAt: NOW,
    actor: { instance: "h2a:principal", role, scope: "scope:ws" },
    body: {
      kind: "MANDATE",
      id: mandateId,
      instance: "publisher:1",
      role,
      scope: "scope:ws",
      rights: [...rights],
      expiresAt: EXPIRES,
    },
  };
  const bytes = jcs(unsigned);
  const sig = sign(null, Buffer.from(bytes, "utf8"), PRIV).toString("base64");
  const wire = { ...unsigned, signatures: [{ by: "key:principal", alg: "ed25519", value: sig }] };
  const digest = `sha256:${createHash("sha256").update(bytes, "utf8").digest("hex")}` as Sha256Digest;
  return { wire, digest, mandateId };
}
function signedD18Policy(role: string, allowed: readonly string[]): string {
  const unsigned = {
    protocol: "sentropic.h2a",
    version: "0.1",
    id: "policy:d18",
    type: "event",
    artifactKind: "POLICY",
    createdAt: NOW,
    actor: { instance: "h2a:principal", role, scope: "scope:ws" },
    body: {
      kind: "POLICY",
      id: "policy:d18",
      scope: "scope:ws",
      rule: "d18-readonly-slices/v1",
      sourceAuthority: "h2a",
      adoptionMode: "ratified",
      parameters: { allowedSlices: [...allowed] },
    },
  };
  const bytes = jcs(unsigned);
  const sig = sign(null, Buffer.from(bytes, "utf8"), PRIV).toString("base64");
  return JSON.stringify({ ...unsigned, signatures: [{ by: "key:principal", alg: "ed25519", value: sig }] });
}
function baseOpts(clockIso: string = NOW): {
  clock: { now: () => string };
  trustRoot: { resolvePublicKey: (id: string) => unknown };
} {
  return {
    clock: { now: () => clockIso },
    trustRoot: {
      resolvePublicKey: (id: string) => (id === "key:principal" ? { publicKeyPem: PUB_PEM } : null),
    },
  };
}
function baseInput(over: Record<string, unknown> = {}): Record<string, unknown> {
  const m = signedMandate("PRINCIPAL", ["harness:decision:write"], "dec1");
  return {
    idempotencyKey: "0123456789abcdef",
    tenantId: "tenant-a",
    workspaceId: "workspace-a",
    repositoryId: "repo-a",
    tier: "repo",
    mandateId: m.mandateId,
    writerMandate: m.wire,
    harnessTemplateEnvelope: {
      lineage: "h2a",
      templateId: "sentropic.h2a-harness-and-skills",
      templateVersion: "1.0.0",
      templateDigestSha256: HARNESS_DIGEST,
    },
    masterHarnessRef: "sentropic",
    overlayDelta: {
      ruleKind: "forbid-paths",
      summary: "Forbid secret paths in repo overlay",
      constraint: { forbiddenPaths: ["secrets/**"] },
    },
    ...over,
  };
}
describe("4-E3 tree-09 smoke", () => {
  it("records the base harness decision", () => {
    const out = recordHarnessDecisionAndSerializeOverlay(baseInput(), baseOpts());
    expect((out as { status: string }).status).toBe("recorded-and-serialized");
  });
});
