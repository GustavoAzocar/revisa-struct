import assert from "node:assert/strict";
import test from "node:test";
import { makeFixtures } from "../scripts/bench/pdf-fixtures.mjs";
import { performanceRegressions, processTreeRss, summarize } from "../scripts/bench/pdf-metrics.mjs";

test("RSS inclui a árvore do Chromium sem somar outros processos", () => {
  const output = "  1  0 4096\n 2 1 65476\n 3 2 2048\n 4 3 4096\n 5 2 1024\n 6 1 2048\n";
  assert.equal(processTreeRss(output, 3), 6);
  assert.throws(() => processTreeRss(output, 7), /processo raiz/u);
});

test("registra mediana, maior tempo e pico de memória observados", () => {
  const result = summarize([
    { steps: { abrir: { ms: 340, peakRssMiB: 100 } }, peakRssMiB: 201 },
    { steps: { abrir: { ms: 260, peakRssMiB: 80 } }, peakRssMiB: 225 },
  ]);
  assert.deepEqual(result, {
    times: { abrir: { medianMs: 300, maxMs: 340 } }, stepPeakRssMiB: { abrir: 100 }, peakRssMiB: 225,
  });
});

test("orçamento verifica medianas e RSS somente para amostras equivalentes", () => {
  const before = { schema: 1, environment: { cpu: "Máquina A", browser: "158.0" }, results: [{
    id: "a0", mode: "solo", fixture: { inputSha256: "entrada", comparedSha256: "comparada" },
    samples: [{}], summary: { times: { abrir: { medianMs: 500 } }, peakRssMiB: 800 },
  }] };
  const after = structuredClone(before);
  after.results[0].summary.times.abrir.medianMs = 700;
  after.results[0].summary.peakRssMiB = 960;
  assert.deepEqual(performanceRegressions(before, after), []);
  after.results[0].summary.times.abrir.medianMs = 701;
  after.results[0].summary.peakRssMiB = 961;
  assert.deepEqual(performanceRegressions(before, after), ["a0/solo abrir: 701 ms > 700 ms", "a0/solo pico RSS: 961 MiB > 960 MiB"]);
  after.results[0].fixture.inputSha256 = "outra";
  assert.throws(() => performanceRegressions(before, after), /Arquivos de teste diferentes/u);
  after.environment.cpu = "Máquina B";
  assert.throws(() => performanceRegressions(before, after), /Ambientes incompatíveis/u);
});

test("revisão densa e memória de controle usam PDFs determinísticos e idênticos", async () => {
  const [plain, dense] = await makeFixtures(["memoria", "densa"]);
  const [second] = await makeFixtures(["memoria"]);
  assert.deepEqual(plain.fixture, second.fixture);
  assert.equal(plain.fixture.sourceSha256, dense.fixture.sourceSha256);
  assert.equal(plain.fixture.comparedSha256, dense.fixture.comparedSha256);
  assert.equal(dense.fixture.findings, 200);
  assert.equal(dense.fixture.marks, 640);
  const offset = 12 + dense.input.buffer.readUInt32BE(8);
  assert.ok(dense.input.buffer.subarray(offset).equals(plain.input.buffer));
});
