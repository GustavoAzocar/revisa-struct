import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { availableParallelism, cpus, release, tmpdir, totalmem } from "node:os";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { chromium } from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import { preview } from "vite";
import { makeFixtures, scenarioIds, sha256 } from "./bench/pdf-fixtures.mjs";
import { performanceRegressions, sampleBrowserRss, summarize } from "./bench/pdf-metrics.mjs";

const { values } = parseArgs({ options: {
  samples: { type: "string", default: "3" },
  scenarios: { type: "string", default: scenarioIds.join(",") },
  modes: { type: "string", default: "solo,par" },
  out: { type: "string", default: "benchmark-results/resultados.json" },
  baseline: { type: "string" }, help: { type: "boolean", short: "h" },
} });
const viewport = { width: 1600, height: 1040 };
const timeout = 90_000;
const zoom = ".75";
const MiB = 1024 * 1024;
const note = "Marca de validação do benchmark RVS-30.";
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
const appInputs = ["index.html", "src", "src-tauri", "vite.config.js", "package-lock.json"];

const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const el = (page, id) => page.locator(`#${id}`);
const button = (page, name) => page.getByRole("button", { name, exact: true });

function options(input, accepted, label) {
  const entries = input.split(",");
  if (entries.some((entry) => !accepted.includes(entry)) || new Set(entries).size !== entries.length)
    throw Error(`${label} inválidos. Opções: ${accepted.join(", ")}.`);
  return entries;
}

async function observeFeedback(page) {
  await page.evaluate(() => {
    // Só observa a interface. As ações usam os mesmos controles de quem revisa o documento.
    const statuses = ["message", "find-status", "page-render-status", "comparison-render-status"]
      .map((id) => document.getElementById(id)).filter(Boolean);
    const state = () => {
      const feedback = statuses.filter((element) => !element.closest("[hidden]"))
        .map((element) => element.textContent.trim());
      if (document.body.classList.contains("busy")) feedback.push("Interface ocupada");
      return feedback.filter((text) => /^(interface ocupada|abrindo|carregando|renderizando|buscando|salvando|preparando)/iu.test(text));
    };
    let messages = new Set();
    const observer = new MutationObserver(() => {
      for (const message of state()) messages.add(message);
    });
    observer.observe(document.body, { attributes: true, attributeFilter: ["class"] });
    for (const element of statuses) observer.observe(element, { subtree: true, childList: true,
      characterData: true, attributes: true, attributeFilter: ["hidden"] });
    globalThis.__rvs30Probe = { reset() { messages = new Set(state()); }, read: () => [...messages] };
  });
}

async function open(page, name, file) {
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), button(page, name).click()]);
  await chooser.setFiles(file);
}

async function changedCanvas(handle) {
  await handle.waitForElementState("hidden", { timeout });
}

async function rendered(page, number, title, paired = false) {
  await page.waitForFunction(({ number, title, paired }) => {
    const id = (id) => document.getElementById(id);
    return !document.querySelector("main").inert && id("page").value === String(number) &&
      id("paper").querySelector(".textLayer")?.textContent.includes(title) &&
      (!paired || (id("otherPage").value === String(number) && Number.parseFloat(id("otherCanvas").style.width) > 0));
  }, { number, title, paired }, { timeout });
}

async function download(page, control, path, complete) {
  const [file] = await Promise.all([page.waitForEvent("download", { timeout }), control.click()]);
  await file.saveAs(path);
  await page.waitForFunction((message) => !document.querySelector("main").inert &&
    document.getElementById("message").textContent.includes(message), complete, { timeout });
}

