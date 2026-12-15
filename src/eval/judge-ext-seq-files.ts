import { closeSync, existsSync, openSync, readFileSync, realpathSync, truncateSync, writeSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { canonicalBytes, digestOfPreimage } from "../ontology-guardian/canonical.js";
import { failCli } from "./judge-cite-cli-port.js";
import { readExtInput } from "./judge-ext-input.js";
import { REASON_ROWS_BY_KIND } from "./judge-ext-reasons.js";
import { parseExtModelVerdict } from "./judge-ext-record.js";
import { parseUniqueJson } from "./judge-ext-seq-json.js";
import { lockExtRun } from "./judge-ext-seq-lock.js";
import { attemptFailures, invalidAnswers, needsTiebreak, summarizeExtAttempts, type ExtAttempt } from "./judge-ext-seq-result.js";
import type { ExtJudgeType, ExtUnitKind } from "./judge-ext-types.js";
import { makerOfSeat } from "./maker-map.js";
import { PRODUCTION_SEAT_REGISTRY, validateCatalogTrio } from "./seat-registry.js";

const label = z.string().min(1).refine((value) => value === value.trim());
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const judgeTypes = ["J-ABSENCE", "J-EQUIV", "J-CLASS"] as const satisfies readonly ExtJudgeType[];
const promptPin = z.strictObject({ promptId: label, promptDigest: digest });
const seat = z.strictObject({
  provider: z.literal("mesh"), seatId: label, vendor: z.string().regex(/^[a-z][a-z0-9-]*$/),
  identity: z.strictObject({ model: label, modelVersion: label, promptId: label, promptDigest: digest }),
});
const catalogSchema = z.strictObject({
  schema: z.literal("engram.eval.judge-catalog/v1"),
  entries: z.array(z.strictObject({
    id: label, primaryA: seat, primaryB: seat, tieBreaker: seat, absenceTokens: z.record(label, label),
    promptPins: z.strictObject({
      "event-pair": promptPin.optional(), "field-value": promptPin.optional(), class: promptPin.optional(),
    }).optional(),
  })).refine((entries) => new Set(entries.map((entry) => entry.id)).size === entries.length),
});
function decode(text: string, code: string): unknown {
  try { return JSON.parse(text); }
  catch { return failCli(code, "invalid JSON"); }
}
function refuseInputAlias(out: string, inputPaths: ReadonlySet<string>): void {
  let resolvedOut: string;
  try {
    resolvedOut = realpathSync.native(out);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") { return; }
    throw error;
  }
  for (const path of inputPaths) {
    if (resolvedOut === realpathSync.native(path)) {
      failCli("EXT_RUN_OUTPUT_ALIASES_INPUT", "output resolves to an input file");
    }
  }
}
export function loadExtRun(input: string, catalog: string, id: string, out: string) {
  const parsed = catalogSchema.safeParse(decode(readFileSync(catalog, "utf8"), "INVALID_JUDGE_CATALOG"));
  if (!parsed.success) { failCli("INVALID_JUDGE_CATALOG", "expected a versioned catalog with unique entry IDs"); }
  const entry = parsed.data.entries.find((candidate) => candidate.id === id);
  if (entry === undefined) { failCli("JUDGE_CATALOG_ENTRY_NOT_FOUND", "entry ID is absent from the catalog"); }
  const primaryMaker = makerOfSeat(entry.primaryA);
  if (primaryMaker && primaryMaker.maker === makerOfSeat(entry.primaryB)?.maker) {
    failCli("CATALOG_PRIMARIES_SAME_VENDOR", "primary judges must come from distinct makers");
  }
  const trio = validateCatalogTrio(PRODUCTION_SEAT_REGISTRY, entry);
  if (!trio.ok) { failCli("INVALID_JUDGE_CATALOG", trio.reason ?? "invalid pinned seats"); }
  const unitsPath = join(input, "units.jsonl");
  const manifestPath = join(input, "manifest.json");
  const sourcePath = (sha: string) => join(input, "sources", `${sha}.txt`);
  const [units, manifest] = [readFileSync(unitsPath, "utf8"), readFileSync(manifestPath, "utf8")];
  const bundle = readExtInput(units, manifest, {
    absenceTokens: new Set(Object.keys(entry.absenceTokens)),
    resolveSource: (sha) => readFileSync(sourcePath(sha), "utf8"),
  });
  if (!bundle.ok) { failCli(bundle.refusals[0]?.code ?? "INVALID_EXT_INPUT_SCHEMA", "input bundle was refused"); }
  refuseInputAlias(out, new Set([catalog, unitsPath, manifestPath, ...bundle.units.map((unit) => sourcePath(unit.sourceSha256))]));
  return { bundle, entry, inputDigest: digestOfPreimage({ units, manifest, entry }) };
}
const triples = Object.values(REASON_ROWS_BY_KIND).flat();
const category = z.enum(triples.map((triple) => triple.actionCategory));
const verdictReason = z.enum(triples.map((triple) => triple.reasonCode));
const attemptFailure = z.enum(attemptFailures);
const vote = z.strictObject({
  seat: label, model: label, acceptable: z.boolean(), actionCategory: category, reasonCode: verdictReason,
});
const rowSchema = z.strictObject({
  unitId: digest, judgeType: z.enum(judgeTypes), status: z.enum(["resolved", "unresolved", "excluded", "invalid-answer"]),
  verdict: z.boolean().nullable(), actionCategory: category.nullable(),
  reasonCode: z.union([verdictReason, attemptFailure, z.literal("diagnosticOnly")]).nullable(), votes: z.array(vote).max(2),
  tiebreak: vote.nullable(), catalogEntry: label, inputDigest: digest,
});
export type ExtRunRow = z.infer<typeof rowSchema>;
type Entry = ReturnType<typeof loadExtRun>["entry"];
interface LedgerBinding {
  inputDigest: string;
  entry: Entry;
  judgeType: ExtJudgeType;
  kinds: ReadonlyMap<string, ExtUnitKind>;
  excluded: ReadonlySet<string>;
}

function validOutcome(row: ExtRunRow, kind: ExtUnitKind, excluded: boolean, entry: Entry): boolean {
  if (excluded) {
    return row.status === "excluded" && row.verdict === null && row.actionCategory === null
      && row.reasonCode === "diagnosticOnly" && row.votes.length === 0 && row.tiebreak === null;
  }
  const matches = (vote: ExtRunRow["votes"][number], seat: Entry["primaryA"]) => {
    const { seat: seatId, model, ...triple } = vote;
    return seatId === seat.seatId && model === seat.identity.model && parseExtModelVerdict(kind, triple) !== undefined;
  };
  const a: ExtAttempt = {}, b: ExtAttempt = {};
  for (const vote of row.votes) {
    if (!a.vote && !b.vote && matches(vote, entry.primaryA)) {
      a.vote = vote;
    } else if (!b.vote && matches(vote, entry.primaryB)) {
      b.vote = vote;
    } else {
      return false;
    }
  }
  const t: ExtAttempt | undefined = needsTiebreak(a.vote, b.vote) ? {} : undefined;
  if (row.tiebreak) {
    if (!t || !matches(row.tiebreak, entry.tieBreaker)) { return false; }
    t.vote = row.tiebreak;
  }
  const attempts = [a, b, t];
  const failure = attemptFailure.safeParse(row.reasonCode).data;
  if (failure) {
    // The ledger records one failure. It must be attributable to an attempted seat with no vote.
    const missing = attempts.find((attempt, index) =>
      attempt && !attempt.vote && (!failure.startsWith("INVALID_ANSWER_") || failure === invalidAnswers[index]));
    if (!missing) { return false; }
    missing.reason = failure;
  } else if (attempts.some((attempt) => attempt && !attempt.vote)) {
    return false;
  }
  const expected = summarizeExtAttempts(a, b, t);
  return row.status === expected.status && row.verdict === expected.verdict
    && row.actionCategory === expected.actionCategory && row.reasonCode === expected.reasonCode;
}

function readLedger(out: string, binding: LedgerBinding): ReadonlySet<string> {
  if (!existsSync(out)) { return new Set(); }
  const bytes = readFileSync(out);
  const completedSize = bytes.lastIndexOf(0x0a) + 1;
  if (completedSize === 0) { failCli("INVALID_EXT_RESUME", "existing output has no complete ledger row"); }
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  const done = new Set<string>();
  let start = 0;
  for (let line = 1; start < completedSize; line += 1) {
    const end = bytes.indexOf(0x0a, start);
    let row: ExtRunRow | undefined;
    try {
      row = rowSchema.safeParse(parseUniqueJson(decoder.decode(bytes.subarray(start, end)))).data;
    } catch {
      // Report the row number without echoing any persisted contents.
    }
    const kind = row && binding.kinds.get(row.unitId);
    if (!row || !kind || row.inputDigest !== binding.inputDigest || row.catalogEntry !== binding.entry.id
      || row.judgeType !== binding.judgeType || done.has(row.unitId)
      || !validOutcome(row, kind, binding.excluded.has(row.unitId), binding.entry)) {
      failCli("INVALID_EXT_RESUME", `existing output has an invalid row ${line}`);
    }
    done.add(row.unitId);
    start = end + 1;
  }
  if (completedSize < bytes.length) { truncateSync(out, completedSize); }
  return done;
}

export async function updateExtLedger(out: string, binding: LedgerBinding,
  run: (append: (row: ExtRunRow) => void, done: ReadonlySet<string>) => Promise<void>): Promise<void> {
  const unlock = lockExtRun(out);
  let fd: number | undefined;
  try {
    const done = readLedger(out, binding);
    await run((row) => {
      const line = Buffer.from(canonicalBytes(row) + "\n");
      fd ??= openSync(out, "a", 0o600);
      if (writeSync(fd, line) !== line.length) { failCli("EXT_RUN_SHORT_WRITE", "output row write was incomplete"); }
    }, done);
    fd ??= openSync(out, "a", 0o600);
  } finally {
    try {
      if (fd !== undefined) { closeSync(fd); }
    } finally {
      unlock();
    }
  }
}
