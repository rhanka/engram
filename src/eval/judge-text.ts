// Shared §1.3 well-formed text guards for src/eval (SPEC_EVAL_JUDGE_EXT_V1_1.r3 §1.3: no invalid Unicode, no trimming
// or repair). One definition per predicate; adapters import these instead of holding private copies.
// String.prototype.isWellFormed ships with Node >= 20 (package.json engines.node is ">=20"). It is captured once so a
// caller-replaced prototype method cannot change the verdict, and typed locally because the TS lib target predates es2024.
const stringIsWellFormed = (String.prototype as unknown as { isWellFormed(this: string): boolean }).isWellFormed;

/** A string with no lone UTF-16 surrogate. */
export const isWellFormed = (v: unknown): v is string => typeof v === "string" && stringIsWellFormed.call(v);
/** A well-formed string with at least one non-whitespace character. */
export const isNonBlank = (v: unknown): v is string => isWellFormed(v) && v.trim().length > 0;
/** A well-formed, non-blank string without leading or trailing whitespace. */
export const isTrimmed = (v: unknown): v is string => isNonBlank(v) && v === v.trim();
