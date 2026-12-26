import type { Command } from "commander";

import { reviewerAttestations, type FragranceSignOptions } from "./proposal-sign-options.js";

type CommandOptions = { head: string; trustedReviewers: string };

export function registerFragranceAdmissionCommands(program: Command, profilesRoot: string): void {
  const sign = program.command("fragrance-proposal-sign")
    .description("Review an admission candidate and write signed approvals with all three reviewer attestations")
    .argument("<proposals...>", "proposal YAML files in dependency order")
    .requiredOption("--head <path>", "current proposal head at heads/<scope>/<purpose>/head.json")
    .requiredOption("--reviewer-id <id>", "reviewer ID bound to the signature")
    .requiredOption("--key <path>", "Ed25519 PKCS8 PEM private key outside the repository")
    .requiredOption("--out <path>", "new JSON file for signed approvals")
    .option("--trusted-reviewers <path>", "reviewer trust list (defaults to the signing reviewer alone)")
    .option("--expect-candidate <digest>", "candidate digest from the reviewed dry run (required to sign)");
  for (const [, flag, meaning] of reviewerAttestations) sign.option(flag, meaning);
  sign.action(async (proposalPaths: string[], options: FragranceSignOptions) => {
    try {
      const { signFragranceBatch } = await import("./proposal-sign.js");
      if (!signFragranceBatch(options, proposalPaths, profilesRoot, (summary) => console.log(summary))) process.exitCode = 1;
    } catch (error) {
      console.error(`Refusal: ${error instanceof Error ? error.message : String(error)}`);
      process.exitCode = 1;
    }
  });

  function batchCommand(name: string, description: string) {
    return program.command(name).description(description)
      .argument("<proposals...>", "proposal YAML files in dependency order")
      .requiredOption("--head <path>", "current proposal head at heads/<scope>/<purpose>/head.json")
      .requiredOption("--trusted-reviewers <path>", "JSON mapping of reviewer IDs to base64 Ed25519 SPKI public keys");
  }

  batchCommand("fragrance-proposal-candidate", "Build a deterministic fragrance admission candidate without writing the head")
    .action(async (proposalPaths: string[], options: CommandOptions) => {
      try {
        const { dryRunFragranceBatch } = await import("./proposal-admission.js");
        const result = dryRunFragranceBatch({ headPath: options.head, trustPath: options.trustedReviewers, proposalPaths, profilesRoot });
        console.log(JSON.stringify(result, null, 2));
      } catch (error) {
        console.error(error instanceof Error ? error.message : String(error));
        process.exitCode = 1;
      }
    });

  batchCommand("fragrance-proposal-admit", "Verify signed approvals and atomically admit a fragrance proposal batch")
    .requiredOption("--decisions <path>", "JSON array of signed approvals")
    .action(async (proposalPaths: string[], options: CommandOptions & { decisions: string }) => {
      try {
        const { admitFragranceBatch } = await import("./proposal-admission.js");
        const result = await admitFragranceBatch({
          headPath: options.head, trustPath: options.trustedReviewers, decisionsPath: options.decisions, proposalPaths, profilesRoot,
        });
        console.log(JSON.stringify(result, null, 2));
      } catch (error) {
        console.error(error instanceof Error ? error.message : String(error));
        process.exitCode = 1;
      }
    });
}
