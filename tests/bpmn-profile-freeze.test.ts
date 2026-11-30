import { describe, expect, it } from "vitest";
import {
  BPMN_V2,
  BPMN_V2_PIN,
  ENVELOPE_BPMN_V2,
  PAYLOAD_BPMN_V2,
  RECORD_BPMN_V2,
} from "../src/bpmn-profile/bundle.js";
import { SCALAR_TYPES } from "../src/bpmn-profile/descriptor.js";
import { deepFreeze } from "../src/bpmn-profile/freeze.js";
import { createLowerTables, getLowerTables } from "../src/bpmn-profile/lower-tables.js";
import { BPMN_DI_ROOT_XMLNS, BPMN_ROOT_XMLNS } from "../src/bpmn-profile/nx.js";
import {
  BPMN_RESOURCE_SHA256,
  BPMN_VENDORED_FILES,
  MODDLE_TEST_PIN,
  OMG_XSD_FILES,
} from "../src/bpmn-profile/pins.js";
import { createTreeIndex, getTreeIndex } from "../src/bpmn-profile/tree-index.js";

function findUnfrozenPath(value: unknown, path = "$", seen = new Set<object>()): string | null {
  if (value === null || typeof value !== "object") return null;
  if (seen.has(value)) return null;
  seen.add(value);
  if (!Object.isFrozen(value)) return path;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      const hit = findUnfrozenPath(value[i], `${path}[${i}]`, seen);
      if (hit !== null) return hit;
    }
    return null;
  }
  if (value instanceof Map) {
    let idx = 0;
    for (const [k, v] of value) {
      const kh = findUnfrozenPath(k, `${path}.key(${idx})`, seen);
      if (kh !== null) return kh;
      const vh = findUnfrozenPath(v, `${path}.get(${String(k)})`, seen);
      if (vh !== null) return vh;
      idx++;
    }
    return null;
  }
  if (value instanceof Set) {
    let idx = 0;
    for (const item of value) {
      const ih = findUnfrozenPath(item, `${path}.set[${idx}]`, seen);
      if (ih !== null) return ih;
      idx++;
    }
    return null;
  }
  for (const [k, v] of Object.entries(value)) {
    const hit = findUnfrozenPath(v, `${path}.${k}`, seen);
    if (hit !== null) return hit;
  }
  return null;
}

describe("bpmn@2 shared deepFreeze and every-depth table immutability (DESIGN-NOTE-l2c)", () => {
  it("freezes plain objects, arrays, maps, sets, null-proto objects, cycles, and shallow wrappers", () => {
    expect(deepFreeze(null)).toBeNull();
    expect(deepFreeze(undefined)).toBeUndefined();
    expect(deepFreeze(42)).toBe(42);
    expect(deepFreeze("x")).toBe("x");

    const nullProto = Object.assign(Object.create(null) as Record<string, unknown>, {
      arr: [{ k: "v" }],
    });
    expect(deepFreeze(nullProto)).toBe(nullProto);
    expect(findUnfrozenPath(nullProto)).toBeNull();

    const shallow = Object.freeze({ nested: { mutable: true } });
    expect(findUnfrozenPath(shallow)).toBe("$.nested");
    expect(deepFreeze(shallow)).toBe(shallow);
    expect(findUnfrozenPath(shallow)).toBeNull();

    const cyc: Record<string, unknown> = { list: [] };
    cyc["self"] = cyc;
    (cyc["list"] as unknown[]).push(cyc);
    expect(deepFreeze(cyc)).toBe(cyc);
    expect(findUnfrozenPath(cyc)).toBeNull();

    const mapVal = new Map<{ id: string }, { items: string[] }>([[{ id: "k" }, { items: ["a"] }]]);
    const setVal = new Set<{ flag: boolean }>([{ flag: true }]);
    const dateVal = new Date(0);
    const box = { mapVal, setVal, dateVal };
    expect(deepFreeze(box)).toBe(box);
    expect(deepFreeze(dateVal)).toBe(dateVal);
    expect(Object.isFrozen(box)).toBe(true);
    expect(Object.isFrozen(dateVal)).toBe(false);
    expect(Object.isFrozen(box.mapVal)).toBe(true);
    expect(Object.isFrozen(box.setVal)).toBe(true);
    expect(findUnfrozenPath(box.mapVal)).toBeNull();
    expect(findUnfrozenPath(box.setVal)).toBeNull();
  });

  it("deep-freezes every exported table, cached index, lowering table, and bundle at every depth", () => {
    const cachedIndex = getTreeIndex();
    const freshIndex = createTreeIndex();
    const cachedLower = getLowerTables();
    const freshLower = createLowerTables();

    const targets: readonly [string, unknown][] = [
      ["BPMN_RESOURCE_SHA256", BPMN_RESOURCE_SHA256],
      ["MODDLE_TEST_PIN", MODDLE_TEST_PIN],
      ["BPMN_VENDORED_FILES", BPMN_VENDORED_FILES],
      ["OMG_XSD_FILES", OMG_XSD_FILES],
      ["SCALAR_TYPES", SCALAR_TYPES],
      ["BPMN_V2", BPMN_V2],
      ["BPMN_V2_PIN", BPMN_V2_PIN],
      ["RECORD_BPMN_V2", RECORD_BPMN_V2],
      ["PAYLOAD_BPMN_V2", PAYLOAD_BPMN_V2],
      ["ENVELOPE_BPMN_V2", ENVELOPE_BPMN_V2],
      ["getTreeIndex()", cachedIndex],
      ["createTreeIndex()", freshIndex],
      ["getLowerTables()", cachedLower],
      ["createLowerTables()", freshLower],
      ["BPMN_ROOT_XMLNS", BPMN_ROOT_XMLNS],
      ["BPMN_DI_ROOT_XMLNS", BPMN_DI_ROOT_XMLNS],
    ];
    for (const [label, target] of targets) {
      expect(findUnfrozenPath(target, label)).toBeNull();
    }

    let xmlSlotCount = 0;
    for (const info of cachedIndex.typeMap.values()) {
      for (const slot of info.slots.values()) {
        if (slot.xml !== undefined) {
          xmlSlotCount++;
          expect(Object.isFrozen(slot.xml), `${info.name}.${slot.name}.xml`).toBe(true);
        }
      }
    }
    expect(xmlSlotCount).toBe(43);
  });
});
