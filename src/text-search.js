const fold = (text) =>
  text.normalize("NFKD").replace(/\p{M}+/gu, "").toLocaleLowerCase("pt-BR");

export function queryTerm(text) {
  return fold(text).replace(/\s+/gu, " ").trim();
}

function separates(before, after) {
  if (before.hasEOL) return true;
  const a = before.transform;
  const b = after.transform;
  if (!a || !b) return false;
  const length = Math.hypot(a[0], a[1]) || 1;
  const dx = b[4] - a[4];
  const dy = b[5] - a[5];
  const ux = a[0] / length;
  const uy = a[1] / length;
  const forward = (ux * dx + uy * dy) * (before.dir === "rtl" ? -1 : 1);
  return Math.abs(-uy * dx + ux * dy) > length * .55 ||
    forward < -length * .35 || forward - Math.abs(before.width ?? 0) > length * .23;
}

export function pageOccurrences(items, needle) {
  if (!needle) return [];
  let text = "";
  const ranges = [];
  let previous;
  let itemIndex = -1;
  function append(value, location) {
    if (/\s/u.test(value)) {
      if (!text || text.endsWith(" ")) return;
      value = " ";
    }
    text += value;
    for (let i = 0; i < value.length; i++) ranges.push(location);
  }
  for (const item of items) {
    if (typeof item.str !== "string") continue;
    itemIndex++;
    if (previous && separates(previous, item)) append(" ", null);
    let start = 0;
    for (const char of item.str) {
      const end = start + char.length;
      for (const normalized of fold(char)) append(normalized, { item: itemIndex, start, end });
      start = end;
    }
    previous = item;
  }
  const matches = [];
  for (let index = text.indexOf(needle); index >= 0; index = text.indexOf(needle, index + needle.length)) {
    const segments = [];
    for (const value of ranges.slice(index, index + needle.length)) {
      if (!value) continue;
      const last = segments.at(-1);
      if (last?.item === value.item) last.end = value.end;
      else segments.push({ ...value });
    }
    if (segments.length) matches.push(segments);
  }
  return matches;
}

export async function searchDocument(doc, needle, signal) {
  let hasText = false;
  const results = [];
  for (let number = 1; number <= doc.numPages; number++) {
    signal.throwIfAborted();
    const page = await doc.getPage(number);
    signal.throwIfAborted();
    const reader = page.streamTextContent().getReader();
    const cancel = () => { reader.cancel().catch(() => {}); };
    signal.addEventListener("abort", cancel, { once: true });
    const items = [];
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        for (const item of value.items) items.push(item);
      }
    } finally {
      signal.removeEventListener("abort", cancel);
      reader.releaseLock();
    }
    signal.throwIfAborted();
    hasText ||= items.some(({ str }) => str?.trim());
    for (const segments of pageOccurrences(items, needle)) results.push({ page: number, segments });
  }
  return { hasText: Boolean(hasText), results };
}
