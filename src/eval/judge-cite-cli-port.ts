// EM-J3b/L08b (SPEC s10; conductor ruling 11/12): the shared coded-refusal
// channel of the judge CLI. Judge credentials are held by the model gateway
// (llm-mesh); engram reads none and passes only an owner-scope reference
// through the mesh deps. The former env-credential probe port is deleted:
// direct seats are refused by the mesh port (JUDGE_SEAT_TRANSPORT_UNSUPPORTED).

/** Coded refusal shared by the CLI ports: the error's message and `code` both name the refusal. */
export function failCli(code: string, message: string): never {
  const error = new Error(`eval-judge-cli: ${code}: ${message}`) as Error & { code: string };
  error.code = code;
  throw error;
}

/** Marker a timed-out judge mesh call rejects with (mapped to failed/timeout). */
export const JUDGE_TIMEOUT_MARK = new Error("judge mesh call timeout");

/** Race a promise against a wall-clock timeout (NOTE-D-L08 s1: 600 s for mesh calls). */
export async function withJudgeTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(JUDGE_TIMEOUT_MARK);
    }, timeoutMs);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}
