import {
  kinds,
  statuses,
  ref,
  pack,
  unpack,
  paint,
  hitMark,
  createReview,
  appendMarks,
  defaultStyle,
  validStyle,
} from "./review.js";
import { filterFindings, findingAuthors, findingLocation } from "./finding-list.js";
import {
  adjustedPoints,
  clamp,
  handleAt,
  paintSelection,
  pointerTolerance,
  selectionHandles,
} from "./mark-edit.js";
import { linkMark, releaseMarks, startFinding } from "./mark-groups.js";
import { createCalloutBox } from "./callout.js";
import { createReviewHistory, snapshotReview } from "./review-history.js";
import { selectedTextGeometry, textRange } from "./text-anchor.js";
import { choose, deliver } from "./io.js";
import { annotated, report } from "./export.js";
import { placeModel } from "./library.js";
import { connectLibrary } from "./library-panel.js";
const pdfModule = "/vendor/pdfjs/pdf.min.mjs";
const pdfjs = await import(/* @vite-ignore */ pdfModule);
pdfjs.GlobalWorkerOptions.workerSrc = "/vendor/pdfjs/pdf.worker.min.mjs";
const $ = (id) => document.getElementById(id);
const message = (s) => ($("message").textContent = s);
const marksLayer = $("marks");
let doc,
  bytes,
  review,
  pageNo = 1,
  selected = null,
  sourcePath,
  version = 0,
  findingFocus,
  drawing,
  activeMarkId = null,
  editingMark,
  pointerId,
  drawingTarget,
  placement,
  placementPreview,
  editingField,
  pendingGroup,
  history = createReviewHistory(),
  busy = false;
let width = 0,
  height = 0,
  ready = false;
for (const k of kinds) $("tool").add(new Option(k, k));
for (const s of statuses)
  for (const id of ["status", "filter"]) $(id).add(new Option(s, s));
async function run(fn) {
  if (busy) return;
  cancelPointer();
  finishField();
  busy = true;
  document.body.classList.add("busy");
  document.querySelector("main").inert = true;
  try {
    await fn();
  } catch (e) {
    message("Falha: " + e.message);
  } finally {
    busy = false;
    document.body.classList.remove("busy");
    document.querySelector("main").inert = false;
  }
}
function changed() {
  $("name").textContent = review.name + (history.dirty ? " •" : "");
}
function remember(state = snapshotReview(review)) {
  history.record(state);
}
function primaryMark(finding) {
  return review.marks.find(
    (mark) => mark.findingId === finding.id && mark.page === finding.page,
  );
}
function currentMarks() {
  if (selected === null) return [];
  return review.marks.filter(
    (mark) => mark.findingId === selected && mark.page === pageNo,
  );
}
function refreshFindingMarks() {
  const marks = currentMarks();
  const select = $("finding-mark");
  select.replaceChildren(
    ...marks.map((mark) => new Option(mark.kind + " · " + mark.id, mark.id)),
  );
  const active = marks.find(({ id }) => id === activeMarkId) ?? marks[0];
  if (active) {
    activeMarkId = active.id;
    select.value = String(active.id);
  }
  if (selected !== null) {
    $("itemTitle").textContent = ref(selected) + (active ? " · " + active.kind : "");
  }
  $("finding-marks").hidden = !marks.length;
  refreshGroupControls();
  refreshQuotes();
}
function refreshQuotes() {
  const container = $("finding-quotes");
  const marks = selected === null ? [] :
    review.marks.filter(({ findingId, textAnchor }) => findingId === selected && textAnchor);
  container.hidden = !marks.length;
  $("quote-list").replaceChildren(...marks.map(({ page, textAnchor }) => {
    const item = document.createElement("li");
    const quote = document.createElement("blockquote");
    item.textContent = "Página " + page;
    quote.textContent = textAnchor.quote;
    item.append(quote);
    return item;
  }));
}
function selectFinding(finding, mark = finding && primaryMark(finding)) {
  finishField();
  selected = finding?.id ?? null;
  activeMarkId = mark?.id ?? null;
  const target = $("mark-target").options[2];
  target.textContent = finding
    ? "Adicionar a " + ref(finding.id)
    : "Apontamento selecionado";
  target.disabled = !finding;
  if (!finding && $("mark-target").value === "selected")
    $("mark-target").value = "new";
  $("editor").hidden = !finding;
  if (finding) {
    for (const key of ["author", "comment", "reply", "status"])
      $(key).value = finding[key];
  }
  refreshFindingMarks();
  list();
}
function readFindingFilters() {
  const author = $("finding-author").value;
  const page = $("finding-page");
  const status = $("filter").value;
  return {
    query: $("finding-search").value,
    author: author ? author.slice(1) : null,
    page: page.value ? page.valueAsNumber : null,
    status: status === "Todas" ? null : status,
    sort: $("finding-sort").value,
  };
}

