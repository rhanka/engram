import type { MemoryHostProfileBindingsV1, MemoryHostProfileBindingsV2 } from '../mcp/memory/receipts.js';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

/** Exact bytes emitted from the frozen L0 profiles (two-space JSON + LF).
 * The asset generator verifies these pins against the shipped bytes. */
export const MEMORY_FROZEN_PROFILE_BINDINGS_V1: Readonly<MemoryHostProfileBindingsV1> = Object.freeze({
  wireProfileId: 'sentropic.engram.memory-wire/v1',
  wireProfileSha256: '19cd5fd28c4412c11e9a52061c0584549b3abc4dc136fccf92e6c16ddfc7c974',
  toolSchemaProfileId: 'sentropic.engram.memory-tools/2020-12-v1',
  toolSchemaProfileSha256: '5ea308592fae260753230a48329e0300968edc642305288aedc7caa02c3a3ad0',
  parameterProfileId: 'sentropic.parameters/2020-12-bounded-v1',
  parameterSchemaVersion: '1.0.0',
  parameterProfileSha256: 'c9edd6402957c92f96c7461f30f29b64801c6f17c224c4258984e6ee3beaca47',
});

/**
 * SJ-5c: the frozen `v2` profile bindings, pinned beside the `v1` ones. Same
 * bounded parameter profile as `v1`; only the wire and tool-schema profiles
 * move to `v2`. Digests are the exact bytes emitted by
 * `scripts/gen-mcp-memory-assets.mjs` (`buildV2ProfileAssetObjects`).
 */
export const MEMORY_FROZEN_PROFILE_BINDINGS_V2: Readonly<MemoryHostProfileBindingsV2> = Object.freeze({
  wireProfileId: 'sentropic.engram.memory-wire/v2',
  wireProfileSha256: '7787f4825d264e4842664c9b16eae310341ea8927e035ff889f7fa83e874ba34',
  toolSchemaProfileId: 'sentropic.engram.memory-tools/2020-12-v2',
  toolSchemaProfileSha256: '45a76751bbe327f12cd966fa610318405c3bea9b2fd2c1941ac4f04304ad7a3f',
  parameterProfileId: 'sentropic.parameters/2020-12-bounded-v1',
  parameterSchemaVersion: '1.0.0',
  parameterProfileSha256: 'c9edd6402957c92f96c7461f30f29b64801c6f17c224c4258984e6ee3beaca47',
});

/** Read the actual shipped assets at activation, before advertising tools. */
export function verifyMemoryFrozenProfileAssetsV1(): boolean {
  const base = new URL(import.meta.url.endsWith('.ts') ? '../../dist/registry/' : './registry/', import.meta.url);
  try {
    for (const [name, identityKey, id, digest] of [
      ['wire-profile', 'wireProfileId', MEMORY_FROZEN_PROFILE_BINDINGS_V1.wireProfileId, MEMORY_FROZEN_PROFILE_BINDINGS_V1.wireProfileSha256],
      ['tool-schema-profile', 'id', MEMORY_FROZEN_PROFILE_BINDINGS_V1.toolSchemaProfileId, MEMORY_FROZEN_PROFILE_BINDINGS_V1.toolSchemaProfileSha256],
      ['parameter-schema', '$id', 'https://sentropic.dev/schemas/engram/memory/parameters-v1.json', MEMORY_FROZEN_PROFILE_BINDINGS_V1.parameterProfileSha256],
    ] as const) {
      const bytes = readFileSync(new URL(name + '.json', base));
      if (createHash('sha256').update(bytes).digest('hex') !== digest || JSON.parse(bytes.toString('utf8'))[identityKey] !== id) return false;
    }
    return true;
  } catch { return false; }
}

/** SJ-5c: same shipped-asset check for the `v2` profile documents. */
export function verifyMemoryFrozenProfileAssetsV2(): boolean {
  const base = new URL(import.meta.url.endsWith('.ts') ? '../../dist/registry/' : './registry/', import.meta.url);
  const v2Pins = MEMORY_FROZEN_PROFILE_BINDINGS_V2;
  try {
    for (const [name, identityKey, id, digest] of [
      ['wire-profile-v2', 'wireProfileId', v2Pins.wireProfileId, v2Pins.wireProfileSha256],
      ['tool-schema-profile-v2', 'id', v2Pins.toolSchemaProfileId, v2Pins.toolSchemaProfileSha256],
      ['parameter-schema', '$id', 'https://sentropic.dev/schemas/engram/memory/parameters-v1.json',
        v2Pins.parameterProfileSha256],
    ] as const) {
      const bytes = readFileSync(new URL(name + '.json', base));
      const text = bytes.toString('utf8');
      if (createHash('sha256').update(bytes).digest('hex') !== digest) return false;
      if (JSON.parse(text)[identityKey] !== id) return false;
    }
    return true;
  } catch { return false; }
}
