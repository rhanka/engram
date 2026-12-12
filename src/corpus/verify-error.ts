// Corpus physical verification: the refusal raised by every check (plan/11 P15).
export class VerifyFilesError extends Error {
  constructor(readonly code: string, readonly path: string, detail: string) {
    super(`${path}: ${detail} [${code}]`);
    this.name = "VerifyFilesError";
  }
}
export function fail(code: string, path: string, detail: string): never {
  throw new VerifyFilesError(code, path, detail);
}
