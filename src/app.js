import {
  kinds,
  statuses,
  ref,
  pack,
  unpack,
  paint,
  createReview,
  appendMarks,
  defaultStyle,
  validStyle,
} from "./review.js";
import { createThumbnails } from "./thumbnails.js";
import { anchoredScroll, clampZoom, connectViewport, viewScale } from "./viewport-controls.js";
import { queryTerm, searchDocument } from "./text-search.js";
import { outlineList, outlinePage, pageLabel } from "./document-navigation.js";
import { createRenderSlot, rasterScale, releaseCanvas } from "./render-jobs.js";
import { choose, deliver } from "./io.js";
import { annotated } from "./export.js";
import { placeModel } from "./library.js";
import { connectLibrary } from "./library-panel.js";
const pdfModule = "/vendor/pdfjs/pdf.min.mjs";
const pdfjs = await import(/* @vite-ignore */ pdfModule);
pdfjs.GlobalWorkerOptions.workerSrc = "/vendor/pdfjs/pdf.worker.min.mjs";
const $ = (id) => document.getElementById(id);
const message = (s) => ($("message").textContent = s);
const thumbnails = createThumbnails($("thumbnail-list"), (page) => show(page));
let navigation = null, pageLabels, outlineRequest = 0;

function setNavigation(mode) {
  navigation = mode;
  $("document-navigation").hidden = !mode;
  $("thumbnail-list").hidden = mode !== "thumbnails";
  $("outline-list").hidden = mode !== "outline";
  $("toggle-thumbnails").setAttribute("aria-expanded", String(mode === "thumbnails"));
  $("toggle-outline").setAttribute("aria-expanded", String(mode === "outline"));
  thumbnails.setVisible(mode === "thumbnails");
}
$("toggle-thumbnails").onclick = () =>
  setNavigation(navigation === "thumbnails" ? null : "thumbnails");
$("toggle-outline").onclick = () =>
  setNavigation(navigation === "outline" ? null : "outline");

function updatePageLabel() {
  const label = pageLabel(pageLabels, pageNo);
  $("page-label").textContent = label ? "Rótulo " + label : "";
  $("page-label").hidden = !label;
}

function loadNavigation(source) {
  pageLabels = null;
  updatePageLabel();
  if (navigation === "outline") setNavigation(null);
  $("toggle-outline").hidden = true;
  $("outline-list").replaceChildren();
  source.getPageLabels().then((labels) => {
    if (doc !== source) return;
    pageLabels = labels;
    thumbnails.setLabels(labels);
    updatePageLabel();
  }).catch(() => {});
  source.getOutline().then((items) => {
    if (doc !== source || !items?.length) return;
    const tree = outlineList(items, async (dest) => {
      const request = ++outlineRequest;
      const page = await outlinePage(source, dest);
      if (doc !== source || request !== outlineRequest) return;
      if (page) show(page);
      else message("Destino indisponível no PDF.");
    });
    $("outline-list").append(tree);
    $("toggle-outline").hidden = false;
  }).catch(() => {});
}
let doc,
  bytes,
  review,
  pageNo = 1,
  selected = null,
  dirty = false,
  sourcePath,
  drawing,
  drawingTarget,
  placement,
  placementPreview,
  editingField,
  history = [],
  busy = false;
let width = 0,
  height = 0,
  ready = false,
  displayedPage = 0,
  appliedZoom = 1,
  pendingZoom,
  zoomFrame;
const viewerScroll = $("scroll");
const pageRender = createRenderSlot();
const comparisonRender = createRenderSlot();
const viewportCursor = connectViewport({
  area: viewerScroll,
  paper: $("paper"),
  tool: () => $("tool").value,
  canPanTouch: () => $("tool").value === "Ler" && !placement,
  hasDocument: () => Boolean(doc && !busy),
  currentZoom: () => pendingZoom?.scale ?? appliedZoom,
  cancelDrawing() {
    drawing = null;
    placementPreview = null;
    if (ready) refreshMarks();
  },
  zoom(scale, anchor) {
    if (displayedPage !== pageNo) return;
    const option = $("custom-zoom");
    scale = clampZoom(scale);
    option.value = String(scale);
    option.textContent = Math.round(scale * 100) + "%";
    option.hidden = false;
    $("zoom").value = option.value;
    pendingZoom = { page: pageNo, scale, anchor };
    if (!zoomFrame) zoomFrame = requestAnimationFrame(() => {
      zoomFrame = 0;
      if (pendingZoom?.page === pageNo) show(pageNo);
    });
  },
});
for (const k of kinds) $("tool").add(new Option(k, k));
for (const s of statuses)
  for (const id of ["status", "filter"]) $(id).add(new Option(s, s));
