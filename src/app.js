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
import { filterFindings, findingAuthors, findingLocation } from "./finding-list.js";
import { choose, deliver } from "./io.js";
import { annotated, report } from "./export.js";
import { placeModel } from "./library.js";
import { connectLibrary } from "./library-panel.js";
const pdfModule = "/vendor/pdfjs/pdf.min.mjs";
const pdfjs = await import(/* @vite-ignore */ pdfModule);
pdfjs.GlobalWorkerOptions.workerSrc = "/vendor/pdfjs/pdf.worker.min.mjs";
const $ = (id) => document.getElementById(id);
const message = (s) => ($("message").textContent = s);
let doc,
  bytes,
  review,
  pageNo = 1,
  selected = null,
  dirty = false,
  sourcePath,
  version = 0,
  findingFocus,
  drawing,
  drawingTarget,
  placement,
  placementPreview,
  editingField,
  history = [],
  busy = false;
let width = 0,
  height = 0,
  ready = false;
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
  if (!focus || focus.id !== selected) return;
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
  $("undo").disabled = history.length === 0;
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
  const token = ++version;
  ready = false;
  drawing = null;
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
  await closeComparison();
  lastQuery = "";
  const old = doc;
  version++;
  doc = next;
  bytes = data.pdf;
  review = data.review;
  sourcePath = saved ? null : input.path;
  history = [];
  dirty = false;
  drawing = null;
  findingFocus = null;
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
  const canDraw = kind !== "Ler" && !placement;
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
for (const id of ["finding-search", "finding-page"]) $(id).oninput = list;
for (const id of ["finding-author", "filter", "finding-sort"]) $(id).onchange = list;
$("clear-finding-filters").onclick = () => {
  resetFindingFilters();
  list();
  $("finding-search").focus();
};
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
$("export-report").onclick = () =>
  run(async () => {
    message("Preparando relatório avulso…");
    if (await deliver(await report(doc, review), stem() + "-relatorio.pdf", sourcePath))
      message("Relatório avulso exportado.");
    else message("Exportação cancelada.");
  });
window.addEventListener("beforeunload", (e) => {
  if (dirty) {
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
