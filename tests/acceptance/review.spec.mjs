import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import {
  arrow, cloud, createReviewPdfs, evidenceBox, memoryTitle, quotedLine, quoteRevised, sheetTitle,
} from "./pdf-fixture.mjs";

const reviewer = "Ana Revisora";
const designer = "Bruno Projetista";
const sheetComment = "Indicar a cota de ancoragem no corte B-B.";
const memoryComment = "A hipótese usa 1,20 e a tabela usa 1,25. Uniformizar o valor.";
const sheetReply = "A ancoragem de 250 mm consta na folha E-01 da R01.";
const memoryReply = "A hipótese passou a usar o coeficiente 1,25 na R01.";
const sheetDecision = "Conferi a cota de 250 mm no corte B-B da R01.";
const memoryDecision = "A hipótese e a tabela estão coerentes em 1,25.";
const anchorMark = [0.22, 0.50];

const control = (page, id) => page.locator(`#${id}`);
const button = (page, name) => page.getByRole("button", { name, exact: true });

async function openSession(browser, name, errors) {
  const context = await browser.newContext();
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(`${name}: ${error.message}`));
  await page.goto("/");
  const profile = control(page, "reviewer-profile");
  await expect(profile).toHaveText("Revisor · não definido");
  await profile.click();
  await page.getByRole("textbox", { name: "Nome do revisor" }).fill(name);
  await button(page, "Salvar nome").click();
  await expect(profile).toHaveText(`Revisor · ${name}`);
  return { context, page };
}

async function chooseFile(page, name, file) {
  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser"), button(page, name).click(),
  ]);
  await chooser.setFiles(file);
}

async function expectPage(page, number, heading) {
  await expect(control(page, "page")).toHaveValue(String(number));
  await expect(page.locator("#paper .textLayer")).toContainText(heading);
}

async function openDocument(page, file) {
  await chooseFile(page, "Abrir documento", file);
  await expect(control(page, "message")).toContainText("Documento aberto.");
  await expect(page.locator("main")).toHaveJSProperty("inert", false);
  await expectPage(page, 1, sheetTitle);
}

async function selectZoom(page, field, canvas, value) {
  const previous = await control(page, canvas).elementHandle();
  await control(page, field).selectOption(value);
  await previous.waitForElementState("hidden", { timeout: 8_000 });
}

async function dragOrClick(page, id, origins, target) {
  const surface = control(page, id);
  await surface.scrollIntoViewIfNeeded();
  const box = await surface.boundingBox();
  expect(box, `área de desenho ${id}`).not.toBeNull();
  const point = ([x, y]) => [box.x + box.width * x, box.y + box.height * y];
  if (!target) {
    await page.mouse.click(...point(origins));
    return;
  }
  await page.mouse.move(...point(origins));
  await page.mouse.down();
  await page.mouse.move(...point(target), { steps: 12 });
  await page.mouse.up();
}

async function selectQuote(page) {
  const words = page.locator("#paper .textLayer").getByText(quotedLine, { exact: true });
  await words.scrollIntoViewIfNeeded();
  const { x, y, width, height } = await words.boundingBox();
  const middle = y + height / 2;
  await page.mouse.move(x + 0.2, middle);
  await page.mouse.down();
  await page.mouse.move(x + width - 0.2, middle, { steps: 15 });
  await page.mouse.up();
  const action = button(page, "Comentar seleção de texto");
  await expect(action).toBeEnabled();
  await action.click();
  await expect(control(page, "quote-list")).toContainText(quotedLine);
}

async function setComment(page, text) {
  const input = page.getByRole("textbox", { name: "Comentário", exact: true });
  await input.fill(text);
  await input.press("Tab");
}

async function openFinding(page, number, comment) {
  const id = `R-0${number}`;
  await control(page, "list").getByRole("button", { name: new RegExp(`^${id} ·`) }).click();
  await expect(control(page, "itemTitle")).toContainText(id);
  if (comment) await expect(control(page, "comment")).toHaveValue(comment);
}

