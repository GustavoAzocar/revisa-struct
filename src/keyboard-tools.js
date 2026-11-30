const tools = new Map([
  ["l", "Ler"], ["v", "Selecionar"], ["s", "Seta"], ["d", "Destaque"],
]);

export function toolShortcut(event, scope) {
  if (event.defaultPrevented || event.isComposing || event.repeat ||
      event.ctrlKey || event.metaKey || event.altKey || event.shiftKey ||
      event.target !== scope) return;
  return tools.get(event.key.toLowerCase());
}
