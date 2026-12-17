import { existsSync } from "node:fs";
import { expect, it } from "vitest";
import type { NotationSlot } from "../../src/diagram-pivot/notation-table.js";
import { NOTATION_TABLE, NOTATION_VOCABULARY as vocab } from "../../src/diagram-pivot/notation-table.js";

const source = "/home/antoinefa/src/sent-tech-design-system/tmp/wt-ds-stable/packages/diagram-core/src";
const pin = {
  id: "diagram-notation", version: "2",
  contentDigest: "d8ea985f358cbbc74f8017af478a8c55310f3b9b3a737ecdcfde638b268b1483",
};

it("pins the published diagram-core vocabulary and generated table independently", () => {
  expect(vocab.package).toBe("@sentropic/diagram-core@0.20.0");
  expect(vocab.pin).toStrictEqual(pin);
  expect(NOTATION_TABLE.pin).toStrictEqual(pin);
});

it("uses pinned ids on every row and every branch, including defaults", () => {
  function check(slot: NotationSlot, ids: readonly string[]) {
    if (typeof slot === "string") expect(ids).toContain(slot);
    else {
      expect(Object.keys(slot).sort()).toEqual(["attribute", "default", "values"]);
      expect(ids).toContain(slot.default);
      for (const id of Object.values(slot.values)) expect(ids).toContain(id);
    }
  }
  for (const row of NOTATION_TABLE.rows) {
    if ("role" in row) {
      expect(vocab.roles).toContain(row.role);
      if (row.role === "entity-table") continue;
      expect(vocab.shapes).toContain(row.shape);
      expect(vocab.layerTokens).toContain(row.layerToken);
      if (row.icon !== undefined) check(row.icon, vocab.icons);
    } else {
      expect(vocab.encodings).toContain(row.encoding);
      if (row.encoding === "containment") continue;
      expect(vocab.strokeStyles).toContain(row.strokeStyle);
      check(row.startEnd, vocab.ends);
      check(row.endEnd, vocab.ends);
    }
  }
});

it.skipIf(!existsSync(source))("checks every committed id and the DS source pin against the stable tree", async () => {
  const ds = await import(/* @vite-ignore */ `${source}/notation-v2.ts`);
  expect(ds.DIAGRAM_NOTATION_V2_PIN).toStrictEqual(pin);
  for (const [ids, original] of [
    [vocab.shapes, ds.DIAGRAM_NOTATION_V2_SHAPES],
    [vocab.ends, ds.DIAGRAM_NOTATION_V2_ENDS],
    [vocab.strokeStyles, ds.DIAGRAM_NOTATION_V2_STROKE_STYLES],
    [vocab.layerTokens, ds.DIAGRAM_NOTATION_V2_LAYER_TOKENS],
    [vocab.encodings, ds.DIAGRAM_NOTATION_V2_ENCODINGS],
    [vocab.roles, ds.DIAGRAM_NOTATION_V2_ROLES],
  ]) expect(original).toEqual(expect.arrayContaining(ids));

  // Icons are open slots in v2. The ArchiMate block supplies their concrete ids.
  const { archimate2Notation: block } = await import(/* @vite-ignore */ `${source}/profiles/archimate2-notation.ts`);
  const icons = new Set<string>();
  for (const row of NOTATION_TABLE.rows) {
    if (row.profile !== "archimate@2") continue;
    if ("shape" in row) {
      const node = block.entityTypes[row.type];
      expect(row.role).toEqual(node.role);
      expect(row.shape).toEqual(node.shape);
      expect(row.layerToken).toEqual(node.layerToken.default ?? node.layerToken);
      expect(row.icon).toEqual(node.icon);
      if (typeof node.icon === "string") icons.add(node.icon);
      else if (node.icon) for (const id of Object.values<string>(node.icon.values)) icons.add(id);
    } else {
      const { encoding, startEnd, endEnd, strokeStyle } = block.relationTypes[row.type];
      expect(row).toMatchObject(encoding === "arrow" ? { encoding, startEnd, endEnd, strokeStyle } : { encoding });
    }
  }
  expect([...icons].sort()).toEqual([...vocab.icons].sort());
});
