// RED O2: the closed OEF inventory, its frozen pins and the two external proofs.
// The pin literals and the schema version are asserted here as literals, never
// borrowed from the module, so a moved pin fails this suite instead of moving
// with it. The inventory digest is a real SHA-256 of the inventory table: an
// empty, placeholder or stale value is a fault, never a pass. The schema digest
// is an acquisition-time slot (plan §3.1): while it is unmeasured the inventory
// stays a draft and no completeness claim may rest on it, whatever the
// reconciliation record says. The reconciliation record is validated, not
// authored: a record that is absent, failing, one-construct short or one over
// is a fault. Per-construct proof: one import discriminator per entry, and
// removing any single one is detected by name.
import { ids } from "./sparx-o6b-witnesses.js";
import { describe, expect, it } from "vitest";
import { METADATA_FIELDS } from "../../src/diagram-pivot/metadata-fields.js";
import {
  OEF_INVENTORY,
  OEF_INVENTORY_FORMAT,
  OEF_INVENTORY_PINS,
  coverageFaults,
  entryFor,
  inventoryDigestOf,
  inventoryStanding,
} from "../../src/diagram-pivot/oef/oef-inventory.js";
import type { OefInventoryPins } from "../../src/diagram-pivot/oef/oef-inventory.js";

const PINNED_NAMESPACE = "http://www.opengroup.org/xsd/archimate/3.0/";
const PINNED_VERSION = "3.1";
const HEX = /^[0-9a-f]{64}$/;
const CASES = [...ids,
  "oef-model", "oef-model-identifier", "oef-model-version", "oef-name", "oef-lang", "oef-documentation", "oef-properties", "oef-property", "oef-property-key", "oef-property-ref",
  "oef-property-inline", "oef-value", "oef-property-definitions", "oef-property-definition", "oef-property-definition-id", "oef-property-definition-type", "oef-elements", "oef-relationships", "oef-element", "oef-element-identifier",
  "oef-element-type", "oef-relationship", "oef-relationship-identifier", "oef-relationship-type", "oef-relationship-source", "oef-relationship-target", "oef-relationship-access", "oef-extension", "oef-alias", "oef-stereotype",
  "oef-status", "oef-version", "oef-phase", "oef-author", "oef-created", "oef-modified", "oef-keywords", "oef-documents", "oef-constraints", "oef-requirements",
  "oef-diagrams", "oef-diagram", "oef-diagram-identifier", "oef-diagram-viewpoint", "oef-node", "oef-node-identifier", "oef-node-ref", "oef-connection", "oef-connection-identifier", "oef-connection-ref",
  "oef-connection-source", "oef-connection-target", "oef-style", "oef-style-fill", "oef-bounds", "oef-bounds-x", "oef-bounds-y", "oef-bounds-width", "oef-bounds-height", "oef-bendpoint",
  "oef-bendpoint-x", "oef-bendpoint-y", "oef-element-type-ApplicationCollaboration", "oef-element-type-ApplicationComponent", "oef-element-type-ApplicationEvent", "oef-element-type-ApplicationFunction", "oef-element-type-ApplicationInteraction", "oef-element-type-ApplicationInterface", "oef-element-type-ApplicationProcess", "oef-element-type-ApplicationService",
  "oef-element-type-Artifact", "oef-element-type-Assessment", "oef-element-type-BusinessActor", "oef-element-type-BusinessCollaboration", "oef-element-type-BusinessEvent", "oef-element-type-BusinessFunction", "oef-element-type-BusinessInteraction", "oef-element-type-BusinessInterface", "oef-element-type-BusinessObject", "oef-element-type-BusinessProcess",
  "oef-element-type-BusinessRole", "oef-element-type-BusinessService", "oef-element-type-Capability", "oef-element-type-CommunicationNetwork", "oef-element-type-Constraint", "oef-element-type-Contract", "oef-element-type-CourseOfAction", "oef-element-type-DataObject", "oef-element-type-Deliverable", "oef-element-type-Device",
  "oef-element-type-DistributionNetwork", "oef-element-type-Driver", "oef-element-type-Equipment", "oef-element-type-Facility", "oef-element-type-Gap", "oef-element-type-Goal", "oef-element-type-Grouping", "oef-element-type-ImplementationEvent", "oef-element-type-Junction", "oef-element-type-Location",
  "oef-element-type-Material", "oef-element-type-Meaning", "oef-element-type-Node", "oef-element-type-Outcome", "oef-element-type-Path", "oef-element-type-Plateau", "oef-element-type-Principle", "oef-element-type-Product", "oef-element-type-Representation", "oef-element-type-Requirement",
  "oef-element-type-Resource", "oef-element-type-Stakeholder", "oef-element-type-SystemSoftware", "oef-element-type-TechnologyCollaboration", "oef-element-type-TechnologyEvent", "oef-element-type-TechnologyFunction", "oef-element-type-TechnologyInteraction", "oef-element-type-TechnologyInterface", "oef-element-type-TechnologyProcess", "oef-element-type-TechnologyService",
  "oef-element-type-Value", "oef-element-type-ValueStream", "oef-element-type-WorkPackage", "oef-relationship-type-Access", "oef-relationship-type-Aggregation", "oef-relationship-type-Assignment", "oef-relationship-type-Association", "oef-relationship-type-Composition", "oef-relationship-type-Flow", "oef-relationship-type-Influence",
  "oef-relationship-type-Realization", "oef-relationship-type-Serving", "oef-relationship-type-Specialization", "oef-relationship-type-Triggering",
];
const MEASURED = "9f".repeat(32);
const measured: OefInventoryPins = { ...OEF_INVENTORY_PINS, schemaDigest: { algorithm: "sha256", value: MEASURED } };
const reconciled = (pins: OefInventoryPins, over: Record<string, unknown> = {}) => ({
  format: OEF_INVENTORY_FORMAT,
  pins: { namespace: pins.namespace, schemaVersion: pins.schemaVersion, schemaDigest: { algorithm: "sha256", value: pins.schemaDigest.value }, inventoryDigest: pins.inventoryDigest },
  schemaConstructs: OEF_INVENTORY.length,
  inventory: OEF_INVENTORY.length,
  missing: 0,
  extra: 0,
  outcome: "pass",
  ...over,
});
const faultsOf = (pins: OefInventoryPins, record: unknown): readonly string[] => {
  const standing = inventoryStanding(pins, record);
  return standing.status === "draft" ? standing.faults : [];
};
const withPin = (inventoryDigest: string): OefInventoryPins => ({ ...measured, inventoryDigest });

