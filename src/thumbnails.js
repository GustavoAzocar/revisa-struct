import { releaseCanvas } from "./render-jobs.js";

export function createThumbnails(list, navigate) {
  let source, batch;
  let visible = false;
  let current = 1;
  let labels = [];

  function dispose(row) {
    row.job?.task?.cancel();
    row.job = null;
    releaseCanvas(row.preview.querySelector("canvas"));
    row.preview.replaceChildren();
  }

  function clear() {
    if (batch) {
      batch.observer.disconnect();
      batch.rows.forEach(dispose);
      batch.queue.clear();
      batch = null;
    }
    list.replaceChildren();
    list.scrollTop = 0;
  }

  function title(page) {
    const label = labels[page - 1];
    return label && label !== String(page) ? label + " · " + page : String(page);
  }

  function updateCurrent(previous, scroll = true) {
    if (!batch) return;
    batch.rows.get(previous)?.button.removeAttribute("aria-current");
    const button = batch.rows.get(current)?.button;
    if (!button) return;
    button.setAttribute("aria-current", "page");
    if (!scroll) return;
    const row = button.getBoundingClientRect();
    const area = list.getBoundingClientRect();
    if (row.top < area.top || row.bottom > area.bottom) {
      list.scrollTop += row.top - area.top - (list.clientHeight - row.height) / 2;
    }
  }

  async function render(owner, row) {
    const job = {};
    row.job = job;
    const valid = () => batch === owner && row.job === job;
    let canvas;
    try {
      const page = await owner.source.getPage(row.page);
      if (!valid()) return;
      const base = page.getViewport({ scale: 1 });
      const scale = Math.min(122 / base.width, 82 / base.height);
      const viewport = page.getViewport({ scale });
      canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.ceil(viewport.width));
      canvas.height = Math.max(1, Math.ceil(viewport.height));
      job.task = page.render({ canvasContext: canvas.getContext("2d"), viewport });
      await job.task.promise;
      if (valid()) row.preview.append(canvas);
    } catch {
      if (valid()) row.preview.textContent = "Prévia indisponível";
    } finally {
      if (canvas && !canvas.isConnected) releaseCanvas(canvas);
      if (row.job === job) row.job = null;
      owner.running--;
      pump(owner);
    }
  }

  function pump(owner) {
    while (batch === owner && owner.running < 2 && owner.queue.size) {
      const row = owner.queue.values().next().value;
      owner.queue.delete(row);
      if (row.job || row.preview.querySelector("canvas")) continue;
      row.preview.replaceChildren();
      owner.running++;
      render(owner, row);
    }
  }

  function build() {
    if (!visible || !source) return;
    const owner = { source, rows: new Map(), queue: new Set(), running: 0 };
    owner.observer = new IntersectionObserver((entries) => {
      if (batch !== owner) return;
      for (const entry of entries) {
        const row = owner.rows.get(Number(entry.target.dataset.page));
        if (entry.isIntersecting) owner.queue.add(row);
        else {
          owner.queue.delete(row);
          dispose(row);
        }
      }
      pump(owner);
    }, { root: list, rootMargin: "56px 0px" });
    batch = owner;
    const fragment = document.createDocumentFragment();
    for (let page = 1; page <= source.numPages; page++) {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.page = String(page);
      button.setAttribute("aria-label", "Página " + title(page));
      button.onclick = () => navigate(page);
      const preview = document.createElement("span");
      preview.className = "thumbnail-preview";
      preview.setAttribute("aria-hidden", "true");
      const label = document.createElement("span");
      label.textContent = title(page);
      button.append(preview, label);
      owner.rows.set(page, { page, button, preview, label, job: null });
      fragment.append(button);
    }
    list.append(fragment);
    for (const { button } of owner.rows.values()) owner.observer.observe(button);
    updateCurrent(current);
  }

  return {
    setDocument(doc) {
      clear();
      source = doc;
      current = 1;
      labels = [];
      build();
    },
    setVisible(next) {
      if (visible === next) return;
      visible = next;
      if (visible) build();
      else clear();
    },
    setPage(page) {
      const previous = current;
      current = page;
      updateCurrent(previous, previous !== page);
    },
    setLabels(next) {
      labels = next ?? [];
      if (!batch) return;
      for (const row of batch.rows.values()) {
        row.label.textContent = title(row.page);
        row.button.setAttribute("aria-label", "Página " + title(row.page));
      }
    },
  };
}