function resetFindingFilters() {
  for (const id of ["finding-search", "finding-page", "finding-author"]) $(id).value = "";
  $("filter").value = "Todas";
}

function refreshFindingAuthors() {
  const select = $("finding-author");
  const previous = select.value;
  const options = findingAuthors(review.findings).map(
    (name) => new Option(name || "Sem autor", "=" + name),
  );
  // Preserve the selected filter if edits remove its last matching author.
  if (previous && !options.some(({ value }) => value === previous)) {
    options.push(new Option(previous.slice(1) || "Sem autor", previous));
  }
  select.replaceChildren(new Option("Todos", ""), ...options);
  select.value = previous;
}

function navigateToFinding(finding, requestedPage) {
  const location = findingLocation(finding, review.marks, requestedPage ?? finding.page);
  findingFocus = { id: finding.id, ...location };
  selectFinding(finding);
  show(location.page);
}

function applyFindingFocus() {
  const focus = findingFocus;
  findingFocus = null;
  if (!focus || focus.id !== selected || focus.page !== pageNo) return;
  const area = $("scroll");
  if (!focus.point) {
    area.scrollTo({ left: 0, top: 0 });
    return;
  }
  const [x, y] = focus.point;
  const viewport = area.getBoundingClientRect();
  const paper = $("paper").getBoundingClientRect();
  area.scrollTo({
    left: area.scrollLeft + paper.left - viewport.left + width * x - area.clientWidth / 2,
    top: area.scrollTop + paper.top - viewport.top + height * y - area.clientHeight / 2,
  });
}