function verifySaved(bytes, input, points) {
  assert.match(bytes.toString("ascii", 0, 8), /^REVISA\d{2}$/);
  const end = 12 + bytes.readUInt32BE(8);
  assert.ok(bytes.subarray(end).equals(input.original), "bytes do PDF de origem preservados");
  const { marks, findings } = JSON.parse(bytes.toString("utf8", 12, end));
  assert.equal(findings.length, input.initial.findings.length + 1);
  assert.equal(marks.length, input.initial.marks.length + 1);
  assert.deepEqual(marks.slice(0, -1), input.initial.marks, "geometria e vínculos preservados");
  assert.deepEqual(findings.slice(0, -1), input.initial.findings, "apontamentos anteriores preservados");
  assert.equal(findings.at(-1).comment, note);
  assert.equal(findings.at(-1).status, "Aberto");
  assert.equal(marks.at(-1).findingId, findings.at(-1).id);
  assert.equal(marks.at(-1).page, 2);
  assert.equal(marks.at(-1).kind, "Nota");
  for (const [i, fraction] of points.entries()) assert.ok(Math.abs(fraction - marks.at(-1).points[0][i]) < .005);
}

async function verifyPdf(path, input) {
  const output = await readFile(path);
  const pdf = await PDFDocument.load(output, { updateMetadata: false });
  assert.ok(pdf.getPageCount() > input.pages, "as folhas de origem e o relatório foram exportados");
  const [width, height] = input.fixture.dimensionsPt;
  assert.deepEqual(pdf.getPage(0).getSize(), { width, height });
  const text = execFileSync("pdftotext", ["-f", String(input.pages + 1), path, "-"], { encoding: "utf8", timeout: 25_000 });
  assert.ok(text.replace(/\s+/gu, " ").includes(note), "o relatório exportado inclui a última nota");
  assert.doesNotMatch(text, /Recorte indisponível/u, "o relatório não perdeu recortes da fixture");
  const found = Array.from(text.matchAll(/\bR-(\d+)\b/gu), (match) => Number(match[1]));
  assert.deepEqual(found, Array.from({ length: input.initial.findings.length + 1 }, (_, i) => i + 1),
    "o relatório mantém todos os apontamentos na ordem original");
  return output.length;
}

