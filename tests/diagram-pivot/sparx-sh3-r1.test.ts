// RED SH3 review round 1: BLOCKING, MAJOR and MINOR reviewer witnesses.
import { describe, expect, it } from "vitest";
import type { Placement } from "../../src/diagram-pivot/port-change.js";
import { SPARX_EXT_FORMAT, openDocumentExtensions, readDocumentExtension, resolveTaggedValues, sealDocumentExtensions, upsertDocumentExtension } from "../../src/diagram-pivot/sparx-ext.js";
import type { DocumentExtensionInput, TaggedValue } from "../../src/diagram-pivot/sparx-ext.js";
import { SPARX_GEOM_FRAME, openViewPlacements, sealViewPlacements, validatePlacement } from "../../src/diagram-pivot/sparx-geom.js";
import { computeExtentHeight, invertPlacement, normalizePlacement, persistViewTransform, recoverToolPlacements } from "../../src/diagram-pivot/placement-transform.js";
import type { ViewPlacementTransform } from "../../src/diagram-pivot/placement-transform.js";

const utf8 = (text: string): Uint8Array => new TextEncoder().encode(text);
const cloneJson = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const diag = (code: string, path?: string) => (path ? { kind: "refused", code, path } : { kind: "refused", code });

describe("SH3 review round 1 regressions", () => {
  it("r1_refuses_cross_namespace_collision_and_preserves_opaque_extension", () => {
    const raw = utf8("<opaque>keep-me</opaque>");
    const sealed = sealDocumentExtensions([{ id: "placement-transform:v1", namespace: "urn:sparx:ext:opaque", bytes: raw }]);
    if (sealed.status !== "ok") throw new Error("opaque seal refused");
    const tx: ViewPlacementTransform = { view: "v1", frame: SPARX_GEOM_FRAME, origin: [10, 20], scale: 1, mirror: false };
    expect(persistViewTransform(sealed.holder, tx)).toMatchObject({ status: "refused", diagnostics: [diag("codec-key-collision")] });
    expect(upsertDocumentExtension(sealed.holder, { id: "placement-transform:v1", namespace: "urn:sparx:ext:other", bytes: utf8("overwrite") }))
      .toMatchObject({ status: "refused", diagnostics: [diag("codec-key-collision")] });
    const preserved = readDocumentExtension(cloneJson(sealed.holder), "placement-transform:v1");
    expect(preserved.status).toBe("ok");
    if (preserved.status === "ok") {
      expect(preserved.extension?.namespace).toBe("urn:sparx:ext:opaque");
      expect(preserved.extension?.bytes).toEqual(raw);
    }
    expect(upsertDocumentExtension(sealed.holder, { id: "placement-transform:v1", namespace: "urn:sparx:ext:opaque", bytes: utf8("v2") }).status).toBe("ok");
  });

  it("r1_preserves_proto_occurrence_and_proto_mapped_tag", () => {
    const rawPlacements = JSON.parse('{"__proto__":{"box":[10,20,30,40]}}') as Readonly<Record<string, Placement>>;
    const sealed = sealViewPlacements({ view: "v1", frame: SPARX_GEOM_FRAME, placements: rawPlacements });
    expect(sealed.status).toBe("ok");
    if (sealed.status !== "ok") throw new Error("proto placement seal refused");
    expect(Object.hasOwn(sealed.viewPlacements.placements, "__proto__")).toBe(true);
    const reopened = openViewPlacements(cloneJson(sealed.viewPlacements), sealed.digest);
    expect(reopened.status).toBe("ok");
    if (reopened.status === "ok") {
      expect(Object.hasOwn(reopened.viewPlacements.placements, "__proto__")).toBe(true);
      expect(reopened.viewPlacements.placements["__proto__"]).toEqual({ box: [10, 20, 30, 40] });
    }
    const persisted = persistViewTransform(undefined, { view: "v1", frame: SPARX_GEOM_FRAME, origin: [10, 20], scale: 2, mirror: false });
    if (persisted.status !== "ok") throw new Error("persist refused");
    const pivot = JSON.parse('{"__proto__":{"box":[0,0,60,80]}}') as Readonly<Record<string, Placement>>;
    const recovered = recoverToolPlacements(cloneJson(persisted.holder), "v1", pivot, true);
    expect(recovered.status).toBe("ok");
    if (recovered.status === "ok") {
      expect(Object.hasOwn(recovered.placements, "__proto__")).toBe(true);
      expect(cloneJson(recovered.placements)["__proto__"]).toEqual({ box: [10, 20, 30, 40] });
    }
    const tagged = resolveTaggedValues([{ name: "owner", value: "platform" }], { mapped: { owner: "__proto__" }, strict: true });
    expect(tagged.status).toBe("ok");
    if (tagged.status === "ok") {
      expect(Object.hasOwn(tagged.mapped, "__proto__")).toBe(true);
      expect(tagged.mapped["__proto__"]).toBe("platform");
      expect(cloneJson(tagged.mapped)["__proto__"]).toBe("platform");
    }
    expect(resolveTaggedValues([{ name: "a", value: "1" }, { name: "b", value: "2" }], { mapped: { a: "__proto__", b: "__proto__" }, strict: true }))
      .toMatchObject({ status: "refused", diagnostics: [diag("codec-input-invalid")] });
  });

  it("r1_refuses_overflowing_and_lossy_placement_transforms", () => {
    const scaleTwo: ViewPlacementTransform = { view: "v1", frame: SPARX_GEOM_FRAME, origin: [0, 0], scale: 2, mirror: false };
    expect(normalizePlacement(scaleTwo, { box: [Number.MAX_VALUE, 0, 10, 10] }))
      .toMatchObject({ status: "refused", diagnostics: [diag("codec-input-invalid", "placement.box[0]")] });
    expect(normalizePlacement(scaleTwo, { waypoints: [[Number.MAX_VALUE, 0], [0, 0]] }))
      .toMatchObject({ status: "refused", diagnostics: [diag("codec-input-invalid", "placement.waypoints[0]")] });
    const hugeOrigin: ViewPlacementTransform = { view: "v2", frame: SPARX_GEOM_FRAME, origin: [1e20, 0], scale: 1, mirror: false };
    expect(normalizePlacement(hugeOrigin, { box: [10, 0, 20, 30] }))
      .toMatchObject({ status: "refused", diagnostics: [diag("codec-input-invalid", "placement.box[0]")] });
    expect(invertPlacement(hugeOrigin, { box: [10, 0, 20, 30] }))
      .toMatchObject({ status: "refused", diagnostics: [diag("codec-input-invalid", "placement.box[0]")] });
    expect(normalizePlacement(hugeOrigin, { waypoints: [[10, 0], [20, 0]] }))
      .toMatchObject({ status: "refused", diagnostics: [diag("codec-input-invalid", "placement.waypoints[0]"), diag("codec-input-invalid", "placement.waypoints[1]")] });
  });

  it("r1_computeExtentHeight_returns_undefined_without_throwing_on_malformed_placements", () => {
    expect(computeExtentHeight({ a: null } as unknown as Readonly<Record<string, Placement>>)).toBeUndefined();
    expect(computeExtentHeight({ a: {} } as unknown as Readonly<Record<string, Placement>>)).toBeUndefined();
    expect(computeExtentHeight({ a: { box: null } } as unknown as Readonly<Record<string, Placement>>)).toBeUndefined();
    expect(computeExtentHeight(null as unknown as Readonly<Record<string, Placement>>)).toBeUndefined();
    expect(computeExtentHeight({ a: { box: [0, 0, -10, 20] } })).toBeUndefined();
  });

  it("r1_refuses_sparse_array_holes_with_codec_input_invalid", () => {
    expect(validatePlacement({ waypoints: Array(2) })).toMatchObject({
      status: "refused", diagnostics: [diag("codec-input-invalid", "placement.waypoints[0]"), diag("codec-input-invalid", "placement.waypoints[1]")],
    });
    expect(sealDocumentExtensions(Array(1) as unknown as readonly DocumentExtensionInput[]))
      .toMatchObject({ status: "refused", diagnostics: [diag("codec-input-invalid", "extensions[0]")] });
    expect(openDocumentExtensions({ format: SPARX_EXT_FORMAT, extensions: Array(1), digest: "a".repeat(64) }))
      .toMatchObject({ status: "refused", diagnostics: [diag("codec-input-invalid", "extensions[0]")] });
    const sparseTags: TaggedValue[] = [];
    sparseTags[1] = { name: "owner", value: "platform" };
    expect(resolveTaggedValues(sparseTags, { mapped: {} }))
      .toMatchObject({ status: "refused", diagnostics: [diag("codec-input-invalid", "tags[0]")] });
  });

  it("r1_persists_two_views_with_opaque_payload_and_reloads_once", () => {
    const opaqueBytes = new Uint8Array([0x00, 0x3c, 0x65, 0x78, 0x74, 0x2f, 0x3e, 0xff]);
    const base = sealDocumentExtensions([{ id: "ext-opaque", namespace: "urn:sparx:ext:opaque", bytes: opaqueBytes }]);
    if (base.status !== "ok") throw new Error("base seal refused");
    const tx1: ViewPlacementTransform = { view: "v-one", frame: SPARX_GEOM_FRAME, origin: [100, 200], scale: 2, mirror: false };
    const tx2: ViewPlacementTransform = { view: "v-two", frame: SPARX_GEOM_FRAME, origin: [20, 40], scale: 1, mirror: true, extentHeight: 300 };
    const h1 = persistViewTransform(base.holder, tx1);
    if (h1.status !== "ok") throw new Error("persist v1 refused");
    const h2 = persistViewTransform(h1.holder, tx2);
    if (h2.status !== "ok") throw new Error("persist v2 refused");
    const reloaded = cloneJson(h2.holder);
    const tool1: Placement = { box: [130, 250, 40, 20] };
    const tool2: Placement = { box: [50, 60, 80, 30] };
    const p1 = normalizePlacement(tx1, tool1), p2 = normalizePlacement(tx2, tool2);
    if (p1.status !== "ok" || p2.status !== "ok") throw new Error("normalize refused");
    const r1 = recoverToolPlacements(reloaded, "v-one", { "occ-1": p1.placement }, true);
    const r2 = recoverToolPlacements(reloaded, "v-two", { "occ-2": p2.placement }, true);
    expect(r1.status).toBe("ok");
    expect(r2.status).toBe("ok");
    if (r1.status === "ok") expect(r1.placements["occ-1"]).toEqual(tool1);
    if (r2.status === "ok") expect(r2.placements["occ-2"]).toEqual(tool2);
    const ext = readDocumentExtension(reloaded, "ext-opaque");
    expect(ext.status).toBe("ok");
    if (ext.status === "ok") expect(ext.extension?.bytes).toEqual(opaqueBytes);
  });
});
