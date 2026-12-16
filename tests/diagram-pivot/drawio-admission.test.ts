// RED C1 level 2 (r2 §4, r4 §7.2): the reader admits cells against the carrier:
// a keyless cell is `added`, carrying its text and parent; a cell whose key or
// ref disagrees with its carrier entry is a closed refusal.
import { describe, expect, it } from "vitest";
import { extractDrawio, importDrawioFile } from "../../src/diagram-pivot/drawio/decode.js";
import {
  cellById, closed, codes, editXml, rootOf, setAttr, writtenBytes,
} from "./drawio-fixtures.js";
import { KEY_BETA, SECTION } from "./diff-fixtures.js";

describe("drawio decode: keys against the carrier (C1 RED 3)", () => {
  it("decodes a cell without a key as added, carrying its text and parent", () => {
    const bytes = editXml(writtenBytes(), (root) => {
      rootOf(root).children.push({
        name: "mxCell", namespaceURI: null,
        attributes: [
          { name: "id", value: "f-gamma", namespaceURI: null },
          { name: "value", value: "Gamma", namespaceURI: null },
          { name: "vertex", value: "1", namespaceURI: null },
          { name: "parent", value: "1", namespaceURI: null },
          { name: "engram-ref", value: "entity:gamma", namespaceURI: null },
        ],
        children: [{
          name: "mxGeometry", namespaceURI: null,
          attributes: [
            { name: "x", value: "300", namespaceURI: null },
            { name: "y", value: "20", namespaceURI: null },
            { name: "width", value: "100", namespaceURI: null },
            { name: "height", value: "40", namespaceURI: null },
            { name: "as", value: "geometry", namespaceURI: null },
          ],
          children: [],
        }],
      });
    });
    const read = importDrawioFile({ codec: "drawio", bytes });
    expect(read.status, JSON.stringify(read.diagnostics)).toBe("changed");
    if (read.status !== "changed") throw new Error("unreachable");
    expect(read.changeList.changes).toEqual([{
      sectionId: SECTION, key: "local:f-gamma", kind: "added", text: "Gamma", parent: null,
    }]);
  });

  it("refuses a cell whose key disagrees with its carrier entry, closed", () => {
    const bytes = editXml(writtenBytes(), (root) => {
      setAttr(cellById(root, "f-alpha"), "engram-key", KEY_BETA);
    });
    const read = importDrawioFile({ codec: "drawio", bytes });
    closed(read);
    expect(read.status).toBe("refused");
    expect(codes(read)).toContain("codec-read-malformed");
    expect(read.diagnostics[0]?.path).toContain("f-alpha");
  });

  it("refuses a cell whose ref disagrees with the tuple its key names", () => {
    const bytes = editXml(writtenBytes(), (root) => {
      setAttr(cellById(root, "f-alpha"), "engram-ref", "entity:beta");
    });
    const read = importDrawioFile({ codec: "drawio", bytes });
    closed(read);
    expect(read.status).toBe("refused");
  });

  it("refuses key removal from an existing bound cell while retaining id and ref (B1)", () => {
    const bytes = editXml(writtenBytes(), (root) => {
      const cell = cellById(root, "f-alpha");
      cell.attributes = cell.attributes.filter((attribute) => attribute.name !== "engram-key");
    });
    const extracted = extractDrawio(bytes);
    expect(extracted.status).toBe("refused");
    const read = importDrawioFile({ codec: "drawio", bytes });
    closed(read);
    expect(read.status).toBe("refused");
    expect(codes(read)).toContain("codec-read-malformed");
    expect(read.diagnostics[0]?.path).toContain("f-alpha");
  });

  it("refuses duplicate contradictory carrier metadata nodes (M1)", () => {
    const bytes = editXml(writtenBytes(), (root) => {
      const carrier = root.children.find((child) => typeof child !== "string" && child.name === "engram-carrier");
      if (carrier === undefined || typeof carrier === "string") throw new Error("unreachable");
      root.children.push({
        ...carrier,
        attributes: carrier.attributes.map((attribute) =>
          attribute.name === "sectionId" ? { ...attribute, value: "section-2" } : attribute),
        children: ['{"sectionId":"section-2","carrier":{}}'],
      });
    });
    const read = importDrawioFile({ codec: "drawio", bytes });
    closed(read);
    expect(read.status).toBe("refused");
    expect(codes(read)).toContain("codec-read-malformed");
  });
});
