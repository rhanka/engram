/**
 * Spanner GraphStore adapter tests (SPEC_STORAGE_BACKENDS.md, "Spanner Graph").
 * All tests use an in-memory fake @google-cloud/spanner module injected via
 * StoreTestDeps — no real Spanner connection is required. A gated live suite at
 * the bottom runs only when SPANNER_EMULATOR_HOST is set.
 */
import { describe, expect, it } from "vitest";
import Graph from "graphology";
import { contractFixture, describeGraphStoreContract } from "./helpers/graph-store-contract.js";
import type { GraphStore, StoreTestDeps } from "../src/storage/types.js";

// ---------------------------------------------------------------------------
// Fake driver infrastructure
// ---------------------------------------------------------------------------

interface RecordedUpsert {
  table: string;
  rows: Array<Record<string, unknown>>;
}

interface RecordedSql {
  sql: string;
  params?: Record<string, unknown>;
}

/** In-memory state for the fake Spanner backend. */
interface InMemorySpannerState {
  /** insertOrUpdate (Table.upsert) batches, in order. */
  upserts: RecordedUpsert[];
  /** DDL statement arrays passed to updateSchema. */
  schemaUpdates: string[][];
  /** Partitioned-update DELETE statements (replace / clear). */
  partitionedUpdates: RecordedSql[];
  /** Plain queries run via database.run (meta read, query passthrough, verify). */
  queries: RecordedSql[];
  /** Rows the next database.run() should return (keyed loosely by sql contains). */
  metaRows: Array<Record<string, unknown>>;
  /** Table names the INFORMATION_SCHEMA probe should report as existing. */
  existingTables: string[];
  propertyGraphs?: string[];
  catalogError?: Error;
  databaseClosed: boolean;
  clientClosed: boolean;
}

function makeFakeSpannerModule(state: InMemorySpannerState) {
  const database = {
    updateSchema(statements: string[]) {
      state.schemaUpdates.push(statements);
      return Promise.resolve([
        { promise: () => Promise.resolve({}) },
      ]);
    },
    table(name: string) {
      return {
        upsert(rows: Array<Record<string, unknown>>) {
          state.upserts.push({ table: name, rows });
          return Promise.resolve({});
        },
      };
    },
    run(query: { sql: string; params?: Record<string, unknown> }) {
      state.queries.push({ sql: query.sql, params: query.params });
      // Table-existence probe: report the configured existing tables.
      if (query.sql.includes("INFORMATION_SCHEMA")) {
        if (state.catalogError) return Promise.reject(state.catalogError);
        const tables = state.existingTables.filter((name) =>
          (query.params?.tableNames as string[] | undefined)?.includes(name.toLowerCase()));
        const graphs = (state.propertyGraphs ?? []).filter((name) =>
          (query.params?.graphNames as string[] | undefined)?.includes(name.toLowerCase()));
        return Promise.resolve([[...tables, ...graphs].map((name) => ({ name }))]);
      }
      // Return the configured meta rows for a snapshot-meta SELECT, else empty.
      if ((query.sql.includes("engram_meta") || query.sql.includes("graphify_meta")) && query.sql.includes("SELECT")) {
        return Promise.resolve([state.metaRows]);
      }
      return Promise.resolve([[]]);
    },
    runPartitionedUpdate(query: { sql: string; params?: Record<string, unknown> }) {
      state.partitionedUpdates.push({ sql: query.sql, params: query.params });
      return Promise.resolve([0]);
    },
    close() {
      state.databaseClosed = true;
      return Promise.resolve();
    },
  };

  const instance = {
    database() {
      return database;
    },
  };

  class FakeSpanner {
    constructor(_options?: { projectId?: string }) {}
    instance() {
      return instance;
    }
    close() {
      state.clientClosed = true;
      return Promise.resolve();
    }
  }

  return { Spanner: FakeSpanner };
}

function freshState(): InMemorySpannerState {
  return {
    upserts: [],
    schemaUpdates: [],
    partitionedUpdates: [],
    queries: [],
    metaRows: [],
    existingTables: [],
    databaseClosed: false,
    clientClosed: false,
  };
}