async function answer(page, number, comment, text) {
  await openFinding(page, number, comment);
  await expect(control(page, "status")).toHaveText("Aberto");
  await page.getByRole("textbox", { name: "Nova resposta" }).fill(text);
  await button(page, "Adicionar resposta").click();
  await expect(control(page, "status")).toHaveText("Respondido");
  await expect(control(page, "conversation-list")).toContainText(text);
}

async function download(page, operation, file, expectedName) {
  const [downloaded] = await Promise.all([page.waitForEvent("download", { timeout: 25_000 }), operation()]);
  expect(downloaded.suggestedFilename()).toBe(expectedName);
  await downloaded.saveAs(file);
  await expect(page.locator("main")).toHaveJSProperty("inert", false);
}

function saveReview(page, file) {
  return download(page, () => button(page, "Salvar revisão").click(), file, "pacote-r00.revisa");
}

// Lê o arquivo baixado sem recorrer ao leitor ou ao estado interno do app.
async function readReview(file, original) {
  const bytes = await readFile(file);
  const format = bytes.toString("ascii", 0, 8);
  expect(format).toMatch(/^REVISA\d{2}$/);
  const end = 12 + bytes.readUInt32BE(8);
  expect(end, "o cabeçalho define o início do PDF").toBeLessThan(bytes.length);
  expect(createHash("sha256").update(bytes.subarray(end)).digest("hex"), "PDF R00 preservado")
    .toBe(createHash("sha256").update(original.buffer).digest("hex"));
  return JSON.parse(bytes.toString("utf8", 12, end));
}

function expectPoints(actual, desired) {
  expect(actual).toHaveLength(desired.length);
  for (const [i, point] of desired.entries()) {
    for (const [j, value] of point.entries()) expect(actual[i][j]).toBeCloseTo(value, 2);
  }
}

async function pairPage(page, number, text) {
  await control(page, "pairing").locator("summary").click();
  await page.getByRole("spinbutton", { name: "Página comparada para parear" }).fill(String(number));
  await button(page, "Salvar par").click();
  await expect(control(page, "pair-list")).toContainText(text);
  await control(page, "pairing").locator("summary").click();
}

async function verify(page, decision) {
  await page.getByRole("textbox", { name: "Justificativa" }).fill(decision);
  await button(page, "Verificar com evidência").click();
  await expect(control(page, "status")).toHaveText("Verificado");
}

function pdfText(file, ...options) {
  return execFileSync("pdftotext", ["-layout", ...options, file, "-"], {
    encoding: "utf8", timeout: 12_000,
  }).replace(/\s+/gu, " ").trim();
}

function expectRedNear(file, [x, y]) {
  const image = execFileSync("pdftoppm", ["-f", "1", "-l", "1", "-r", "72", "-singlefile", file], {
    maxBuffer: 8 * 1024 * 1024, timeout: 12_000,
  });
  const header = /^P6\s+(\d+)\s+(\d+)\s+255\r?\n/.exec(image.toString("ascii", 0, 64));
  expect(header, "Poppler renderizou um PPM RGB").not.toBeNull();
  const [, w, h] = header;
  const width = Number(w), height = Number(h);
  const pixels = image.subarray(header[0].length);
  expect(pixels.length).toBe(width * height * 3);
  const ix = Math.round(x * width), iy = Math.round(y * height);
  let red = 0;
  for (let row = iy - 6; row <= iy + 6; row++) {
    for (let col = ix - 6; col <= ix + 6; col++) {
      const offset = 3 * (row * width + col);
      const r = pixels[offset], g = pixels[offset + 1], b = pixels[offset + 2];
      if (r > 125 && g < 130 && b < 125 && r > 1.45 * g) red++;
    }
  }
  expect(red, "traço vermelho da seta na posição esperada na prancha exportada").toBeGreaterThan(4);
}

