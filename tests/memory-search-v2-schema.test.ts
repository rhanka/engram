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
  type SearchInputV2,
} from "../src/mcp/memory/contracts.js";
import {
  createEngramMemoryProviderV1,
  McpMemoryPreflightError,
  type McpMemoryProviderOptions,
} from "../src/mcp-memory/index.js";
import {
  validateMemoryHostProfileBindingsV1,
  type MemoryHostProfileBindingsV1,
} from "../src/mcp/memory/receipts.js";
import { validBindings } from "./fixtures/memory-mcp-sol-rules.js";
import type { SessionHistoryMatchV1 } from "../src/session-front-contracts.js";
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
  validateSearchInputV2,
  validateSearchOutputV2,
  validateSessionContextAmendmentWireV1,
  validateSessionContextQueryWireV1,
  validateSessionContextVerdictWireV1,
  validateSessionHistoryMatchWireV1,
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
const SCS_A = `scs_${"a".repeat(64)}`;
const SCS_B = `scs_${"b".repeat(64)}`;
const SCS_C = `scs_${"c".repeat(64)}`;

function makeMinimalQuery() {
  return {
    schema_version: "engram.session-context-query/v1",
    query_id: "query_sj5a_min",
    version: 1,
    digest: DIGEST,
    tenant_id: "tenant-sj5a",
    workspace_id: "workspace-sj5a",
    derived_worktree_id: `wt:${"d".repeat(64)}`,
    track_scope: [],
    ontologies: [],
    pinned_event_record_ids: [],
    selectors: [],
  };
}

