export function createPagePairs(leftCount, rightCount) {
  const left = new Map();
  const right = new Map();
  const valid = (page, count) => Number.isInteger(page) && page >= 1 && page <= count;

  function set(base, compared) {
    if (!valid(base, leftCount) || (compared !== null && !valid(compared, rightCount))) return false;
    const previous = left.get(base);
    if (previous) right.delete(previous);
    left.delete(base);
    if (compared !== null) {
      left.delete(right.get(compared));
      left.set(base, compared);
      right.set(compared, base);
    }
    return true;
  }

  for (let page = 1; page <= Math.min(leftCount, rightCount); page++) set(page, page);

  return {
    set,
    get: (base) => left.get(base) ?? null,
    rows() {
      const rows = Array.from({ length: leftCount }, (_, i) => [i + 1, left.get(i + 1) ?? null]);
      for (let page = 1; page <= rightCount; page++) {
        if (!right.has(page)) rows.push([null, page]);
      }
      return rows;
    },
  };
}
