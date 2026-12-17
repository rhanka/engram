import { describe, expect, it } from "vitest";
import french from "../../scripts/notation-fr.json" with { type: "json" };
import { ARCHIMATE_V2 } from "../../src/ontology-guardian/diagram-profiles.js";
import { ERD_PROFILE_ID } from "../../src/diagram-pivot/erd-profile.js";
import { ERD_ENTITY_TYPE, ERD_FOREIGN_KEY_TYPE } from "../../src/diagram-pivot/erd-pivot.js";
import { NOTATION_TABLE, NOTATION_VOCABULARY, readNotationTable } from "../../src/diagram-pivot/notation-table.js";

const { rows } = NOTATION_TABLE;
const archimate = ARCHIMATE_V2.declaration;
type Declaration = { id: string; label: string; abstract?: boolean };
const nodes = (archimate.entityTypes as Declaration[]).filter((entry) => !entry.abstract);
const relations = archimate.relationTypes as Declaration[];
const row = (type: string) => rows.find((entry) => entry.type === type)!;

function change(type: string, patch: Record<string, unknown>) {
  return readNotationTable({
    ...NOTATION_TABLE,
    rows: rows.map((entry) => entry.type === type ? { ...entry, ...patch } : entry),
  });
}

describe("P3 notation table", () => {
  it("joins exactly the concrete profile types, once each", () => {
    const expected = [...nodes, ...relations].map(({ id }) => [archimate.id, id]);
    expected.push([ERD_PROFILE_ID, ERD_ENTITY_TYPE], [ERD_PROFILE_ID, ERD_FOREIGN_KEY_TYPE]);
    expect(rows.map(({ profile, type }) => [profile, type]).sort()).toEqual(expected.sort());
    expect(readNotationTable(structuredClone(NOTATION_TABLE)).status).toBe("ok");
    expect(Object.isFrozen(row("junction").label)).toBe(true);
    for (const altered of [rows.slice(1), [rows[1], ...rows.slice(1)]]) {
      expect(readNotationTable({ ...NOTATION_TABLE, rows: altered }).status).toBe("refused");
    }
    expect(change("entity", { type: "field" }).status).toBe("refused");
  });

  it("keeps only ids and short bilingual labels, with English catalogue names", () => {
    for (const { id, label } of nodes) expect(row(id).label.en).toBe(label);
    expect(row("business-actor").label).toEqual({ fr: "Acteur métier", en: "BusinessActor" });
    expect(row("foreign-key").label).toEqual({ fr: "Clé étrangère", en: "Foreign key" });
    expect(Object.fromEntries(rows.map((entry) => [entry.type, entry.label.fr]))).toEqual(french);
    for (const entry of rows) {
      const allowed = ["profile", "type", "label", ...("role" in entry
        ? ["role", "shape", "icon", "layerToken"] : ["encoding", "strokeStyle", "startEnd", "endEnd"])];
      expect(Object.keys(entry).filter((key) => !allowed.includes(key))).toEqual([]);
      expect(Object.keys(entry.label).sort()).toEqual(["en", "fr"]);
      for (const text of Object.values(entry.label)) expect(text).toMatch(/^\p{L}+[\p{L} ’-]{0,39}$/u);
    }
    expect(change("node", { label: { ...row("node").label, note: "Prose" } }).status).toBe("refused");
    expect(change("node", { definition: "Prose" }).status).toBe("refused");
    expect(change("flow", { label: { fr: "Flux", en: "A sentence about flows." } }).status).toBe("refused");
  });

  it("uses all three node fields to distinguish visuals within a profile", () => {
    const keys = rows.filter((r) => "shape" in r).map((r) => JSON.stringify([r.profile, r.shape, r.icon, r.layerToken]));
    expect(new Set(keys).size).toBe(keys.length);
    expect(change("business-role", { icon: "actor" })).toMatchObject({ status: "refused" });
    expect(change("application-process", { layerToken: "business" }).status).toBe("refused");
  });

  it("distinguishes line visuals including stroke and both ends", () => {
    expect(change("flow", { strokeStyle: "solid" }).status).toBe("refused");
    expect(change("composition", { startEnd: "diamond-hollow" }).status).toBe("refused");
    expect(row("assignment")).toMatchObject({ startEnd: "dot-filled", endEnd: "arrow", strokeStyle: "solid" });
    expect(row("access")).toMatchObject({
      strokeStyle: "dotted",
      startEnd: { attribute: "accessMode", values: { read: "arrow-open-sm", write: "none" } },
      endEnd: { attribute: "accessMode", values: { read: "none", write: "arrow-open-sm" } },
    });
    expect(row("association")).toMatchObject({ endEnd: { attribute: "directed", values: { true: "arrow-half-open" } } });
    expect(row("groupingContainment")).toMatchObject({ encoding: "containment" });
    expect(row("groupingContainment")).not.toHaveProperty("strokeStyle");
    expect(row("entity")).toMatchObject({ role: "entity-table" });
    expect(row("foreign-key")).toMatchObject({ startEnd: "cardinality", endEnd: "cardinality", strokeStyle: "solid" });
  });

  it("compares resolved variants and keeps equal visuals legal across profiles", () => {
    expect(change("foreign-key", { startEnd: "none", endEnd: "arrow" }).status).toBe("ok");
    expect(change("triggering", { endEnd: "arrow-half-open" }).status).toBe("refused");
    expect(change("business-actor", {
      shape: "circle-junction", icon: "junction-or", layerToken: "junction",
    }).status).toBe("refused");
  });

  it("rejects an id outside its pinned vocabulary, including conditional slots", () => {
    for (const key of ["shape", "icon", "layerToken", "role"]) expect(change("node", { [key]: "alien" }).status).toBe("refused");
    for (const key of ["startEnd", "endEnd", "strokeStyle", "encoding"]) {
      expect(change("composition", { [key]: "alien" }).status).toBe("refused");
    }
    const access = row("access");
    if (!("startEnd" in access) || typeof access.startEnd !== "object") throw Error("missing access slot");
    const slot = access.startEnd;
    expect(change("access", { startEnd: { ...slot, values: { ...slot.values, read: "alien" } } }).status).toBe("refused");
    expect(change("access", { startEnd: { ...slot, default: "alien" } }).status).toBe("refused");
  });

  it("refuses any other pin, even with the right package", () => {
    for (const key of ["id", "version", "contentDigest"]) {
      const pin = { ...NOTATION_VOCABULARY.pin, [key]: "other" };
      expect(readNotationTable({ ...NOTATION_TABLE, pin }).status).toBe("refused");
    }
  });
});
