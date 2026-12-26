import { readdirSync } from "node:fs";
import { join } from "node:path";

import { digestOfPreimage } from "../authoring/index.js";
import { loadFragranceProposal } from "./proposal.js";
import { checkProposalConstraints } from "./proposal-constraints.js";
import { FRAGRANCE_PROPOSAL_TARGET, proposalDigestSchema, type FragranceProposal, type FragranceProposalChange } from "./proposal-schema.js";
import { resolveFragranceRelease } from "./release.js";
import { FRAGRANCE_PARTITIONS } from "./semantics.js";

export interface FragranceProposalFileCheck {
  readonly file: string;
  readonly ok: boolean;
  readonly reasons: readonly string[];
}

export interface FragranceProposalCheckOptions {
  readonly profilesRoot?: string;
  /** Exact combined profile/corpus/policy revision, when available. */
  readonly baseRevision?: string;
}

interface ProposalFile {
  file: string;
  reasons: string[];
  proposal?: FragranceProposal;
}

type Partition = keyof typeof FRAGRANCE_PARTITIONS;
type TermKind = "class" | "value" | "relation" | "valueSet" | "scale" | "attribute";
interface Term {
  kind: TermKind;
  partition?: Partition;
  definition?: string;
  ordering?: "nominal" | "ordinal";
}

function declaration(change: FragranceProposalChange): Term | undefined {
  switch (change.op) {
    case "addConcept": return { ...change, kind: change.termKind };
    case "addRelationType": return { ...change, kind: "relation" };
    case "addValueSet": return { ...change, kind: "valueSet" };
    case "addScale": return { ...change, kind: "scale" };
    case "addAttributeType": return { ...change, kind: "attribute" };
    default: return undefined;
  }
}

function append<K, V>(groups: Map<K, V[]>, key: K, value: V): void {
  const group = groups.get(key);
  if (group) group.push(value);
  else groups.set(key, [value]);
}

