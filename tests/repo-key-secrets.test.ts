/** SPEC_EVOL_UNIQUE_GRAPH_IDS, T18 (secrets): no credential in the repository key. */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Graph from "graphology";
import { afterEach, describe, expect, it, vi } from "vitest";
import { main as cliMain } from "../src/cli.js";
import { inspectGitRemote } from "../src/git-remote.js";
import { resolveEngramPaths } from "../src/paths.js";
import { repoKey, repoKeyCanHoldSecret } from "../src/repo-key.js";
import { dropUnsafeRepoRecords } from "../src/semantic-cleanup.js";
import { main as skillRuntimeMain } from "../src/skill-runtime.js";
import { rebuildCode } from "../src/watch.js";

const SECRET = "FAKE-TOKEN";
const roots: string[] = [];

afterEach(() => {
  vi.restoreAllMocks();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function git(root: string, ...args: string[]): string {
  return execFileSync("git", ["-C", root, "-c", "core.hooksPath=/dev/null", ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

function repository(origin?: string): string {
  const root = mkdtempSync(join(tmpdir(), "engram-key-secrets-"));
  roots.push(root);
  git(root, "init", "-q", "-b", "main");
  git(root, "config", "user.name", "Graph Test");
  git(root, "config", "user.email", "graph@example.test");
  writeFileSync(join(root, ".gitignore"), ".engram/\n");
  writeFileSync(join(root, "mod.ts"), "export function alpha() { return 1; }\nexport function beta() { return 2; }\n");
  git(root, "add", ".");
  git(root, "commit", "-qm", "initial input");
  if (origin) git(root, "remote", "add", "origin", origin);
  return root;
}

describe("remotes that carry a secret", () => {
  const hosts = ["github.com", "git.example.com"];
  const remotes = hosts.flatMap((host) => [
    `https://${SECRET}@${host}/acme/r.git`,
    `https://bot:p@${SECRET}@${host}/acme/r.git`,
    `https://${host}/acme/r.git?token=${SECRET}`,
    `https://${host}/acme/r.git#${SECRET}`,
    `ssh://git:${SECRET}@${host}/acme/r.git`,
    `ssh://git:p@${SECRET}@${host}/acme/r.git`,
    `ssh://git@${host}/acme/r.git?token=${SECRET}`,
    `ssh://git@${host}/acme/r.git#${SECRET}`,
    `bot:${SECRET}@${host}:acme/r.git`,
    `bot:p@${SECRET}@${host}:acme/r.git`,
    `git@${host}:acme/r.git?token=${SECRET}`,
    `git@${host}:acme/r.git#${SECRET}`,
  ].map((remote) => [remote, `${host}/acme/r`] as const));

  it.each(remotes)("keeps the secret of %s out of the key", (remote, identity) => {
    expect(inspectGitRemote(remote).identity).toBe(identity);
  });

  // Without "://", code cannot tell an "@" in the first folder, or after "?"
  // or "#", from an "@" in a password: no part of the text is a safe key.
  it.each([
    `alice@corp.example:${SECRET}@git.example.com/acme/r.git`,
    `alice%40corp.example:${SECRET}%40git.example.com/acme/r.git`,
    `bot:${SECRET}#x@git.example.com:acme/r.git`,
    `bot:${SECRET}?x@git.example.com:acme/r.git`,
    `bot:${SECRET}#x%40git.example.com:acme/r.git`,
    `alice@corp.example:${SECRET}?x@git.example.com:acme/r.git`,
    // With "://", the authority ends at "?" or "#": a password that holds one is cut there.
    `https://${SECRET}#x@github.com/acme/r.git`,
    `https://${SECRET}?x@github.com/acme/r.git`,
    `https://${SECRET}#x%40github.com/acme/r.git`,
    `https://bot:p@${SECRET}#x@github.com/acme/r.git`,
    `https://bot:8080#${SECRET}@github.com/acme/r.git`,
    `https://bot:p#${SECRET}@github.com/acme/r.git`,
    `ssh://${SECRET}#x@github.com/acme/r.git`,
    `my_helper::https://${SECRET}#x@github.com/acme/r.git`,
  ])("takes no part of the unusable remote %s", (remote) => {
    const { remote: parsed, identity } = inspectGitRemote(remote);
    expect(parsed).toBeUndefined();
    expect(identity).toMatch(/^remote\/[a-f0-9]{64}$/);
  });

  it("hashes an unusable remote without its user part, query and fragment", () => {
    const hash = (text: string) => `remote/${createHash("sha256").update(text).digest("hex")}`;
    for (const user of [`${SECRET}#x`, `${SECRET}?x`, `bot:p@${SECRET}#x`, `bot:p#${SECRET}`]) {
      expect(inspectGitRemote(`https://${user}@github.com/acme/r.git`).identity).toBe(hash("https://github.com/acme/r.git"));
    }
    expect(inspectGitRemote(`bot:${SECRET}#x@git.example.com:acme/r.git?token=${SECRET}`).identity)
      .toBe(hash("git.example.com:acme/r.git"));
  });

  it("keeps an @ after ? or # in a URL whose host is complete", () => {
    expect(inspectGitRemote("https://git.example.com/acme/r.git?user=a@b").identity).toBe("git.example.com/acme/r");
    expect(inspectGitRemote("https://git.example.com/acme/r.git#a@b").identity).toBe("git.example.com/acme/r");
  });

  it("cleans the URL after Git has rewritten it (insteadOf)", () => {
    const root = repository("https://git.example.com/acme/r.git");
    git(root, "config", `url.https://bot:${SECRET}@git.example.com/.insteadOf`, "https://git.example.com/");
    expect(git(root, "remote", "get-url", "origin")).toContain(SECRET);
    expect(repoKey(root)).toBe("repo:git.example.com/acme/r");
  });
});

describe("repoKeyCanHoldSecret", () => {
  it.each([
    `repo:x-access-token:${SECRET}@github.com/acme/r`,
    `repo:${SECRET}@git.example.com/acme/r`,
    `repo:git.example.com/acme/r?token=${SECRET}`,
    `repo:git.example.com/acme/r#${SECRET}`,
    `repo:corp.example/${SECRET}@git.example.com/acme/r`,
    `repo:corp.example/${SECRET}%40git.example.com/acme/r`,
    `repo:corp.example/@${SECRET}@git.example.com/acme/r`,
  ])("flags %s", (key) => {
    expect(repoKeyCanHoldSecret(key)).toBe(true);
    expect(repoKeyCanHoldSecret(key, key)).toBe(false);
  });

  it.each([
    "repo:github.com/acme/r",
    "repo:git.example.com:8443/acme/r@mirror",
    "repo:[2001:db8::1]:22/acme/r",
    `repo:remote/${"a".repeat(64)}`,
    "repo:local/odd#name?@0a1b2c3d",
    "repo:git.example.com/@scope/r",
    "repo:git.example.com/%40scope/r",
  ])("keeps %s", (key) => {
    expect(repoKeyCanHoldSecret(key)).toBe(false);
  });
});

describe("old records whose key holds a secret", () => {
  const places = {
    user: `repo:bot:${SECRET}@git.example.com/acme/r`,
    query: `repo:git.example.com/acme/r?token=${SECRET}`,
    fragment: `repo:git.example.com/acme/r#${SECRET}`,
  };
  const clean = "repo:git.example.com/acme/other";
  const sha = "b".repeat(40);

  const records = (repo: string) => [
    { id: `commit:${repo}@${sha}`, label: "old commit", file_type: "concept", source_file: "git", node_type: "Commit", repo },
    { id: `branch:${repo}#main`, label: "old branch", file_type: "concept", source_file: "git", node_type: "Branch", repo },
    { id: `pr:${repo}#7`, label: "old pull request", file_type: "concept", source_file: "gh", node_type: "PullRequest", repo },
  ];

  it.each(Object.entries(places))("removes them from graph.json after one rebuild (%s)", async (_place, unsafe) => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const root = repository("https://git.example.com/acme/r.git");
    expect(await rebuildCode(root)).toBe(true);
    const path = resolveEngramPaths({ root }).graph;
    const graph = JSON.parse(readFileSync(path, "utf8"));
    const code = graph.nodes.filter((node: { file_type: string }) => node.file_type === "code").map((node: { id: string }) => node.id);
    expect(code.length).toBeGreaterThan(1);
    graph.nodes.push(...records(unsafe), ...records(clean));
    graph.graph.provenance.source_id = unsafe;
    graph.links.push({
      source: `commit:${unsafe}@${sha}`, target: `branch:${unsafe}#main`, _src: `commit:${unsafe}@${sha}`, _tgt: `branch:${unsafe}#main`,
      relation: "ON_BRANCH", confidence: "EXTRACTED", source_file: "git",
    });
    const hyperedges = [{ id: "group", label: "group", nodes: [...code.slice(0, 2), `commit:${unsafe}@${sha}`] }];
    graph.hyperedges = hyperedges;
    graph.graph.hyperedges = hyperedges;
    delete graph.topology_signature;
    writeFileSync(path, JSON.stringify(graph));

    expect(await rebuildCode(root)).toBe(true);
    const text = readFileSync(path, "utf8");
    expect(text).not.toContain(SECRET);
    const ids = JSON.parse(text).nodes.map((node: { id: string }) => node.id);
    for (const record of records(clean)) expect(ids).toContain(record.id);
    for (const id of code) expect(ids).toContain(id);
    expect(ids).toContain(`commit:repo:git.example.com/acme/r@${git(root, "rev-parse", "HEAD")}`);
    const messages = warn.mock.calls.flat().join("\n");
    expect(messages).toContain("3 record(s)");
    expect(messages).not.toContain(SECRET);
    expect(readFileSync(resolveEngramPaths({ root }).report, "utf8")).not.toContain(SECRET);
  });

  it.each([
    ["merge-update", ["--extract"], []],
    ["finalize-update", ["--ast"], ["--cost-out"]],
  ] as const)("removes them through %s", async (command, [input], outputs) => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const root = repository("https://git.example.com/acme/r.git");
    const at = (name: string) => join(root, ".engram", name);
    mkdirSync(at("."));
    const node = { id: "mod_alpha", label: "alpha()", file_type: "code", source_file: "mod.ts" };
    writeFileSync(at("old.json"), JSON.stringify({
      directed: false, multigraph: false, links: [], nodes: [node, ...records(places.user), ...records(clean)],
      graph: { provenance: { source_owner: "git", source_id: places.user, observed_at: "2026-11-14T12:00:00.000Z" } },
    }));
    writeFileSync(at("new.json"), JSON.stringify({ nodes: [node], edges: [] }));
    writeFileSync(at("detect.json"), JSON.stringify({ files: { code: ["mod.ts"], document: [], paper: [], image: [], video: [] }, total_files: 1, total_words: 1, skipped_sensitive: [] }));
    await skillRuntimeMain(["node", "skill-runtime", command, "--existing-graph", at("old.json"), input, at("new.json"),
      "--detect", at("detect.json"), "--root", root, "--graph-out", at("graph.json"), "--report-out", at("report.md"),
      "--analysis-out", at("analysis.json"), ...outputs.flatMap((name) => [name, at("cost.json")])]);

    for (const name of ["graph.json", "report.md", "analysis.json"]) {
      expect(readFileSync(at(name), "utf8"), name).not.toContain(SECRET);
    }
    expect(readFileSync(at("graph.json"), "utf8")).toContain(`commit:${clean}@${sha}`);
    expect(warn.mock.calls.flat().join("\n").match(/3 record\(s\)/g)).toHaveLength(1);
  });

  it("keeps the records of this repository when Git gives no history", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const root = repository("https://git.example.com/a@b/r.git");
    const current = repoKey(root);
    expect(repoKeyCanHoldSecret(current)).toBe(true);
    git(root, "checkout", "-q", "--orphan", "unborn");
    mkdirSync(join(root, ".engram"));
    const path = resolveEngramPaths({ root }).graph;
    writeFileSync(path, JSON.stringify({ directed: false, multigraph: false, graph: {}, links: [], nodes: [...records(current), ...records(places.user)] }));
    expect(await rebuildCode(root)).toBe(true);
    const text = readFileSync(path, "utf8");
    for (const { id } of records(current)) expect(text).toContain(JSON.stringify(id));
    expect(text).not.toContain(SECRET);
  });

  it("still refuses a rebuild that loses another record, and fails hook-rebuild", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const root = repository("https://git.example.com/acme/r.git");
    expect(await rebuildCode(root)).toBe(true);
    const path = resolveEngramPaths({ root }).graph;
    const graph = JSON.parse(readFileSync(path, "utf8"));
    graph.nodes.push(...records(places.user), { id: "gone_alpha", label: "alpha()", file_type: "code", source_file: "gone.ts" });
    delete graph.topology_signature;
    writeFileSync(path, JSON.stringify(graph));
    const before = readFileSync(path);

    expect(await rebuildCode(root)).toBe(false);
    expect(readFileSync(path).equals(before)).toBe(true);
    expect(warn.mock.calls.flat().join("\n")).toContain("Refusing to overwrite");

    const { argv, exitCode } = process;
    const cwd = process.cwd();
    try {
      process.chdir(root);
      process.argv = ["node", "engram", "hook-rebuild"];
      await cliMain();
      expect(process.exitCode).toBe(1);
    } finally {
      process.exitCode = exitCode;
      process.argv = argv;
      process.chdir(cwd);
    }
    expect(readFileSync(path).equals(before)).toBe(true);
  });

  // The skills update graph.json in place, or from a copy of it.
  describe.each([
    ["merge-update", ["--extract"], []],
    ["finalize-update", ["--ast"], ["--cost-out"]],
  ] as const)("%s over an existing graph.json", (command, [input], outputs) => {
    const node = { id: "mod_alpha", label: "alpha()", file_type: "code", source_file: "mod.ts" };
    const other = { id: "mod_beta", label: "beta()", file_type: "code", source_file: "mod.ts" };
    const graphOf = (nodes: object[]) => JSON.stringify({ directed: false, multigraph: false, graph: {}, links: [], nodes });

    async function update(existing: string, graph: object[], old?: object[]) {
      vi.spyOn(console, "log").mockImplementation(() => {});
      vi.spyOn(console, "warn").mockImplementation(() => {});
      const root = repository("https://git.example.com/acme/r.git");
      const at = (name: string) => join(root, ".engram", name);
      mkdirSync(at("."));
      writeFileSync(at("graph.json"), graphOf(graph));
      if (old) writeFileSync(at("old.json"), graphOf(old));
      writeFileSync(at("new.json"), JSON.stringify({ nodes: [node], edges: [] }));
      writeFileSync(at("detect.json"), JSON.stringify({ files: { code: ["mod.ts"], document: [], paper: [], image: [], video: [] }, total_files: 1, total_words: 1, skipped_sensitive: [] }));
      const run = skillRuntimeMain(["node", "skill-runtime", command, "--existing-graph", at(existing), input, at("new.json"),
        "--detect", at("detect.json"), "--root", root, "--graph-out", at("graph.json"), "--report-out", at("report.md"),
        "--analysis-out", at("analysis.json"), ...outputs.flatMap((name) => [name, at("cost.json")])]);
      return { at, run };
    }

    it.each(["graph.json", "old.json"])("removes the records, starting from %s", async (existing) => {
      const nodes = [node, other, ...records(places.user), ...records(clean)];
      const { at, run } = await update(existing, nodes, nodes);
      await run;
      const ids = JSON.parse(readFileSync(at("graph.json"), "utf8")).nodes.map(({ id }: { id: string }) => id).sort();
      expect(ids).toEqual([node, other, ...records(clean)].map(({ id }) => id).sort());
      expect(readFileSync(at("report.md"), "utf8")).not.toContain(SECRET);
    });

    it("fails and writes nothing when another record would be lost", async () => {
      const { at, run } = await update("old.json", [node, other, ...records(places.user)], [node, ...records(places.user)]);
      const before = readFileSync(at("graph.json"));
      await expect(run).rejects.toThrow(/graph\.json was not written.*Inspect why nodes were dropped.*engram update --force.*back up.*before removing/);
      expect(readFileSync(at("graph.json")).equals(before)).toBe(true);
      expect(existsSync(at("report.md"))).toBe(false);
      expect(existsSync(at("analysis.json"))).toBe(false);
    });

    it("allows no loss for dropped records that graph.json does not hold", async () => {
      const { run } = await update("old.json", [node, other], [node, ...records(places.user)]);
      await expect(run).rejects.toThrow(/graph\.json was not written/);
    });
  });

  it("keeps code, other records and the two keys that always pass", () => {
    const graph = new Graph({ multi: true });
    const current = "repo:git.example.com/@scope/r";
    for (const repo of [places.user, current, "repo:local/odd#name@0a1b2c3d"]) {
      for (const { id, ...attrs } of records(repo)) graph.addNode(id, attrs);
    }
    graph.addNode("mod_alpha", { file_type: "code", repo: places.user });
    graph.setAttribute("hyperedges", [
      { id: "one", nodes: ["mod_alpha", `pr:${places.user}#7`] },
      { id: "three", nodes: ["mod_alpha", "mod_beta", `pr:${places.user}#7`] },
      { id: "two", nodes: ["mod_alpha", `pr:${current}#7`] },
    ]);
    graph.setAttribute("provenance", { source_owner: "git", source_id: places.user });
    vi.spyOn(console, "warn").mockImplementation(() => {});

    expect(dropUnsafeRepoRecords(graph, current)).toHaveLength(3);
    expect(graph.order).toBe(7);
    expect(graph.getAttribute("hyperedges")).toEqual([{ id: "three", nodes: ["mod_alpha", "mod_beta"] }, { id: "two", nodes: ["mod_alpha", `pr:${current}#7`] }]);
    expect(graph.hasAttribute("provenance")).toBe(false);
  });
});