function makeFullQuery() {
  return {
    schema_version: "engram.session-context-query/v1",
    query_id: "query_sj5a_full",
    version: 1,
    digest: DIGEST,
    tenant_id: "tenant-sj5a",
    workspace_id: "workspace-sj5a",
    derived_worktree_id: `wt:${"d".repeat(64)}`,
    role_ref: "role:sj5a",
    mandate_digest: DIGEST,
    objective_loop_id: "loop:sj5a",
    track_scope: [
      {
        repo_key: "repo-sj5a",
        workspace: "workspace-sj5a",
        aggregate_id: "agg-sj5a",
        role: "role-sj5a",
        aggregate_kind: "kind-sj5a",
        baseline_commit: "commit-sj5a",
        decision_gate_id: "gate-sj5a",
        decision_gate_digest: DIGEST,
      },
    ],
    ontologies: [
      {
        lineage: "lineage-sj5a",
        template_id: "template-sj5a",
        template_version: "3",
        template_digest_sha256: DIGEST,
      },
    ],
    pinned_event_record_ids: ["ev_0001", "ev_0002"],
    selectors: [
      {
        selector_id: SCS_A,
        match: { kind: "text", text: "retry policy and backoff" },
        by: "agent",
        source_event_record_ids: [],
      },
      {
        selector_id: SCS_B,
        match: { kind: "ref", ref: "memory:recall runbook" },
        by: "agent",
        source_event_record_ids: ["ev_0001"],
      },
      {
        selector_id: SCS_C,
        match: { kind: "withheld", text_digest: DIGEST },
        by: "shadow",
        author_model_ref: "provider:model",
        source_event_record_ids: ["ev_0001"],
      },
    ],
  };
}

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

  it("t2: every property name of the page is snake_case at every depth, and any null fails", () => {
    const rankReceipt = {
      request_digest: DIGEST,
      authorization_receipt_digest: DIGEST,
      profile: "offline_lexical_v1",
      profile_version: "profile:sj5a",
      profile_config_digest: DIGEST,
      valid_as_of: 1,
      system_as_of: "0",
      snapshot_id: "snapshot:sj5a",
      snapshot_digest: DIGEST,
      candidate_count: 0,
      candidate_ids_digest: DIGEST,
      scoring_formula_ref: "scoring:sj5a",
      ordered_ids_digest: DIGEST,
      revalidation_receipt_digest: DIGEST,
      projection_receipt_digests: [],
      issued_at: "2026-11-29T12:00:00.000Z",
      receipt_digest: DIGEST,
    };
    const noRoleQuery = {
      schema_version: "engram.session-context-query/v1",
      query_id: "query_sj5a_0001",
      version: 1,
      digest: DIGEST,
      tenant_id: "tenant-sj5a",
      workspace_id: "workspace-sj5a",
      derived_worktree_id: `wt:${"a".repeat(64)}`,
      track_scope: [],
      ontologies: [],
      pinned_event_record_ids: [],
      selectors: [],
    };
    const textMatch = {
      event_record_id: "ev_0001",
      digest: DIGEST,
      locator: "session-db:0001",
      line_start: 12,
      line_end: 15,
      disclosure: "text",
      text: "retry policy and backoff",
    };
    const keepWire = {
      op: "keep",
      by: "agent",
      source_event_record_ids: ["ev_0001"],
      based_on_version: 3,
      match: { kind: "text", text: "retry policy and backoff" },
    };
    const acceptedVerdict = {
      selector_id: "scs_172c8a1237828e7eeb5c77b8f83adcaf28478d669d1f24dca91b33d7f04228d0",
      verdict: "accepted",
    };
    const page = {
      records: [],
      rank_receipt: rankReceipt,
      response_digest: DIGEST,
      history_matches: [textMatch],
      session_context_query: noRoleQuery,
      session_context_amendment: keepWire,
      session_context_verdict: acceptedVerdict,
    };
    expect(validateSearchOutputV2(page).ok).toBe(true);
    const camelPage = { ...page, historyMatches: [] };
    const camelRes = validateSearchOutputV2(camelPage);
    expect(camelRes.ok).toBe(false);
    if (!camelRes.ok) {
      expect(camelRes.code).toBe("INVALID_SCHEMA");
      expect(camelRes.field).toBe("output.value.historyMatches");
    }
    const camelSelector = {
      selectorId: "scs_172c8a1237828e7eeb5c77b8f83adcaf28478d669d1f24dca91b33d7f04228d0",
      match: { kind: "text", text: "retry policy and backoff" },
      by: "agent",
      source_event_record_ids: [],
    };
    const deepRes = validateSessionContextQueryWireV1({ ...noRoleQuery, selectors: [camelSelector] });
    expect(deepRes.ok).toBe(false);
    if (!deepRes.ok) {
      expect(deepRes.code).toBe("INVALID_SCHEMA");
      expect(deepRes.field).toBe("session_context_query.selectors[0].selectorId");
    }
    const nullVerdictPage = { ...page, session_context_verdict: null };
    const nullRes = validateSearchOutputV2(nullVerdictPage);
    expect(nullRes.ok).toBe(false);
    if (!nullRes.ok) {
      expect(nullRes.code).toBe("INVALID_SCHEMA");
      expect(nullRes.field).toBe("output.value.session_context_verdict");
    }
    const nullTextMatch = { ...textMatch, text: null };
    const nullMatchRes = validateSessionHistoryMatchWireV1(nullTextMatch);
    expect(nullMatchRes.ok).toBe(false);
    if (!nullMatchRes.ok) expect(nullMatchRes.code).toBe("INVALID_SCHEMA");
  });

  it("t3: match validates with exactly one branch, amendment with exactly one", () => {
    const textKeep = {
      op: "keep",
      by: "agent",
      source_event_record_ids: ["ev_0001"],
      based_on_version: 3,
      match: { kind: "text", text: "retry policy and backoff" },
    };
    expect(validateSessionContextAmendmentWireV1(textKeep).ok).toBe(true);
    const refKeep = { ...textKeep, match: { kind: "ref", ref: "memory:recall runbook" } };
    expect(validateSessionContextAmendmentWireV1(refKeep).ok).toBe(true);
    const withheldKeep = { ...textKeep, match: { kind: "withheld", text_digest: DIGEST } };
    expect(validateSessionContextAmendmentWireV1(withheldKeep).ok).toBe(false);
    const keepWithId = {
      ...textKeep,
      selector_id: "scs_172c8a1237828e7eeb5c77b8f83adcaf28478d669d1f24dca91b33d7f04228d0",
    };
    expect(validateSessionContextAmendmentWireV1(keepWithId).ok).toBe(false);
    const { match: _dropped, ...keepWithoutMatch } = textKeep;
    expect(validateSessionContextAmendmentWireV1(keepWithoutMatch).ok).toBe(false);
    const dropWire = {
      op: "drop",
      by: "agent",
      source_event_record_ids: ["ev_0007"],
      based_on_version: 3,
      selector_id: "scs_172c8a1237828e7eeb5c77b8f83adcaf28478d669d1f24dca91b33d7f04228d0",
    };
    expect(validateSessionContextAmendmentWireV1(dropWire).ok).toBe(true);
    const dropWithMatch = { ...dropWire, match: { kind: "text", text: "x" } };
    expect(validateSessionContextAmendmentWireV1(dropWithMatch).ok).toBe(false);
    const { selector_id: _id, ...dropWithoutId } = dropWire;
    expect(validateSessionContextAmendmentWireV1(dropWithoutId).ok).toBe(false);
    expect(validateSessionContextAmendmentWireV1({ ...textKeep, op: "hold" }).ok).toBe(false);
    expect(validateSessionContextAmendmentWireV1({ ...textKeep, match: {} }).ok).toBe(false);
    const twoBranch = { ...textKeep, match: { kind: "text", text: "a", ref: "memory:x" } };
    expect(validateSessionContextAmendmentWireV1(twoBranch).ok).toBe(false);
    const kindMismatch = { ...textKeep, match: { kind: "ref", text: "a" } };
    expect(validateSessionContextAmendmentWireV1(kindMismatch).ok).toBe(false);
    expect(validateSessionContextAmendmentWireV1({ ...textKeep, by: "ghost" }).ok).toBe(false);
    const shadowNoModel = { ...textKeep, by: "shadow", source_event_record_ids: ["ev_1"] };
    expect(validateSessionContextAmendmentWireV1(shadowNoModel).ok).toBe(false);
    const shadowEmptySources = {
      ...textKeep,
      by: "shadow",
      author_model_ref: "m:1",
      source_event_record_ids: [],
    };
    expect(validateSessionContextAmendmentWireV1(shadowEmptySources).ok).toBe(false);
    const shadowOk = { ...shadowEmptySources, source_event_record_ids: ["ev_1"], based_on_version: 0 };
    expect(validateSessionContextAmendmentWireV1(shadowOk).ok).toBe(true);
    expect(validateSessionContextAmendmentWireV1({ ...textKeep, based_on_version: -1 }).ok).toBe(false);
    const manySources = { ...textKeep, source_event_record_ids: Array.from({ length: 257 }, () => "ev_1") };
    expect(validateSessionContextAmendmentWireV1(manySources).ok).toBe(false);
    void _dropped;
    void _id;
  });

  it("t4: session_context with page_cursor is INVALID_SCHEMA, no next_page_cursor is issued", () => {
    const base = { query: "retry policy and backoff", purpose_ref: "memory.recall.contextual/v1" };
    expect(validateSearchInputV2(base).ok).toBe(true);
    for (const sessionContext of ["history", "keep", "drop"] as const) {
      expect(validateSearchInputV2({ ...base, session_context: sessionContext }).ok).toBe(true);
    }
    expect(validateSearchInputV2({ ...base, session_context: "archive" }).ok).toBe(false);
    const withCursor = { ...base, session_context: "history", page_cursor: "cursor:0001" };
    const cursorRes = validateSearchInputV2(withCursor);
    expect(cursorRes.ok).toBe(false);
    if (!cursorRes.ok) {
      expect(cursorRes.code).toBe("INVALID_SCHEMA");
      expect(cursorRes.field).toBe("page_cursor");
    }
    const rankReceipt = {
      request_digest: DIGEST,
      authorization_receipt_digest: DIGEST,
      profile: "offline_lexical_v1",
      profile_version: "profile:sj5a",
      profile_config_digest: DIGEST,
      valid_as_of: 1,
      system_as_of: "0",
      snapshot_id: "snapshot:sj5a",
      snapshot_digest: DIGEST,
      candidate_count: 0,
      candidate_ids_digest: DIGEST,
      scoring_formula_ref: "scoring:sj5a",
      ordered_ids_digest: DIGEST,
      revalidation_receipt_digest: DIGEST,
      projection_receipt_digests: [],
      issued_at: "2026-11-29T12:00:00.000Z",
      receipt_digest: DIGEST,
    };
    const cursorOnlyPage = {
      records: [],
      rank_receipt: rankReceipt,
      response_digest: DIGEST,
      next_page_cursor: "cursor:0001",
    };
    expect(validateSearchOutputV2(cursorOnlyPage).ok).toBe(true);
    const cursorWirePage = { ...cursorOnlyPage, history_matches: [] };
    const pageRes = validateSearchOutputV2(cursorWirePage);
    expect(pageRes.ok).toBe(false);
    if (!pageRes.ok) {
      expect(pageRes.code).toBe("INVALID_SCHEMA");
      expect(pageRes.field).toBe("output.value.next_page_cursor");
    }
  });

  it("t7: binding the v2 profile set without a co-signature receipt throws preflight", () => {
    const v2Bindings = {
      ...MEMORY_FROZEN_PROFILE_BINDINGS_V1,
      wireProfileId: MEMORY_MCP_WIRE_PROFILE_ID_V2,
      toolSchemaProfileId: MEMORY_MCP_TOOL_SCHEMA_PROFILE_ID_V2,
    };
    expect(validateMemoryHostProfileBindingsV1(v2Bindings).ok).toBe(false);
    expect(validateMemoryHostProfileBindingsV1(MEMORY_FROZEN_PROFILE_BINDINGS_V1).ok).toBe(true);
    const options = {
      readFacets: {},
      writeFacets: {},
      readHost: {},
      writeHost: {},
      policyId: "policy:sj5a",
      hostBindings: { ...validBindings, profileBindings: v2Bindings },
      plan: {},
      sourceId: "mcp:engram-memory",
      generation: "1",
    };
    let thrown: unknown;
    try {
      createEngramMemoryProviderV1(options as unknown as McpMemoryProviderOptions);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(McpMemoryPreflightError);
    expect((thrown as McpMemoryPreflightError).code).toBe("MCP_MEMORY_PREFLIGHT_FAILED");
    // M1: the refusal names the host-binding contract, not a later
    // preflight step. A v1 control with the same stub plan passes the binding
    // check and fails later at the dispatch plan instead.
    expect((thrown as Error).message).toMatch(/host-binding contract/);
    const v1Options = {
      ...options,
      hostBindings: { ...validBindings, profileBindings: MEMORY_FROZEN_PROFILE_BINDINGS_V1 },
    };
    let v1Thrown: unknown;
    try {
      createEngramMemoryProviderV1(v1Options as unknown as McpMemoryProviderOptions);
    } catch (error) {
      v1Thrown = error;
    }
    expect(v1Thrown).toBeInstanceOf(McpMemoryPreflightError);
    expect((v1Thrown as Error).message).toMatch(/dispatch plan/);
    expect((v1Thrown as Error).message).not.toMatch(/host-binding contract/);
  });
});