function list() {
  refreshFindingAuthors();
  const filters = readFindingFilters();
  const findings = filterFindings(review.findings, review.marks, filters);
  const total = review.findings.length;
  const noun = total === 1 ? "apontamento" : "apontamentos";
  $("finding-count").textContent = findings.length + " de " + total + " " + noun;
  $("clear-finding-filters").disabled = !(
    filters.query || filters.author !== null || filters.page !== null || filters.status !== null
  );
  $("list").replaceChildren();
  $("undo").disabled = !history.canUndo;
  $("redo").disabled = !history.canRedo;
  if (!findings.length) {
    const p = document.createElement("p");
    p.textContent = total
      ? "Nenhum apontamento corresponde aos filtros."
      : "Nenhum apontamento nesta revisão.";
    $("list").append(p);
  }
  for (const finding of findings) {
    const b = document.createElement("button");
    b.textContent =
      ref(finding.id) +
      " · p. " +
      (filters.page ?? finding.page) +
      " · " +
      finding.status +
      (finding.comment ? " — " + finding.comment.slice(0, 80) : "");
    b.classList.toggle("active", finding.id === selected);
    b.setAttribute("aria-pressed", String(finding.id === selected));
    b.onclick = () => navigateToFinding(finding, filters.page);
    $("list").append(b);
  }
}
function refreshMarks() {
  const c = marksLayer;
  const ctx = c.getContext("2d");
  ctx.clearRect(0, 0, c.width, c.height);
  for (const mark of review.marks) {
    if (mark.page === pageNo) {
      const visible = editingMark?.original === mark ? editingMark.preview : mark;
      paint(ctx, visible, c.width, c.height);
    }
  }
  if ($("tool").value === "Selecionar") {
    const mark = editingMark?.preview ?? selectedMark();
    if (selected !== null) {
      for (const other of currentMarks()) {
        if (other.id !== mark?.id) paintSelection(ctx, other, width, height, false);
      }
    }
    if (mark) paintSelection(ctx, mark, width, height);
  }
  if (drawing) paint(ctx, drawing, c.width, c.height);
  if (placementPreview) {
    for (const mark of placementPreview) {
      paint(
        ctx,
        {
          ...mark,
          findingId: review.lastFindingId + 1,
          style: { ...mark.style, opacity: mark.style.opacity * 0.6 },
        },
        c.width,
        c.height,
      );
    }
  }
}
async function show(n) {
  if (!doc) return;
  const token = ++version;
  ready = false;
  updateTextAction();
  cancelPointer();
  placementPreview = null;
  pageNo = Math.min(Math.max(1, Math.round(Number(n) || 1)), doc.numPages);
  if (findingFocus?.page !== pageNo) findingFocus = null;
  refreshFindingMarks();
  $("page").value = pageNo;
  $("prev").disabled = pageNo <= 1;
  $("next").disabled = pageNo >= doc.numPages;
  try {
    const page = await doc.getPage(pageNo);
    if (token !== version) return;
    const base = page.getViewport({ scale: 1 });
    const zoom =
      $("zoom").value === "fit"
        ? Math.max(100, $("scroll").clientWidth - 36) / base.width
        : Number($("zoom").value);
    const css = page.getViewport({ scale: zoom }),
      px = Math.min(
        devicePixelRatio || 1,
        3600 / Math.max(css.width, css.height),
      );
    const viewport = page.getViewport({ scale: zoom * px }),
      c = document.createElement("canvas");
    c.width = Math.ceil(viewport.width);
    c.height = Math.ceil(viewport.height);
    await page.render({ canvasContext: c.getContext("2d"), viewport }).promise;
    if (token !== version) return;
    width = css.width;
    height = css.height;
    c.id = "pageCanvas";
    $("pageCanvas").replaceWith(c);
    const layer = $("marks");
    for (const el of [c, layer, $("paper")]) {
      el.style.width = width + "px";
      el.style.height = height + "px";
    }
    layer.width = c.width;
    layer.height = c.height;
    refreshMarks();
    ready = true;
    applyFindingFocus();
    document.querySelector(".textLayer")?.remove();
    const text = document.createElement("div");
    text.className = "textLayer";
    text.style.setProperty("--total-scale-factor", zoom * page.userUnit);
    text.style.setProperty("--scale-round-x", "1px");
    text.style.setProperty("--scale-round-y", "1px");
    layer.before(text);
    await new pdfjs.TextLayer({
      textContentSource: page.streamTextContent(),
      container: text,
      viewport: css,
    }).render();
  } catch (e) {
    if (token === version) message("Falha ao exibir página: " + e.message);
  }
}
async function load(input) {
  if (
    !input ||
    (history.dirty && !confirm("Descartar as alterações que ainda não foram salvas?"))
  )
    return;
  const saved = input.name.toLowerCase().endsWith(".revisa");
  const data = saved
    ? unpack(input.bytes)
    : { pdf: input.bytes, review: createReview(input.name) };
  const next = await pdfjs.getDocument({
    data: data.pdf.slice(),
    isEvalSupported: false,
    cMapUrl: "/vendor/pdfjs/cmaps/",
    cMapPacked: true,
    standardFontDataUrl: "/vendor/pdfjs/standard_fonts/",
    wasmUrl: "/vendor/pdfjs/wasm/",
  }).promise;
  const outsidePdf = ({ page }) => page > next.numPages;
  if (
    data.review.findings.some(outsidePdf) ||
    data.review.marks.some(outsidePdf)
  ) {
    await next.destroy();
    throw Error("A revisão indica uma página que não existe no PDF.");
  }
  await closeComparison();
  lastQuery = "";
  const old = doc;
  version++;
  doc = next;
  bytes = data.pdf;
  review = data.review;
  sourcePath = saved ? null : input.path;
  history = createReviewHistory();
  findingFocus = null;
  cancelPointer();
  resetFindingFilters();
  $("finding-page").max = doc.numPages;
  $("mark-target").value = "new";
  setTool("Ler");
  $("name").textContent = review.name;
  $("total").textContent = "/ " + doc.numPages;
  $("page").max = doc.numPages;
  $("welcome").hidden = true;
  $("workspace").hidden = false;
  $("save").disabled = $("export").disabled = $("export-report").disabled = false;
  selectFinding(null);
  await show(1);
  await old?.destroy();
  message("Documento aberto. Escolha uma ferramenta para marcar a página.");
}
$("start").onclick = $("open").onclick = () =>
  run(async () => load(await choose($("file"))));
$("file").onchange = () =>
  run(async () => {
    const f = $("file").files[0];
    $("file").value = "";
    if (f)
      await load({
        name: f.name,
        bytes: new Uint8Array(await f.arrayBuffer()),
      });
  });
