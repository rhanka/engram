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
