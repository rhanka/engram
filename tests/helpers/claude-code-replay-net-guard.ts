import http from "node:http";
import https from "node:https";
import net from "node:net";
import type { ReplaySpyOn } from "./claude-code-replay-types.js";

export interface ReplayOutboundGuard {
  readonly attempts: () => number;
  readonly restore: () => void;
}

function resolveVitestSpyOn(): ReplaySpyOn | undefined {
  const vitestGlobal = (globalThis as { readonly vi?: { spyOn?: ReplaySpyOn } }).vi;
  if (vitestGlobal && typeof vitestGlobal.spyOn === "function") {
    return (target, method) => vitestGlobal.spyOn!(target, method);
  }
  return undefined;
}

function patchMethod<T extends object, K extends keyof T>(
  target: T,
  method: K,
  replacement: (...args: unknown[]) => unknown,
  spyOn: ReplaySpyOn | undefined,
): () => void {
  if (spyOn !== undefined) {
    const spy = spyOn(target, method);
    spy.mockImplementation(replacement);
    return () => spy.mockRestore();
  }
  const hadOwn = Object.prototype.hasOwnProperty.call(target, method);
  const previous = Object.getOwnPropertyDescriptor(target, method);
  Object.defineProperty(target, method, {
    value: replacement,
    writable: true,
    enumerable: previous?.enumerable ?? true,
    configurable: true,
  });
  return () => {
    if (hadOwn && previous) {
      Object.defineProperty(target, method, previous);
    } else {
      Reflect.deleteProperty(target, method);
    }
  };
}

export function installReplayOutboundGuard(spyOn?: ReplaySpyOn): ReplayOutboundGuard {
  const resolvedSpyOn = spyOn ?? resolveVitestSpyOn();
  const restorers: Array<() => void> = [];
  let observedAttempts = 0;
  let restored = false;

  const restore = (): void => {
    if (restored) return;
    restored = true;
    for (let i = restorers.length - 1; i >= 0; i -= 1) {
      restorers[i]!();
    }
  };

  const blockAsync = (label: string) => async (): Promise<never> => {
    observedAttempts += 1;
    throw new Error(`Replay must never invoke ${label}`);
  };
  const blockSync = (label: string) => (): never => {
    observedAttempts += 1;
    throw new Error(`Replay must never invoke ${label}`);
  };

  try {
    restorers.push(patchMethod(globalThis, "fetch", blockAsync("globalThis.fetch"), resolvedSpyOn));
    restorers.push(patchMethod(http, "request", blockSync("node:http.request"), resolvedSpyOn));
    restorers.push(patchMethod(http, "get", blockSync("node:http.get"), resolvedSpyOn));
    restorers.push(patchMethod(https, "request", blockSync("node:https.request"), resolvedSpyOn));
    restorers.push(patchMethod(https, "get", blockSync("node:https.get"), resolvedSpyOn));
    restorers.push(patchMethod(net, "connect", blockSync("node:net.connect"), resolvedSpyOn));
    restorers.push(
      patchMethod(net, "createConnection", blockSync("node:net.createConnection"), resolvedSpyOn),
    );
  } catch (error) {
    restore();
    throw error;
  }

  return {
    attempts: () => observedAttempts,
    restore,
  };
}
