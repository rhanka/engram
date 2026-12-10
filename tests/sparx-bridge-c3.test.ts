import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  GROUPING_MECHANISMS,
  LAYERS,
  LOSS_POLICIES,
  MAPPING_SCHEMA_ID,
  MappingError,
  attributeRuleSchema,
  datatypeRuleSchema,
  diagramRuleSchema,
  entityRuleSchema,
  groupingRuleSchema,
  lossPolicySchema,
  mappingSchema,
  parseMapping,
  relationRuleSchema,
  reverseRuleSchema,
} from "../src/sparx-bridge/mapping.js";

const HERE = dirname(fileURLToPath(import.meta.url));

function validMapping(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    version: 1,
    profiles: ["archimate@2"],
    entityRules: [
      {
        profile: "archimate@2",
        type: "business-object",
        eaType: "Object",
        stereotypeEx: "ArchiMate3::ArchiMate_BusinessObject",
        allowColumns: false,
      },
    ],
    relationRules: [
      {
        profile: "archimate@2",
        type: "association",
        eaType: "Association",
        stereotypeEx: "ArchiMate3::ArchiMate_Association",
        layer: "conceptual",
        orientation: "forward",
      },
      {
        profile: "archimate@2",
        type: "composition",
        eaType: "Composition",
        stereotypeEx: "ArchiMate3::ArchiMate_Composition",
        layer: "conceptual",
        orientation: "forward",
      },
    ],
    attributeRules: [
      { profile: "archimate@2", nativeProperty: "name", eaProperty: "Name", operation: "copy" },
    ],
    datatypeRules: [{ profile: "archimate@2", nativeType: "string", eaType: "VARCHAR" }],
    diagramRules: [
      { profile: "archimate@2", diagramType: "business-object-diagram", coordinates: "native" },
    ],
    groupingRules: [
      { profile: "archimate@2", mechanism: "element-parent-id", applicableTypes: ["business-object"] },
    ],
    reverseRules: [
      {
        profile: "archimate@2",
        eaType: "Object",
        stereotypeEx: "ArchiMate3::ArchiMate_BusinessObject",
        nativeType: "business-object",
      },
      {
        profile: "archimate@2",
        eaType: "Association",
        stereotypeEx: "ArchiMate3::ArchiMate_Association",
        layer: "conceptual",
        nativeType: "association",
      },
    ],
    lossPolicies: [{ subject: "Customer", policy: "lossless-required" }],
    conventionProfiles: ["conceptual-strict"],
    activeConventionProfile: "conceptual-strict",
    ...over,
  };
}

function codeOf(fn: () => unknown): string {
  try {
    fn();
  } catch (err) {
    expect(err).toBeInstanceOf(MappingError);
    return (err as MappingError).code;
  }
  throw new Error("expected MappingError, got success");
}

