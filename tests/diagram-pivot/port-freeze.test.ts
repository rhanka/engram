import * as publishedEntry from "../../src/diagram-pivot/codecs.js";
import { describe, expect, it } from "vitest";
import {
  CODEC_CONTRACTS, CODEC_DIAGNOSTIC_KINDS, CODEC_DIAGNOSTICS, CODEC_DIRECTIONS, CODEC_IDS,
  CODEC_REQUEST_SCHEMA, CREATE_CAPABILITIES, DESCRIPTOR_FIELDS, DIAGRAM_FIELDS,
  DIAGRAM_REQUIRED, EFFECT_METHOD, EFFECTS, GRAPHICAL_CLASSES, HTTP_METHODS, OUTCOMES,
  PIN_MEMBERS, PPTX_REQUIRED, PIVOT_CLASSES, RANK_FIELDS, RANK_RULES, RANKS_RULES, REQUEST_FIELDS, REQUEST_REQUIRED,
  RESOLUTIONS, RESULT_FIELDS, STATE_FIELDS,
} from "../../src/diagram-pivot/codecs.js";

// The published contract is closed data: every exported rule or field table is
// frozen at every level, so a caller cannot retarget a check at run time. One
// test per table, then the schema, then a sweep that leaves no exported table
// out of the inventory.
interface FrozenTable {
  readonly name: string;
  readonly table: object;
  /** The nested tables a table holds; each of them must be frozen too. */
  readonly nested?: readonly object[];
}

const PUBLISHED_TABLES: FrozenTable[] = [
  { name: "CODEC_CONTRACTS", table: CODEC_CONTRACTS },
  { name: "CODEC_IDS", table: CODEC_IDS },
  { name: "CODEC_DIAGNOSTIC_KINDS", table: CODEC_DIAGNOSTIC_KINDS },
  { name: "CODEC_DIAGNOSTICS", table: CODEC_DIAGNOSTICS, nested: CODEC_DIAGNOSTICS },
  { name: "CODEC_DIRECTIONS", table: CODEC_DIRECTIONS },
  { name: "PIVOT_CLASSES", table: PIVOT_CLASSES },
  { name: "GRAPHICAL_CLASSES", table: GRAPHICAL_CLASSES },
  { name: "CREATE_CAPABILITIES", table: CREATE_CAPABILITIES },
  { name: "EFFECTS", table: EFFECTS },
  { name: "HTTP_METHODS", table: HTTP_METHODS },
  { name: "EFFECT_METHOD", table: EFFECT_METHOD },
  { name: "OUTCOMES", table: OUTCOMES },
  { name: "RESOLUTIONS", table: RESOLUTIONS },
  { name: "RESULT_FIELDS", table: RESULT_FIELDS, nested: Object.values(RESULT_FIELDS) },
  { name: "DESCRIPTOR_FIELDS", table: DESCRIPTOR_FIELDS },
  { name: "REQUEST_FIELDS", table: REQUEST_FIELDS },
  { name: "DIAGRAM_FIELDS", table: DIAGRAM_FIELDS },
  { name: "RANK_FIELDS", table: RANK_FIELDS },
  { name: "STATE_FIELDS", table: STATE_FIELDS },
  { name: "REQUEST_REQUIRED", table: REQUEST_REQUIRED },
  { name: "PIN_MEMBERS", table: PIN_MEMBERS },
  { name: "PPTX_REQUIRED", table: PPTX_REQUIRED },
  { name: "DIAGRAM_REQUIRED", table: DIAGRAM_REQUIRED },
  { name: "RANK_RULES", table: RANK_RULES },
  { name: "RANKS_RULES", table: RANKS_RULES },
];

/** Writes into a published table: strict mode turns the attempt into a TypeError. */
function mutateTable(table: object): void {
  if (Array.isArray(table)) (table as unknown[]).push("planted");
  else (table as Record<string, unknown>).planted = true;
}

function collectObjects(value: unknown, found: object[]): void {
  if (typeof value !== "object" || value === null) return;
  found.push(value);
  for (const nested of Object.values(value)) collectObjects(nested, found);
}

describe("codec-port-contract: the published tables are closed data", () => {
  it.each(PUBLISHED_TABLES)("freezes $name and every table it holds", (row) => {
    expect(Object.isFrozen(row.table), row.name).toBe(true);
    expect(() => mutateTable(row.table), row.name).toThrow(TypeError);
    for (const nested of row.nested ?? []) {
      expect(Object.isFrozen(nested), `${row.name} holds a mutable table`).toBe(true);
      expect(() => mutateTable(nested), `${row.name} holds a writable table`).toThrow(TypeError);
    }
  });

  it("freezes the published schema at every level", () => {
    const nodes: object[] = [];
    collectObjects(CODEC_REQUEST_SCHEMA, nodes);
    expect(nodes.length).toBeGreaterThan(20);
    for (const node of nodes) expect(Object.isFrozen(node)).toBe(true);
    expect(() => {
      (CODEC_REQUEST_SCHEMA as unknown as { $id: string }).$id = "engram.codec-request/9.9";
    }).toThrow(TypeError);
    expect(() => {
      (CODEC_REQUEST_SCHEMA.properties as unknown as Record<string, unknown>).planted = {};
    }).toThrow(TypeError);
    expect(() => {
      const rules = CODEC_REQUEST_SCHEMA.properties.diagrams.additionalProperties.properties.ranks["x-engram-rules"];
      (rules as unknown as string[]).push("ascending");
    }).toThrow(TypeError);
  });

  it("leaves no exported array or object writable", () => {
    const exported = Object.entries(publishedEntry)
      // A pattern's only writable own property is `lastIndex`, which no
      // non-global match reads; every other exported object is contract data.
      .filter(([, value]) => typeof value === "object" && value !== null && !(value instanceof RegExp));
    expect(exported.length).toBeGreaterThanOrEqual(PUBLISHED_TABLES.length);
    expect(exported.filter(([, value]) => !Object.isFrozen(value)).map(([name]) => name)).toEqual([]);
  });
});
