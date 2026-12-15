import type { MessageValue } from "./codec-types.js";
import type { ParticleNode } from "./grammar.js";
import type { GrammarAnalysis } from "./gen-grammar.js";

export type BuildOverride =
  | { readonly kind: "occur"; readonly path: string; readonly count: number }
  | { readonly kind: "choice"; readonly path: string; readonly childPath: string }
  | { readonly kind: "choice-pair"; readonly path: string; readonly childA: string; readonly childB: string }
  | { readonly kind: "pair"; readonly path: string; readonly childA: string; readonly childB: string }
  | { readonly kind: "sequence-order"; readonly path: string; readonly idxA: number; readonly idxB: number }
  | { readonly kind: "attr"; readonly typePath: string; readonly attrPath?: string; readonly mode: "present" | "absent" | "prohibited" | "rename" | "value" | "unknown"; readonly value?: MessageValue }
  | { readonly kind: "elem-value"; readonly elemPath: string; readonly value: MessageValue }
  | { readonly kind: "elem-nil"; readonly elemPath: string; readonly withContent: boolean }
  | { readonly kind: "unknown-element"; readonly typePath: string }
  | { readonly kind: "empty-content"; readonly typePath: string }
  | { readonly kind: "root-name" };

export function targetTypeOf(g: GrammarAnalysis, ov?: BuildOverride): string | null {
  if (!ov || ov.kind === "root-name") return null;
  if (ov.kind === "attr" || ov.kind === "unknown-element" || ov.kind === "empty-content") return ov.typePath;
  if (ov.kind === "elem-value" || ov.kind === "elem-nil") return g.particleOwner.get(ov.elemPath) ?? null;
  return g.particleOwner.get(ov.path) ?? null;
}

export function sameValue(left: MessageValue, right: MessageValue): boolean {
  return typeof left === "string" || typeof right === "string" ? left === right : left.qname === right.qname;
}

export function containsPath(node: ParticleNode, target: string): boolean {
  return node.path === target || (node.kind === "compositor" && node.children.some((c) => containsPath(c, target)));
}

export function unusedName(name: string, names: ReadonlySet<string>): string {
  while (names.has(name)) name += "_unexpected";
  return name;
}

export function canTerminate(node: ParticleNode, active: ReadonlySet<string>): boolean {
  if (node.min === 0) return true;
  if (node.kind === "element") return !active.has(node.type);
  return node.model === "choice" ? node.children.some((c) => canTerminate(c, active)) : node.children.every((c) => canTerminate(c, active));
}

export function contentGuide(node: ParticleNode, active: ReadonlySet<string>): string | undefined {
  if (node.max === 0) return undefined;
  if (node.kind === "element") return active.has(node.type) ? undefined : node.path;
  for (const child of node.children) {
    const path = contentGuide(child, active);
    if (path !== undefined) return path;
  }
  return undefined;
}
