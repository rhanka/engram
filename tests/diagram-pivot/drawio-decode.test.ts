// RED C1 level 2 (r2 §4, r4 §7.2): the bounded reader's vocabulary refusals
// (DOCTYPE, other entities, XInclude, external targets) are closed codec
// refusals; a deflated diagram inflates under the same budgets; hostile bytes
// answer closed and a read of the written file is a frozen extract.
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { READ_BOUNDS } from "../../src/diagram-pivot/bounds.js";
import { extractDrawio, importDrawioFile } from "../../src/diagram-pivot/drawio/decode.js";
import type { ImportResult } from "../../src/diagram-pivot/port-change.js";
import {
  cellById, closed, codes, deflatedDiagram, editXml, inflateRaw, setAttr, writtenBytes,
} from "./drawio-fixtures.js";

function refusedForbidden(result: ImportResult, construct: string): void {
  closed(result);
  expect(result.status).toBe("refused");
  expect(result.diagnostics).toContainEqual(expect.objectContaining({
    kind: "refused", code: "codec-read-forbidden",
    message: expect.stringContaining(construct),
  }));
}

describe("drawio decode: forbidden constructs (C1 RED 2)", () => {
  it("refuses a DOCTYPE by name", () => {
    const text = new TextDecoder().decode(writtenBytes());
    const bytes = new TextEncoder().encode(
      `<!DOCTYPE mxfile [<!ENTITY xxe SYSTEM "file:///etc/passwd">]>${text}`,
    );
    refusedForbidden(importDrawioFile({ codec: "drawio", bytes }), "doctype");
  });

  it("refuses an external entity reference by name", () => {
    const bytes = editXml(writtenBytes(), (root) => {
      setAttr(cellById(root, "f-alpha"), "value", "&xxe;");
    });
    // editXml re-escapes the ampersand, so plant the raw reference instead.
    const raw = new TextDecoder().decode(bytes).replace('value="&amp;xxe;"', 'value="&xxe;"');
    expect(raw).toContain('value="&xxe;"');
    refusedForbidden(importDrawioFile({ codec: "drawio", bytes: new TextEncoder().encode(raw) }), "entity");
  });

  it("refuses an XInclude element by name", () => {
    const text = new TextDecoder().decode(writtenBytes());
    const bytes = new TextEncoder().encode(text.replace(
      "</root>",
      '<xi:include xmlns:xi="http://www.w3.org/2001/XInclude" href="elsewhere.xml"/></root>',
    ));
    refusedForbidden(importDrawioFile({ codec: "drawio", bytes }), "xinclude");
  });

  it("refuses an external target by name", () => {
    const bytes = editXml(writtenBytes(), (root) => {
      setAttr(cellById(root, "f-alpha"), "href", "https://example.invalid/elsewhere.xml");
    });
    refusedForbidden(importDrawioFile({ codec: "drawio", bytes }), "external-target");
  });
});

describe("drawio decode: a deflated diagram (C1 RED 5, r4 §7.2)", () => {
  it("inflates under the same budgets and reads clean with the host inflate port", () => {
    const bytes = deflatedDiagram(writtenBytes());
    const read = importDrawioFile({ codec: "drawio", bytes, inflateRaw });
    expect(read.status, JSON.stringify(read.diagnostics)).toBe("clean");
  });

  it("refuses a deflated diagram closed without an inflate port, never a partial read", () => {
    const read = importDrawioFile({ codec: "drawio", bytes: deflatedDiagram(writtenBytes()) });
    closed(read);
    expect(read.status).toBe("refused");
    expect(codes(read)).toContain("codec-read-malformed");
  });

  it("refuses inflated bytes over the per-entry budget by name", () => {
    const oversize = () => new Uint8Array(READ_BOUNDS.archive.inflatedPerEntryBytes + 1);
    const read = importDrawioFile({ codec: "drawio", bytes: deflatedDiagram(writtenBytes()), inflateRaw: oversize });
    closed(read);
    expect(read.status).toBe("refused");
    expect(read.diagnostics).toContainEqual(expect.objectContaining({
      kind: "refused", code: "codec-read-too-large", path: "archive.inflatedPerEntryBytes",
    }));
  });

  it("preserves literal percent sequences in plain inflated XML without URI decoding (m1)", () => {
    const plain = editXml(writtenBytes(), (root) => {
      setAttr(cellById(root, "f-alpha"), "value", "Alpha 100%20pure%25");
    });
    const read = extractDrawio(deflatedDiagram(plain, false), { inflateRaw });
    expect(read.status).toBe("ok");
    if (read.status !== "ok") throw new Error("unreachable");
    const alpha = read.observation.objects.find((object) => object.foreignId === "f-alpha");
    expect(alpha?.text).toBe("Alpha 100%20pure%25");
  });

  it("refuses a multi-diagram file closed (m2)", () => {
    const bytes = editXml(writtenBytes(), (root) => {
      const diagram = root.children.find((child) => typeof child !== "string" && child.name === "diagram");
      if (diagram === undefined || typeof diagram === "string") throw new Error("unreachable");
      root.children.push({ ...diagram, attributes: [{ name: "id", value: "diagram-2", namespaceURI: null }] });
    });
    const read = importDrawioFile({ codec: "drawio", bytes });
    closed(read);
    expect(read.status).toBe("refused");
    expect(read.diagnostics).toContainEqual(expect.objectContaining({
      kind: "refused", code: "codec-read-malformed", path: "diagram",
    }));
  });
});

