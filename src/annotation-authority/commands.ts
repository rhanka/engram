import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import type { Command } from "commander";
import { openRepositoryAnnotationAuthority } from "./repository.js";
import { exportAuthorityFact } from "./export.js";
import { identityPatches } from "./identity-patch.js";
import { loadOntologyPatchContext } from "../ontology-patch-context.js";
import type { Question } from "./questions.js";
import { REJECT_REASONS } from "../annotation-trust/types.js";
import type { FileDecision } from "./work-list.js";

function revisionNumber(value: string, minimum = 0): number {
  const result = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(result) || result < minimum) {
    throw new Error("Supply a valid integer revision");
  }
  return result;
}

function verdict(opts: { confirm?: string; correct?: string; reject?: string; reason?: string }): FileDecision["verdict"] {
  const actions = [opts.confirm, opts.correct, opts.reject].filter(value => value !== undefined);
  if (actions.length > 1) throw new Error("Choose one judgement of the displayed proposal");
  if (opts.reject !== undefined) {
    const reason = REJECT_REASONS.find(value => value === opts.reason);
    if (!reason) throw new Error(`Choose a rejection reason from ${REJECT_REASONS.join(", ")}`);
    return { kind: "reject", judged: revisionNumber(opts.reject, 1), reason };
  }
  if (opts.confirm !== undefined) return { kind: "confirm", judged: revisionNumber(opts.confirm, 1) };
  if (opts.correct !== undefined) return { kind: "correct", judged: revisionNumber(opts.correct, 1) };
  return undefined;
}

