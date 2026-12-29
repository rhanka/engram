import { toJsonValue, type JsonValue } from "../json-value.js";
import { digestOfPreimage } from "../ontology-guardian/canonical.js";
import type { GraphEdge, GraphNode, OntologyCitation } from "../types.js";
import type { AnnotationAuthorityProfile, ClaimKind } from "./profile.js";
import { day, type Period, type SourceEdition } from "./scope.js";
import type { AuthorityTables } from "./tables.js";

export type ClaimDocument = {
  file: string; docSha?: string; original?: string;
  nodes: readonly GraphNode[]; edges: readonly GraphEdge[];
};
export type Claim = {
  id: string; subject: string; kind: string; area: string | null; period: Period;
  value: JsonValue; qualifiers: Record<string, JsonValue>; unit: string | null;
  file: string; source: string; edition: string | null; citations: readonly OntologyCitation[];
  incomplete: string[]; assumedPeriod: boolean; replacedBy: string | null; replacedFrom?: string;
};
type Item = GraphNode | GraphEdge;

export function lookupSource(document: Pick<ClaimDocument, "file" | "docSha" | "original">,
  sources: readonly SourceEdition[]): SourceEdition | undefined {
  return (document.docSha ? sources.find(row => row.doc_sha === document.docSha) : undefined)
    ?? sources.find(row => row.file === document.file)
    ?? (document.original ? sources.find(row => row.file === document.original) : undefined);
}

function field(item: Item, key?: string): unknown {
  if (!key) return undefined;
  const attributes = item.attributes as Record<string, unknown> | undefined;
  return (Object.hasOwn(item, key) ? item[key] : undefined) ?? attributes?.[key];
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function collectDocument(document: ClaimDocument, profile: AnnotationAuthorityProfile, tables: AuthorityTables,
  subjectArea?: (subject: string) => string | undefined): Claim[] {
  const edition = lookupSource(document, tables.sources);
  const replacement = tables.sources.filter(row => edition && row.replaces === edition.id && row.effective)
    .sort((a, b) => a.effective! < b.effective! ? -1 : a.effective! > b.effective! ? 1 : 0)[0];
  const claims: Claim[] = [];
  const items = [
    ...document.nodes.map(item => ({ item, type: item.node_type, subject: item.id, relation: false as const })),
    ...document.edges.map(item => ({ item, type: item.relation, subject: item.source, relation: true as const })),
  ];
  for (const [kind, rule] of Object.entries(profile.claim_kinds)) {
    for (const { item, type, subject, relation } of items) {
      if (type !== rule.on || rule.compare === "none") continue;
      const value = toJsonValue(relation ? item.target : field(item, rule.value));
      if (!value.ok || value.value === null) continue;
      const details = claimDetails(item, rule, edition, subjectArea?.(subject), profile, tables);
      const qualifiers = Object.fromEntries(rule.qualifiers.flatMap(key => {
        const qualifier = toJsonValue(field(item, key));
        return qualifier.ok && qualifier.value !== null ? [[key, qualifier.value]] : [];
      }));
      const content = { subject, kind, value: value.value, qualifiers, ...details, file: document.file,
        source: edition?.source ?? document.file, edition: edition?.id ?? null,
        replacedBy: replacement?.id ?? null, ...(replacement?.effective ? { replacedFrom: replacement.effective } : {}),
        citations: item.citations ?? [] };
      claims.push({ id: digestOfPreimage(content), ...content });
    }
  }
  return claims;
}

function claimDetails(item: Item, rule: ClaimKind, edition: SourceEdition | undefined,
  subjectArea: string | undefined, profile: AnnotationAuthorityProfile, tables: AuthorityTables) {
  const incomplete: string[] = [];
  const rawArea = text(field(item, rule.fields.area));
  const areaName = rawArea ?? (rule.area_from === "everywhere" ? profile.root.area : rule.area_from === "subject" ? subjectArea : null);
  const area = tables.snapshot.areas.find(row => row.id === areaName)?.id
    ?? tables.snapshot.areas.find(row => row.name === areaName)?.id ?? null;
  if (!area) incomplete.push("area");
  const rawFrom = field(item, rule.fields.from);
  const rawTo = field(item, rule.fields.to);
  const statedFrom = text(rawFrom);
  const to = text(rawTo);
  const assumedPeriod = rawFrom == null && rawTo == null && rule.period_from === "document-date" && !!edition?.dated;
  const from = assumedPeriod ? edition!.dated : statedFrom;
  if (rawFrom != null && (!from || !day(from)) || rawTo != null && (!to || !day(to))
    || !!from && !!to && from > to || rawFrom == null && rawTo == null && !assumedPeriod && rule.period_from !== "timeless") {
    incomplete.push("period");
  }
  const unit = text(field(item, rule.fields.unit));
  if (rule.unit && unit !== rule.unit) incomplete.push("unit");
  return { area, period: { from, to }, assumedPeriod, unit, incomplete };
}

export function collectClaims(documents: readonly ClaimDocument[], profile: AnnotationAuthorityProfile,
  tables: AuthorityTables, subjectArea?: (subject: string) => string | undefined): Claim[] {
  return documents.flatMap(document => collectDocument(document, profile, tables, subjectArea));
}
