import { describe, expect, it } from "vitest";
import { PIVOT_FORMAT, validatePivotDocument } from "../../src/diagram-pivot/contract.js";
import { ERD_CODES, ERD_FORMAT, ERD_PROFILE_ID, ERD_PROFILE_ID_0_1_0, erdKeyId, readErdProfile } from "../../src/diagram-pivot/erd-profile.js";
import { erdToPivot } from "../../src/diagram-pivot/erd-pivot.js";
import type { ErdProjection } from "../../src/diagram-pivot/erd-pivot.js";

it("exposes the explicit ERD-IE identity for the existing document format", () => {
  expect(ERD_PROFILE_ID_0_1_0).toBe("erd-ie@0.1.0");
  expect(ERD_FORMAT).toBe("engram.erd-profile/0.1.0");
  expect(ERD_PROFILE_ID).toBe("erd-ie@1");
});

// Neutral fixtures only. The customer key is composite and declared in an order that
// is neither alphabetical nor the column declaration order, so any sort shows up.
const SOURCE = { entry: "commit:0f1", fingerprint: "f".repeat(64), documentId: "erd-doc", revision: "7" };
const c = (column: string, datatype = "integer", nullable = false) => ({ column, name: column, datatype, nullable });
const ENTITIES = [
  { entity: "region", name: "Region", columns: [c("region-id")], keys: [{ key: "pk-region", columns: ["region-id"], primary: true }] },
  { entity: "customer", name: "Customer", columns: [c("customer-id"), c("region-id"), c("name", "varchar(120)", true)],
    keys: [{ key: "pk-customer", columns: ["region-id", "customer-id"], primary: true }, { key: "uk-customer-name", columns: ["name"] }] },
  { entity: "contract", name: "Contract", columns: [c("contract-id"), c("customer-id"), c("contract-region")],
    keys: [{ key: "pk-contract", columns: ["contract-id"], primary: true }] },
];
const FOREIGN_KEYS = [
  { foreignKey: "fk-contract-customer", name: "placed by", from: { entity: "contract", columns: ["customer-id", "contract-region"] },
    to: { entity: "customer", key: "pk-customer" } },
  { foreignKey: "fk-customer-region", from: { entity: "customer", columns: ["region-id"] }, to: { entity: "region", key: "pk-region" } },
];

type Wire = {
  profiles: readonly { id: string; pin: string }[];
  elements: readonly { entity: string; profile: string; parts: readonly { id: string }[];
    attributes: { keys: readonly { id: string; key: string; columns: readonly string[]; primary: boolean }[] } }[];
  relations: readonly { relation: string; attributes: { pairs: readonly string[][] }; ends: readonly { role: string; entity: string }[] }[];
  views: readonly unknown[];
  digests: { projection: Record<string, string> };
};

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function erd(over: Record<string, unknown> = {}): Record<string, unknown> {
  return clone({ format: ERD_FORMAT, source: SOURCE, entities: ENTITIES, foreignKeys: FOREIGN_KEYS, ...over });
}

function wire(result: ErdProjection): Wire {
  return JSON.parse(result.bytes) as Wire;
}

function admitted(value: unknown): ErdProjection {
  const projection = erdToPivot(value);
  if (projection.status !== "ok") throw new Error(`refused: ${JSON.stringify(projection.diagnostics)}`);
  return projection;
}

function expectRefusedWith(value: unknown, code: string): void {
  for (const result of [readErdProfile(value), erdToPivot(value)]) {
    expect(result.status, code).toBe("refused");
    if (result.status !== "refused") continue;
    expect(result.diagnostics.every((d) => ERD_CODES.includes(d.code))).toBe(true);
    expect(result.diagnostics.map((d) => d.code), code).toContain(code);
  }
}

function frozenEverywhere(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return true;
  return Object.isFrozen(value) && Object.values(value).every(frozenEverywhere);
}

