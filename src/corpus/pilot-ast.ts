import { Language as Grammar, Parser, type Node } from "web-tree-sitter";
import type { SupportInput, TypedObject } from "./assertion-rows.js";
import { configurationPins, snapshotFragment, type FragmentCoveredRange, type FragmentPins, type VersionedFragment } from "./fragment-input.js";
import { digestFor } from "./identity.js";
import type { ResolvedGrammar } from "./pilot-grammar.js";
import { literalReturns, stringLiteral, type LiteralSpan } from "./pilot-literals.js";
import { refuse, sha, type Language } from "./pilot-plan.js";
import { emitPilotSignatures, signaturePredicates } from "./pilot-signatures.js";
import type { PilotAdmission, PilotSourceView } from "./source-profiles.js";
import { utf16RangeToUtf8 } from "./spans.js";


export interface PilotParser { parser: Parser; pins: FragmentPins; }
export async function pilotParsers(grammars: ReadonlyMap<Language, ResolvedGrammar>, admitted: PilotAdmission, extractor: string): Promise<Map<Language, PilotParser>> {
  const parsers = new Map<Language, PilotParser>();
  await Parser.init();
  try {
    for (const [language, { bytes, digest }] of grammars) {
      const grammar = sha(bytes);
      if (grammar !== digest) refuse("grammar", language, `the loaded bytes hash to ${grammar}, the plan pins ${digest}`);
      const loaded = await Grammar.load(bytes).catch(() => refuse("grammar", language, "pinned WASM could not be loaded"));
      const parser = new Parser();
      parser.setLanguage(loaded);
      parsers.set(language, { parser, pins: { extractor, grammar, ...configurationPins({
        plannerProfile: admitted.profileSha256, plannerGrammar: admitted.plannerGrammars[language], byteToToken: admitted.byteToToken,
      }), model: null, prompt: null } });
    }
    return parsers;
  } catch (error) {
    for (const { parser } of parsers.values()) parser.delete();
    throw error;
  }
}
function* descendants(root: Node, skip?: (node: Node) => boolean): Iterable<Node> {
  const work = [root];
  while (work.length) {
    const node = work.pop()!;
    yield node;
    for (let i = node.namedChildCount - 1; i >= 0; i--) {
      const child = node.namedChild(i);
      if (child && !skip?.(child)) work.push(child);
    }
  }
}