async function makeSpannerStore(
  state: InMemorySpannerState,
  overrides?: Partial<Parameters<typeof import("../src/storage/spanner.js")["createSpannerGraphStore"]>[0]>,
): Promise<GraphStore> {
  const { createSpannerGraphStore } = await import("../src/storage/spanner.js");
  const deps: StoreTestDeps = { driverModule: makeFakeSpannerModule(state) };
  return createSpannerGraphStore(
    {
      project: "test-project",
      instance: "test-instance",
      database: "test-database",
      namespace: "test_ns",
      ...overrides,
    },
    deps,
  );
}

/** Count upsert rows for a given table across all recorded batches. */
function totalUpsertRows(state: InMemorySpannerState, table: string): number {
  return state.upserts
    .filter((u) => u.table === table)
    .reduce((sum, u) => sum + u.rows.length, 0);
}

// ---------------------------------------------------------------------------
// Helper: large graph
// ---------------------------------------------------------------------------

function largeGraph(nodeCount: number): Graph {
  const G = new Graph();
  for (let i = 0; i < nodeCount; i++) {
    G.addNode(`node_${i}`, {
      label: `Node ${i}`,
      node_type: "code",
      source_file: `src/file_${i}.ts`,
    });
  }
  for (let i = 0; i < nodeCount - 1; i++) {
    G.addEdge(`node_${i}`, `node_${i + 1}`, { relation: "imports", confidence: "EXTRACTED" });
  }
  return G;
}

// ---------------------------------------------------------------------------
// Contract suite
// ---------------------------------------------------------------------------

describeGraphStoreContract("SpannerGraphStore (fake driver)", async () => {
  const state = freshState();
  return makeSpannerStore(state, { namespace: `contract_${Date.now()}` });
});

// ---------------------------------------------------------------------------
// Batching — insertOrUpdate (Table.upsert)
// ---------------------------------------------------------------------------

describe("Spanner adapter: batched insertOrUpdate", () => {
  it("batches 1200 nodes into 500/500/200 with batchSize 500", async () => {
    const state = freshState();
    const G = largeGraph(1200);
    const store = await makeSpannerStore(state, { namespace: "batch_test" });

    await store.pushGraph(G, new Map(), { batchSize: 500 });
    await store.close();

    const nodeBatches = state.upserts.filter((u) => u.table === "engram_nodes");
    expect(nodeBatches).toHaveLength(3);
    expect(nodeBatches[0].rows.length).toBe(500);
    expect(nodeBatches[1].rows.length).toBe(500);
    expect(nodeBatches[2].rows.length).toBe(200);
    expect(totalUpsertRows(state, "engram_nodes")).toBe(1200);
  });

  it("batches 1199 edges with batchSize 500", async () => {
    const state = freshState();
    const G = largeGraph(1200);
    const store = await makeSpannerStore(state, { namespace: "batch_edge_test" });

    await store.pushGraph(G, new Map(), { batchSize: 500 });
    await store.close();

    const edgeBatches = state.upserts.filter((u) => u.table === "engram_edges");
    expect(edgeBatches.length).toBeGreaterThan(0);
    expect(totalUpsertRows(state, "engram_edges")).toBe(1199);
  });

  it("uses the default batch size of 500 when unspecified", async () => {
    const state = freshState();
    const G = largeGraph(600);
    const store = await makeSpannerStore(state, { namespace: "default_batch" });

    await store.pushGraph(G, new Map());
    await store.close();

    const nodeBatches = state.upserts.filter((u) => u.table === "engram_nodes");
    expect(nodeBatches).toHaveLength(2); // ceil(600/500)
  });

  it("upsert rows carry the namespace column", async () => {
    const state = freshState();
    const { G, communities } = contractFixture();
    const store = await makeSpannerStore(state, { namespace: "ns_column" });

    await store.pushGraph(G, communities);
    await store.close();

    for (const batch of state.upserts) {
      for (const row of batch.rows) {
        expect(row.namespace).toBe("ns_column");
      }
    }
  });
});

// ---------------------------------------------------------------------------
// Schema ensure-exists
// ---------------------------------------------------------------------------

