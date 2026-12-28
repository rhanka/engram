import assert from 'node:assert/strict';
import { constants as bufferLimits } from 'node:buffer';
import { fork } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import * as fs from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { cpus, loadavg, release } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setImmediate as tick, setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';

const script = fileURLToPath(import.meta.url);
const base = resolve(process.env.TMPDIR ?? '.tmp/tmpdir');
const pageSlots = 1_000, width = 128, pageBytes = pageSlots * width;
const delay = 50, fileLimit = Math.min(536_870_912, bufferLimits.MAX_STRING_LENGTH);
const types = ['releaseGroup', 'recording', 'composition', 'musicalGroup'];
const relations = ['includesTrack', 'recordingOf', 'performedByGroup'];
const classes = ['recording', 'absent', 'outgoing', 'credits', 'tracks', 'citation'];
const digest = data => createHash('sha256').update(data).digest('hex');
const rootOf = hashes => digest(Buffer.from(hashes.join(''), 'hex'));
const id = slot => 's:' + String(slot).padStart(8, '0');
const slot = id => Number(id.slice(2));
const city = cut => 'cut-' + cut.number;
const inventories = cut => [cut.file, cut.file + '.hashes'];
const productLimit = 10e9, defaultFreeFloor = 43e9, defaultTimeLimit = 3600_000;
let size = workerData?.size, layout = workerData?.layout;
let directory, quota = productLimit, freeFloor = defaultFreeFloor;
let reportProgress = () => {};

class Refusal extends Error {
  constructor(code, detail) { super(detail); this.code = code; }
}

function verifySources() {
  const sources = {
    'graph.ts': '7b6a26649a64cd1068d96f4c01b1abc750c8e35e3ddb9b4162103253fa9160ea',
    'graph-json-serialization.ts': '8ba767fe028d38a00205a1b6bbd2714a1346535cc0e92bf38862fcb185fa7499',
    'export.ts': 'e985cc2e4e110f44da0e016491b900d21f905e3c2b261a954a2ab4051891b4a9',
    'serve.ts': '831d98808da34e8b9f649de7ce286799184716d7563e1703e8fb23f885631e23',
    'storage/sqlite.ts': 'd960327f8fa05a2210e612bed8be9afceda2cacba890fd8281bb81a01a674eb9',
    'graph-size-guard.ts': '553647589a1c4186056d1b7acdecb78ca3bc87d6822facf2c8d2325a53df8f3d',
  };
  for (const [file, hash] of Object.entries(sources)) assert.equal(digest(fs.readFileSync('src/' + file)), hash, file);
  return sources;
}

function readNumber(file, key) {
  return Number(fs.readFileSync(file, 'utf8').match(new RegExp('^' + key + ':\\s+(\\d+)', 'm'))?.[1]);
}
function resources() {
  const disk = fs.statfsSync(directory ?? base);
  const free = disk.bavail * disk.bsize;
  const available = readNumber('/proc/meminfo', 'MemAvailable') * 1024;
  if (free < freeFloor) throw new Refusal('free-floor', JSON.stringify({ free, freeFloor }));
  if (available < 8e9) throw new Refusal('host-floor', JSON.stringify({ free, available }));
  return { free, available };
}
function footprint() {
  return fs.readdirSync(directory).reduce((bytes, name) => {
    const stat = fs.statSync(join(directory, name), { throwIfNoEntry: false });
    return bytes + (stat ? stat.blocks * 512 : 0);
  }, 0);
}
function reserve(bytes, lastCompleted) {
  resources();
  const disk = footprint();
  if (disk + bytes > quota) throw new Refusal('quota', JSON.stringify({ lastCompleted, bytes, disk, quota }));
}

function productDisk(disk) {
  return { productThresholdBytes: productLimit, productExceeded: disk > productLimit,
    productExceededByBytes: Math.max(0, disk - productLimit) };
}

function graphPreflight(count) {
  if (count * 76 > fileLimit) throw new Refusal('graph-size', 'node lower bound ' + count * 76);
}

function placement(index, direction = 1) {
  const pages = size / pageSlots, offset = index % pageSlots;
  const shift = layout === 'spread' ? Math.floor(pages * (offset % 10) / 10) : 0;
  return ((Math.floor(index / pageSlots) + direction * shift + pages) % pages) * pageSlots + offset;
}
function makePage(number, cut) {
  const page = Buffer.alloc(pageBytes, 32);
  for (let offset = 0; offset < pageSlots; offset++) {
    const index = placement(number * pageSlots + offset, -1), kind = index % 10;
    const revision = cut === 2 ? (offset < 9 ? 2 : 1) : cut;
    if (cut !== 2 || offset !== 9) {
      const key = id(index), hub = id(Math.floor(index / pageSlots) * pageSlots + 3);
      page.write([key, types[kind] ?? 'genre', revision, 'fr-' + key + '-' + revision,
        'en-' + key + '-' + revision, 'doc/' + key + '/' + revision, kind === 1 ? id(index + 1) : '',
        kind === 1 ? hub : '', kind === 0 ? id(index + 1) : '', kind === 0 ? '01' : '', kind === 0 ? '02' : '']
        .join('\t'), offset * width, width - 1, 'ascii');
    }
    page[(offset + 1) * width - 1] = 10;
  }
  return page;
}
function fields(page, offset) {
  const start = offset * width;
  if (page[start] === 32) return null;
  return page.toString('ascii', start, start + width - 1).trimEnd().split('\t');
}
function buildInventory(cut) {
  const hashes = [], fd = fs.openSync(cut.file, 'wx');
  try {
    for (let page = 0; page < size / pageSlots; page++) {
      reserve(pageBytes + 4096, page * pageSlots);
      const data = makePage(page, cut.number);
      hashes.push(digest(data)); fs.writeFileSync(fd, data);
      if ((page + 1) % 250 === 0) reportProgress('inventory-' + cut.number, (page + 1) * pageSlots);
    }
    reserve(Buffer.byteLength(JSON.stringify(hashes)) + 4096, size);
  } finally { fs.closeSync(fd); }
  fs.writeFileSync(cut.file + '.hashes', JSON.stringify(hashes));
  return { ...cut, root: rootOf(hashes), count: size - (cut.number === 2 ? size / pageSlots : 0), bytes: size * width };
}
function checked(page, hashes, number) {
  assert.equal(digest(page), hashes[number], 'page digest ' + number);
  assert.equal(page.length, pageBytes);
  return page;
}
function local(cut) {
  const hashes = JSON.parse(fs.readFileSync(cut.file + '.hashes'));
  assert.equal(rootOf(hashes), cut.root, 'inventory root');
  const fd = fs.openSync(cut.file, 'r');
  return {
    page(number) {
      const data = Buffer.allocUnsafe(pageBytes);
      assert.equal(fs.readSync(fd, data, 0, pageBytes, number * pageBytes), pageBytes);
      return checked(data, hashes, number);
    },
    close: () => fs.closeSync(fd),
  };
}
function* rows(source) {
  const pages = size / pageSlots;
  // A needs ID order. Ten one-page cursors cover the ten fixed shifts.
  for (let number = 0; number < pages; number++) {
    const pagesByNumber = new Map();
    const offsets = Array.from({ length: 10 }, (_, kind) => {
      const physical = Math.floor(placement(number * pageSlots + kind) / pageSlots);
      if (!pagesByNumber.has(physical)) pagesByNumber.set(physical, source.page(physical));
      return pagesByNumber.get(physical);
    });
    for (let offset = 0; offset < pageSlots; offset++) {
      const row = fields(offsets[offset % 10], offset);
      if (row) yield row;
    }
  }
}
const tracks = row => row[8] ? row.slice(9, 11).map(position => [position, row[0] + ':' + position, row[8]]) : [];
const edges = row => row[8] ? [[relations[0], row[8]]] : row[6] ? [[relations[1], row[6]], [relations[2], row[7]]] : [];
const node = row => ({ citation_offset: placement(slot(row[0])) * width, community: null, community_name: null,
  id: row[0], label: row[3], label_en: row[4], revision: Number(row[2]), type: row[1] });