export function registerAnnotationAuthorityCommands(program: Command): void {
  const authority = program.command("annotation-authority").description("Read and decide annotation authority questions");
  const project = (command: Command) => command.option("--root <path>", "Repository root", ".")
    .option("--state-dir <path>", "Directory containing the captured claim documents");
  const repository = (options: { root: string; stateDir?: string }) =>
    openRepositoryAnnotationAuthority(options.root, { stateDir: options.stateDir });
  const print = (value: unknown) => console.log(JSON.stringify(value, null, 2));

  project(authority.command("sync").description("Record outstanding questions and deciding functions in the repository journal"))
    .option("--date <day>", "ISO day for the work list")
    .action(opts => {
      const repo = repository(opts);
      repo.sync(opts.date);
      print(repo.list(opts.date));
    });
  project(authority.command("list").description("Read the repository journal and its decisions"))
    .option("--date <day>", "ISO day for interpreting current rights")
    .action(opts => print(repository(opts).list(opts.date)));
  project(authority.command("coverage").description("List captured documents and documents missing claim items"))
    .action(opts => print(repository(opts).coverage()));
  project(authority.command("trail <subject-ref> <slot>").description("Read a question's decisions and supporting snapshots"))
    .action((subjectRef, slot, opts) => print(repository(opts).trail(subjectRef, slot)));
  project(authority.command("note <subject-ref> <slot> <text>").description("Leave a note on a question"))
    .requiredOption("--version <digest>", "Version of the displayed question")
    .requiredOption("--revision <number>", "Expected journal revision")
    .requiredOption("--actor <ref>", "Reference for the note author")
    .option("--request-id <uuid>", "Stable ID for an exact retry")
    .action((subjectRef, slot, text, opts) => {
      const repo = repository(opts);
      const selected = repo.list().questions.find(({ question }) =>
        question.stream.subjectRef === subjectRef && question.stream.slot === slot && question.subjectVersion === opts.version)?.question;
      if (!selected) throw new Error("Question not found in the journal");
      print(repo.note({ stream: selected.stream, version: opts.version, text, actor: opts.actor,
        revision: revisionNumber(opts.revision), requestId: opts.requestId ?? randomUUID() }));
    });
  project(authority.command("import-claim-review <json>").description("Import a base annotation entry for a captured claim"))
    .requiredOption("--revision <number>", "Expected journal revision")
    .action((file, opts) => print(repository(opts).importClaimReview(
      JSON.parse(readFileSync(file, "utf8")), revisionNumber(opts.revision),
    )));
  project(authority.command("inspect-identities").description("Inspect registry collisions before loading the corpus"))
    .action(opts => {
      const repo = repository(opts);
      const questions = repo.inspectIdentities();
      repo.publish(questions);
      print(questions);
    });
  project(authority.command("raise-text-conflict <json>").description("Record a question about two cited passages"))
    .action((file, opts) => print(repository(opts).raiseTextConflict(JSON.parse(readFileSync(file, "utf8")))));
  project(authority.command("scope-question <json>").description("Prepare a conflict question for a chosen scope"))
    .action((file, opts) => {
      const { fact, values, scope } = JSON.parse(readFileSync(file, "utf8"));
      print(repository(opts).scopeQuestion(fact, values, scope));
    });
  project(authority.command("fact <subject> <kind>").description("Read a fact, its positions and conflicting citations"))
    .option("--date <day>", "ISO day for reading the fact")
    .option("--area <id>", "Area for reading the fact")
    .option("--qualifiers <json>", "Qualifier values for reading the fact")
    .option("--json-ld", "Render the fact as JSON-LD")
    .action((subject, kind, opts) => {
      const fact = repository(opts).fact({ subject, kind, date: opts.date, area: opts.area,
        ...(opts.qualifiers ? { qualifiers: JSON.parse(opts.qualifiers) } : {}) });
      print(opts.jsonLd ? exportAuthorityFact(fact) : fact);
    });
  project(authority.command("decide <subject-ref> <slot> <code>").description("Record a human decision with a self-declared function"))
    .requiredOption("--version <digest>", "Version of the displayed question")
    .requiredOption("--revision <number>", "Expected journal revision")
    .requiredOption("--actor <ref>", "Reference for the deciding person")
    .requiredOption("--function <name...>", "Functions held by the deciding person")
    .option("--request-id <uuid>", "Stable ID for an exact retry")
    .option("--profile-state <path>", "Include the proposed ontology patch for this identity decision")
    .option("--confirm <proposal-revision>", "Confirm the displayed answer")
    .option("--correct <proposal-revision>", "Correct the displayed answer with this code")
    .option("--reject <proposal-revision>", "Reject the displayed answer")
    .option("--reason <code>", "Reason for rejecting the displayed answer")
    .action((subjectRef, slot, code, opts) => {
      const repo = repository(opts);
      const selected = repo.list().questions.find(({ question }) =>
        question.stream.subjectRef === subjectRef && question.stream.slot === slot)?.question;
      if (!selected) throw new Error("Question not found in the journal");
      const context = opts.profileState ? loadOntologyPatchContext(opts.profileState) : undefined;
      const action = verdict(opts);
      const decision = repo.decide({
        stream: selected.stream, version: opts.version, code, actor: opts.actor, functions: opts.function,
        revision: revisionNumber(opts.revision), requestId: opts.requestId ?? randomUUID(),
        ...(action ? { verdict: action } : {}),
      });
      print(context ? { decision, ontology_patches: identityPatches(decision, context, repo.journal.read().records) } : decision);
    });
  project(authority.command("decide-distinct <json>").description("Decide a group from an inspect-identities result"))
    .requiredOption("--revision <number>", "Expected journal revision")
    .requiredOption("--actor <ref>", "Reference for the deciding person")
    .requiredOption("--function <name...>", "Functions held by the deciding person")
    .option("--request-id <uuid>", "Stable ID for an exact retry")
    .action((file, opts) => {
      const questions = JSON.parse(readFileSync(file, "utf8")) as Question[];
      print(repository(opts).decideDistinct({
        questions: questions.map(({ stream, subjectVersion }) => ({ stream, version: subjectVersion })),
        actor: opts.actor, functions: opts.function, revision: revisionNumber(opts.revision), requestId: opts.requestId ?? randomUUID(),
      }));
    });
}