describe("drawio decode: no throw, frozen output (C1 RED 6)", () => {
  it("reads the written file as a frozen extract", () => {
    const read = extractDrawio(writtenBytes());
    expect(read.status).toBe("ok");
    if (read.status !== "ok") throw new Error("unreachable");
    expect(Object.isFrozen(read)).toBe(true);
    expect(Object.isFrozen(read.carrier)).toBe(true);
    expect(Object.isFrozen(read.observation)).toBe(true);
    expect(Object.isFrozen(read.observation.objects)).toBe(true);
    expect(read.observation.objects.map((object) => object.foreignId)).toEqual(["f-alpha", "f-beta", "f-link"]);
    const alpha = read.observation.objects.find((object) => object.foreignId === "f-alpha");
    expect(alpha).toMatchObject({ ref: "entity:alpha", text: "Alpha", parent: null, placement: { box: [10, 20, 100, 40] } });
    const link = read.observation.objects.find((object) => object.foreignId === "f-link");
    expect(link?.ends).toEqual([
      { role: "source", foreignId: "f-alpha" },
      { role: "target", foreignId: "f-beta" },
    ]);
    expect(link?.placement).toEqual({ waypoints: [[110, 40], [200, 40]] });
  });

  it("never throws on hostile bytes and answers closed", () => {
    const inputs: Uint8Array[] = [
      new Uint8Array([]),
      new TextEncoder().encode("not xml at all"),
      new TextEncoder().encode("<mxfile><diagram>"),
      new TextEncoder().encode('<mxfile><diagram name="x">@@not-base64@@</diagram></mxfile>'),
      new Uint8Array([0xff, 0xfe, 0x00, 0x3c]),
      writtenBytes().slice(0, 40),
    ];
    for (const bytes of inputs) {
      let read: ImportResult | undefined;
      expect(() => { read = importDrawioFile({ codec: "drawio", bytes, inflateRaw }); }).not.toThrow();
      expect(read).toBeDefined();
      closed(read!);
    }
  });

  it("imports no node, host, clock or network module (purity)", () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const dir = resolve(here, "../../src/diagram-pivot/drawio");
    for (const name of ["codec.ts", "encode.ts", "decode.ts", "files.ts", "inflate.ts", "cell-read.ts", "cell-write.ts"]) {
      const text = readFileSync(join(dir, name), "utf8")
        .replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\/\/.*$/gm, "");
      expect(text, `${name} has no clock read`).not.toMatch(/\bDate\.now\b|\bnew Date\b|\bMath\.random\b|\bfetch\s*\(/);
      const specifiers = [...text.matchAll(/\bfrom\s+["']([^"']+)["']/g)].map((match) => match[1]!);
      for (const specifier of specifiers) {
        expect(specifier.startsWith("./") || specifier.startsWith("../"), `${name} imports ${specifier} relatively`).toBe(true);
        expect(specifier).not.toMatch(/^node:|^@sentropic\/|^@h2a\//);
      }
    }
  });
});
