import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ArrowFieldDescriptor, BoundArrowProfile, BoundArrowTable } from "../../src/corpus/arrow.js";
import type { Row } from "../../src/corpus/membership-rows.js";
import { writeCorpusShards, type CorpusShard, type CorpusTables } from "../../src/corpus/shards.js";

export type ReleaseLabel = "A" | "B";

interface FixtureSource {
  source_ref: string;
  uri: string;
  source_version: string;
  tree: string;
  blob: string;
  raw_sha256: string;
  dedup_clusters: string[];
}

type SourcePlan = {
  scope_ref: string;
  purpose_ref: string;
  permitted_use: string;
  family_id: string;
  split: string;
  cutoff_ref: string;
  grouping: string;
  exclusions: string[];
  inputs: Omit<FixtureSource, "source_version">[];
};

interface FixtureManifest {
  producer: string;
  release_label: ReleaseLabel;
  body: { cursor_by_authority: { authority: string; cursor: string }[]; ontology: { single_valued: string[] } };
  source_plan: SourcePlan;
  source_versions: Pick<FixtureSource, "source_ref" | "source_version" | "tree" | "blob">[];
  producer_versions: { producer: string; derivation: string; writer: string; arrow: string };
  split_manifest: Pick<SourcePlan, "grouping" | "family_id" | "split" | "cutoff_ref"> & { members: string[] };
  policies: { permitted_use: string; purpose_ref: string; byte_view: string };
  lifecycle: { withdrawn_assertion_ids: string[] };
  files: CorpusShard[];
}

export const golden = JSON.parse(readFileSync(new URL("../fixtures/corpus/l04/fixtures/graph/expected.json", import.meta.url), "utf8")) as {
  unicode: { sliceBase64url: string };
  releases: Record<ReleaseLabel, { rows: CorpusTables & { sources: (FixtureSource & Row)[] }; manifest: FixtureManifest }>;
};

function logicalValue(field: ArrowFieldDescriptor, value: unknown): unknown {
  if (value === null) {
    return null;
  }
  switch (field.type) {
    case "FixedSizeBinary[32]": return `sha256:${Buffer.from(value as Uint8Array).toString("hex")}`;
    case "Binary": return Buffer.from(value as Uint8Array).toString("base64url");
    case "Int64":
    case "UInt64": return String(value);
    case "Utf8": return field.logicalType === "rfc8785" ? JSON.parse(value as string) : value;
    default: return value;
  }
}

/** Decode a shard using its bound profile. Physical verification belongs to P15. */
export function readCorpusShard(profile: BoundArrowProfile, table: BoundArrowTable, bytes: Uint8Array): Row[] {
  const rows: Row[] = [];
  for (const batch of profile.arrow.RecordBatchReader.from(bytes)) {
    const columns = table.fields.map((_, index) => batch.getChildAt(index)!);
    for (let index = 0; index < batch.numRows; index++) {
      rows.push(Object.fromEntries(table.fields.map((field, column) => [field.name, logicalValue(field, columns[column]!.get(index))])));
    }
  }
  return rows;
}

export function replayL04(profile: BoundArrowProfile, root: string, label: ReleaseLabel) {
  const { rows, manifest } = golden.releases[label];
  const directory = join(root, label);
  const files = writeCorpusShards(profile, directory, rows);
  const tables: Record<string, Row[]> = {};
  for (const table of profile.tables) {
    const shards = files.filter((file) => file.role === table.name)
      .map((file) => readCorpusShard(profile, table, readFileSync(join(directory, file.path))));
    const decoded: Row[] = [];
    for (let index = 0; index < Math.max(...shards.map((shard) => shard.length)); index++) {
      for (const shard of shards) {
        const row = shard[index];
        if (row !== undefined) {
          decoded.push(row);
        }
      }
    }
    tables[table.name] = decoded;
  }
  const sources = rows.sources;
  const { family_id, split, cutoff_ref, grouping } = manifest.source_plan;
  const envelope = {
    producer: manifest.producer,
    release_label: manifest.release_label,
    cursor_by_authority: manifest.body.cursor_by_authority,
    ontology: manifest.body.ontology,
    producer_versions: manifest.producer_versions,
    policies: manifest.policies,
    lifecycle: manifest.lifecycle,
    source_plan: {
      ...manifest.source_plan,
      inputs: sources.map(({ source_ref, uri, tree, blob, raw_sha256, dedup_clusters }) => ({ source_ref, uri, tree, blob, raw_sha256, dedup_clusters })),
    },
    source_versions: sources.map(({ source_ref, source_version, tree, blob }) => ({ source_ref, source_version, tree, blob })),
    split_manifest: { family_id, split, cutoff_ref, grouping, members: sources.map(({ source_ref }) => source_ref) },
    files,
  };
  return { directory, tables, envelope };
}