$("prev").onclick = () => show(pageNo - 1);
$("next").onclick = () => show(pageNo + 1);
$("page").onchange = (e) => show(e.target.value);
$("zoom").onchange = () => show(pageNo);
let resizeTimer, lastScrollWidth;
new ResizeObserver(() => {
  const scrollWidth = $("scroll").clientWidth;
  if (scrollWidth === lastScrollWidth) return;
  lastScrollWidth = scrollWidth;
  clearTimeout(resizeTimer);
  if (doc && $("zoom").value === "fit")
    resizeTimer = setTimeout(() => show(pageNo), 120);
}).observe($("scroll"));
function mode() {
  const kind = $("tool").value;
  const selecting = kind === "Selecionar";
  const canDraw = kinds.includes(kind) && !placement;
  $("drawing-options").hidden = !canDraw;
  $("placement-options").hidden = !placement;
  $("mark-width-label").hidden = kind === "Destaque" || kind === "Nota";
  $("callout-text-label").hidden = kind !== "Chamada";
  $("apply-mark-style").disabled = !canDraw;
  marksLayer.style.pointerEvents = canDraw || selecting || placement ? "auto" : "none";
  marksLayer.style.cursor = selecting ? "default" : "crosshair";
  updateTextAction();
}
function setTool(kind, style = defaultStyle(kind)) {
  cancelPointer();
  placement = placementPreview = null;
  $("tool").value = kind;
  $("mark-color").value = style.color.toLowerCase();
  $("mark-width").value = style.width;
  $("mark-opacity").value = Number((style.opacity * 100).toFixed(6));
  $("callout-text").value = "";
  mode();
  if (review) refreshMarks();
}
$("tool").onchange = () => {
  const kind = $("tool").value;
  setTool(kind);
  if (kind === "Chamada")
    message("Clique no alvo para criar a chamada ou arraste do alvo até a posição da caixa.");
};
function currentTool() {
  const kind = $("tool").value;
  const style = {
    color: $("mark-color").value,
    width: $("mark-width").valueAsNumber,
    opacity: $("mark-opacity").valueAsNumber / 100,
  };
  return kinds.includes(kind) && validStyle(style) ? { kind, style } : null;
}
function modelSource() {
  if (!ready) return null;
  const marks = currentMarks();
  return marks.length && marks.every(({ textAnchor }) => !textAnchor)
    ? { marks, size: { width, height } }
    : null;
}

function activeTextLayer() {
  return ready && !placement && $("tool").value === "Ler"
    ? $("paper").querySelector(".textLayer")
    : null;
}

function updateTextAction() {
  const selection = window.getSelection();
  const range = textRange(selection, activeTextLayer());
  $("comment-selection").disabled = !range || !selection.toString().trim();
}
document.addEventListener("selectionchange", updateTextAction);

const textAction = $("comment-selection");
textAction.onpointerdown = (event) => event.preventDefault();
textAction.onclick = () => {
  const selection = window.getSelection();
  const geometry = selectedTextGeometry(
    selection, activeTextLayer(), marksLayer.getBoundingClientRect(),
  );
  if (!geometry) return;
  if (commitMarks([{ kind: "Destaque", ...geometry }], "new", { author: $("author").value })) {
    selection.removeAllRanges();
    updateTextAction();
    message("Trecho citado no apontamento " + ref(selected) + ".");
  }
};
function selectedMark() {
  return review.marks.find(({ id, page }) => id === activeMarkId && page === pageNo);
}
$("finding-mark").onchange = () => {
  cancelPointer();
  const mark = currentMarks().find(({ id }) => String(id) === $("finding-mark").value);
  if (mark) selectFinding(review.findings.find(({ id }) => id === selected), mark);
  refreshMarks();
};
const library = connectLibrary({
  canApply: () => !!doc,
  tool: currentTool,
  modelSource,
  use(item) {
    if (item.type === "preset") {
      setTool(item.kind, item.style);
      message(
        "Estilo “" +
          item.name +
          "” aplicado à próxima " +
          item.kind.toLowerCase() +
          ".",
      );
      return;
    }
    setTool("Ler");
    placement = item;
    $("placement-name").textContent =
      "Clique na página para posicionar “" + item.name + "”.";
    message("A composição será criada como um novo apontamento.");
    mode();
  },
});
function refreshGroupControls() {
  const mark = selectedMark();
  const calloutField = $("selected-callout-text");
  const isCallout = mark?.kind === "Chamada";
  $("selected-callout").hidden = !isCallout;
  if (isCallout && editingField?.element !== calloutField) calloutField.value = mark.text;
  const count = selected === null ? 0 :
    review.marks.filter(({ findingId }) => findingId === selected).length;
  $("mark-group").hidden = !mark && selected === null;
  $("mark-group-controls").hidden = !mark;
  $("group-summary").textContent = selected === null
    ? "Marca livre"
    : ref(selected) + " · " + count + (count === 1 ? " marca" : " marcas");
  const target = $("group-target");
  const previous = target.value;
  const destinations = review.findings.filter(({ id }) => id !== mark?.findingId);
  target.replaceChildren(
    new Option("Escolher apontamento", ""),
    ...destinations.map(({ id, comment }) =>
      new Option(ref(id) + (comment ? " · " + comment.slice(0, 54) : ""), id),
    ),
  );
  if (destinations.some(({ id }) => String(id) === previous)) target.value = previous;
  $("group-link").disabled = !target.value;
  $("group-release").hidden = !mark || mark.findingId === null;
  $("group-start").hidden = !mark || mark.findingId !== null;
  $("group-release-all").hidden = count <= 1;
}

