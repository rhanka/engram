// L08c (NOTE-D-L08 s4): the offline entries E9 will register — the bundle, verdict
// and ledger parsers, exportLedger, resumeBundle and verifyJudgeRunEvidence — must
// make no network attempt, resolve no host, spawn no process and open no mesh door.
// The traps record an attempt before throwing, so a swallowed failure is still in
// the ledger after the entry returns.
import { describe, expect, it, vi } from "vitest";
import { exportLedger } from "../src/citation-validator/export.js";
import { computeSlotVerdictState } from "../src/citation-validator/iterator.js";
import { resumeBundle } from "../src/citation-validator/resume.js";
import { bundleDigestOf, parseBundleManifest, parseJudgeVerdicts, parseVerdictLedger } from "../src/citation-validator/schemas.js";
import type { EntityFieldSlot } from "../src/citation-validator/types.js";
import { runJudgeCiteCli } from "../src/eval/judge-cite-cli.js";
import { verifyJudgeRunEvidence } from "../src/eval/judge-verify.js";
import { digestOfPreimage } from "../src/ontology-guardian/canonical.js";
import { ONT, SV, cliSetup, fx, makePort, readJson, rejectB } from "./eval-judge-cli-fixture.js";
import { installEgressTraps, resetEgressAttempts } from "./helpers/egress-traps.js";

// Both specifier forms and both export forms of every process/network builtin the
// entries could reach: node: and bare, named and default (B2).
vi.mock("node:child_process", async (io) => (await import("./helpers/egress-traps.js")).childProcessTrap(await io<typeof import("node:child_process")>()));
vi.mock("child_process", async (io) => (await import("./helpers/egress-traps.js")).childProcessTrap(await io<typeof import("child_process")>()));
vi.mock("node:worker_threads", async (io) => (await import("./helpers/egress-traps.js")).workerThreadsTrap(await io<typeof import("node:worker_threads")>()));
vi.mock("worker_threads", async (io) => (await import("./helpers/egress-traps.js")).workerThreadsTrap(await io<typeof import("worker_threads")>()));
vi.mock("node:dns", async (io) => (await import("./helpers/egress-traps.js")).dnsTrap(await io<typeof import("node:dns")>()));
vi.mock("dns", async (io) => (await import("./helpers/egress-traps.js")).dnsTrap(await io<typeof import("dns")>()));
vi.mock("node:dns/promises", async (io) => (await import("./helpers/egress-traps.js")).dnsPromisesTrap(await io<typeof import("node:dns/promises")>()));
vi.mock("dns/promises", async (io) => (await import("./helpers/egress-traps.js")).dnsPromisesTrap(await io<typeof import("dns/promises")>()));
vi.mock("../src/scrap/mesh-host.js", async () => (await import("./helpers/egress-traps.js")).meshDoorTrap());

describe("eval judge offline zero-egress boundary (L08c, NOTE-D-L08 s4)", () => {
  it("offline_entries_zero_egress_or_spawn", async () => {
    const setup = cliSetup({ runRef: "run-offline-1" });
    const outcome = await runJudgeCiteCli(setup.options, { port: makePort(rejectB("100 Rue B")) });
    expect(outcome.exitCode).toBe(0);
    const primaryFile = readJson(outcome.primaryFilePath);
    const tieBreakFile = readJson(outcome.tieBreakFilePath);
    const runManifest = readJson(outcome.manifestFilePath);
    // A one-slot bundle whose committed base is empty: the replayable shape the
    // export/resume entries read, independent of the run's own bundle.
    const entityId = fx.entityId as string;
    const stream = { scopeRef: ONT.scopeRef, subjectRef: entityId, slot: "office[0].street" };
    const slot: EntityFieldSlot = {
      slotKey: "office[0].street",
      groupKey: "office[0]",
      groupRole: "member",
      fieldName: "office",
      subFieldName: "street",
      fieldPath: "office.street",
      label: "office[0].street",
      citations: [],
      proposed: null,
      currentState: computeSlotVerdictState([], { fieldPath: "office.street" }, {
        stream,
        subjectVersion: SV,
        fieldSchema: ONT.fieldSchemaPin,
        mode: "review-proposed",
      }),
    };
    const core = {
      ...fx.bundleBase,
      mode: "review-proposed" as const,
      partitionScope: "eval",
      ontology: ONT,
      entities: [{
        entityId,
        displayLabel: "Item 001",
        partition: "eval",
        subjectVersion: SV,
        sources: [],
        slots: [slot],
      }],
      streams: [{ stream, subjectVersion: SV, partition: "eval", entries: [] as Record<string, unknown>[] }],
    };
    const bundle = { ...core, bundleDigest: bundleDigestOf(core) };
    const ledger = {
      schema: "engram.citation-validator.verdicts/v1",
      bundleDigest: bundle.bundleDigest,
      authorRef: "reviewer:offline",
      partitionScope: "eval",
      profile: { id: bundle.profile.id, version: bundle.profile.version },
      ontology: {
        profileId: ONT.profileId,
        profileVersion: ONT.profileVersion,
        templateDigestSha256: ONT.templateRef.templateDigestSha256,
      },
      streams: core.streams,
      verdictsDigest: digestOfPreimage(core.streams),
    };
    const halfOpts = { half: "eval" as const, halfMap: { [entityId]: "eval" } };
    const traps = installEgressTraps();
    resetEgressAttempts();
    try {
      expect(parseBundleManifest(bundle).bundleDigest).toBe(bundle.bundleDigest);
      expect(parseJudgeVerdicts(primaryFile).records.length).toBeGreaterThan(0);
      const exported = exportLedger(bundle, ledger, "verdicts", { ...halfOpts, judgeVerdicts: primaryFile });
      const data = exported.data as Record<string, unknown>;
      expect(String(data.judgeEvidenceDigest)).toMatch(/^[0-9a-f]{64}$/);
      expect(Array.isArray(parseVerdictLedger(data).effective)).toBe(true);
      const verified = verifyJudgeRunEvidence(
        { primaryFile, tieBreakFile, manifest: runManifest },
        outcome.citeResult.registered,
      );
      expect(verified.claimLevel).toBe("selection");
      const resumed = resumeBundle(bundle, data, { ...halfOpts, judgeVerdicts: primaryFile });
      expect(resumed.bundle.bundleDigest).toHaveLength(64);
    } finally {
      traps.restore();
    }
    expect(traps.attempts()).toEqual([]);
  }, 120_000);
});
