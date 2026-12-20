import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// SJ-5b design note, "Import guard": the shipped ESM memory provider entry
// must not carry the engram-memory barrel nor the session-front engine, by
// static or dynamic import, inlined or external. Read from the build's own
// metafile evidence; a missing build is a failure, never a skip.
const ROOT = resolve(import.meta.dirname, '..');
const METAFILE = resolve(ROOT, '.metafiles/esm-shared.json');
const ENTRY = 'dist/mcp-memory.js';
const BARREL = 'engram-memory/dist/index.js', ENGINE = 'engram-memory/dist/session-front-engine.js', FORBIDDEN = [BARREL, ENGINE];
const REBUILD = 'run `npm run build:bundles` (after `npm --prefix engram-memory run build`)';

type Output = { imports?: { path: string; kind: string; external?: boolean }[]; inputs?: Record<string, { bytesInOutput: number }> };
const posix = (p: string, base = ROOT) => {
  const abs = isAbsolute(p) ? p : resolve(base, p);
  return relative(ROOT, abs).split('\\').join('/');
};

function loadOutputs(): Map<string, Output> {
  if (!existsSync(METAFILE)) throw new Error(`missing build metafile ${METAFILE}: ${REBUILD}`);
  const meta = JSON.parse(readFileSync(METAFILE, 'utf8')) as { outputs?: Record<string, Output> };
  if (!meta.outputs || Object.keys(meta.outputs).length === 0) throw new Error(`metafile has no outputs: ${REBUILD}`);
  const outputs = new Map<string, Output>();
  for (const [key, output] of Object.entries(meta.outputs)) {
    const inputs = Object.fromEntries(Object.entries(output.inputs ?? {}).map(([k, v]) => [posix(k), v]));
    const imports = (output.imports ?? []).map(edge => (edge.external ? edge : { ...edge, path: posix(edge.path) }));
    outputs.set(posix(key), { inputs, imports });
  }
  return outputs;
}

/** Every forbidden module reached from `ENTRY`, with the output chain that reaches it. */
function violations(outputs: Map<string, Output>): string[] {
  if (!outputs.has(ENTRY)) throw new Error(`metafile has no ${ENTRY} output: ${REBUILD}`);
  const found: string[] = [], seen = new Set<string>([ENTRY]);
  const queue: string[][] = [[ENTRY]];
  while (queue.length > 0) {
    const chain = queue.shift()!, output = outputs.get(chain.at(-1)!)!;
    for (const [input, { bytesInOutput }] of Object.entries(output.inputs ?? {})) {
      // The re-export-only barrel is forbidden as soon as the bundler walked it; the engine once any of its code ships.
      if (input === BARREL || (input === ENGINE && bytesInOutput > 0)) found.push(`${[...chain, input].join(' -> ')} (${bytesInOutput} bytes)`);
    }
    for (const edge of output.imports ?? []) {
      if (edge.external) {
        const target = edge.path.startsWith('.') || isAbsolute(edge.path) ? posix(edge.path, resolve(ROOT, chain.at(-1)!, '..')) : edge.path;
        if (FORBIDDEN.some(f => target === f || target.endsWith(`/${f}`))) found.push(`${[...chain, `external ${edge.path}`].join(' -> ')}`);
        continue;
      }
      if (!outputs.has(edge.path)) throw new Error(`unresolved internal edge ${chain.join(' -> ')} -> ${edge.path}: ${REBUILD}`);
      if (seen.has(edge.path)) continue;
      seen.add(edge.path);
      queue.push([...chain, edge.path]);
    }
  }
  return found;
}

describe('tests/mcp-memory-import-boundary.test.ts', () => {
  it('the shipped dist/mcp-memory.js closure (static and dynamic chunks) carries neither the engram-memory barrel nor the session-front engine', () => {
    expect(violations(loadOutputs())).toEqual([]);
  });

  it('the walker sees a forbidden input through a dynamic chunk, an external edge to the engine, and fails on an unresolved edge', () => {
    const chunk = (inputs: Output['inputs'], imports: Output['imports'] = []): Output => ({ inputs, imports });
    const dynamic = new Map([
      [ENTRY, chunk({ 'src/a.ts': { bytesInOutput: 1 } }, [{ path: 'dist/chunk-B.js', kind: 'dynamic-import' }])],
      ['dist/chunk-B.js', chunk({ 'engram-memory/dist/session-front-engine.js': { bytesInOutput: 9 } })],
    ]);
    expect(violations(dynamic)).toEqual([`${ENTRY} -> dist/chunk-B.js -> engram-memory/dist/session-front-engine.js (9 bytes)`]);
    expect(violations(new Map([[ENTRY, chunk({ [ENGINE]: { bytesInOutput: 0 } })]]))).toEqual([]);
    expect(violations(new Map([[ENTRY, chunk({ [BARREL]: { bytesInOutput: 0 } })]]))).toHaveLength(1);
    const external = new Map([[ENTRY, chunk({}, [{ path: '../engram-memory/dist/session-front-engine.js', kind: 'import-statement', external: true }])]]);
    expect(violations(external)).toHaveLength(1);
    const broken = new Map([[ENTRY, chunk({}, [{ path: 'dist/missing.js', kind: 'import-statement' }])]]);
    expect(() => violations(broken)).toThrow(/build:bundles/);
    expect(() => violations(new Map())).toThrow(/build:bundles/);
  });
});