function applyGroupChange(state, markId, findingId, notice) {
  if (!state) return;
  cancelPointer();
  remember();
  Object.assign(review, state);
  changed();
  const mark = review.marks.find(({ id }) => id === markId);
  const finding = review.findings.find(({ id }) => id === findingId);
  selectFinding(finding, mark);
  refreshMarks();
  message(notice);
}

function describeFinding({ id, author, status, comment, reply }) {
  return ref(id) + " · " + status + (author ? " · " + author : "") +
    (comment ? "\nComentário: " + comment : "") +
    (reply ? "\nResposta: " + reply : "");
}

$("group-target").onchange = () => {
  $("group-link").disabled = !$("group-target").value;
};
$("group-link").onclick = () => {
  finishField();
  const mark = selectedMark();
  if (!mark) return;
  const plan = linkMark(review, mark.id, Number($("group-target").value));
  if (!plan) return;
  const target = ref(plan.target.id);
  const absorb = plan.source && !plan.conflicts.length
    ? " Os dados de " + ref(plan.source.id) + " foram reunidos em " + target + "."
    : "";
  const notice = "Marca vinculada a " + target + "." + absorb;
  if (!plan.conflicts.length) {
    applyGroupChange(plan.state, mark.id, plan.target.id, notice);
    return;
  }

  const dialog = $("group-conflict");
  pendingGroup = { plan, markId: mark.id, review };
  $("group-conflict-title").textContent = "Unir " + ref(plan.source.id) + " a " + target;
  $("group-conflict-content").textContent =
    describeFinding(plan.target) + "\n\n" + describeFinding(plan.source);
  dialog.returnValue = "cancel";
  dialog.showModal();
};
$("group-conflict").addEventListener("close", (event) => {
  const pending = pendingGroup;
  pendingGroup = null;
  if (!pending || pending.review !== review || event.target.returnValue !== "merge") return;
  const { plan, markId } = pending;
  applyGroupChange(
    plan.state, markId, plan.target.id, "Apontamentos unidos em " + ref(plan.target.id) + ".",
  );
});
$("group-release").onclick = () => {
  const mark = selectedMark();
  if (!mark || mark.findingId === null) return;
  applyGroupChange(
    releaseMarks(review, mark.findingId, mark.id), mark.id, null,
    "Marca solta. Os textos continuam em " + ref(mark.findingId) + ".",
  );
};
$("group-release-all").onclick = () => {
  if (selected === null) return;
  applyGroupChange(
    releaseMarks(review, selected), null, selected,
    "Grupo desfeito. As marcas ficaram livres e os textos continuam em " + ref(selected) + ".",
  );
};
$("group-start").onclick = () => {
  const mark = selectedMark();
  if (!mark) return;
  try {
    const next = startFinding(review, mark.id);
    if (next) applyGroupChange(
      next, mark.id, next.lastFindingId, "Apontamento " + ref(next.lastFindingId) + " criado.",
    );
  } catch (error) {
    message(error.message);
  }
};

