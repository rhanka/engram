import {
  compareCodePoints,
  fail,
  indexRecords,
  type AttributeUse,
  type CompositorModel,
  type CompositorRecord,
  type DeclarationRecord,
  type ElementRecord,
  type RefstdResult,
  type TypeContent,
} from "./record.js";

export { contentModelsEqual } from "./grammar-equal.js";

export type ParticleNode =
  | {
      readonly kind: "compositor";
      readonly path: string;
      readonly model: CompositorModel;
      readonly min: number;
      readonly max: number | "unbounded";
      readonly children: readonly ParticleNode[];
    }
  | {
      readonly kind: "element";
      readonly path: string;
      readonly name: string;
      readonly min: number;
      readonly max: number | "unbounded";
      readonly type: string;
      readonly nillable: boolean;
      readonly default: string | null;
      readonly fixed: string | null;
    };

export interface AttributeModel {
  readonly path: string;
  readonly name: string;
  readonly use: AttributeUse;
  readonly type: string;
  readonly default: string | null;
  readonly fixed: string | null;
}

export interface ContentModel {
  readonly typePath: string;
  readonly content: TypeContent;
  readonly datatype: string;
  readonly root: ParticleNode | null;
  readonly attributes: readonly AttributeModel[];
  readonly enumValues: readonly string[];
}

type ParticleRecord = CompositorRecord | ElementRecord;
const PARTICLE_TAIL = /^\d+(?:\/\d+)*$/;
const ENUM_TAIL = /^#\d+$/;

function buildParticleTree(particles: ReadonlyMap<string, ParticleRecord>, typePath: string): RefstdResult<ParticleNode> {
  const byParent = new Map<string, Array<{ index: number; tail: string }>>();
  for (const tail of particles.keys()) {
    const slash = tail.lastIndexOf("/");
    const parent = slash < 0 ? "" : tail.slice(0, slash);
    const bucket = byParent.get(parent) ?? [];
    bucket.push({ index: Number(slash < 0 ? tail : tail.slice(slash + 1)), tail });
    byParent.set(parent, bucket);
  }
  const roots = byParent.get("") ?? [];
  if (roots.length !== 1 || roots[0]!.index !== 1) {
    return fail("refstd-grammar-invalid", "element-only type must have single /1 root", typePath);
  }
  const sortedKids = new Map<string, Array<{ index: number; tail: string }>>();
  const order: string[] = [];
  const stack = ["1"];
  while (stack.length > 0) {
    const tail = stack.pop()!;
    const rec = particles.get(tail)!;
    const kids = [...(byParent.get(tail) ?? [])].sort((a, b) => a.index - b.index);
    sortedKids.set(tail, kids);
    for (let i = 0; i < kids.length; i++) {
      if (kids[i]!.index !== i + 1) return fail("refstd-grammar-invalid", "non-contiguous particle indices", rec.path);
    }
    if (rec.kind === "element" && kids.length > 0) {
      return fail("refstd-grammar-invalid", "element particle cannot have children", rec.path);
    }
    order.push(tail);
    for (let i = kids.length - 1; i >= 0; i--) stack.push(kids[i]!.tail);
  }
  if (order.length !== particles.size) return fail("refstd-grammar-invalid", "orphan particle records under type", typePath);
  const built = new Map<string, ParticleNode>();
  for (let oi = order.length - 1; oi >= 0; oi--) {
    const tail = order[oi]!;
    const rec = particles.get(tail)!;
    if (rec.kind === "element") {
      built.set(tail, { kind: "element", path: rec.path, name: rec.name, min: rec.min as number, max: rec.max as number | "unbounded", type: rec.type, nillable: rec.nillable, default: rec.default ?? null, fixed: rec.fixed ?? null });
    } else {
      built.set(tail, { kind: "compositor", path: rec.path, model: rec.model, min: rec.min, max: rec.max, children: sortedKids.get(tail)!.map((k) => built.get(k.tail)!) });
    }
  }
  return { ok: true, value: built.get("1")! };
}

export function contentModel(records: readonly DeclarationRecord[], typePath: string): RefstdResult<ContentModel> {
  if (typeof typePath !== "string" || typePath.length === 0) {
    return fail("refstd-grammar-missing-type", "typePath must be a non-empty string");
  }
  const indexed = indexRecords(records);
  if (!indexed.ok) return indexed;
  const typeRec = indexed.value.byPath.get(typePath);
  if (!typeRec || typeRec.kind !== "type") {
    return fail("refstd-grammar-missing-type", `type record not found: ${typePath}`, typePath);
  }
  const prefix = `${typePath}/`;
  const attrs: AttributeModel[] = [];
  const enums: Array<{ index: number; value: string }> = [];
  const particles = new Map<string, ParticleRecord>();
  for (const rec of records) {
    if (!rec.path.startsWith(prefix)) continue;
    const tail = rec.path.slice(prefix.length);
    if (rec.kind === "attribute" && tail.startsWith("@") && !tail.slice(tail.indexOf("}") + 1).includes("/")) {
      attrs.push({
        path: rec.path, name: rec.name, use: rec.use as AttributeUse,
        type: rec.type, default: rec.default ?? null, fixed: rec.fixed ?? null,
      });
    } else if (rec.kind === "enum-value" && ENUM_TAIL.test(tail)) {
      enums.push({ index: Number(tail.slice(1)), value: rec.value });
    } else if ((rec.kind === "compositor" || rec.kind === "element") && PARTICLE_TAIL.test(tail)) {
      particles.set(tail, rec);
    }
  }
  if (typeRec.content === "simple" && attrs.length > 0) return fail("refstd-grammar-invalid", "simple type has attributes", typePath);
  if ((typeRec.content === "element-only" || typeRec.content === "empty") && enums.length > 0) {
    return fail("refstd-grammar-invalid", `${typeRec.content} type has enum values`, typePath);
  }
  if (typeRec.content !== "element-only" && particles.size > 0) {
    return fail("refstd-grammar-invalid", `${typeRec.content} type has particles`, typePath);
  }
  enums.sort((a, b) => a.index - b.index);
  for (let i = 0; i < enums.length; i++) {
    if (enums[i]!.index !== i + 1) return fail("refstd-grammar-invalid", "non-contiguous enum-value indices", typePath);
  }
  attrs.sort((a, b) => compareCodePoints(a.path, b.path));
  let root: ParticleNode | null = null;
  if (typeRec.content === "element-only") {
    const treeRes = buildParticleTree(particles, typePath);
    if (!treeRes.ok) return treeRes;
    root = treeRes.value;
  }
  return { ok: true, value: { typePath, content: typeRec.content, datatype: typeRec.datatype, root, attributes: attrs, enumValues: enums.map((e) => e.value) } };
}
