import { invalid, isRecord, missing, refuse, unknownFields } from "./check-internal.js";
import { readComposition, type CheckedComposition } from "./composition-read.js";
import type { CodecDiagnostic, CodecRequest, CompositionPin, PptxRequest, Refused } from "./port.js";
import { PIN_MEMBERS, PPTX_REQUIRED } from "./request-deck-schema.js";
import { readThemePin, ThemeFailure } from "./theme-pin.js";

export type CheckedRequest =
  | { readonly status: "ok"; readonly request: CodecRequest; readonly composition?: never }
  | { readonly status: "ok"; readonly request: PptxRequest; readonly composition: CheckedComposition }
  | Refused;

function publicPath(diagnostic: CodecDiagnostic): CodecDiagnostic {
  const path = diagnostic.path!;
  return {
    ...diagnostic,
    path: diagnostic.code === "codec-contract-unsupported"
      ? "compositionPin" + path.slice("$.pin".length)
      : "composition" + path.slice(1),
  };
}

/** Finish the common walk on the detached tree. Leave registry selection to export. */
export function checkDeck(value: Record<string, unknown>, diagnostics: CodecDiagnostic[]): CheckedRequest {
  if (value.codec !== "pptx") {
    for (const key of PPTX_REQUIRED) {
      if (Object.hasOwn(value, key)) diagnostics.push(invalid(key, "only PPTX accepts deck inputs"));
    }
    if (diagnostics.length) return refuse(diagnostics);
    return { status: "ok", request: value as unknown as CodecRequest };
  }

  for (const key of PPTX_REQUIRED) {
    if (value[key] === undefined) diagnostics.push(missing(key, key + " is required"));
  }
  if (diagnostics.length) return refuse(diagnostics);

  if (value.locale !== "fr" && value.locale !== "en") diagnostics.push(invalid("locale", "expected fr or en"));
  try {
    readThemePin(value.themePin);
  } catch (error) {
    if (!(error instanceof ThemeFailure)) throw error;
    diagnostics.push(error.diagnostic);
  }

  const pin = value.compositionPin;
  if (!isRecord(pin)) diagnostics.push(invalid("compositionPin", "expected a Focus pin"));
  else {
    unknownFields(pin, PIN_MEMBERS, "compositionPin", diagnostics);
    for (const key of PIN_MEMBERS) {
      if (pin[key] === undefined) diagnostics.push(missing("compositionPin." + key, key + " is required"));
    }
  }
  if (diagnostics.length) return refuse(diagnostics);

  const composition = readComposition(value.composition, pin as CompositionPin, "request");
  if (composition.status === "refused") return refuse(composition.diagnostics.map(publicPath));
  return { status: "ok", request: value as unknown as PptxRequest, composition };
}