$("save-mark-style").onclick = () => {
  const mark = selectedMark();
  if (mark) library.capturePreset(mark);
};
$("apply-mark-style").onclick = () => {
  const mark = selectedMark();
  const tool = currentTool();
  if (!mark || !tool) {
    message(
      "Escolha uma ferramenta e informe cor, espessura e opacidade válidas.",
    );
    return;
  }
  const style = mark.style ?? defaultStyle(mark.kind);
  if (
    style.color.toLowerCase() === tool.style.color &&
    style.width === tool.style.width &&
    style.opacity === tool.style.opacity
  ) return;
  remember();
  mark.style = tool.style;
  changed();
  list();
  refreshMarks();
};
function cancelPlacement() {
  if (!placement) return;
  setTool("Ler");
  message("Colocação cancelada.");
}
$("cancel-placement").onclick = cancelPlacement;
window.addEventListener("keydown", (event) => {
  if (!doc || busy || document.querySelector("dialog[open]")) return;
  if (event.key === "Escape") {
    if (placement) cancelPlacement();
    else if (pointerId !== undefined) {
      event.preventDefault();
      const editing = Boolean(editingMark);
      cancelPointer();
      message(editing ? "Ajuste cancelado." : "Marcação cancelada.");
    } else if (editingField) {
      event.preventDefault();
      const { element } = editingField;
      finishField(true);
      element.blur();
      message("Edição de texto cancelada.");
    }
    return;
  }
  if (
    !(event.ctrlKey || event.metaKey) || event.altKey ||
    event.target.matches?.("input, textarea, select") || event.target.isContentEditable
  ) return;
  const key = event.key.toLowerCase();
  if (key !== "z" && key !== "y") return;
  event.preventDefault();
  applyHistory(key === "y" || event.shiftKey ? "redo" : "undo");
});
function pagePoint(e) {
  const r = marksLayer.getBoundingClientRect();
  return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height];
}

function capturePointer(e) {
  pointerId = e.pointerId;
  marksLayer.setPointerCapture(pointerId);
}

function endPointer() {
  const captured = pointerId;
  pointerId = undefined;
  drawing = editingMark = null;
  if (marksLayer.hasPointerCapture(captured))
    marksLayer.releasePointerCapture(captured);
  if ($("tool").value === "Selecionar") marksLayer.style.cursor = "default";
}

function cancelPointer() {
  if (pointerId === undefined) return;
  endPointer();
  if (ready) refreshMarks();
}

function beginMarkEdit(e, point) {
  const current = selectedMark();
  const handle = current && handleAt(selectionHandles(current), point, width, height);
  const ctx = marksLayer.getContext("2d");
  const tolerance = (pointerTolerance * marksLayer.width) / width;
  const mark = handle ? current : review.marks.findLast(
    (candidate) => candidate.page === pageNo && hitMark(ctx, candidate, point, tolerance),
  );
  const finding = mark && review.findings.find(({ id }) => id === mark.findingId);
  selectFinding(finding, mark);
  if (mark) {
    message("Marca " + mark.id + " selecionada · " + mark.kind + " · " +
      (finding ? ref(finding.id) : "Livre") + ".");
    if (mark.textAnchor) {
      message("Marca " + mark.id + " selecionada · Destaque vinculado ao texto.");
    } else {
      editingMark = { original: mark, preview: mark, start: point, handle };
      capturePointer(e);
    }
  } else message("Nenhuma marca selecionada.");
  refreshMarks();
}

