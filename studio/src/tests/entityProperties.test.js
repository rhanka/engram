import { describe, expect, it } from "vitest";
import { entityProperties } from "../lib/entityProperties.js";

describe("entityProperties", () => {
  it("keeps attribute and top-level order and derives each label from its key", () => {
    expect(entityProperties({
      repository: "invented/lantern",
      id: "lantern",
      attributes: { release_role: "worker", enabled: false, retry_count: 0, status: "ready" },
      version: "1.2.3",
      path: "modules/lantern",
    })).toEqual([
      { label: "release role", lines: ["worker"] },
      { label: "enabled", lines: [false] },
      { label: "retry count", lines: [0] },
      { label: "status", lines: ["ready"] },
      { label: "repository", lines: ["invented/lantern"] },
      { label: "version", lines: ["1.2.3"] },
      { label: "path", lines: ["modules/lantern"] },
    ]);
  });

  it("omits the panel, layout, grouping and citation fields consumed by Studio", () => {
    const usedFields = [
      "id", "label", "title", "name", "node_type", "type", "kind", "file_type",
      "community", "community_name", "status", "confidence", "source_file", "source_location",
      "description", "rationale", "citations", "citation_count", "x", "y", "fx", "fy", "fixed",
      "weight", "shape", "group", "fill", "border", "forceBoxLabel", "t", "t_end",
      "activity", "activity_score", "change_count", "churn", "git_churn", "registry_record_id",
      "ontology_node_kind", "ontology_class_id", "community_node_kind", "community_key",
      "type_node_kind", "type_name", "collapsed", "hidden_node_count", "internal_edge_count",
    ];
    const record = Object.fromEntries(usedFields.map((key) => [key, "already used"]));
    expect(entityProperties({ ...record, attributes: {}, role: "worker" })).toEqual([
      { label: "role", lines: ["worker"] },
    ]);
  });

  it("formats lists and one level of object entries, skipping empty values", () => {
    expect(entityProperties({
      attributes: {
        tags: ["blue", null, "", " ", false, 0],
        mixed: ["blue", { shade: "dark" }, [1], {}, []],
        settings: {
          retry_count: 0, enabled: false, nested: { hidden: "value" }, list: [1],
          missing: null, blank: " ", empty_list: [], empty_object: {},
        },
        blank: " ", missing: null, empty_list: [], empty_object: {},
        empty_members: [null, "", []], empty_entries: { missing: null },
      },
    })).toEqual([
      { label: "tags", lines: ["blue, false, 0"] },
      { label: "mixed", lines: ["blue, …, …"] },
      { label: "settings", lines: ["retry count: 0", "enabled: false", "nested: …", "list: …"] },
    ]);
  });

  it("has no rows without a record and tolerates a non-object attributes field", () => {
    expect(entityProperties(null)).toEqual([]);
    expect(entityProperties({ attributes: ["old format"], role: "worker" })).toEqual([
      { label: "role", lines: ["worker"] },
    ]);
  });
});
