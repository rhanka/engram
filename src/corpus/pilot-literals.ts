import type { Node } from "web-tree-sitter";

export interface LiteralSpan {
  text: string;
  startIndex: number;
  endIndex: number;
}

const MAX_LITERAL_BYTES = 4096;

/** Accept text whose value is the exact source slice between its delimiters. */
export function stringLiteral(node: Node | null | undefined): LiteralSpan | undefined {
  if (!node || !/^(string|string_literal|raw_string_literal|template_string)$/.test(node.type)) return undefined;
  const token = node.text;
  const raw = node.type === "raw_string_literal";
  const rawPrefix = raw ? /^r(#*)"/.exec(token) : null;
  const prefix = raw ? rawPrefix?.[0] : /^['"`]/.exec(token)?.[0];
  if (!prefix || node.namedChildren.some((child) => child.type === "escape_sequence" || child.type === "template_substitution")) {
    return undefined;
  }
  const suffix = rawPrefix ? `"${rawPrefix[1]}` : prefix;
  const text = token.slice(prefix.length, -suffix.length);
  if (!text || text.includes("\r") || (!raw && text.includes("\\")) || Buffer.byteLength(text) > MAX_LITERAL_BYTES) {
    return undefined;
  }
  return { text, startIndex: node.startIndex + prefix.length, endIndex: node.endIndex - suffix.length };
}

const nestedScope = /^(function.*|generator_function.*|arrow_function|method_definition|closure_expression|async_block|const_block|const_item|static_item|mod_item|impl_item|trait_item|class.*|abstract_class_declaration)$/;
const comment = /^(comment|line_comment|block_comment)$/;

// Only prove returns through straight-line blocks and complete conditionals.
function guaranteesReturn(node: Node | null): boolean {
  switch (node?.type) {
    case "return_statement":
      return true;
    case "statement_block":
    case "else_clause":
      return node.namedChildren.some(guaranteesReturn);
    case "if_statement":
      return guaranteesReturn(node.childForFieldName("consequence")) &&
        guaranteesReturn(node.childForFieldName("alternative"));
    default:
      return false;
  }
}

export function literalReturns(body: Node, rust: boolean): LiteralSpan[] {
  const declaration = body.parent;
  const modifiers = rust ? declaration?.namedChildren.find((node) => node.type === "function_modifiers") : declaration;
  if (modifiers?.children.some((child) => child.type === "async" || child.type === "*")) return [];
  if (declaration?.parent?.type === "class_body" && declaration.childForFieldName("name")?.text === "constructor") return [];

  if (!rust && body.type !== "statement_block") {
    const value = declaration?.type === "arrow_function" && stringLiteral(body);
    return value ? [value] : [];
  }
  if (!rust && !guaranteesReturn(body)) return [];

  const values: LiteralSpan[] = [], pending = [body];
  const returnType = rust ? "return_expression" : "return_statement";
  while (pending.length) {
    const node = pending.pop()!;
    if (nestedScope.test(node.type)) continue;
    if (node.type === "macro_invocation") return [];
    if (node.type === returnType) {
      const value = stringLiteral(node.namedChildren.find((child) => !comment.test(child.type)));
      if (!value) return [];
      values.push(value);
    }
    for (const child of node.namedChildren.reverse()) pending.push(child);
  }
  if (rust) {
    const tail = body.namedChildren.reverse().find((node) => !comment.test(node.type));
    if (tail && tail.type !== returnType && !tail.text.endsWith(";") && !tail.type.endsWith("_item")) {
      const value = stringLiteral(tail);
      if (!value) return [];
      values.push(value);
    }
  }
  return values.every((value) => value.text === values[0]?.text) ? values : [];
}
