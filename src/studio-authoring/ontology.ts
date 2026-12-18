export type Scalar = string | number | boolean;
export type Fields = Record<string, Scalar>;
export type Origin = {
  sourceKey: string; partition: string; status: string; trust: string; evidence: readonly string[];
};
export type Ends = { source: string; target: string; sourceRole: string; targetRole: string };
export type Fact = Origin & Partial<Ends> & {
  type: string; fields: Fields; provenance: Record<string, readonly string[]>;
};
export type RelationRule = Ends & { native: "link" | "contains"; maxOutgoing?: number; acyclic?: boolean };
export type Rule = ({ native: "node" | "container" } | RelationRule) & {
  parent?: string; fields: Record<string, "string" | "number" | "boolean">;
};
export type RecordRef = { id: string; revision: string };
export type Companion = {
  version: 1; types: Record<string, Rule>; facts: Record<string, Fact>;
  bindings: RecordRef[]; decisions: RecordRef[];
};

export const reserved = ["node", "container", "legend", "legend-key", "port", "link", "contains", "association"];
export const geometry = ["x", "y", "fx", "fy"];
export const lookup = <T>(map: Record<string, T>, key: string): T | undefined =>
  Object.hasOwn(map, key) ? map[key] : undefined;
export const relation = (rule: Rule): rule is Rule & RelationRule => "source" in rule;
export const rolesMatch = (rule: RelationRule, ends: Partial<Ends>) =>
  rule.sourceRole === ends.sourceRole && rule.targetRole === ends.targetRole;
export function fieldError(rule: Rule, key: string, value: Scalar) {
  const kind = lookup(rule.fields, key);
  if (!kind) return "unknown-field";
  return typeof value === kind ? null : "invalid-field";
}