const badWireBinding: MemoryHostProfileBindingsV1 = {
  ...MEMORY_FROZEN_PROFILE_BINDINGS_V1,
  // @ts-expect-error the v2 wire id is not a v1 host binding
  wireProfileId: "sentropic.engram.memory-wire/v2",
};
const badHistoryMatch: SessionHistoryMatchV1 = {
  event_record_id: "ev_1",
  // @ts-expect-error a bare digest is not a session digest
  digest: "not-a-digest",
  locator: "session-db:1",
  lineStart: 0,
  lineEnd: 0,
  disclosure: "text",
  text: "t",
};
const badSearchInput: SearchInputV2 = {
  query: "q",
  purpose_ref: "memory.recall.contextual/v1",
  // @ts-expect-error session_context admits only history, keep and drop
  session_context: "archive",
};

void [badWireBinding, badHistoryMatch, badSearchInput];

interface ProxyStats {
  ownKeys: number;
  gets: number;
}

function makeSingleReadProxy<T>(
  value: T,
  stats: Map<string, ProxyStats> = new Map(),
  path = "$",
): { readonly proxy: T; readonly stats: ReadonlyMap<string, ProxyStats> } {
  if (value === null || typeof value !== "object") return { proxy: value, stats };
  if (Array.isArray(value)) {
    const items = value.map((item, index) => makeSingleReadProxy(item, stats, `${path}[${index}]`).proxy);
    return { proxy: items as unknown as T, stats };
  }
  const entry: ProxyStats = { ownKeys: 0, gets: 0 };
  stats.set(path, entry);
  const clone: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    clone[key] = makeSingleReadProxy(item, stats, `${path}.${key}`).proxy;
  }
  const proxy = new Proxy(clone, {
    ownKeys(target) {
      entry.ownKeys += 1;
      if (entry.ownKeys > 1) throw new Error(`ownKeys read twice at ${path}`);
      return Reflect.ownKeys(target);
    },
    get(target, prop, receiver) {
      entry.gets += 1;
      return Reflect.get(target, prop, receiver);
    },
  });
  return { proxy: proxy as T, stats };
}