const field = (node: Node, name: string) => node.childForFieldName(name);
const testPath = /(?:^|\/)(?:tests?|__tests__)\/|(?:^|\/)(?:tests?\.rs|[^/]+[._-](?:test|spec|tests)\.(?:ts|rs))$/;
function rustTest(node: Node): boolean {
  for (let attr = node.previousNamedSibling; attr && /^(attribute_item|line_comment|block_comment)$/.test(attr.type);
    attr = attr.previousNamedSibling) {
    if (/^#\[\s*(?:(?:\w+::)*test\s*\]|cfg\s*\(\s*test\s*\))/.test(attr.text)) return true;
  }
  return false;
}

interface Owner {
  name: string;
  kind: "class" | "object" | "impl";
  members: Node[];
  trait: boolean;
  declaration: Node;
}
function pilotOwners(children: Node[], rust: boolean): Owner[] {
  const owners: Owner[] = [];
  for (const node of children) {
    if (rust ? node.type === "impl_item" : /^(class_declaration|abstract_class_declaration)$/.test(node.type)) {
      const name = field(node, rust ? "type" : "name"), body = field(node, "body");
      if (name && body) owners.push({ name: name.text, kind: rust ? "impl" : "class", members: body.namedChildren,
        trait: !!field(node, "trait"), declaration: node });
    } else if (!rust && /^(lexical_declaration|variable_declaration)$/.test(node.type)) {
      for (const declaration of node.namedChildren) {
        const name = field(declaration, "name"), value = field(declaration, "value");
        if (name?.type === "identifier" && value?.type === "object") owners.push({
          name: name.text, kind: "object", members: value.namedChildren.filter((member) => member.type !== "comment"),
          trait: false, declaration,
        });
      }
    }
  }
  return owners;
}

function receiverKey(node: Node): Node | null {
  if (node.type === "member_expression" && field(node, "object")?.type === "this") return field(node, "property");
  if (node.type === "field_expression" && field(node, "value")?.type === "self") return field(node, "field");
  if (node.type === "scoped_identifier" && field(node, "path")?.text === "Self") return field(node, "name");
  return null;
}

interface Callable { name: Node; body: Node; id: string; owner?: string; receiver?: boolean }
function ownedCallables(owners: Owner[], emitNode: (label: string, key: string | string[]) => string,
  emitMember: (subject: string, object: string, token: Node) => void,
  emitInitializer: (subject: string, value: Node | null) => void): { methods: Callable[]; blocked: Set<string> } {
  const methods: Callable[] = [], blocked = new Set<string>();
  const candidates = new Map<string, { owner: Owner; key: Node; member: Node; group: string }[]>();
  for (const owner of owners) {
    if (owner.kind !== "impl" && owners.some((other) => other !== owner && other.name === owner.name)) continue;
    const members = owner.members.map((member) => ({
      member, key: field(member, "name") ?? field(member, "key") ??
        (member.type === "shorthand_property_identifier" ? member : null),
      group: JSON.stringify([owner.kind, owner.name, member.children.some((child) => child.type === "static")]),
    }));
    if (owner.kind === "object" && members.some(({ key }) => !key || !/^(property_identifier|shorthand_property_identifier)$/.test(key.type))) continue;
    for (const { key, member, group } of members) {
      if (key?.type === "computed_property_name" || key?.type === "string" || key?.type === "number") blocked.add(group);
      if (!key || (owner.kind === "impl" && rustTest(member))) continue;
      const id = JSON.stringify([group, key.text]), definitions = candidates.get(id) ?? [];
      definitions.push({ owner, key, member, group });
      candidates.set(id, definitions);
    }
  }
  const objects = new Map<Owner, string>();
  for (const [lookup, definitions] of candidates) {
    if (definitions.length !== 1) continue;
    const { owner, key, member, group } = definitions[0]!;
    if (owner.trait || (owner.kind === "impl" && field(owner.declaration, "type")?.type !== "type_identifier")) continue;
    const body = field(member, "body");
    const callable = body && /^(method_definition|function_item)$/.test(member.type) &&
      !member.children.some((child) => /^(get|set|decorator)$/.test(child.type));
    if (!callable && owner.kind !== "object") continue;
    const id = emitNode(`${owner.name}.${key.text}`, [group, key.text]);
    if (owner.kind === "object") {
      const object = objects.get(owner) ?? emitNode(owner.name, ["object", owner.name]);
      objects.set(owner, object);
      emitMember(object, id, key);
      if (member.type === "pair" && owner.declaration.parent?.childForFieldName("kind")?.type === "const") {
        emitInitializer(id, field(member, "value"));
      }
    }
    if (!callable) continue;
    methods.push({ name: key, body, id, owner: group,
      receiver: field(member, "parameters")?.namedChildren.some((parameter) => parameter.type === "self_parameter") });
    if (key.text === "constructor") blocked.add(lookup);
    if (owner.kind !== "impl") for (const node of descendants(body)) {
      const property = receiverKey(node);
      if (node.type === "subscript_expression" && field(node, "object")?.type === "this") blocked.add(group);
      if (property && (node.parent?.type !== "call_expression" || field(node.parent, "function")?.id !== node.id)) {
        blocked.add(JSON.stringify([group, property.text]));
      }
    }
  }
  return { methods, blocked };
}

export function capturePilotAst(source: PilotSourceView, scope: string, { parser, pins }: PilotParser): {
  fragment: VersionedFragment;
} {
  const text = source.bytes.toString("utf8"), sourceRef = source.source_ref;
  const syntax = parser.parse(text) ?? refuse("grammar", sourceRef, "parser returned no tree");
  try {
    const fragment_id = digestFor("engram-corpus/pilot-fragment/v1", sourceRef);
    const root = syntax.rootNode, coveredRanges: FragmentCoveredRange[] = [], nodes: VersionedFragment["payload"]["nodes"] = [], supports: SupportInput[] = [];
    const rust = source.language === "rust", functionType = rust ? "function_item" : "function_declaration";
    const excluded = testPath.test(source.path);
    const children = excluded ? [] : root.namedChildren.filter((node) => !rust || !rustTest(node))
      .map((n) => n.type === "export_statement" ? field(n, "declaration") ?? n : n);
    const functions: Callable[] = [];
    const signatureSubjects = new Map<number, string>();
    const declarations = new Map<string, number>();
    const otherNames = new Set<string>();
    if (!root.hasError) for (const node of children) {
      if (node.type !== functionType) continue;
      const name = node.childForFieldName("name"), body = node.childForFieldName("body");
      if (!name || !body || name.type !== "identifier") continue;
      const id = digestFor("engram-corpus/pilot-symbol/v1", [scope, sourceRef, name.text]);
      declarations.set(name.text, (declarations.get(name.text) ?? 0) + 1);
      functions.push({ name, body, id });
    }
    // Only top-level declarations and bare calls can participate. Every other mention of the same
    // identifier may be a binding, write to the binding, or an import. Withhold those targets.
    const declaredNames = new Set(functions.map(({ name }) => name.id));
    if (functions.length) for (const node of descendants(root, rust ? rustTest : undefined)) {
      if (node.childCount !== 0 || declaredNames.has(node.id)) continue;
      const parent = node.parent;
      if (parent?.type !== "call_expression" || parent.childForFieldName("function")?.id !== node.id) otherNames.add(node.text);
    }
    const targets = new Map<string, string>();
    for (const { name, id } of functions) if (declarations.get(name.text) === 1) {
      nodes.push({ id, label: name.text, file_type: "code", source_file: sourceRef });
      if (!otherNames.has(name.text)) targets.set(name.text, id);
    }
    function emitSupport(predicate: string, subject_id: string, object: TypedObject, token: LiteralSpan, role: string) {
      const { startUtf8, endUtf8 } = utf16RangeToUtf8(source.bytes, token.startIndex, token.endIndex);
      if (source.bytes.subarray(startUtf8, endUtf8).toString("utf8") !== token.text) refuse("grammar", sourceRef, "evidence range did not round-trip");
      supports.push({ fragment_id, source_ref: sourceRef, occurrence: `${predicate}@${startUtf8}-${endUtf8}`, predicate,
        subject_id, object, evidence: [{ source_ref: sourceRef, role, start: startUtf8, end: endUtf8 }],
        basis_label: "EXTRACTED", raw_score: null, score_origin: "unknown", review_status: "unreviewed" });
    }
    function emitNode(label: string, key: string | string[]) {
      const id = digestFor("engram-corpus/pilot-symbol/v1", [scope, sourceRef, key]);
      nodes.push({ id, label, file_type: "code", source_file: sourceRef });
      return id;
    }
    function emitLiteral(predicate: "const_value" | "returns_literal" | typeof signaturePredicates[number], subject: string, value: LiteralSpan) {
      emitSupport(predicate, subject, { kind: "literal", bytes: Buffer.from(value.text).toString("base64url"),
        datatype: "xsd:string", unit: null, language: null }, value, "literal");
    }
    function emitInitializer(subject: () => string, initializer: Node | null) {
      const value = stringLiteral(initializer);
      if (value) emitLiteral("const_value", subject(), value);
      if (initializer?.type !== "arrow_function") return;
      const body = field(initializer, "body");
      if (body && body.type !== "statement_block") {
        for (const returned of literalReturns(body, false)) {
          const id = subject();
          signatureSubjects.set(initializer.id, id);
          emitLiteral("returns_literal", id, returned);
        }
      }
    }
    if (!root.hasError) {
      const constants = children.flatMap((node) => rust
        ? node.type === "const_item" ? [node] : []
        : node.type === "lexical_declaration" && field(node, "kind")?.type === "const" ? node.namedChildren : []);
      const constantValues = new Map<string, Node | null>();
      for (const node of constants) {
        const name = field(node, "name");
        if (name?.type === "identifier") constantValues.set(name.text, constantValues.has(name.text) ? null : field(node, "value"));
      }
      for (const [name, node] of constantValues) {
        emitInitializer(() => emitNode(name, ["const", name]), node);
      }
    }
    const { methods, blocked } = ownedCallables(root.hasError ? [] : pilotOwners(children, rust), emitNode,
      (subject, object, token) => emitSupport("has_member", subject, { kind: "entity", id: object }, token, "member"),
      (subject, node) => emitInitializer(() => subject, node));
    const methodTargets = new Map(methods.map((method) => [JSON.stringify([method.owner, method.name.text]), method]));
    for (const { name, body, id, owner } of [...functions, ...methods]) {
      if (!owner && declarations.get(name.text) !== 1) continue;
      if (body.parent) signatureSubjects.set(body.parent.id, id);
      for (const value of literalReturns(body, rust)) emitLiteral("returns_literal", id, value);
      if ([...descendants(body)].some((n) => n.type === "macro_invocation" || n.type === "with_statement" ||
          (n.type === "call_expression" && n.childForFieldName("function")?.text === "eval"))) continue;
      for (const node of descendants(body)) {
        if (node.type !== "call_expression") continue;
        const callee = field(node, "function");
        if (!callee || (!rust && [...node.children, ...callee.children].some((child) =>
          child.type === "?." || child.type === "optional_chain"))) continue;
        const token = callee.type === "identifier" ? callee : receiverKey(callee);
        if (!token) continue;
        const lookup = JSON.stringify([owner, token.text]);
        const method = owner && !blocked.has(owner) && !blocked.has(lookup) ? methodTargets.get(lookup) : undefined;
        const target = callee === token ? targets.get(token.text)
          : callee.type !== "field_expression" || method?.receiver ? method?.id : undefined;
        if (!target) continue;
        let enclosing = node.parent;
        while (enclosing && enclosing.id !== body.id && !/function|closure|arrow|method|macro/.test(enclosing.type)) enclosing = enclosing.parent;
        if (enclosing?.id === body.id) emitSupport("calls", id, { kind: "entity", id: target }, token, "callee");
      }
    }
    const covered = root.hasError ? children.filter((node) => !node.hasError) : excluded ? [] : [root];
    if (!excluded) emitPilotSignatures(covered.flatMap((node) => [...descendants(node, rust ? rustTest : undefined)]),
      rust, signatureSubjects, emitNode, emitLiteral);
    for (const node of covered) {
      const range = utf16RangeToUtf8(source.bytes, node.startIndex, node.endIndex);
      if (range.endUtf8 > range.startUtf8) coveredRanges.push({ sourceRef, ...range });
    }
    const diagnostics = root.hasError ? [{ filePath: source.path, error: "grammar reported an incomplete or invalid syntax tree" }] : [];
    const fragment = snapshotFragment({ fragment_id, origin: sourceRef, mode: "ast", sourceBytes: source.bytes, pins, diagnostics,
      coveredRanges, extraction: { nodes, edges: [], extensions: { pilot_calls: supports } } });
    return { fragment };
  } finally { syntax.delete(); }
}
