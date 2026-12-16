import { describe, expect, it } from "vitest";
import { openState } from "../../src/diagram-pivot/state.js";
import { canonicalBytes } from "../../src/ontology-guardian/canonical.js";
import { checkMetadataLeaks, type MetadataLeakArtifact } from "../../src/diagram-pivot/metadata-check.js";
import {
  bindMetadataIdentifier, lookupMetadataBinding, openMetadataBindings, restoreMetadataIdentifiers,
  sealMetadataBindings, substituteMetadataIdentifiers, type MetadataBindingKey, type MetadataBindings,
} from "../../src/diagram-pivot/metadata-bind.js";

type AnyDoc = Record<string, any>;
const KEY1: MetadataBindingKey = { dialect: "xmi-2.5.1", tool: "toolA", extender: "ext-1", sourceId: "elem::42/alpha" };
const KEY2: MetadataBindingKey = { dialect: "xmi-2.5.1", tool: "toolA", extender: "ext-2", sourceId: "elem::42/alpha" };
const CTX = { dialect: "xmi-2.5.1" as const, tool: "toolA" };
const bindOk = (bindings: MetadataBindings, key: MetadataBindingKey, pivotKey: string): MetadataBindings => {
  const r = bindMetadataIdentifier(bindings, key, pivotKey);
  if (r.status !== "ok") throw new Error(`bind refused: ${r.diagnostics.map((d) => d.code).join(",")}`);
  return r.bindings;
};
const twoExtenders = (): MetadataBindings => bindOk(bindOk([], KEY1, "entity/ent-1"), KEY2, "entity/ent-1");

