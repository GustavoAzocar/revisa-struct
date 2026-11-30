import { validComparisonEvidence } from "./comparison-evidence.js";

const utcDate = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "short", timeStyle: "short", timeZone: "UTC",
});

export const interventionLabels = {
  comment: "Comentário",
  reply: "Resposta",
  status: "Situação",
};

export function validUtcDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) return false;
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time).toISOString() === value;
}

export const validAttribution = (stamp) =>
  typeof stamp?.author === "string" && validUtcDate(stamp.at);

const validSource = (id) => id === undefined || (Number.isSafeInteger(id) && id >= 1);

export function validConversationReply(reply) {
  return typeof reply?.value === "string" && Boolean(reply.value.trim()) &&
    ((reply.author === undefined && reply.at === undefined) || validAttribution(reply)) &&
    validSource(reply.sourceFindingId);
}

function validEvidenceDecision(field, value, reason, evidence) {
  return field === "status" && (value === "Verificado" || value === "Aberto") &&
    typeof reason === "string" && Boolean(reason.trim()) && validComparisonEvidence(evidence);
}

export function validIntervention(event, statuses) {
  return validAttribution(event) && Object.hasOwn(interventionLabels, event.field) &&
    typeof event.previous === "string" && typeof event.value === "string" &&
    (event.field !== "status" || (statuses.includes(event.previous) && statuses.includes(event.value))) &&
    (event.previousAttribution === undefined ||
      (event.field === "reply" && Boolean(event.previous.trim()) && validAttribution(event.previousAttribution))) &&
    (event.reason === undefined ||
      (event.field === "status" && typeof event.reason === "string" && Boolean(event.reason.trim()))) &&
    (event.evidence === undefined || validEvidenceDecision(event.field, event.value, event.reason, event.evidence)) &&
    validSource(event.sourceFindingId);
}

export const authorName = (author) => author?.trim() || "Autor não informado";
export const formatUtcDate = (at) => at ? utcDate.format(new Date(at)) + " UTC" : "Data não registrada";
export const describeAttribution = (author, at) => authorName(author) + " · " + formatUtcDate(at);

export function creationBy(author, now = new Date()) {
  return { author, createdAt: now.toISOString() };
}

export function recordIntervention(
  finding, field, value, author, now = new Date(), { append = false, reason, evidence } = {},
) {
  if (!Object.hasOwn(interventionLabels, field)) throw Error("Campo de intervenção inválido.");
  if (evidence !== undefined && !validEvidenceDecision(field, value, reason, evidence))
    throw Error("Decisão com evidência inválida.");
  const previous = finding[field];
  if (previous === value && !(field === "reply" && append)) return false;
  const stamp = { author, at: now.toISOString() };
  const previousAttribution = field === "reply" && append ? finding.replyAttribution : undefined;
  (finding.events ??= []).push({
    field, previous, value, ...stamp,
    ...(reason && { reason }),
    ...(evidence && { evidence }),
    ...(previousAttribution && { previousAttribution }),
  });
  finding[field] = value;
  if (field === "reply") {
    if (value.trim()) {
      finding.replyAttribution = stamp;
      finding.replyHistory?.push({ value, ...stamp });
    } else delete finding.replyAttribution;
  }
  return true;
}
