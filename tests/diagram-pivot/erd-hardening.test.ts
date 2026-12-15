import { describe, expect, it } from "vitest";
import { ERD_CODES, ERD_FORMAT, readErdProfile } from "../../src/diagram-pivot/erd-profile.js";
import { erdToPivot } from "../../src/diagram-pivot/erd-pivot.js";

const SOURCE = { entry: "commit:0f1", fingerprint: "f".repeat(64), documentId: "erd-doc", revision: "7" };
const col = (column: string) => ({ column, name: column, datatype: "integer", nullable: false });
const BASE_ENTITIES = [
  { entity: "region", name: "Region", columns: [col("region-id")], keys: [{ key: "pk-region", columns: ["region-id"], primary: true }] },
  { entity: "customer", name: "Customer", columns: [col("customer-id"), col("region-id")], keys: [{ key: "pk-customer", columns: ["customer-id"], primary: true }] },
];
const BASE_FKS = [
  { foreignKey: "fk-customer-region", from: { entity: "customer", columns: ["region-id"] }, to: { entity: "region", key: "pk-region" } },
];

function erd(over: Record<string, unknown> = {}): Record<string, unknown> {
  const base = JSON.parse(JSON.stringify({ format: ERD_FORMAT, source: SOURCE, entities: BASE_ENTITIES, foreignKeys: BASE_FKS })) as Record<string, unknown>;
  return Object.assign(base, over);
}

function frozenEverywhere(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return true;
  return Object.isFrozen(value) && Object.values(value).every(frozenEverywhere);
}

function expectClosedRefusal(value: unknown, expectedCode?: string): void {
  for (const result of [readErdProfile(value), erdToPivot(value)]) {
    expect(result.status).toBe("refused");
    if (result.status !== "refused") continue;
    expect(frozenEverywhere(result)).toBe(true);
    expect(result.diagnostics.length).toBeGreaterThan(0);
    expect(result.diagnostics.every((d) => ERD_CODES.includes(d.code))).toBe(true);
    if (expectedCode) expect(result.diagnostics.map((d) => d.code)).toContain(expectedCode);
  }
}

describe("erd profile hardening (P4 fix r1)", () => {
  it("refuses throwing getters", () => {
    const topGetter = erd();
    Object.defineProperty(topGetter, "entities", { enumerable: true, get() { throw new Error("boom"); } });
    const nestedGetter = erd();
    const firstEntity = (nestedGetter.entities as Record<string, unknown>[])[0]!;
    Object.defineProperty(firstEntity, "name", { enumerable: true, get() { throw new Error("nested boom"); } });
    const proxyHostile = new Proxy({}, { ownKeys() { throw new Error("proxy boom"); } });

    expectClosedRefusal(topGetter, "erd-invalid");
    expectClosedRefusal(nestedGetter, "erd-invalid");
    expectClosedRefusal(proxyHostile, "erd-invalid");
  });

  it("refuses sparse and malformed arrays", () => {
    const sparseColKey = erd();
    const sparseCols = Array<string>(2);
    sparseCols[0] = "region-id";
    (sparseColKey.entities as { keys: { columns: string[] }[] }[])[0]!.keys[0]!.columns = sparseCols;
    const extraPropEntities = Object.assign([...(erd().entities as unknown[])], { extra: "bad" });

    expectClosedRefusal(erd({ entities: Array(1), foreignKeys: [] }), "erd-invalid");
    expectClosedRefusal(erd({ foreignKeys: Array(1) }), "erd-invalid");
    expectClosedRefusal(sparseColKey, "erd-invalid");
    expectClosedRefusal(erd({ entities: extraPropEntities, foreignKeys: [] }), "erd-invalid");
  });

  it("freezes complete results and diagnostics", () => {
    const okRead = readErdProfile(erd());
    expect(okRead.status).toBe("ok");
    expect(frozenEverywhere(okRead)).toBe(true);

    const okPivot = erdToPivot(erd());
    expect(okPivot.status).toBe("ok");
    expect(frozenEverywhere(okPivot)).toBe(true);

    expectClosedRefusal({ format: ERD_FORMAT }, "erd-invalid");
    expectClosedRefusal(erd({ format: "engram.erd-profile/0.2.0" }), "erd-format");
  });

  it("refuses duplicate column and fk ids", () => {
    const dupColumn = erd();
    (dupColumn.entities as { columns: unknown[] }[])[0]!.columns.push(col("region-id"));
    expectClosedRefusal(dupColumn, "erd-duplicate");

    const dupForeignKey = erd();
    (dupForeignKey.foreignKeys as unknown[]).push({ ...BASE_FKS[0]! });
    expectClosedRefusal(dupForeignKey, "erd-duplicate");
  });

  it("refuses lone surrogates without throwing from erdToPivot", () => {
    expectClosedRefusal(erd({ source: { ...SOURCE, entry: "\ud800" } }), "erd-invalid");
  });

  it("ignores an input-controlled flatMap", () => {
    const dropped = erd({ foreignKeys: [] });
    const invalid: unknown[] = [{ invalid: true }];
    Object.defineProperty(invalid, "flatMap", { value: () => [], enumerable: false });
    dropped.entities = invalid;
    expectClosedRefusal(dropped, "erd-invalid");
    const valid = erd();
    const entities = valid.entities as unknown[];
    Object.defineProperty(entities, "flatMap", { value: () => [], enumerable: false });
    expect(readErdProfile(valid).status).toBe("ok");
    expect(erdToPivot(valid).status).toBe("ok");
  });

  it("validates text arrays by indexed reads, not every or the iterator", () => {
    const fakeEveryFalse = erd();
    const colsA = ["region-id"];
    Object.defineProperty(colsA, "every", { value: () => false, enumerable: false });
    (fakeEveryFalse.entities as { keys: { columns: string[] }[] }[])[0]!.keys[0]!.columns = colsA;
    expect(readErdProfile(fakeEveryFalse).status).toBe("ok");
    expect(erdToPivot(fakeEveryFalse).status).toBe("ok");
    const fakeIter = erd();
    const colsB = ["region-id"];
    Object.defineProperty(colsB, Symbol.iterator, { value: function* () { yield "bogus"; }, enumerable: false });
    (fakeIter.entities as { keys: { columns: string[] }[] }[])[0]!.keys[0]!.columns = colsB;
    expect(readErdProfile(fakeIter).status).toBe("ok");
    expect(erdToPivot(fakeIter).status).toBe("ok");
    const fakeEveryTrue = erd();
    const colsC = [""];
    Object.defineProperty(colsC, "every", { value: () => true, enumerable: false });
    (fakeEveryTrue.entities as { keys: { columns: string[] }[] }[])[0]!.keys[0]!.columns = colsC;
    expectClosedRefusal(fakeEveryTrue, "erd-invalid");
    const alternating = erd();
    let reads = 0;
    const colsD: string[] = [];
    Object.defineProperty(colsD, "0", { enumerable: true, get: () => (++reads === 1 ? "region-id" : "") });
    colsD.length = 1;
    (alternating.entities as { keys: { columns: string[] }[] }[])[0]!.keys[0]!.columns = colsD;
    expect(readErdProfile(alternating).status).toBe("ok");
    expect(reads).toBe(1);
  });

  it("refuses a throwing array-element getter without throwing", () => {
    const hostile = erd();
    const entities = [...(erd().entities as unknown[])];
    Object.defineProperty(entities, "0", { enumerable: true, get() { throw new Error("element boom"); } });
    hostile.entities = entities;
    expectClosedRefusal(hostile, "erd-invalid");
  });
});
