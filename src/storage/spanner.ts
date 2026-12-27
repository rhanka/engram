import { legacySpannerNames } from "../legacy-state-names.js";
import { assertionIdentityOf, edgeKey } from "../graph.js";
import { assertSupportedGraphFormat } from "../graph.js";
import { mirrorObservationWarnings } from "./mirror-diagnostics.js";

export function spannerPushWarningsPrepared(G: Graph): string[] {
  return mirrorObservationWarnings(G, "spanner");
}
import { requireHostDriver } from "./host-driver.js";
/**
 * Spanner GraphStore adapter (SPEC_STORAGE_BACKENDS.md, "Spanner Graph").
 *
 * Live-push mirror of an Engram graph into Cloud Spanner via batched
 * `insertOrUpdate` mutations (the Table.upsert primitive). The driver
 * (`@google-cloud/spanner`) is NEVER imported statically: it is always
 * supplied by the host through `deps.driverModule`. Importing this module evaluates no driver.
 *
 * The adapter checks for legacy table and graph names before using the
 * `engram_*` tables. It uses a `namespace` column and namespaced
 * primary keys for multi-project isolation, mirroring the neo4j namespace
 * model, plus a snapshot-meta row carrying the snapshot signature for
 * staleness detection. User tables are never renamed or dropped.
 *
 * `pushGraph` IS the upsert primitive: mode "merge" is a native insertOrUpdate;
 * mode "replace" deletes the namespace rows first, then loads.
 */
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import type Graph from "graphology";
import { engramEnv } from "../env.js";

import type {
  GraphPushOptions,
  GraphPushResult,
  GraphStore,
  GraphStoreConfig,
  GraphStoreSnapshotMeta,
  StoreTestDeps,
} from "./types.js";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Current (Engram) Spanner table names — used for all new writes. */
export const SPANNER_NODE_TABLE = "engram_nodes";
export const SPANNER_EDGE_TABLE = "engram_edges";
export const SPANNER_META_TABLE = "engram_meta";
export const SPANNER_PROPERTY_GRAPH = "engram";
/** Historical Spanner names, exposed for migration diagnostics. */
export const LEGACY_SPANNER_NODE_TABLE = legacySpannerNames.node;
export const LEGACY_SPANNER_EDGE_TABLE = legacySpannerNames.edge;
export const LEGACY_SPANNER_META_TABLE = legacySpannerNames.meta;
export const LEGACY_SPANNER_PROPERTY_GRAPH = legacySpannerNames.propertyGraph;

export interface SpannerTableNames {
  node: string;
  edge: string;
  meta: string;
  propertyGraph: string;
  /** Kept for callers constructing their own DDL descriptions. */
  legacy: boolean;
}

const ENGRAM_SPANNER_TABLES: SpannerTableNames = {
  node: SPANNER_NODE_TABLE,
  edge: SPANNER_EDGE_TABLE,
  meta: SPANNER_META_TABLE,
  propertyGraph: SPANNER_PROPERTY_GRAPH,
  legacy: false,
};

const legacyTableNames = [LEGACY_SPANNER_NODE_TABLE, LEGACY_SPANNER_EDGE_TABLE, LEGACY_SPANNER_META_TABLE];
const legacyObjectNames = new Set<string>([...legacyTableNames, LEGACY_SPANNER_PROPERTY_GRAPH]);

/** Return current names or refuse a database that contains a legacy table or graph. */
export function resolveSpannerTables(existingTableNames: Iterable<string>): SpannerTableNames {
  for (const name of existingTableNames) {
    if (legacyObjectNames.has(name.toLowerCase())) {
      throw new Error(`Spanner has legacy object '${name}'. Copy its data to the Engram schema first. See docs/operations/storage-name-migration.md.`);
    }
  }
  return { ...ENGRAM_SPANNER_TABLES };
}

async function assertCurrentSpannerSchema(database: SpannerDatabase): Promise<void> {
  const result = await database.run({
    sql: `SELECT TABLE_NAME AS name FROM INFORMATION_SCHEMA.TABLES
          WHERE LOWER(TABLE_NAME) IN UNNEST(@tableNames)
          UNION ALL
          SELECT PROPERTY_GRAPH_NAME AS name FROM INFORMATION_SCHEMA.PROPERTY_GRAPHS
          WHERE LOWER(PROPERTY_GRAPH_NAME) IN UNNEST(@graphNames)`,
    params: { tableNames: legacyTableNames, graphNames: [LEGACY_SPANNER_PROPERTY_GRAPH] },
    json: true,
  });
  const rows = Array.isArray(result) ? result[0] : undefined;
  if (!Array.isArray(rows) || rows.some((row) => typeof row?.name !== "string")) {
    throw new Error("Spanner catalog check returned an invalid result.");
  }
  resolveSpannerTables(rows.map((row) => row.name));
}

