export function validReferenceRegion(region) {
  if (!Array.isArray(region) || region.length !== 4 ||
      !region.every((n) => Number.isFinite(n) && n >= 0 && n <= 1)) return false;
  const [left, top, right, bottom] = region;
  return left < right && top < bottom;
}

export function validReference(reference, pageCount = Number.MAX_SAFE_INTEGER) {
  return Number.isSafeInteger(reference?.page) && reference.page >= 1 &&
    reference.page <= pageCount && typeof reference.description === "string" &&
    (reference.region === undefined || validReferenceRegion(reference.region));
}

export function makeReferenceRegion([x, y], [endX, endY]) {
  return [Math.min(x, endX), Math.min(y, endY), Math.max(x, endX), Math.max(y, endY)];
}

export function referenceLocation({ page, region }) {
  if (!region) return { page, point: null };
  const [left, top, right, bottom] = region;
  return { page, point: [(left + right) / 2, (top + bottom) / 2] };
}

export function describeReference({ page, region, description }) {
  return "Página " + page + (region ? " · região selecionada" : "") +
    (description.trim() ? " — " + description.trim() : "");
}