/** Checks regular *.proposal.yaml files in one directory, in filename order. */
export function checkFragranceProposalDirectory(
  directory: string,
  options: FragranceProposalCheckOptions = {},
): FragranceProposalFileCheck[] {
  const base = resolveFragranceRelease(FRAGRANCE_PROPOSAL_TARGET, options);
  if (!base.ok) throw new Error(`Cannot verify ${FRAGRANCE_PROPOSAL_TARGET}: ${base.detail}`);
  if (options.baseRevision !== undefined && !proposalDigestSchema.safeParse(options.baseRevision).success) {
    throw new Error("expected baseRevision to be a lowercase SHA-256 digest");
  }

  const terms = new Map<string, Term>();
  for (const [partition, members] of Object.entries(FRAGRANCE_PARTITIONS)) {
    for (const id of members) terms.set(id, { kind: "class", partition: partition as Partition });
  }
  for (const id of Object.keys(base.release.profile.relation_types)) terms.set(id, { kind: "relation" });

  const files: ProposalFile[] = readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".proposal.yaml"))
    .map((entry) => entry.name).sort().map((file) => {
      const load = loadFragranceProposal(join(directory, file));
      return load.ok ? { file, proposal: load.proposal, reasons: [] } : { file, reasons: [...load.reasons] };
    });

  const proposals = new Map<string, ProposalFile[]>();
  const definitions = new Map<string, { file: ProposalFile; index: number; term: Term }[]>();
  for (const file of files) {
    const proposal = file.proposal;
    if (!proposal) continue;
    append(proposals, proposal.proposalId, file);
    if (options.baseRevision !== undefined && proposal.baseRevision !== options.baseRevision) {
      file.reasons.push("baseRevision: does not match the expected snapshot digest");
      continue;
    }
    for (const [index, change] of proposal.changes.entries()) {
      const term = declaration(change);
      if (term && "termId" in change) append(definitions, change.termId, { file, index, term });
    }
  }
  for (const [id, entries] of proposals) {
    if (entries.length < 2) continue;
    for (const file of entries) file.reasons.push(`proposalId: duplicate ${id}`);
  }
  for (const [id, entries] of definitions) {
    const inBase = terms.has(id);
    if (!inBase && entries.length === 1) {
      terms.set(id, entries[0]!.term);
      continue;
    }
    for (const { file, index } of entries) {
      const field = `changes[${index}].termId`;
      if (inBase) file.reasons.push(`${field}: ${id} redefines a base term`);
      if (entries.length > 1) file.reasons.push(`${field}: duplicate term declaration ${id}`);
    }
  }

  const ranks = new Map<string, { reasons: string[]; index: number }[]>();
  for (const { proposal, reasons } of files) {
    if (!proposal) continue;
    checkProposalConstraints(proposal, (path, reason) => reasons.push(`${path}: ${reason}`));
    for (const [index, change] of proposal.changes.entries()) {
      const report = (field: string, reason: string) => reasons.push(`changes[${index}].${field}: ${reason}`);
      const reference = (field: string, id: string, kind?: TermKind, partition?: Partition): Term | undefined => {
        const term = terms.get(id);
        if (!term) {
          report(field, `${id} does not resolve to ${kind ? `a ${kind}` : "a term"}`);
          return undefined;
        }
        if (kind && term.kind !== kind) {
          report(field, `${id} is ${term.kind}, expected ${kind}`);
          return undefined;
        }
        if (partition && term.partition && partition !== term.partition && partition !== "shared" && term.partition !== "shared") {
          report(field, `${id} belongs to ${term.partition}, incompatible with ${partition}`);
        }
        return term;
      };
      switch (change.op) {
        case "addConcept":
          if (change.termKind === "value") {
            const set = reference("valueSetId", change.valueSetId, "valueSet", change.partition);
            if (!set) break;
            if (set.ordering === "ordinal" && change.rank === undefined) report("rank", "required for ordinal values");
            if (set.ordering === "nominal" && change.rank !== undefined) report("rank", "forbidden for nominal values");
            if (set.ordering === "ordinal" && change.rank !== undefined) {
              append(ranks, `ordinal rank ${change.rank} in ${change.valueSetId}`, { reasons, index });
            }
          }
          break;
        case "addRelationType":
          for (const field of ["fromTypes", "toTypes"] as const) {
            change[field].forEach((id, position) => reference(`${field}[${position}]`, id, "class"));
          }
          break;
        case "addScale":
          if (change.scaleSpec.kind === "categorical") {
            reference("scaleSpec.valueSetId", change.scaleSpec.valueSetId, "valueSet", change.partition);
          }
          break;
        case "addAttributeType":
          change.ownerTypes.forEach((id, position) => reference(`ownerTypes[${position}]`, id, "class", change.partition));
          reference("scaleId", change.scaleId, "scale", change.partition);
          break;
        case "amendDefinition": {
          const term = reference("termId", change.termId);
          if (!term) break;
          if (term.definition === undefined) report("previousDefinitionDigest", "target has no published definition");
          else if (digestOfPreimage(term.definition) !== change.previousDefinitionDigest) {
            report("previousDefinitionDigest", "does not match the canonical digest of the current definition");
          }
          break;
        }
        case "deprecateTerm":
          reference("termId", change.termId);
          change.replacementTermIds.forEach((id, position) => reference(`replacementTermIds[${position}]`, id));
          break;
        case "proposePublicFact":
        case "proposeSupplementaryFact":
          if (change.subject.kind === "new") reference("subject.typeId", change.subject.typeId, "class");
          if (change.predicate.kind === "relation") reference("predicate.typeId", change.predicate.typeId, "relation");
          break;
      }
    }
  }
  for (const [rank, members] of ranks) {
    if (members.length < 2) continue;
    for (const { reasons, index } of members) reasons.push(`changes[${index}].rank: duplicate ${rank}`);
  }

  return files.map(({ file, reasons }) => ({ file, ok: reasons.length === 0, reasons }));
}

/** Prints deterministic per-file results and returns them to the caller. */
export function printFragranceProposalDirectory(
  directory: string,
  options: FragranceProposalCheckOptions = {},
  write: (line: string) => void = console.log,
): FragranceProposalFileCheck[] {
  const results = checkFragranceProposalDirectory(directory, options);
  for (const { file, ok, reasons } of results) {
    const detail = reasons.length ? `\t${reasons.join("; ")}` : "";
    write(`${ok ? "PASS" : "FAIL"}\t${file}${detail}`.replace(/[\r\n]/g, " "));
  }
  write(`${results.filter(({ ok }) => ok).length}/${results.length} passed`);
  return results;
}
