import { z } from "zod/v4";

export const id = z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,63}$/);
export const proposalId = z.string().regex(/^FR-P-[0-9]{4,}$/);
export const proposalDigestSchema = z.string().regex(/^[0-9a-f]{64}$/);
export const digest = proposalDigestSchema;
export const text = z.string().max(4096).regex(/\S/u);
const partition = z.enum(["L1", "L2", "L3", "L4", "shared"]);
export const graphId = z.enum(["G1", "G3", "GF", "GI"]);
export const natural = z.int().min(0);
export const cardinality = z.strictObject({ min: natural, max: z.union([natural, z.literal("unbounded")]) });
export const decimal = z.string().regex(/^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/);
export const nonnegativeDecimal = z.string().regex(/^(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/);
export const url = z.url({ protocol: /^https?$/ }).regex(/^https?:\/\//i);
export const pointer = z.string().regex(/^(?:\/(?:[^~/]|~[01])*)*$/);
export const date = z.iso.date();
const dateTime = z.iso.datetime({ offset: true });
export const instant = z.union([date, dateTime]);
export const operation = z.enum(["collect", "ingest", "derive", "train", "embed", "ground", "redistribute"]);
export const requestedUse = z.enum(["bib-only", "id-only", "names", "content"]);
export const graphRelease = z.strictObject({ graphId, releasePin: text });
export const qualifiedSource = graphRelease.extend({ kind: z.literal("sourceRelease"), id: text });
export const graphAssertion = graphRelease.extend({ assertionId: text });
export const existing = z.strictObject({ kind: z.literal("existing"), id: text });
export const local = z.strictObject({ kind: z.literal("new"), localKey: id });
export const externalFact = z.strictObject({
  factId: text,
  targetPath: pointer,
  sourceReleaseId: text,
  sourceUrl: url,
  edition: text,
  locator: text,
  licence: text,
  licenceUrl: url,
  coverage: z.strictObject({
    fields: z.array(text).min(1),
    operations: z.array(operation).min(1).max(3),
  }),
  upstreamSources: z.array(qualifiedSource),
  requestedUse,
});
export const externalFacts = z.array(externalFact).max(128);
export const change = z.strictObject({ externalFacts });
export const term = { termId: id, partition, definition: text };
