import type { Node } from "web-tree-sitter";

export const signaturePredicates = ["declares", "returns"] as const;
type Predicate = typeof signaturePredicates[number];
const field = (node: Node, name: string) => node.childForFieldName(name);
const comment = /^(comment|line_comment|block_comment)$/;
const callable = /^(function_(declaration|expression|signature|item|signature_item)|generator_function(_declaration)?|arrow_function|method_(definition|signature)|abstract_method_signature)$/;
const binding = /^(variable_declarator|pair|public_field_definition|field_definition)$/;
const symbolName = /^(identifier|type_identifier|property_identifier|private_property_identifier|string|number)$/;

function callableName(node: Node): Node | null {
  const parent = node.parent;
  return field(node, "name") ?? (parent && binding.test(parent.type) && field(parent, "value")?.id === node.id
    ? field(parent, "name") ?? field(parent, "key") ?? field(parent, "property") : null);
}

function firstParameter(node: Node): Node | undefined {
  const parameters = field(node, "parameters")?.namedChildren ?? [];
  for (const parameter of parameters) {
    if (comment.test(parameter.type) || parameter.type === "self_parameter") continue;
    let pattern = field(parameter, "pattern");
    if (pattern?.type === "this" || pattern?.type === "self") continue;
    while (pattern && /^(rest_pattern|ref_pattern|mut_pattern)$/.test(pattern.type)) {
      pattern = pattern.namedChildren.find((child) => !comment.test(child.type) && child.type !== "mutable_specifier") ?? null;
    }
    return pattern?.type === "identifier" ? pattern : undefined;
  }
  const single = field(node, "parameter");
  return single?.type === "identifier" ? single : undefined;
}

function returnType(node: Node, rust: boolean): Node | undefined {
  const annotation = field(node, "return_type");
  if (rust) return annotation ?? undefined;
  return annotation?.namedChildren.find((child) => !comment.test(child.type));
}

function displayName(node: Node, name: Node): string {
  const names = [name.text];
  for (let parent = name.parent?.id === node.id ? node.parent : name.parent?.parent; parent; parent = parent.parent) {
    const owner = parent.type === "impl_item" ? field(parent, "type") : callable.test(parent.type)
      ? callableName(parent) : field(parent, "name") ?? field(parent, "key");
    if (owner && (parent.type === "impl_item" || symbolName.test(owner.type))) names.push(owner.text);
  }
  return names.reverse().join(".");
}

export function emitPilotSignatures(
  declarations: Iterable<Node>, rust: boolean, existing: ReadonlyMap<number, string>,
  emitNode: (label: string, key: string[]) => string,
  emitLiteral: (predicate: Predicate, subject: string, token: Node) => void,
): void {
  const groups = new Map<string, { label: string; nodes: Node[]; kind: string }>();
  for (const node of declarations) {
    if (!callable.test(node.type) || node.hasError) continue;
    const name = callableName(node);
    if (!name || !symbolName.test(name.type)) continue;
    let container = name.parent?.id === node.id ? node.parent : name.parent?.parent;
    while (container && /^(export_statement|ambient_declaration)$/.test(container.type)) container = container.parent;
    const kind = node.children.filter((child) => /^(static|get|set)$/.test(child.type)).map((child) => child.type).join(" ");
    const key = JSON.stringify([container?.id, name.text, kind]);
    const group = groups.get(key) ?? { label: displayName(node, name), nodes: [], kind };
    group.nodes.push(node);
    groups.set(key, group);
  }
  // Qualify subjects with their lexical names and disambiguate repeated names in different scopes.
  const occurrences = new Map<string, number>();
  for (const { label, nodes, kind } of groups.values()) {
    const key = JSON.stringify([label, kind]);
    const ordinal = (occurrences.get(key) ?? 0) + 1;
    occurrences.set(key, ordinal);
    let subject = nodes.map((node) => existing.get(node.id)).find((id) => id !== undefined);
    for (const predicate of signaturePredicates) {
      const tokens = nodes.flatMap((node) => (predicate === "declares" ? firstParameter(node) : returnType(node, rust)) ?? []);
      if (!tokens.length || tokens.some((token) => token.text !== tokens[0]!.text)) continue;
      subject ??= emitNode(label, ["signature", label, kind, String(ordinal)]);
      for (const token of tokens) emitLiteral(predicate, subject, token);
    }
  }
}