describe("erd profile (P4)", () => {
  it("admits an ERD and keeps a composite key's order exactly through the pivot", () => {
    expect(readErdProfile(erd()).status).toBe("ok");
    const projection = admitted(erd());
    expect(validatePivotDocument(projection.pivot).status).toBe("ok");
    expect(projection.pivot.format).toBe(PIVOT_FORMAT);
    const pivot = wire(projection);
    expect(pivot.profiles).toEqual([{ id: ERD_PROFILE_ID, pin: ERD_PROFILE_ID }]);
    expect(pivot.elements.map((element) => element.entity)).toEqual(["region", "customer", "contract"]);
    const customer = pivot.elements[1]!;
    expect(customer.profile).toBe(ERD_PROFILE_ID);
    expect(customer.parts.map((part) => part.id)).toEqual(["customer-id", "region-id", "name"]);
    expect(customer.attributes.keys[0]!.columns).toEqual(["region-id", "customer-id"]);
    expect(customer.attributes.keys[0]!.id).toBe(erdKeyId("customer", ["region-id", "customer-id"]));
    expect(customer.attributes.keys[0]!.primary).toBe(true);
    expect(customer.attributes.keys[1]!.primary).toBe(false);
    const foreign = pivot.relations[0]!;
    expect(foreign.relation).toBe("fk-contract-customer");
    expect(foreign.attributes.pairs).toEqual([["customer-id", "region-id"], ["contract-region", "customer-id"]]);
    expect(foreign.ends.map((end) => end.entity)).toEqual(["contract", "customer"]);
    expect(foreign.ends.map((end) => end.role)).toEqual(["source", "target"]);
    expect(pivot.views).toEqual([]);
    expect(pivot.digests.projection).toEqual({});
  });

  it("refuses a foreign key on no declared key, no declared entity or a mismatched arity", () => {
    const arity = erd();
    (arity.foreignKeys as { from: { columns: string[] } }[])[0]!.from.columns = ["customer-id"];
    const cases: readonly (readonly [unknown, string])[] = [
      [erd({ foreignKeys: [{ ...FOREIGN_KEYS[0]!, to: { entity: "customer", key: "pk-gone" } }] }), "erd-key-undeclared"],
      [erd({ foreignKeys: [{ ...FOREIGN_KEYS[0]!, to: { entity: "ghost", key: "pk-customer" } }] }), "erd-entity-undeclared"],
      [erd({ foreignKeys: [{ ...FOREIGN_KEYS[0]!, from: { entity: "ghost", columns: ["x"] } }] }), "erd-entity-undeclared"],
      [arity, "erd-arity-mismatch"],
      [erd({ foreignKeys: [{ ...FOREIGN_KEYS[0]!, from: { entity: "contract", columns: ["customer-id", "nope"] } }] }), "erd-column-undeclared"],
    ];
    for (const [value, code] of cases) expectRefusedWith(value, code);
    const read = readErdProfile(cases[0]![0]);
    expect(read.status === "refused" && read.diagnostics[0]!.path).toBe("foreignKeys[0].to.key");
  });

  it("treats a reordered composite key as a different key", () => {
    expect(erdKeyId("customer", ["region-id", "customer-id"])).not.toBe(erdKeyId("customer", ["customer-id", "region-id"]));
    const reversed = erd();
    (reversed.entities as { keys: { columns: string[] }[] }[])[1]!.keys[0]!.columns = ["customer-id", "region-id"];
    const forward = admitted(erd());
    const backward = admitted(reversed);
    expect(backward.bytes).not.toBe(forward.bytes);
    expect(wire(backward).elements[1]!.attributes.keys[0]!.id).not.toBe(wire(forward).elements[1]!.attributes.keys[0]!.id);
    expect(wire(backward).elements[1]!.attributes.keys[0]!.columns).toEqual(["customer-id", "region-id"]);
    expect(wire(backward).relations[0]!.attributes.pairs).toEqual([["customer-id", "customer-id"], ["contract-region", "region-id"]]);
  });

  it("refuses a duplicate or empty key closed, and keeps a self-referencing foreign key", () => {
    const duplicateKey = erd();
    (duplicateKey.entities as { keys: unknown[] }[])[1]!.keys.push({ key: "pk-customer", columns: ["name"] });
    expectRefusedWith(duplicateKey, "erd-duplicate");
    const duplicateEntity = erd();
    (duplicateEntity.entities as { entity: string }[])[2]!.entity = "customer";
    expectRefusedWith(duplicateEntity, "erd-duplicate");
    const empty = erd();
    (empty.entities as { keys: unknown[] }[])[0]!.keys = [{ key: "pk-region", columns: [] }];
    expectRefusedWith(empty, "erd-key-empty");
    const self = erd({
      entities: [...ENTITIES, { entity: "employee", name: "Employee", columns: [c("employee-id"), c("manager-id")],
        keys: [{ key: "pk-employee", columns: ["employee-id"], primary: true }] }],
      foreignKeys: [{ foreignKey: "fk-employee-manager", from: { entity: "employee", columns: ["manager-id"] },
        to: { entity: "employee", key: "pk-employee" } }],
    });
    const relation = wire(admitted(self)).relations[0]!;
    expect(relation.ends.map((end) => end.entity)).toEqual(["employee", "employee"]);
    expect(relation.attributes.pairs).toEqual([["manager-id", "employee-id"]]);
  });

  it("is frozen, deterministic and total: no input throws", () => {
    const first = admitted(erd());
    expect(first.bytes).toBe(admitted(clone(erd())).bytes);
    expect(frozenEverywhere(first.pivot)).toBe(true);
    for (const hostile of [undefined, null, 3, "erd", [], { format: ERD_FORMAT }, erd({ extra: 1 }), erd({ format: "engram.erd-profile/0.2.0" })]) {
      const refused = readErdProfile(hostile);
      expect(refused.status, JSON.stringify(hostile)).toBe("refused");
      if (refused.status !== "refused") continue;
      expect(refused.diagnostics.every((diagnostic) => ERD_CODES.includes(diagnostic.code))).toBe(true);
      expect(erdToPivot(hostile).status).toBe("refused");
    }
  });
});
