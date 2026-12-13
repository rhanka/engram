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
interface ProducerManifest { languages?: Partial<Record<Language, ProducerPin>>; }
/** `graphlm_grammars_v1` lists every grammar as the bare lowercase hex of the plan's `sha256:` digest. */
const LOCK_SCHEMA = "graphlm_grammars_v1", LOCK_DIGEST = /^[0-9a-f]{64}$/;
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
  let parsed: unknown;
  try { parsed = JSON.parse(bytes.toString("utf8")); } catch { refuse("grammar", "grammars.lock.json", "the locked grammar list is not JSON"); }
  const { schema, grammars: listed } = (parsed ?? {}) as { schema?: unknown; grammars?: unknown };
  if (schema !== LOCK_SCHEMA) refuse("grammar", "grammars.lock.json", `the lock schema is ${JSON.stringify(schema)}, not ${LOCK_SCHEMA}`);
  if (typeof listed !== "object" || listed === null || Array.isArray(listed)) refuse("grammar", "grammars.lock.json", "the locked grammar list is missing");
  for (const [language, digest] of Object.entries(args.grammars)) {
    const have = (listed as Record<string, unknown>)[language], pinned = `sha256:${typeof have === "string" ? have : ""}`;
    if (!LOCK_DIGEST.test(typeof have === "string" ? have : "") || pinned !== digest)
      refuse("grammar", language, `the grammar lock lists ${typeof have === "string" ? have : "nothing"}, the plan pins ${digest}`);
  }
}
/** An absent, unreadable or unparsable producer manifest leaves the producer candidate unavailable — never a throw. */
function producerManifest(root: string): ProducerManifest | undefined {
  try {
    const doc = JSON.parse(readFileSync(join(root, "engram-live/grammar-manifest.json"), "utf8")) as unknown;
    return typeof doc === "object" && doc !== null ? doc as ProducerManifest : undefined;
  } catch { return undefined; }
}
const producerPin = (manifest: ProducerManifest | undefined, language: Language): ProducerPin | undefined => {
  const pin = manifest?.languages?.[language];
  return typeof pin?.sha256 === "string" && typeof pin?.sourcePath === "string" ? pin : undefined;
};
/** Sources, in order: the producer's manifest grammar when its digest is the plan pin, then a supplied file whose bytes
 *  are the plan pin — read only when the producer misses. No other bytes are used, and a refusal names the language, the
 *  plan digest and the producer or supplied digest (or an unavailable producer). */
export function resolvePilotGrammars(args: GrammarArgs): Map<Language, ResolvedGrammar> {
  checkLock(args);
  const supplied = readGrammarFiles(args.grammarFiles ?? []);
  const manifest = producerManifest(args.root), resolved = new Map<Language, ResolvedGrammar>();
  for (const language of [...args.languages].sort()) {
    const digest = args.grammars[language] ?? refuse("grammar", language, "the plan pins no grammar for this language");
    const producer = producerPin(manifest, language), produced = producer ? `sha256:${producer.sha256}` : undefined;
    if (producer && produced === digest) {
      const bytes = read(join(args.root, producer.sourcePath), language, "the producer grammar"), actual = sha(bytes);
      if (actual !== digest) refuse("grammar", language, `the producer grammar hashes to ${actual}, the plan pins ${digest}`);
      resolved.set(language, { bytes, digest, source: "producer-manifest" });
      continue;
    }
    const path = supplied.get(language);
    if (path) {
      const bytes = read(path, language, "the supplied grammar"), actual = sha(bytes);
      if (actual !== digest) refuse("grammar", language, `the plan pins ${digest}, the supplied grammar hashes to ${actual}`);
      resolved.set(language, { bytes, digest, source: "supplied-file" });
      continue;
    }
    refuse("grammar", language, `the plan pins ${digest}, the producer manifest has ${produced ?? "unavailable"}; supply --grammar ${language}=<path>`);
  }
  return resolved;
}
