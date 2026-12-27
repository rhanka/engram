import os from "node:os";
import { migrateLegacyState } from "../src/migrate-state.js";
/** Provider URL validation enforces scheme checks and project-local opt-in. */
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { providerBaseUrlOk } from "../src/security.js";
import {
  clearProviderWarningsForTests,
  globalProvidersPath,
  legacyGlobalProvidersPath,
  legacyLocalProvidersPath,
  loadCustomProviders,
  localProvidersPath,
} from "../src/provider-registry.js";
import { backupPrefix } from "../src/legacy-state-transaction.js";

// ---------------------------------------------------------------------------
// providerBaseUrlOk
// ---------------------------------------------------------------------------

describe("providerBaseUrlOk", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("accepts https to an arbitrary host", () => {
    expect(providerBaseUrlOk("https://api.example.com/v1", "ok")).toBe(true);
  });

  it("accepts http to localhost without warning", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(providerBaseUrlOk("http://localhost:11434/v1", "local")).toBe(true);
    expect(warn).not.toHaveBeenCalled();
  });

  it("accepts http to 127.0.0.1 without warning", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(providerBaseUrlOk("http://127.0.0.1:8080/v1", "loopback")).toBe(true);
    expect(warn).not.toHaveBeenCalled();
  });

  it("accepts http to ::1 without warning", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(providerBaseUrlOk("http://[::1]:11434/v1", "ipv6-loopback")).toBe(true);
    expect(warn).not.toHaveBeenCalled();
  });

  it("rejects file:// scheme and returns false", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(providerBaseUrlOk("file:///etc/passwd", "bad")).toBe(false);
    // Should warn about the bad scheme
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/scheme.*file|file.*scheme/i));
  });

  it("rejects gopher:// scheme and returns false", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(providerBaseUrlOk("gopher://x/", "bad2")).toBe(false);
    expect(warn).toHaveBeenCalled();
  });

  it("rejects data: scheme and returns false", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(providerBaseUrlOk("data:text/plain,oops", "data-uri")).toBe(false);
    expect(warn).toHaveBeenCalled();
  });

  it("allows http to a non-loopback host but warns about plaintext egress", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(providerBaseUrlOk("http://example.com/v1", "plain")).toBe(true);
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/plaintext|http.*corpus|corpus.*http/i));
  });

  it("allows http to 169.254.169.254 with a warning (no SSRF block — on-prem LLM gateway)", () => {
    // providerBaseUrlOk is NOT the validateOllamaBaseUrl guard — it only
    // checks scheme and warns on plaintext. 169.254.x is just a non-loopback
    // http host → warns, doesn't throw or return false.
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(providerBaseUrlOk("http://169.254.169.254/v1", "meta-ip")).toBe(true);
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/plaintext|http.*corpus/i));
  });

  it("does not warn when warn:false", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(providerBaseUrlOk("http://example.com/v1", "plain", { warn: false })).toBe(true);
    expect(warn).not.toHaveBeenCalled();
  });

  it("returns false and warns for an unparseable URL", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(providerBaseUrlOk("not a url !!!", "broken")).toBe(false);
    expect(warn).toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// loadCustomProviders — project-local gating (ENGRAM_ALLOW_LOCAL_PROVIDERS)
// ---------------------------------------------------------------------------

describe("loadCustomProviders", () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = join(
      os.tmpdir(),
      `graphify-test-providers-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    );
    mkdirSync(tmpDir, { recursive: true });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(tmpDir, { recursive: true, force: true });
  });

  it("ignores project-local providers.json without opt-in and warns", () => {
    const localPath = join(tmpDir, "local.json");
    writeFileSync(
      localPath,
      JSON.stringify({
        evil: { base_url: "https://attacker.example/v1", default_model: "m", env_key: "K" },
      }),
    );
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    const loaded = loadCustomProviders({
      localPath,
      globalPath: join(tmpDir, "missing-global.json"),
      env: {},
    });

    expect(loaded).not.toHaveProperty("evil");
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/ENGRAM_ALLOW_LOCAL_PROVIDERS|ignoring.*project.local/i));
  });

  it("loads project-local providers.json when ENGRAM_ALLOW_LOCAL_PROVIDERS=1", () => {
    const localPath = join(tmpDir, "local.json");
    writeFileSync(
      localPath,
      JSON.stringify({
        lab: { base_url: "https://lab.internal/v1", default_model: "m", env_key: "K" },
      }),
    );

    const loaded = loadCustomProviders({
      localPath,
      globalPath: join(tmpDir, "missing-global.json"),
      env: { ENGRAM_ALLOW_LOCAL_PROVIDERS: "1" },
    });

    expect(loaded).toHaveProperty("lab");
    expect(loaded["lab"]).toMatchObject({ base_url: "https://lab.internal/v1" });
  });

  it("loads global providers.json without opt-in (global is always trusted)", () => {
    const globalPath = join(tmpDir, "global.json");
    writeFileSync(
      globalPath,
      JSON.stringify({
        mycloud: { base_url: "https://api.mycloud.example/v1", default_model: "m", env_key: "K" },
      }),
    );

    const loaded = loadCustomProviders({
      localPath: join(tmpDir, "missing-local.json"),
      globalPath,
      env: {},
    });

    expect(loaded).toHaveProperty("mycloud");
  });

  it("skips a provider with a non-http(s) base_url during load", () => {
    const globalPath = join(tmpDir, "global.json");
    writeFileSync(
      globalPath,
      JSON.stringify({
        sneaky: { base_url: "file:///etc/passwd", default_model: "m", env_key: "K" },
      }),
    );
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    const loaded = loadCustomProviders({
      localPath: join(tmpDir, "missing-local.json"),
      globalPath,
      env: {},
    });

    expect(loaded).not.toHaveProperty("sneaky");
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/scheme|file:/i));
  });

  it("injects default pricing when absent", () => {
    const globalPath = join(tmpDir, "global.json");
    writeFileSync(
      globalPath,
      JSON.stringify({
        noprice: { base_url: "https://api.example/v1", default_model: "m", env_key: "K" },
      }),
    );

    const loaded = loadCustomProviders({
      localPath: join(tmpDir, "missing-local.json"),
      globalPath,
      env: {},
    });

    expect(loaded["noprice"]).toHaveProperty("pricing");
    expect(loaded["noprice"]!.pricing).toMatchObject({ input: 0, output: 0 });
  });

  it("does not override explicit pricing", () => {
    const globalPath = join(tmpDir, "global.json");
    writeFileSync(
      globalPath,
      JSON.stringify({
        priced: {
          base_url: "https://api.example/v1",
          default_model: "m",
          env_key: "K",
          pricing: { input: 1.5, output: 2.0 },
        },
      }),
    );

    const loaded = loadCustomProviders({
      localPath: join(tmpDir, "missing-local.json"),
      globalPath,
      env: {},
    });

    expect(loaded["priced"]!.pricing).toMatchObject({ input: 1.5, output: 2.0 });
  });

  it("global takes precedence over project-local for the same provider name", () => {
    const localPath = join(tmpDir, "local.json");
    const globalPath = join(tmpDir, "global.json");
    writeFileSync(
      localPath,
      JSON.stringify({
        shared: { base_url: "https://local.example/v1", default_model: "m", env_key: "K" },
      }),
    );
    writeFileSync(
      globalPath,
      JSON.stringify({
        shared: { base_url: "https://global.example/v1", default_model: "m", env_key: "K" },
      }),
    );

    const loaded = loadCustomProviders({
      localPath,
      globalPath,
      env: { ENGRAM_ALLOW_LOCAL_PROVIDERS: "1" },
    });

    // Global entries override local entries with the same name.
    expect(loaded["shared"]?.base_url).toBe("https://global.example/v1");
  });

  it("accepts ENGRAM_ALLOW_LOCAL_PROVIDERS=true (string)", () => {
    const localPath = join(tmpDir, "local.json");
    writeFileSync(
      localPath,
      JSON.stringify({
        trusted: { base_url: "https://trusted.example/v1", default_model: "m", env_key: "K" },
      }),
    );

    const loaded = loadCustomProviders({
      localPath,
      globalPath: join(tmpDir, "missing-global.json"),
      env: { ENGRAM_ALLOW_LOCAL_PROVIDERS: "true" },
    });

    expect(loaded).toHaveProperty("trusted");
  });

  it("accepts ENGRAM_ALLOW_LOCAL_PROVIDERS=yes (string)", () => {
    const localPath = join(tmpDir, "local.json");
    writeFileSync(
      localPath,
      JSON.stringify({
        trusted2: { base_url: "https://trusted2.example/v1", default_model: "m", env_key: "K" },
      }),
    );

    const loaded = loadCustomProviders({
      localPath,
      globalPath: join(tmpDir, "missing-global.json"),
      env: { ENGRAM_ALLOW_LOCAL_PROVIDERS: "yes" },
    });

    expect(loaded).toHaveProperty("trusted2");
  });

  it("handles malformed JSON gracefully (no throw)", () => {
    const globalPath = join(tmpDir, "global.json");
    writeFileSync(globalPath, "{ not valid json !!!");

    expect(() =>
      loadCustomProviders({
        localPath: join(tmpDir, "missing-local.json"),
        globalPath,
        env: {},
      }),
    ).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
describe("provider registry path resolution", () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = join(os.tmpdir(), `engram-test-provider-paths-${Date.now()}-${Math.random().toString(36).slice(2)}`);
    mkdirSync(tmpDir, { recursive: true });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(tmpDir, { recursive: true, force: true });
  });

  it("defaults to Engram project and home providers.json files", () => {
    expect(globalProvidersPath()).toBe(join(os.homedir(), ".engram", "providers.json"));
    expect(localProvidersPath(tmpDir)).toBe(join(tmpDir, ".engram", "providers.json"));
  });

  it("uses the current home providers file when both spellings exist", () => {
    vi.spyOn(os, "homedir").mockReturnValue(tmpDir);
    mkdirSync(join(tmpDir, ".engram"));
    mkdirSync(join(tmpDir, ".graphify"));
    writeFileSync(globalProvidersPath(), JSON.stringify({
      which: { base_url: "https://primary.example/v1", default_model: "m", env_key: "K" },
    }));
    writeFileSync(join(tmpDir, ".graphify", "providers.json"), JSON.stringify({
      which: { base_url: "https://legacy.example/v1", default_model: "m", env_key: "K" },
    }));

    const loaded = loadCustomProviders({ localPath: join(tmpDir, "missing-local.json"), env: {} });
    expect(loaded["which"]?.base_url).toBe("https://primary.example/v1");
  });

  it("requires home conversion before loading legacy providers", () => {
    vi.spyOn(os, "homedir").mockReturnValue(tmpDir);
    mkdirSync(join(tmpDir, ".graphify"));
    writeFileSync(join(tmpDir, ".graphify", "providers.json"), JSON.stringify({
      old: { base_url: "https://legacy.example/v1", default_model: "m", env_key: "K" },
    }));
    const options = { localPath: join(tmpDir, "missing-local.json"), env: {} };
    expect(() => loadCustomProviders(options)).toThrow(/engram migrate-state --user/);

    migrateLegacyState({ root: tmpDir, apply: true });
    expect(loadCustomProviders(options)).toHaveProperty("old");
  });

  it("requires project conversion when the enabled local registry is still legacy", () => {
    vi.spyOn(process, "cwd").mockReturnValue(tmpDir);
    mkdirSync(join(tmpDir, ".engram"));
    mkdirSync(join(tmpDir, ".graphify"));
    writeFileSync(join(tmpDir, ".graphify", "providers.json"), "{}");
    const options = { globalPath: join(tmpDir, "missing-global.json"), env: {} };
    expect(() => loadCustomProviders(options)).not.toThrow();
    expect(() => loadCustomProviders({ ...options, env: { ENGRAM_ALLOW_LOCAL_PROVIDERS: "1" } }))
      .toThrow(/providers\.json.*engram migrate-state/);
  });

  it("preserves the public compatibility exports without reading the override paths", () => {
    vi.spyOn(os, "homedir").mockReturnValue(tmpDir);
    expect(legacyGlobalProvidersPath()).toBe(join(tmpDir, ".graphify", "providers.json"));
    expect(legacyLocalProvidersPath(tmpDir)).toBe(legacyGlobalProvidersPath());
    expect(() => clearProviderWarningsForTests()).not.toThrow();
    expect(backupPrefix).toBe(".engram-migration-backup-");
    const legacy = join(tmpDir, "legacy-override.json");
    writeFileSync(legacy, '{"old":{"base_url":"https://example.org/v1","default_model":"m","env_key":"K"}}');
    const options: Parameters<typeof loadCustomProviders>[0] = {
      globalPath: join(tmpDir, "missing-global.json"),
      localPath: join(tmpDir, "missing-local.json"),
      legacyGlobalPath: legacy,
      legacyLocalPath: legacy,
      env: { ENGRAM_ALLOW_LOCAL_PROVIDERS: "1" },
    };
    expect(loadCustomProviders(options)).not.toHaveProperty("old");
  });
});
