// Fixture shapes: one entry and one archive, both overridable field by field.
export interface RawFixtureEntry {
  readonly nameBytes: Uint8Array;
  readonly compressed: Uint8Array;
  readonly uncompressedSize: number;
  readonly crc32: number;
  readonly method: number;
  readonly cdFlags?: number;
  readonly lfhFlags?: number;
  readonly lfhMethod?: number;
  readonly lfhCrc?: number;
  readonly lfhCompSize?: number;
  readonly lfhUncompSize?: number;
  readonly lfhNameBytes?: Uint8Array;
  readonly diskStart?: number;
  /** ZIP64 sizes and offset: every 32-bit size field is the sentinel. */
  readonly zip64Entry?: boolean;
  /** ZIP64 offset only: the sizes stay 32-bit, the local-header offset is sentinel. */
  readonly zip64OffsetOnly?: boolean;
  /** Replaces the generated ZIP64 central extra field. */
  readonly cdExtra?: Uint8Array;
  /** Appended after the generated central extra field. */
  readonly appendCdExtra?: Uint8Array;
  /** Appended after the generated local extra field. */
  readonly appendLocalExtra?: Uint8Array;
  readonly dataDescriptor?: "signed" | "unsigned" | "zip64-signed" | "zip64-unsigned" | "corrupt";
  readonly overrideLocalOffset?: number;
}

export interface RawZipOptions {
  readonly prefixJunk?: Uint8Array;
  readonly eocdDisk?: number;
  readonly eocdCdDisk?: number;
  readonly eocdDiskEntries?: number;
  readonly eocdTotalEntries?: number;
  /** Overrides the legacy 32-bit directory size and offset (sentinel when ZIP64). */
  readonly eocdCdSize?: number;
  readonly eocdCdOffset?: number;
  readonly zip64Archive?: boolean;
  readonly omitLocator?: boolean;
  readonly zip64LocatorDisk?: number;
  readonly zip64LocatorTotalDisks?: number;
  readonly zip64EocdDisk?: number;
  readonly zip64EocdCdDisk?: number;
  /** Counts accept a bigint so a value above `Number.MAX_SAFE_INTEGER` is expressible. */
  readonly zip64EocdDiskEntries?: number | bigint;
  readonly zip64EocdTotalEntries?: number | bigint;
  readonly zip64EocdCdSize?: number;
  readonly zip64EocdCdOffset?: number;
  readonly zip64EocdRecSize?: number;
}