describe("Spanner adapter: schema ensure-exists", () => {
  it("issues updateSchema with the namespaced tables and property graph on push", async () => {
    const state = freshState();
    const { G, communities } = contractFixture();
    const store = await makeSpannerStore(state, { namespace: "schema_test" });

    await store.pushGraph(G, communities);
    await store.close();

    expect(state.schemaUpdates.length).toBeGreaterThan(0);
    const flat = state.schemaUpdates.flat().join("\n");
    expect(flat).toContain("CREATE TABLE engram_nodes");
    expect(flat).toContain("CREATE TABLE engram_edges");
    expect(flat).toContain("CREATE TABLE engram_meta");
    expect(flat).toContain("CREATE PROPERTY GRAPH engram");
    // Namespaced primary keys
    expect(flat).toContain("PRIMARY KEY (namespace, id)");
    expect(flat).toContain("PRIMARY KEY (namespace, source_id, target_id, relation)");
  });

  it("ensures schema only once across multiple pushes", async () => {
    const state = freshState();
    const { G, communities } = contractFixture();
    const store = await makeSpannerStore(state, { namespace: "schema_once" });

    await store.pushGraph(G, communities);
    await store.pushGraph(G, communities);
    await store.close();

    expect(state.schemaUpdates).toHaveLength(1);
  });

  it("swallows an already-exists schema error", async () => {
    const state = freshState();
    const { G, communities } = contractFixture();
    const { createSpannerGraphStore } = await import("../src/storage/spanner.js");
    const mod = makeFakeSpannerModule(state);
    // Override updateSchema to throw ALREADY_EXISTS.
    const realModule = mod as unknown as {
      Spanner: new () => { instance(): { database(): { updateSchema(s: string[]): Promise<unknown> } } };
    };
    const proto = realModule.Spanner;
    const store = await createSpannerGraphStore(
      { project: "p", instance: "i", database: "d", namespace: "exists_ns" },
      {
        driverModule: {
          Spanner: class {
            instance() {
              return {
                database() {
                  return {
                    updateSchema() {
                      return Promise.reject(new Error("Table engram_nodes already exists"));
                    },
                    table() {
                      return { upsert: () => Promise.resolve({}) };
                    },
                    run() {
                      return Promise.resolve([[]]);
                    },
                    runPartitionedUpdate() {
                      return Promise.resolve([0]);
                    },
                    close() {
                      return Promise.resolve();
                    },
                  };
                },
              };
            }
            close() {
              return Promise.resolve();
            }
          },
        },
      },
    );
    void proto;

    await expect(store.pushGraph(G, communities)).resolves.toBeDefined();
    await store.close();
  });
});

// ---------------------------------------------------------------------------
// Mode: merge vs replace
// ---------------------------------------------------------------------------

describe("Spanner adapter: merge mode", () => {
  it("uses insertOrUpdate and issues no DELETE in merge mode (default)", async () => {
    const state = freshState();
    const { G, communities } = contractFixture();
    const store = await makeSpannerStore(state, { namespace: "merge_ns" });

    await store.pushGraph(G, communities, { mode: "merge" });
    await store.close();

    expect(state.upserts.length).toBeGreaterThan(0);
    expect(state.partitionedUpdates.filter((p) => p.sql.includes("DELETE"))).toHaveLength(0);
  });

  it("default mode is merge", async () => {
    const state = freshState();
    const { G, communities } = contractFixture();
    const store = await makeSpannerStore(state, { namespace: "default_merge" });

    await store.pushGraph(G, communities);
    await store.close();

    expect(state.partitionedUpdates.filter((p) => p.sql.includes("DELETE"))).toHaveLength(0);
  });
});