test("a troca do .revisa mantém R-01 e R-02 até a devolutiva", async ({ browser }, testInfo) => {
  const { original, revised } = await createReviewPdfs();
  const sent = testInfo.outputPath("01-enviado.revisa");
  const answered = testInfo.outputPath("02-respondido.revisa");
  const checked = testInfo.outputPath("03-conferido.revisa");
  const annotated = testInfo.outputPath("04-comentado.pdf");
  const report = testInfo.outputPath("05-relatorio-filtrado.pdf");
  const errors = [];
  await writeFile(testInfo.outputPath(original.name), original.buffer);
  await writeFile(testInfo.outputPath(revised.name), revised.buffer);

  const initial = await test.step("Ana abre a R00 e agrupa seta e nuvem no R-01 da prancha", async () => {
    const session = await openSession(browser, reviewer, errors);
    const { page } = session;
    await openDocument(page, original);
    await selectZoom(page, "zoom", "pageCanvas", ".75");
    await control(page, "tool").selectOption("Seta");
    await expect(control(page, "mark-target")).toHaveValue("new");
    await dragOrClick(page, "marks", ...arrow);
    await setComment(page, sheetComment);
    await control(page, "tool").selectOption("Nuvem");
    await control(page, "mark-target").selectOption({ label: "Adicionar a R-01" });
    await dragOrClick(page, "marks", ...cloud);
    await expect(control(page, "group-summary")).toHaveText("R-01 · 2 marcas");
    await control(page, "tool").selectOption("Nota");
    await control(page, "mark-target").selectOption({ label: "Marca livre" });
    await dragOrClick(page, "marks", anchorMark);
    await expect(control(page, "group-summary")).toHaveText("Marca livre");
    return session;
  });

  const before = await test.step("Ana cita o coeficiente no R-02 e entrega o .revisa", async () => {
    const { page, context } = initial;
    await control(page, "tool").selectOption("Ler");
    await button(page, "Próxima página").click();
    await expectPage(page, 2, memoryTitle);
    await selectQuote(page);
    await setComment(page, memoryComment);
    await saveReview(page, sent);
    const review = await readReview(sent, original);
    expect(review.findings).toMatchObject([
      { id: 1, page: 1, status: "Aberto", author: reviewer, comment: sheetComment },
      { id: 2, page: 2, status: "Aberto", author: reviewer, comment: memoryComment },
    ]);
    expect(review.marks.map(({ findingId, kind, page }) => [findingId, kind, page])).toEqual([
      [1, "Seta", 1], [1, "Nuvem", 1], [null, "Nota", 1], [2, "Destaque", 2],
    ]);
    expectPoints(review.marks[0].points, arrow);
    expectPoints(review.marks[1].points, cloud);
    expect(review.marks[3].textAnchor.quote).toBe(quotedLine);
    expect(review.marks[3].textAnchor.rects).toHaveLength(1);
    await context.close();
    return review;
  });

  await test.step("Bruno reabre em outra sessão, responde e devolve o arquivo", async () => {
    const { page, context } = await openSession(browser, designer, errors);
    await openDocument(page, sent);
    await answer(page, 1, sheetComment, sheetReply);
    await expect(control(page, "group-summary")).toHaveText("R-01 · 2 marcas");
    await answer(page, 2, memoryComment, memoryReply);
    await expect(control(page, "quote-list")).toContainText(quotedLine);
    await saveReview(page, answered);
    const after = await readReview(answered, original);
    expect(after.marks, "vínculo, página, geometria e citação após o envio").toEqual(before.marks);
    for (const [i, reply] of [sheetReply, memoryReply].entries()) {
      expect(after.findings[i]).toMatchObject({
        id: before.findings[i].id,
        comment: before.findings[i].comment,
        author: reviewer,
        status: "Respondido",
        reply,
        replyAttribution: { author: designer },
      });
    }
    await context.close();
  });

  const final = await test.step("Ana compara a R01, pareia as folhas e registra a evidência", async () => {
    const session = await openSession(browser, reviewer, errors);
    const { page } = session;
    await openDocument(page, answered);
    await selectZoom(page, "zoom", "pageCanvas", ".75");
    await openFinding(page, 1, sheetComment);
    await expect(control(page, "conversation-list")).toContainText(sheetReply);
    await chooseFile(page, "Comparar com outro PDF", revised);
    await expect(control(page, "otherName")).toHaveText(revised.name);
    await expect(control(page, "other-page-label")).toHaveText("Rótulo CAPA");
    // A escala fixa evita um novo ajuste ao abrir e fechar os controles de pareamento.
    await selectZoom(page, "other-zoom", "otherCanvas", ".75");
    await pairPage(page, 2, "Origem p. 1 (E-01) · Comparada p. 2 (E-01)");
    await control(page, "comparison-mode").selectOption({ label: "Páginas pareadas" });
    await expect(control(page, "otherPage")).toHaveValue("2");
    await button(page, "Selecionar região").click();
    await expect(control(page, "evidence-description")).toContainText("Arraste sobre o detalhe.");
    await dragOrClick(page, "other-paper", ...evidenceBox);
    await expect(control(page, "evidence-description")).toContainText("Região selecionada");
    await verify(page, sheetDecision);

    await openFinding(page, 2, memoryComment);
    await expectPage(page, 2, memoryTitle);
    await pairPage(page, 3, "Origem p. 2 (MC-01) · Comparada p. 3 (MC-01)");
    await expect(control(page, "otherPage")).toHaveValue("3");
    await expect(control(page, "evidence-description")).toContainText("p. 3 · Página inteira");
    await verify(page, memoryDecision);
    await saveReview(page, checked);
    const review = await readReview(checked, original);
    expect(review.marks).toEqual(before.marks);
    const sha256 = createHash("sha256").update(revised.buffer).digest("hex");
    for (const [i, decision] of [sheetDecision, memoryDecision].entries()) {
      const item = review.findings[i];
      expect(item).toMatchObject({ id: i + 1, status: "Verificado", comment: before.findings[i].comment });
      const event = item.events.findLast(({ field }) => field === "status");
      expect(event).toMatchObject({ value: "Verificado", author: reviewer, reason: decision,
        evidence: { name: revised.name, sha256, page: i + 2 } });
      if (i === 0) expectPoints([event.evidence.region.slice(0, 2), event.evidence.region.slice(2)], evidenceBox);
      else expect(event.evidence.region).toBeNull();
    }
    return session;
  });

  await test.step("Ana gera o PDF comentado integral e um relatório avulso só do R-02", async () => {
    const { page, context } = final;
    await button(page, "Exportar PDF comentado").click();
    await expect(control(page, "export-summary")).toContainText("2 apontamentos · 4 marcas, 1 livre");
    await download(page, () => button(page, "Exportar").click(), annotated, "pacote-r00-comentado.pdf");
    await button(page, "Exportar relatório avulso").click();
    await control(page, "export-mode").selectOption({ label: "Devolutiva filtrada" });
    await control(page, "export-pages").fill("2");
    await control(page, "export-status").selectOption("Verificado");
    await expect(control(page, "export-summary")).toHaveText("1 apontamento · 1 marca, 0 livres");
    await download(page, () => button(page, "Exportar").click(), report, "pacote-r00-relatorio-filtrado.pdf");
    await context.close();
    expect(errors, "erros não tratados no navegador").toEqual([]);
  });

  await test.step("Poppler abre a devolutiva fora do editor e confere texto e geometria", async () => {
    const sheet = pdfText(annotated, "-f", "1", "-l", "1");
    const memory = pdfText(annotated, "-f", "2", "-l", "2");
    expect(sheet).toContain(sheetTitle);
    expect(sheet).toContain("Cota de ancoragem ausente");
    expect(memory).toContain(memoryTitle);
    expect(memory).toContain(quotedLine);
    expect(memory).not.toContain(quoteRevised);
    expectRedNear(annotated, arrow[1]);
    const complete = pdfText(annotated, "-f", "3");
    for (const text of ["R-01", "R-02", reviewer, designer, sheetReply, memoryReply,
      "Marcas livres", sheetDecision, memoryDecision]) expect(complete).toContain(text);
    const selected = pdfText(report);
    for (const text of ["R-02", quotedLine, memoryComment, memoryReply, "Verificado"])
      expect(selected).toContain(text);
    for (const text of ["R-01", sheetReply, sheetTitle, memoryTitle, "Marcas livres"])
      expect(selected).not.toContain(text);
  });
});
