// archi@2 core A-rules (PLAN C1); only `archi@2` records are checked — foreign records are G1 Stage 1's job, ignored here by design.
import type { ArchiLanguage } from "./archi-check.js";
import type { Archi2DiagnosticCode } from "./archi2-codes.js";
import { ARCHI2_COMPONENT_SCOPE_KINDS } from "./archi2-kinds.js";
import { NATIVE_EXACT_PINS_0XY } from "../sheet-ontology/metamodel-pins.js";
import { archi2ProfileRef, effectiveRepoKey, footerDerivable, resolveRepoKey } from "./archi2-ownership.js";
import { ARCHI2_DOSSIER_DESCRIPTOR } from "./archi2-rules.js";
import type { Archi2VerbCards } from "./archi2-verbs.js";
import { checkSemanticShape, checkSemanticShape0xy } from "./diagram-document-shape.js";
import type { NativeSemanticDocument, NativeSemanticDocument0xy } from "./diagram-native-types.js";
import { sortDiagnostics, type EngramDiagnostic } from "./diagnostics.js";
type Document = NativeSemanticDocument | NativeSemanticDocument0xy;
type Relation = Document["relations"][string];
const SCOPE: readonly string[] = ARCHI2_COMPONENT_SCOPE_KINDS;
const WRITERS = ["write", "append", "read-write"];
export interface Archi2CheckOptions {
  readonly verbs: Archi2VerbCards;
  readonly language: ArchiLanguage;
  readonly rules: { readonly presetSelections: Readonly<Record<keyof typeof ARCHI2_DOSSIER_DESCRIPTOR.presetSelections, string>> };
}
const textOf = (attrs: Readonly<Record<string, unknown>>, name: string): string | undefined =>
  typeof (attrs[name] as { readonly value?: unknown } | undefined)?.value === "string" ? (attrs[name] as { readonly value: string }).value : undefined;
const endsOf = (rel: Relation): readonly (string | undefined)[] => ["source", "target"].map((role) => rel.endpoints.find((e) => e.role === role)?.target);
const texts = (values: readonly (string | undefined)[]): readonly string[] => values.filter((value): value is string => value !== undefined);
const kindOf = (doc: Document, id: string): string | undefined => doc.entities[id]?.profile === archi2ProfileRef(doc) ? doc.entities[id]?.type : undefined;
const envelope = (code: Archi2DiagnosticCode, path: string, id: string, message: string): EngramDiagnostic =>
  ({ origin: "engram", severity: "error", code, nativeCode: code, message, path, nodeId: id, subjectRef: id });
