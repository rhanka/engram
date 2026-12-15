import { closeSync, existsSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { canonicalBytes, digestOfPreimage } from "../ontology-guardian/canonical.js";
import { failCli } from "./judge-cite-cli-port.js";
import { readExtInput } from "./judge-ext-input.js";
import { REASON_ROWS_BY_KIND } from "./judge-ext-reasons.js";
import type { ExtJudgeType } from "./judge-ext-types.js";
import { byString } from "./judge-run-closed.js";
import { validateCatalogTrio } from "./seat-registry.js";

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
export function loadExtRun(input: string, catalog: string, id: string) {
  const parsed = catalogSchema.safeParse(decode(readFileSync(catalog, "utf8"), "INVALID_JUDGE_CATALOG"));
  if (!parsed.success) { failCli("INVALID_JUDGE_CATALOG", "expected a versioned catalog with unique entry IDs"); }
  const entry = parsed.data.entries.find((candidate) => candidate.id === id);
  if (entry === undefined) { failCli("JUDGE_CATALOG_ENTRY_NOT_FOUND", "entry ID is absent from the catalog"); }
  if (entry.primaryA.vendor === entry.primaryB.vendor) { failCli("CATALOG_PRIMARIES_SAME_VENDOR", "primary judges must come from distinct vendors"); }
  const seats = [entry.primaryA, entry.primaryB, entry.tieBreaker];
  const registry = seats.map(({ provider, seatId, vendor, identity }) => ({ provider, seatId, maker: vendor, ...identity }));
  const trio = validateCatalogTrio(registry, entry);
  if (!trio.ok) { failCli("INVALID_JUDGE_CATALOG", trio.reason ?? "invalid pinned seats"); }
  const [units, manifest] = [readFileSync(join(input, "units.jsonl"), "utf8"), readFileSync(join(input, "manifest.json"), "utf8")];
  const bundle = readExtInput(units, manifest, {
    absenceTokens: new Set(Object.keys(entry.absenceTokens)),
    resolveSource: (sha) => readFileSync(join(input, "sources", `${sha}.txt`), "utf8"),
  });
  if (!bundle.ok) { failCli(bundle.refusals[0]?.code ?? "INVALID_EXT_INPUT_SCHEMA", "input bundle was refused"); }
  return { bundle, entry, inputDigest: digestOfPreimage({ units, manifest, entry }) };
}
const triples = Object.values(REASON_ROWS_BY_KIND).flat();
const category = z.enum(triples.map((triple) => triple.actionCategory));
const vote = z.strictObject({
  seat: label, model: label, acceptable: z.boolean(), actionCategory: category, reasonCode: z.enum(triples.map((triple) => triple.reasonCode)),
});
const rowSchema = z.strictObject({
  unitId: digest, judgeType: z.enum(judgeTypes), status: z.enum(["resolved", "unresolved", "excluded", "invalid-answer"]),
  verdict: z.boolean().nullable(), actionCategory: category.nullable(), reasonCode: label.nullable(), votes: z.array(vote),
  tiebreak: vote.nullable(), catalogEntry: label, inputDigest: digest,
});
export type ExtRunRow = z.infer<typeof rowSchema>;
export async function updateExtLedger(out: string, inputDigest: string, entry: string, judgeType: ExtJudgeType, ids: ReadonlySet<string>,
  run: (append: (row: ExtRunRow) => void, done: ReadonlySet<string>) => Promise<void>): Promise<void> {
  const stage = out + ".lock";
  closeSync(openSync(stage, "wx", 0o600));
  try {
    const prior = existsSync(out) ? readFileSync(out, "utf8") : "";
    const rows = new Map<string, string>();
    for (const line of prior.split("\n").slice(0, -1)) {
      const row = rowSchema.safeParse(decode(line, "INVALID_EXT_RESUME")).data;
      if (!row || row.inputDigest !== inputDigest || row.catalogEntry !== entry || row.judgeType !== judgeType
        || !ids.has(row.unitId) || rows.has(row.unitId)) {
        failCli("INVALID_EXT_RESUME", "existing rows must be unique and bound to this run");
      }
      rows.set(row.unitId, canonicalBytes(row) + "\n");
    }
    if (prior && !prior.endsWith("\n")) { failCli("INVALID_EXT_RESUME", "existing output requires a final LF"); }
    await run((row) => {
      const line = canonicalBytes(row) + "\n";
      writeFileSync(out, line, { flag: "a", mode: 0o600 });
      rows.set(row.unitId, line);
    }, new Set(rows.keys()));
    writeFileSync(stage, [...rows.keys()].sort(byString).map((id) => rows.get(id)).join(""));
    renameSync(stage, out);
  } catch (error) {
    rmSync(stage, { force: true });
    throw error;
  }
}
