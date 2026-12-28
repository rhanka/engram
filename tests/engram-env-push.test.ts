import { describe, expect, it } from "vitest";

import { pushEngramEnv } from "../src/env.js";

describe("pushEngramEnv", () => {
  it("overrides and restores one non-secret key", () => {
    const env: NodeJS.ProcessEnv = {};
    const restore = pushEngramEnv("ENGRAM_WHISPER_MODEL", "tiny", env);
    expect(env).toEqual({ ENGRAM_WHISPER_MODEL: "tiny" });
    restore();
    expect(env).toEqual({});
  });

  it("refuses secret-carrying keys instead of duplicating them", () => {
    const env: NodeJS.ProcessEnv = {};
    expect(() => pushEngramEnv("ENGRAM_POSTGRES_URL", "postgres://x", env)).toThrow(/refuses secret-carrying keys/);
    expect(() => pushEngramEnv("ENGRAM_NEO4J_PASSWORD", "s3cret", env)).toThrow(/refuses secret-carrying keys/);
    expect(env).toEqual({});
  });
});
