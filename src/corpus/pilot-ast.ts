import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Language as Grammar, Parser, type Node } from "web-tree-sitter";
import type { SupportInput } from "./assertion-rows.js";
import { configurationPins, snapshotFragment, type FragmentCoveredRange, type FragmentPins, type VersionedFragment } from "./fragment-input.js";
import { digestFor } from "./identity.js";
import { refuse, sha, type Language } from "./pilot-plan.js";
import type { PilotAdmission, PilotSourceView } from "./source-profiles.js";
import { utf16RangeToUtf8 } from "./spans.js";


type Pin = { sourcePath: string; sha256: string; bytes: number };
export interface PilotParser { parser: Parser; pins: FragmentPins; }
export async function pilotParsers(root: string, admitted: PilotAdmission, extractor: string): Promise<Map<Language, PilotParser>> {
  const manifest = JSON.parse(readFileSync(join(root, "engram-live/grammar-manifest.json"), "utf8")) as { languages: Partial<Record<Language, Pin>> };
  const languages = new Set(admitted.groups.flatMap((g) => g.sources.map((s) => s.language)));
  const parsers = new Map<Language, PilotParser>();
  await Parser.init();
  try {
    for (const language of languages) {
      const pin = manifest.languages[language] ?? refuse("grammar", language, "producer grammar is not pinned");
      let bytes: Buffer;
      try { bytes = readFileSync(join(root, pin.sourcePath)); }
      catch { refuse("grammar", language, "pinned producer grammar is unavailable"); }
      const grammar = sha(bytes);
      if (bytes.length !== pin.bytes || grammar !== `sha256:${pin.sha256}`) refuse("grammar", language, "producer grammar differs from the manifest");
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
function* descendants(root: Node): Iterable<Node> {
  const work = [root];
  while (work.length) {
    const node = work.pop()!;
    yield node;
    for (let i = node.namedChildCount - 1; i >= 0; i--) {
      const child = node.namedChild(i);
      if (child) work.push(child);
    }
  }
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
    const children = root.namedChildren.map((n) => n.type === "export_statement" ? n.childForFieldName("declaration") ?? n : n);
    const functions = new Map<number, { name: Node; body: Node; id: string }>();
    const declarations = new Map<string, number>();
    const otherNames = new Set<string>();
    if (!root.hasError) for (const node of children) {
      if (node.type !== functionType) continue;
      const name = node.childForFieldName("name"), body = node.childForFieldName("body");
      if (!name || !body || name.type !== "identifier") continue;
      const id = digestFor("engram-corpus/pilot-symbol/v1", [scope, sourceRef, name.text]);
      declarations.set(name.text, (declarations.get(name.text) ?? 0) + 1);
      functions.set(node.id, { name, body, id });
    }
    // Only top-level declarations and bare calls can participate. Every other mention of the same
    // identifier may be a binding, write to the binding, or an import. Withhold those targets.
    const declaredNames = new Set([...functions.values()].map(({ name }) => name.id));
    if (functions.size) for (const node of descendants(root)) {
      if (node.childCount !== 0 || declaredNames.has(node.id)) continue;
      const parent = node.parent;
      if (parent?.type !== "call_expression" || parent.childForFieldName("function")?.id !== node.id) otherNames.add(node.text);
    }
    const targets = new Map<string, string>();
    for (const { name, id } of functions.values()) if (declarations.get(name.text) === 1) {
      nodes.push({ id, label: name.text, file_type: "code", source_file: sourceRef });
      if (!otherNames.has(name.text)) targets.set(name.text, id);
    }
    for (const { body, id } of functions.values()) {
      if (!nodes.some((entity) => entity.id === id)) continue;
      if ([...descendants(body)].some((n) => n.type === "macro_invocation" || n.type === "with_statement" ||
          (n.type === "call_expression" && n.childForFieldName("function")?.text === "eval"))) continue;
      for (const node of descendants(body)) {
        if (node.type !== "call_expression") continue;
        const token = node.childForFieldName("function");
        const target = token?.type === "identifier" ? targets.get(token.text) : undefined;
        if (!token || !target || (!rust && node.children.some((child) => child.type === "optional_chain"))) continue;
        let owner = node.parent;
        while (owner && owner.id !== body.id && !/function|closure|arrow|method|macro/.test(owner.type)) owner = owner.parent;
        if (owner?.id !== body.id) continue;
        const { startUtf8, endUtf8 } = utf16RangeToUtf8(source.bytes, token.startIndex, token.endIndex);
        if (source.bytes.subarray(startUtf8, endUtf8).toString("utf8") !== token.text) refuse("grammar", sourceRef, "callee range did not round-trip");
        supports.push({ fragment_id, source_ref: sourceRef, occurrence: `calls@${startUtf8}-${endUtf8}`, predicate: "calls",
          subject_id: id, object: { kind: "entity", id: target }, evidence: [{ source_ref: sourceRef, role: "callee", start: startUtf8, end: endUtf8 }],
          basis_label: "EXTRACTED", raw_score: null, score_origin: "unknown", review_status: "unreviewed" });
      }
    }
    const covered = root.hasError ? children.filter((node) => !node.hasError) : [root];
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