describe("tests/memory-search-v2-schema.test.ts", () => {
  it("robustness: single-read proxies pass, hostile and revoked inputs never throw", () => {
    const input = {
      query: "retry policy and backoff",
      purpose_ref: "memory.recall.contextual/v1",
      limit: 10,
      capability_policy: { minimum_channels: "lexical", network: "forbid" },
      session_context: "keep",
    };
    const { proxy, stats } = makeSingleReadProxy(input);
    expect(validateSearchInputV2(proxy).ok).toBe(true);
    expect(stats.get("$")?.ownKeys).toBe(1);
    expect(stats.get("$.capability_policy")?.ownKeys).toBe(1);
    // The descriptor-based snapshot reads each value once without the `get`
    // trap: own keys once per level, zero `get` hits.
    expect((stats.get("$")?.gets ?? 0) + (stats.get("$.capability_policy")?.gets ?? 0)).toBe(0);
    const hostile = new Proxy({}, { ownKeys() { throw new Error("hostile"); } });
    expect(validateSearchInputV2(hostile).ok).toBe(false);
    const getterInput = {
      purpose_ref: "memory.recall.contextual/v1",
      get query(): string { throw new Error("getter"); },
    };
    expect(validateSearchInputV2(getterInput).ok).toBe(false);
    const { proxy: doomed, revoke } = Proxy.revocable({ query: "q", purpose_ref: "p" }, {});
    revoke();
    expect(validateSearchInputV2(doomed).ok).toBe(false);
    const keepJournal = {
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
    const { proxy: codecProxy, stats: codecStats } = makeSingleReadProxy(keepJournal);
    expect(toSessionContextWire(codecProxy)).toEqual(keepWire);
    expect(codecStats.get("$")?.ownKeys).toBe(1);
    expect(codecStats.get("$.match")?.ownKeys).toBe(1);
    const { proxy: doomedCodec, revoke: revokeCodec } = Proxy.revocable<Record<string, unknown>>(
      { op: "keep" },
      {},
    );
    revokeCodec();
    expect(() => toSessionContextWire(doomedCodec)).toThrow(
      "Session-context input is not convertible JSON",
    );
    expect(() => fromSessionContextWire(doomedCodec)).toThrow(
      "Session-context wire input is not convertible JSON",
    );
  });

  it("mutants: every numeric floor and branch alternative is killed", () => {
    const base = { query: "retry policy and backoff", purpose_ref: "memory.recall.contextual/v1" };
    expect(validateSearchInputV2({ ...base, limit: 1 }).ok).toBe(true);
    expect(validateSearchInputV2({ ...base, limit: 50 }).ok).toBe(true);
    expect(validateSearchInputV2({ ...base, limit: 0 }).ok).toBe(false);
    expect(validateSearchInputV2({ ...base, limit: 51 }).ok).toBe(false);
    expect(validateSearchInputV2({ ...base, max_packet_bytes: 4096 }).ok).toBe(true);
    expect(validateSearchInputV2({ ...base, max_packet_bytes: 1048576 }).ok).toBe(true);
    expect(validateSearchInputV2({ ...base, max_packet_bytes: 4095 }).ok).toBe(false);
    expect(validateSearchInputV2({ ...base, max_packet_bytes: 1048577 }).ok).toBe(false);
    expect(validateSearchInputV2({ ...base, query: "q".repeat(8192) }).ok).toBe(true);
    expect(validateSearchInputV2({ ...base, query: "q".repeat(8193) }).ok).toBe(false);
    expect(validateSearchInputV2({ ...base, query: "" }).ok).toBe(false);
    const line = {
      event_record_id: "ev_1",
      digest: DIGEST,
      locator: "session-db:1",
      disclosure: "text",
      text: "t",
    };
    expect(validateSessionHistoryMatchWireV1({ ...line, line_start: 0, line_end: 0 }).ok).toBe(true);
    expect(validateSessionHistoryMatchWireV1({ ...line, line_start: 12, line_end: 12 }).ok).toBe(true);
    expect(validateSessionHistoryMatchWireV1({ ...line, line_start: 13, line_end: 12 }).ok).toBe(false);
    expect(validateSessionHistoryMatchWireV1({ ...line, line_start: -1, line_end: 0 }).ok).toBe(false);
    expect(validateSessionHistoryMatchWireV1({ ...line, line_start: 1.5, line_end: 2 }).ok).toBe(false);
    const bareQuery = {
      schema_version: "engram.session-context-query/v1",
      query_id: "query_sj5a_0001",
      digest: DIGEST,
      tenant_id: "tenant-sj5a",
      workspace_id: "workspace-sj5a",
      derived_worktree_id: `wt:${"a".repeat(64)}`,
      track_scope: [],
      ontologies: [],
      pinned_event_record_ids: [],
      selectors: [],
    };
    expect(validateSessionContextQueryWireV1({ ...bareQuery, version: 1 }).ok).toBe(true);
    expect(validateSessionContextQueryWireV1({ ...bareQuery, version: 0 }).ok).toBe(false);
    const keepHalf = {
      op: "keep",
      by: "agent",
      source_event_record_ids: ["ev_0001"],
      match: { kind: "text", text: "retry policy and backoff" },
    };
    expect(validateSessionContextAmendmentWireV1({ ...keepHalf, based_on_version: 0 }).ok).toBe(true);
    expect(validateSessionContextAmendmentWireV1({ ...keepHalf, based_on_version: 0.5 }).ok).toBe(false);
    const scs = "scs_172c8a1237828e7eeb5c77b8f83adcaf28478d669d1f24dca91b33d7f04228d0";
    expect(validateSessionContextVerdictWireV1({ selector_id: scs, verdict: "refused" }).ok).toBe(true);
    const refused = { selector_id: scs, verdict: "refused", reason: "outside_rights" };
    expect(validateSessionContextVerdictWireV1(refused).ok).toBe(true);
    const reasonedAccept = { selector_id: scs, verdict: "accepted", reason: "outside_rights" };
    expect(validateSessionContextVerdictWireV1(reasonedAccept).ok).toBe(false);
    const longReason = { selector_id: scs, verdict: "refused", reason: "r".repeat(1025) };
    expect(validateSessionContextVerdictWireV1(longReason).ok).toBe(false);
  });

  it("B1: the wire snapshot refuses __proto__, symbol keys, accessors and non-dense arrays", () => {
    const base = { query: "retry policy and backoff", purpose_ref: "memory.recall.contextual/v1" };
    const hostileTop = JSON.parse(
      '{"query":"retry policy and backoff","purpose_ref":"memory.recall.contextual/v1","__proto__":{"x":1}}',
    );
    const topRes = validateSearchInputV2(hostileTop);
    expect(topRes.ok).toBe(false);
    if (!topRes.ok) {
      expect(topRes.code).toBe("INVALID_SCHEMA");
      expect(topRes.field).toBe("");
      expect(topRes.message).toBe("Expected SearchInputV2 object");
    }
    expect("x" in {}).toBe(false);
    const hostileMatch = JSON.parse(
      '{"op":"keep","by":"agent","source_event_record_ids":["ev_0001"],'
      + '"based_on_version":3,"match":{"kind":"text","text":"retry","__proto__":{"x":1}}}',
    );
    expect(validateSessionContextAmendmentWireV1(hostileMatch).ok).toBe(false);
    const hostileHistory = JSON.parse(
      `{"event_record_id":"ev_1","digest":"${DIGEST}","locator":"s:1",`
      + `"line_start":0,"line_end":0,"disclosure":"text","text":"t","__proto__":{"x":1}}`,
    );
    expect(validateSessionHistoryMatchWireV1(hostileHistory).ok).toBe(false);
    const fullQueryJson = JSON.stringify(makeFullQuery()).replace(
      `"selector_id":"${SCS_C}"`,
      `"__proto__":{"x":1},"selector_id":"${SCS_C}"`,
    );
    expect(validateSessionContextQueryWireV1(JSON.parse(fullQueryJson)).ok).toBe(false);
    const symInput = { ...base, [Symbol("sj5a")]: 1 };
    expect(validateSearchInputV2(symInput).ok).toBe(false);
    let reads = 0;
    const sneaky: Record<string, unknown> = { ...base };
    Object.defineProperty(sneaky, "limit", {
      get() { reads += 1; return 10; },
      enumerable: true,
      configurable: true,
    });
    expect(validateSearchInputV2(sneaky).ok).toBe(false);
    expect(reads).toBe(0);
    const keepBase = {
      op: "keep",
      by: "agent",
      source_event_record_ids: ["ev_0001"],
      based_on_version: 3,
      match: { kind: "text", text: "retry" },
    };
    const extraKeySources: Record<string, unknown> = { 0: "ev_0001", extra: "ev_0002" };
    expect(
      validateSessionContextAmendmentWireV1({ ...keepBase, source_event_record_ids: extraKeySources }).ok,
    ).toBe(false);
    const sparseSources = ["ev_0001"];
    sparseSources.length = 2;
    expect(
      validateSessionContextAmendmentWireV1({ ...keepBase, source_event_record_ids: sparseSources }).ok,
    ).toBe(false);
    const holePlusFoo: unknown[] = new Array(1);
    (holePlusFoo as unknown as Record<string, unknown>).foo = "smuggled";
    const holeFooRes = validateSessionContextAmendmentWireV1({
      ...keepBase,
      source_event_record_ids: holePlusFoo,
    });
    expect(holeFooRes.ok).toBe(false);
    if (!holeFooRes.ok) {
      expect(holeFooRes.code).toBe("INVALID_SCHEMA");
      expect(holeFooRes.field).toBe("session_context_amendment");
      expect(holeFooRes.message).toBe("Expected SessionContextAmendmentV1 wire object");
    }
    const nonCanonicalIndex: unknown[] = new Array(2);
    nonCanonicalIndex[0] = "ev_0001";
    (nonCanonicalIndex as unknown as Record<string, unknown>)["01"] = "ev_0002";
    const zeroOneRes = validateSessionContextAmendmentWireV1({
      ...keepBase,
      source_event_record_ids: nonCanonicalIndex,
    });
    expect(zeroOneRes.ok).toBe(false);
    if (!zeroOneRes.ok) {
      expect(zeroOneRes.code).toBe("INVALID_SCHEMA");
      expect(zeroOneRes.field).toBe("session_context_amendment");
      expect(zeroOneRes.message).toBe("Expected SessionContextAmendmentV1 wire object");
    }
    const hugeIndex: unknown[] = new Array(1);
    (hugeIndex as unknown as Record<string, unknown>)["4294967294"] = "ev_0001";
    const hugeRes = validateSessionContextAmendmentWireV1({
      ...keepBase,
      source_event_record_ids: hugeIndex,
    });
    expect(hugeRes.ok).toBe(false);
    if (!hugeRes.ok) {
      expect(hugeRes.code).toBe("INVALID_SCHEMA");
      expect(hugeRes.field).toBe("session_context_amendment");
      expect(hugeRes.message).toBe("Expected SessionContextAmendmentV1 wire object");
    }
    const lyingSources = new Proxy(["ev_0001"], {
      get(t, p, r) {
        if (p === "length") return 2;
        return Reflect.get(t, p, r);
      },
      ownKeys() { return ["length", "0", "4294967294"]; },
      getOwnPropertyDescriptor(t, p) {
        if (p === "length") return Reflect.getOwnPropertyDescriptor(t, p);
        if (p === "0") return { enumerable: true, configurable: true, writable: true, value: "ev_0001" };
        if (p === "1" || p === "4294967294") {
          return { enumerable: true, configurable: true, writable: true, value: "ev_0002" };
        }
        return undefined;
      },
    });
    const lyingRes = validateSessionContextAmendmentWireV1({
      ...keepBase,
      source_event_record_ids: lyingSources,
    });
    expect(lyingRes.ok).toBe(false);
    if (!lyingRes.ok) {
      expect(lyingRes.code).toBe("INVALID_SCHEMA");
      expect(lyingRes.field).toBe("session_context_amendment");
      expect(lyingRes.message).toBe("Expected SessionContextAmendmentV1 wire object");
    }
    const lyingZeroOne = new Proxy(["ev_0001", "ev_0002"], {
      get(t, p, r) {
        return Reflect.get(t, p, r);
      },
      ownKeys() { return ["length", "0", "01"]; },
      getOwnPropertyDescriptor(t, p) {
        if (p === "length" || p === "0" || p === "1") return Reflect.getOwnPropertyDescriptor(t, p);
        if (p === "01") return { enumerable: true, configurable: true, writable: true, value: "ev_0003" };
        return undefined;
      },
    });
    const lyingZeroOneRes = validateSessionContextAmendmentWireV1({
      ...keepBase,
      source_event_record_ids: lyingZeroOne,
    });
    expect(lyingZeroOneRes.ok).toBe(false);
    if (!lyingZeroOneRes.ok) {
      expect(lyingZeroOneRes.code).toBe("INVALID_SCHEMA");
      expect(lyingZeroOneRes.field).toBe("session_context_amendment");
      expect(lyingZeroOneRes.message).toBe("Expected SessionContextAmendmentV1 wire object");
    }
  });

  it("B2: selector text and ref match the gate ceilings", () => {
    const keepFor = (text: string) => ({
      op: "keep",
      by: "agent",
      source_event_record_ids: ["ev_0001"],
      based_on_version: 3,
      match: { kind: "text", text },
    });
    expect(validateSessionContextAmendmentWireV1(keepFor("x".repeat(8192))).ok).toBe(true);
    expect(validateSessionContextAmendmentWireV1(keepFor("x".repeat(8193))).ok).toBe(false);
    expect(validateSessionContextAmendmentWireV1(keepFor("x".repeat(9000))).ok).toBe(false);
    expect(validateSessionContextAmendmentWireV1(keepFor("x".repeat(65536))).ok).toBe(false);
    const keepRefFor = (ref: string) => ({ ...keepFor("retry"), match: { kind: "ref", ref } });
    expect(validateSessionContextAmendmentWireV1(keepRefFor("r".repeat(4096))).ok).toBe(true);
    expect(validateSessionContextAmendmentWireV1(keepRefFor("r".repeat(4097))).ok).toBe(false);
    expect(validateSessionContextAmendmentWireV1(keepRefFor("r".repeat(513))).ok).toBe(true);
    const full = makeFullQuery();
    const longTextSel = {
      selector_id: SCS_A,
      match: { kind: "text", text: "x".repeat(8193) },
      by: "agent",
      source_event_record_ids: [],
    };
    expect(validateSessionContextQueryWireV1({ ...full, selectors: [longTextSel] }).ok).toBe(false);
    const longRefSel = {
      selector_id: SCS_A,
      match: { kind: "ref", ref: "r".repeat(4097) },
      by: "agent",
      source_event_record_ids: [],
    };
    expect(validateSessionContextQueryWireV1({ ...full, selectors: [longRefSel] }).ok).toBe(false);
    const historyFor = (text: string) => ({
      event_record_id: "ev_1",
      digest: DIGEST,
      locator: "session-db:1",
      line_start: 0,
      line_end: 0,
      disclosure: "text",
      text,
    });
    expect(validateSessionHistoryMatchWireV1(historyFor("x".repeat(65536))).ok).toBe(true);
    expect(validateSessionHistoryMatchWireV1(historyFor("x".repeat(65537))).ok).toBe(false);
    expect(validateSessionContextAmendmentWireV1(keepFor("e\u0301")).ok).toBe(false);
    expect(validateSessionContextAmendmentWireV1(keepFor("\u00e9")).ok).toBe(true);
  });

  it("M2: every v2 query alternative is pinned", () => {
    const full = makeFullQuery();
    expect(validateSessionContextQueryWireV1(full).ok).toBe(true);
    const { author_model_ref: _dropped, ...shadowNoModel } = full.selectors[2] as Record<string, unknown>;
    void _dropped;
    const cases: Array<[string, unknown]> = [
      ["schema_version", { ...full, schema_version: "engram.session-context-query/v9" }],
      ["track_scope extra key", { ...full, track_scope: [{ ...full.track_scope[0], hacker: 1 }] }],
      ["track_scope bad ref", { ...full, track_scope: [{ ...full.track_scope[0], repo_key: "" }] }],
      ["ontology extra key", { ...full, ontologies: [{ ...full.ontologies[0], hacker: 1 }] }],
      ["ontology bad digest", {
        ...full,
        ontologies: [{ ...full.ontologies[0], template_digest_sha256: "nope" }],
      }],
      ["pinned bad id", { ...full, pinned_event_record_ids: ["ev_0001", 7] }],
      ["selector sources cap", {
        ...full,
        selectors: [{
          ...full.selectors[0],
          source_event_record_ids: Array.from({ length: 257 }, () => "ev_1"),
        }],
      }],
      ["shadow selector needs model ref", { ...full, selectors: [shadowNoModel] }],
      ["withheld with text", {
        ...full,
        selectors: [{
          ...full.selectors[2],
          match: { kind: "withheld", text_digest: DIGEST, text: "x" },
        }],
      }],
      ["withheld with ref", {
        ...full,
        selectors: [{
          ...full.selectors[2],
          match: { kind: "withheld", text_digest: DIGEST, ref: "memory:x" },
        }],
      }],
      ["withheld without digest", {
        ...full,
        selectors: [{ ...full.selectors[2], match: { kind: "withheld" } }],
      }],
    ];
    for (const [name, value] of cases) {
      expect(validateSessionContextQueryWireV1(value).ok, name).toBe(false);
    }
    const agentWithModel = {
      ...full.selectors[0],
      author_model_ref: "provider:model",
    };
    expect(validateSessionContextQueryWireV1({ ...full, selectors: [agentWithModel] }).ok).toBe(true);
  });

  it("M2: history disclosure alternatives are pinned", () => {
    const line = {
      event_record_id: "ev_1",
      digest: DIGEST,
      locator: "session-db:1",
      line_start: 0,
      line_end: 0,
    };
    expect(validateSessionHistoryMatchWireV1({ ...line, disclosure: "reference" }).ok).toBe(true);
    expect(validateSessionHistoryMatchWireV1({ ...line, disclosure: "reference", text: "t" }).ok).toBe(false);
    expect(validateSessionHistoryMatchWireV1({ ...line, disclosure: "text" }).ok).toBe(false);
    expect(validateSessionHistoryMatchWireV1({ ...line, disclosure: "text", text: "t" }).ok).toBe(true);
  });

  it("M2: dialect profile ids are independent", () => {
    const v2opts = {
      wireProfileId: MEMORY_MCP_WIRE_PROFILE_ID_V2,
      schemaProfileId: MEMORY_MCP_TOOL_SCHEMA_PROFILE_ID_V2,
    };
    expect(admitV2(ENGRAM_MEMORY_SEARCH_INPUT_V2_SCHEMA, v2opts).ok).toBe(true);
    expect(admitV2(ENGRAM_MEMORY_SEARCH_INPUT_V2_SCHEMA, {
      wireProfileId: MEMORY_MCP_WIRE_PROFILE_ID_V1,
      schemaProfileId: MEMORY_MCP_TOOL_SCHEMA_PROFILE_ID_V2,
    }).ok).toBe(false);
    expect(admitV2(ENGRAM_MEMORY_SEARCH_INPUT_V2_SCHEMA, {
      wireProfileId: MEMORY_MCP_WIRE_PROFILE_ID_V2,
      schemaProfileId: MEMORY_MCP_TOOL_SCHEMA_PROFILE_ID_V1,
    }).ok).toBe(false);
  });

  it("M2: the page shape check itself closes every depth", () => {
    const page = {
      records: [],
      rank_receipt: { requestDigest: DIGEST },
      response_digest: DIGEST,
    };
    const res = validateSearchOutputV2(page);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe("INVALID_SCHEMA");
      expect(res.field).toBe("output.value.rank_receipt.requestDigest");
      expect(res.message).toContain("snake_case");
    }
    const nullPage = {
      records: [],
      rank_receipt: {},
      response_digest: DIGEST,
      history_matches: [],
      session_context_query: null,
    };
    const nullRes = validateSearchOutputV2(nullPage);
    expect(nullRes.ok).toBe(false);
    if (!nullRes.ok) {
      expect(nullRes.code).toBe("INVALID_SCHEMA");
      expect(nullRes.field).toBe("output.value.session_context_query");
    }
  });

  it("N2: wire integers refuse -0 and unsafe integers", () => {
    const line = {
      event_record_id: "ev_1",
      digest: DIGEST,
      locator: "session-db:1",
      line_start: 0,
      line_end: 0,
      disclosure: "reference",
    };
    expect(validateSessionHistoryMatchWireV1({ ...line, line_start: -0 }).ok).toBe(false);
    expect(validateSessionHistoryMatchWireV1({ ...line, line_end: 2 ** 60 }).ok).toBe(false);
    expect(
      validateSessionHistoryMatchWireV1({
        ...line,
        line_start: Number.MAX_SAFE_INTEGER,
        line_end: Number.MAX_SAFE_INTEGER,
      }).ok,
    ).toBe(true);
    const query = makeMinimalQuery();
    expect(validateSessionContextQueryWireV1({ ...query, version: -0 }).ok).toBe(false);
    expect(validateSessionContextQueryWireV1({ ...query, version: 2 ** 60 }).ok).toBe(false);
    expect(
      validateSessionContextQueryWireV1({ ...query, version: Number.MAX_SAFE_INTEGER }).ok,
    ).toBe(true);
    const keep = {
      op: "keep",
      by: "agent",
      source_event_record_ids: ["ev_1"],
      match: { kind: "text", text: "t" },
      based_on_version: 0,
    };
    expect(validateSessionContextAmendmentWireV1({ ...keep, based_on_version: -0 }).ok).toBe(false);
    expect(validateSessionContextAmendmentWireV1({ ...keep, based_on_version: 2 ** 60 }).ok).toBe(false);
  });

  it("N3: author_model_ref requires provider:model", () => {
    const keep = {
      op: "keep",
      by: "agent",
      source_event_record_ids: ["ev_1"],
      based_on_version: 0,
      match: { kind: "text", text: "t" },
    };
    expect(validateSessionContextAmendmentWireV1({ ...keep, author_model_ref: "notamodel" }).ok)
      .toBe(false);
    expect(validateSessionContextAmendmentWireV1({ ...keep, author_model_ref: "provider:model" }).ok)
      .toBe(true);
    const shadow = { ...keep, by: "shadow", author_model_ref: "provider:model" };
    expect(validateSessionContextAmendmentWireV1(shadow).ok).toBe(true);
    expect(validateSessionContextAmendmentWireV1({ ...shadow, author_model_ref: "notamodel" }).ok)
      .toBe(false);
    const selFor = (model?: string) => ({
      selector_id: SCS_A,
      match: { kind: "text", text: "t" },
      by: "agent",
      ...(model === undefined ? {} : { author_model_ref: model }),
      source_event_record_ids: [],
    });
    const query = makeMinimalQuery();
    expect(validateSessionContextQueryWireV1({ ...query, selectors: [selFor("notamodel")] }).ok)
      .toBe(false);
    expect(validateSessionContextQueryWireV1({ ...query, selectors: [selFor("provider:model")] }).ok)
      .toBe(true);
  });

  it("N4: v2 arrays are bounded", () => {
    const full = makeFullQuery();
    expect(validateSessionContextQueryWireV1({
      ...full,
      track_scope: Array.from({ length: 65 }, () => full.track_scope[0]),
    }).ok).toBe(false);
    expect(validateSessionContextQueryWireV1({
      ...full,
      ontologies: Array.from({ length: 65 }, () => full.ontologies[0]),
    }).ok).toBe(false);
    expect(validateSessionContextQueryWireV1({
      ...full,
      pinned_event_record_ids: Array.from({ length: 257 }, () => "ev_1"),
    }).ok).toBe(false);
    expect(validateSessionContextQueryWireV1({
      ...full,
      selectors: Array.from({ length: 65 }, () => full.selectors[0]),
    }).ok).toBe(false);
    expect(validateSessionContextQueryWireV1({
      ...full,
      selectors: Array.from({ length: 64 }, () => full.selectors[0]),
    }).ok).toBe(true);
    const match = {
      event_record_id: "ev_1",
      digest: DIGEST,
      locator: "session-db:1",
      line_start: 0,
      line_end: 0,
      disclosure: "reference",
    };
    const rankReceipt = {
      request_digest: DIGEST,
      authorization_receipt_digest: DIGEST,
      profile: "offline_lexical_v1",
      profile_version: "profile:sj5a",
      profile_config_digest: DIGEST,
      valid_as_of: 1,
      system_as_of: "0",
      snapshot_id: "snapshot:sj5a",
      snapshot_digest: DIGEST,
      candidate_count: 0,
      candidate_ids_digest: DIGEST,
      scoring_formula_ref: "scoring:sj5a",
      ordered_ids_digest: DIGEST,
      revalidation_receipt_digest: DIGEST,
      projection_receipt_digests: [],
      issued_at: "2026-11-29T12:00:00.000Z",
      receipt_digest: DIGEST,
    };
    const pageFor = (history_matches: unknown[]) => ({
      records: [],
      rank_receipt: rankReceipt,
      response_digest: DIGEST,
      history_matches,
    });
    expect(validateSearchOutputV2(pageFor(Array.from({ length: 51 }, () => match))).ok).toBe(false);
    expect(validateSearchOutputV2(pageFor(Array.from({ length: 50 }, () => match))).ok).toBe(true);
    expect(SEARCH_RESULT_PAYLOAD_V2_SCHEMA.properties.history_matches.maxItems).toBe(50);
    expect(SESSION_CONTEXT_QUERY_WIRE_V2_SCHEMA.properties.selectors.maxItems).toBe(64);
    expect(SESSION_CONTEXT_QUERY_WIRE_V2_SCHEMA.properties.track_scope.maxItems).toBe(64);
    expect(SESSION_CONTEXT_QUERY_WIRE_V2_SCHEMA.properties.version.maximum).toBe(9007199254740991);
  });

  it("N1: the codec round-trips query, history match and verdict", () => {
    const historyJournal = {
      eventRecordId: "ev_0001",
      digest: DIGEST,
      locator: "session-db:0001",
      lineStart: 1,
      lineEnd: 2,
      disclosure: "text",
      text: "retry policy",
    };
    const historyWire = {
      event_record_id: "ev_0001",
      digest: DIGEST,
      locator: "session-db:0001",
      line_start: 1,
      line_end: 2,
      disclosure: "text",
      text: "retry policy",
    };
    expect(toSessionContextWire(historyJournal)).toEqual(historyWire);
    expect(fromSessionContextWire(historyWire)).toEqual(historyJournal);
    expect(validateSessionHistoryMatchWireV1(historyWire).ok).toBe(true);
    const queryJournal = {
      schemaVersion: "engram.session-context-query/v1",
      queryId: "query_sj5a_0001",
      version: 1,
      digest: DIGEST,
      tenantId: "tenant-sj5a",
      workspaceId: "workspace-sj5a",
      derivedWorktreeId: `wt:${"d".repeat(64)}`,
      trackScope: [],
      ontologies: [],
      pinnedEventRecordIds: ["ev_0001"],
      selectors: [{
        selectorId: SCS_A,
        match: { kind: "text", text: "retry policy" },
        by: "agent",
        sourceEventRecordIds: [],
      }],
    };
    const queryWire = {
      schema_version: "engram.session-context-query/v1",
      query_id: "query_sj5a_0001",
      version: 1,
      digest: DIGEST,
      tenant_id: "tenant-sj5a",
      workspace_id: "workspace-sj5a",
      derived_worktree_id: `wt:${"d".repeat(64)}`,
      track_scope: [],
      ontologies: [],
      pinned_event_record_ids: ["ev_0001"],
      selectors: [{
        selector_id: SCS_A,
        match: { kind: "text", text: "retry policy" },
        by: "agent",
        source_event_record_ids: [],
      }],
    };
    expect(toSessionContextWire(queryJournal)).toEqual(queryWire);
    expect(fromSessionContextWire(queryWire)).toEqual(queryJournal);
    expect(validateSessionContextQueryWireV1(queryWire).ok).toBe(true);
    const verdictJournal = { selectorId: SCS_A, verdict: "refused", reason: "outside_rights" };
    const verdictWire = { selector_id: SCS_A, verdict: "refused", reason: "outside_rights" };
    expect(toSessionContextWire(verdictJournal)).toEqual(verdictWire);
    expect(fromSessionContextWire(verdictWire)).toEqual(verdictJournal);
    expect(validateSessionContextVerdictWireV1(verdictWire).ok).toBe(true);
    expect(() => toSessionContextWire({ policyDigest: DIGEST })).toThrow(
      "value.policyDigest is an unknown session-context key",
    );
    const keepWire = {
      op: "keep",
      by: "agent",
      source_event_record_ids: ["ev_0001"],
      based_on_version: 3,
      match: { kind: "text", text: "retry policy" },
    };
    expect(validateSessionContextAmendmentWireV1({ ...keepWire, cursor: "c" }).ok).toBe(false);
  });

  it("guards: no clock, randomness or process IO in the v2 path", () => {
    const sources = [
      "../src/session-front-contracts.ts",
      "../src/mcp/memory/contracts.ts",
      "../src/mcp/memory/schemas.ts",
      "./memory-search-v2-schema.test.ts",
    ];
    for (const file of sources) {
      const text = readFileSync(new URL(file, import.meta.url), "utf8");
      const banned = ["Date.now", "Math.random", "performance.now", "process.env"].map((name) => `${name}(`);
      for (const pattern of banned) {
        expect(text.includes(pattern)).toBe(false);
      }
    }
  });
});
