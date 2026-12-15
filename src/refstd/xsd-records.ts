// Records of lot N5b: the flat grammar turned into N5a declaration records and
// their digest, and the one entry a caller needs. Every emitted type is handed
// back to the N5a content model before the digest is computed, so a record list
// this lot cannot read is never signed as one it produced.
import { contentModel } from "./grammar.js";
import { compareCodePoints, recordDigest, type DeclarationRecord } from "./record.js";
import { loadClosure, xsdFail, type SchemaDocument, type SchemaPin, type XsdResult } from "./xsd-load.js";
import { flattenClosure } from "./xsd-flatten.js";
import type { FlatBody, FlatGlobal, FlatParticle, FlatSchema } from "./xsd-flat.js";

export interface XsdRecordSet {
  readonly records: readonly DeclarationRecord[];
  readonly digest: string;
}

function emitParticle(path: string, node: FlatParticle, out: DeclarationRecord[]): void {
  if (node.kind === "compositor") {
    out.push({ kind: "compositor", path, model: node.model, min: node.min, max: node.max });
    node.children.forEach((child, index) => emitParticle(`${path}/${index + 1}`, child, out));
    return;
  }
  const type = node.body === null ? node.type : `${path}/type`;
  out.push({
    kind: "element", path, name: node.name, min: node.min, max: node.max, type,
    nillable: node.nillable, default: node.default, fixed: node.fixed,
  });
  if (node.body !== null) emitBody(`${path}/type`, node.body, out);
}

function emitBody(owner: string, body: FlatBody, out: DeclarationRecord[]): void {
  out.push({ kind: "type", path: owner, content: body.content, datatype: body.datatype });
  if (body.root !== null) emitParticle(`${owner}/1`, body.root, out);
  for (const attribute of body.attributes) {
    if (attribute.use === "prohibited") continue;
    const path = `${owner}/@${attribute.name}`;
    const type = attribute.body === null ? attribute.type : `${path}/type`;
    out.push({
      kind: "attribute", path, name: attribute.name, use: attribute.use, type,
      default: attribute.default, fixed: attribute.fixed,
    });
    if (attribute.body !== null) emitBody(`${path}/type`, attribute.body, out);
  }
  body.enumValues.forEach((value, index) => {
    out.push({ kind: "enum-value", path: `${owner}/#${index + 1}`, value });
  });
}

function emitGlobal(global: FlatGlobal, out: DeclarationRecord[]): void {
  const type = global.body === null ? global.type : `${global.owner}/type`;
  if (global.kind === "element") {
    out.push({
      kind: "element", path: global.owner, name: global.name, min: "", max: "", type,
      nillable: global.nillable, default: global.default, fixed: global.fixed,
    });
  } else {
    out.push({
      kind: "attribute", path: global.owner, name: global.name, use: "", type,
      default: global.default, fixed: global.fixed,
    });
  }
  if (global.body !== null) emitBody(`${global.owner}/type`, global.body, out);
}

export function schemaRecords(schema: FlatSchema): XsdResult<XsdRecordSet> {
  if (schema === null || typeof schema !== "object" || !Array.isArray(schema.types) || !Array.isArray(schema.globals)) {
    return xsdFail("refstd-xsd-invalid", "schemaRecords expects a flat schema");
  }
  const out: DeclarationRecord[] = [];
  for (const type of schema.types) emitBody(type.owner, type, out);
  for (const global of schema.globals) emitGlobal(global, out);
  const records = [...out].sort((a, b) => compareCodePoints(a.path, b.path));
  for (const record of records) {
    if (record.kind !== "type") continue;
    const model = contentModel(records, record.path);
    if (!model.ok) return model;
  }
  const digest = recordDigest(records);
  if (!digest.ok) return digest;
  return { ok: true, value: { records, digest: digest.value } };
}

/** The lot's entry: closure, expansion, records, one closed result. */
export function readRecords(input: {
  readonly root: string;
  readonly documents: readonly SchemaDocument[];
  readonly pins: readonly SchemaPin[];
}): XsdResult<XsdRecordSet> {
  const closure = loadClosure(input);
  if (!closure.ok) return closure;
  const flat = flattenClosure(closure.value);
  if (!flat.ok) return flat;
  return schemaRecords(flat.value);
}
