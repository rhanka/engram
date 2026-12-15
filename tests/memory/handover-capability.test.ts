import { expect, test } from 'vitest';
import * as memoryTools from '../../src/memory-tools/index.js';

test('unprovenCapabilityCannotEnableLiveHandover', () => {
  const { canEnableLiveHandover, HANDOVER_CAPABILITY_STATEMENT_V1, receiptEstablishesAdmission } = memoryTools;
  expect(canEnableLiveHandover).toBeTypeOf('function');
  expect(canEnableLiveHandover(['journal-replay', 'currentness-rewind'])).toEqual({ ok: true });
  expect(canEnableLiveHandover(['journal-replay', 'provenance', 'unlisted'])).toEqual({
    ok: false, unproven: ['provenance'], unknown: ['unlisted'],
  });
  for (const input of [[], null, {}, 'journal-replay', ['journal-replay', 1], Array(1)]) {
    expect(Reflect.apply(canEnableLiveHandover, undefined, [input])).toMatchObject({ ok: false });
  }

  const { items, format } = HANDOVER_CAPABILITY_STATEMENT_V1;
  expect(format).toBe('engram.handover-capability/v1');
  expect(items).toHaveLength(10);
  expect(new Set(items.map(({ id }) => id)).size).toBe(10);
  expect(items.filter(({ status }) => status === 'supported').map(({ id }) => id))
    .toEqual(['journal-replay', 'currentness-rewind']);
  expect(Object.isFrozen(HANDOVER_CAPABILITY_STATEMENT_V1)).toBe(true);
  expect(Object.isFrozen(items)).toBe(true);
  for (const item of items) {
    expect(Object.isFrozen(item)).toBe(true);
    expect(Object.isFrozen(item.evidence)).toBe(true);
  }
  expect(receiptEstablishesAdmission).toBe(false);
});
