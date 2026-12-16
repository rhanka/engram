import { NIL } from "./codec-names.js";
import type { CodecOptions, MessageAttribute, MessageElement, MessageValue } from "./codec-types.js";
import type { ParticleNode } from "./grammar.js";
import { compareCodePoints } from "./record.js";
import { modelOf, type GrammarAnalysis } from "./gen-grammar.js";
import { canTerminate, containsPath, contentGuide, sameValue, targetTypeOf, unusedName, type BuildOverride } from "./gen-overrides.js";
import type { ValueHints } from "./gen-types.js";
import { validValueFor } from "./gen-values.js";

const MAX_DEPTH = 48;

interface ElemLike { readonly path: string; readonly name: string; readonly type: string; readonly fixed?: string | null; readonly default?: string | null }

const sortAttrs = (attrs: readonly MessageAttribute[]): MessageAttribute[] =>
  [...attrs].sort((a, b) => compareCodePoints(a.name, b.name));

export function buildTree(g: GrammarAnalysis, codec: CodecOptions, hints: ValueHints, ov?: BuildOverride, requireChange = false): MessageElement | null {
  const carried = new Set(codec.carried ?? []);
  const targetType = targetTypeOf(g, ov);
  const chain = targetType ? (g.typeReach.get(targetType) ?? []) : [];
  const targetParticle = ov && ("path" in ov ? ov.path : "elemPath" in ov ? ov.elemPath : undefined);
  let applied = false;
  const unknownUri = codec.namespaces[0]?.uri ?? "";

  function buildElem(decl: ElemLike, depth: number, active: Set<string>, chainIdx: number): MessageElement | null {
    if (depth > MAX_DEPTH) return null;
    const rename = ov?.kind === "root-name" && decl.path === g.root.path;
    if (rename) applied = true;
    const elemName = rename ? `{${unknownUri}}__unexpected_root` : decl.name;
    const model = modelOf(g.models, decl.type);
    const onTarget = targetType === decl.type && !applied && chainIdx === chain.length - 1;
    const attributes: MessageAttribute[] = [];
    const attributeNames = new Set(model.attributes.map((attr) => attr.name));
    for (const attr of model.attributes) {
      const aModel = modelOf(g.models, attr.type);
      const hit = onTarget && ov?.kind === "attr" && ov.attrPath === attr.path;
      if (hit && ov.mode === "absent") { applied = true; continue; }
      if (hit && (ov.mode === "prohibited" || ov.mode === "present" || ov.mode === "rename")) {
        applied = true;
        const name = ov.mode === "rename" ? unusedName(attr.name, attributeNames) : attr.name;
        attributes.push({ name, value: validValueFor(aModel, attr, codec, hints) });
        continue;
      }
      if (hit && ov.mode === "value") {
        if (requireChange && sameValue(ov.value!, validValueFor(aModel, attr, codec, hints))) return null;
        applied = true;
        attributes.push({ name: attr.name, value: ov.value! });
        continue;
      }
      if (attr.use === "required") attributes.push({ name: attr.name, value: validValueFor(aModel, attr, codec, hints) });
    }
    if (onTarget && ov?.kind === "attr" && ov.mode === "unknown") { applied = true; attributes.push({ name: unusedName("{}__unknown_attr", attributeNames), value: "x" }); }
    if (!applied && ov?.kind === "elem-nil" && ov.elemPath === decl.path) {
      applied = true;
      attributes.push({ name: NIL, value: "true" });
      if (!ov.withContent) return { path: decl.path, name: elemName, carried: carried.has(decl.path), attributes: sortAttrs(attributes), children: [] };
    }
    const children: (MessageElement | MessageValue)[] = [];
    if (model.content === "empty") {
      if (onTarget && ov?.kind === "empty-content") { applied = true; children.push("unexpected"); }
    } else if (model.root) {
      const nextActive = new Set(active);
      nextActive.add(decl.type);
      const nextStep = chainIdx >= 0 && chainIdx + 1 < chain.length ? chain[chainIdx + 1] : undefined;
      const kids = buildParticle(model.root, depth + 1, nextActive, onTarget ? targetParticle : nextStep, chainIdx + 1, onTarget);
      if (!kids) return null;
      children.push(...kids);
      if (onTarget && ov?.kind === "unknown-element") {
        applied = true;
        children.push({ path: `${decl.type}/__unknown`, name: `{${unknownUri}}__unknown_el`, carried: false, attributes: [], children: [] });
      }
    } else if (!applied && ov?.kind === "elem-value" && ov.elemPath === decl.path) {
      applied = true;
      if (requireChange && sameValue(ov.value, validValueFor(model, decl, codec, hints))) return null;
      children.push(ov.value);
    } else if (onTarget && ov?.kind === "unknown-element") {
      applied = true;
      children.push(validValueFor(model, decl, codec, hints));
      children.push({ path: `${decl.type}/__unknown`, name: `{${unknownUri}}__unknown_el`, carried: false, attributes: [], children: [] });
    } else {
      children.push(validValueFor(model, decl, codec, hints));
    }
    return { path: decl.path, name: elemName, carried: carried.has(decl.path), attributes: sortAttrs(attributes), children };
  }

  function buildParticle(node: ParticleNode, depth: number, active: Set<string>, guide: string | undefined, nextIdx: number, atOwner: boolean): MessageElement[] | null {
    const guided = guide !== undefined && containsPath(node, guide);
    const isTarget = atOwner && !applied && ov !== undefined && "path" in ov && ov.path === node.path;
    if (isTarget && ov.kind === "choice-pair") {
      applied = true;
      if (node.kind !== "compositor") return null;
      const a = node.children.find((c) => c.path === ov.childA);
      const b = node.children.find((c) => c.path === ov.childB);
      if (!a || !b) return null;
      const ra = buildParticle(a, depth, active, contentGuide(a, active), nextIdx, false);
      const rb = buildParticle(b, depth, active, contentGuide(b, active), nextIdx, false);
      if (!ra || !rb) return null;
      const out = [...ra, ...rb];
      for (let pad = 2; pad < node.min; pad++) {
        const extra = buildParticle(a, depth, active, a.path, nextIdx, false);
        if (!extra) return null;
        out.push(...extra);
      }
      return out;
    }
    let reps = isTarget && ov.kind === "occur" ? (applied = true, ov.count) : (node.min > 0 ? node.min : (guided ? 1 : 0));
    if (isTarget && (ov.kind === "choice" || ov.kind === "pair" || ov.kind === "sequence-order")) reps = Math.max(reps, 1);
    const out: MessageElement[] = [];
    for (let r = 0; r < reps; r++) {
      const first = r === 0;
      if (node.kind === "element") {
        const elRes = buildElem(node, depth, active, guided && first ? nextIdx : -1);
        if (!elRes) return null;
        out.push(elRes);
      } else if (node.model === "choice") {
        let pick: ParticleNode | undefined;
        if (isTarget && first && ov.kind === "choice") { applied = true; pick = node.children.find((c) => c.path === ov.childPath); }
        else if (guided && first && guide !== node.path) pick = node.children.find((c) => containsPath(c, guide!));
        else pick = node.children.find((c) => c.max !== 0 && canTerminate(c, active)) ?? node.children[0];
        if (!pick) return null;
        const childGuide = guided && first && guide !== node.path ? guide : pick.max === 0 ? undefined : pick.path;
        const sub = buildParticle(pick, depth, active, childGuide, nextIdx, atOwner && first);
        if (!sub) return null;
        out.push(...sub);
      } else {
        const order = [...node.children];
        const pairSet = new Set<string>();
        if (isTarget && first && ov.kind === "sequence-order") {
          applied = true;
          const a = order[ov.idxA]!;
          const b = order[ov.idxB]!;
          pairSet.add(a.path).add(b.path);
          [order[ov.idxA], order[ov.idxB]] = [b, a];
        }
        if (isTarget && first && ov.kind === "pair") {
          applied = true;
          pairSet.add(ov.childA).add(ov.childB);
        }
        for (const c of order) {
          const cGuide = pairSet.has(c.path) ? contentGuide(c, active) : (guided && first && containsPath(c, guide!) ? guide : undefined);
          const sub = buildParticle(c, depth, active, cGuide, nextIdx, atOwner && first);
          if (!sub) return null;
          out.push(...sub);
        }
      }
    }
    return out;
  }

  const tree = buildElem(g.root, 0, new Set(), chain.length > 0 ? 0 : -1);
  return requireChange && !applied ? null : tree;
}