describe("sparx bridge C3 mapping configuration", () => {
  it("accepts a complete neutral mapping (Customer, Role, Contract)", () => {
    const m = parseMapping(validMapping());
    expect(m.version).toBe(1);
    expect(m.activeConventionProfile).toBe("conceptual-strict");
    expect(m.entityRules[0]?.type).toBe("business-object");
  });

  it("ambiguous_reverse_rule_refused", () => {
    const ambiguous = validMapping({
      reverseRules: [
        {
          profile: "archimate@2",
          eaType: "Object",
          stereotypeEx: "ArchiMate3::ArchiMate_BusinessObject",
          nativeType: "business-object",
        },
        {
          profile: "archimate@2",
          eaType: "Object",
          stereotypeEx: "ArchiMate3::ArchiMate_BusinessObject",
          nativeType: "business-actor",
        },
      ],
    });
    expect(codeOf(() => parseMapping(ambiguous))).toBe("ambiguous_reverse_mapping");
  });

  it("refuses a duplicated reverse rule claiming the same EA observation", () => {
    const dup = validMapping();
    const rules = dup["reverseRules"] as unknown[];
    dup["reverseRules"] = [...rules, rules[0]];
    expect(codeOf(() => parseMapping(dup))).toBe("ambiguous_reverse_mapping");
  });

  it("allows reverse rules discriminated by modelling layer", () => {
    const layered = validMapping({
      reverseRules: [
        {
          profile: "archimate@2",
          eaType: "Association",
          stereotypeEx: "ArchiMate3::ArchiMate_Association",
          layer: "conceptual",
          nativeType: "association",
        },
        {
          profile: "archimate@2",
          eaType: "Association",
          stereotypeEx: "ArchiMate3::ArchiMate_Association",
          layer: "logical",
          nativeType: "logical-association",
        },
      ],
    });
    expect(() => parseMapping(layered)).not.toThrow();
  });

  it("refuses forward entity rules that collide on the same EA type and stereotype", () => {
    const colliding = validMapping({
      entityRules: [
        {
          profile: "archimate@2",
          type: "business-object",
          eaType: "Object",
          stereotypeEx: "ArchiMate3::ArchiMate_BusinessObject",
          allowColumns: false,
        },
        {
          profile: "archimate@2",
          type: "business-actor",
          eaType: "Object",
          stereotypeEx: "ArchiMate3::ArchiMate_BusinessObject",
          allowColumns: false,
        },
      ],
    });
    expect(codeOf(() => parseMapping(colliding))).toBe("ambiguous_reverse_mapping");
  });

  it("refuses overriding the reserved engram.id identity tag", () => {
    const bad = validMapping({
      attributeRules: [
        { profile: "archimate@2", nativeProperty: "contractRef", eaProperty: "engram.id", operation: "copy" },
      ],
    });
    expect(codeOf(() => parseMapping(bad))).toBe("invalid_mapping");
  });

  it("refuses rejected grouping mechanisms and unknown mechanism names", () => {
    for (const mechanism of ["visual-containment", "tag-or-notes-mirror"]) {
      const bad = validMapping({
        groupingRules: [{ profile: "archimate@2", mechanism, applicableTypes: ["business-object"] }],
      });
      expect(codeOf(() => parseMapping(bad))).toBe("unsupported_grouping_membership");
    }
    const unknown = validMapping({
      groupingRules: [{ profile: "archimate@2", mechanism: "diagram-geometry", applicableTypes: ["business-object"] }],
    });
    expect(codeOf(() => parseMapping(unknown))).toBe("invalid_mapping");
  });

  it("requires an explicit declared active convention, with no implicit fallback", () => {
    expect(codeOf(() => parseMapping(validMapping({ activeConventionProfile: "permissive" })))).toBe("invalid_mapping");
    expect(codeOf(() => parseMapping(validMapping({ conventionProfiles: [] })))).toBe("invalid_mapping");
  });

  it("refuses unknown keys, arbitrary Automation API names and wrong versions", () => {
    expect(codeOf(() => parseMapping(validMapping({ automationProperty: "Element.ParentID = 0" })))).toBe(
      "invalid_mapping",
    );
    expect(codeOf(() => parseMapping(validMapping({ version: 2 })))).toBe("invalid_mapping");
    const badRule = validMapping();
    (badRule["entityRules"] as Record<string, unknown>[])[0] = {
      ...(badRule["entityRules"] as Record<string, unknown>[])[0],
      script: "return true",
    };
    expect(codeOf(() => parseMapping(badRule))).toBe("invalid_mapping");
  });

  it("published schema matches the runtime validator field sets and closed enumerations", () => {
    const raw = readFileSync(join(HERE, "../src/sparx-bridge/schema/mapping-v1.json"), "utf8");
    const schema = JSON.parse(raw) as Record<string, any>;
    expect(schema["$id"]).toBe(MAPPING_SCHEMA_ID);
    expect(schema["$id"]).toBe("urn:sentropic:engram:sparx-bridge:mapping:1");
    expect(schema["additionalProperties"]).toBe(false);
    expect(new Set(schema["required"] as string[])).toEqual(new Set(Object.keys(mappingSchema.shape)));
    expect(new Set(Object.keys(schema["properties"] as object))).toEqual(new Set(Object.keys(mappingSchema.shape)));
    const defs = schema["$defs"] as Record<string, any>;
    const pairs: [string, { shape: Record<string, unknown> }, string[]][] = [
      ["entityRule", entityRuleSchema, ["profile", "type", "eaType", "stereotypeEx", "allowColumns"]],
      ["relationRule", relationRuleSchema, ["profile", "type", "eaType", "layer", "orientation"]],
      ["attributeRule", attributeRuleSchema, ["profile", "nativeProperty", "eaProperty", "operation"]],
      ["datatypeRule", datatypeRuleSchema, ["profile", "nativeType", "eaType"]],
      ["diagramRule", diagramRuleSchema, ["profile", "diagramType", "coordinates"]],
      ["groupingRule", groupingRuleSchema, ["profile", "mechanism", "applicableTypes"]],
      ["reverseRule", reverseRuleSchema, ["profile", "eaType", "nativeType"]],
      ["lossPolicy", lossPolicySchema, ["subject", "policy"]],
    ];
    for (const [name, rule, required] of pairs) {
      expect(new Set(Object.keys(defs[name]?.["properties"] ?? {})), name).toEqual(new Set(Object.keys(rule.shape)));
      expect(new Set(defs[name]?.["required"] ?? []), name).toEqual(new Set(required));
    }
    expect(defs["relationRule"]["properties"]["layer"]["enum"]).toEqual([...LAYERS]);
    expect(defs["reverseRule"]["properties"]["layer"]["enum"]).toEqual([...LAYERS]);
    expect(defs["relationRule"]["properties"]["orientation"]["enum"]).toEqual(["forward", "reverse"]);
    expect(defs["groupingRule"]["properties"]["mechanism"]["enum"]).toEqual([...GROUPING_MECHANISMS]);
    expect(defs["lossPolicy"]["properties"]["policy"]["enum"]).toEqual([...LOSS_POLICIES]);
    expect(defs["diagramRule"]["properties"]["coordinates"]["enum"]).toEqual(["native", "fallback"]);
  });
});
