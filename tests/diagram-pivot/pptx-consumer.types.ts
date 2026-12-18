import {
  createFileImporter, exportFiles, FOCUS_COMPOSITION_PIN, importFile, PPTX_DESCRIPTOR, PPTX_ID,
  PPTX_THEME_PINS, type CodecPort, type CompositionPin, type PptxRequest, type ThemePin,
} from "@sentropic/engram/codecs";

const themePin: ThemePin = PPTX_THEME_PINS[0]!;
const compositionPin: CompositionPin = FOCUS_COMPOSITION_PIN;
const diagrams = { A: { envelope: {}, ranks: [], frame: "slide-16:9", shapes: {} } };
const request: PptxRequest = {
  codec: PPTX_ID, themePin, compositionPin, diagrams, locale: "fr",
  composition: { pages: [{ id: "one", role: "diagram",
    blocks: [{ kind: "diagram", sectionId: "A", frame: "slide-16:9" }] }] },
};
const importer: CodecPort["importFile"] = createFileImporter({ inflateRaw: (bytes, cap) => bytes.slice(0, cap) });
const result = exportFiles(request);
if (result.status === "ok") {
  const input = { codec: PPTX_DESCRIPTOR.id, bytes: result.files[0]!.bytes, state: result.state };
  const status: ReturnType<typeof importFile>["status"] = importer(input).status;
  importFile(input);
}
// @ts-expect-error a PPTX request requires the theme
const missing: PptxRequest = { codec: "pptx", diagrams, compositionPin, composition: request.composition, locale: "fr" };
// @ts-expect-error every section must carry shapes
const incomplete: PptxRequest = { ...request, diagrams: { A: { envelope: {}, ranks: [], frame: "slide-16:9" } } };
// @ts-expect-error approval data is private
themePin.body;
// @ts-expect-error selection is readonly
request.locale = "en";
