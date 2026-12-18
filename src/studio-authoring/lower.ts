import type { NativeValue, PlanContext, StagedEffects } from "./mirror.js";
import { fieldError, geometry, lookup, relation, reserved, rolesMatch, type Fact, type RelationRule } from "./ontology.js";
import { decode, OntologyRefusal, refuse, type Operation } from "./ops.js";

export function lower(input: Operation, c: PlanContext): StagedEffects | OntologyRefusal {
  const op = decode(input, c);
  if (op instanceof OntologyRefusal) return op;
  const { id } = op;
  const { semantic, companion: { types, facts } } = c.staged;
  const before = facts[id];
  const existing = semantic[id];
  const fail = (code: string, path: string) => refuse(c, code, path, id);
  const create = "attributes" in op;
  if (create && (before || existing)) return fail("duplicate-id", "id");
  if (!create && (!before || !existing)) return fail("unresolved-ref", "id");
  const type = create ? op.type : before!.type;
  const rule = lookup(types, type);
  if (!rule || reserved.includes(type) || relation(rule) !== id.startsWith("relation:"))
    return fail("unknown-type", "type");
  if (!create && existing!.type !== rule.native) return fail("profile-mismatch", "type");
  const effects: StagedEffects = { refs: [id], intents: [], deltas: [] };
  const attributes: Record<string, NativeValue> = {};
  const after: Fact = create ? { ...c.origin, type, fields: {}, provenance: {} }
    : { ...before!, fields: { ...before!.fields }, provenance: { ...before!.provenance } };
  if (op.op === "connect") {
    const { source, target, sourceRole, targetRole } = op;
    if (!rolesMatch(rule as RelationRule, op)) return fail("role-mismatch", "roles");
    if (!facts[source] || !facts[target]) return fail("unresolved-ref", "ends");
    effects.refs.push(source, target);
    Object.assign(after, { source, target, sourceRole, targetRole });
    const containment = rule.native === "contains";
    effects.intents.push({ op: "create-relation", id, type: rule.native, attributes, source, target,
      sourceRole: containment ? "parent" : "source", targetRole: containment ? "child" : "target" });
  }
  const fields = create ? op.attributes : { [op.field]: op.value };
  for (const [key, value] of Object.entries(fields)) {
    if (geometry.includes(key)) return fail("reserved-field", key);
    const native = c.native(rule.native, key, value);
    if (native !== undefined && Object.hasOwn(rule.fields, key)) return fail("ambiguous-field", key);
    if (native === null) return fail("invalid-native", key);
    if (!native) {
      const error = fieldError(rule, key, value);
      if (error) return fail(error, key);
    }
    if (op.op === "test") {
      const actual = native ? existing!.attributes[key]?.value : before!.fields[key];
      return actual === value ? effects : fail("test-failed", key);
    }
    if (!native) after.fields[key] = value;
    else if (create) attributes[key] = native;
    else effects.intents.push({ op: "set-attribute", id, field: key, value: native });
    after.provenance[key] = c.origin.evidence;
  }
  if (op.op === "addEntity") {
    if (!attributes.name) return fail("invalid-native", "name");
    effects.intents.push({ op: "create-entity", id, type: rule.native, attributes });
  }
  effects.deltas.push({ id, before: before ?? null, after });
  return effects;
}