describe("oef closed inventory (O2)", () => {
  it("freezes the namespace, the schema version and a real inventory digest as literals", () => {
    expect(OEF_INVENTORY_PINS.namespace).toBe(PINNED_NAMESPACE);
    expect(OEF_INVENTORY_PINS.schemaVersion).toBe(PINNED_VERSION);
    expect(OEF_INVENTORY_PINS.inventoryDigest).toMatch(HEX);
    expect(OEF_INVENTORY_PINS.inventoryDigest).toBe(inventoryDigestOf(OEF_INVENTORY));
    expect(OEF_INVENTORY.length).toBe(160);
    expect(OEF_INVENTORY_PINS.inventoryDigest).toBe("520c3a7b4342e23e6a04d8732c4327746440126c7d035e896ee6bd58288d6a99");
  });

  it("refuses a blank, a placeholder or a stale inventory pin", () => {
    expect(faultsOf(withPin(""), null)).toContain("blank:inventoryDigest");
    for (const placeholder of ["TODO", "unmeasured", "0".repeat(64)]) {
      expect(faultsOf(withPin(placeholder), null), placeholder).toContain("placeholder:inventoryDigest");
    }
    expect(faultsOf(withPin(MEASURED.slice(0, 62) + "00"), null)).toContain("mismatch:inventoryDigest");
    expect(faultsOf(withPin("ab".repeat(32)), null)).toContain("mismatch:inventoryDigest");
    expect(faultsOf({ ...measured, schemaDigest: { algorithm: "sha256", value: "" } }, null)).toContain("blank:schemaDigest");
    expect(faultsOf({ ...measured, schemaDigest: { algorithm: "sha256", value: "unmeasured" } }, null)).toContain("placeholder:schemaDigest");
  });

  it("keeps the inventory a draft while the schema digest is unmeasured, whatever the record says", () => {
    expect(inventoryStanding(measured, reconciled(measured))).toEqual({ status: "frozen" });
    expect(faultsOf(OEF_INVENTORY_PINS, reconciled(OEF_INVENTORY_PINS))).toEqual(["unmeasured:schemaDigest"]);
    expect(inventoryStanding(OEF_INVENTORY_PINS, reconciled(OEF_INVENTORY_PINS)).status).toBe("draft");
  });

  it("requires the reconciliation record and closes only at zero missing and zero extra", () => {
    expect(faultsOf(measured, undefined)).toEqual(["absent:reconciliation"]);
    expect(faultsOf(measured, reconciled(measured, { missing: 1 }))).toContain("missing:reconciliation");
    expect(faultsOf(measured, reconciled(measured, { extra: 1 }))).toContain("extra:reconciliation");
    expect(faultsOf(measured, reconciled(measured, { inventory: OEF_INVENTORY.length - 1 }))).toContain("count:reconciliation");
    expect(faultsOf(measured, reconciled(measured, { outcome: "fail" }))).toContain("outcome:reconciliation");
    expect(faultsOf(measured, reconciled(measured, { pins: { namespace: PINNED_NAMESPACE, schemaVersion: PINNED_VERSION, schemaDigest: { algorithm: "sha256", value: MEASURED }, inventoryDigest: "ab".repeat(32) } }))).toContain("pins:reconciliation");
    expect(faultsOf(measured, { format: OEF_INVENTORY_FORMAT })).toContain("shape:reconciliation");
  });

  it("counts zero uncovered and zero refused in-scope constructs, and refuses a duplicate entry", () => {
    expect(coverageFaults(OEF_INVENTORY, CASES)).toEqual([]);
    const kept = OEF_INVENTORY.map((entry, index) => (index === 0 ? { ...entry, handling: "refused" as never } : entry));
    expect(coverageFaults(kept, CASES)).toEqual([`refused-in-scope:${OEF_INVENTORY[0]!.id}`]);
    const twice = [...OEF_INVENTORY, OEF_INVENTORY[0]!];
    expect(coverageFaults(twice, [...CASES, OEF_INVENTORY[0]!.id])).toEqual([`duplicate:${OEF_INVENTORY[0]!.id}`]);
  });

  it("proves one import discriminator per entry: the case count equals the inventory count and any single removal is named", () => {
    expect(CASES.length).toBe(OEF_INVENTORY.length);
    expect(new Set(CASES).size).toBe(OEF_INVENTORY.length);
    for (const entry of OEF_INVENTORY) {
      expect(coverageFaults(OEF_INVENTORY, CASES.filter((id) => id !== entry.id))).toEqual([`uncovered:${entry.id}`]);
    }
    expect(coverageFaults(OEF_INVENTORY, [...CASES, "oef-not-in-inventory"])).toEqual(["extra:oef-not-in-inventory"]);
  });

  it("freezes one row per metadata field, including repeated documentation and definition-typed properties", () => {
    for (const field of METADATA_FIELDS) {
      expect(OEF_INVENTORY.some((entry) => entry.target === field || entry.target.startsWith(`${field}#`)), field).toBe(true);
    }
    expect(entryFor("element", "documentation")?.target).toBe("description");
    expect(entryFor("element", "documentation")?.repeats).toBe(true);
    expect(entryFor("attribute", "property/@propertyDefinitionRef")?.target).toBe("taggedValues#definitionRef");
    expect(entryFor("attribute", "@xml:lang")?.handling).toBe("projected");
    expect(entryFor("element", "property")?.handling).toBe("typed-property");
  });

  it("answers the closed lookup and refuses a construct the inventory does not name", () => {
    expect(entryFor("element", "element")?.handling).toBe("projected");
    expect(entryFor("element", "sketch")).toBeUndefined();
    expect(entryFor("attribute", "element/@foreign")).toBeUndefined();
    expect(entryFor("property", "alias")?.target).toBe("alias");
    expect(entryFor("property", "owner")).toBeUndefined();
  });
});
