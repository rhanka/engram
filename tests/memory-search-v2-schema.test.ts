import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  ENGRAM_MEMORY_PROVIDER_MANIFEST,
} from "../src/mcp/memory/gates.js";
import {
  fromSessionContextWire,
  toSessionContextWire,
  type SessionContextAmendmentV1,
} from "../src/session-front-contracts.js";
import {
  MEMORY_MCP_TOOL_SCHEMA_PROFILE_ID_V2,
  MEMORY_MCP_WIRE_PROFILE_ID_V2,
} from "../src/mcp/memory/contracts.js";
import {
  MEMORY_MCP_TOOL_SCHEMA_PROFILE_ID_V1,
  MEMORY_MCP_WIRE_PROFILE_ID_V1,
  SESSION_CONTEXT_AMENDMENT_WIRE_V2_SCHEMA,
  SESSION_CONTEXT_QUERY_WIRE_V2_SCHEMA,
  SESSION_CONTEXT_VERDICT_WIRE_V2_SCHEMA,
  SESSION_HISTORY_MATCH_WIRE_V2_SCHEMA,
  ENGRAM_MEMORY_SEARCH_INPUT_V2_SCHEMA,
  ENGRAM_MEMORY_SEARCH_OUTPUT_V2_SCHEMA,
  SEARCH_RESULT_PAYLOAD_V2_SCHEMA,
  validateMemoryToolSchemaDialectV1 as admitV1,
  validateMemoryToolSchemaDialectV2 as admitV2,
} from "../src/mcp/memory/schemas.js";
import {
  MEMORY_TOOLS_PROFILE_ID_V2 as PLATFORM_TOOLS_PROFILE_ID_V2,
  MEMORY_WIRE_PROFILE_ID_V2 as PLATFORM_WIRE_PROFILE_ID_V2,
} from "@sentropic/mcp-platform/memory";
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

  it("t5: the codec round-trips journal form and wire form and refuses an unknown key", () => {
    const vectorPath = new URL(
      "./fixtures/session-context/wire-codec.vector.json",
      import.meta.url,
    );
    const vector = JSON.parse(readFileSync(vectorPath, "utf8")) as {
      readonly format: string;
      readonly keep: { readonly journal: unknown; readonly wire: unknown };
      readonly drop: { readonly journal: unknown; readonly wire: unknown };
    };
    expect(vector.format).toBe("sentropic.engram.session-context-wire-codec/v1");
    const keepJournal: SessionContextAmendmentV1 = {
      op: "keep",
      by: "agent",
      sourceEventRecordIds: ["ev_0001"],
      basedOnVersion: 3,
      match: { kind: "text", text: "retry policy and backoff" },
    };
    const keepWire = {
      op: "keep",
      by: "agent",
      source_event_record_ids: ["ev_0001"],
      based_on_version: 3,
      match: { kind: "text", text: "retry policy and backoff" },
    };
    const dropJournal: SessionContextAmendmentV1 = {
      op: "drop",
      by: "agent",
      sourceEventRecordIds: ["ev_0007"],
      basedOnVersion: 3,
      selectorId: "scs_172c8a1237828e7eeb5c77b8f83adcaf28478d669d1f24dca91b33d7f04228d0",
    };
    const dropWire = {
      op: "drop",
      by: "agent",
      source_event_record_ids: ["ev_0007"],
      based_on_version: 3,
      selector_id: "scs_172c8a1237828e7eeb5c77b8f83adcaf28478d669d1f24dca91b33d7f04228d0",
    };
    expect(vector.keep.journal).toEqual(keepJournal);
    expect(vector.keep.wire).toEqual(keepWire);
    expect(vector.drop.journal).toEqual(dropJournal);
    expect(vector.drop.wire).toEqual(dropWire);
    const storedMatch = '{"kind":"text","text":"old decision to drop"}';
    const storedDigest = createHash("sha256").update(storedMatch, "utf8").digest("hex");
    expect(storedDigest).toBe(
      "172c8a1237828e7eeb5c77b8f83adcaf28478d669d1f24dca91b33d7f04228d0",
    );
    expect(toSessionContextWire(keepJournal)).toEqual(keepWire);
    expect(fromSessionContextWire(keepWire)).toEqual(keepJournal);
    expect(toSessionContextWire(dropJournal)).toEqual(dropWire);
    expect(fromSessionContextWire(dropWire)).toEqual(dropJournal);
    expect(() => toSessionContextWire({ ...keepJournal, hacker: 1 })).toThrow(
      "value.hacker is an unknown session-context key",
    );
    expect(() => fromSessionContextWire({ ...keepWire, hacker: 1 })).toThrow(
      "wire.hacker is an unknown session-context key",
    );
    const keepBefore = JSON.stringify(keepJournal);
    toSessionContextWire(keepJournal);
    expect(JSON.stringify(keepJournal)).toBe(keepBefore);
  });

  it("t2: every v2 schema passes the tool-schema dialect", () => {
    const v2Schemas = [
      ENGRAM_MEMORY_SEARCH_INPUT_V2_SCHEMA,
      SEARCH_RESULT_PAYLOAD_V2_SCHEMA,
      ENGRAM_MEMORY_SEARCH_OUTPUT_V2_SCHEMA,
      SESSION_HISTORY_MATCH_WIRE_V2_SCHEMA,
      SESSION_CONTEXT_QUERY_WIRE_V2_SCHEMA,
      SESSION_CONTEXT_VERDICT_WIRE_V2_SCHEMA,
      SESSION_CONTEXT_AMENDMENT_WIRE_V2_SCHEMA,
    ];
    for (const schema of v2Schemas) {
      expect(admitV1(schema).ok).toBe(true);
      expect(
        admitV2(schema, {
          wireProfileId: MEMORY_MCP_WIRE_PROFILE_ID_V2,
          schemaProfileId: MEMORY_MCP_TOOL_SCHEMA_PROFILE_ID_V2,
        }).ok,
      ).toBe(true);
    }
  });

  it("t6: the v2 wire and tool-schema profile ids equal the platform's, admitted for v2 only", () => {
    expect(MEMORY_MCP_WIRE_PROFILE_ID_V2).toBe("sentropic.engram.memory-wire/v2");
    expect(MEMORY_MCP_TOOL_SCHEMA_PROFILE_ID_V2).toBe(
      "sentropic.engram.memory-tools/2020-12-v2",
    );
    expect(MEMORY_MCP_WIRE_PROFILE_ID_V2).toBe(PLATFORM_WIRE_PROFILE_ID_V2);
    expect(MEMORY_MCP_TOOL_SCHEMA_PROFILE_ID_V2).toBe(PLATFORM_TOOLS_PROFILE_ID_V2);
    expect(
      admitV2(ENGRAM_MEMORY_SEARCH_INPUT_V2_SCHEMA, {
        wireProfileId: MEMORY_MCP_WIRE_PROFILE_ID_V1,
        schemaProfileId: MEMORY_MCP_TOOL_SCHEMA_PROFILE_ID_V1,
      }).ok,
    ).toBe(false);
    expect(
      admitV1(ENGRAM_MEMORY_SEARCH_INPUT_V2_SCHEMA, {
        wireProfileId: MEMORY_MCP_WIRE_PROFILE_ID_V2,
        schemaProfileId: MEMORY_MCP_TOOL_SCHEMA_PROFILE_ID_V2,
      }).ok,
    ).toBe(false);
    expect(
      admitV1(ENGRAM_MEMORY_SEARCH_INPUT_V2_SCHEMA, {
        wireProfileId: MEMORY_MCP_WIRE_PROFILE_ID_V1,
        schemaProfileId: MEMORY_MCP_TOOL_SCHEMA_PROFILE_ID_V1,
      }).ok,
    ).toBe(true);
  });
});
