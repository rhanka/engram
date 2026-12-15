import { decode } from "./decode.js";
import { writeMessage } from "./encode.js";
import { closed, unwrap, type CodecOptions, type MessageResult } from "./codec-types.js";

export function canon(bytes: Uint8Array, options: CodecOptions): MessageResult<Uint8Array> {
  return closed(() => unwrap(writeMessage(unwrap(decode(bytes, options)), options)));
}