/** Schema columns lifted into typed Spanner columns; the rest go into props. */
const NODE_SCHEMA_COLS = ["id", "label", "node_type", "community"];
const EDGE_SCHEMA_COLS = ["source_id", "target_id", "relation", "confidence"];

/**
 * Default rows committed per mutation batch. Spanner caps a single commit at
 * ~40000 mutations (rows × mutated columns), so 500 rows × ≤6 columns stays
 * comfortably under the limit.
 */
const DEFAULT_BATCH_SIZE = 500;

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

function moduleDir(): string {
  if (typeof __dirname === "string") return __dirname;
  return dirname(fileURLToPath(import.meta.url));
}

function resolveToolVersion(): string {
  const baseDir = moduleDir();
  for (const rel of [join("..", ".."), ".."]) {
    try {
      const pkg = JSON.parse(
        readFileSync(join(baseDir, rel, "package.json"), "utf-8"),
      ) as { name?: string; version?: string };
      if ((pkg.name === "@sentropic/engram" || pkg.name === "@sentropic/graphify") && pkg.version) return pkg.version;
    } catch {
      /* try the next layout */
    }
  }
  return "unknown";
}

/** Build a node community map: nodeId → community index. */
function buildNodeCommunityMap(communities: Map<number, string[]>): Map<string, number> {
  const result = new Map<string, number>();
  for (const [cid, nodes] of communities) {
    for (const n of nodes) result.set(n, cid);
  }
  return result;
}

/** Compute a topology signature from a Graphology graph (mirrors export.ts/neo4j logic). */
function computeTopologySignature(G: Graph): string {
  const nodeIds: string[] = [];
  G.forEachNode((nodeId) => nodeIds.push(nodeId));
  nodeIds.sort();

  const edges: string[] = [];
  G.forEachEdge((_edgeKey, data, source, target) => {
    const { src, tgt, relation } = assertionIdentityOf(source, target, data);
    edges.push(edgeKey(src, tgt, relation));
  });
  edges.sort();

  return `topo/2;n=${nodeIds.length};e=${edges.length};${JSON.stringify(nodeIds)}|${edges.join(";")}`;
}

/** Derive a backend-safe namespace from a project/instance/database triple. */
function deriveNamespace(config: GraphStoreConfig): string {
  const raw =
    config.namespace ??
    config.citySlug ??
    config.database ??
    config.instance ??
    config.project ??
    "graphify";
  return raw.replace(/[^A-Za-z0-9_]/g, "_") || "graphify";
}

/** Extract only scalar properties (string/number/boolean) from an attribute map. */
function scalarProps(
  data: Record<string, unknown>,
): Record<string, string | number | boolean> {
  const props: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(data)) {
    if (
      typeof value === "string" ||
      typeof value === "number" ||
      typeof value === "boolean"
    ) {
      props[key] = value;
    }
  }
  return props;
}

/** Serialise the non-schema attributes into a JSON-stringifiable props bag. */
function buildPropsBag(
  attrs: Record<string, unknown>,
  omit: string[],
): Record<string, unknown> {
  const props: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(attrs)) {
    if (!omit.includes(k)) props[k] = v;
  }
  return props;
}

/** Chunk an array into subarrays of at most `size` elements. */
function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  const safeSize = size > 0 ? size : DEFAULT_BATCH_SIZE;
  for (let i = 0; i < arr.length; i += safeSize) {
    out.push(arr.slice(i, i + safeSize));
  }
  return out;
}

/**
 * The namespaced live schema: the `toSpanner()` table shapes with a
 * `namespace` column prepended to each table's primary key, plus the snapshot
 * meta table — using the provided names (Engram by default). Returned as executable DDL statements (no SQL
 * comments) suitable for `database.updateSchema`.
 */
