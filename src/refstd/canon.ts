import { decodeMessage } from "./decode.js";
import { writeMessage } from "./encode.js";
import { closed, unwrap, type CodecOptions, type MessageResult } from "./codec-types.js";
import { snapshotOptions } from "./codec-names.js";

export function canon(bytes: Uint8Array, options: CodecOptions): MessageResult<Uint8Array> {
  return closed(() => {
    const snapshot = snapshotOptions(options);
    return unwrap(writeMessage(unwrap(decodeMessage(bytes, snapshot)), snapshot));
  });
}
