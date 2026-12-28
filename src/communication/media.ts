import { canonDecimal, compareDecimal } from "../decimal.js";
import { sha256Hex, tryCanonicalBytes } from "../ontology-guardian/canonical.js";
import { isRecord } from "../profile-validate.js";
import { edgeName, fields, isPhysical, nonblank, strings, validDate, validLocation, visibleParts } from "./attributes.js";
import type { CommunicationGraph } from "./validate.js";

type FigurePoint = { part: string; claim: string; proof: string };
const permitted = ["owned", "licensed", "consent-given", "freely-reusable"];
const needsStill = ["object-2d", "object-3d", "video-clip", "interactive"];
const staticImage = /^image\/(?:avif|bmp|jpeg|png|svg\+xml|tiff|vnd\.microsoft\.icon|webp|x-icon)$/i;
const decimal = (value: unknown) => typeof value === "string" ? canonDecimal(value, true) : null;
const lexical = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;

export function validateMedia(graph: CommunicationGraph, errors: string[]) {
  const { attrs, byId, out, incoming, ofType, targets } = graph;
  const figures = new Map<string, FigurePoint[]>();
  const evidence = ofType("EvidenceBinding");
  const checkParts = (name: string, field: string, keys: string[], allowed: string[]) => {
    if (new Set(keys).size !== keys.length) errors.push(`${name}: duplicate ${field} part`);
    for (const key of keys.filter(key => !allowed.includes(key))) errors.push(`${name}: unknown ${field} part ${key}`);
  };
  for (const { id, node_type } of [...ofType("PresentationObject"), ...ofType("DeliveryStep")]) {
    const field = node_type === "PresentationObject" ? "components" : "borrowed";
    const keys = strings(attrs(id)[field]);
    const expected = new Set(keys);
    if (expected.size !== keys.length) errors.push(`${id}: duplicate ${field} key`);
    const covered = new Set(out(id, "coveredBy").flatMap(edge => {
      const covers = strings(fields(edge).covers);
      if (new Set(covers).size !== covers.length) errors.push(`${edgeName(edge)}: duplicate covers key`);
      return covers;
    }));
    if (covered.size !== expected.size || [...expected].some(key => !covered.has(key)))
      errors.push(`${id}: rights coverage must match ${field === "components" ? field : "borrowed text"}`);
  }
  for (const { id } of ofType("RightsRecord")) {
    const { status, licenceId, creditRequired, creditLine, expiry } = attrs(id);
    if (status === "freely-reusable" && !nonblank(licenceId)) errors.push(`${id}: freely reusable rights require licenceId`);
    if (creditRequired === true && !nonblank(creditLine)) errors.push(`${id}: mandatory credit requires creditLine`);
    if (expiry !== undefined && !validDate(expiry)) errors.push(`${id}: expiry must be a valid ISO date`);
  }
  for (const { id } of ofType("PresentationObject")) {
    const { version, ...attributes } = attrs(id);
    const { kind, role, source, fallback, sourceAnimated, layers } = attributes;
    const model = isPhysical(kind);
    for (const [field, allowed] of [
      ["form", kind === "chart"], ["role", kind === "audio"], ["layers", kind === "object-2d"],
      ["scale", model], ["orientation", model], ["action", kind === "interactive"],
      ["staticResult", kind === "interactive"], ["sourceAnimated", kind !== "audio"],
    ] as const) {
      if (!allowed && Object.hasOwn(attributes, field)) errors.push(`${id}: ${field} is not allowed for this kind`);
    }
    const components = strings(attributes.components);
    if (!components.includes("source")) errors.push(`${id}: components must include source`);
    if (Object.hasOwn(attributes, "fallback") && !components.includes("fallback")) {
      errors.push(`${id}: components must include fallback`);
    }
    if (!Object.hasOwn(attributes, "fallback") && components.includes("fallback")) {
      errors.push(`${id}: fallback component requires a fallback file`);
    }
    const layerComponents = new Set<string>();
    if (Array.isArray(layers)) layers.forEach((layer, index) => {
      if (!isRecord(layer)) return;
      const name = `${id}: layers[${index}]`;
      if (!validDate(layer.date)) errors.push(`${name}.date must be a valid ISO date`);
      if (nonblank(layer.component)) {
        if (layerComponents.has(layer.component)) errors.push(`${name}.component repeats ${layer.component}`);
        layerComponents.add(layer.component);
        if (layer.component === "source" || layer.component === "fallback") {
          errors.push(`${name}.component must use a nonreserved component key`);
        } else if (!components.includes(layer.component)) {
          errors.push(`${name}.component ${layer.component} must be listed in components`);
        }
      }
    });
    const parts = strings(attributes.parts), illustrated = targets(id, "illustrates");
    const uses = incoming(id, "shows");
    const animated = sourceAnimated === true || uses.some(use => fields(use).intent === "animated");
    const restricted = role === "music" || role === "effect";
    let messagesOnly = restricted;
    for (const [field, file] of [["source", source], ["fallback", fallback]] as const) {
      if (!isRecord(file)) continue;
      if (nonblank(file.uri) && !validLocation(file.uri)) errors.push(`${id}: ${field}.uri must be a URI`);
      if (typeof file.mediaType === "string" && file.mediaType !== file.mediaType.trim()) {
        errors.push(`${id}: ${field}.mediaType has leading or trailing whitespace`);
      }
      if (file.origin === "recorded" && !nonblank(file.capture)) errors.push(`${id}: ${field} requires capture details`);
      if (file.origin === "generated" && !isRecord(file.generation)) errors.push(`${id}: ${field} requires generation details`);
      if (restricted || file.origin === "generated") {
        messagesOnly = true;
        if (nonblank(file.digest)) {
          for (const proof of evidence.filter(node => fields(node).digest === file.digest)) {
            errors.push(`${proof.id}: evidence uses restricted media from ${id}`);
          }
        }
      }
    }
    if (!illustrated.length) errors.push(`${id}: object must illustrate a message or claim`);
    if (messagesOnly && illustrated.some(target => byId.get(target)?.node_type !== "Message")) {
      errors.push(`${id}: generated media, music and effects may illustrate only messages`);
    }
    const hasStill = isRecord(fallback);
    const requiresStill = needsStill.some(visual => visual === kind) || (kind !== "audio" && animated);
    if (requiresStill && !hasStill) errors.push(`${id}: object requires a static fallback`);
    if (hasStill && nonblank(fallback.mediaType) && !staticImage.test(fallback.mediaType.split(";")[0]!)) {
      errors.push(`${id}: fallback.mediaType must be a static image type`);
    }
    const canReuseSource = kind === "object-2d" && !animated && uses.every(use => !Object.hasOwn(fields(use), "projection"));
    if (isRecord(source) && hasStill && nonblank(source.digest) && source.digest === fallback.digest && !canReuseSource) {
      errors.push(`${id}: fallback must differ from source`);
    }
    if (new Set(parts).size !== parts.length) errors.push(`${id}: duplicate object part`);
    const subjects = out(id, "targetsSubject");
    if (model && (!parts.length || !subjects.length || subjects.some(edge => attrs(edge.target).targetKind !== "entity"))) {
      errors.push(`${id}: ${kind} requires named parts and entity targets`);
    }
    const viewOrDocument = subjects.length === 1 && ["view", "document"].some(kind => kind === attrs(subjects[0]!.target).targetKind);
    if (kind === "diagram" && !viewOrDocument) errors.push(`${id}: diagram requires one view or document target`);
    for (const edge of subjects) checkParts(edgeName(edge), "binding", strings(fields(edge).parts), parts);
    for (const edge of out(id, "illustrates")) {
      const binding = fields(edge), name = `${edgeName(edge)}: comm-part-binding`;
      const required = model && byId.get(edge.target)?.node_type === "Claim" && isRecord(attrs(edge.target).quantity);
      if (required) {
        const keys = strings(binding.parts);
        if (!keys.length) errors.push(`${name} requires parts for a physical quantity`);
        checkParts(name, "binding", keys, parts);
      } else if (Object.hasOwn(binding, "parts")) errors.push(`${name} parts are permitted only for physical quantities`);
    }
    const bound: FigurePoint[] = [];
    for (const edge of out(id, "fedBy")) {
      const { points } = fields(edge);
      for (const point of Array.isArray(points) ? points.filter(isRecord) : []) {
        if (!nonblank(point.part) || !nonblank(point.claimId)) continue;
        const claim = attrs(point.claimId), quantity = isRecord(claim.quantity) ? claim.quantity : {};
        const value = decimal(point.value), expected = decimal(quantity.value);
        if (!illustrated.includes(point.claimId) || !targets(point.claimId, "groundedIn").includes(edge.target) ||
            point.measure !== claim.predicate || point.scope !== claim.scope || point.period !== claim.period ||
            point.unit !== quantity.unit || value === null || expected === null || compareDecimal(value, expected) !== 0) {
          errors.push(`${id}: point ${point.part} does not match claim ${point.claimId} at ${edge.target}`);
        }
        bound.push({ part: point.part, claim: point.claimId, proof: edge.target });
      }
    }
    checkParts(id, "point", bound.map(point => point.part), parts);
    const callout = kind === "chart" && attributes.form === "callout";
    if ((kind === "chart" || kind === "table") && (!bound.length || parts.length !== bound.length || (callout && bound.length !== 1))) {
      errors.push(`${id}: ${kind} requires one binding per part${callout ? " and exactly one callout point" : ""}`);
    }
    figures.set(id, bound);
    const outgoingBindings = out(id).map(edge => ({ relation: edge.relation, targetId: edge.target, attributes: fields(edge) }))
      .sort((a, b) => lexical(a.relation, b.relation) || lexical(a.targetId, b.targetId));
    const bytes = tryCanonicalBytes({ version, attributes, outgoingBindings });
    const digest = bytes === null ? undefined : `sha256:${sha256Hex(bytes)}`;
    for (const use of uses) {
      const name = edgeName(use), pin = fields(use);
      if (digest === undefined || digest !== pin.digest || version !== pin.version) errors.push(`${name}: stale object version or digest`);
      const visible = visibleParts(attributes, pin);
      const framing = `${name}: comm-framing`;
      const selection = pin.selection === undefined ? visible : strings(pin.selection);
      const highlight = strings(pin.highlight);
      if (kind === "audio") for (const field of ["visibleParts", "highlight", "intent"]) {
        if (Object.hasOwn(pin, field)) errors.push(`${framing} ${field} is not allowed on audio`);
      }
      if (Object.hasOwn(pin, "projection") && (!model || !nonblank(attributes.orientation))) {
        errors.push(`${framing} projection requires an oriented physical object`);
      }
      checkParts(framing, "visibleParts", visible, parts);
      if (pin.selection === undefined && parts.some(part => !visible.includes(part))) {
        errors.push(`${framing} restricted visibleParts require selection`);
      }
      checkParts(name, "selection", selection, parts);
      checkParts(name, "highlight", highlight, parts);
      for (const part of selection.filter(part => parts.includes(part) && !visible.includes(part))) {
        errors.push(`${framing} selected part ${part} is outside visibleParts`);
      }
      for (const part of highlight.filter(part => !selection.includes(part))) errors.push(`${name}: highlight part ${part} is not selected`);
    }
  }
  return (cut: string, steps: string[], film: boolean, conveyed: Map<string, Set<string>>) => {
    const credits = new Set<string>(), rights = new Set<string>();
    const { distribution, releaseDate } = attrs(cut);
    for (const step of steps) {
      const shots = targets(step, "hasShot");
      targets(step, "coveredBy").forEach(id => rights.add(id));
      for (const position of [step, ...shots]) {
        strings(attrs(position).creditLines).forEach(line => credits.add(line));
        for (const use of out(position, "shows")) {
          const object = use.target, pin = fields(use), kind = attrs(object).kind;
          const audio = kind === "audio";
          targets(object, "coveredBy").forEach(id => rights.add(id));
          if ((audio && position !== step) || (!audio && film && position === step)) {
            errors.push(`${edgeName(use)}: audio belongs on a step and film visuals belong on a shot`);
          }
          if (film && kind === "interactive" && pin.intent !== "static") errors.push(`${edgeName(use)}: film interactive use requires static intent`);
          for (const at of film && audio && position === step ? shots : [position]) {
            const present = conveyed.get(at);
            if (!targets(object, "illustrates").some(id => present?.has(id))) {
              errors.push(`${at} shows ${object}: object illustrates nothing conveyed at this position`);
            }
            for (const { part, claim, proof } of figures.get(object) ?? []) {
              if (!visibleParts(attrs(object), pin).includes(part)) continue;
              if (!present?.has(claim) || !present.has(proof)) errors.push(`${at} shows ${object}: point ${part} requires ${claim} and ${proof} at this position`);
            }
          }
        }
      }
    }
    for (const id of rights) {
      const { status, allowedDistributions, expiry, creditRequired, creditLine } = attrs(id);
      const allowed = permitted.some(state => state === status) && strings(allowedDistributions).some(value => value === distribution);
      if (!allowed) errors.push(`${cut}: rights ${id} do not permit ${nonblank(distribution) ? distribution : "the declared"} distribution`);
      if (validDate(expiry) && validDate(releaseDate) && expiry < releaseDate) errors.push(`${cut}: rights ${id} expire before release ${releaseDate}`);
      if (creditRequired === true && nonblank(creditLine) && !credits.has(creditLine)) errors.push(`${cut}: missing credit for ${id}: ${creditLine}`);
    }
  };
}