export function namespacedDdlStatements(tables: SpannerTableNames = ENGRAM_SPANNER_TABLES): string[] {
  const statements: string[] = [];

  statements.push(
    [
      `CREATE TABLE ${tables.node} (`,
      "  namespace STRING(MAX) NOT NULL,",
      "  id STRING(MAX) NOT NULL,",
      "  label STRING(MAX),",
      "  node_type STRING(MAX),",
      "  community INT64,",
      "  props JSON",
      ") PRIMARY KEY (namespace, id)",
    ].join("\n"),
  );

  statements.push(
    [
      `CREATE TABLE ${tables.edge} (`,
      "  namespace STRING(MAX) NOT NULL,",
      "  source_id STRING(MAX) NOT NULL,",
      "  target_id STRING(MAX) NOT NULL,",
      "  relation STRING(MAX) NOT NULL,",
      "  confidence STRING(MAX),",
      "  props JSON",
      ") PRIMARY KEY (namespace, source_id, target_id, relation)",
    ].join("\n"),
  );

  statements.push(
    [
      `CREATE TABLE ${tables.meta} (`,
      "  namespace STRING(MAX) NOT NULL,",
      "  topology_signature STRING(MAX),",
      "  pushed_at STRING(MAX),",
      "  tool_version STRING(MAX)",
      ") PRIMARY KEY (namespace)",
    ].join("\n"),
  );

  // Property graph projection over the resolved tables (mirrors the
  // file-export projection shape in export.ts).
  statements.push(
    [
      `CREATE PROPERTY GRAPH ${tables.propertyGraph}`,
      "  NODE TABLES (",
      `    ${tables.node}`,
      "      KEY (id)",
      "      LABEL node",
      "      PROPERTIES (label, node_type, community)",
      "  )",
      "  EDGE TABLES (",
      `    ${tables.edge}`,
      "      KEY (source_id, target_id, relation)",
      `      SOURCE KEY (source_id) REFERENCES ${tables.node} (id)`,
      `      DESTINATION KEY (target_id) REFERENCES ${tables.node} (id)`,
      "      LABEL edge",
      "      PROPERTIES (relation, confidence)",
      "  )",
    ].join("\n"),
  );

  return statements;
}

// ---------------------------------------------------------------------------
// Config + public types
// ---------------------------------------------------------------------------

export interface SpannerGraphStoreConfig extends GraphStoreConfig {
  /** GCP project id. Falls back to ENGRAM_SPANNER_PROJECT / ADC default. */
  project?: string;
  /** Spanner instance id. Falls back to ENGRAM_SPANNER_INSTANCE. */
  instance?: string;
  /** Spanner database id. Falls back to ENGRAM_SPANNER_DATABASE. */
  database?: string;
}

export interface SpannerClearOptions {
  namespace?: string;
  force?: boolean;
}

export interface SpannerGraphStore extends GraphStore {
  clear(options?: string | SpannerClearOptions): Promise<void>;
}

// ---------------------------------------------------------------------------
// Minimal structural types for the @google-cloud/spanner surface we use
// (no static import — real types come from the injected/imported module)
// ---------------------------------------------------------------------------

interface SpannerTable {
  upsert(rows: Array<Record<string, unknown>>): Promise<unknown>;
}

interface SpannerDatabase {
  updateSchema(statements: string[]): Promise<[{ promise(): Promise<unknown> }] | unknown>;
  table(name: string): SpannerTable;
  run(
    query: { sql: string; params?: Record<string, unknown>; json?: boolean },
  ): Promise<[Array<Record<string, unknown>>] | unknown>;
  runPartitionedUpdate?(
    query: { sql: string; params?: Record<string, unknown> },
  ): Promise<unknown>;
  close?(): Promise<unknown> | void;
}

interface SpannerInstance {
  database(id: string): SpannerDatabase;
}

interface SpannerClient {
  instance(id: string): SpannerInstance;
  close?(): Promise<unknown> | void;
}

