import { describe, expect, it } from "vitest";
import { openDocumentExtensions } from "../../src/diagram-pivot/sparx-ext.js";
import { admitXmi } from "../../src/diagram-pivot/xmi/xmi-admit.js";
import { XMI_INVENTORY_PINS } from "../../src/diagram-pivot/xmi/xmi-inventory.js";
import { XMI_SCHEMA_BYTE_EVIDENCE, checkSchemaByteEvidence, schemaPinOf } from "../../src/diagram-pivot/xmi/xmi-schema-pin.js";
import { XMI_CONSTRUCT_CASES } from "./xmi-inventory-cases.js";
import { countsOf, findNamed, namesOf, preserved, shapeOf } from "./xmi-sh3-preserve.js";

const dec = new TextDecoder();
const DISTINCT_BYTES = `sha256:${"0123456789abcdef".repeat(4)}`;
const caseOf = (id: string) => {
  const found = XMI_CONSTRUCT_CASES.find((item) => item.id === id);
  if (!found) throw new Error(`missing construct case ${id}`);
  return found;
};

const reopenedBytes = (witness: Uint8Array, id: string): Uint8Array => {
  const res = admitXmi(witness);
  expect(res.status, `${id} admits`).toBe("ok");
  if (res.status !== "ok") throw new Error(`${id} refused`);
  const opened = openDocumentExtensions(res.holder);
  expect(opened.status, `${id} SH3 open`).toBe("ok");
  if (opened.status !== "ok" || opened.extensions.length !== 1) throw new Error(`${id} SH3 open failed`);
  return opened.extensions[0]!.bytes;
};

describe("Sparx XMI inventory review round 3 (M2)", () => {
  it("r3_names_the_descriptor_digest_and_keeps_absent_schema_byte_evidence_as_a_draft", () => {
    const pins = XMI_INVENTORY_PINS as unknown as Readonly<Record<string, unknown>>;
    expect(pins.descriptorDigest, "the descriptor digest is named for what it hashes").toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(Object.hasOwn(pins, "schemaDigest"), "no pin may authenticate schema bytes by name").toBe(false);
    const res = admitXmi(caseOf("ext.tag").witness);
    expect(res.status).toBe("ok");
    if (res.status !== "ok") return;
    expect(res.schemaPin.descriptorDigest).toBe(pins.descriptorDigest);
    expect(res.schemaPin.schemaBytes).toEqual({ status: "absent" });
    expect(res.schemaPin.standing).toBe("draft");
  });

  it("r3_refuses_the_descriptor_digest_as_schema_byte_evidence_and_confirms_only_verified_bytes", () => {
    const descriptor = XMI_INVENTORY_PINS.descriptorDigest;
    const witness = caseOf("ext.tag").witness;
    const reused = { status: "externally-verified" as const, digest: descriptor, verifier: "oss-review", acquired: "2026-05-01" };
    expect(checkSchemaByteEvidence(descriptor, reused)).toMatchObject({ status: "refused", diagnostics: [{ code: "codec-input-invalid", path: "schemaByteEvidence.digest" }] });
    expect(checkSchemaByteEvidence(descriptor, { status: "absent", digest: descriptor })).toMatchObject({ status: "refused", diagnostics: [{ path: "schemaByteEvidence" }] });
    expect(checkSchemaByteEvidence(descriptor, { status: "externally-verified", digest: DISTINCT_BYTES })).toMatchObject({ status: "refused", diagnostics: [{ path: "schemaByteEvidence" }] });
    expect(checkSchemaByteEvidence(descriptor, XMI_SCHEMA_BYTE_EVIDENCE)).toBeUndefined();
    expect(schemaPinOf(descriptor, XMI_SCHEMA_BYTE_EVIDENCE)).toEqual({ descriptorDigest: descriptor, schemaBytes: { status: "absent" }, standing: "draft" });
    expect(schemaPinOf(descriptor, { status: "externally-verified", digest: DISTINCT_BYTES, verifier: "oss-review", acquired: "2026-05-01" }).standing).toBe("confirmed");
    expect(admitXmi(witness, { schemaByteEvidence: reused })).toMatchObject({ status: "refused", diagnostics: [{ path: "schemaByteEvidence.digest" }] });
    const confirmed = admitXmi(witness, { schemaByteEvidence: { status: "externally-verified", digest: DISTINCT_BYTES, verifier: "oss-review", acquired: "2026-05-01" } });
    expect(confirmed.status).toBe("ok");
    if (confirmed.status === "ok") expect(confirmed.schemaPin.standing).toBe("confirmed");
    const draft = admitXmi(witness);
    expect(draft.status).toBe("ok");
    if (draft.status === "ok") expect(draft.schemaPin.standing).toBe("draft");
  });

  it("r3_asserts_exact_element_names_and_preserved_witness_values_after_SH3_reopening", () => {
    for (const item of XMI_CONSTRUCT_CASES) {
      expect(item.element.startsWith("<"), `${item.id} declares an exact element name, not a fragment`).toBe(false);
      if (item.part !== "extension") continue;
      const reopened = reopenedBytes(item.witness, item.id);
      expect(namesOf(shapeOf(reopened)!), `${item.id} exact element name`).toContain(item.element);
      expect(preserved(reopened, item.witness), `${item.id} exact preservation`).toBe(true);
    }
    const tagCase = caseOf("ext.tag"), tagsCase = caseOf("ext.tags");
    const tag = findNamed(shapeOf(reopenedBytes(tagCase.witness, "ext.tag"))!, "tag");
    expect(tag?.attrs).toEqual(["xmi:id=T1", "name=k", "value=v"]);
    expect(tag?.text).toBe("");
    const reopenedTags = reopenedBytes(tagsCase.witness, "ext.tags");
    expect(dec.decode(reopenedTags).includes("<tag"), "a substring check cannot tell <tag> from <tags/>").toBe(true);
    expect(countsOf(shapeOf(reopenedTags)!)["tag"]).toBeUndefined();
    expect(preserved(reopenedTags, tagCase.witness), "removing <tag> while keeping <tags/> must fail").toBe(false);
  });
});