async function runSample({ input, mode, sample, serverUrl, folder, outputDir, environment }) {
  const name = `${input.id}-${mode}-${sample}`;
  const result = { sample, steps: {} };
  let launched, rss, browser, page, current = "inicio";
  const faults = [];
  async function step(label, work, inspectFeedback = true) {
    current = label;
    if (inspectFeedback) await page.evaluate(() => globalThis.__rvs30Probe.reset());
    const since = performance.now();
    await work();
    const ms = Math.round(performance.now() - since);
    await rss.sample();
    const feedback = inspectFeedback ? await page.evaluate(() => globalThis.__rvs30Probe.read()) : [];
    result.steps[label] = { ms, peakRssMiB: rss.peak(since), feedback };
  }

  try {
    launched = await chromium.launchServer({ executablePath, headless: true });
    rss = sampleBrowserRss(launched.process().pid);
    await rss.sample();
    browser = await chromium.connect(launched.wsEndpoint());
    environment.browser ??= browser.version();
    const context = await browser.newContext({ viewport, deviceScaleFactor: 1, acceptDownloads: true });
    page = await context.newPage();
    page.setDefaultTimeout(timeout);
    page.on("pageerror", (error) => faults.push(error.message));
    page.on("crash", () => faults.push("Renderizador encerrou inesperadamente."));
    await step("inicio", async () => {
      await page.goto(serverUrl, { waitUntil: "domcontentloaded" });
      await page.locator('#tool option[value="Nota"]').waitFor({ state: "attached" });
    }, false);
    await observeFeedback(page);
    const paired = mode === "par";

    await step("abertura", async () => {
      await open(page, "Abrir documento", input.input);
      await rendered(page, 1, input.title(1));
    });
    if (paired) await step("abrirComparacao", async () => {
      await open(page, "Comparar com outro PDF", input.revised);
      await page.waitForFunction((name) => document.getElementById("otherName").textContent === name, input.revised.name);
      await rendered(page, 1, input.title(1), true);
      await el(page, "comparison-mode").selectOption("paired");
    });

    let baseCanvas = await el(page, "pageCanvas").elementHandle();
    let otherCanvas = paired ? await el(page, "otherCanvas").elementHandle() : null;
    await step("zoom", async () => {
      await el(page, "zoom").selectOption(zoom);
      if (paired) await el(page, "other-zoom").selectOption(zoom);
      await Promise.all([changedCanvas(baseCanvas), ...(paired ? [changedCanvas(otherCanvas)] : [])]);
      await rendered(page, 1, input.title(1), paired);
    });
    baseCanvas = await el(page, "pageCanvas").elementHandle();
    otherCanvas = paired ? await el(page, "otherCanvas").elementHandle() : null;
    await step("trocarPagina", async () => {
      await button(page, "Próxima página").click();
      await Promise.all([changedCanvas(baseCanvas), ...(paired ? [changedCanvas(otherCanvas)] : [])]);
      await rendered(page, 2, input.title(2), paired);
    });

    await el(page, "tool").selectOption("Nota");
    const surface = await el(page, "marks").boundingBox();
    const pane = await el(page, "scroll").boundingBox();
    const left = Math.max(pane.x + 6, surface.x), top = Math.max(pane.y + 6, surface.y);
    const right = Math.min(pane.x + pane.width - 20, surface.x + surface.width);
    const bottom = Math.min(pane.y + pane.height - 20, surface.y + surface.height);
    assert.ok(right > left && bottom > top, "folha visível para a marcação");
    const x = left + .3 * (right - left), y = top + .3 * (bottom - top);
    await step("anotar", async () => {
      await page.mouse.click(x, y);
      await page.waitForFunction((expected) => document.getElementById("finding-count").textContent.includes(expected),
        `de ${input.initial.findings.length + 1} apontamento`);
      await el(page, "comment").fill(note);
      await el(page, "comment").press("Tab");
    });

    await el(page, "tool").selectOption("Ler");
    await el(page, "query").fill(input.marker);
    otherCanvas = paired ? await el(page, "otherCanvas").elementHandle() : null;
    await step("buscar", async () => {
      await button(page, "Buscar").click();
      await page.waitForFunction((expected) => document.getElementById("find-status").textContent === expected,
        `1 de 1 · página ${input.pages}`);
      if (paired && input.pages !== 2) await changedCanvas(otherCanvas);
      await rendered(page, input.pages, input.title(input.pages), paired);
    });
    const review = join(folder, name + ".revisa");
    await step("salvar", () => download(page, button(page, "Salvar revisão"), review, "Revisão salva"));
    current = "integridadeRevisa";
    verifySaved(await readFile(review), input, [(x - surface.x) / surface.width, (y - surface.y) / surface.height]);

    await step("previa", async () => {
      await button(page, "Exportar PDF comentado").click();
      await el(page, "export-summary").waitFor({ state: "visible" });
      assert.match(await el(page, "export-summary").innerText(), new RegExp(`^${input.initial.findings.length + 1} apontamento`));
    });
    const pdf = join(folder, name + ".pdf");
    await step("exportar", () => download(page, button(page, "Exportar"), pdf, "PDF comentado exportado"));
    result.peakRssMiB = rss.peak();
    current = "integridadePdf";
    assert.deepEqual(faults, [], "a sessão não apresentou erros ou encerramento inesperado");
    result.outputBytes = await verifyPdf(pdf, input);
    result.noFeedback = Object.entries(result.steps).filter(([name, step]) =>
      name !== "inicio" && step.ms >= 1000 && !step.feedback.length).map(([name]) => name);
    return result;
  } catch (error) {
    const screenshot = join(outputDir, `${name}-falha.png`);
    await page?.screenshot({ path: screenshot, timeout: 4_000 }).catch(() => {});
    return { ...result, interrupted: { step: current, error: String(error.message).split("\n")[0],
      state: await page?.locator("#message").textContent({ timeout: 2_000 }).catch(() => null), faults } };
  } finally {
    await rss?.stop();
    await browser?.close();
    await launched?.close();
  }
}

