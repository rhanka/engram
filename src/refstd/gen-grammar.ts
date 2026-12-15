import { contentModel, type ContentModel, type ParticleNode } from "./grammar.js";
import { compareCodePoints, indexRecords, type DeclarationRecord, type ElementRecord } from "./record.js";
import type { GenFailure } from "./gen-types.js";

export interface TypeUsage {
  readonly elemPath: string;
  readonly ownerTypePath?: string;
  readonly attrPath?: string;
}

export interface GrammarAnalysis {
  readonly root: ElementRecord;
  readonly models: ReadonlyMap<string, ContentModel>;
  readonly reachableRecords: ReadonlySet<string>;
  readonly unreachableRecords: readonly string[];
  readonly nullable: ReadonlyMap<string, boolean>;
  readonly typeReach: ReadonlyMap<string, readonly string[]>;
  readonly typeUsers: ReadonlyMap<string, TypeUsage>;
  readonly particleOwner: ReadonlyMap<string, string>;
}

export function modelOf(models: ReadonlyMap<string, ContentModel>, typePath: string): ContentModel {
  return models.get(typePath) ?? { typePath, content: "simple", datatype: typePath, root: null, attributes: [], enumValues: [] };
}

function computeNullable(node: ParticleNode, out: Map<string, boolean>): boolean {
  let unitNull = false;
  if (node.kind === "compositor") {
    const kids = node.children.map((c) => computeNullable(c, out));
    unitNull = node.model === "choice" ? kids.some(Boolean) : kids.every(Boolean);
  }
  out.set(node.path, unitNull);
  return node.min === 0 || unitNull;
}

export function analyzeGrammar(
  records: readonly DeclarationRecord[],
  rootPath: string,
  bound: number,
  boundInvalidCode: string,
): { readonly ok: true; readonly value: GrammarAnalysis } | GenFailure {
  const indexed = indexRecords(records);
  if (!indexed.ok) return { ok: false, code: indexed.code, message: indexed.message, path: indexed.path };
  const root = indexed.value.byPath.get(rootPath);
  if (root?.kind !== "element" || !root.path.startsWith("E{") || root.min !== "") {
    return { ok: false, code: "refstd-element-unknown", message: "Root declaration not found", path: rootPath };
  }
  const models = new Map<string, ContentModel>();
  const reachable = new Set<string>([root.path]);
  const nullable = new Map<string, boolean>();
  const typeReach = new Map<string, readonly string[]>();
  const typeUsers = new Map<string, TypeUsage>();
  const particleOwner = new Map<string, string>();
  const queue: Array<{ typePath: string; chain: readonly string[]; usage: TypeUsage }> = [
    { typePath: root.type, chain: [root.path], usage: { elemPath: root.path } },
  ];
  const queued = new Set<string>();
  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (!typeReach.has(cur.typePath)) {
      typeReach.set(cur.typePath, cur.chain);
      typeUsers.set(cur.typePath, cur.usage);
    }
    if (!/^[TEA]\{/.test(cur.typePath) || queued.has(cur.typePath)) continue;
    queued.add(cur.typePath);
    const cm = contentModel(records, cur.typePath);
    if (!cm.ok) return { ok: false, code: cm.code, message: cm.message, path: cm.path };
    models.set(cur.typePath, cm.value);
    reachable.add(cur.typePath);
    for (let i = 0; i < cm.value.enumValues.length; i++) reachable.add(`${cur.typePath}/#${i + 1}`);
    for (const attr of cm.value.attributes) {
      reachable.add(attr.path);
      if (attr.use !== "prohibited") {
        queue.push({
          typePath: attr.type,
          chain: cur.chain,
          usage: { elemPath: cur.usage.elemPath, ownerTypePath: cur.typePath, attrPath: attr.path },
        });
      }
    }
    if (!cm.value.root) continue;
    computeNullable(cm.value.root, nullable);
    const walk = (p: ParticleNode): GenFailure | null => {
      reachable.add(p.path);
      particleOwner.set(p.path, cur.typePath);
      if (p.max === "unbounded" && bound < p.min) {
        return { ok: false, code: boundInvalidCode, message: `bound N (${bound}) is below particle min (${p.min})`, path: p.path };
      }
      if (p.kind === "element") {
        queue.push({ typePath: p.type, chain: [...cur.chain, p.path], usage: { elemPath: p.path } });
        return null;
      }
      for (const c of p.children) {
        const err = walk(c);
        if (err) return err;
      }
      return null;
    };
    const err = walk(cm.value.root);
    if (err) return err;
  }
  const unreachableRecords = [...indexed.value.byPath.keys()].filter((p) => !reachable.has(p)).sort(compareCodePoints);
  return {
    ok: true,
    value: { root, models, reachableRecords: reachable, unreachableRecords, nullable, typeReach, typeUsers, particleOwner },
  };
}
