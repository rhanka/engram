import type { DeclarationRecord, RefstdFailure } from "./record.js";

type MessageError =
  | RefstdFailure["code"]
  | "refstd-xml-invalid"
  | "refstd-codec-invalid"
  | "refstd-element-unknown"
  | "refstd-attribute-invalid"
  | "refstd-content-invalid"
  | "refstd-namespace-invalid"
  | "refstd-match-limit"
  | "refstd-datatype-unsupported"
  | "refstd-datatype-invalid"
  | "refstd-facet-unsupported"
  | "refstd-lexical-invalid";

export type MessageFailure = { readonly ok: false; readonly code: MessageError; readonly message: string; readonly path?: string };
export type MessageResult<T> = { readonly ok: true; readonly value: T } | MessageFailure;

export interface CodecOptions {
  readonly records: readonly DeclarationRecord[];
  readonly rootPath: string;
  /** Registry order. Use explicit prefixes so unqualified names and QNames stay unqualified. */
  readonly namespaces: readonly { readonly uri: string; readonly prefix: string }[];
  /** Declaration paths whose reviewed disposition carries the subtree. */
  readonly carried?: readonly string[];
  /** Supply N5a's canonValue. */
  readonly canonValue: (datatype: string, value: string, options: {
    readonly typePath: string;
    readonly nsBindings: Readonly<Record<string, string>>;
    readonly enumValues?: readonly string[];
  }) => MessageResult<string>;
}

export interface QNameValue { readonly qname: string }
export type MessageValue = string | QNameValue;
export interface MessageAttribute {
  readonly name: string;
  readonly value: MessageValue;
}
export interface MessageElement {
  readonly path: string;
  /** Expanded name, including braces for the empty namespace. */
  readonly name: string;
  readonly carried: boolean;
  readonly attributes: readonly MessageAttribute[];
  readonly children: readonly (MessageElement | MessageValue)[];
}

export function reject(code: MessageError, message: string, path?: string): never {
  const failure: MessageFailure = path === undefined ? { ok: false, code, message } : { ok: false, code, message, path };
  throw new CodecFailure(failure);
}

class CodecFailure {
  constructor(readonly result: MessageFailure) {}
}

export function closed<T>(run: () => T): MessageResult<T> {
  try {
    return { ok: true, value: run() };
  } catch (error) {
    return error instanceof CodecFailure ? error.result :
      { ok: false, code: "refstd-codec-invalid", message: "Invalid message or codec options" };
  }
}

export function unwrap<T>(result: MessageResult<T>): T {
  if (!result.ok) throw new CodecFailure(result);
  return result.value;
}