describe("Spanner adapter: replace mode", () => {
  it("deletes namespace rows before loading (delete-then-load)", async () => {
    const state = freshState();
    const { G, communities } = contractFixture();
    const store = await makeSpannerStore(state, { namespace: "replace_ns" });

    await store.pushGraph(G, communities, { mode: "replace" });
    await store.close();

    const nodeDelete = state.partitionedUpdates.find(
      (p) => p.sql.includes("DELETE FROM engram_nodes") && p.sql.includes("namespace"),
    );
    const edgeDelete = state.partitionedUpdates.find(
      (p) => p.sql.includes("DELETE FROM engram_edges") && p.sql.includes("namespace"),
    );
    expect(nodeDelete).toBeDefined();
    expect(edgeDelete).toBeDefined();
    expect(nodeDelete!.params?.ns).toBe("replace_ns");
    // Deletes carry no node upserts before them.
    expect(state.upserts.length).toBeGreaterThan(0);
  });

  it("does not delete in merge mode", async () => {
    const state = freshState();
    const { G, communities } = contractFixture();
    const store = await makeSpannerStore(state, { namespace: "no_delete" });

    await store.pushGraph(G, communities, { mode: "merge" });
    await store.close();

    expect(state.partitionedUpdates).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// GraphifyMeta stamping + read-back
// ---------------------------------------------------------------------------

describe("Spanner adapter: snapshot meta", () => {
  it("upserts an engram_meta row on push", async () => {
    const state = freshState();
    const { G, communities } = contractFixture();
    const store = await makeSpannerStore(state, { namespace: "meta_test" });

    await store.pushGraph(G, communities);
    await store.close();

    const metaUpsert = state.upserts.find((u) => u.table === "engram_meta");
    expect(metaUpsert).toBeDefined();
    const row = metaUpsert!.rows[0];
    expect(row.namespace).toBe("meta_test");
    expect(typeof row.topology_signature).toBe("string");
    expect((row.topology_signature as string).length).toBeGreaterThan(0);
    expect(typeof row.pushed_at).toBe("string");
    expect(typeof row.tool_version).toBe("string");
  });

  it("readSnapshotMeta returns undefined before any push", async () => {
    const state = freshState();
    const store = await makeSpannerStore(state, { namespace: "meta_fresh" });

    const meta = await store.readSnapshotMeta();
    await store.close();
    expect(meta).toBeUndefined();
  });

  it("readSnapshotMeta queries engram_meta when no local cache exists", async () => {
    const state = freshState();
    state.metaRows = [
      { topology_signature: "n=1;e=0;x|", pushed_at: "2026-06-11T00:00:00.000Z", tool_version: "9.9.9" },
    ];
    const store = await makeSpannerStore(state, { namespace: "meta_read" });

    const meta = await store.readSnapshotMeta();
    await store.close();

    const readQuery = state.queries.find(
      (q) => q.sql.includes("engram_meta") && q.sql.includes("SELECT"),
    );
    expect(readQuery).toBeDefined();
    expect(meta).toBeDefined();
    expect(meta!.topologySignature).toBe("n=1;e=0;x|");
    expect(meta!.toolVersion).toBe("9.9.9");
  });
});

// ---------------------------------------------------------------------------
// Legacy database refusal
// ---------------------------------------------------------------------------

describe("Spanner adapter: legacy database refusal", () => {
  it.each([
    ["engram_nodes", "graphify_nodes"],
    ["graphify_nodes", "graphify_edges", "graphify_meta"],
    ["graphify_edges"],
    ["GRAPHIFY_META"],
  ].map((names) => ({ names })))("rejects old table names ($names)", async ({ names }) => {
    const { resolveSpannerTables } = await import("../src/storage/spanner.js");
    expect(() => resolveSpannerTables(names)).toThrow(/Spanner.*graphify_/i);
  });

  it.each([{ names: [] }, { names: ["engram_nodes", "engram_edges", "engram_meta"] }])(
    "resolves current names in an empty or current database",
    async ({ names }) => {
      const { resolveSpannerTables } = await import("../src/storage/spanner.js");
      expect(resolveSpannerTables(names)).toEqual({
        node: "engram_nodes", edge: "engram_edges", meta: "engram_meta",
        propertyGraph: "engram", legacy: false,
      });
    },
  );

  it.each([
    { existingTables: ["graphify_nodes", "graphify_edges", "graphify_meta"] },
    { existingTables: ["engram_nodes", "graphify_meta"] },
    { existingTables: ["graphify_edges"] },
    { existingTables: [], propertyGraphs: ["graphify"] },
  ])("refuses legacy objects before an ordinary operation: %j", async (catalog) => {
    const state = Object.assign(freshState(), catalog);
    const { G, communities } = contractFixture();
    const store = await makeSpannerStore(state);
    try {
      await expect(store.verifyConnection()).rejects.toThrow(/Spanner.*graphify/i);
      await expect(store.readSnapshotMeta()).rejects.toThrow(/Spanner.*graphify/i);
      await expect(store.pushGraph(G, communities, { mode: "replace" })).rejects.toThrow(/Spanner.*graphify/i);
      await expect(store.pushGraph(G, communities, { dryRun: true })).rejects.toThrow(/Spanner.*graphify/i);
      await expect(store.clear({ force: true })).rejects.toThrow(/Spanner.*graphify/i);
      await expect(store.query!("SELECT 123")).rejects.toThrow(/Spanner.*graphify/i);
      expect(state.queries.every(({ sql }) => sql.includes("INFORMATION_SCHEMA"))).toBe(true);
      expect(state.upserts).toEqual([]);
      expect(state.schemaUpdates).toEqual([]);
      expect(state.partitionedUpdates).toEqual([]);
    } finally {
      await store.close();
    }
  });

  it("fails closed on catalog errors and retries after the error clears", async () => {
    const state = freshState();
    state.catalogError = new Error("catalog unavailable");
    const store = await makeSpannerStore(state);
    try {
      await expect(store.readSnapshotMeta()).rejects.toThrow("catalog unavailable");
      delete state.catalogError;
      await expect(store.verifyConnection()).resolves.toBeUndefined();
    } finally {
      await store.close();
    }
  });
});

// ---------------------------------------------------------------------------
// dryRun
// ---------------------------------------------------------------------------

describe("Spanner adapter: dryRun", () => {
  it("returns correct counts but performs no schema/mutation/delete", async () => {
    const state = freshState();
    const { G, communities } = contractFixture();
    const store = await makeSpannerStore(state, { namespace: "dry_run" });

    const result = await store.pushGraph(G, communities, { dryRun: true });
    await store.close();

    expect(result.nodes).toBe(G.order);
    expect(result.edges).toBe(G.size);
    expect(state.upserts).toHaveLength(0);
    expect(state.schemaUpdates).toHaveLength(0);
    expect(state.partitionedUpdates).toHaveLength(0);
  });

  it("dryRun after a real push leaves snapshot meta unchanged", async () => {
    const state = freshState();
    const { G, communities } = contractFixture();
    const altG = new Graph();
    altG.addNode("x", { label: "X", node_type: "code", source_file: "x.ts" });
    const store = await makeSpannerStore(state, { namespace: "dry_after_real" });

    await store.pushGraph(G, communities);
    const before = await store.readSnapshotMeta();

    await store.pushGraph(altG, new Map(), { dryRun: true });
    const after = await store.readSnapshotMeta();
    await store.close();

    expect(after?.topologySignature).toBe(before?.topologySignature);
  });
});

// ---------------------------------------------------------------------------
// clear() — force-gated
// ---------------------------------------------------------------------------

describe("Spanner adapter: clear", () => {
  it("refuses clear without force", async () => {
    const state = freshState();
    const store = await makeSpannerStore(state, { namespace: "clear_ns" });

    await expect((store.clear as Function)()).rejects.toThrow(/force/i);
    await store.close();
  });

  it("clears namespace rows with force across all three tables", async () => {
    const state = freshState();
    const { G, communities } = contractFixture();
    const store = await makeSpannerStore(state, { namespace: "clear_force" });

    await store.pushGraph(G, communities);
    state.partitionedUpdates.length = 0;

    await (store.clear as Function)({ force: true });
    await store.close();

    const tables = state.partitionedUpdates
      .filter((p) => p.sql.includes("DELETE FROM"))
      .map((p) => p.sql);
    expect(tables.some((s) => s.includes("engram_nodes"))).toBe(true);
    expect(tables.some((s) => s.includes("engram_edges"))).toBe(true);
    expect(tables.some((s) => s.includes("engram_meta"))).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// query() passthrough
// ---------------------------------------------------------------------------

describe("Spanner adapter: query passthrough", () => {
  it("runs a GQL/SQL statement and returns the backend result", async () => {
    const state = freshState();
    const store = await makeSpannerStore(state, { namespace: "query_ns" });

    await store.query!("SELECT * FROM graphify_nodes LIMIT 1");
    await store.close();

    const q = state.queries.find((s) => s.sql.includes("SELECT * FROM graphify_nodes"));
    expect(q).toBeDefined();
  });

  it("forwards a named-parameter bag", async () => {
    const state = freshState();
    const store = await makeSpannerStore(state, { namespace: "query_params" });

    await store.query!("SELECT * FROM graphify_nodes WHERE id = @id", { id: "alpha" });
    await store.close();

    const q = state.queries.find((s) => s.sql.includes("WHERE id = @id"));
    expect(q).toBeDefined();
    expect(q!.params?.id).toBe("alpha");
  });
});

// ---------------------------------------------------------------------------
// close()
// ---------------------------------------------------------------------------

describe("Spanner adapter: close", () => {
  it("closes the database (and client) handle", async () => {
    const state = freshState();
    const store = await makeSpannerStore(state);

    await store.close();
    expect(state.databaseClosed).toBe(true);
  });

  it("is safe to call close() multiple times", async () => {
    const state = freshState();
    const store = await makeSpannerStore(state);

    await store.close();
    await expect(store.close()).resolves.toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// Registry + missing-driver error + capabilities
// ---------------------------------------------------------------------------

describe("Spanner adapter: registry and driver loading", () => {
  it("is registered with id 'spanner'", async () => {
    const { listGraphStoreIds } = await import("../src/storage/registry.js");
    expect(listGraphStoreIds()).toContain("spanner");
  });

  it("throws an actionable error when the driver package is missing", async () => {
    const { resolveGraphStore, registerGraphStoreFactory } = await import(
      "../src/storage/registry.js"
    );
    registerGraphStoreFactory({
      id: "spanner-missing-driver-test",
      requiredPackage: "@google-cloud/spanner-does-not-exist-xyzzy",
      async create() {
        throw new Error("should not be called");
      },
    });

    await expect(
      resolveGraphStore("spanner-missing-driver-test", {
        instance: "i",
        database: "d",
      }),
    ).rejects.toThrow(/host must inject @google-cloud\/spanner-does-not-exist-xyzzy via deps.driverModule/i);
  });
});

describe("Spanner adapter: capabilities", () => {
  it("exposes id=spanner and capabilities including query=true", async () => {
    const state = freshState();
    const store = await makeSpannerStore(state);

    expect(store.id).toBe("spanner");
    expect(store.capabilities.push).toBe(true);
    expect(store.capabilities.query).toBe(true);
    expect(store.capabilities.clear).toBe(true);
    expect(store.capabilities.snapshotMeta).toBe(true);
    await store.close();
  });
});

// ---------------------------------------------------------------------------
// Live suite — gated on SPANNER_EMULATOR_HOST
// ---------------------------------------------------------------------------

describe.skipIf(!process.env.SPANNER_EMULATOR_HOST)(
  "Spanner adapter: live round-trip (emulator)",
  () => {
    const project = process.env.ENGRAM_SPANNER_PROJECT ?? "test-project";
    const instance = process.env.ENGRAM_SPANNER_INSTANCE ?? "test-instance";
    const database = process.env.ENGRAM_SPANNER_DATABASE ?? "test-database";
    const namespace = `graphify_test_${Date.now()}`;

    it("push → readSnapshotMeta → clear round-trip against the emulator", async () => {
      const { createSpannerGraphStore } = await import("../src/storage/spanner.js");
      const spannerDriver = await import("@google-cloud/spanner");
      const store = await createSpannerGraphStore({
        project,
        instance,
        database,
        namespace,
      }, { driverModule: spannerDriver });
      const { G, communities } = contractFixture();

      try {
        await store.verifyConnection();

        const result = await store.pushGraph(G, communities, { mode: "replace" });
        expect(result.nodes).toBe(G.order);
        expect(result.edges).toBe(G.size);

        const meta = await store.readSnapshotMeta();
        expect(meta).toBeDefined();
        expect(meta!.topologySignature.length).toBeGreaterThan(0);

        await (store.clear as Function)({ force: true });
        expect(await store.readSnapshotMeta()).toBeUndefined();
      } finally {
        await store.close();
      }
    });
  },
);


import { edge as mlEdge, multiGraph as mlGraph, observation as mlObservation } from "./helpers/multi-links.js";
describe("L0-S mirror singleton diagnostics",()=>{
 it("M3-two-singleton-pushes-each-warn",async()=>{

  const state=freshState(),store=await makeSpannerStore(state);

  try {
   const results=[];
   for(const loc of ["L1","L2"]){
    const e=mlEdge({source_location:loc,confidence_score:1});
    results.push(await store.pushGraph(mlGraph([{...e,evidence_observations:[mlObservation(e)]}]),new Map(),{mode:"merge"}));
   }

   const saved=state.upserts.filter(s=>s.table.endsWith("edges")).flatMap(s=>s.rows).map(r=>JSON.parse(r.props as string));

   expect(saved).toHaveLength(2);
   expect(saved.map(p=>p.source_location)).toEqual(["L1","L2"]);
   for(const props of saved){expect(props.confidence_score).toBe(1);expect(props.evidence_observations).toBeUndefined();expect(Object.values(props).every(v=>v===null||typeof v!=="object")).toBe(true);}
   for(const result of results){expect(result.edges).toBe(1);expect(result.warnings.join(" ")).toMatch(/spanner.*1.*observations not persisted|spanner.*observations not persisted.*1/i);}
  } finally {await store.close();}
 });
});
