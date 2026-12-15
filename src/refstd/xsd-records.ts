// Records of lot N5b: the flat grammar turned into N5a declaration records and
// their digest, and the one entry a caller needs. Every emitted type is handed
// back to the N5a content model before the digest is computed, so a record list
// this lot cannot read is never signed as one it produced. Emission is charged
// against a record ceiling, and every entry contains what its input throws.
import { contentModel } from "./grammar.js";
import { spendRecord } from "./xsd-budget.js";
import { fieldsOf, listOf } from "./xsd-input.js";
import { compareCodePoints, recordDigest, type DeclarationRecord } from "./record.js";
import { loadClosure, xsdFail, type SchemaDocument, type SchemaPin, type XsdFailure, type XsdResult } from "./xsd-load.js";
import { flattenClosure } from "./xsd-flatten.js";
import type { FlatBody, FlatGlobal, FlatParticle, FlatSchema, FlatType } from "./xsd-flat.js";

export interface XsdRecordSet {
  readonly records: readonly DeclarationRecord[];
  readonly digest: string;
}

function pushRecord(out: DeclarationRecord[], record: DeclarationRecord): XsdFailure | null {
  out.push(record);
  return spendRecord(out.length, record.path);
}

function emitParticle(path: string, node: FlatParticle, out: DeclarationRecord[]): XsdFailure | null {
  if (node.kind === "compositor") {
    const held = pushRecord(out, { kind: "compositor", path, model: node.model, min: node.min, max: node.max });
    if (held !== null) return held;
    for (const [index, child] of node.children.entries()) {
      const next = emitParticle(`${path}/${index + 1}`, child, out);
      if (next !== null) return next;
    }
    return null;
  }
  const type = node.body === null ? node.type : `${path}/type`;
  const held = pushRecord(out, {
    kind: "element", path, name: node.name, min: node.min, max: node.max, type,
    nillable: node.nillable, default: node.default, fixed: node.fixed,
  });
  if (held !== null) return held;
  return node.body === null ? null : emitBody(`${path}/type`, node.body, out);
}

function emitBody(owner: string, body: FlatBody, out: DeclarationRecord[]): XsdFailure | null {
  const held = pushRecord(out, { kind: "type", path: owner, content: body.content, datatype: body.datatype });
  if (held !== null) return held;
  if (body.root !== null) {
    const next = emitParticle(`${owner}/1`, body.root, out);
    if (next !== null) return next;
  }
  for (const attribute of body.attributes) {
    if (attribute.use === "prohibited") continue;
    const path = `${owner}/@${attribute.name}`;
    const type = attribute.body === null ? attribute.type : `${path}/type`;
    const added = pushRecord(out, {
      kind: "attribute", path, name: attribute.name, use: attribute.use, type,
      default: attribute.default, fixed: attribute.fixed,
    });
    if (added !== null) return added;
    if (attribute.body !== null) {
      const inner = emitBody(`${path}/type`, attribute.body, out);
      if (inner !== null) return inner;
    }
  }
  for (const [index, value] of body.enumValues.entries()) {
    const added = pushRecord(out, { kind: "enum-value", path: `${owner}/#${index + 1}`, value });
    if (added !== null) return added;
  }
  return null;
}

function emitGlobal(global: FlatGlobal, out: DeclarationRecord[]): XsdFailure | null {
  const type = global.body === null ? global.type : `${global.owner}/type`;
  const record: DeclarationRecord = global.kind === "element"
    ? { kind: "element", path: global.owner, name: global.name, min: "", max: "", type, nillable: global.nillable, default: global.default, fixed: global.fixed }
    : { kind: "attribute", path: global.owner, name: global.name, use: "", type, default: global.default, fixed: global.fixed };
  const held = pushRecord(out, record);
  if (held !== null) return held;
  return global.body === null ? null : emitBody(`${global.owner}/type`, global.body, out);
}

/** One flat type, read once: a field that is absent or hostile is not a type. */
function typeEntry(entry: unknown): FlatType | null {
  const fields = fieldsOf(entry);
  const owner = fields === null ? undefined : fields.get("owner");
  const content = fields === null ? undefined : fields.get("content");
  const datatype = fields === null ? undefined : fields.get("datatype");
  if (typeof owner !== "string" || typeof content !== "string" || typeof datatype !== "string") return null;
  return entry as FlatType;
}

function globalEntry(entry: unknown): FlatGlobal | null {
  const fields = fieldsOf(entry);
  const owner = fields === null ? undefined : fields.get("owner");
  const kind = fields === null ? undefined : fields.get("kind");
  const name = fields === null ? undefined : fields.get("name");
  const type = fields === null ? undefined : fields.get("type");
  const valid = typeof owner === "string" && typeof name === "string" && typeof type === "string";
  return valid && (kind === "element" || kind === "attribute") ? (entry as FlatGlobal) : null;
}

function recordsOf(schema: unknown): XsdResult<XsdRecordSet> {
  const fields = fieldsOf(schema);
  const types = fields === null ? null : listOf(fields.get("types"));
  const globals = fields === null ? null : listOf(fields.get("globals"));
  if (types === null || globals === null) return xsdFail("refstd-xsd-invalid", "schemaRecords expects a flat schema");
  const out: DeclarationRecord[] = [];
  for (const entry of types) {
    const type = typeEntry(entry);
    if (type === null) return xsdFail("refstd-xsd-invalid", "flat schema type is not a type body");
    const held = emitBody(type.owner, type, out);
    if (held !== null) return held;
  }
  for (const entry of globals) {
    const global = globalEntry(entry);
    if (global === null) return xsdFail("refstd-xsd-invalid", "flat schema global is not a declaration");
    const held = emitGlobal(global, out);
    if (held !== null) return held;
  }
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

export function schemaRecords(schema: FlatSchema): XsdResult<XsdRecordSet> {
  try {
    return recordsOf(schema);
  } catch {
    return xsdFail("refstd-xsd-invalid", "schemaRecords refused a hostile input");
  }
}

/** The lot's entry: closure, expansion, records, one closed result. */
export function readRecords(input: {
  readonly root: string;
  readonly documents: readonly SchemaDocument[];
  readonly pins: readonly SchemaPin[];
}): XsdResult<XsdRecordSet> {
  try {
    const closure = loadClosure(input);
    if (!closure.ok) return closure;
    const flat = flattenClosure(closure.value);
    if (!flat.ok) return flat;
    return recordsOf(flat.value);
  } catch {
    return xsdFail("refstd-xsd-invalid", "readRecords refused a hostile input");
  }
}
