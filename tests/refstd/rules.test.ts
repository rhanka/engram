// RED-first tests for reference-standard@1 rule sheet, pin, r0 types, and relation checks.
import { describe, expect, it } from "vitest";
import { digestOfPreimage } from "../../src/ontology-guardian/canonical.js";
import {
  REFSTD_RULES_DESCRIPTOR,
  REFSTD_RULES_PIN,
  checkRelationAllowed,
  nodeTypeAllowedInLayer,
} from "../../src/refstd/rules.js";

describe("reference-standard@1 rules (R1)", () => {
  it("keeps the rule-sheet pin stable and deeply frozen", () => {
    expect(Object.keys(REFSTD_RULES_PIN).sort()).toEqual(["contentDigest", "id", "version"]);
    expect(REFSTD_RULES_PIN.id).toBe("refstd-rules");
    expect(REFSTD_RULES_PIN.version).toBe("1.0.0");
    expect(REFSTD_RULES_PIN.contentDigest).toMatch(/^[0-9a-f]{64}$/);
    expect(REFSTD_RULES_PIN.contentDigest).toBe(digestOfPreimage(REFSTD_RULES_DESCRIPTOR));
    expect(Object.isFrozen(REFSTD_RULES_PIN)).toBe(true);
    expect(Object.isFrozen(REFSTD_RULES_DESCRIPTOR)).toBe(true);
    expect(Object.isFrozen(REFSTD_RULES_DESCRIPTOR.layerKinds)).toBe(true);
    expect(Object.isFrozen(REFSTD_RULES_DESCRIPTOR.layerKinds.none)).toBe(true);
    expect(Object.isFrozen(REFSTD_RULES_DESCRIPTOR.relationMatrix.composes)).toBe(true);
    expect(Object.isFrozen(REFSTD_RULES_DESCRIPTOR.relationMatrix.composes[0])).toBe(true);
    expect(Object.isFrozen(REFSTD_RULES_DESCRIPTOR.relationMatrix.uses[0])).toBe(true);
    const mutated = JSON.parse(JSON.stringify(REFSTD_RULES_DESCRIPTOR)) as Record<string, any>;
    mutated.relationMatrix.composes.push(["Standard", "Standard"]);
    expect(digestOfPreimage(mutated)).not.toBe(REFSTD_RULES_PIN.contentDigest);
  });

  it("includes all r0 layer kinds, node types, relation types, and closed columns", () => {
    const D = REFSTD_RULES_DESCRIPTOR;
    expect(Object.keys(D.layerKinds)).toEqual([
      "none", "glossary", "capability", "process", "information", "data", "product", "component", "messaging",
    ]);
    expect(D.layerKinds.none).toEqual(["Standard", "Layer"]);
    expect(D.layerKinds.glossary).toEqual(["GlossaryTerm"]);
    expect(D.layerKinds.capability).toEqual(["Capability"]);
    expect(D.layerKinds.process).toEqual(["Process"]);
    expect(D.layerKinds.information).toEqual(["InformationClass"]);
    expect(D.layerKinds.data).toEqual(["DataEntity", "DataAttribute"]);
    expect(D.layerKinds.product).toEqual(["ProductElement"]);
    expect(D.layerKinds.component).toEqual(["Component"]);
    expect(D.layerKinds.messaging).toEqual(["MessageObject", "DataAttribute"]);
    expect(Object.keys(D.relationMatrix)).toEqual([
      "has_layer", "in_layer", "has_attribute", "composes", "specializes",
      "associates", "defines", "realizes", "supports", "uses",
    ]);
    expect(D.standardKinds).toEqual(["sector-core", "external"]);
    expect(D.licenseStatuses).toEqual(["open", "licensed", "interface", "unverified"]);
    expect(D.sourceAccessValues).toEqual(["public", "member", "subscriber", "licensed-copy"]);
    expect(D.evidenceValues).toEqual(["read", "snippet", "third-party", "not-found"]);
    expect(D.nodeColumns).toEqual([
      "standard", "version", "source_access", "license_status", "evidence", "source_ref", "definition",
    ]);
  });

  it("refuses cross-type composes, specializes, and associates with closed results", () => {
    const cross = checkRelationAllowed("composes", "Process", "Capability");
    expect(cross.allowed).toBe(false);
    if (!cross.allowed) expect(cross.code).toBe("refstd-relation-layer-disallowed");
    expect(checkRelationAllowed("composes", "DataEntity", "InformationClass").allowed).toBe(false);
    expect(checkRelationAllowed("specializes", "DataEntity", "MessageObject").allowed).toBe(false);
    expect(checkRelationAllowed("associates", "Process", "Component").allowed).toBe(false);
    expect(checkRelationAllowed("composes", "ProductElement", "ProductElement")).toEqual({ allowed: true });
    expect(checkRelationAllowed("composes", "Process", "Process")).toEqual({ allowed: true });
    expect(checkRelationAllowed("specializes", "ProductElement", "ProductElement").allowed).toBe(false);
    expect(checkRelationAllowed("associates", "ProductElement", "ProductElement").allowed).toBe(false);
    expect(checkRelationAllowed("composes", "DataAttribute", "DataAttribute").allowed).toBe(false);
    expect(checkRelationAllowed("composes", "Standard", "Standard").allowed).toBe(false);
  });

  it("enforces in_layer, has_attribute, realizes, supports, defines, uses, and has_layer rules", () => {
    expect(checkRelationAllowed("has_layer", "Standard", "Layer")).toEqual({ allowed: true });
    expect(checkRelationAllowed("has_layer", "Layer", "Standard").allowed).toBe(false);
    expect(checkRelationAllowed("has_layer", "Standard", "Component").allowed).toBe(false);
    expect(checkRelationAllowed("in_layer", "DataEntity", "Layer")).toEqual({ allowed: true });
    expect(checkRelationAllowed("in_layer", "DataAttribute", "Layer").allowed).toBe(false);
    expect(checkRelationAllowed("in_layer", "Standard", "Layer").allowed).toBe(false);
    expect(checkRelationAllowed("has_attribute", "DataEntity", "DataAttribute")).toEqual({ allowed: true });
    expect(checkRelationAllowed("has_attribute", "MessageObject", "DataAttribute")).toEqual({ allowed: true });
    expect(checkRelationAllowed("has_attribute", "InformationClass", "DataAttribute").allowed).toBe(false);
    expect(checkRelationAllowed("realizes", "DataEntity", "InformationClass")).toEqual({ allowed: true });
    expect(checkRelationAllowed("realizes", "MessageObject", "InformationClass")).toEqual({ allowed: true });
    expect(checkRelationAllowed("realizes", "Process", "Capability").allowed).toBe(false);
    expect(checkRelationAllowed("realizes", "DataEntity", "DataEntity").allowed).toBe(false);
    expect(checkRelationAllowed("supports", "Process", "Capability")).toEqual({ allowed: true });
    expect(checkRelationAllowed("supports", "Component", "Capability")).toEqual({ allowed: true });
    expect(checkRelationAllowed("supports", "Process", "InformationClass").allowed).toBe(false);
    expect(checkRelationAllowed("supports", "DataEntity", "Capability").allowed).toBe(false);
    expect(checkRelationAllowed("defines", "GlossaryTerm", "InformationClass")).toEqual({ allowed: true });
    expect(checkRelationAllowed("uses", "Process", "Component")).toEqual({ allowed: true });
    expect(checkRelationAllowed("uses", "Component", "DataEntity")).toEqual({ allowed: true });
  });

  it("returns closed refstd-input-invalid results and never throws on malformed inputs", () => {
    const badRel = checkRelationAllowed("unknown_rel", "Process", "Process");
    expect(badRel.allowed).toBe(false);
    if (!badRel.allowed) expect(badRel.code).toBe("refstd-input-invalid");
    const protoRel = checkRelationAllowed("toString", "Process", "Process");
    expect(protoRel.allowed).toBe(false);
    if (!protoRel.allowed) expect(protoRel.code).toBe("refstd-input-invalid");
    const badSrc = checkRelationAllowed("composes", "BogusType", "Process");
    expect(badSrc.allowed).toBe(false);
    if (!badSrc.allowed) expect(badSrc.code).toBe("refstd-input-invalid");
    const badTgt = checkRelationAllowed("composes", "Process", "BogusType");
    expect(badTgt.allowed).toBe(false);
    if (!badTgt.allowed) expect(badTgt.code).toBe("refstd-input-invalid");
    const nullInput = checkRelationAllowed(Symbol("x") as unknown as string, "", undefined as unknown as string);
    expect(nullInput.allowed).toBe(false);
    if (!nullInput.allowed) expect(nullInput.code).toBe("refstd-input-invalid");
    expect(nodeTypeAllowedInLayer("DataAttribute", "data")).toBe(true);
    expect(nodeTypeAllowedInLayer("DataAttribute", "messaging")).toBe(true);
    expect(nodeTypeAllowedInLayer("DataAttribute", "information")).toBe(false);
    expect(nodeTypeAllowedInLayer("Unknown", "data")).toBe(false);
    expect(nodeTypeAllowedInLayer("Process", "toString")).toBe(false);
    expect(nodeTypeAllowedInLayer(null as unknown as string, Symbol("y") as unknown as string)).toBe(false);
  });
});
