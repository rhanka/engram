import { writeMessage } from "./encode.js";
import type { CodecOptions, MessageElement } from "./codec-types.js";
import { decode } from "./decode.js";
import type { GrammarAnalysis } from "./gen-grammar.js";
import { buildTree } from "./gen-tree.js";
import type { ValueHints } from "./gen-types.js";
import { compareCodePoints, type DeclarationRecord } from "./record.js";

export interface MutationDenominator {
  readonly keys: readonly string[];
  readonly enumKeysByType: ReadonlyMap<string, readonly string[]>;
  readonly recordPaths: readonly string[];
}

export function reconcileDenominator(
  g: GrammarAnalysis, planKeys: Iterable<string>, planPaths: ReadonlySet<string>,
): MutationDenominator {
  const keys = new Set(planKeys);
  const enumKeysByType = new Map<string, string[]>();
  const recordPaths: string[] = [];
  for (const recordPath of g.reachableRecords) {
    if (planPaths.has(recordPath)) continue;
    const enumMatch = /^(.*)\/#\d+$/.exec(recordPath);
    if (enumMatch) {
      const key = `${recordPath}::enumeration`;
      keys.add(key);
      const list = enumKeysByType.get(enumMatch[1]!) ?? [];
      list.push(key);
      enumKeysByType.set(enumMatch[1]!, list);
    } else {
      keys.add(`${recordPath}::record`);
      recordPaths.push(recordPath);
    }
  }
  return { keys: [...keys].sort(compareCodePoints), enumKeysByType, recordPaths };
}

export function collectElements(tree: MessageElement, out: MessageElement[] = []): MessageElement[] {
  out.push(tree);
  for (const child of tree.children) {
    if (typeof child === "object" && "path" in child) collectElements(child, out);
  }
  return out;
}

type ElementRecordOf = Extract<DeclarationRecord, { kind: "element" }>;

export function elementRecordOf(byPath: ReadonlyMap<string, DeclarationRecord>, el: MessageElement): ElementRecordOf | undefined {
  const rec = byPath.get(el.path);
  return rec?.kind === "element" ? rec : undefined;
}

export function reachesRecord(g: GrammarAnalysis, codec: CodecOptions, tree: MessageElement, recordPath: string): boolean {
  const byPath = new Map(codec.records.map((r) => [r.path, r]));
  const elements = collectElements(tree);
  const record = byPath.get(recordPath);
  if (record?.kind === "type") {
    for (const el of elements) {
      const rec = elementRecordOf(byPath, el);
      if (rec?.type === recordPath) return true;
      const model = rec ? g.models.get(rec.type) : undefined;
      for (const attr of model?.attributes ?? []) {
        if (attr.type === recordPath && el.attributes.some((a) => a.name === attr.name)) return true;
      }
    }
    return false;
  }
  if (record?.kind === "attribute") {
    const owner = recordPath.slice(0, recordPath.lastIndexOf("/@"));
    return elements.some((el) => elementRecordOf(byPath, el)?.type === owner && el.attributes.some((a) => a.name === record.name));
  }
  if (recordPath.startsWith("E{")) return tree.path === recordPath;
  return elements.some((el) => el.path === recordPath || el.path.startsWith(`${recordPath}/`));
}

export function decodeRejects(codec: CodecOptions, xml: string): boolean {
  return !decode(new TextEncoder().encode(xml), codec).ok;
}

export function hasValidBaseline(g: GrammarAnalysis, codec: CodecOptions, hints: ValueHints): boolean {
  try {
    const tree = buildTree(g, codec, hints);
    if (!tree) return false;
    const written = writeMessage(tree, codec);
    return written.ok && decode(new TextEncoder().encode(new TextDecoder().decode(written.value)), codec).ok;
  } catch {
    return false;
  }
}
