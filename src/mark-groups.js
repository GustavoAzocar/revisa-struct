import { ref } from "./review.js";

const fields = [
  ["author", "Autor"],
  ["comment", "Comentário"],
  ["reply", "Resposta"],
];

export function linkMark(review, markId, targetId) {
  const mark = review.marks.find(({ id }) => id === markId);
  const target = review.findings.find(({ id }) => id === targetId);
  if (!mark || !target || mark.findingId === targetId) return null;

  const marks = review.marks.map((item) =>
    item === mark ? { ...item, findingId: targetId } : item,
  );
  const keepsMarks = marks.some(({ findingId }) => findingId === mark.findingId);
  const source = keepsMarks ? null : review.findings.find(({ id }) => id === mark.findingId);
  if (!source) return { state: { marks, findings: review.findings }, target, source: null, conflicts: [] };

  const merged = { ...target };
  if (source.references?.length) {
    merged.references = [...(target.references ?? []), ...source.references];
  }
  const conflicts = [];
  for (const [key, label] of fields) {
    if (!source[key].trim() || source[key] === target[key]) continue;
    if (!target[key].trim()) {
      merged[key] = source[key];
    } else {
      conflicts.push(label);
      merged[key] = key === "author"
        ? target[key] + " · " + source[key]
        : target[key] + "\n\n" + ref(source.id) + "\n" + source[key];
    }
  }
  if (target.status === "Aberto") {
    merged.status = source.status;
  } else if (source.status !== target.status && source.status !== "Aberto") {
    conflicts.push("Situação");
    const note = "Situação anterior de " + ref(source.id) + " · " + source.status;
    merged.comment = [merged.comment, note].filter(Boolean).join("\n\n");
  }
  const findings = review.findings
    .filter((item) => item !== source)
    .map((item) => (item === target ? merged : item));
  return { state: { marks, findings }, target, source, conflicts };
}

export function releaseMarks(review, findingId, markId = null) {
  const matches = (mark) =>
    mark.findingId === findingId && (markId === null || mark.id === markId);
  if (findingId === null || !review.marks.some(matches)) return null;
  return {
    marks: review.marks.map((mark) => matches(mark) ? { ...mark, findingId: null } : mark),
  };
}

export function startFinding(review, markId) {
  const mark = review.marks.find(({ id, findingId }) => id === markId && findingId === null);
  if (!mark) return null;
  const id = review.lastFindingId + 1;
  if (!Number.isSafeInteger(id)) throw Error("A revisão atingiu o limite de numeração de apontamentos.");
  const finding = {
    id,
    page: mark.page,
    author: "",
    comment: "",
    reply: "",
    status: "Aberto",
  };
  return {
    lastFindingId: id,
    findings: [...review.findings, finding],
    marks: review.marks.map((item) => item === mark ? { ...item, findingId: id } : item),
  };
}
