const padding = 36;
export const clampZoom = (zoom) => Math.max(.05, Math.min(6, zoom));

export const fitWidth = (width) => Math.max(100, width - padding);

export function viewScale(option, page, screen) {
  if (option === "fit") return fitWidth(screen.width) / page.width;
  if (option !== "whole") return Number(option);
  return Math.min(
    Math.max(1, screen.width - padding) / page.width,
    Math.max(1, screen.height - padding) / page.height,
  );
}

export function anchoredScroll(anchor, paper, current) {
  return {
    left: current.left + paper.left + anchor.x * paper.width - anchor.clientX,
    top: current.top + paper.top + anchor.y * paper.height - anchor.clientY,
  };
}

export function connectViewport({ area, paper, tool, canPanTouch, hasDocument, zoom, currentZoom, cancelDrawing }) {
  let space = false;
  let drag, pinch;
  const touches = new Map();
  const consumed = new Set();
  const hand = () => space || tool() === "Mão";
  const updateCursor = () => {
    area.classList.toggle("pan-enabled", hand());
    area.classList.toggle("pan-active", Boolean(drag || pinch));
  };

  function anchorAt(clientX, clientY) {
    const bounds = paper.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return null;
    return { x: (clientX - bounds.left) / bounds.width, y: (clientY - bounds.top) / bounds.height, clientX, clientY };
  }

  function suppress(event) {
    event.preventDefault();
    event.stopPropagation();
  }

  function beginDrag(id, x, y) {
    drag = { id, x, y, left: area.scrollLeft, top: area.scrollTop };
    area.setPointerCapture(id);
    updateCursor();
  }

  function touchDistance() {
    const [[x1, y1], [x2, y2]] = [...touches.values()];
    return { x: (x1 + x2) / 2, y: (y1 + y2) / 2, distance: Math.hypot(x2 - x1, y2 - y1) };
  }

  area.addEventListener("pointerdown", (event) => {
    if (!hasDocument()) return;
    const { pointerId, clientX, clientY } = event;
    if (event.pointerType === "touch") {
      touches.set(pointerId, [clientX, clientY]);
      if (touches.size >= 2) {
        suppress(event);
        if (!pinch) {
          const { x, y, distance } = touchDistance();
          pinch = { start: Math.max(1, distance), scale: currentZoom(), anchor: anchorAt(x, y) };
          drag = null;
          cancelDrawing();
        }
        for (const id of touches.keys()) {
          consumed.add(id);
          area.setPointerCapture(id);
        }
        updateCursor();
        return;
      }
      if (!hand() && !canPanTouch()) return;
    } else if (event.button !== 1 && (event.button !== 0 || !hand())) {
      return;
    }
    suppress(event);
    consumed.add(pointerId);
    beginDrag(pointerId, clientX, clientY);
  }, true);

  area.addEventListener("pointermove", (event) => {
    const { pointerId, clientX, clientY } = event;
    if (touches.has(pointerId)) touches.set(pointerId, [clientX, clientY]);
    if (!consumed.has(pointerId)) return;
    suppress(event);
    if (pinch && touches.size >= 2) {
      const { x, y, distance } = touchDistance();
      if (pinch.anchor) zoom(pinch.scale * distance / pinch.start, { ...pinch.anchor, clientX: x, clientY: y });
    } else if (drag?.id === pointerId) {
      area.scrollTo({ left: drag.left - clientX + drag.x, top: drag.top - clientY + drag.y });
    }
  }, true);

  function finish(event) {
    const { pointerId } = event;
    touches.delete(pointerId);
    if (!consumed.delete(pointerId)) return;
    suppress(event);
    if (drag?.id === pointerId) drag = null;
    if (pinch && touches.size < 2) {
      pinch = null;
      const remaining = touches.entries().next().value;
      if (remaining) beginDrag(remaining[0], ...remaining[1]);
    }
    updateCursor();
  }
  area.addEventListener("pointerup", finish, true);
  area.addEventListener("pointercancel", finish, true);

  area.addEventListener("wheel", (event) => {
    if ((!event.ctrlKey && !event.metaKey) || !hasDocument()) return;
    const anchor = anchorAt(event.clientX, event.clientY);
    if (!anchor) return;
    event.preventDefault();
    const pixels = event.deltaY * (event.deltaMode === 1 ? 18 : event.deltaMode === 2 ? area.clientHeight : 1);
    zoom(currentZoom() * Math.exp(-pixels * .002), anchor);
  }, { passive: false });

  window.addEventListener("keydown", (event) => {
    if (event.code !== "Space" || !hasDocument() || document.querySelector("dialog[open]") ||
        event.target.matches?.("input, textarea, select, button, a") || event.target.isContentEditable) return;
    event.preventDefault();
    if (!space) cancelDrawing();
    space = true;
    updateCursor();
  });
  const releaseSpace = () => { space = false; updateCursor(); };
  window.addEventListener("keyup", (event) => { if (event.code === "Space") releaseSpace(); });
  window.addEventListener("blur", releaseSpace);
  return updateCursor;
}