describe("MH2 dialect-qualified bindings, substitution and leak gate", () => {
  it("binds the identical identifier under two extenders as two quadruples to one pivot key (E2)", () => {
    const bindings = twoExtenders();
    expect(bindings).toHaveLength(2);
    for (const key of [KEY1, KEY2]) {
      const found = lookupMetadataBinding(bindings, key);
      expect(found.status).toBe("ok");
      if (found.status === "ok") expect(found.pivotKey).toBe("entity/ent-1");
    }
  });

  it("refuses remapping a quadruple, a key without tool or extender, and a missing lookup", () => {
    const bindings = twoExtenders();
    const remap = bindMetadataIdentifier(bindings, KEY1, "entity/ent-2");
    expect(remap.status).toBe("refused");
    if (remap.status === "refused") expect(remap.diagnostics.map((d) => d.code)).toContain("codec-binding-conflict");
    for (const bad of [{ ...KEY1, tool: "" }, { ...KEY1, extender: "" }, { ...KEY1, sourceId: "" }]) {
      expect(bindMetadataIdentifier(bindings, bad, "entity/ent-1").status).toBe("refused");
      expect(lookupMetadataBinding(bindings, bad).status).toBe("refused");
    }
    const missing = lookupMetadataBinding(bindings, { ...KEY1, extender: "ext-9" });
    expect(missing.status).toBe("refused");
    if (missing.status === "refused") expect(missing.diagnostics.map((d) => d.code)).toContain("codec-binding-missing");
  });

  it("substitutes per extender before pinning and restores on export", () => {
    let bindings = bindOk([], { dialect: "xmi-2.5.1", tool: "toolA", extender: "ext-1", sourceId: "shared-id" }, "entity/ent-1");
    bindings = bindOk(bindings, { dialect: "xmi-2.5.1", tool: "toolA", extender: "ext-2", sourceId: "shared-id" }, "entity/ent-2");
    const fragments = [
      { extender: "ext-1", text: `<ext id="shared-id" ref="shared-id"/>`, identifiers: ["shared-id"] },
      { extender: "ext-2", text: `<ext id="shared-id"/>`, identifiers: ["shared-id"] },
    ];
    const sub = substituteMetadataIdentifiers(fragments, bindings, CTX);
    expect(sub.status).toBe("ok");
    if (sub.status !== "ok") return;
    expect(sub.fragments[0]!.text).toBe(`<ext id="entity/ent-1" ref="entity/ent-1"/>`);
    expect(sub.fragments[1]!.text).toBe(`<ext id="entity/ent-2"/>`);
    const restored = restoreMetadataIdentifiers(
      sub.fragments.map((f) => ({ extender: f.extender, text: f.text, identifiers: [f.text.includes("ent-1") ? "entity/ent-1" : "entity/ent-2"] })),
      bindings, CTX,
    );
    expect(restored.status).toBe("ok");
    if (restored.status === "ok") {
      expect(restored.fragments[0]!.text).toBe(fragments[0]!.text);
      expect(restored.fragments[1]!.text).toBe(fragments[1]!.text);
    }
  });

  it("refuses an opaque payload at substitution and a missing binding at restore", () => {
    const bindings = twoExtenders();
    const opaque = substituteMetadataIdentifiers([{ extender: "ext-1", text: `<ext id="unbound-id"/>`, identifiers: ["unbound-id"] }], bindings, CTX);
    expect(opaque.status).toBe("refused");
    if (opaque.status === "refused") expect(opaque.diagnostics.map((d) => d.code)).toContain("codec-metadata-binding-opaque");
    const missing = restoreMetadataIdentifiers([{ extender: "ext-1", text: `<ext id="entity/ent-9"/>`, identifiers: ["entity/ent-9"] }], bindings, CTX);
    expect(missing.status).toBe("refused");
    if (missing.status === "refused") expect(missing.diagnostics.map((d) => d.code)).toContain("codec-binding-missing");
    const derived = substituteMetadataIdentifiers(
      [{ extender: "ext-1", text: `<ext id="derived-1"/>`, identifiers: ["derived-1"] }], bindings, { ...CTX, derived: ["derived-1"] },
    );
    expect(derived.status).toBe("ok");
    if (derived.status === "ok") expect(derived.fragments[0]!.text).toContain("derived-1");
  });

  it("keeps bindings in CodecState only, sealed and reopened by quadruple", () => {
    const bindings = twoExtenders();
    const sealed = sealMetadataBindings(undefined, "xmi", "1", bindings);
    expect(sealed.status).toBe("ok");
    if (sealed.status !== "ok") return;
    expect(sealed.state.payload).toContain("elem::42/alpha");
    expect(openState(sealed.state, { codec: "xmi", version: "1" }).status).toBe("ok");
    const opened = openMetadataBindings(sealed.state, { codec: "xmi", version: "1" });
    expect(opened.status).toBe("ok");
    if (opened.status === "ok") expect(opened.bindings).toEqual(bindings);
    const remapped = sealMetadataBindings(sealed.state, "xmi", "1", bindOk([], KEY1, "entity/ent-2") as MetadataBindings);
    expect(remapped.status).toBe("refused");
    if (remapped.status !== "refused") throw new Error("sealed remap was not refused");
    expect(remapped.diagnostics.map((d) => d.code)).toEqual(["codec-binding-conflict"]);
    const doc: AnyDoc = { elements: [{ entity: "ent-1", attributes: { note: `<ext id="entity/ent-1"/>` } }] };
    expect(canonicalBytes(doc)).not.toContain("elem::42/alpha");
  });

  it("leaks a raw bound identifier everywhere it is planted and nowhere after substitution", () => {
    const bindings = twoExtenders();
    const raw = `<ext id="elem::42/alpha"/>`;
    const sub = substituteMetadataIdentifiers([{ extender: "ext-1", text: raw, identifiers: ["elem::42/alpha"] }], bindings, CTX);
    expect(sub.status).toBe("ok");
    if (sub.status !== "ok") return;
    const pinned = sub.fragments[0]!.text;
    const dirty: MetadataLeakArtifact = {
      pivot: { elements: [{ entity: "ent-1", attributes: { note: raw } }] },
      facet: [{ subject: "entity/ent-1", fields: { alias: "elem::42/alpha" } }],
      carrier: pinned,
      report: { dispositions: [] },
      diagnostics: [{ kind: "refused", code: "codec-input-invalid", message: "clean", path: "x" }],
    };
    const leaks = checkMetadataLeaks(bindings, dirty);
    expect(leaks.length).toBeGreaterThan(0);
    expect(leaks.every((d) => d.code === "codec-metadata-guid-leaked")).toBe(true);
    expect(leaks.some((d) => (d.path ?? "").startsWith("pivot"))).toBe(true);
    expect(leaks.some((d) => (d.path ?? "").startsWith("facet"))).toBe(true);
    expect(leaks.every((d) => !d.message.includes("elem::42/alpha"))).toBe(true);
    const clean: MetadataLeakArtifact = {
      pivot: { elements: [{ entity: "ent-1", attributes: { note: pinned } }] },
      facet: [{ subject: "entity/ent-1", fields: { alias: "Alpha" } }],
      carrier: pinned,
      report: { dispositions: [] },
      diagnostics: [{ kind: "refused", code: "codec-input-invalid", message: "clean", path: "x" }],
    };
    expect(checkMetadataLeaks(bindings, clean)).toEqual([]);
  });
});
