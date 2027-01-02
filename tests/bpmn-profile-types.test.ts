import type {
  AttributeSchema as DiagramAttributeSchema,
  Profile as DiagramProfile,
  ProfileId as DiagramProfileId,
} from "@sentropic/diagram-core";
import { describe, expect, it } from "vitest";
import {
  BpmnProfileGenerationError,
  failProfile,
  parseProfileId,
  parseProfileId0xy,
  type AttributeSchema,
  type BpmnProfileErrorCode,
  type Profile,
  type ProfileId,
} from "../src/bpmn-profile/profile-types.js";

function expectCode(fn: () => unknown, code: BpmnProfileErrorCode): void {
  let caught: unknown;
  try {
    fn();
  } catch (err) {
    caught = err;
  }
  expect(caught).toBeInstanceOf(BpmnProfileGenerationError);
  expect((caught as BpmnProfileGenerationError).code).toBe(code);
}

describe("bpmn@2 structural Profile types and profileId parser (L1c-1)", () => {
  it("proves structural compatibility with @sentropic/diagram-core types", () => {
    const sampleAttr: AttributeSchema = {
      name: "refs",
      kind: "collection",
      item: { kind: "reference", refKind: "entity", targetTypes: ["bpmn:Item"] },
      maxItems: 10000,
      required: true,
    };
    const dsAttr: DiagramAttributeSchema = sampleAttr;
    expect(dsAttr.name).toBe("refs");

    const sampleProfile: Profile = {
      id: "bpmn@2",
      name: "bpmn",
      version: 2,
      completeness: "complete",
      entityTypes: [{ id: "bpmn:Item", label: "Item", attributes: [sampleAttr] }],
      portTypes: [{ id: "bpmn:DataInput", label: "DataInput", directions: ["in"] }],
      relationTypes: [{
        id: "bpmn:Flow",
        label: "Flow",
        direction: "directed",
        roles: [
          { role: "source", cardinality: { min: 1, max: 1 }, targets: ["entity"], entityTypes: ["bpmn:Item"] },
          { role: "target", cardinality: { min: 1, max: 1 }, targets: ["entity"], entityTypes: ["bpmn:Item"] },
        ],
        hierarchy: { id: "bpmn:containment", shape: "tree", parentRole: "source", childRole: "target" },
      }],
      constraints: [{ kind: "acyclic-hierarchy", hierarchyId: "bpmn:containment" }],
      limits: { maxEndpointsPerRelation: 2 },
      notes: ["note"],
    };
    const dsProfile: DiagramProfile = sampleProfile;
    const dsId: DiagramProfileId = sampleProfile.id;
    expect(dsProfile.id).toBe("bpmn@2");
    expect(dsId).toBe("bpmn@2");
  });

  it("parses default, undefined, and non-default profileIds with . _ - characters", () => {
    expect(parseProfileId()).toEqual({ id: "bpmn@2", name: "bpmn", version: 2 });
    expect(parseProfileId(undefined)).toEqual({ id: "bpmn@2", name: "bpmn", version: 2 });
    expect(parseProfileId("alt_v1.0-rc@9")).toEqual({
      id: "alt_v1.0-rc@9",
      name: "alt_v1.0-rc",
      version: 9,
    });
    expect(parseProfileId("A@10")).toEqual({ id: "A@10", name: "A", version: 10 });
  });

  it("parses only the registered exact BPMN 0.x.y identity on the explicit path", () => {
    expect(parseProfileId0xy("bpmn@0.3.0")).toEqual({ id: "bpmn@0.3.0", name: "bpmn", version: "0.3.0" });
    for (const bad of [undefined, null, "bpmn@2", "bpmn@0.3.1", "bpmn@0.03.0", "bpmn@0.3.0\n", "bpmn@0.3.0+build", "uml@0.3.0"]) {
      expectCode(() => parseProfileId0xy(bad), "INVALID_PROFILE_ID");
    }
  });

  it("refuses malformed, null, unknown, and object-coercible profileIds", () => {
    let thrown: unknown;
    try {
      failProfile("INVALID_PROFILE_ID", "boom");
    } catch (err) {
      thrown = err;
    }
    expect(thrown).toBeInstanceOf(BpmnProfileGenerationError);
    expect((thrown as BpmnProfileGenerationError).name).toBe("BpmnProfileGenerationError");
    expect((thrown as BpmnProfileGenerationError).message).toBe("INVALID_PROFILE_ID: boom");
    expectCode(() => parseProfileId(null as unknown as ProfileId), "INVALID_PROFILE_ID");
    expectCode(() => parseProfileId("unknown" as ProfileId), "INVALID_PROFILE_ID");
    expectCode(
      () => parseProfileId({ toString: () => "bpmn@2" } as unknown as ProfileId),
      "INVALID_PROFILE_ID",
    );
    for (const bad of [
      "",
      "bpmn",
      "bpmn@",
      "bpmn@0",
      "bpmn@01",
      "bpmn@-1",
      "bpmn@1.2",
      "bpmn@2a",
      "@2",
      "1abc@2",
      ".abc@2",
      "_abc@2",
      "-abc@2",
      "bpmn@2@3",
      "bpmn@2 ",
      " bpmn@2",
    ]) {
      expectCode(() => parseProfileId(bad as ProfileId), "INVALID_PROFILE_ID");
    }
  });
});
