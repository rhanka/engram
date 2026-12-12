import { mkdirSync, mkdtempSync, renameSync, rmSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

export class StagingError extends Error {
  constructor(
    readonly code: string,
    detail: string,
  ) {
    super(`${detail} [${code}]`);
    this.name = "StagingError";
  }
}

const isThenable = (v: unknown): boolean =>
  (typeof v === "object" && v !== null || typeof v === "function") &&
  typeof (v as { then?: unknown }).then === "function";

export function stageSealedRelease(finalDir: string, build: (stagingDir: string) => unknown): void {
  const target = resolve(finalDir);
  mkdirSync(dirname(target), { recursive: true });
  const staging = mkdtempSync(join(dirname(target), `.${basename(target)}.staging-`));
  try {
    const out = build(staging) as unknown;
    if (isThenable(out)) {
      Promise.resolve(out).catch(() => undefined);
      throw new StagingError(
        "corpus-release-staging-async",
        "staging callback must be synchronous; asynchronous callbacks are refused before publication",
      );
    }
    renameSync(staging, target);
  } catch (error) {
    rmSync(staging, { recursive: true, force: true });
    throw error;
  }
}
