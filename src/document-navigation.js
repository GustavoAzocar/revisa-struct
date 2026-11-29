export function pageLabel(labels, page) {
  const label = labels?.[page - 1]?.trim();
  return label && label !== String(page) ? label : "";
}

export async function outlinePage(doc, target) {
  try {
    const destination = typeof target === "string"
      ? await doc.getDestination(target)
      : target;
    if (!Array.isArray(destination)) return null;
    const reference = destination[0];
    const index = Number.isInteger(reference)
      ? reference
      : Number.isInteger(reference?.num) && Number.isInteger(reference?.gen)
        ? await doc.getPageIndex(reference)
        : -1;
    return Number.isInteger(index) && index >= 0 && index < doc.numPages
      ? index + 1
      : null;
  } catch {
    return null;
  }
}

export function outlineList(items, navigate) {
  const list = document.createElement("ul");
  for (const item of items) {
    const row = document.createElement("li");
    const internal = typeof item.dest === "string" || Array.isArray(item.dest);
    const title = document.createElement(internal ? "button" : "span");
    title.textContent = item.title.trim() || "Sem título";
    if (internal) {
      title.type = "button";
      title.onclick = () => navigate(item.dest);
    }
    row.append(title);
    if (item.items?.length) row.append(outlineList(item.items, navigate));
    list.append(row);
  }
  return list;
}
