import {
  kinds,
  statuses,
  ref,
  pack,
  unpack,
  paint,
  createReview,
} from "./review.js";
import { choose, deliver } from "./io.js";
import { annotated } from "./export.js";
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
  drawing,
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
function remember() {
  const { findings, marks } = review;
  history.push(structuredClone({ findings, marks }));
  if (history.length > 50) history.shift();
}
function primaryMark(finding) {
  return review.marks.find(
    (mark) => mark.findingId === finding.id && mark.page === finding.page,
  );
}
function selectFinding(finding) {
  selected = finding?.id ?? null;
  $("editor").hidden = !finding;
  if (finding) {
    const mark = primaryMark(finding);
    $("itemTitle").textContent =
      ref(finding.id) + (mark ? " · " + mark.kind : "");
    for (const key of ["author", "comment", "reply", "status"])
      $(key).value = finding[key];
  }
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
      await show(finding.page);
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
}
async function show(n) {
  if (!doc) return;
  const token = ++version;
  ready = false;
  drawing = null;
  pageNo = Math.min(Math.max(1, Math.round(Number(n) || 1)), doc.numPages);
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
  $("filter").value = "Todas";
  $("tool").value = "Ler";
  mode();
  $("name").textContent = review.name;
  $("total").textContent = "/ " + doc.numPages;
  $("page").max = doc.numPages;
  $("welcome").hidden = true;
  $("workspace").hidden = false;
  $("save").disabled = $("export").disabled = false;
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
let resizeTimer;
new ResizeObserver(() => {
  clearTimeout(resizeTimer);
  if (doc && $("zoom").value === "fit")
    resizeTimer = setTimeout(() => show(pageNo), 120);
}).observe($("scroll"));
function mode() {
  $("marks").style.pointerEvents = $("tool").value === "Ler" ? "none" : "auto";
  $("marks").style.cursor = "crosshair";
}
$("tool").onchange = mode;
function point(e) {
  const r = $("marks").getBoundingClientRect(),
    clamp = (n) => Math.max(0, Math.min(1, n));
  return [
    clamp((e.clientX - r.left) / r.width),
    clamp((e.clientY - r.top) / r.height),
  ];
}
$("marks").onpointerdown = (e) => {
  if (!ready || e.button !== 0 || !e.isPrimary || drawing) return;
  const id = review.lastMarkId + 1;
  const findingId = review.lastFindingId + 1;
  if (!Number.isSafeInteger(id) || !Number.isSafeInteger(findingId)) {
    message(
      "A revisão atingiu o limite de numeração de marcas ou apontamentos.",
    );
    return;
  }
  drawing = {
    id,
    findingId,
    page: pageNo,
    kind: $("tool").value,
    points: [point(e)],
  };
  e.target.setPointerCapture(e.pointerId);
  refreshMarks();
};
function move(e) {
  if (!drawing || !e.isPrimary) return;
  if (drawing.kind === "Caneta") drawing.points.push(point(e));
  else if (drawing.kind !== "Nota") drawing.points[1] = point(e);
  refreshMarks();
}
$("marks").onpointermove = move;
$("marks").onpointercancel = () => {
  drawing = null;
  refreshMarks();
};
$("marks").onpointerup = (e) => {
  if (!drawing || !e.isPrimary) return;
  move(e);
  const mark = drawing;
  drawing = null;
  const finding = {
    id: mark.findingId,
    page: mark.page,
    author: $("author").value,
    comment: "",
    reply: "",
    status: "Aberto",
  };
  remember();
  review.findings.push(finding);
  review.marks.push(mark);
  review.lastFindingId = finding.id;
  review.lastMarkId = mark.id;
  changed();
  $("filter").value = "Todas";
  selectFinding(finding);
  refreshMarks();
  $("comment").focus();
};
for (const key of ["author", "comment", "reply", "status"]) {
  $(key).onfocus = () => {
    if (selected) remember();
  };
  $(key).oninput = () => {
    const finding = review.findings.find((finding) => finding.id === selected);
    if (finding) {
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
