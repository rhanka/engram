// Local-only CLI entrypoint for reference-standard@1 registrations (lot R8).
import { REFSTD_PROFILE_ID, makeRefstdDiagnostic } from "./codes.js";
import {
  DEFAULT_GAP_FILE,
  DEFAULT_ORG_FILE,
  DEFAULT_RECEIPT_FILE,
  bindRegistration,
  checkRegistration,
  gapRegistration,
  type RefstdBindCliOptions,
  type RefstdCheckCliOptions,
  type RefstdCliResult,
  type RefstdGapCliOptions,
} from "./cli-ops.js";
import {
  REGISTRATION_FILENAME,
  isNetworkUri,
  loadAndVerifyRegistration,
  resolveInsideRegistration,
  sha256HexBytes,
  writeInsideRegistration,
  type RegistrationFileEntry,
  type RegistrationLoadResult,
  type RegistrationManifest,
} from "./registration.js";

export {
  DEFAULT_GAP_FILE,
  DEFAULT_ORG_FILE,
  DEFAULT_RECEIPT_FILE,
  REGISTRATION_FILENAME,
  bindRegistration,
  checkRegistration,
  gapRegistration,
  isNetworkUri,
  loadAndVerifyRegistration,
  resolveInsideRegistration,
  sha256HexBytes,
  writeInsideRegistration,
};
export type {
  RefstdBindCliOptions,
  RefstdCheckCliOptions,
  RefstdCliResult,
  RefstdGapCliOptions,
  RegistrationFileEntry,
  RegistrationLoadResult,
  RegistrationManifest,
};

const cliErr = (message: string, command: "bind" | "check" | "gap" | "cli" = "cli"): RefstdCliResult => ({
  ok: false,
  command,
  exitCode: 1,
  diagnostics: [makeRefstdDiagnostic("refstd-input-invalid", REFSTD_PROFILE_ID, message)],
});

const splitCsvIds = (raw: string): string[] => raw.split(",").map((s) => s.trim()).filter((s) => s.length > 0);

/** Execute `refstd` CLI arguments offline against a local registration directory; never throws. */
export function runRefstdCli(argv: readonly string[]): RefstdCliResult {
  try {
    if (!Array.isArray(argv) || argv.length === 0 || !argv.every((a) => typeof a === "string")) {
      return cliErr("Expected CLI arguments: <bind|check|gap> --dir <registrationDir> [options].");
    }
    const cmd = argv[0];
    if (cmd !== "bind" && cmd !== "check" && cmd !== "gap") {
      return cliErr(`Unknown refstd subcommand "${String(cmd)}". Expected bind, check, or gap.`);
    }
    let dir: string | undefined;
    let outPath: string | undefined;
    let orgPath: string | undefined;
    let receiptPath: string | undefined;
    let profilePath: string | undefined;
    let reviewedAbsent: string[] | undefined;
    let sliceNodeIds: string[] | undefined;
    let write = true;

    const takeValue = (flag: string, idx: number): string | null => {
      const val = argv[idx];
      return typeof val === "string" && val.length > 0 ? val : null;
    };

    for (let i = 1; i < argv.length; i++) {
      const arg = argv[i]!;
      if (arg === "--no-write") { write = false; continue; }
      if (arg === "--dir" || arg === "--out" || arg === "--org" || arg === "--receipt" || arg === "--profile" || arg === "--reviewed-absent" || arg === "--slice") {
        const val = takeValue(arg, ++i);
        if (val === null) return cliErr(`Flag "${arg}" requires a value.`, cmd);
        if (arg === "--dir") dir = val;
        else if (arg === "--out") outPath = val;
        else if (arg === "--org") orgPath = val;
        else if (arg === "--receipt") receiptPath = val;
        else if (arg === "--profile") profilePath = val;
        else if (arg === "--reviewed-absent") reviewedAbsent = splitCsvIds(val);
        else if (arg === "--slice") sliceNodeIds = splitCsvIds(val);
        continue;
      }
      if (!arg.startsWith("-") && dir === undefined) { dir = arg; continue; }
      return cliErr(`Unknown or duplicate CLI argument "${arg}".`, cmd);
    }

    if (dir === undefined) return cliErr("Missing --dir <registrationDir>.", cmd);
    if (cmd === "bind") return bindRegistration({ registrationDir: dir, profilePath });
    if (cmd === "check") return checkRegistration({ registrationDir: dir, profilePath, outPath, write, sliceNodeIds });
    return gapRegistration({
      registrationDir: dir, profilePath, orgPath, receiptPath, outPath, write,
      reviewedAbsentRefIds: reviewedAbsent,
    });
  } catch (err) {
    return cliErr(err instanceof Error ? err.message : "CLI execution failed.");
  }
}