async function main() {
  if (values.help) {
    console.log("npm run bench:pdf -- [--samples 3] [--scenarios a1,a0,memoria,densa] [--modes solo,par] [--out caminho.json] [--baseline referência.json]");
    return;
  }
  if (process.platform !== "linux") throw Error("O benchmark de memória suporta Linux e usa ps para medir RSS.");
  const samples = Number(values.samples);
  assert.ok(Number.isInteger(samples) && samples > 0, "Informe --samples com um inteiro positivo.");
  const ids = options(values.scenarios, scenarioIds, "Cenários");
  const modes = options(values.modes, ["solo", "par"], "Modos");
  const out = resolve(values.out), outputDir = dirname(out);
  await mkdir(outputDir, { recursive: true });
  const index = await readFile("dist/index.html").catch(() => { throw Error("Execute npm run build antes do benchmark."); });
  const bundle = /<script type="module"[^>]+src="(\/assets\/[^"\s]+\.js)"/u.exec(index.toString("utf8"))?.[1];
  assert.ok(bundle, "dist/index.html deve referenciar o bundle do aplicativo");
  const ramMiB = Math.round(totalmem() / MiB);
  const result = { schema: 1, capturedAt: new Date().toISOString(),
    app: { version: JSON.parse(await readFile("package.json", "utf8")).version, commit: git("rev-parse", "HEAD"),
      sourceModified: Boolean(git("status", "--short", "--", ...appInputs)), bundleSha256: sha256(await readFile("dist" + bundle)) },
    environment: { platform: process.platform, arch: process.arch, kernel: release(), cpu: cpus()[0].model,
      parallelism: availableParallelism(), ramMiB, ramRoundedMiB: Math.round(ramMiB / 256) * 256,
      node: process.version, nodeMajor: Number(process.versions.node.split(".")[0]), viewport, deviceScaleFactor: 1 },
    results: [] };
  const fixtures = await makeFixtures(ids);
  const folder = await mkdtemp(join(tmpdir(), "rvs30-"));
  const server = await preview({ logLevel: "silent", preview: { host: "127.0.0.1", port: 0, strictPort: true } });
  const serverUrl = `http://127.0.0.1:${server.httpServer.address().port}/`;
  try {
    for (const input of fixtures) for (const mode of modes) {
      const item = { id: input.id, mode, fixture: input.fixture, samples: [] };
      result.results.push(item);
      for (let sample = 1; sample <= samples; sample++) {
        const measurement = await runSample({ input, mode, sample, serverUrl, folder, outputDir, environment: result.environment });
        item.samples.push(measurement);
        console.log(`${input.id}/${mode} #${sample}`, measurement.interrupted ?? {
          ms: Object.fromEntries(Object.entries(measurement.steps).map(([key, { ms }]) => [key, ms])),
          rssMiB: measurement.peakRssMiB,
        });
        if (measurement.interrupted) {
          await writeFile(out, JSON.stringify(result, null, 2) + "\n");
          throw Error(`Amostra interrompida em ${input.id}/${mode}: ${measurement.interrupted.step}. Veja ${out}.`);
        }
      }
      item.summary = summarize(item.samples);
    }
    await writeFile(out, JSON.stringify(result, null, 2) + "\n");
    if (values.baseline) {
      const problems = performanceRegressions(JSON.parse(await readFile(values.baseline, "utf8")), result);
      for (const { id, mode, samples } of result.results) for (const { sample, noFeedback } of samples) {
        for (const step of noFeedback) problems.push(`${id}/${mode} #${sample} ${step}: esperou 1 s ou mais sem indicação`);
      }
      if (problems.length) throw Error(`Orçamento excedido:\n${problems.join("\n")}`);
      console.log("Comparação concluída dentro dos limites de latência e RSS.");
    }
    console.log(`Medições em ${out}`);
  } finally {
    await server.close();
    await rm(folder, { recursive: true, force: true });
  }
}

await main().catch((error) => { console.error(error.message); process.exitCode = 1; });
