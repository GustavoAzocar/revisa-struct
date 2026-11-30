import {
  describeReference,
  makeReferenceRegion,
  referenceLocation,
  validReference,
  validReferenceRegion,
} from "./finding-references.js";

export function connectReferencePanel({
  currentPage, pageCount, ready, navigate, goHome, commit, message, beforePick, captureChanged,
}) {
  const $ = (id) => document.getElementById(id);
  const layer = $("reference-layer");
  const box = $("reference-region");
  const form = $("reference-draft");
  const list = $("reference-list");
  const pageInput = $("reference-page");
  const description = $("reference-description");
  const pick = $("pick-reference-region");
  let finding, active, draft, drag;
  const links = new Map();

  function paint() {
    const page = currentPage();
    layer.classList.toggle("picking", Boolean(draft?.picking && draft.page === page && ready()));
    const region = ready() && (
      drag ? makeReferenceRegion(drag.start, drag.end) :
        active?.page === page && !draft?.picking ? active.region :
          draft?.page === page ? draft.region : undefined
    );
    box.hidden = !validReferenceRegion(region);
    if (box.hidden) return;
    const [left, top, right, bottom] = region;
    Object.assign(box.style, {
      left: left * 100 + "%", top: top * 100 + "%",
      width: (right - left) * 100 + "%", height: (bottom - top) * 100 + "%",
    });
  }

  function renderDraft() {
    form.hidden = !draft;
    $("add-reference").disabled = Boolean(draft?.picking);
    $("new-reference").hidden = Boolean(draft);
    $("clear-reference-region").hidden = !draft?.region;
    pick.textContent = draft?.picking ? "Cancelar seleção da região" : "Selecionar região na folha";
    pick.setAttribute("aria-pressed", String(Boolean(draft?.picking)));
    $("reference-region-status").textContent = draft?.picking
      ? "Arraste na página " + draft.page + " para delimitar a região. Esc cancela."
      : draft?.region ? "Região selecionada na página " + draft.page + "." : "Região opcional.";
    paint();
  }

  function dropDrag() {
    const pointer = drag?.pointer;
    drag = null;
    if (pointer !== undefined && layer.hasPointerCapture(pointer)) layer.releasePointerCapture(pointer);
  }

  function cancelPicking() {
    if (!draft?.picking) return false;
    draft.picking = false;
    dropDrag();
    renderDraft();
    captureChanged();
    return true;
  }

  function refreshPage() {
    dropDrag();
    if (draft?.picking && draft.page !== currentPage()) cancelPicking();
    if (active && active.page !== currentPage()) setActive();
    paint();
  }

  function setActive(reference = null) {
    cancelPicking();
    active = reference;
    for (const [item, link] of links) link.setAttribute("aria-pressed", String(item === active));
    paint();
  }

  function visit(reference) {
    setActive(reference);
    navigate(referenceLocation(reference));
  }

  function renderList() {
    links.clear();
    const items = (finding?.references ?? []).map((reference) => {
      const row = document.createElement("li");
      const label = describeReference(reference);
      const link = document.createElement("button");
      link.type = "button";
      link.textContent = label;
      link.setAttribute("aria-pressed", String(reference === active));
      link.onclick = () => visit(reference);
      links.set(reference, link);
      const remove = document.createElement("button");
      remove.type = "button";
      remove.textContent = "Remover";
      remove.setAttribute("aria-label", "Remover referência · " + label);
      remove.onclick = () => {
        if (reference === active) setActive();
        commit(finding, finding.references.filter((item) => item !== reference));
        renderList();
        $("reference-home").focus({ preventScroll: true });
        message("Referência removida. O apontamento foi mantido.");
      };
      row.append(link, remove);
      return row;
    });
    list.replaceChildren(...items);
    list.hidden = !items.length;
  }

  function setFinding(next) {
    if (finding === next) return;
    cancelPicking();
    finding = next;
    active = draft = null;
    $("finding-references").hidden = !finding;
    if (finding) $("reference-home").textContent = "Ir ao local principal · p. " + finding.page;
    renderList();
    renderDraft();
  }

  $("reference-home").onclick = () => {
    if (!finding) return;
    setActive();
    goHome(finding);
  };
  $("new-reference").onclick = () => {
    if (!finding) return;
    setActive();
    draft = { page: currentPage(), picking: false };
    pageInput.value = draft.page;
    pageInput.max = pageCount();
    description.value = "";
    renderDraft();
    pageInput.focus();
  };
  $("cancel-reference").onclick = () => {
    cancelPicking();
    draft = null;
    renderDraft();
    $("new-reference").focus({ preventScroll: true });
  };
  pageInput.oninput = () => {
    if (!draft || draft.page === pageInput.valueAsNumber) return;
    cancelPicking();
    draft.page = pageInput.valueAsNumber;
    delete draft.region;
    renderDraft();
  };
  $("clear-reference-region").onclick = () => {
    if (!draft) return;
    cancelPicking();
    delete draft.region;
    renderDraft();
    pick.focus({ preventScroll: true });
  };

  pick.onclick = () => {
    if (!draft || cancelPicking()) return;
    if (!validReference({ page: pageInput.valueAsNumber, description: "" }, pageCount())) {
      pageInput.reportValidity();
      return;
    }
    beforePick();
    setActive();
    draft.picking = true;
    renderDraft();
    captureChanged();
    if (currentPage() !== draft.page) navigate({ page: draft.page, point: null });
  };

  form.onsubmit = (event) => {
    event.preventDefault();
    if (!finding || !draft || draft.picking) return;
    const reference = {
      page: pageInput.valueAsNumber,
      description: description.value.trim(),
      ...(draft.page === pageInput.valueAsNumber && draft.region && { region: draft.region }),
    };
    if (!validReference(reference, pageCount())) return;
    commit(finding, [...(finding.references ?? []), reference]);
    draft = null;
    active = reference.page === currentPage() ? reference : null;
    renderDraft();
    renderList();
    links.get(reference)?.focus({ preventScroll: true });
    message("Referência adicionada ao apontamento.");
  };

  function point(event) {
    const rect = layer.getBoundingClientRect();
    const fraction = (value) => Math.max(0, Math.min(1, value));
    return [
      fraction((event.clientX - rect.left) / rect.width),
      fraction((event.clientY - rect.top) / rect.height),
    ];
  }

  layer.onpointerdown = (event) => {
    if (!draft?.picking || !ready() || currentPage() !== draft.page ||
        drag || event.button !== 0 || !event.isPrimary) return;
    event.preventDefault();
    const start = point(event);
    drag = { pointer: event.pointerId, start, end: start };
    layer.setPointerCapture(event.pointerId);
    paint();
  };
  layer.onpointermove = (event) => {
    if (drag?.pointer !== event.pointerId) return;
    drag.end = point(event);
    paint();
  };
  layer.onpointerup = (event) => {
    if (drag?.pointer !== event.pointerId) return;
    const region = makeReferenceRegion(drag.start, point(event));
    const rect = layer.getBoundingClientRect();
    dropDrag();
    if ((region[2] - region[0]) * rect.width < 3 || (region[3] - region[1]) * rect.height < 3) {
      paint();
      return;
    }
    draft.region = region;
    cancelPicking();
  };
  layer.onpointercancel = layer.onlostpointercapture = (event) => {
    if (drag?.pointer !== event.pointerId) return;
    dropDrag();
    paint();
  };

  return {
    setFinding, setActive, visit, cancelPicking, refreshPage, paint,
    get picking() { return Boolean(draft?.picking); },
  };
}
