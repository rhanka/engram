import { createHash } from "node:crypto";
import { expect } from "vitest";
import { toPivot } from "../../src/diagram-pivot/to-pivot.js";
import { makeDeckAdapter, type ReadVariantShapes } from "../../src/diagram-pivot/pptx/variant.js";
import type { ThemeRegistry } from "../../src/diagram-pivot/pptx/theme-profile.js";
import { prepared } from "./pptx-deck-fixtures.js";
import { drawing } from "./pptx-read-fixtures.js";
import { geometry, style } from "./pptx-node-fixture.js";

// Independent RFC 8785 subset for these string-leaf objects only.
export function digest(value: object) {
  function sorted(v: unknown): string {
    if (typeof v === "string") return JSON.stringify(v);
    const record = v as Record<string, unknown>;
    return "{" + Object.keys(record).sort().map(k => JSON.stringify(k) + ":" + sorted(record[k])).join(",") + "}";
  }
  return createHash("sha256").update(sorted(value), "utf8").digest("hex");
}
export const pin = {
  id: "sent-tech.light", version: "0.1.0",
  contentDigest: "2763f4b3d25623cfbd4c3e7b597c5cbde9832d4f7c9b01b30340dcbfdab13f86",
};
export const colours = {
  dk1: "0F172A", lt1: "FFFFFF", dk2: "475569", lt2: "F8FAFC", accent1: "4E79A7", accent2: "F28E2B",
  accent3: "E15759", accent4: "76B7B2", accent5: "59A14F", accent6: "EDC948", hlink: "0069A8", folHlink: "003665",
};
export const layers = {
  business: "FEF4B9", application: "D2EAFC", technology: "CCF3CC", physical: "D8ECD7", motivation: "E7DAFC",
  strategy: "F6E0C8", implementation: "FDE2E2", grouping: "F8FAFC", location: "F6E8DA", junction: "FFFFFF",
};
export function fixture() {
  const ids = ["text-primary", "surface-default", "text-secondary", "surface-subtle",
    ...[1, 2, 3, 4, 5, 6].map(n => "data-category" + n), "text-link", "action-primaryHover"];
  const slots = Object.fromEntries(Object.keys(colours).map((k, i) => [k, "--st-semantic-" + ids[i]]));
  const fills = Object.fromEntries(Object.keys(layers).map(k => [k, "--st-component-diagramArchimate-" + k + "Fill"]));
  const rgb = Object.fromEntries(Object.entries({ ...colours, ...layers }).map(([k, v]) => [slots[k] ?? fills[k]!, v]));
  return {
    id: "sent-tech.light", version: "0.1.0",
    source: { theme: "sent-tech", mode: "light", themes: "0.23.0", tokens: "0.22.0" },
    notationPin: { id: "diagram-notation", version: "2",
      contentDigest: "d8ea985f358cbbc74f8017af478a8c55310f3b9b3a737ecdcfde638b268b1483" },
    colours: slots, layers: fills, rgb,
    fonts: { majorFont: "--st-font-display", minorFont: "--st-font-sans" },
    faces: { "--st-font-display": "Inter", "--st-font-sans": "Inter" },
  };
}

export function section(id = "business", node = "business-actor") {
  const { source, ranks, frame, viewId, geometry, sides, scene } = prepared(id, { node });
  const envelope = {
    pin: { sourcePin: { commitOid: source.commitOid, sourceGraphDigestSha256: "a".repeat(64) } },
    projectionDigestSha256: "b".repeat(64), metadata: { label: id, kind: source.kind },
    semanticSubgraph: JSON.parse(source.semantic), viewDocument: JSON.parse(source.view),
  };
  return { envelope, ranks, frame, shapes: { frame, viewId, geometry, sides, scene } };
}

// Prepared placements stand in for the future DS reader. Never interpret opaque shapes in the codec.
export const read: ReadVariantShapes = shapes => ({
  status: "ok", placement: shapes as ReturnType<typeof section>["shapes"],
});
export function adapter(body: unknown = fixture(), selection: unknown = pin, registry: ThemeRegistry = [{ pin, body }]) {
  return makeDeckAdapter(toPivot, read, registry, selection, style.sizeEMU, "en");
}
export const expected = {
  locale: "en", sizeEMU: { width: 12192000, height: 6858000 },
  theme: { colours, majorFont: "Inter", minorFont: "Inter" }, layerColours: layers,
};
export const invalid = "codec-input-invalid", missing = "codec-input-missing", unsupported = "codec-contract-unsupported";
export function refused(result: unknown, path: string, code = invalid) {
  expect(result).toMatchObject({ status: "refused", diagnostics: [{ kind: "refused", code, path }] });
}
export function rejected(deck: ReturnType<typeof adapter>, path: string, code = invalid) {
  refused(deck.style, path, code);
  const result = deck.variant(section());
  refused(result, path, code);
  expect(result).toBe(deck.style);
}

export function erdSection() {
  const { record: { erd, original, scene } } = drawing("tables", 321, true);
  const { viewId, semantic, view } = original, base = section("tables");
  const envelope = { ...base.envelope, metadata: { label: "tables", kind: "erd-ie@1" },
    semanticSubgraph: JSON.parse(semantic), viewDocument: JSON.parse(view) };
  const layout = geometry({
    view: viewId, boxes: { a: erd!.rows.a![0]!.box, b: erd!.rows.b![0]!.box }, zoneBoxes: { area: scene },
    labels: { e: erd!.ends.e!.source!.markerBox }, routes: { e: [{ x: 145.321, y: 62.5 }, { x: 56, y: 42.5 }] },
    provenance: { a: "approximate", b: "approximate", area: "approximate", e: "approximate" },
  });
  const sides = { e: { source: "left", target: "right" } } as const;
  const shapes = { frame: base.frame, viewId, scene, geometry: layout, sides, erd };
  return { ...base, envelope, shapes };
}
