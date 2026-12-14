import { describe, expect, it } from "vitest";
import {
  CLOSED_TABLE_COLUMNS,
  checkUniqueIds,
  parseLayerRows,
  parseMultiplicity,
  parseNodeRows,
  parseRelationRows,
  parseStandardRows,
} from "../../src/refstd/rows.js";

const NODE_HEADER =
  "id,label,type,layer,standard,version,source_access,license_status,evidence,source_ref,definition";
const REL_HEADER =
  "id,type,source,target,version,evidence,source_ref,source_multiplicity,target_multiplicity";

describe("refstd/rows RED suite", () => {
  it("accepts a clean node registry with BOM, CRLF, and quoted commas", () => {
    const csv = [
      `\uFEFF${NODE_HEADER}`,
      'n-1,"Party, Core",InformationClass,info,std-alpha,1.0,public,open,read,doc:alpha/1,Canonical party',
      "n-2,Account Role,InformationClass,info,std-alpha,1.0,public,unverified,snippet,doc:alpha/2,",
    ].join("\r\n");
    const res = parseNodeRows(csv);
    expect(res.ok).toBe(true);
    expect(res.diagnostics).toEqual([]);
    expect(res.rows).toHaveLength(2);
    expect(res.rows[0]?.label).toBe("Party, Core");
    expect(res.rows[1]?.definition).toBe("");
  });

  it("refuses a foreign column in a node registry (RED: foreign column)", () => {
    const csv = [
      `${NODE_HEADER},notes`,
      "n-1,Party Entity,InformationClass,info,std-alpha,1.0,public,open,read,doc:alpha/1,,hidden prose",
    ].join("\n");
    const res = parseNodeRows(csv);
    expect(res.ok).toBe(false);
    expect(res.rows).toEqual([]);
    expect(res.diagnostics.some((d) => d.code === "refstd-column-invalid" && d.subjectRef === "notes")).toBe(true);
  });

  it("refuses foreign columns in relations, standards, and layers", () => {
    const relCsv = `${REL_HEADER},multiplicity_status\nr-1,associates,n-1,n-2,1.0,read,doc:alpha/1,1,0..*,verified`;
    const stdCsv = "id,label,kind,sector,notes\nstd-alpha,Alpha,external,sector-a,extra";
    const layerCsv = "id,label,standard,kind,license_status,license_ref,extra\nl-1,Info,std-alpha,information,open,lic-1,bad";
    expect(parseRelationRows(relCsv).diagnostics.some((d) => d.code === "refstd-column-invalid")).toBe(true);
    expect(parseStandardRows(stdCsv).diagnostics.some((d) => d.code === "refstd-column-invalid")).toBe(true);
    expect(parseLayerRows(layerCsv).diagnostics.some((d) => d.code === "refstd-column-invalid")).toBe(true);
    expect(CLOSED_TABLE_COLUMNS.node).not.toContain("notes");
  });

  it("refuses duplicate ids within a table and across tables (RED: duplicate id)", () => {
    const dupNodeCsv = [
      NODE_HEADER,
      "n-1,First,Capability,cap,std-alpha,1.0,public,open,read,doc:alpha/1,First def",
      "n-1,Second,Capability,cap,std-alpha,1.0,public,open,read,doc:alpha/2,Second def",
    ].join("\n");
    const nodeRes = parseNodeRows(dupNodeCsv);
    expect(nodeRes.ok).toBe(false);
    expect(nodeRes.rows).toEqual([]);
    expect(nodeRes.diagnostics.some((d) => d.code === "refstd-input-invalid" && d.subjectRef === "n-1")).toBe(true);

    const dupRelCsv = [
      REL_HEADER,
      "r-1,composes,n-1,n-2,1.0,read,doc:alpha/1,,",
      "r-1,specializes,n-2,n-3,1.0,read,doc:alpha/2,,",
    ].join("\n");
    expect(parseRelationRows(dupRelCsv).diagnostics.some((d) => d.code === "refstd-input-invalid" && d.subjectRef === "r-1")).toBe(true);

    const cross = checkUniqueIds([{ id: "shared-1" }, { id: "" }, { id: "shared-1" }], "registry");
    expect(cross.some((d) => d.code === "refstd-input-invalid" && d.subjectRef === "shared-1")).toBe(true);
    expect(cross.some((d) => d.code === "refstd-input-invalid" && d.path === "/registry/1/id")).toBe(true);
  });

  it("refuses bare * multiplicity and accepts valid bounds (RED: bare * multiplicity)", () => {
    for (const bad of ["*", " * ", "0", "0..0", "2..1", "01..2", "1..", "..1", "many", "9".repeat(25), 5, null]) {
      expect(parseMultiplicity(bad).ok).toBe(false);
    }
    expect(parseMultiplicity("0..1")).toEqual({ ok: true, multiplicity: { raw: "0..1", min: 0, max: 1 } });
    expect(parseMultiplicity("1")).toEqual({ ok: true, multiplicity: { raw: "1", min: 1, max: 1 } });
    expect(parseMultiplicity("2..5")).toEqual({ ok: true, multiplicity: { raw: "2..5", min: 2, max: 5 } });
    expect(parseMultiplicity("0..*")).toEqual({ ok: true, multiplicity: { raw: "0..*", min: 0, max: null } });
    expect(parseMultiplicity("1..*")).toEqual({ ok: true, multiplicity: { raw: "1..*", min: 1, max: null } });
    expect(parseMultiplicity("")).toEqual({ ok: true, multiplicity: undefined });

    const bareStarCsv = `${REL_HEADER}\nr-1,associates,n-1,n-2,1.0,read,doc:alpha/1,1,*`;
    const res = parseRelationRows(bareStarCsv);
    expect(res.ok).toBe(false);
    expect(res.rows).toEqual([]);
    expect(res.diagnostics.some((d) => d.code === "refstd-column-invalid")).toBe(true);
  });

  it("accepts multiplicities on associates and refuses them on other relation types", () => {
    const okCsv = [
      REL_HEADER,
      "r-1,associates,n-1,n-2,1.0,read,doc:alpha/1,0..1,1..*",
      "r-2,composes,n-1,n-3,1.0,read,doc:alpha/2,,",
    ].join("\n");
    const okRes = parseRelationRows(okCsv);
    expect(okRes.ok).toBe(true);
    expect(okRes.rows[0]?.source_multiplicity).toEqual({ raw: "0..1", min: 0, max: 1 });
    expect(okRes.rows[0]?.target_multiplicity).toEqual({ raw: "1..*", min: 1, max: null });
    expect(okRes.rows[1]?.source_multiplicity).toBeUndefined();

    const badRel = parseRelationRows(`${REL_HEADER}\nr-2,composes,n-1,n-3,1.0,read,doc:alpha/2,1,`);
    expect(badRel.ok).toBe(false);
    expect(badRel.diagnostics.some((d) => d.code === "refstd-column-invalid")).toBe(true);
    const missingEnd = parseRelationRows(`${REL_HEADER}\nr-3,composes,n-1,,1.0,read,doc:alpha/2,,`);
    expect(missingEnd.ok).toBe(false);
    expect(missingEnd.diagnostics.some((d) => d.code === "refstd-input-invalid")).toBe(true);
  });

  it("returns closed sorted results and never throws on malformed or non-string input", () => {
    for (const bad of [null, undefined, 42, "", "   \n", '"unclosed', "id,id\na,b", "id,,label\na,x,b", "label\nalpha", "id,label\n,empty"]) {
      const res = parseNodeRows(bad);
      expect(res.ok).toBe(false);
      expect(res.rows).toEqual([]);
      expect(res.diagnostics.length).toBeGreaterThan(0);
    }
    const widthMismatch = parseNodeRows(`${NODE_HEADER}\nn-1,only-two-cols`);
    expect(widthMismatch.ok).toBe(false);
    expect(widthMismatch.diagnostics[0]?.code).toBe("refstd-input-invalid");
    const blankCol = parseNodeRows("id,,label\na,x,b");
    expect(blankCol.ok).toBe(false);
    expect(blankCol.diagnostics.some((d) => d.code === "refstd-column-invalid" && d.path === "/header/1")).toBe(true);
    const stdOk = parseStandardRows("id,label,kind,sector\nstd-alpha,Alpha,external,sector-a");
    const layerOk = parseLayerRows("id,label,standard,kind,license_status,license_ref\nl-1,Info,std-alpha,information,open,lic-1");
    expect(stdOk.ok).toBe(true);
    expect(layerOk.ok).toBe(true);
  });
});
