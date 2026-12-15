// RED SH3: document extensions, tamper refusal, state refusal, tagged values.
import { describe, expect, it } from "vitest";
import { canonicalBytes, sha256Hex } from "../../src/ontology-guardian/canonical.js";
import { CODEC_STATE_FORMAT } from "../../src/diagram-pivot/codes.js";
import {
  CODEC_EXTENSION_TAMPER,
  SPARX_EXT_FORMAT,
  assertStateHasNoExtensions,
  openDocumentExtensions,
  readDocumentExtension,
  resolveTaggedValues,
  sealDocumentExtensions,
  upsertDocumentExtension,
} from "../../src/diagram-pivot/sparx-ext.js";
import { sealSparxState } from "../../src/diagram-pivot/sparx-state.js";

const utf8 = (text: string): Uint8Array => new TextEncoder().encode(text);
const cloneJson = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const baseline = {
  sectionId: "s1", viewId: "v1", documentDigest: "a".repeat(64),
  projectionDigest: "b".repeat(64), semanticDigest: "c".repeat(64), viewDigest: "d".repeat(64),
};

describe("sparx document extensions (SH3)", () => {
  it("preserves an unknown schema-valid extension payload byte-identical with no state", () => {
    const xml = "<ext:custom xmlns:ext=\"urn:sparx:ext:unknown\">\r\n  <raw>αβγ 01</raw>\r\n</ext:custom>";
    const raw = utf8(xml);
    const binary = new Uint8Array([0x00, 0x01, 0xfe, 0xff, 0x42]);
    const sealed = sealDocumentExtensions([
      { id: "ext-xml", namespace: "urn:sparx:ext:unknown", bytes: raw },
      { id: "ext-bin", namespace: "urn:sparx:ext:opaque", bytes: binary },
    ]);
    expect(sealed.status).toBe("ok");
    if (sealed.status !== "ok") throw new Error("extension seal refused");
    expect(sealed.holder.format).toBe(SPARX_EXT_FORMAT);
    // Mutating caller buffers after sealing must not alter the pinned holder.
    raw[0] = 0x58;
    binary[0] = 0x99;
    expect(assertStateHasNoExtensions(undefined, { codec: "oef", version: "0.1.0" })).toEqual({ status: "ok" });
    const reloaded = cloneJson(sealed.holder);
    const opened = openDocumentExtensions(reloaded);
    expect(opened.status).toBe("ok");
    if (opened.status !== "ok") throw new Error("extension open refused");
    expect(opened.extensions.map((e) => e.id)).toEqual(["ext-bin", "ext-xml"]);
    const gotXml = readDocumentExtension(reloaded, "ext-xml");
    const gotBin = readDocumentExtension(reloaded, "ext-bin");
    if (gotXml.status !== "ok" || gotBin.status !== "ok") throw new Error("read refused");
    expect(gotXml.extension?.bytes).toEqual(utf8(xml));
    expect(gotBin.extension?.bytes).toEqual(new Uint8Array([0x00, 0x01, 0xfe, 0xff, 0x42]));
  });

  it("refuses one changed byte in a stored payload with codec-extension-tamper", () => {
    const sealed = sealDocumentExtensions([
      { id: "ext-1", namespace: "urn:sparx:ext:ea", bytes: utf8("<ea:tag k=\"1\"/>") },
    ]);
    if (sealed.status !== "ok") throw new Error("seal refused");
    const entry = sealed.holder.extensions[0]!;
    const flipped = (Number.parseInt(entry.payload.slice(0, 2), 16) ^ 0x01).toString(16).padStart(2, "0");
    const tampered = { ...sealed.holder, extensions: [{ ...entry, payload: flipped + entry.payload.slice(2) }] };
    expect(openDocumentExtensions(tampered)).toMatchObject({
      status: "refused", diagnostics: [{ kind: "refused", code: CODEC_EXTENSION_TAMPER, path: "extensions[0].digest" }],
    });
    expect(readDocumentExtension(tampered, "ext-1")).toMatchObject({
      status: "refused", diagnostics: [{ kind: "refused", code: CODEC_EXTENSION_TAMPER }],
    });
    expect(openDocumentExtensions({ ...sealed.holder, extensions: [] })).toMatchObject({
      status: "refused", diagnostics: [{ kind: "refused", code: CODEC_EXTENSION_TAMPER, path: "digest" }],
    });
    expect(upsertDocumentExtension(tampered, { id: "ext-2", namespace: "urn:x", bytes: utf8("x") })).toMatchObject({
      status: "refused", diagnostics: [{ kind: "refused", code: CODEC_EXTENSION_TAMPER }],
    });
  });

  it("refuses an extension payload offered inside state", () => {
    const expectState = { codec: "xmi", version: "0.1.0" };
    const clean = sealSparxState({ codec: "xmi", version: "0.1.0", bindings: [], baselines: [baseline] });
    if (clean.status !== "ok") throw new Error("clean state refused");
    expect(assertStateHasNoExtensions(clean.state, expectState)).toEqual({ status: "ok" });
    const withOuter = { ...clean.state, extensions: [{ id: "ext-1", payload: "3c782f3e" }] };
    expect(assertStateHasNoExtensions(withOuter, expectState)).toMatchObject({
      status: "refused", diagnostics: [{ kind: "refused", code: "codec-state-invalid", path: "state.extensions" }],
    });
    const innerPayload = canonicalBytes({
      format: CODEC_STATE_FORMAT, bindings: [], baselines: [baseline], keys: [], recordBindings: {},
      extensionPayloads: { "ext-1": "3c782f3e" },
    });
    const withInner = { codec: "xmi", version: "0.1.0", payload: innerPayload, digest: sha256Hex(innerPayload) };
    expect(assertStateHasNoExtensions(withInner, expectState)).toMatchObject({
      status: "refused", diagnostics: [{ kind: "refused", code: "codec-state-invalid", path: "state.payload.extensionPayloads" }],
    });
  });

  it("never drops tagged values: maps, keeps as typed property, or refuses by name in strict mode", () => {
    const tags = [
      { name: "owner", value: "platform" },
      { name: "criticality", value: "high", type: "enum" },
      { name: "vendor.note", value: "kept-in-lax" },
    ];
    const lax = resolveTaggedValues(tags, { mapped: { owner: "attr.owner" }, typed: { criticality: "string" }, strict: false });
    expect(lax).toEqual({
      status: "ok",
      mapped: { "attr.owner": "platform" },
      properties: [
        { name: "criticality", type: "enum", value: "high" },
        { name: "vendor.note", type: "string", value: "kept-in-lax" },
      ],
    });
    if (lax.status === "ok") expect(Object.keys(lax.mapped).length + lax.properties.length).toBe(tags.length);
    expect(resolveTaggedValues(tags, { mapped: { owner: "attr.owner" }, typed: { criticality: "enum" }, strict: true })).toMatchObject({
      status: "refused",
      diagnostics: [{ kind: "refused", code: "codec-strict", path: "tags.vendor.note", message: expect.stringContaining("vendor.note") }],
    });
    expect(resolveTaggedValues(
      [{ name: "owner", value: "a" }, { name: "owner", value: "b" }],
      { mapped: { owner: "attr.owner" }, strict: false },
    )).toMatchObject({ status: "refused", diagnostics: [{ code: "codec-input-invalid", path: "tags[1].name" }] });
  });
});
