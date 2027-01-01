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
      { label: "release role", value: "worker" },
      { label: "enabled", value: "false" },
      { label: "retry count", value: "0" },
      { label: "status", value: "ready" },
      { label: "repository", value: "invented/lantern" },
      { label: "version", value: "1.2.3" },
      { label: "path", value: "modules/lantern" },
    ]);
  });

  it("omits the panel, layout, grouping and citation fields consumed by Studio", () => {
    const usedFields = [
      "id", "label", "title", "name", "node_type", "type", "file_type",
      "community", "community_name", "status", "confidence", "source_file", "source_location",
      "description", "rationale", "citations", "citation_count", "x", "y", "fx", "fy", "fixed",
      "weight", "shape", "group", "fill", "border", "forceBoxLabel", "t", "t_end",
      "activity", "activity_score", "change_count", "churn", "git_churn", "registry_record_id",
      "ontology_node_kind", "ontology_class_id", "community_node_kind", "community_key",
      "type_node_kind", "type_name", "collapsed", "hidden_node_count", "internal_edge_count",
    ];
    const record = Object.fromEntries(usedFields.map((key) => [key, "already used"]));
    expect(entityProperties({ ...record, attributes: {}, role: "worker" })).toEqual([
      { label: "role", value: "worker" },
    ]);
  });

  it("omits top-level kind when it matches the resolved type", () => {
    expect(entityProperties({ type: " ", kind: " Component ", file_type: "code" })).toEqual([]);
    expect(entityProperties({ node_type: "Component", kind: " Component " })).toEqual([]);
    expect(entityProperties({ node_type: "Component", type: "worker", kind: "worker" })).toEqual([
      { label: "kind", value: "worker" },
    ]);
    expect(entityProperties({ type: "Component", kind: "worker", attributes: { kind: "detail" } })).toEqual([
      { label: "kind", value: "detail" },
      { label: "kind", value: "worker" },
    ]);
  });

  it("formats lists and one level of object entries, skipping empty values", () => {
    expect(entityProperties({
      attributes: {
        tags: ["blue", null, "", " ", false, 0],
        mixed: ["blue", { shade: "dark" }, [1], {}, []],
        settings: {
          retry_count: 0, enabled: false, nested: { hidden: "value" },
          list: [1, null, { hidden: "value" }, [2]],
          missing: null, blank: " ", empty_list: [], empty_object: {},
        },
        stages: { build: ["run-1", "run-2"], test: "unknown" },
        blank: " ", missing: null, empty_list: [], empty_object: {},
        empty_members: [null, "", []], empty_entries: { missing: null },
      },
    })).toEqual([
      { label: "tags", value: "blue, false, 0" },
      { label: "mixed", value: "blue, …, …" },
      { label: "settings", value: "retry count: 0\nenabled: false\nnested: …\nlist: 1, …, …" },
      { label: "stages", value: "build: run-1, run-2\ntest: unknown" },
    ]);
  });

  it("has no rows without a record and tolerates a non-object attributes field", () => {
    expect(entityProperties(null)).toEqual([]);
    expect(entityProperties({ attributes: ["old format"], role: "worker" })).toEqual([
      { label: "role", value: "worker" },
    ]);
  });
});
