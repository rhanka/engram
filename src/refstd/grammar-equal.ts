import type { AttributeModel, ContentModel, ParticleNode } from "./grammar.js";

function particleEqual(a: ParticleNode, b: ParticleNode): boolean {
  const stack: Array<[ParticleNode, ParticleNode]> = [[a, b]];
  while (stack.length > 0) {
    const [x, y] = stack.pop()!;
    if (x.kind === "compositor" || y.kind === "compositor") {
      if (x.kind !== "compositor" || y.kind !== "compositor") return false;
      if (x.model !== y.model || x.min !== y.min || x.max !== y.max) return false;
      if (x.children.length !== y.children.length) return false;
      for (let i = 0; i < x.children.length; i++) stack.push([x.children[i]!, y.children[i]!]);
    } else if (
      x.name !== y.name || x.min !== y.min || x.max !== y.max || x.type !== y.type ||
      x.nillable !== y.nillable || x.default !== y.default || x.fixed !== y.fixed
    ) {
      return false;
    }
  }
  return true;
}

function attributeKey(a: AttributeModel): string {
  return JSON.stringify([a.name, a.use, a.type, a.default, a.fixed]);
}

export function contentModelsEqual(a: ContentModel, b: ContentModel): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  if (a.content !== b.content || a.datatype !== b.datatype) return false;
  if (a.enumValues.length !== b.enumValues.length) return false;
  if (a.enumValues.some((value, i) => value !== b.enumValues[i])) return false;
  if (a.attributes.length !== b.attributes.length) return false;
  const byKey = (x: AttributeModel, y: AttributeModel): number => {
    const kx = attributeKey(x);
    const ky = attributeKey(y);
    return kx < ky ? -1 : kx > ky ? 1 : 0;
  };
  const attrsA = [...a.attributes].sort(byKey);
  const attrsB = [...b.attributes].sort(byKey);
  if (attrsA.some((attr, i) => attributeKey(attr) !== attributeKey(attrsB[i]!))) return false;
  if (a.root === null || b.root === null) return a.root === b.root;
  return particleEqual(a.root, b.root);
}
