import { writeFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import type { BoundArrowProfile } from "./arrow.js";
import { projectAssertionRows, type SupportInput, type TypedObject } from "./assertion-rows.js";
import { groundBackend } from "./backend-ground.js";
import { BACKEND_PREDICATE } from "./edits.js";
import { DERIVATION, FragmentCatalogue, PRODUCER, snapshotFragment, type FragmentPins, type VersionedFragment } from "./fragment-input.js";
import { digestFor } from "./identity.js";
import { sealRelease, type SealedRelease } from "./manifest.js";
import { projectMembership } from "./membership-rows.js";
import { writeCorpusShards, type CorpusTables } from "./shards.js";
import { sortedRows, sourceRowTables } from "./source-rows.js";
import type { SourceByteView } from "./sources.js";
import { utf16RangeToUtf8 } from "./spans.js";
import { decodeCorpusTables, rawSha256 } from "./verify-row-tables.js";
import { verifyCorpusRows } from "./verify-rows.js";

export const pairReleaseModuleUrl = import.meta.url;

type PairSource = SourceByteView & { entityPath?: string };
export interface PairRevision { commit: string; sources: PairSource[] }
interface PairReleaseArgs {
  dir: string; profile: BoundArrowProfile; pins: FragmentPins; template: string;
  scopeRef: string; familyId: string; split: "train" | "validation"; cutoffRef: string;
  a: PairRevision; b: PairRevision;
}

function programFor(sources: PairSource[]): ts.Program {
  const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  const texts = new Map<string, string>(sources.filter((source) => source.entityPath === undefined)
    .map(({ path, bytes }) => [`/${path}`, utf8.decode(bytes)] as const));
  const options: ts.CompilerOptions = { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler, noLib: true, types: [] };
  const program = ts.createProgram([...texts.keys()], options, {
    ...ts.createCompilerHost(options),
    getCurrentDirectory: () => "/",
    directoryExists: (path) => [...texts.keys()].some((name) => name.startsWith(path.endsWith("/") ? path : `${path}/`)),
    realpath: (path) => path,
    fileExists: (path) => texts.has(path),
    readFile: (path) => texts.get(path),
    getSourceFile: (path, target) => texts.has(path) ? ts.createSourceFile(path, texts.get(path)!, target, true) : undefined,
  });
  const error = program.getSyntacticDiagnostics()[0];
  if (error) throw new Error(ts.flattenDiagnosticMessageText(error.messageText, "\n"));
  return program;
}

const literal = (value: string): TypedObject => ({
  kind: "literal", bytes: Buffer.from(value, "utf8").toString("base64url"), datatype: "xsd:string", unit: null, language: null,
});
function extract(sources: PairSource[], pins: FragmentPins, template: string, scope_ref: string) {
  const program = programFor(sources), checker = program.getTypeChecker();
  const fragments: VersionedFragment[] = [], supports: SupportInput[] = [];
  const entities = new Map<string, { scope_ref: string; entity_id: string; display_name: string }>();
  function declare(ast: ts.SourceFile, name: ts.Identifier): string {
    const entity_id = `${ast.fileName.slice(1, -3).replaceAll("/", "_")}_${name.text}`;
    entities.set(entity_id, { scope_ref, entity_id, display_name: name.text });
    return entity_id;
  }
  for (const { source_ref, path, entityPath, bytes } of sources) {
    const ast = program.getSourceFile(`/${entityPath ?? path}`);
    if (!ast) throw new Error(`No canonical TypeScript source for ${path}`);
    const bindings = Object.fromEntries(ast.statements.flatMap((node) =>
      ts.isFunctionDeclaration(node) && node.name && node.body ? [[node.name.text, declare(ast, node.name)]] : []));
    const grounded = groundBackend({ sourceBytes: bytes, sourceRef: source_ref, fragmentId: digestFor("engram-corpus/c08-backend/v1", source_ref),
      bindings, template, pins });
    if (grounded.status === "grounded") {
      fragments.push(grounded.fragment);
      supports.push(grounded.support);
    } else if (entityPath !== undefined || grounded.reason !== "missing-annotation") {
      throw new Error(`Backend grounding for ${path} failed: ${grounded.reason}`);
    }
    // A mirrored source contributes another grounded backend support for the canonical route.
    if (entityPath !== undefined) continue;
    const fragment_id = digestFor("engram-corpus/c08-ast/v1", source_ref);
    function emit(subject_id: string, predicate: string, object: TypedObject, tokens: ts.Node[]): void {
      const evidence = tokens.map((token) => {
        const { startUtf8: start, endUtf8: end } = utf16RangeToUtf8(bytes, token.getStart(ast), token.getEnd());
        return { source_ref, role: object.kind === "literal" ? "literal" : "callee", start, end };
      });
      const { start, end } = evidence[0]!;
      supports.push({ fragment_id, source_ref, occurrence: `${predicate}@${start}-${end}`, predicate, subject_id, object, evidence,
        basis_label: "EXTRACTED", raw_score: null, score_origin: "unknown", review_status: "unreviewed" });
    }
    for (const node of ast.statements) {
      if (ts.isVariableStatement(node) && (node.declarationList.flags & ts.NodeFlags.Const)) {
        for (const { name, initializer } of node.declarationList.declarations)
          if (ts.isIdentifier(name) && initializer && ts.isStringLiteral(initializer))
            emit(declare(ast, name), "const_value", literal(initializer.text), [initializer]);
      }
      if (!ts.isFunctionDeclaration(node) || !node.name || !node.body) continue;
      const subject = bindings[node.name.text]!, returns: (ts.Expression | undefined)[] = [];
      function visit(child: ts.Node): void {
        if (ts.isFunctionLike(child) || ts.isClassLike(child)) return;
        if (ts.isReturnStatement(child)) returns.push(child.expression);
        if (ts.isCallExpression(child) && !child.questionDotToken && ts.isIdentifier(child.expression)) {
          let symbol = checker.getSymbolAtLocation(child.expression);
          if (symbol && (symbol.flags & ts.SymbolFlags.Alias)) symbol = checker.getAliasedSymbol(symbol);
          const [declaration] = symbol?.declarations ?? [];
          if (symbol?.declarations?.length === 1 && declaration && ts.isFunctionDeclaration(declaration) &&
            declaration.name && declaration.body && ts.isSourceFile(declaration.parent))
            emit(subject, "calls", { kind: "entity", id: declare(declaration.parent, declaration.name) }, [child.expression]);
        }
        ts.forEachChild(child, visit);
      }
      visit(node.body);
      const first = returns[0];
      if (first && ts.isStringLiteral(first) && returns.every((item): item is ts.StringLiteral =>
        item !== undefined && ts.isStringLiteral(item) && item.text === first.text))
        emit(subject, "returns_literal", literal(first.text), returns);
    }
    fragments.push(snapshotFragment({ fragment_id, origin: source_ref, mode: "ast", sourceBytes: bytes, pins, diagnostics: [],
      coveredRanges: [{ sourceRef: source_ref, startUtf8: 0, endUtf8: bytes.length }], extraction: { nodes: [], edges: [] } }));
  }
  return { fragments, supports, entities: [...entities.values()] };
}

export function writePairReleases({ dir, profile, pins, template, scopeRef, familyId, split, cutoffRef, a, b }: PairReleaseArgs) {
  const ontology = { single_valued: [BACKEND_PREDICATE] };
  const policies = { permitted_use: "conformance", purpose_ref: "evaluation", byte_view: "committed-source" };
  function write(revision: PairRevision, side: "a" | "b", parent?: { manifest: SealedRelease; tables: CorpusTables }) {
    const { commit } = revision, sources = sortedRows(revision.sources, (source) => source.source_ref);
    const inputs = sources.map(({ source_ref, path, tree, blob, bytes }) => ({
      source_ref, uri: `git:${commit}:${path}`, tree, blob, raw_sha256: rawSha256(bytes), dedup_clusters: [],
    }));
    const { fragments, supports, entities } = extract(sources, pins, template, scopeRef);
    const catalogue = new FragmentCatalogue({ inputs, sources, producerPins: pins });
    for (const fragment of fragments) if (catalogue.admitFragment(fragment, fragment.origin).status !== "stored")
      throw new Error(`Could not admit fragment ${fragment.fragment_id}`);
    const group = { family_id: familyId, split, cutoff_ref: cutoffRef, grouping: "c08-conformance-v1" };
    const { sources: sourceRows, renditions, mentions, entity_mappings } = sourceRowTables({
      inputs, sources, familyId, planSplit: split, cutoffUtc: cutoffRef, permitted_use: policies.permitted_use,
    }, fragments, { entities }).all();
    const { assertions, evidence, assertion_evidence } = projectAssertionRows(supports, { scope_ref: scopeRef,
      ...ontology, sources: sources.map((source, index) => ({ ...source, raw_sha256: inputs[index]!.raw_sha256, source_version: commit })), fragments });
    const ids = new Set(assertions.map((row) => row.assertion_id));
    const withdrawn_assertion_ids = (parent?.tables.assertions ?? []).map((row) => row.assertion_id).filter((id) => !ids.has(id)).sort();
    const { tables: membership } = projectMembership({ familyId, release: "independent", inputs }, fragments, { assertions, mentions, entity_mappings });
    const destination = join(dir, side);
    const files = writeCorpusShards(profile, destination, { sources: sourceRows, renditions, entities, mentions, entity_mappings,
      assertions, evidence, assertion_evidence: assertion_evidence.map((row) => ({ ...row })), ...membership });
    const tables = decodeCorpusTables(profile, destination, files);
    const manifest = sealRelease({ profile, tables, files, parent: parent?.manifest.release_id ?? null, producer: PRODUCER,
      release_label: `${split}/${familyId}/${side}`, cursor_by_authority: [{ authority: "engram.producer", cursor: side === "a" ? "1" : "2" }], ontology,
      source_plan: { ...group, scope_ref: scopeRef, purpose_ref: policies.purpose_ref, permitted_use: policies.permitted_use, exclusions: [], inputs },
      source_versions: inputs.map(({ source_ref, tree, blob }) => ({ source_ref, source_version: commit, tree, blob })),
      producer_versions: { producer: PRODUCER, derivation: DERIVATION, writer: "engram-corpus-writer-v1", arrow: "21.2.0" },
      split_manifest: { ...group, members: inputs.map((input) => input.source_ref) }, policies, lifecycle: { withdrawn_assertion_ids },
    });
    verifyCorpusRows(profile, destination, manifest);
    writeFileSync(join(destination, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
    return { dir: destination, manifest, tables };
  }
  const first = write(a, "a"), second = write(b, "b", first);
  return { a: first, b: second };
}
