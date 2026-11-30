export function connectWorkspaceLayout({ body, split, switcher, panels, viewer, compared }) {
  const media = matchMedia("(max-width: 900px), (max-height: 590px)");
  const buttons = new Map([...switcher.querySelectorAll("[data-view]")].map(
    (button) => [button.dataset.view, button],
  ));
  let active = "document", comparing = false;

  function render() {
    const compact = media.matches;
    body.classList.toggle("compact", compact);
    switcher.hidden = !compact;
    buttons.get("comparison").hidden = !comparing;
    split.dataset.view = active;
    for (const [view, button] of buttons) {
      panels[view].inert = compact && view !== active;
      button.setAttribute("aria-pressed", String(view === active));
    }
  }

  function select(view, focus) {
    if (view === "comparison" && !comparing) return;
    active = view;
    render();
    focus?.focus();
  }

  function sync() {
    const focused = document.activeElement;
    if (media.matches) {
      const view = Object.keys(panels).find((key) => panels[key].contains(focused));
      if (view && (view !== "comparison" || comparing)) active = view;
      render();
    } else {
      const restore = switcher.contains(focused);
      render();
      if (restore) (active === "comparison" ? compared : viewer).focus();
    }
  }

  for (const [view, button] of buttons) button.onclick = () => select(view);
  media.addEventListener("change", sync);
  render();
  return {
    select,
    get active() { return active; },
    get compact() { return media.matches; },
    setComparison(open) {
      comparing = open;
      if (!open && active === "comparison") active = "document";
      render();
    },
  };
}