async function run(fn) {
  if (busy) return;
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
  dirty = true;
  $("name").textContent = review.name + " •";
}
function snapshot() {
  const { findings, marks } = review;
  return structuredClone({ findings, marks });
}
function remember(state = snapshot()) {
  history.push(state);
  if (history.length > 50) history.shift();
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
  const previous = select.value;
  select.replaceChildren(
    ...marks.map((mark) => new Option(mark.kind + " · " + mark.id, mark.id)),
  );
  if (marks.some((mark) => String(mark.id) === previous))
    select.value = previous;
  $("finding-marks").hidden = !marks.length;
}
function selectFinding(finding) {
  selected = finding?.id ?? null;
  editingField = null;
  const target = $("mark-target").options[2];
  target.textContent = finding
    ? "Adicionar a " + ref(finding.id)
    : "Apontamento selecionado";
  target.disabled = !finding;
  if (!finding && $("mark-target").value === "selected")
    $("mark-target").value = "new";
  $("editor").hidden = !finding;
  if (finding) {
    const mark = primaryMark(finding);
    $("itemTitle").textContent =
      ref(finding.id) + (mark ? " · " + mark.kind : "");
    for (const key of ["author", "comment", "reply", "status"])
      $(key).value = finding[key];
  }
  refreshFindingMarks();
  list();
}
function list() {
  const filter = $("filter").value;
  const findings = review.findings.filter(
    (finding) => filter === "Todas" || finding.status === filter,
  );
  $("list").replaceChildren();
  $("undo").disabled = history.length === 0;
  if (!findings.length) {
    const p = document.createElement("p");
    p.textContent = "Nenhum apontamento nesta lista.";
    $("list").append(p);
  }
  for (const finding of findings) {
    const b = document.createElement("button");
    b.textContent =
      ref(finding.id) +
      " · p. " +
      finding.page +
      " · " +
      finding.status +
      (finding.comment ? " — " + finding.comment.slice(0, 80) : "");
    b.classList.toggle("active", finding.id === selected);
    b.onclick = async () => {
      selectFinding(finding);
      if (!(await show(finding.page)) || selected !== finding.id) return;
      const [x, y] = primaryMark(finding)?.points[0] ?? [0, 0],
        area = $("scroll");
      area.scrollTo({
        left: width * x - area.clientWidth / 2,
        top: height * y - area.clientHeight / 2,
      });
    };
    $("list").append(b);
  }
}
function refreshMarks() {
  const c = $("marks"),
    ctx = c.getContext("2d");
  ctx.clearRect(0, 0, c.width, c.height);
  for (const mark of review.marks)
    if (mark.page === pageNo) paint(ctx, mark, c.width, c.height);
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
  const job = pageRender.start();
  outlineRequest++;
  const source = doc;
  ready = false;
  drawing = null;
  placementPreview = null;
  renderedText = null;
  $("find-overlay").replaceChildren();
  pageNo = Math.min(Math.max(1, Math.round(Number(n) || 1)), source.numPages);
  const number = pageNo;
  if (pendingZoom?.page !== number) pendingZoom = null;
  thumbnails.setPage(number);
  refreshFindingMarks();
  $("page").value = number;
  updatePageLabel();
  $("prev").disabled = number <= 1;
  $("next").disabled = number >= source.numPages;

  let canvas;
  try {
    const page = await source.getPage(number);
    if (!job.active) return;
    const base = page.getViewport({ scale: 1 });
    const zoom = viewScale($("zoom").value, base, {
      width: viewerScroll.clientWidth,
      height: viewerScroll.clientHeight,
    });
    const requestedZoom = pendingZoom;
    const css = page.getViewport({ scale: zoom });
    const px = rasterScale(css.width, css.height, devicePixelRatio || 1);
    const viewport = page.getViewport({ scale: zoom * px });
    canvas = document.createElement("canvas");
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    await job.wait(page.render({ canvasContext: canvas.getContext("2d"), viewport }));
    if (!job.active) return;

    const paper = $("paper");
    const text = document.createElement("div");
    text.className = "textLayer";
    text.style.setProperty("--total-scale-factor", zoom * page.userUnit);
    text.style.setProperty("--scale-round-x", "1px");
    text.style.setProperty("--scale-round-y", "1px");
    const textLayer = new pdfjs.TextLayer({
      textContentSource: page.streamTextContent(),
      container: text,
      viewport: css,
    });
    await job.wait(textLayer, textLayer.render());
    if (!job.active) return;

    width = css.width;
    height = css.height;
    const old = $("pageCanvas");
    canvas.id = "pageCanvas";
    old.replaceWith(canvas);
    releaseCanvas(old);
    const marks = $("marks");
    paper.querySelector(".textLayer")?.remove();
    marks.before(text);
    for (const el of [canvas, marks, paper]) {
      el.style.width = width + "px";
      el.style.height = height + "px";
    }
    marks.width = canvas.width;
    marks.height = canvas.height;
    refreshMarks();
    ready = true;
    displayedPage = number;
    appliedZoom = zoom;
    if (requestedZoom && requestedZoom === pendingZoom) {
      viewerScroll.scrollTo(anchoredScroll(requestedZoom.anchor, paper.getBoundingClientRect(), {
        left: viewerScroll.scrollLeft, top: viewerScroll.scrollTop,
      }));
      pendingZoom = null;
    }
    renderedText = { page: number, divs: textLayer.textDivs };
    paintSearch();
    return true;
  } catch (error) {
    if (job.active) message("Falha ao exibir página: " + error.message);
  } finally {
    if (canvas && !canvas.isConnected) releaseCanvas(canvas);
  }
}
async function load(input) {
  if (
    !input ||
    (dirty && !confirm("Descartar as alterações que ainda não foram salvas?"))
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
  clearSearch("Digite o texto a localizar.");
  $("query").value = "";
  const closingComparison = closeComparison();
  const old = doc;
  pageRender.cancel();
  releaseCanvas($("pageCanvas"));
  releaseCanvas($("marks"));
  $("paper").querySelector(".textLayer")?.remove();
  doc = next;
  displayedPage = 0;
  pendingZoom = null;
  thumbnails.setDocument(next);
  loadNavigation(next);
  bytes = data.pdf;
  review = data.review;
  sourcePath = saved ? null : input.path;
  history = [];
  dirty = false;
  drawing = null;
  $("filter").value = "Todas";
  $("mark-target").value = "new";
  setTool("Ler");
  $("name").textContent = review.name;
  $("total").textContent = "/ " + doc.numPages;
  $("page").max = doc.numPages;
  $("welcome").hidden = true;
  $("workspace").hidden = false;
  $("save").disabled = $("export").disabled = false;
  selectFinding(null);
  message("Documento aberto. Escolha uma ferramenta para marcar a página.");
  await Promise.all([show(1), old?.destroy(), closingComparison]);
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
$("zoom").onchange = () => {
  pendingZoom = null;
  show(pageNo);
};
let resizeTimer, lastScrollWidth, lastScrollHeight;
new ResizeObserver(() => {
  const { clientWidth, clientHeight } = viewerScroll;
  const widthChanged = clientWidth !== lastScrollWidth;
  const heightChanged = clientHeight !== lastScrollHeight;
  lastScrollWidth = clientWidth;
  lastScrollHeight = clientHeight;
  const mode = $("zoom").value;
  if (!doc || !((mode === "fit" && widthChanged) ||
      (mode === "whole" && (widthChanged || heightChanged)))) return;
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    if (["fit", "whole"].includes($("zoom").value)) show(pageNo);
  }, 120);
}).observe(viewerScroll);
function mode() {
  const kind = $("tool").value;
  const canDraw = kinds.includes(kind) && !placement;
  viewportCursor();
  $("drawing-options").hidden = !canDraw;
  $("placement-options").hidden = !placement;
  $("mark-width-label").hidden = kind === "Destaque" || kind === "Nota";
  $("callout-text-label").hidden = kind !== "Chamada";
  $("apply-mark-style").disabled = !canDraw;
  $("marks").style.pointerEvents = canDraw || placement ? "auto" : "none";
  $("marks").style.cursor = "crosshair";
}
function setTool(kind, style = defaultStyle(kind)) {
  placement = placementPreview = drawing = null;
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
    message("Arraste da ponta da seta até a posição da caixa.");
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
  return marks.length ? { marks, size: { width, height } } : null;
}
const selectedMark = () =>
  currentMarks().find((mark) => String(mark.id) === $("finding-mark").value);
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
  if (event.key !== "Escape" || !placement || $("tool-library").open) return;
  cancelPlacement();
});
function point(e) {
  const r = $("marks").getBoundingClientRect(),
    clamp = (n) => Math.max(0, Math.min(1, n));
  return [
    clamp((e.clientX - r.left) / r.width),
    clamp((e.clientY - r.top) / r.height),
  ];
}
function calloutBox([x, y]) {
  const unit = Math.min(width, height);
  const w = (0.3 * unit) / width;
  const h = (0.1 * unit) / height;
  const left = Math.min(x, 1 - w);
  const top = Math.min(y, 1 - h);
  return [
    [left, top],
    [Math.min(1, left + w), Math.min(1, top + h)],
  ];
}
function commitMarks(marks, target, fields = {}) {
  try {
    const before = snapshot();
    const finding = appendMarks(review, pageNo, marks, target, fields);
    remember(before);
    changed();
    if (finding) $("filter").value = "Todas";
    selectFinding(finding);
    if (target === "new") $("comment").focus();
    refreshMarks();
    return true;
  } catch (error) {
    message(error.message);
    refreshMarks();
    return false;
  }
}
$("marks").onpointerdown = (e) => {
  if (!ready || e.button !== 0 || !e.isPrimary || drawing) return;
  const anchor = point(e);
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
    drawing.points.push(...calloutBox(anchor));
    drawing.text = $("callout-text").value;
  }
  e.target.setPointerCapture(e.pointerId);
  refreshMarks();
};
function move(e) {
  if (!ready || !e.isPrimary) return;
  if (placement) {
    placementPreview = placeModel(placement, point(e), { width, height });
  } else if (drawing) {
    const end = point(e);
    if (drawing.kind === "Caneta") drawing.points.push(end);
    else if (drawing.kind === "Chamada")
      drawing.points.splice(1, 2, ...calloutBox(end));
    else if (drawing.kind !== "Nota") drawing.points[1] = end;
  } else return;
  refreshMarks();
}
$("marks").onpointermove = move;
$("marks").onpointerleave = () => {
  if (!placementPreview) return;
  placementPreview = null;
  refreshMarks();
};
$("marks").onpointercancel = () => {
  drawing = placementPreview = null;
  refreshMarks();
};
$("marks").onpointerup = (e) => {
  if (!drawing || !e.isPrimary) return;
  move(e);
  const mark = drawing;
  drawing = null;
  commitMarks([mark], drawingTarget, { author: $("author").value });
};
for (const key of ["author", "comment", "reply", "status"]) {
  $(key).onfocus = $(key).onblur = () => {
    editingField = null;
  };
  $(key).oninput = () => {
    const finding = review.findings.find((finding) => finding.id === selected);
    if (finding && finding[key] !== $(key).value) {
      if (editingField !== key) remember();
      editingField = key;
      finding[key] = $(key).value;
      changed();
      list();
    }
  };
}
$("filter").onchange = () => selectFinding(null);
$("delete").onclick = () => {
  if (selected === null) return;
  remember();
  review.findings = review.findings.filter(
    (finding) => finding.id !== selected,
  );
  review.marks = review.marks.filter((mark) => mark.findingId !== selected);
  changed();
  selectFinding(null);
  refreshMarks();
};
$("undo").onclick = () => {
  if (!history.length) return;
  // Keep the counters so an undone reference is never assigned to a different item.
  Object.assign(review, history.pop());
  changed();
  selectFinding(null);
  refreshMarks();
};
const stem = () => review.name.replace(/\.pdf$/i, "");
$("save").onclick = () =>
  run(async () => {
    if (await deliver(pack(bytes, review), stem() + ".revisa", sourcePath)) {
      dirty = false;
      $("name").textContent = review.name;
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
window.addEventListener("beforeunload", (e) => {
  if (dirty) {
    e.preventDefault();
    e.returnValue = "";
  }
});
let comparison;
async function drawComparison() {
  const source = comparison;
  if (!source) return;
  const job = comparisonRender.start();
  const n = Math.max(
    1,
    Math.min(source.numPages, Math.round(Number($("otherPage").value) || 1)),
  );
  $("otherPage").value = n;
  let canvas;
  try {
    const page = await source.getPage(n);
    if (!job.active) return;
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({
      scale: 1500 / Math.max(base.width, base.height),
    });
    canvas = document.createElement("canvas");
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    await job.wait(page.render({ canvasContext: canvas.getContext("2d"), viewport }));
    if (!job.active) return;
    const old = $("otherCanvas");
    canvas.id = "otherCanvas";
    old.replaceWith(canvas);
    releaseCanvas(old);
  } catch (error) {
    if (job.active) message("Falha ao exibir a comparação: " + error.message);
  } finally {
    if (canvas && !canvas.isConnected) releaseCanvas(canvas);
  }
}
async function closeComparison() {
  const old = comparison;
  comparison = null;
  comparisonRender.cancel();
  releaseCanvas($("otherCanvas"));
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
  drawComparison();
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
$("otherPage").onchange = drawComparison;
$("closeCompare").onclick = () => run(closeComparison);
let renderedText, searchTask, searchIndex = -1, revealResult;
let searchResults = [];

function searchStatus(text) {
  $("find-status").textContent = text;
  $("find-prev").disabled = $("find-next").disabled = !searchResults.length;
}

function clearSearch(status) {
  searchTask?.abort();
  searchTask = null;
  searchResults = [];
  searchIndex = -1;
  revealResult = null;
  $("find-overlay").replaceChildren();
  searchStatus(status);
}

function paintSearch() {
  const overlay = $("find-overlay");
  overlay.replaceChildren();
  const result = searchResults[searchIndex];
  if (!result || result.page !== pageNo || renderedText?.page !== pageNo) return;
  const paper = $("paper").getBoundingClientRect();
  let first;
  for (const { item, start, end } of result.segments) {
    const text = renderedText.divs[item]?.firstChild;
    if (!text || text.nodeType !== Node.TEXT_NODE || end > text.length) continue;
    const range = document.createRange();
    range.setStart(text, start);
    range.setEnd(text, end);
    for (const box of range.getClientRects()) {
      if (!box.width || !box.height) continue;
      first ??= box;
      const highlight = document.createElement("span");
      Object.assign(highlight.style, {
        left: box.left - paper.left + "px",
        top: box.top - paper.top + "px",
        width: box.width + "px",
        height: box.height + "px",
      });
      overlay.append(highlight);
    }
  }
  if (revealResult !== result) return;
  revealResult = null;
  if (!first) return;
  const area = viewerScroll.getBoundingClientRect();
  viewerScroll.scrollTo({
    left: viewerScroll.scrollLeft + (first.left + first.right - area.left - area.right) / 2,
    top: viewerScroll.scrollTop + (first.top + first.bottom - area.top - area.bottom) / 2,
  });
}

function jumpToResult(index) {
  if (!searchResults.length) return;
  searchIndex = (index + searchResults.length) % searchResults.length;
  const result = searchResults[searchIndex];
  revealResult = result;
  searchStatus((searchIndex + 1) + " de " + searchResults.length + " · página " + result.page);
  if (result.page === pageNo && renderedText?.page === pageNo) paintSearch();
  else if (result.page !== pageNo || ready) show(result.page);
}

$("find").onclick = async () => {
  if (!doc) return;
  const term = queryTerm($("query").value);
  clearSearch(term ? "Buscando no PDF…" : "Digite o texto a localizar.");
  if (!term) return;
  const task = new AbortController();
  searchTask = task;
  try {
    const { results, hasText } = await searchDocument(doc, term, task.signal);
    if (searchTask !== task) return;
    searchResults = results;
    if (results.length) jumpToResult(0);
    else searchStatus(hasText ? "Nenhuma ocorrência." : "Este PDF não tem texto pesquisável.");
  } catch (error) {
    if (searchTask === task) searchStatus("Falha na busca: " + error.message);
  } finally {
    if (searchTask === task) searchTask = null;
  }
};
$("query").oninput = () => clearSearch($("query").value.trim() ? "Pressione Enter para buscar." : "Digite o texto a localizar.");
$("query").onkeydown = (event) => {
  if (event.key === "Enter") $("find").click();
};
$("find-prev").onclick = () => jumpToResult(searchIndex - 1);
$("find-next").onclick = () => jumpToResult(searchIndex + 1);