interface SpannerModule {
  Spanner: new (options?: { projectId?: string }) => SpannerClient;
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

/**
 * Create a Spanner GraphStore. The driver module is supplied by the registry's
 * host injection through `deps.driverModule`. Authentication
 * uses Application Default Credentials (ADC) — there is no password by design.
 */
export async function createSpannerGraphStore(
  config: SpannerGraphStoreConfig,
  deps?: StoreTestDeps,
): Promise<SpannerGraphStore> {
  return createSpannerGraphStoreBody(config, deps, true);
}

/** Diagnostics-enabled mirror body, reserved for lot A activation. */
export async function createSpannerGraphStorePrepared(config: SpannerGraphStoreConfig, deps?: StoreTestDeps): Promise<SpannerGraphStore> {
  return createSpannerGraphStoreBody(config, deps, true);
}

async function createSpannerGraphStoreBody(config: SpannerGraphStoreConfig, deps: StoreTestDeps | undefined, emitWarnings: boolean): Promise<SpannerGraphStore> {
  const instanceId = config.instance ?? engramEnv("ENGRAM_SPANNER_INSTANCE");
  const databaseId = config.database ?? engramEnv("ENGRAM_SPANNER_DATABASE");
  if (!instanceId) {
    throw new Error(
      "spanner store requires an instance id (config.instance or ENGRAM_SPANNER_INSTANCE)",
    );
  }
  if (!databaseId) {
    throw new Error(
      "spanner store requires a database id (config.database or ENGRAM_SPANNER_DATABASE)",
    );
  }

  // The host supplies its driver; Engram never loads a backend package.
  const spannerMod = requireHostDriver("spanner", "@google-cloud/spanner", deps?.driverModule);

  const mod = (spannerMod.default ?? spannerMod) as Partial<SpannerModule>;
  const SpannerCtor = mod.Spanner;
  if (typeof SpannerCtor !== "function") {
    throw new Error(
      "store 'spanner' requires @google-cloud/spanner. Run: npm install @google-cloud/spanner",
    );
  }

  const projectId = config.project ?? engramEnv("ENGRAM_SPANNER_PROJECT");
  const client: SpannerClient = new SpannerCtor(
    projectId ? { projectId } : undefined,
  );
  const database = client.instance(instanceId).database(databaseId);

  const tables = ENGRAM_SPANNER_TABLES;
  const namespace = deriveNamespace(config);
  let closed = false;
  let schemaUpdate: Promise<void> | undefined;

  // Local snapshot cache: the fake driver in unit tests returns empty query
  // rows, so this is the read-back source there; against a real backend the
  // meta is also persisted as a snapshot-meta row and re-read from it.
  const localMeta = new Map<string, GraphStoreSnapshotMeta>();

  // -------------------------------------------------------------------------
  // Schema (ensure-exists, idempotent)
  // -------------------------------------------------------------------------

  function ensureSchema(): Promise<void> {
    return schemaUpdate ??= updateSchema().catch((error: unknown) => {
      schemaUpdate = undefined;
      throw error;
    });
  }

  async function updateSchema(): Promise<void> {
    try {
      const result = await database.updateSchema(namespacedDdlStatements(tables));
      // updateSchema returns [operation]; await its promise() when present so
      // the schema is committed before the first mutation.
      const op = Array.isArray(result) ? result[0] : undefined;
      if (op && typeof (op as { promise?: unknown }).promise === "function") {
        await (op as { promise(): Promise<unknown> }).promise();
      }
    } catch (err) {
      // Tables already existing is the expected idempotent case; only rethrow
      // genuine failures.
      const message = err instanceof Error ? err.message : String(err);
      if (!/already exists|duplicate/i.test(message)) {
        throw err;
      }
    }
  }

  // -------------------------------------------------------------------------
  // Row builders
  // -------------------------------------------------------------------------

  function buildNodeRows(
    G: Graph,
    communityMap: Map<string, number>,
  ): Array<Record<string, unknown>> {
    const rows: Array<Record<string, unknown>> = [];
    G.forEachNode((nodeId, attrs) => {
      const a = attrs as Record<string, unknown>;
      const community = communityMap.get(nodeId);
      rows.push({
        namespace,
        id: nodeId,
        label: typeof a.label === "string" ? a.label : nodeId,
        node_type:
          typeof a.node_type === "string"
            ? a.node_type
            : typeof a.file_type === "string"
              ? a.file_type
              : null,
        community: community ?? (typeof a.community === "number" ? a.community : null),
        props: JSON.stringify(buildPropsBag(scalarProps(a), NODE_SCHEMA_COLS)),
      });
    });
    return rows;
  }

  function buildEdgeRows(G: Graph): Array<Record<string, unknown>> {
    const rows: Array<Record<string, unknown>> = [];
    G.forEachEdge((_edgeKey, attrs, source, target) => {
      const a = attrs as Record<string, unknown>;
      rows.push({
        namespace,
        source_id: source,
        target_id: target,
        relation: typeof a.relation === "string" ? a.relation : "RELATES_TO",
        confidence: typeof a.confidence === "string" ? a.confidence : "EXTRACTED",
        props: JSON.stringify(buildPropsBag(scalarProps(a), EDGE_SCHEMA_COLS)),
      });
    });
    return rows;
  }

  // -------------------------------------------------------------------------
  // Mutation helpers
  // -------------------------------------------------------------------------

  async function upsertBatched(
    tableName: string,
    rows: Array<Record<string, unknown>>,
    batchSize: number,
  ): Promise<number> {
    const table = database.table(tableName);
    let count = 0;
    for (const batch of chunk(rows, batchSize)) {
      await table.upsert(batch);
      count += batch.length;
    }
    return count;
  }

  async function deleteNamespaceRows(tableName: string, ns: string): Promise<void> {
    const sql = `DELETE FROM ${tableName} WHERE namespace = @ns`;
    if (typeof database.runPartitionedUpdate === "function") {
      await database.runPartitionedUpdate({ sql, params: { ns } });
    } else {
      await database.run({ sql, params: { ns } });
    }
  }

  async function writeMeta(
    topologySignature: string,
    toolVersion: string,
  ): Promise<void> {
    const pushedAt = new Date().toISOString();
    await database.table(tables.meta).upsert([
      {
        namespace,
        topology_signature: topologySignature,
        pushed_at: pushedAt,
        tool_version: toolVersion,
      },
    ]);
    localMeta.set(namespace, {
      topologySignature,
      pushedAt,
      toolVersion,
    });
  }

  async function readMetaFromBackend(): Promise<GraphStoreSnapshotMeta | undefined> {
    const result = await database.run({
      sql: `SELECT topology_signature, pushed_at, tool_version FROM ${tables.meta} WHERE namespace = @ns LIMIT 1`,
      params: { ns: namespace },
      json: true,
    });
    const rows = Array.isArray(result) ? (result[0] as Array<Record<string, unknown>>) : undefined;
    const row = rows?.[0];
    if (!row) return undefined;
    const sig = row.topology_signature;
    if (typeof sig !== "string" || !sig) return undefined;
    return {
      topologySignature: sig,
      pushedAt: typeof row.pushed_at === "string" ? row.pushed_at : new Date().toISOString(),
      toolVersion: typeof row.tool_version === "string" ? row.tool_version : "unknown",
    };
  }

  // -------------------------------------------------------------------------
  // GraphStore implementation
  // -------------------------------------------------------------------------

  return {
    id: "spanner",
    capabilities: {
      push: true,
      query: true,
      clear: true,
      snapshotMeta: true,
    },

    async verifyConnection(): Promise<void> {
      await assertCurrentSpannerSchema(database);
    },

    async pushGraph(
      G: Graph,
      communities: Map<number, string[]>,
      options: GraphPushOptions = {},
    ): Promise<GraphPushResult> {
      assertSupportedGraphFormat(G.getAttributes(), "storage/spanner pushGraph");
      const start = Date.now();
      const batchSize = options.batchSize ?? DEFAULT_BATCH_SIZE;
      const mode = options.mode ?? "merge";
      const nodeCount = G.order;
      const edgeCount = G.size;

      await assertCurrentSpannerSchema(database);
      if (options.dryRun) {
        return {
          nodes: nodeCount,
          edges: edgeCount,
          warnings: [],
          durationMs: Date.now() - start,
        };
      }

      await ensureSchema();

      // replace = delete-then-load by namespace.
      if (mode === "replace") {
        await deleteNamespaceRows(tables.node, namespace);
        await deleteNamespaceRows(tables.edge, namespace);
      }

      const communityMap = buildNodeCommunityMap(communities);
      await upsertBatched(tables.node, buildNodeRows(G, communityMap), batchSize);
      await upsertBatched(tables.edge, buildEdgeRows(G), batchSize);

      await writeMeta(computeTopologySignature(G), resolveToolVersion());

      return {
        nodes: nodeCount,
        edges: edgeCount,
        warnings: emitWarnings ? spannerPushWarningsPrepared(G) : [],
        durationMs: Date.now() - start,
      };
    },

    async readSnapshotMeta(): Promise<GraphStoreSnapshotMeta | undefined> {
      await assertCurrentSpannerSchema(database);
      if (localMeta.has(namespace)) {
        return localMeta.get(namespace);
      }
      return readMetaFromBackend();
    },

    async clear(options?: string | SpannerClearOptions): Promise<void> {
      const opts = typeof options === "string" ? { namespace: options } : options ?? {};
      if (!opts.force) {
        throw new Error(
          `refusing to clear spanner namespace '${namespace}'; pass { force: true } to delete`,
        );
      }
      const targetNamespace = opts.namespace ?? namespace;
      await assertCurrentSpannerSchema(database);
      await deleteNamespaceRows(tables.node, targetNamespace);
      await deleteNamespaceRows(tables.edge, targetNamespace);
      await deleteNamespaceRows(tables.meta, targetNamespace);
      localMeta.delete(targetNamespace);
    },

    async query(
      statement: string,
      params?: unknown[] | Record<string, unknown>,
    ): Promise<unknown> {
      await assertCurrentSpannerSchema(database);
      const namedParams =
        params !== undefined && !Array.isArray(params)
          ? (params as Record<string, unknown>)
          : undefined;
      return database.run({ sql: statement, params: namedParams });
    },

    async close(): Promise<void> {
      if (closed) return;
      closed = true;
      if (typeof database.close === "function") {
        await database.close();
      }
      if (typeof client.close === "function") {
        await client.close();
      }
    },
  };
}