const edge = (row, relation, target) => ({ _src: row[0], _tgt: target, confidence_score: 1,
  evidence_observations: relation === relations[0] ? tracks(row).map(([position, occurrence_id]) =>
    ({ occurrence_id, position, source_file: '' })) : [{ source_file: '' }], relation, source: row[0], source_file: '', target });
const byTarget = (a, b) => a[1].localeCompare(b[1]);
function* graphText(source, cut) {
  const header = { directed: true, multigraph: true, graph_format: 'engram-graph/2', graph: { community_labels: {} } };
  yield JSON.stringify(header, null, 2).slice(0, -2) + ',\n  "topology_signature": "topo/2;n=' + cut.count + ';e=' + (size * 3 / 10) + ';[';
  let separator = '';
  for (const row of rows(source)) { yield separator + '\\"' + row[0] + '\\"'; separator = ','; }
  yield ']|';
  separator = '';
  for (const row of rows(source)) for (const [relation, target] of edges(row).sort(byTarget)) {
    yield separator + JSON.stringify(JSON.stringify([row[0], target, relation])).slice(1, -1);
    separator = ';';
  }
  for (const kind of ['nodes', 'links']) {
    yield (kind === 'nodes' ? '"' : ']') + ',\n  "' + kind + '": [';
    separator = '\n';
    for (const row of rows(source)) {
      const items = kind === 'nodes' ? [node(row)] : edges(row).sort(byTarget).map(args => edge(row, ...args));
      for (const item of items) {
        yield separator + '    ' + JSON.stringify(item, null, 2).replaceAll('\n', '\n    ');
        separator = ',\n';
      }
    }
    yield '\n  ';
  }
  yield '],\n  "hyperedges": []\n}';
}
function writeGraph(cut, source) {
  let bytes = 0;
  for (const chunk of graphText(source, cut)) bytes += Buffer.byteLength(chunk);
  if (bytes > fileLimit) throw new Refusal('graph-size', 'encoded bytes ' + bytes);
  reserve(bytes + 4096, 0);
  const fd = fs.openSync(cut.file + '.graph', 'wx');
  try {
    let chunk = '';
    for (const row of graphText(source, cut)) {
      chunk += row;
      if (chunk.length >= 2 ** 20) { fs.writeFileSync(fd, chunk); chunk = ''; }
    }
    fs.writeFileSync(fd, chunk); fs.fsyncSync(fd);
  } finally { fs.closeSync(fd); }
  const dir = fs.openSync(directory, 'r');
  try { fs.fsyncSync(dir); } finally { fs.closeSync(dir); }
}
function sqliteDdl() {
  const ddl = fs.readFileSync('src/storage/sqlite.ts', 'utf8').split('export function sqliteDdlStatements()')[1].split('];')[0];
  const tables = { NODE_TABLE: 'graph_nodes', EDGE_TABLE: 'graph_edges', META_TABLE: 'graph_meta', TOMBSTONE_TABLE: 'graph_tombstones' };
  return ddl.replace(/\$\{(\w+)\}/g, (_, key) => tables[key]).split('].join("\\n"),').flatMap((part, index) =>
    index < 4 ? [[...part.matchAll(/^\s+[`"]([^"`]+)["`],?$/gm)].map(match => match[1]).join('\n')] :
      [...part.matchAll(/`([^`]+)`/g)].map(match => match[1])).join(';\n');
}
const dbFile = cut => cut.db ?? join(directory, 'projection.db');
function database(cut, driver, readOnly = false) {
  if (driver === 'node:sqlite') return new DatabaseSync(dbFile(cut), { readOnly });
  const SQLite = createRequire(import.meta.url)('better-sqlite3');
  return new SQLite(dbFile(cut), { readonly: readOnly });
}
function writeSqlite(cut, source, batch, driver) {
  const db = database(cut, driver), slug = city(cut);
  try {
    db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000');
    db.exec(sqliteDdl() + '; CREATE TABLE IF NOT EXISTS track_occurrences(city_slug,source_id,occurrence_id,target_id,position, PRIMARY KEY(city_slug,source_id,occurrence_id))');
    const insert = db.prepare('INSERT INTO graph_nodes(city_slug,id,label,type,props) VALUES (?,?,?,?,?)');
    const link = db.prepare('INSERT INTO graph_edges(city_slug,source_id,target_id,relation) VALUES (?,?,?,?)');
    const track = db.prepare('INSERT INTO track_occurrences VALUES (?,?,?,?,?)');
    for (let start = 0; start < size; start += batch) {
      reserve(Math.min(batch, size - start) * 4096, start);
      db.exec('BEGIN');
      for (let index = start; index < Math.min(start + batch, size); index += pageSlots) {
        const page = source.page(index / pageSlots);
        for (let offset = 0; offset < pageSlots; offset++) {
          const row = fields(page, offset);
          if (!row) continue;
          const { id: key, label, type, ...props } = node(row);
          insert.run(slug, key, label, type, JSON.stringify(props));
          for (const [relation, target] of edges(row)) link.run(slug, key, target, relation);
          for (const [position, occurrence, target] of tracks(row)) track.run(slug, key, occurrence, target, position);
        }
      }
      db.exec('COMMIT');
      if (cut.db) {
        reserve(0, Math.min(start + batch, size));
        reportProgress('sqlite-' + cut.number, Math.min(start + batch, size));
      }
    }
    db.prepare('INSERT INTO graph_meta(city_slug,topology_signature) VALUES (?,?)').run(slug, cut.root);
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  } finally { db.close(); }
}

async function remote(cut, url, totals) {
  const request = async (name, wrong = false) => {
    const response = await fetch(url + '/' + cut.root + '/' + name + (wrong ? '?wrong' : ''), { signal: AbortSignal.timeout(840_000) });
    if (response.headers.get('x-root') !== cut.root) {
      await response.body?.cancel();
      throw new Refusal('remote-root', 'unexpected root');
    }
    assert.equal(response.status, 200);
    totals.delayMs += delay;
    totals.waitMs += Number(response.headers.get('x-wait-ms'));
    return response;
  };
  const list = await (await request('hashes')).text();
  totals.bytes += Buffer.byteLength(list);
  const hashes = JSON.parse(list), cache = new Map();
  assert.equal(rootOf(hashes), cut.root, 'remote digest list');
  return {
    async page(number, offline = false, wrong = false) {
      if (cache.has(number)) {
        const page = cache.get(number);
        cache.delete(number); cache.set(number, page); totals.hits++;
        return page;
      }
      totals.misses++;
      if (offline) throw new Refusal('offline-miss', 'page ' + number);
      const buffer = Buffer.from(await (await request(number, wrong)).arrayBuffer());
      totals.bytes += buffer.length;
      const page = checked(buffer, hashes, number);
      cache.set(number, page);
      if (cache.size > 8) cache.delete(cache.keys().next().value);
      return page;
    },
    async verify() {
      let page = 0, pending = Buffer.alloc(0);
      for await (const chunk of (await request('inventory')).body) {
        totals.bytes += chunk.length;
        pending = Buffer.concat([pending, chunk]);
        while (pending.length >= pageBytes) {
          checkGenre(checked(pending.subarray(0, pageBytes), hashes, page++), cut);
          pending = pending.subarray(pageBytes);
          if (page % 250 === 0) reportProgress('verify-http-' + cut.number, page * pageSlots);
        }
      }
      assert.equal(page, size / pageSlots); assert.equal(pending.length, 0);
    },
    useTraffic(next) { totals = next; },
    clear: () => cache.clear(),
    close: () => cache.clear(),
  };
}
const totals = () => ({ hits: 0, misses: 0, bytes: 0, delayMs: 0, waitMs: 0 });
function checkGenre(page, cut) {
  const row = fields(page, 9);
  assert.equal(row?.[2] ?? null, cut.number === 2 ? null : String(cut.number), 'genre removal/restoration');
}
async function prepare(cut, config) {
  const start = performance.now(), traffic = totals();
  if (config.path === 'A') graphPreflight(cut.count);
  if (config.path === 'C') await (await remote(cut, config.url, traffic)).verify();
  else {
    const source = local(cut);
    try {
      for (let page = 0; page < size / pageSlots; page++) checkGenre(source.page(page), cut);
      if (config.path === 'A') writeGraph(cut, source);
      else writeSqlite(cut, source, config.batch, config.driver);
    } finally { source.close(); }
  }
  return { ms: performance.now() - start, traffic };
}
const push = (map, key, value) => {
  if (!map.has(key)) map.set(key, []);
  map.get(key).push(value);
};
function graphReader(cut) {
  const file = cut.file + '.graph';
  if (fs.statSync(file).size > fileLimit) throw new Refusal('graph-size', file);
  const graph = JSON.parse(fs.readFileSync(file, 'utf8')), nodes = new Map(), outgoing = new Map(), inbound = new Map(), occurrences = new Map();
  assert.equal(graph.graph_format, 'engram-graph/2');
  for (const node of graph.nodes) nodes.set(node.id, node);
  for (const link of graph.links) {
    push(outgoing, link.source, [link.relation, link.target]);
    if (link.relation === relations[2]) push(inbound, link.target, link.source);
    if (link.relation === relations[0]) occurrences.set(link.source, link.evidence_observations.map(obs =>
      [obs.position, obs.occurrence_id, link.target]));
  }
  return { node: key => nodes.get(key), outgoing: key => outgoing.get(key)?.sort() ?? [],
    credits: (_, hub, cursor) => (inbound.get(hub) ?? []).filter(key => key > cursor).slice(0, 20),
    tracks: key => occurrences.get(key) ?? [], close() {
      nodes.clear(); outgoing.clear(); inbound.clear(); occurrences.clear();
    } };
}
function sqliteReader(cut, driver) {
  const db = database(cut, driver, true), slug = city(cut);
  db.exec('PRAGMA busy_timeout=5000');
  assert.equal(db.prepare('SELECT topology_signature FROM graph_meta WHERE city_slug=?').get(slug)?.topology_signature, cut.root);
  const item = db.prepare('SELECT id,label,type,props FROM graph_nodes WHERE city_slug=? AND id=?');
  const outgoing = db.prepare('SELECT relation,target_id FROM graph_edges WHERE city_slug=? AND source_id=? ORDER BY relation,target_id');
  const credits = db.prepare('SELECT source_id FROM graph_edges WHERE city_slug=? AND target_id=? AND relation=? AND source_id>? ORDER BY source_id LIMIT 20');
  const tracks = db.prepare('SELECT position,occurrence_id,target_id FROM track_occurrences WHERE city_slug=? AND source_id=? ORDER BY position,occurrence_id');
  return {
    node(key) { const row = item.get(slug, key); if (row) { const { props, ...columns } = row; return { ...columns, ...JSON.parse(props) }; } },
    outgoing: key => outgoing.all(slug, key).map(Object.values),
    credits: (_, hub, cursor) => credits.all(slug, hub, relations[2], cursor).map(row => row.source_id),
    tracks: key => tracks.all(slug, key).map(Object.values), close: () => db.close(),
  };
}
async function open(cut, config, traffic) {
  const source = config.path === 'C' ? await remote(cut, config.url, traffic) : local(cut);
  const readSlot = async (index, offline) => {
    const offset = placement(index);
    return fields(await source.page(Math.floor(offset / pageSlots), offline), offset % pageSlots);
  };
  const reader = config.path === 'C' ? {
    node: async (key, offline) => slot(key) >= size ? undefined : nodeIfPresent(await readSlot(slot(key), offline)),
    outgoing: async (key, offline) => edges(await readSlot(slot(key), offline)).sort(),
    credits: async (key, hub, cursor, offline) => {
      assert.equal((await readSlot(slot(hub), offline))?.[0], hub, 'credit hub');
      const physical = placement(slot(key)), page = await source.page(Math.floor(physical / pageSlots), offline), hits = [];
      for (let offset = 1; offset < pageSlots; offset += 10) {
        const row = fields(page, offset);
        if (row?.[7] === hub && row[0] > cursor) hits.push(row[0]);
        if (hits.length === 20) break;
      }
      return hits;
    },
    tracks: async (key, offline) => tracks(await readSlot(slot(key), offline)),
    close() {},
  } : config.path === 'A' ? graphReader(cut) : sqliteReader(cut, config.driver);
  return { ...reader, cut, source, checkProjection() {
    if (config.path === 'C') return;
    for (let index = 9; index < size; index += pageSlots) {
      const actual = reader.node(id(index))?.revision ?? null;
      assert.equal(actual, cut.number === 2 ? null : cut.number, 'projected genre removal/restoration');
    }
  }, async citation(key, offline) {
    const item = await reader.node(key, offline);
    const offset = item.citation_offset / width;
    const row = fields(await source.page(Math.floor(offset / pageSlots), offline), offset % pageSlots);
    return [item.id, item.revision, row[0], Number(row[2]), row[5]];
  }, close() { reader.close(); source.close(); } };
}
const nodeIfPresent = row => row ? node(row) : undefined;

function revision(cut, index) { return cut.number === 2 && index % pageSlots >= 9 ? 1 : cut.number; }
function checkRecording(answer, index, cut) {
  const key = id(index), rev = revision(cut, index);
  assert.equal(answer?.revision, rev, 'mixed version');
  assert.deepEqual([answer.id, answer.type, answer.label, answer.label_en], [key, 'recording', 'fr-' + key + '-' + rev, 'en-' + key + '-' + rev], 'wrong answer');
}
function query(reader, which, index, offline) {
  const block = index - 1, key = id(index), pageStart = index - index % pageSlots, hub = id(pageStart + 3);
  const target = id(index + 1), rev = revision(reader.cut, index + 1);
  switch (which) {
    case 0: return [reader.node(key, offline), answer => checkRecording(answer, index, reader.cut)];
    case 1: return [reader.node(id(size), offline), answer => assert.equal(answer, undefined, 'absent slot')];
    case 2: return [reader.outgoing(key, offline), [[relations[2], hub], [relations[1], target]]];
    case 3: return [reader.credits(key, hub, id(pageStart + 191), offline), Array.from({ length: 20 }, (_, i) => id(pageStart + 201 + 10 * i))];
    case 4: return [reader.tracks(id(block), offline), ['01', '02'].map(position => [position, id(block) + ':' + position, key])];
    case 5: return [reader.citation(target, offline), [target, rev, target, rev, 'doc/' + target + '/' + rev]];
    default: throw new Error('unknown lookup');
  }
}

function histogram() { return new Map(); }
function record(hist, ms) {
  const micros = Math.ceil(ms * 1000);
  hist.set(micros, (hist.get(micros) ?? 0) + 1);
}
function percentiles(hist) {
  const ordered = [...hist].sort((a, b) => a[0] - b[0]), count = ordered.reduce((sum, row) => sum + row[1], 0);
  const quantile = fraction => {
    let rank = Math.ceil(count * fraction);
    return ordered.find(([, n]) => (rank -= n) <= 0)?.[0] / 1000 || 0;
  };
  return { count, median: quantile(0.5), p95: quantile(0.95), max: (ordered.at(-1)?.[0] ?? 0) / 1000 };
}
function worker(task, data) {
  const instance = new Worker(script, { workerData: { task, size, layout, directory, quota, freeFloor, ...data } });
  const result = new Promise((done, fail) => {
    let reply;
    instance.on('message', message => {
      if (message.step) reportProgress(message.step, message.completed, message.disk);
      else reply = message;
    });
    instance.once('error', fail);
    instance.once('exit', code => {
      if (code || !reply) fail(new Refusal('worker-exit', String(code)));
      else if (reply.error) fail(new Refusal(reply.code, reply.error));
      else done(reply.result);
    });
  });
  return { instance, result };
}
async function withDeadline(promise) {
  const controller = new AbortController();
  try {
    return await Promise.race([promise, sleep(2000, undefined, { signal: controller.signal, ref: false }).then(() => {
      throw new Refusal('lookup-timeout', '2000 ms');
    })]);
  } finally { controller.abort(); }
}

// Update 10 labels per logical page, across entity types, in one WAL transaction.
function writeIncremental(cut, driver) {
  const db = database(cut, driver), slug = city(cut), start = performance.now();
  try {
    db.exec('PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000; PRAGMA wal_autocheckpoint=0');
    const update = db.prepare("UPDATE graph_nodes SET label=label || '-updated', " +
      "props=json_set(props, '$.label_en', json_extract(props, '$.label_en') || '-updated') WHERE city_slug=? AND id=?");
    let changed = 0;
    db.exec('BEGIN IMMEDIATE');
    for (let page = 0; page < size / pageSlots; page++) {
      if (page % 100 === 0) {
        reserve(0, changed);
        reportProgress('incremental-write', changed);
      }
      const first = page * pageSlots + (page % 100) * 10;
      for (let offset = 0; offset < 10; offset++) changed += update.run(slug, id(first + offset)).changes;
    }
    assert.equal(changed, size / 100);
    reserve(0, changed);
    db.exec('COMMIT');
    const commitMs = performance.now() - start;
    const disk = footprint();
    reserve(0, changed);
    assert.equal(db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get().busy, 0);
    return { changed, commitMs, checkpointMs: performance.now() - start - commitMs, disk };
  } finally { db.close(); }
}

async function measureIncremental(reader, config) {
  const start = performance.now(), samples = histogram();
  const { instance, result } = worker('incremental', { cut: reader.cut, config });
  let outcome, failure;
  const finished = result.then(value => { outcome = value; }, error => { failure = error; });
  const check = (index, expected) => {
    const key = id(index), rev = reader.cut.number, before = performance.now();
    const { label, label_en } = reader.node(key);
    record(samples, performance.now() - before);
    const baseLabel = key + '-' + rev;
    const suffix = label.endsWith('-updated') ? '-updated' : '';
    assert.equal(label, 'fr-' + baseLabel + suffix);
    assert.equal(label_en, 'en-' + baseLabel + suffix);
    if (expected !== undefined) assert.equal(Boolean(suffix), expected);
    return Boolean(suffix);
  };
  let firstAnswerMs;
  try {
    while (!outcome && !failure) {
      if (check(1) && firstAnswerMs === undefined) firstAnswerMs = performance.now() - start;
      await sleep(5);
    }
    if (failure) throw failure;
    check(1, true);
    firstAnswerMs ??= performance.now() - start;
    const lastPage = size / pageSlots - 1;
    check(lastPage * pageSlots + (lastPage % 100) * 10 + 9, true);
    check(10, false);
    return { ...outcome, firstAnswerMs, reads: percentiles(samples) };
  } finally { await instance.terminate(); await finished; }
}

function newCut(number, path) {
  return { number, file: join(directory, 'inventory-' + number),
    db: path === 'B' ? join(directory, 'projection.db-' + number) : undefined };
}

function removeCut(cut) {
  const files = inventories(cut);
  if (cut.db) files.push(cut.db, cut.db + '-wal', cut.db + '-shm');
  for (const file of files) fs.rmSync(file, { force: true });
}
async function exercise(first, cuts, config, traffic) {
  let reader = first, candidate, switchedAt, phase, offlineMisses = 0;
  async function trace(offline = false, change) {
    const stats = classes.map(histogram), net = classes.map(histogram), round = histogram();
    let x = 27122026, completed = false;
    do {
      for (let turn = 0; turn < 100; turn++) {
        x = (Math.imul(1664525, x) + 1013904223) >>> 0;
        const index = (x % (size / 10)) * 10 + 1;
        let elapsed = 0;
        for (let which = 0; which < classes.length; which++) {
          const start = performance.now(), wait = traffic.waitMs;
          await tick();
          if (change?.error) throw change.error;
          const switched = Boolean(candidate);
          if (switched) {
            const old = reader;
            reader = candidate; candidate = undefined; old.close();
            if (config.reduced) removeCut(old.cut);
            reader.source.useTraffic?.(traffic);
            switchedAt = performance.now();
          }
          const pinned = reader;
          // Slot 1 changes on both cuts, so the first response proves the new revision.
          const lookup = switched ? 0 : which;
          const [pending, expected] = query(pinned, lookup, switched ? 1 : index, offline);
          let answer, missing = false;
          try { answer = config.path === 'C' ? await withDeadline(pending) : await pending; }
          catch (error) {
            if (!offline || error.code !== 'offline-miss') throw error;
            missing = true; offlineMisses++;
          }
          const ms = performance.now() - start;
          if (ms > 2000) throw new Refusal('lookup-timeout', String(ms));
          if (!missing) {
            if (typeof expected === 'function') expected(answer);
            else assert.deepEqual(answer, expected, classes[which] + ' / ' + index);
            if (change && completed === false && pinned.cut === change.cut) {
              completed = true; change.firstAnswerMs = performance.now() - change.start;
            }
          }
          record(stats[lookup], ms); record(net[lookup], Math.max(0, ms - (traffic.waitMs - wait))); elapsed += ms;
          // End overlap after the first verified new answer. A fresh trace follows it.
          if (completed) break;
        }
        record(round, elapsed);
        if (completed) break;
      }
    } while (change && !completed);
    return { classes: Object.fromEntries(classes.map((key, i) => [key, { ...percentiles(stats[i]), lessServerWait: percentiles(net[i]) }])),
      round: change ? undefined : percentiles(round), offlineMisses };
  }
  async function refresh(cut, config) {
    const change = { cut, start: performance.now() }, { instance, result } = worker('prepare', { cut, config });
    const deadline = setTimeout(() => {
      change.error = new Refusal('prep-timeout', '840000 ms'); void instance.terminate();
    }, 840_000);
    const preparation = result.then(async result => {
      change.preparation = result;
      change.openTraffic = totals();
      candidate = await open(cut, config, change.openTraffic);
      candidate.checkProjection();
      if (performance.now() - change.start > 840_000) throw new Refusal('prep-timeout', '840000 ms');
      clearTimeout(deadline);
    }).catch(error => { change.error ??= error; });
    try {
      const overlap = await trace(false, change);
      const post = await trace();
      return { overlap, post, preparation: change.preparation, openTraffic: change.openTraffic, switchMs: switchedAt - change.start,
        firstAnswerMs: change.firstAnswerMs, freshnessMs: 60_000 + change.firstAnswerMs };
    } finally { clearTimeout(deadline); await instance.terminate(); await preparation; }
  }
  try {
    reader.checkProjection();
    phase = 'rest-1';
    if (config.reduced) reportProgress(phase, 0);
    process.send({ phase, result: await trace() });
    for (const number of [2, 3]) {
      if (config.reduced) reportProgress('inventory-' + number, 0);
      const cut = config.reduced ? await worker('inventory', { cut: newCut(number, config.path), progress: true }).result : cuts[number - 1];
      if (config.reduced) {
        const registered = once(process, 'message');
        process.send({ phase: 'inventory', cut });
        await registered;
        reportProgress('prepare-' + number, 0);
      }
      phase = 'update-' + cut.number; process.send({ phase, result: await refresh(cut, config) });
      phase = 'rest-' + cut.number;
      if (config.reduced) reportProgress(phase, 0);
      process.send({ phase, result: await trace() });
    }
    phase = 'offline';
    if (config.reduced) reportProgress(phase, 0);
    const offline = await trace(true);
    if (config.path === 'C') {
      reader.source.clear();
      for (let page = 0; page < 9; page++) await reader.source.page(page);
      await assert.rejects(reader.source.page(0, true), { code: 'offline-miss' });
      await assert.rejects(reader.source.page(0, false, true), { code: 'remote-root' });
    }
    process.send({ phase, result: offline, traffic });
    if (config.reduced && config.path === 'B') {
      reportProgress('incremental', 0);
      process.send({ phase: 'incremental', result: await measureIncremental(reader, config) });
    }
  } finally { candidate?.close(); reader.close(); }
}

async function child(config) {
  ({ size, layout, directory, quota, freeFloor } = config);
  if (config.reduced) reportProgress = (step, completed, disk = footprint()) => process.send({ phase: 'progress', step, completed, disk });
  const { cuts } = config, traffic = totals();
  if (config.role === 'build') return process.send({ phase: 'build', result: await prepare(cuts[0], config) });
  const reader = await open(cuts[0], config, traffic);
  try {
    let answer = await reader.node(id(1));
    if (config.fault === 'wrong') answer = { ...answer, label: '?' };
    if (config.fault === 'mixed') answer = { ...answer, revision: 3 };
    checkRecording(answer, 1, cuts[0]); process.send({ phase: 'start', traffic: { ...traffic } });
    if (config.role === 'run') await exercise(reader, cuts, config, traffic);
    else reader.close();
  } catch (error) { if (config.role !== 'run' || config.fault) reader.close(); throw error; }
}

function serve(cuts, traffic, reduced) {
  const server = createServer(async (request, response) => {
    const [path, probe] = request.url.split('?'), [, root, name] = path.split('/');
    const cut = cuts.find(cut => cut.root === root);
    if (!cut || !/^(hashes|inventory|\d+)$/.test(name) || Number(name) >= size / pageSlots) {
      response.writeHead(404).end(); return;
    }
    const start = performance.now();
    await sleep(delay);
    if (response.destroyed) return;
    if (reduced && probe === 'wrong') { response.writeHead(200, { 'x-root': 'wrong-root' }).end(); return; }
    const source = probe === 'wrong' ? cuts[0] : cut;
    const file = name === 'hashes' ? source.file + '.hashes' : source.file;
    const range = /^\d+$/.test(name) ? { start: Number(name) * pageBytes, end: (Number(name) + 1) * pageBytes - 1 } : {};
    const wait = performance.now() - start;
    traffic.responses++; traffic.waitMs += wait;
    response.writeHead(200, { 'x-root': source.root, 'x-wait-ms': String(wait),
      'content-type': name === 'hashes' ? 'application/json' : 'application/octet-stream' });
    const stream = fs.createReadStream(file, range);
    stream.on('data', chunk => { traffic.bytes += chunk.length; });
    stream.on('error', error => response.destroy(error));
    response.on('close', () => stream.destroy());
    stream.pipe(response);
  });
  return server.listen(0, '127.0.0.1');
}
const optional = file => { try { return fs.readFileSync(file, 'utf8').trim(); } catch { return null; } };
function selectDriver() {
  try {
    const require = createRequire(import.meta.url), SQLite = require('better-sqlite3');
    const db = new SQLite(':memory:');
    try { return { driver: 'better-sqlite3', sqlite: db.prepare('SELECT sqlite_version() v').get().v, module: require.resolve('better-sqlite3') }; }
    finally { db.close(); }
  } catch (error) {
    if (!['MODULE_NOT_FOUND', 'ERR_DLOPEN_FAILED'].includes(error.code) && !error.message.includes('Could not locate the bindings')) throw error;
    const db = new DatabaseSync(':memory:');
    try { return { driver: 'node:sqlite', sqlite: db.prepare('SELECT sqlite_version() v').get().v, fallback: error.message.split('\n')[0] }; }
    finally { db.close(); }
  }
}

const markerKind = 'engram-knowledge-bench-v1';
const bootId = () => fs.readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim();
function processStart(pid) {
  let stat;
  try { stat = fs.readFileSync('/proc/' + pid + '/stat', 'utf8'); }
  catch (error) { if (['ENOENT', 'ESRCH'].includes(error.code)) return null; throw error; }
  const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
  return fields[0] === 'Z' ? null : fields[19];
}
function cleanLeftovers(emit) {
  if (!fs.existsSync(base)) return;
  const boot = bootId();
  for (const entry of fs.readdirSync(base, { withFileTypes: true })) {
    if (!entry.isDirectory() || !/^knowledge-bench-[A-Za-z0-9]{6}$/.test(entry.name)) continue;
    const path = join(base, entry.name), marker = join(path, 'owner');
    if (!fs.lstatSync(marker, { throwIfNoEntry: false })?.isFile()) continue;
    let owner;
    try { owner = JSON.parse(fs.readFileSync(marker, 'utf8')); }
    catch (error) { if (error instanceof SyntaxError || error.code === 'ENOENT') continue; throw error; }
    if (owner?.kind !== markerKind || typeof owner.boot !== 'string' || !Array.isArray(owner.processes) ||
      owner.processes.length < 1 || owner.processes.length > 2 || !owner.processes.every(identity =>
        Number.isSafeInteger(identity?.pid) && identity.pid > 0 && /^\d+$/.test(identity.start))) continue;
    if (owner.boot === boot && owner.processes.some(({ pid, start }) => processStart(pid) === start)) {
      emit({ event: 'cleanup-skipped', path, reason: 'live-process' });
      continue;
    }
    fs.rmSync(path, { recursive: true, force: true });
    emit({ event: 'leftover-removed', path });
  }
}

export async function runBench(options) {
  size = options.size; quota = options.quota ?? productLimit; freeFloor = options.freeFloor ?? defaultFreeFloor;
  const timeLimitMs = options.timeLimitMs ?? defaultTimeLimit, started = performance.now();
  const trials = options.trials ?? (options.test || options.reduced ? 1 : 3);
  directory = undefined;
  const emit = (event, data = {}) => options.emit({ event, size, ...data });
  const abort = new AbortController(), signal = abort.signal;
  const interrupt = () => abort.abort(new Refusal('interrupted', 'SIGINT or SIGTERM'));
  process.on('SIGINT', interrupt); process.on('SIGTERM', interrupt);
  let root, owner, active, peak, server, failure, limitError, maxDisk = 0;
  let lastProgress = { step: 'host-preflight' };
  function sampleDisk(disk) {
    if (peak) peak.disk = Math.max(peak.disk, disk);
    maxDisk = Math.max(maxDisk, disk);
  }
  function progress(step, completed, disk = root ? footprint() : 0) {
    lastProgress = { step, completed };
    sampleDisk(disk);
    emit('progress', { layout, ...lastProgress, disk, elapsedMs: Math.round(performance.now() - started) });
  }
  reportProgress = progress;
  function mark(pid) {
    const processes = pid ? [...owner.processes, { pid, start: processStart(pid) }] : owner.processes;
    const temp = join(root, 'owner.next');
    fs.writeFileSync(temp, JSON.stringify({ ...owner, processes }));
    fs.renameSync(temp, join(root, 'owner'));
  }
  function monitor() {
    const pids = [process.pid, active?.pid].filter(Boolean);
    const sum = key => pids.reduce((total, pid) => {
      try { return total + (readNumber('/proc/' + pid + '/status', key) || 0) * 1024; }
      catch (error) { if (error.code !== 'ENOENT' && error.code !== 'ESRCH') throw error; return total; }
    }, 0);
    const disk = root ? footprint() : 0, rss = sum('VmRSS'), swap = sum('VmSwap');
    sampleDisk(disk);
    resources();
    if (peak) {
      peak.rss = Math.max(peak.rss, rss); peak.swap = Math.max(peak.swap, swap);
      if (swap || rss > peak.rssLimit) throw new Refusal('memory', JSON.stringify(peak));
    }
    if (disk > quota) throw new Refusal('quota', JSON.stringify({ disk, quota }));
  }
  async function launch(config, receive) {
    signal.throwIfAborted();
    const start = performance.now();
    active = fork(script, ['--child', String(size)], { stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
    const terminate = () => active?.kill('SIGKILL');
    signal.addEventListener('abort', terminate, { once: true });
    let error;
    active.on('message', message => {
      if (message.error) error = new Refusal(message.code, message.error);
      else if (message.phase === 'progress') progress(message.step, message.completed, message.disk);
      else {
        if (message.phase === 'incremental') sampleDisk(message.result.disk);
        receive(message, performance.now() - start);
        if (message.phase === 'inventory') active.send('registered');
      }
    });
    const exit = once(active, 'exit');
    try {
      mark(active.pid);
      active.send({ size, layout, directory, quota, freeFloor, ...config });
      const [code, killed] = await exit;
      signal.throwIfAborted();
      if (limitError) throw limitError;
      if (error) throw error;
      if (code !== 0) throw new Refusal('child-exit', String(killed ?? code));
    } finally {
      if (active.exitCode === null && active.signalCode === null) { terminate(); await exit; }
      signal.removeEventListener('abort', terminate); active = undefined;
    }
  }
  const monitorTimer = setInterval(() => {
    try { monitor(); } catch (error) {
      if (!options.reduced && active && peak && ['memory', 'quota'].includes(error.code)) {
        limitError ??= error;
        active.kill('SIGKILL');
      } else abort.abort(error);
    }
  }, 100).unref();
  const deadline = setTimeout(() => abort.abort(new Refusal('time-limit', JSON.stringify({ timeLimitMs, ...lastProgress }))), timeLimitMs).unref();
  const heartbeat = setInterval(() => progress(lastProgress.step, lastProgress.completed), 10_000).unref();
  async function inventory(cut) {
    signal.throwIfAborted();
    progress('inventory-' + cut.number, 0);
    const { instance, result } = worker('inventory', { cut, progress: options.reduced });
    const cancel = () => { void instance.terminate(); };
    signal.addEventListener('abort', cancel, { once: true });
    try { return await result; }
    finally { signal.removeEventListener('abort', cancel); }
  }
  try {
    if (options.reduced) {
      // Per entity: two fixed-width inventories, two SQLite versions (~430 B each at scale), and 50 B of WAL margin.
      emit('plan', { matrix: 'reduced', trials, expectedPeakBytes: size * (2 * width + 860 + 50),
        freeFloorBytes: freeFloor, quotaBytes: quota, timeLimitMs, productThresholdBytes: productLimit });
      try { graphPreflight(size); emit('preflight', { path: 'A', status: 'passed', selected: false }); }
      catch (error) { emit('refusal', { path: 'A', status: 'preflight', code: error.code, detail: error.message }); }
    }
    fs.mkdirSync(base, { recursive: true });
    const initial = resources(), until = performance.now() + 600_000;
    while (loadavg()[0] > 24 && performance.now() < until && !options.test) {
      await sleep(1000, undefined, { signal }); resources();
    }
    signal.throwIfAborted();
    const driver = selectDriver(), sources = verifySources();
    emit('machine', { ...driver, sources, sourceCommit: process.env.BENCH_COMMIT, script: digest(fs.readFileSync(script)),
      node: process.version, linux: release(), cpu: cpus()[0]?.model, cores: cpus().length,
      filesystemMagic: fs.statfsSync('.').type.toString(16), load: loadavg(), initial, seed: 27122026,
      governor: optional('/sys/devices/system/cpu/cpu0/cpufreq/scaling_governor'), power: optional('/sys/firmware/acpi/platform_profile'),
      imposedServerDelayMs: delay });
    root = directory = fs.mkdtempSync(join(base, 'knowledge-bench-'));
    owner = { kind: markerKind, boot: bootId(), processes: [{ pid: process.pid, start: processStart(process.pid) }] };
    mark();
    emit('workspace', { path: root });
    for (layout of options.test || options.reduced ? ['spread'] : ['near', 'spread']) {
      const cuts = [];
      if (!options.reduced) {
        for (const number of [1, 2, 3]) cuts.push(await inventory(newCut(number)));
        emit('inventories', { layout, cuts: cuts.map(({ file, ...cut }) => cut) });
      }
      const serverTraffic = { responses: 0, waitMs: 0, bytes: 0 };
      server = serve(cuts, serverTraffic, options.reduced);
      await once(server, 'listening');
      const url = 'http://127.0.0.1:' + server.address().port;
      for (let trial = 0; trial < trials; trial++) {
        const paths = options.reduced ? ['B', 'C'] : options.test ? [options.path ?? 'A'] : ['A', 'B', 'C'];
        const rotation = trial % paths.length;
        for (const path of [...paths.slice(rotation), ...paths.slice(0, rotation)]) {
          for (const batch of path === 'B' ? options.reduced ? [50_000] : [1000, 50_000] : [null]) {
            const tags = { layout, trial: trial + 1, path, batch }, startingTraffic = { ...serverTraffic };
            const log = (event, details) => emit(event, { ...tags, ...details });
            const config = { path, batch, driver: driver.driver, cuts, url, fault: options.fault, reduced: options.reduced };
            peak = { disk: footprint(), rss: 0, swap: 0, rssLimit: Math.min(12e9, initial.available - 4e9) };
            log('trial', { load: loadavg() });
            try {
              if (options.reduced) {
                cuts.push(await inventory(newCut(1, path)));
                const { file, db, ...cut } = cuts[0];
                log('inventory', { cut });
                progress('build-' + path, 0);
              }
              await launch({ ...config, role: 'build' }, message => log(message.phase, { result: message.result }));
              for (let start = 1; start <= (options.test ? 1 : 5); start++) {
                if (options.reduced) progress('start-' + path + '-' + start, 0);
                await launch({ ...config, role: start === 5 || options.test ? 'run' : 'start' }, (message, ms) => {
                  const { phase, ...data } = message;
                  if (phase === 'inventory') {
                    cuts.push(data.cut);
                    const { file, db, ...cut } = data.cut;
                    log(phase, { cut });
                    return;
                  }
                  lastProgress = { step: phase };
                  log(phase, { ...data, ...(phase === 'start' ? { start, ms } : {}) });
                });
              }
              monitor();
              log('complete', { ...peak, ...(options.reduced ? productDisk(peak.disk) : {}), steadyDisk: footprint(), load: loadavg(),
                server: Object.fromEntries(Object.entries(serverTraffic).map(([key, value]) => [key, value - startingTraffic[key]])) });
            } catch (error) {
              failure = error;
              log('refusal', { code: error.code ?? 'failure', detail: error.message, ...peak });
              if (signal.aborted || options.test || (options.reduced && ['quota', 'memory', 'free-floor', 'host-floor'].includes(error.code))) throw error;
            } finally {
              peak = undefined; limitError = undefined;
              if (options.reduced) for (const cut of cuts.splice(0)) removeCut(cut);
              for (const name of fs.readdirSync(root)) {
                if (name.endsWith('.graph') || name.startsWith('projection.db')) fs.rmSync(join(root, name), { force: true });
              }
            }
          }
        }
      }
      server.closeAllConnections(); await new Promise(done => server.close(done)); server = undefined;
      for (const cut of cuts) for (const file of inventories(cut)) fs.unlinkSync(file);
    }
  } catch (error) {
    failure = signal.aborted ? signal.reason : error;
    emit('stopped', { code: failure.code ?? 'failure', detail: failure.message });
  } finally {
    clearInterval(monitorTimer);
    clearInterval(heartbeat);
    clearTimeout(deadline);
    if (server) { server.closeAllConnections(); await new Promise(done => server.close(done)); }
    if (root) fs.rmSync(root, { recursive: true });
    process.removeListener('SIGINT', interrupt); process.removeListener('SIGTERM', interrupt);
    directory = undefined;
    reportProgress = () => {};
    if (options.reduced || options.quota !== undefined) emit('summary', { peakDiskBytes: maxDisk, ...productDisk(maxDisk),
      elapsedMs: Math.round(performance.now() - started), status: failure?.code ?? (failure ? 'failure' : 'complete') });
    emit('cleaned', { path: root });
  }
  return failure?.code ?? (failure ? 'failure' : null);
}

function errorMessage(error) { return { error: error.message, code: error.code }; }

const usage = 'Usage: node tests/knowledge-bench.mjs --size {10000|100000|1000000|10000000} ' +
  '[--reduced] [--trials N] [--quota-gb GB] [--free-floor-gb GB] [--time-limit-seconds S]\n' +
  '       node tests/knowledge-bench.mjs --cleanup';
function cliOptions() {
  const { values } = parseArgs({ options: {
    size: { type: 'string' }, reduced: { type: 'boolean' }, trials: { type: 'string' },
    'quota-gb': { type: 'string' }, 'free-floor-gb': { type: 'string' }, 'time-limit-seconds': { type: 'string' },
    cleanup: { type: 'boolean' }, help: { type: 'boolean' },
  } });
  if (values.help) return { help: true };
  if (values.cleanup && Object.keys(values).length === 1) return { cleanup: true };
  const size = Number(values.size);
  if (values.cleanup || ![10_000, 100_000, 1_000_000, 10_000_000].includes(size)) throw new Error('Select a supported --size or --cleanup');
  function number(name, factor, min, max = Number.MAX_SAFE_INTEGER) {
    if (values[name] === undefined) return undefined;
    const value = Number(values[name]) * factor;
    if (!values[name].trim() || !Number.isSafeInteger(value) || value < min || value > max) throw new Error('Invalid --' + name);
    return value;
  }
  return { size, reduced: values.reduced, trials: number('trials', 1, 1), quota: number('quota-gb', 1e9, 1),
    freeFloor: number('free-floor-gb', 1e9, 0), timeLimitMs: number('time-limit-seconds', 1000, 1, defaultTimeLimit) };
}

if (!isMainThread) {
  ({ directory, quota, freeFloor } = workerData);
  try {
    const { task, cut, config, progress } = workerData;
    if (progress || config?.reduced) reportProgress = (step, completed) => parentPort.postMessage({ step, completed, disk: footprint() });
    const result = task === 'inventory' ? buildInventory(cut) : task === 'incremental' ? writeIncremental(cut, config.driver) : await prepare(cut, config);
    parentPort.postMessage({ result });
  } catch (error) { parentPort.postMessage(errorMessage(error)); }
} else if (process.argv[1] && resolve(process.argv[1]) === script) {
  if (process.argv[2] === '--child' && process.send) {
    const orphan = () => process.exit(1);
    process.on('disconnect', orphan);
    try { await child((await once(process, 'message'))[0]); }
    catch (error) { if (process.connected) process.send(errorMessage(error)); process.exitCode = 1; }
    process.removeListener('disconnect', orphan);
    process.disconnect();
  } else {
    let options;
    try { options = cliOptions(); }
    catch (error) { console.error(error.message + '\n' + usage); process.exitCode = 2; }
    const emit = row => console.log(JSON.stringify(row));
    if (options?.help) console.log(usage);
    else if (options?.cleanup) cleanLeftovers(emit);
    else if (options && await runBench({ ...options, emit })) process.exitCode = 1;
  }
}
