// Entry of lot N5b: one schema closure in, one flat grammar out. The entry is
// where the body builder is bound, so every module below reads its expansion
// from the context instead of importing it back. Every declaration is expanded
// once — cited by a type or not — and every expansion shares one budget.
import { beginBudget } from "./xsd-budget.js";
import { SCHEMA_VOCAB, xsdFail, type SchemaClosure, type SchemaDoc, type XsdResult } from "./xsd-load.js";
import { fieldsOf, listOf } from "./xsd-input.js";
import { treeOf } from "./xsd-tree.js";
import { ctxOf, indexOf, refKey } from "./xsd-index.js";
import { attr, childLocal, vocabChildren } from "./xsd-vocab.js";
import { attributeList, globalAttribute } from "./xsd-attributes.js";
import { bodyOf } from "./xsd-bodies.js";
import { globalElement, groupDeclaration } from "./xsd-particles.js";
import type { FlatGlobal, FlatSchema, FlatType } from "./xsd-flat.js";
import { compareCodePoints } from "./record.js";

interface Admitted {
  readonly documents: readonly SchemaDoc[];
  readonly namespaces: readonly string[];
}

/** The closure read once: hrefs, namespaces and parsed documents, no extras. */
function admittedOf(closure: unknown): XsdResult<Admitted> {
  const fields = fieldsOf(closure);
  const documents = fields === null ? null : listOf(fields.get("documents"));
  const namespaces = fields === null ? null : listOf(fields.get("namespaces"));
  if (documents === null || namespaces === null) return xsdFail("refstd-xsd-invalid", "flattenClosure expects a schema closure");
  const docs: SchemaDoc[] = [];
  for (const entry of documents) {
    const document = fieldsOf(entry);
    const href = document === null ? undefined : document.get("href");
    const targetNamespace = document === null ? undefined : document.get("targetNamespace");
    const element = treeOf(document === null ? undefined : document.get("element"));
    if (typeof href !== "string" || typeof targetNamespace !== "string" || element === null) {
      return xsdFail("refstd-xsd-invalid", "closure document is not a parsed schema");
    }
    if (childLocal(element) !== "schema" || element.namespaceURI !== SCHEMA_VOCAB || attr(element, "targetNamespace") !== targetNamespace) {
      return xsdFail("refstd-xsd-invalid", "closure document is not a parsed schema");
    }
    docs.push({ href, sha256: "", targetNamespace, element });
  }
  const spaces: string[] = [];
  for (const space of namespaces) {
    if (typeof space !== "string") return xsdFail("refstd-xsd-invalid", "closure namespace is not a string");
    spaces.push(space);
  }
  return { ok: true, value: { documents: docs, namespaces: spaces } };
}

function flatOf(closure: unknown): XsdResult<FlatSchema> {
  const admitted = admittedOf(closure);
  if (!admitted.ok) return admitted;
  const indexed = indexOf(admitted.value);
  if (!indexed.ok) return indexed;
  const index = indexed.value;
  const budget = beginBudget();
  const ctx = (qname: string) => ctxOf(index, qname, bodyOf, budget);
  const types: FlatType[] = [];
  const globals: FlatGlobal[] = [];
  for (const qname of [...index.types.keys()].sort(compareCodePoints)) {
    const body = bodyOf(index.types.get(qname)!, ctx(qname), [refKey("type", qname)]);
    if (!body.ok) return body;
    types.push({ owner: `T${qname}`, ...body.value });
  }
  for (const qname of [...index.elements.keys()].sort(compareCodePoints)) {
    const built = globalElement(index.elements.get(qname)!, ctx(qname), [refKey("element", qname)]);
    if (!built.ok) return built;
    globals.push(built.value);
  }
  for (const qname of [...index.attributes.keys()].sort(compareCodePoints)) {
    const built = globalAttribute(index.attributes.get(qname)!, ctx(qname), [refKey("attribute", qname)]);
    if (!built.ok) return built;
    globals.push(built.value);
  }
  for (const qname of [...index.groups.keys()].sort(compareCodePoints)) {
    const built = groupDeclaration(index.groups.get(qname)!, ctx(qname), [refKey("group", qname)]);
    if (!built.ok) return built;
  }
  for (const qname of [...index.attributeGroups.keys()].sort(compareCodePoints)) {
    const members = attributeList(vocabChildren(index.attributeGroups.get(qname)!), ctx(qname), [refKey("attributeGroup", qname)]);
    if (!members.ok) return members;
  }
  globals.sort((a, b) => compareCodePoints(a.owner, b.owner));
  return { ok: true, value: { types, globals, namespaces: [...admitted.value.namespaces] } };
}

export function flattenClosure(closure: SchemaClosure): XsdResult<FlatSchema> {
  try {
    return flatOf(closure);
  } catch {
    return xsdFail("refstd-xsd-invalid", "flattenClosure refused a hostile input");
  }
}
