import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { refuse, sha, type Language } from "./pilot-plan.js";

// GraphLM ruling 5: the plan's pin wins. Engram extracts with the grammars of the plan's `profile.grammars` digest
// under the lock of `profile.grammarLockSha256`, and refuses rather than substituting the producer's own grammar.
export type GrammarSource = "producer-manifest" | "supplied-file";
export interface ResolvedGrammar { bytes: Buffer; digest: string; source: GrammarSource; }
export interface GrammarArgs {
  root: string; languages: readonly Language[]; grammars: Readonly<Record<string, string>>; lockSha256: string;
  grammarLockFile?: string; grammarFiles?: readonly string[];
}
interface ProducerPin { sha256: string; sourcePath: string; }
const bare = (digest: string) => digest.slice(digest.lastIndexOf(":") + 1);
const read = (path: string, language: string, what: string): Buffer => {
  try { return readFileSync(resolve(path)); } catch { return refuse("grammar", language, `${what} ${path} cannot be read`); }
};
/** `--grammar <language>=<absolute path>`, repeatable: the bytes that must hash to the plan's pin. */
export function readGrammarFiles(specs: readonly string[]): Map<Language, string> {
  const files = new Map<Language, string>();
  for (const spec of specs) {
    const match = /^(rust|typescript)=(.+)$/.exec(spec);
    if (!match) refuse("grammar", spec, "--grammar expects <language>=<path> for rust or typescript");
    const language = match[1] as Language;
    if (files.has(language)) refuse("grammar", language, "the grammar of this language is supplied twice");
    files.set(language, resolve(match[2]!));
  }
  return files;
}
/** `grammarLockSha256` is the digest of the lock's exact bytes (GraphLM tools/src/corpus.ts:562), never reserialized. */
function checkLock(args: GrammarArgs): void {
  if (!args.grammarLockFile) refuse("grammar", "grammars.lock.json", `--grammar-lock is required to bind ${args.lockSha256}`);
  const bytes = read(args.grammarLockFile, "grammars.lock.json", "the grammar lock"), actual = sha(bytes);
  if (actual !== args.lockSha256) refuse("grammar", "grammars.lock.json", `the lock bytes hash to ${actual}, the plan pins ${args.lockSha256}`);
  let lock: unknown;
  try { lock = JSON.parse(bytes.toString("utf8")); } catch { refuse("grammar", "grammars.lock.json", "the locked grammar list is not JSON"); }
  const listed = (lock as { grammars?: unknown } | null)?.grammars;
  if (typeof listed !== "object" || listed === null || Array.isArray(listed)) refuse("grammar", "grammars.lock.json", "the locked grammar list is missing");
  for (const [language, digest] of Object.entries(args.grammars)) {
    const have = (listed as Record<string, unknown>)[language];
    if (typeof have !== "string" || bare(have) !== bare(digest))
      refuse("grammar", language, `the grammar lock lists ${typeof have === "string" ? have : "nothing"}, the plan pins ${digest}`);
  }
}
/** Sources, in order: the producer's manifest grammar when its digest is the plan pin, then a supplied file whose bytes
 *  are the plan pin. No other bytes are used, and a refusal names the language and both digests. */
export function resolvePilotGrammars(args: GrammarArgs): Map<Language, ResolvedGrammar> {
  checkLock(args);
  const supplied = new Map<Language, Buffer>();
  for (const [language, path] of readGrammarFiles(args.grammarFiles ?? [])) {
    const pin = args.grammars[language] ?? refuse("grammar", language, "the plan pins no grammar for this language");
    const bytes = read(path, language, "the supplied grammar"), actual = sha(bytes);
    if (actual !== pin) refuse("grammar", language, `the plan pins ${pin}, the supplied grammar hashes to ${actual}`);
    supplied.set(language, bytes);
  }
  const manifest = JSON.parse(readFileSync(join(args.root, "engram-live/grammar-manifest.json"), "utf8")) as { languages: Partial<Record<Language, ProducerPin>> };
  const resolved = new Map<Language, ResolvedGrammar>();
  for (const language of [...args.languages].sort()) {
    const digest = args.grammars[language] ?? refuse("grammar", language, "the plan pins no grammar for this language");
    const producer = manifest.languages[language], produced = producer ? `sha256:${producer.sha256}` : "absent";
    if (producer && bare(produced) === bare(digest)) {
      const bytes = read(join(args.root, producer.sourcePath), language, "the producer grammar");
      if (sha(bytes) !== digest) refuse("grammar", language, `the producer grammar hashes to ${sha(bytes)}, the plan pins ${digest}`);
      resolved.set(language, { bytes, digest, source: "producer-manifest" });
      continue;
    }
    if (!supplied.has(language))
      refuse("grammar", language, `the plan pins ${digest}, the producer manifest has ${produced}; supply --grammar ${language}=<path>`);
    resolved.set(language, { bytes: supplied.get(language)!, digest, source: "supplied-file" });
  }
  return resolved;
}