/** proposed: A1-ext, A2 (O2b, every non-`actor`), A3, A4, the A8 subset; foreign records ignored (G1 Stage 1), one `archi-input-invalid` on unusable input. */
export function checkArchi2(document: Document, options: Archi2CheckOptions): readonly EngramDiagnostic[] {
  const subjectRef = typeof document?.documentId === "string" && document.documentId !== "" ? document.documentId : "document";
  const current = document?.schemaVersion === "0.2.0";
  if ((current ? checkSemanticShape0xy(document) : checkSemanticShape(document)) !== null) {
    return [envelope("archi-input-invalid", "", subjectRef, "Invalid semantic document shape.")];
  }
  const language = options?.language;
  if (language !== "fr" && language !== "en") {
    return [envelope("archi-input-invalid", "", subjectRef, `Unsupported language "${String(language)}".`)];
  }
  const verbs = (options?.verbs as { readonly labels?: Record<string, { readonly verb?: unknown }> } | undefined)?.labels?.[language]?.verb;
  if (verbs === null || typeof verbs !== "object") {
    return [envelope("archi-input-invalid", "", subjectRef, `Missing verb table for "${language}".`)];
  }
  const preset = options?.rules?.presetSelections?.componentParentRequired;
  if (typeof preset !== "string") {
    return [envelope("archi-input-invalid", "", subjectRef, "Missing rules preset.")];
  }
  const relaxed = preset.startsWith("Relaxed");
  const entities = Object.values(document.entities).filter((entity) => entity.profile === archi2ProfileRef(document));
  const relations = Object.values(document.relations).filter((rel) => rel.profile === archi2ProfileRef(document) && Array.isArray(rel.endpoints));
  const out = (id: string, type: string): readonly string[] => texts(relations.filter((r) => r.type === type && endsOf(r)[0] === id).map((r) => endsOf(r)[1]));
  const sources = (id: string, type: string, keep: (rel: Relation) => boolean = () => true): readonly string[] =>
    texts(relations.filter((r) => r.type === type && endsOf(r)[1] === id && keep(r)).map((r) => endsOf(r)[0]));
  /** M4: one iterative `partOf` walk — visited Set, no recursion, cycle-safe, each shared ancestor once. */
  const partOfAncestors = (id: string): ReadonlySet<string> => {
    const seen = new Set<string>(out(id, "partOf"));
    const pending = [...seen];
    while (pending.length > 0) {
      const current = pending.pop()!;
      for (const parent of out(current, "partOf")) {
        if (!seen.has(parent)) {
          seen.add(parent);
          pending.push(parent);
        }
      }
    }
    return seen;
  };
  const packages = (id: string): ReadonlySet<string> => new Set([...partOfAncestors(id)].filter((x) => kindOf(document, x) === "package"));
  const defects: EngramDiagnostic[] = [];
  const add = (code: Archi2DiagnosticCode, path: string, id: string, message: string): void => void defects.push(envelope(code, path, id, message));
  for (const entity of entities) {
    const at = `/entities/${entity.id.replace(/~/g, "~0").replace(/\//g, "~1")}`;
    const direct = out(entity.id, "managedIn").map((id) => resolveRepoKey(document, id).repoKey);
    const inherited = entity.type === "system" || entity.type === "repo" ? [] : out(entity.id, "partOf").map((id) => effectiveRepoKey(document, id));
    const arms = [...new Set(texts([...direct, ...inherited, textOf(entity.attributes, "managingRepo")]))];
    const referenceModel = entity.attributes["referenceModel"];
    if (current && referenceModel?.kind === "collection") {
      for (const [index, item] of referenceModel.items.entries()) {
        if (item.kind !== "text" || (!/^[a-z][a-z0-9-]*$/.test(item.value) &&
            !NATIVE_EXACT_PINS_0XY.some((pin) => pin.profileId === item.value))) {
          add("archi2-ref-unresolved", `${at}/attributes/referenceModel/items/${index}`, entity.id, "Use a model name or an exact registered native profile.");
        }
      }
    }
    const single = entity.type === "store" && textOf(entity.attributes, "writerPolicy") === "single-writer";
    const writes = sources(entity.id, "accesses", (r) => WRITERS.includes(textOf(r.attributes, "mode") ?? ""));
    const into = (type: string): number => relations.filter((r) => r.type === type && endsOf(r)[1] === entity.id).length;
    if (SCOPE.includes(entity.type) && arms.length > 1) {
      add("archi-source-conflict", at, entity.id, `Repo sources disagree (${arms.join(", ")}).`);
    }
    if (!footerDerivable(document, entity.id)) {
      add("archi-footer-missing", at, entity.id, "No derivable footer (A2).");
    }
    if (single && new Set(writes).size > 1) {
      add("archi-single-writer", at, entity.id, "Store has several writers.");
    }
    if (entity.type === "component" && packages(entity.id).size === 0 && !(relaxed && textOf(entity.attributes, "qualifiedPath"))) {
      add("archi2-parent-required", at, entity.id, "Component needs a partOf package ancestor or a qualifiedPath.");
    }
    if (entity.type === "api" && into("exposesApi") !== 1) {
      add("archi2-cardinality-violation", at, entity.id, "api needs one exposesApi parent.");
    }
    if (into("deployedAs") > 1) {
      add("archi2-cardinality-violation", at, entity.id, "Target has several deployedAs parents.");
    }
  }
  for (const relation of relations) {
    const at = `/relations/${relation.id.replace(/~/g, "~0").replace(/\//g, "~1")}`;
    const goals = relation.type === "executes" ? packages(endsOf(relation)[1] ?? "") : new Set<string>();
    const bound = relations.some((e) => e.type === "deployedAs" && endsOf(e)[1] === endsOf(relation)[0] && goals.has(endsOf(e)[0] ?? ""));
    if (relation.type === "executes" && !bound) {
      add("archi-execution-unbound", at, relation.id, "executes unbound.");
    }
    const raw = relation.attributes["dataEntityRef"];
    const ref = typeof raw === "string" ? raw : textOf(relation.attributes, "dataEntityRef");
    if (ref !== undefined && kindOf(document, ref) !== "dataEntity") {
      add("archi2-ref-unresolved", at, relation.id, `${ref} unresolved.`);
    }
  }
  return sortDiagnostics(defects);
}
