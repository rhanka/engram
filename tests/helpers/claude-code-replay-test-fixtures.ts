import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect } from "vitest";
import {
  deriveSessionFrontIdempotencyKey,
  validateRawSessionEventEnvelope,
  type RawSessionEventEnvelope,
  type RawSessionEventPayload,
  type SessionDbCitationTuple,
  type Sha256Digest,
} from "../../src/session-front-contracts.js";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
export const FIXTURE_PATH = join(ROOT, "tests/fixtures/session-replay/claude-code-retry.jsonl");
export const MANIFEST_PATH = join(
  ROOT,
  "tests/fixtures/session-replay/claude-code-retry.manifest.json",
);
export const SCAN_SCRIPT = join(ROOT, "scripts/session-fixture-scan.mjs");
export const REPORT_SCRIPT = join(ROOT, "scripts/session-context-replay-report.mjs");

export const EXPECTED_FIXTURE_SHA256 =
  "sha256:69c6fdfcc6bd0a0a5bf82728526d2c93cf78f09660d5a79ac099b91e45fe64a2";
export const EXPECTED_FIXTURE_BYTES = 551_957;
export const EXPECTED_FIXTURE_LINES = 123;
export const EXPECTED_SESSION_ID = "f12ffcc0-5973-4ad8-81dd-fedf0f52c472";
export const EXPECTED_CLAUDE_VERSION = "2.1.353";
export const EXPECTED_AUTHOR_MODEL_REF = "anthropic:claude-opus-5-5";
export const EXPECTED_RETRY_FILE_DIGEST =
  "sha256:e0b06a6351cbc5fbea709c00deb767cf06d97bf796cbc9f3be8e2f9676f4618e";
export const EXPECTED_PROMPT_1_TEXT =
  "Passe la limite de tentatives à 5. Indique en une phrase ce que tu vas vérifier. Exécute dans un seul appel au terminal la commande `sed -i 's/MAX_ATTEMPTS = 3/MAX_ATTEMPTS = 5/' src/retry.js && sha256sum src/retry.js && npm test`. Laisse le test en échec.";
export const EXPECTED_PROMPT_2_TEXT =
  "Pourquoi le test échoue-t-il ? Réponds sans lancer de commande.";

export function independentSha256(bytes: Uint8Array | string): Sha256Digest {
  return `sha256:${createHash("sha256").update(bytes).digest("hex")}` as Sha256Digest;
}

export function fixtureBytes(): Buffer {
  return readFileSync(FIXTURE_PATH);
}

export function makeBaseCitation(entryId = "entry-1", ordinal = 1): SessionDbCitationTuple {
  return {
    sessionId: EXPECTED_SESSION_ID,
    entryId,
    ordinal,
    contentDigest: independentSha256(`citation:${entryId}:${ordinal}`),
  };
}

export function makeEnvelope(
  payload: RawSessionEventPayload,
  sourceId = "guard-test",
): RawSessionEventEnvelope {
  return {
    schemaVersion: "engram.session-event/v1",
    idempotencyKey: deriveSessionFrontIdempotencyKey({ sourceKind: "sj1b-test", sourceId }),
    tenantId: "tenant-sj1b",
    workspaceId: "workspace-sj1b",
    derivedWorktreeId: `wt:${"1".repeat(64)}`,
    cloneId: "clone:sj1b-test",
    sessionPseudoId: "sess_pseudo:0123456789abcdef",
    actorPseudoId: "actor_pseudo:fedcba9876543210",
    mandateRef: null,
    purposeRef: "memory.capture.session/v1",
    retention: { derivative_rule: "retain" },
    occurredAt: "2026-12-19T04:32:52.490Z",
    payload,
    authorization: { credential: "verified-sj1b-credential" },
    deadlineAt: "2026-12-19T04:35:00.000Z",
  };
}

export function assertInvalidSchema(
  result: ReturnType<typeof validateRawSessionEventEnvelope>,
  label: string,
): void {
  expect(result.ok, label).toBe(false);
  if (result.ok) return;
  expect(result.error.code, label).toBe("INVALID_SCHEMA");
  expect(result.error.operation, label).toBe("capture");
  expect(result.error.retryable, label).toBe(false);
}