function updateMarkEdit(e) {
  const [x, y] = pagePoint(e);
  const { original, start, handle } = editingMark;
  const dx = x - start[0];
  const dy = y - start[1];
  const points = Math.hypot(dx * width, dy * height) < 3
    ? original.points
    : adjustedPoints(original.points, [dx, dy], handle, { kind: original.kind, width, height });
  editingMark.preview = { ...original, points };
  marksLayer.style.cursor = handle ? "move" : "grabbing";
}
function commitMarks(marks, target, fields = {}) {
  try {
    finishField();
    const before = snapshotReview(review);
    const finding = appendMarks(review, pageNo, marks, target, fields);
    remember(before);
    changed();
    selectFinding(finding, review.marks.at(-marks.length));
    if (target === "new") $("comment").focus();
    refreshMarks();
    return true;
  } catch (error) {
    message(error.message);
    refreshMarks();
    return false;
  }
}
marksLayer.onpointerdown = (e) => {
  if (!ready || e.button !== 0 || !e.isPrimary || pointerId !== undefined) return;
  const point = pagePoint(e);
  if ($("tool").value === "Selecionar") {
    beginMarkEdit(e, point);
    return;
  }
  const anchor = point.map(clamp);
  if (placement) {
    const marks = placeModel(placement, anchor, { width, height });
    if (!marks) {
      message("Mova a âncora para que todas as marcas caibam na folha.");
      return;
    }
    const { name, comment } = placement;
    if (commitMarks(marks, "new", { comment })) {
      setTool("Ler");
      message("Modelo “" + name + "” inserido em " + ref(selected) + ".");
    }
    return;
  }
  const tool = currentTool();
  if (!tool) {
    message("Informe cor, espessura e opacidade válidas.");
    return;
  }
  const target = $("mark-target").value;
  drawingTarget =
    target === "free" ? null : target === "selected" ? selected : "new";
  drawing = {
    ...tool,
    findingId:
      drawingTarget === "new" ? review.lastFindingId + 1 : drawingTarget,
    points: [anchor],
  };
  if (tool.kind === "Chamada") {
    drawing.points.push(...createCalloutBox(anchor, width, height, true));
    drawing.text = $("callout-text").value;
  }
  capturePointer(e);
  refreshMarks();
};
function move(e) {
  if (!ready || !e.isPrimary) return;
  if (placement) {
    placementPreview = placeModel(placement, pagePoint(e).map(clamp), { width, height });
  } else if (pointerId !== e.pointerId) {
    return;
  } else if (editingMark) {
    updateMarkEdit(e);
  } else if (drawing) {
    const end = pagePoint(e).map(clamp);
    if (drawing.kind === "Caneta") drawing.points.push(end);
    else if (drawing.kind === "Chamada") {
      const [anchor] = drawing.points;
      const besideTip = Math.hypot((anchor[0] - end[0]) * width, (anchor[1] - end[1]) * height) < 3;
      drawing.points.splice(1, 2, ...createCalloutBox(end, width, height, besideTip));
    }
    else if (drawing.kind !== "Nota") drawing.points[1] = end;
  } else return;
  refreshMarks();
}
marksLayer.onpointermove = move;
marksLayer.onpointerleave = () => {
  if (!placementPreview) return;
  placementPreview = null;
  refreshMarks();
};
marksLayer.onpointercancel = marksLayer.onlostpointercapture = (e) => {
  if (pointerId === e.pointerId) cancelPointer();
};
marksLayer.onpointerup = (e) => {
  if (pointerId !== e.pointerId) return;
  move(e);
  const edit = editingMark;
  const mark = drawing;
  endPointer();
  if (!edit) {
    commitMarks([mark], drawingTarget, { author: $("author").value });
    return;
  }
  if (edit.preview.points !== edit.original.points) {
    remember();
    edit.original.points = edit.preview.points;
    changed();
    list();
    message("Marca " + edit.original.id + " ajustada.");
  }
  refreshMarks();
};
function writeField(record, key, value) {
  if (!record || record[key] === value) return;
  remember();
  record[key] = value;
  changed();
  list();
  if (key === "text") refreshMarks();
}

function finishField(cancel = false) {
  if (!editingField) return;
  const { record, key, element } = editingField;
  editingField = null;
  if (cancel) element.value = record[key];
  else writeField(record, key, element.value);
}

for (const [id, key] of [["author", "author"], ["comment", "comment"], ["reply", "reply"], ["selected-callout-text", "text"]]) {
  const element = $(id);
  element.onfocus = () => {
    const record = key === "text" ? selectedMark() : review.findings.find(({ id }) => id === selected);
    if (record) editingField = { record, key, element };
  };
  element.onblur = () => {
    if (editingField?.element === element) finishField();
  };
}
$("status").onchange = () =>
  writeField(review.findings.find(({ id }) => id === selected), "status", $("status").value);
