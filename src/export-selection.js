export function parseExportPages(input, total) {
  if (!input.trim()) return null;
  const pages = new Set();
  for (const entry of input.split(",")) {
    const range = entry.match(/^\s*(\d+)\s*(?:-\s*(\d+)\s*)?$/u);
    const start = Number(range?.[1]);
    const end = Number(range?.[2] ?? range?.[1]);
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) ||
        start < 1 || end < start || end > total)
      throw Error("Informe páginas de 1 a " + total + " em lista ou intervalo.");
    for (let page = start; page <= end; page++) pages.add(page);
  }
  return pages;
}

export function exportSelection(review, pageCount, {
  mode, status, pages: pageFilter, findings: ids, includeFree,
}) {
  const all = mode === "all";
  const onPage = (page) => all || !pageFilter || pageFilter.has(page);
  const pageMarks = review.marks.filter(({ page }) => onPage(page));
  const onPageIds = new Set(pageMarks.map(({ findingId }) => findingId));
  const findings = review.findings
    .filter((finding) => all || (
      (!status || finding.status === status) &&
      (!ids || ids.has(finding.id)) &&
      (onPage(finding.page) || onPageIds.has(finding.id))
    ))
    .map((finding) => !all && pageFilter && finding.references
      ? { ...finding, references: finding.references.filter(({ page }) => onPage(page)) }
      : finding);
  const selectedIds = new Set(findings.map(({ id }) => id));
  const marks = pageMarks.filter(({ findingId }) =>
    findingId === null ? includeFree : selectedIds.has(findingId));

  const relevantPages = new Set(marks.map(({ page }) => page));
  for (const finding of findings) if (onPage(finding.page)) relevantPages.add(finding.page);
  const pages = all ? Array.from({ length: pageCount }, (_, index) => index + 1)
    : [...relevantPages].sort((a, b) => a - b);
  return {
    mode,
    review: { ...review, findings, marks },
    pages,
    includeFree,
    freeCount: marks.filter(({ findingId }) => findingId === null).length,
  };
}
