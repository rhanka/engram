import { readdirSync } from "node:fs";
import { join } from "node:path";

import { loadFragranceProposal } from "./proposal.js";
import { proposalBatchCategories, proposalCheckNotes } from "./proposal-check-notes.js";
import { checkProposalConstraints } from "./proposal-constraints.js";
import { FRAGRANCE_PROPOSAL_TARGET, type FragranceProposal } from "./proposal-schema.js";
import { resolveProposalSnapshot } from "./proposal-snapshot.js";
import { checkTermReferences, declaration, type Vocabulary } from "./proposal-terms.js";
import { resolveFragranceRelease } from "./release.js";

export interface FragranceProposalFileCheck {
  readonly file: string;
  readonly ok: boolean;
  readonly reasons: readonly string[];
  readonly notes?: readonly string[];
}

export interface FragranceProposalCheckOptions {
  readonly profilesRoot?: string;
  /** Expected combined profile/corpus/policy revision, from a trusted input. */
  readonly baseRevision?: string;
  /** Published vocabulary view supplied by the caller. Its canonical digest is the expected pin. */
  readonly baseSnapshot?: unknown;
}

interface ProposalFile {
  file: string;
  reasons: string[];
  proposal?: FragranceProposal;
}

interface ChangeLocation {
  file: ProposalFile;
  index: number;
}

function append<K, V>(groups: Map<K, V[]>, key: K, value: V): void {
  const group = groups.get(key);
  if (group) group.push(value);
  else groups.set(key, [value]);
}

function checkUniqueness(files: ProposalFile[], revision: string, terms: Vocabulary): Set<string> {
  const proposals = new Map<string, ProposalFile[]>();
  const definitions = new Map<string, ChangeLocation[]>();
  for (const file of files) {
    if (!file.proposal) continue;
    append(proposals, file.proposal.proposalId, file);
    if (file.proposal.baseRevision !== revision) {
      file.reasons.push("baseRevision: does not match the expected snapshot digest");
      continue;
    }
    for (const [index, change] of file.proposal.changes.entries()) {
      if ("termId" in change && declaration(change)) append(definitions, change.termId, { file, index });
    }
  }
  for (const [id, entries] of proposals) {
    if (entries.length < 2) continue;
    for (const file of entries) file.reasons.push(`proposalId: duplicate ${id}`);
  }
  const duplicates = new Set<string>();
  for (const [id, entries] of definitions) {
    if (entries.length > 1) duplicates.add(id);
    for (const { file, index } of entries) {
      const field = `changes[${index}].termId`;
      if (terms.has(id)) file.reasons.push(`${field}: ${id} redefines a base term`);
      if (duplicates.has(id)) file.reasons.push(`${field}: duplicate term declaration ${id}`);
    }
  }
  return duplicates;
}

/** Checks a directory against a published base, with dependency order inside each proposal. */
export function checkFragranceProposalDirectory(
  directory: string,
  options: FragranceProposalCheckOptions = {},
): FragranceProposalFileCheck[] {
  const base = resolveFragranceRelease(FRAGRANCE_PROPOSAL_TARGET, options);
  if (!base.ok) throw new Error(`Cannot verify ${FRAGRANCE_PROPOSAL_TARGET}: ${base.detail}`);
  const { terms, revision } = resolveProposalSnapshot(base.release, options.baseRevision, options.baseSnapshot);
  const files: ProposalFile[] = readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.name.endsWith(".proposal.yaml") && !entry.isDirectory())
    .sort((a, b) => a.name < b.name ? -1 : a.name === b.name ? 0 : 1)
    .map((entry) => {
      const file = entry.name;
      if (!entry.isFile()) return { file, reasons: ["must be a regular file (symbolic links are refused)"] };
      const load = loadFragranceProposal(join(directory, file));
      return load.ok ? { file, proposal: load.proposal, reasons: [] } : { file, reasons: [...load.reasons] };
    });

  const duplicates = checkUniqueness(files, revision, terms);
  const ranks = new Map<string, ChangeLocation[]>();
  const rankKey = (set: string, rank: number) => `ordinal rank ${rank} in ${set}`;
  for (const term of terms.values()) {
    if (term.kind === "value" && term.rank !== undefined) ranks.set(rankKey(term.valueSetId, term.rank), []);
  }
  const publishedRanks = new Set(ranks.keys());
  for (const file of files) {
    const { proposal, reasons } = file;
    if (!proposal || proposal.baseRevision !== revision) continue;
    checkProposalConstraints(proposal, (path, reason) => reasons.push(`${path}: ${reason}`));
    const earlier = new Map<string, NonNullable<ReturnType<typeof declaration>>>();
    for (const [index, change] of proposal.changes.entries()) {
      const before = reasons.length;
      checkTermReferences(change, terms, earlier, base.release.profile, (field, reason) => {
        reasons.push(`changes[${index}].${field}: ${reason}`);
      });
      const term = declaration(change);
      if (reasons.length !== before || !term || !("termId" in change) || terms.has(change.termId) || duplicates.has(change.termId)) continue;
      earlier.set(change.termId, term);
      if (term.kind === "value" && term.rank !== undefined) {
        append(ranks, rankKey(term.valueSetId, term.rank), { file, index });
      }
    }
  }
  for (const [rank, members] of ranks) {
    if (members.length < 2 && !publishedRanks.has(rank)) continue;
    for (const { file, index } of members) file.reasons.push(`changes[${index}].rank: duplicate ${rank}`);
  }

  const categories = new Set(files.flatMap(({ proposal }) =>
    proposal?.baseRevision === revision ? proposalBatchCategories(proposal) : [],
  ));
  return files.map(({ file, proposal, reasons }) => {
    const notes = proposal ? proposalCheckNotes(proposal) : [];
    if (proposal?.baseRevision === revision && categories.size > 1) notes.push("mixed operation categories or graphs require separate admission batches");
    return { file, ok: reasons.length === 0, reasons, ...(notes.length && { notes }) };
  });
}

/** Prints deterministic per-file results and returns them to the caller. */
export function printFragranceProposalDirectory(
  directory: string,
  options: FragranceProposalCheckOptions = {},
  write: (line: string) => void = console.log,
): FragranceProposalFileCheck[] {
  const results = checkFragranceProposalDirectory(directory, options);
  for (const { file, ok, reasons, notes } of results) {
    const detail = reasons.length ? `\t${reasons.join("; ")}` : "";
    const scope = notes?.length ? `\tCheck scope: ${notes.join(", ")}` : "";
    write(`${ok ? "PASS" : "FAIL"}\t${file}${detail}${scope}`.replace(/[\r\n]/g, " "));
  }
  write(`${results.filter(({ ok }) => ok).length}/${results.length} passed`);
  return results;
}
