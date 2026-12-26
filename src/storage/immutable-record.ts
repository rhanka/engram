// A recorded identity can only be replayed with the same canonical digest.
export function findImmutableRecord<Entry>(
  record: Entry | undefined,
  expectedDigest: string,
  digestOf: (record: Entry) => string,
  conflict: () => never,
): Entry | undefined {
  if (record !== undefined && digestOf(record) !== expectedDigest) conflict();
  return record;
}
