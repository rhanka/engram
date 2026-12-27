# External graph mirror migration

Run these steps as the database owner while Engram and older writers are stopped. Take a restorable backup first. `engram migrate-state` converts local project files. Database copying is an operator action.

## Neo4j

Run against the database selected by the Engram connection. Review counts before starting and record the namespace metadata. Check for missing namespaces, duplicate metadata in either label, already archived records and divergent current records.

```cypher
MATCH (m)
WHERE m:GraphifyMeta OR m:EngramMeta
RETURN m.namespace AS namespace,
       count(CASE WHEN m:GraphifyMeta THEN 1 END) AS legacy,
       count(CASE WHEN m:EngramMeta THEN 1 END) AS current;
```

```cypher
MATCH (old:GraphifyMeta)
OPTIONAL MATCH (current:EngramMeta {namespace: old.namespace})
RETURN old.namespace AS namespace, properties(old) AS legacy,
       properties(current) AS current, old.archived_namespace AS archiveKey;
```

Resolve null namespaces, duplicate records, any populated archive keys and any disagreement between the legacy and current properties before proceeding. Check that `EngramArchivedMeta` is available for these snapshots and that the legacy metadata nodes have no application relationships.

```cypher
MATCH (archived:EngramArchivedMeta)
RETURN archived.archived_namespace AS archiveKey, properties(archived) AS metadata;
```

```cypher
MATCH (old:GraphifyMeta)-[r]-(neighbor)
RETURN old.namespace AS namespace, type(r) AS relationship, labels(neighbor) AS neighborLabels;
```

Run the following two statements in a single write transaction. A node that already has both labels keeps its properties. For separate nodes the copy preserves the current record when the preflight confirmed it is identical, and archives the legacy node under an archive key outside the active namespace.

```cypher
MATCH (m:GraphifyMeta:EngramMeta)
REMOVE m:GraphifyMeta;
```

```cypher
MATCH (old:GraphifyMeta)
MERGE (current:EngramMeta {namespace: old.namespace})
ON CREATE SET current = properties(old)
SET old:EngramArchivedMeta, old.archived_namespace = old.namespace
REMOVE old:GraphifyMeta, old.namespace;
```

Compare the current records to the saved preflight results, including `topology_signature`, `pushed_at` and `tool_version`. Check that the count of `GraphifyMeta` nodes is zero, the graph node and relationship counts match per namespace, and the Engram connection can read the snapshot metadata before resuming writes.

## Cloud Spanner (GoogleSQL)

Copy into a new GoogleSQL database. Keep the source database, including its property graph, for rollback. The receiving database must contain only the current table and property-graph names. Give the Engram connection catalog visibility over the whole receiving database.

The statements below cover the namespaced live mirror. Check the actual source DDL before copying. A static export with no `namespace` column needs an explicit namespace assignment and verification before import. If a source database contains both generations, compare rows by primary key and resolve differing values before copying any data.

Create the receiving schema.

```sql
CREATE TABLE engram_nodes (
  namespace STRING(MAX) NOT NULL, id STRING(MAX) NOT NULL,
  label STRING(MAX), node_type STRING(MAX), community INT64, props JSON
) PRIMARY KEY (namespace, id);

CREATE TABLE engram_edges (
  namespace STRING(MAX) NOT NULL, source_id STRING(MAX) NOT NULL,
  target_id STRING(MAX) NOT NULL, relation STRING(MAX) NOT NULL,
  confidence STRING(MAX), props JSON
) PRIMARY KEY (namespace, source_id, target_id, relation);

CREATE TABLE engram_meta (
  namespace STRING(MAX) NOT NULL, topology_signature STRING(MAX),
  pushed_at STRING(MAX), tool_version STRING(MAX)
) PRIMARY KEY (namespace);
```

Read each source table. Use a single read-only snapshot while the source writers are stopped.

```sql
SELECT namespace, id, label, node_type, community, props FROM graphify_nodes;
SELECT namespace, source_id, target_id, relation, confidence, props FROM graphify_edges;
SELECT namespace, topology_signature, pushed_at, tool_version FROM graphify_meta;
```

Bind each source row to its matching destination DML statement. Preserve SQL NULL, JSON values and full INT64 precision. Batch within Spanner transaction limits. On a retry, compare rows already present by primary key and skip a row only when all its stored values agree with the source.

```sql
INSERT INTO engram_nodes (namespace, id, label, node_type, community, props)
VALUES (@namespace, @id, @label, @node_type, @community, @props);

INSERT INTO engram_edges (namespace, source_id, target_id, relation, confidence, props)
VALUES (@namespace, @source_id, @target_id, @relation, @confidence, @props);

INSERT INTO engram_meta (namespace, topology_signature, pushed_at, tool_version)
VALUES (@namespace, @topology_signature, @pushed_at, @tool_version);
```

Create the destination graph with namespace-scoped vertex and edge keys.

Compare the source graph's labels and projected properties to the definition below. Carry over any additional properties, including their expressions and aliases, and any backing columns the expressions use. Compare representative source and destination graph queries for these properties before switching databases.

```sql
CREATE PROPERTY GRAPH engram
  NODE TABLES (
    engram_nodes KEY (namespace, id) LABEL node
    PROPERTIES (label, node_type, community)
  )
  EDGE TABLES (
    engram_edges KEY (namespace, source_id, target_id, relation)
    SOURCE KEY (namespace, source_id) REFERENCES engram_nodes (namespace, id)
    DESTINATION KEY (namespace, target_id) REFERENCES engram_nodes (namespace, id)
    LABEL edge PROPERTIES (relation, confidence)
  );
```

Compare counts, primary keys and values across all three tables by namespace. Check the destination metadata signature, date and tool version against the source and query the `engram` graph before switching `ENGRAM_SPANNER_DATABASE`. Keep the original namespace explicit if it was derived from the former database name.

## PostgreSQL

The native graph mirror has used `graph_nodes`, `graph_edges` and `graph_meta` since its introduction. Its later additions use `graph_group_counts`, `graph_positions` and `graph_tombstones`. The vector projection uses `graph_embeddings`. Keep the configured schema, search path and `city_slug` when reconnecting to an existing mirror. A historically selected schema or partition name is operator data. The local `latest.json` uses the Engram state path.
