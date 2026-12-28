import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { runBench } from './knowledge-bench.mjs';

async function scenario(options, expectedCode, expectedDetail) {
  const events = [];
  const result = await runBench({
    size: 10_000, test: true, ...options,
    emit(event) {
      events.push(event);
      if (options.interrupt && event.event === 'trial') setTimeout(() => process.kill(process.pid, 'SIGINT'), 10);
    },
  });
  assert.equal(result, expectedCode, JSON.stringify(events.slice(-3)));
  if (expectedDetail) assert.ok(events.some(event => event.detail?.includes(expectedDetail)), expectedDetail);
  const workspace = events.find(event => event.event === 'workspace')?.path;
  assert.ok(workspace);
  assert.equal(existsSync(workspace), false, 'work directory removed');
  assert.equal(events.at(-1).event, 'cleaned');
  return events;
}

await scenario({ fault: 'wrong' }, 'ERR_ASSERTION', 'wrong answer');
await scenario({ fault: 'mixed' }, 'ERR_ASSERTION', 'mixed version');
await scenario({ quota: 64_000 }, 'quota', 'lastCompleted');
await scenario({ reduced: true, quota: 4_000_000 }, 'quota', 'lastCompleted');
await scenario({ reduced: true, timeLimitMs: 500 }, 'time-limit', 'timeLimitMs');
await scenario({ interrupt: true }, 'interrupted', 'SIGINT');
for (const path of ['A', 'B']) {
  const events = await scenario({ path }, null);
  assert.ok(events.some(event => event.event === 'update-3' && event.result.firstAnswerMs > 0));
  assert.ok(events.every(event => event.event !== 'offline' || event.result.offlineMisses === 0));
}
console.log('Knowledge benchmark tests passed');
