// Entry of lot N5b: one schema closure in, one flat grammar out. The entry is
// where the body builder is bound, so every module below reads its expansion
// from the context instead of importing it back.
import { xsdFail, type SchemaClosure, type XsdResult } from "./xsd-load.js";
import { ctxOf, indexOf, refKey } from "./xsd-index.js";
import { globalAttribute } from "./xsd-attributes.js";
import { bodyOf } from "./xsd-bodies.js";
import { globalElement } from "./xsd-particles.js";
import type { FlatGlobal, FlatSchema, FlatType } from "./xsd-flat.js";
import { compareCodePoints } from "./record.js";

export function flattenClosure(closure: SchemaClosure): XsdResult<FlatSchema> {
  if (closure === null || typeof closure !== "object" || !Array.isArray(closure.documents)) {
    return xsdFail("refstd-xsd-invalid", "flattenClosure expects a schema closure");
  }
  const indexed = indexOf(closure);
  if (!indexed.ok) return indexed;
  const index = indexed.value;
  const types: FlatType[] = [];
  const globals: FlatGlobal[] = [];
  for (const qname of [...index.types.keys()].sort(compareCodePoints)) {
    const body = bodyOf(index.types.get(qname)!, ctxOf(index, qname, bodyOf), [refKey("type", qname)]);
    if (!body.ok) return body;
    types.push({ owner: `T${qname}`, ...body.value });
  }
  for (const qname of [...index.elements.keys()].sort(compareCodePoints)) {
    const built = globalElement(index.elements.get(qname)!, ctxOf(index, qname, bodyOf), [refKey("element", qname)]);
    if (!built.ok) return built;
    globals.push(built.value);
  }
  for (const qname of [...index.attributes.keys()].sort(compareCodePoints)) {
    const built = globalAttribute(index.attributes.get(qname)!, ctxOf(index, qname, bodyOf), [refKey("attribute", qname)]);
    if (!built.ok) return built;
    globals.push(built.value);
  }
  globals.sort((a, b) => compareCodePoints(a.owner, b.owner));
  return { ok: true, value: { types, globals, namespaces: closure.namespaces } };
}
