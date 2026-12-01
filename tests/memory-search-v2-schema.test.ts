import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  ENGRAM_MEMORY_PROVIDER_MANIFEST,
} from "../src/mcp/memory/gates.js";
import { MEMORY_FROZEN_PROFILE_BINDINGS_V1 } from "../src/mcp-memory/profiles.js";
import {
  validateSearchInputV1,
  validateSearchOutputV1,
} from "../src/mcp/memory/schemas.js";

const V1_MANIFEST_SHA256 =
  "a0c484fecac059254a33f92c966070d85f690a4835e97cac814510c6124d542b";
const V1_WIRE_PROFILE_SHA256 =
  "19cd5fd28c4412c11e9a52061c0584549b3abc4dc136fccf92e6c16ddfc7c974";
const V1_TOOL_SCHEMA_PROFILE_SHA256 =
  "5ea308592fae260753230a48329e0300968edc642305288aedc7caa02c3a3ad0";
const V1_PARAMETER_PROFILE_SHA256 =
  "c9edd6402957c92f96c7461f30f29b64801c6f17c224c4258984e6ee3beaca47";
const DIGEST = `sha256:${"a".repeat(64)}`;

describe("tests/memory-search-v2-schema.test.ts", () => {
  it("t1: with v2 off the v1 manifest and schema digests are byte-identical,"
    + " and session_context is INVALID_SCHEMA", () => {
    expect(ENGRAM_MEMORY_PROVIDER_MANIFEST.tools).toHaveLength(6);
    const manifestBytes =
      `${JSON.stringify(ENGRAM_MEMORY_PROVIDER_MANIFEST, null, 2)}\n`;
    const manifestDigest = createHash("sha256").update(manifestBytes, "utf8").digest("hex");
    expect(manifestDigest).toBe(V1_MANIFEST_SHA256);
    expect(MEMORY_FROZEN_PROFILE_BINDINGS_V1.wireProfileId).toBe(
      "sentropic.engram.memory-wire/v1",
    );
    expect(MEMORY_FROZEN_PROFILE_BINDINGS_V1.wireProfileSha256).toBe(
      V1_WIRE_PROFILE_SHA256,
    );
    expect(MEMORY_FROZEN_PROFILE_BINDINGS_V1.toolSchemaProfileId).toBe(
      "sentropic.engram.memory-tools/2020-12-v1",
    );
    expect(MEMORY_FROZEN_PROFILE_BINDINGS_V1.toolSchemaProfileSha256).toBe(
      V1_TOOL_SCHEMA_PROFILE_SHA256,
    );
    expect(MEMORY_FROZEN_PROFILE_BINDINGS_V1.parameterProfileSha256).toBe(
      V1_PARAMETER_PROFILE_SHA256,
    );
    const withSessionContext = {
      query: "retry policy and backoff",
      purpose_ref: "memory.recall.contextual/v1",
      session_context: "history",
    };
    const inputRes = validateSearchInputV1(withSessionContext);
    expect(inputRes.ok).toBe(false);
    if (!inputRes.ok) {
      expect(inputRes.code).toBe("INVALID_SCHEMA");
      expect(inputRes.field).toBe("session_context");
    }
    const pageWithWireMember = {
      records: [],
      rank_receipt: {},
      response_digest: DIGEST,
      history_matches: [],
    };
    const outputRes = validateSearchOutputV1(pageWithWireMember);
    expect(outputRes.ok).toBe(false);
    if (!outputRes.ok) {
      expect(outputRes.code).toBe("INVALID_SCHEMA");
      expect(outputRes.field).toBe("output.value.history_matches");
    }
  });
});
