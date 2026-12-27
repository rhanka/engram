import { createHash } from "node:crypto";
import Ajv2020 from "ajv/dist/2020.js";
import { canonicalBytes, tryCanonicalBytes } from "../ontology-guardian/canonical-core.js";

export type WireFamily = "frame" | "query" | "learning";
export type WireKind = "request" | "receipt";
export interface WireEnvelope {
  domain: string;
  body: Record<string, unknown> & { kind: WireKind };
  bodyDigest: string;
}
export interface CheckedWire {
  envelope: WireEnvelope;
  canonicalPreimage: string;
}

// Exact schema bytes from contracts/corpus-v1.lock.json. The host supplies
// the assets, so this module can also run from an installed conformance kit.
const profiles = {
  frame: {
    domain: "graphlm/session-handoff/v1",
    schema: "schemas/session-handoff-v1.json",
    sha256: "c57d88331e3fdb033027daa226bd72f14161ea74581bb2c12e57a374b96f114f",
  },
  query: {
    domain: "graphlm/latent-query/v1",
    schema: "schemas/latent-query-v1.json",
    sha256: "0dc5216bc874f1b63ddcb5188a6f60b6adb0eab27421c877700b1a3d3a0f61ef",
  },
  learning: {
    domain: "graphlm/learning-receipt/v1",
    schema: "schemas/learning-receipt-v1.json",
    sha256: "b81abbc3b269cf036805eb626ff1316b5b5f1e450fc9e1e39d265e5eb4449008",
  },
} as const;

type HandoffSchema = (typeof profiles)[WireFamily]["schema"];
export type HandoffSchemas = Readonly<Record<HandoffSchema, Uint8Array>>;

export class HandoffSchemaError extends TypeError {
  constructor(
    readonly schema: string,
    readonly expectedDigest: string | null,
    readonly reason: "missing" | "extra" | "mismatch",
  ) {
    super(`Wire schema pin ${reason} for ${schema} (expected SHA-256: ${expectedDigest ?? "none; unexpected schema"})`);
    this.name = "HandoffSchemaError";
  }
}

export function createHandoffValidator(schemas: HandoffSchemas) {
  const names = Object.values(profiles).map(({ schema }) => schema);
  if (schemas && typeof schemas === "object") {
    for (const key of Reflect.ownKeys(schemas)) {
      if (!names.some((name) => name === key)) throw new HandoffSchemaError(String(key), null, "extra");
    }
  }
  return createWireValidator((name) => {
    const bytes = Object.getOwnPropertyDescriptor(schemas ?? {}, name)?.value;
    return bytes instanceof Uint8Array ? Buffer.from(bytes) : undefined;
  });
}

type Range = { begin: string; end: string };
function checkRange(range: Range): void {
  if (BigInt(range.begin) >= BigInt(range.end)) throw new Error("Wire artifact range must be non-empty and ordered");
}

function checkAddress(address: string): void {
  const bytes = Buffer.from(address, "base64url");
  if (bytes.length !== 512 || bytes.toString("base64url") !== address) {
    throw new Error("Wire address must be 512 bytes in canonical base64url");
  }
  for (let offset = 0; offset < bytes.length; offset += 4) {
    if (!Number.isFinite(bytes.readFloatLE(offset))) throw new Error("Wire address contains a nonfinite f32");
  }
}

// Schema validation has already checked the fields and decimal bounds here.
function checkWireValues(family: WireFamily, body: WireEnvelope["body"]): void {
  if (family === "frame") {
    if (body.kind === "request") {
      const delta = body.delta as { artifacts: Range[]; bindings: { range?: Range }[] };
      for (const range of delta.artifacts) checkRange(range);
      for (const binding of delta.bindings) {
        if (binding.range) checkRange(binding.range);
      }
    } else {
      for (const range of body.artifacts as Range[]) checkRange(range);
    }
  }
  if (family === "query" && body.kind === "request") checkAddress(body.addressF32Le as string);
  if (family === "learning") {
    const { outcome, featureCutoff } = body;
    if (outcome === null) return;
    // The pinned learning schema requires these fields in both requests and receipts.
    if (typeof featureCutoff !== "string" || typeof outcome !== "object" || !outcome ||
      !("cursor" in outcome) || typeof outcome.cursor !== "string") {
      throw new Error("Invalid schema-validated wire learning outcome or feature cutoff");
    }
    if (BigInt(outcome.cursor) <= BigInt(featureCutoff)) {
      throw new Error("Wire learning outcome must follow the feature cutoff");
    }
  }
}

export function createWireValidator(readSchema: (path: HandoffSchema) => Buffer | undefined) {
  const pinned = (family: WireFamily) => {
    const { schema, sha256 } = profiles[family];
    const bytes = readSchema(schema);
    if (bytes === undefined) throw new HandoffSchemaError(schema, sha256, "missing");
    if (createHash("sha256").update(bytes).digest("hex") !== sha256) {
      throw new HandoffSchemaError(schema, sha256, "mismatch");
    }
    return bytes;
  };
  const schemas = { frame: pinned("frame"), query: pinned("query"), learning: pinned("learning") };
  const ajv = new Ajv2020({ strict: true, ownProperties: true });
  const compile = (bytes: Buffer) => {
    return ajv.compile<WireEnvelope>(JSON.parse(bytes.toString("utf8")));
  };
  const validators = { frame: compile(schemas.frame), query: compile(schemas.query), learning: compile(schemas.learning) };

  return (family: WireFamily, kind: WireKind, input: unknown): CheckedWire => {
    const serialized = tryCanonicalBytes(input);
    if (serialized === null) throw new Error("Wire envelope must contain only JSON values");
    const envelope: unknown = JSON.parse(serialized);
    if (!envelope || typeof envelope !== "object" || !("domain" in envelope) || envelope.domain !== profiles[family].domain) {
      throw new Error(`Wire domain must be ${profiles[family].domain}`);
    }
    const validate = validators[family];
    if (!validate(envelope)) throw new Error(`Wire schema violation: ${ajv.errorsText(validate.errors)}`);
    if (envelope.body.kind !== kind) throw new Error(`Wire kind must be ${kind}`);

    const canonicalPreimage = canonicalBytes(envelope.body);
    const digest = createHash("sha256").update(envelope.domain).update("\0").update(canonicalPreimage).digest("hex");
    if (envelope.bodyDigest !== `sha256:${digest}`) throw new Error("Wire body digest mismatch");

    checkWireValues(family, envelope.body);
    return { envelope, canonicalPreimage };
  };
}
