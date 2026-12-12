// Arrow IPC FlatBuffers enum values, held locally so no static apache-arrow import reaches the CLI bundle.
// The values are frozen by the Arrow IPC format (format/Schema.fbs, format/Message.fbs), not by the package
// version: apache-arrow is an optional peer (PD-09), so a static `apache-arrow/fb/*` import would refuse to
// link in a consumer that did not install it. `tests/corpus/commands.test.ts` pins every member used here
// against the installed `apache-arrow/fb/*` modules, so a drift cannot pass silently.
export const Endianness = { Little: 0, Big: 1 } as const;
export const MetadataVersion = { V1: 0, V2: 1, V3: 2, V4: 3, V5: 4 } as const;
export const Precision = { HALF: 0, SINGLE: 1, DOUBLE: 2 } as const;
export const Type = { NONE: 0, Int: 2, FloatingPoint: 3, Binary: 4, Utf8: 5, FixedSizeBinary: 15 } as const;
export const MessageHeader = { NONE: 0, Schema: 1, DictionaryBatch: 2, RecordBatch: 3 } as const;
