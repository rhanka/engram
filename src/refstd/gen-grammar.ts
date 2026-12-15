import { contentModel, type ContentModel, type ParticleNode } from "./grammar.js";
import { compareCodePoints, indexRecords, type DeclarationRecord, type ElementRecord } from "./record.js";
import { MAX_BOUND, type GenFailure } from "./gen-types.js";

export interface TypeUsage {
  readonly elemPath: string;
  readonly fixed?: string | null;
  readonly ownerTypePath?: string;
  readonly attrPath?: string;
}

export interface GrammarAnalysis {
  readonly root: ElementRecord;
  readonly bound: number;
  readonly models: ReadonlyMap<string, ContentModel>;
  readonly reachableRecords: ReadonlySet<string>;
  readonly unreachableRecords: readonly string[];
  readonly nullable: ReadonlyMap<string, boolean>;
  readonly typeReach: ReadonlyMap<string, readonly string[]>;
  readonly typeUsers: ReadonlyMap<string, readonly TypeUsage[]>;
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
  requestedBound: number | undefined,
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
  const typeUsers = new Map<string, TypeUsage[]>();
  let bound = requestedBound ?? 2;
  const particleOwner = new Map<string, string>();
  const queue: Array<{ typePath: string; chain: readonly string[]; usage: TypeUsage }> = [
    { typePath: root.type, chain: [root.path], usage: { elemPath: root.path, fixed: root.fixed } },
  ];
  const queued = new Set<string>();
  while (queue.length > 0) {
    const cur = queue.shift()!;
    const usages = typeUsers.get(cur.typePath) ?? [];
    usages.push(cur.usage);
    typeUsers.set(cur.typePath, usages);
    if (!cur.usage.attrPath && !typeReach.has(cur.typePath)) typeReach.set(cur.typePath, cur.chain);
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
          usage: { elemPath: cur.usage.elemPath, ownerTypePath: cur.typePath, attrPath: attr.path, fixed: attr.fixed },
        });
      }
    }
    if (!cm.value.root) continue;
    computeNullable(cm.value.root, nullable);
    const walk = (p: ParticleNode): GenFailure | null => {
      reachable.add(p.path);
      particleOwner.set(p.path, cur.typePath);
      // The default permits both the minimum and one extra occurrence where the cap allows.
      if (p.max === "unbounded" && requestedBound === undefined) bound = Math.max(bound, Math.min(MAX_BOUND, p.min + 1));
      if (p.max === "unbounded" && bound < p.min) {
        return { ok: false, code: boundInvalidCode, message: `bound N (${bound}) is below particle min (${p.min})`, path: p.path };
      }
      if (p.max === 0) return null;
      if (p.kind === "element") {
        queue.push({ typePath: p.type, chain: [...cur.chain, p.path], usage: { elemPath: p.path, fixed: p.fixed } });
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
    value: { root, bound, models, reachableRecords: reachable, unreachableRecords, nullable, typeReach, typeUsers, particleOwner },
  };
}
