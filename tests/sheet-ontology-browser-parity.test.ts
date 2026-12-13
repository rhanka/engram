import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { sha256Hex as pureSha256Hex } from "../src/ontology-guardian/sha256.js";
import * as nodeEntry from "../src/sheet-ontology/index.js";
import type { NativeProfilePin, SheetTab } from "../src/sheet-ontology/types.js";
import type * as browserModule from "../src/sheet-ontology-browser.js";

// S9b: the browser entry must be the Node entry, minus `node:crypto` and minus the XSD
// surface. Parity is asserted on the metamodel path because that is where the port is
// consumed: `exportMetamodelRows` recomputes every declared `contentDigest`, and
// `createMetamodelResolver` classifies each row against its pin — a hash that disagreed
// with `node:crypto` would flip `native` to `modified`. The Node side uses its own port,
// the browser side the pure-JS port below, so agreement is a cross-implementation proof.

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const BUNDLE = join(ROOT, "dist/sheet-ontology-browser.js");
const PRESENT = existsSync(BUNDLE);
if (!PRESENT) console.warn("dist/sheet-ontology-browser.js is absent: run `npm run build:bundles`");
const entry = (PRESENT ? await import(/* @vite-ignore */ pathToFileURL(BUNDLE).href) : null) as typeof browserModule | null;

/** The host port the add-on supplies: synchronous, total, no Web Crypto. */
const PORT = { sha256Hex: (text: string): string => pureSha256Hex(text) };
const NODE = nodeEntry.NODE_SHEET_CRYPTO_PORT;

describe.runIf(PRESENT && entry !== null)("sheet-ontology browser entry", () => {
  const browser = entry!.createSheetOntologyBrowser(PORT);
  const mine = browser.buildNativeMetamodelRows({ crypto: PORT });
  const theirs = nodeEntry.buildNativeMetamodelRows({ crypto: NODE });
  const rows: readonly (readonly string[])[] = mine.rows;

  it("exports the same metamodel tab as the Node entry", () => {
    expect(mine.ok).toBe(true);
    expect(mine.diagnostics).toEqual(theirs.diagnostics);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows).toEqual(theirs.rows);
    expect(mine.stats).toEqual(theirs.stats);
  });

  it("resolves the same pins and classifications", () => {
    const nodeResolver = nodeEntry.createMetamodelResolver(rows, undefined, NODE);
    const browserResolver = browser.createMetamodelResolver(rows);
    expect(browserResolver.ok).toBe(nodeResolver.ok);
    expect(browserResolver.rows).toBe(nodeResolver.rows);
    expect(browserResolver.diagnostics).toEqual(nodeResolver.diagnostics);
    const pins: readonly NativeProfilePin[] = nodeResolver.resolver.listPins();
    expect(browserResolver.resolver.listPins()).toEqual(pins);
    expect(pins.length).toBeGreaterThan(0);
    const probe = pins[0]!;
    const sample = browserResolver.resolver.resolve(probe.metamodel, probe.ref);
    // Recomputing the digest through the pure-JS port must not turn a native pin into `modified`.
    expect(sample?.nativeStatus.startsWith("native")).toBe(true);
    expect(sample).toEqual(nodeResolver.resolver.resolve(probe.metamodel, probe.ref));
    expect(browserResolver.resolver.resolveByProfileId(probe.profileId)).toEqual(nodeResolver.resolver.resolveByProfileId(probe.profileId));
  });

  it("validates the same workbook tabs", () => {
    const tabs: readonly SheetTab[] = [{ name: nodeEntry.METAMODELS_TAB, rows }];
    expect(browser.validateWorkbookTabs(tabs, browser.createMetamodelResolver(rows).resolver)).toEqual(
      nodeEntry.validateWorkbookTabs(tabs, nodeEntry.createMetamodelResolver(rows, undefined, NODE).resolver),
    );
  });

  it("refuses closedly when the host port is missing or malformed", () => {
    const refusing = (port: unknown): (() => unknown) => () => entry!.createSheetOntologyBrowser(port as never);
    expect(refusing(undefined)).toThrow(/sheet-crypto-port-missing/);
    expect(refusing({})).toThrow(/sheet-crypto-port-missing/);
    expect(refusing({ sha256Hex: () => "" })).toThrow(/sheet-crypto-port-invalid/);
    expect(refusing({ sha256Hex: async () => "a".repeat(64) })).toThrow(/sheet-crypto-port-invalid/);
    // The substituted stub is live inside the bundle: a call site that omits the port
    // reaches a refusal, never an ambient hash.
    const parsed = entry!.parseMetamodelRows(rows);
    expect(parsed.ok).toBe(true);
    expect(() => entry!.classifyMetamodelRow(parsed.entries[0]!, nodeEntry.NATIVE_DIAGRAM_PROFILE_PINS))
      .toThrow(/sheet-crypto-port-missing/);
    expect(nodeEntry.classifyMetamodelRow(parsed.entries[0]!, nodeEntry.NATIVE_DIAGRAM_PROFILE_PINS).ok).toBe(true);
  });
});
