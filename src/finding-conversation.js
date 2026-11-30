import { recordIntervention } from "./authorship.js";
import { statuses } from "./review.js";

export function appendFindingReply(finding, text, author, now = new Date()) {
  const reply = text.trim();
  if (!reply) return false;
  recordIntervention(finding, "reply", reply, author, now, { append: true });
  if (finding.status === "Aberto") changeFindingStatus(finding, "Respondido", author, { now });
  return true;
}

export function changeFindingStatus(finding, status, author, { reason, evidence, now } = {}) {
  if (!statuses.includes(status)) throw Error("Situação inválida.");
  return recordIntervention(finding, "status", status, author, now, { reason: reason?.trim(), evidence });
}

function oldReply(value, stamp, sourceFindingId) {
  return {
    field: "reply",
    value,
    ...(stamp && { author: stamp.author, at: stamp.at }),
    ...(sourceFindingId !== undefined && { sourceFindingId }),
  };
}

export function findingConversation(finding) {
  if (finding.replyHistory) {
    const replies = finding.replyHistory.map((entry) => ({ ...entry, field: "reply" }));
    const changes = (finding.events ?? []).filter(({ field }) => field === "status");
    return [...replies, ...changes].sort((a, b) => (a.at ?? "").localeCompare(b.at ?? ""));
  }
  const timeline = [];
  const previousReplies = new Map();
  for (const event of finding.events ?? []) {
    if (event.field === "status") timeline.push(event);
    if (event.field !== "reply") continue;
    const source = event.sourceFindingId;
    if (event.previous.trim() && previousReplies.get(source) !== event.previous) {
      const legacy = oldReply(event.previous, event.previousAttribution, source);
      if (source === undefined && !previousReplies.has(source)) timeline.unshift(legacy);
      else timeline.push(legacy);
    }
    if (event.value.trim()) timeline.push(event);
    previousReplies.set(source, event.value);
  }
  if (finding.reply.trim() && ![...previousReplies.values()].includes(finding.reply)) {
    timeline.unshift(oldReply(finding.reply, finding.replyAttribution));
  }
  return timeline;
}

export function groupedReplies(target, source) {
  const repliesOf = (finding, origin) => findingConversation(finding)
    .filter(({ field }) => field === "reply")
    .map(({ value, at, author, sourceFindingId = origin }) => ({
      value,
      ...(at !== undefined && { at, author }),
      ...(sourceFindingId !== undefined && { sourceFindingId }),
    }));
  const moved = repliesOf(source, source.id);
  return moved.length ? [...repliesOf(target), ...moved] : null;
}