for (const id of ["finding-search", "finding-page"]) $(id).oninput = list;
for (const id of ["finding-author", "filter", "finding-sort"]) $(id).onchange = list;
$("clear-finding-filters").onclick = () => {
  resetFindingFilters();
  list();
  $("finding-search").focus();
};
$("delete").onclick = () => {
  if (selected === null) return;
  cancelPointer();
  finishField();
  remember();
  review.findings = review.findings.filter(
    (finding) => finding.id !== selected,
  );
  review.marks = review.marks.filter((mark) => mark.findingId !== selected);
  changed();
  selectFinding(null);
  refreshMarks();
};
function applyHistory(action) {
  cancelPointer();
  finishField();
  if (!history[action](review)) return;
  changed();
  selectFinding(null);
  refreshMarks();
  message(action === "undo" ? "Alteração desfeita." : "Alteração refeita.");
}
$("undo").onclick = () => applyHistory("undo");
$("redo").onclick = () => applyHistory("redo");
const stem = () => review.name.replace(/\.pdf$/i, "");
$("save").onclick = () =>
  run(async () => {
    if (await deliver(pack(bytes, review), stem() + ".revisa", sourcePath)) {
      history.markSaved();
      changed();
      message("Revisão salva com o PDF original e os apontamentos.");
    }
  });
$("export").onclick = () =>
  run(async () => {
    message("Preparando PDF com marcações e relatório…");
    if (
      await deliver(
        await annotated(bytes, doc, review),
        stem() + "-comentado.pdf",
        sourcePath,
      )
    )
      message("PDF comentado exportado.");
    else message("Exportação cancelada.");
  });
$("export-report").onclick = () =>
  run(async () => {
    message("Preparando relatório avulso…");
    if (await deliver(await report(doc, review), stem() + "-relatorio.pdf", sourcePath))
      message("Relatório avulso exportado.");
    else message("Exportação cancelada.");
  });
window.addEventListener("beforeunload", (e) => {
  const pendingText = editingField &&
    editingField.element.value !== editingField.record[editingField.key];
  if (history.dirty || pendingText) {
    e.preventDefault();
    e.returnValue = "";
  }
});
let comparison,
  comparisonRender = 0;
async function drawComparison() {
  if (!comparison) return;
  const serial = ++comparisonRender;
  const n = Math.max(
    1,
    Math.min(
      comparison.numPages,
      Math.round(Number($("otherPage").value) || 1),
    ),
  );
  $("otherPage").value = n;
  const page = await comparison.getPage(n),
    base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({
    scale: 1500 / Math.max(base.width, base.height),
  });
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  await page.render({ canvasContext: canvas.getContext("2d"), viewport })
    .promise;
  if (serial === comparisonRender) {
    canvas.id = "otherCanvas";
    $("otherCanvas").replaceWith(canvas);
  }
}
async function closeComparison() {
  const old = comparison;
  comparison = null;
  comparisonRender++;
  $("comparison").hidden = true;
  document.querySelector(".split").classList.remove("comparing");
  await old?.destroy();
}
async function compare(input) {
  if (!input) return;
  const next = await pdfjs.getDocument({
    data: input.bytes,
    isEvalSupported: false,
    standardFontDataUrl: "/vendor/pdfjs/standard_fonts/",
    cMapUrl: "/vendor/pdfjs/cmaps/",
    cMapPacked: true,
    wasmUrl: "/vendor/pdfjs/wasm/",
  }).promise;
  await closeComparison();
  comparison = next;
  $("otherName").textContent = input.name;
  $("otherPage").max = next.numPages;
  $("otherPage").value = Math.min(next.numPages, pageNo);
  $("comparison").hidden = false;
  document.querySelector(".split").classList.add("comparing");
  await drawComparison();
}
$("compare").onclick = () =>
  run(async () => compare(await choose($("otherFile"))));
$("otherFile").onchange = () =>
  run(async () => {
    const f = $("otherFile").files[0];
    $("otherFile").value = "";
    if (f)
      await compare({
        name: f.name,
        bytes: new Uint8Array(await f.arrayBuffer()),
      });
  });
$("otherPage").onchange = () => run(drawComparison);
$("closeCompare").onclick = () => run(closeComparison);
let lastQuery = "";
$("find").onclick = () =>
  run(async () => {
    const q = $("query").value.trim().toLocaleLowerCase();
    if (!q) return;
    for (let i = 0; i < doc.numPages; i++) {
      const n =
        ((pageNo - 1 + i + (lastQuery === q ? 1 : 0)) % doc.numPages) + 1;
      const page = await doc.getPage(n),
        content = await page.getTextContent();
      if (
        content.items
          .map((item) => item.str || "")
          .join(" ")
          .toLocaleLowerCase()
          .includes(q)
      ) {
        lastQuery = q;
        await show(n);
        message("Texto localizado na página " + n + ".");
        return;
      }
    }
    message("Texto não encontrado no documento.");
  });
$("query").onkeydown = (e) => {
  if (e.key === "Enter") $("find").click();
};
