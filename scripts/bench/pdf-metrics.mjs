import { execFile } from "node:child_process";
import { promisify } from "node:util";

const ps = promisify(execFile);
const mib = (kib) => Math.round(kib / 1024 * 10) / 10;

export function processTreeRss(output, root) {
  const rows = output.trim().split(/\n/u).map((line) => line.trim().split(/\s+/u).map(Number));
  const children = new Map(), rss = new Map();
  for (const [pid, parent, kib] of rows) {
    if (!Number.isInteger(pid) || pid <= 0 || !Number.isFinite(kib)) continue;
    rss.set(pid, kib);
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent).push(pid);
  }
  if (!rss.has(root)) throw Error("O processo raiz do Chromium não está ativo.");
  const stack = [root], seen = new Set();
  let total = 0;
  while (stack.length) {
    const pid = stack.pop();
    if (seen.has(pid)) continue;
    seen.add(pid);
    total += rss.get(pid);
    stack.push(...(children.get(pid) ?? []));
  }
  return mib(total);
}

// RSS é uma soma conservadora dos processos vivos do browser, não PSS nem heap JS.
export function sampleBrowserRss(pid, interval = 150) {
  const history = [];
  let active, stopping = false, error;
  function sample() {
    if (stopping) return;
    if (!active) active = ps("ps", ["-axo", "pid=,ppid=,rss="], { timeout: 2_000 }).then(({ stdout }) => {
      history.push({ at: performance.now(), rss: processTreeRss(stdout, pid) });
    }).catch((cause) => { error = cause; }).finally(() => { active = null; });
    return active;
  }
  const timer = setInterval(sample, interval);
  return {
    sample,
    peak(since = 0) {
      if (error) throw error;
      const values = history.filter(({ at }) => at >= since).map(({ rss }) => rss);
      if (!values.length) throw Error("Etapa sem amostra de memória do Chromium.");
      return Math.max(...values);
    },
    async stop() {
      stopping = true;
      clearInterval(timer);
      await active;
    },
  };
}

export function summarize(samples) {
  const times = {}, rss = {};
  for (const name of Object.keys(samples[0].steps)) {
    const values = samples.map(({ steps }) => steps[name].ms).sort((a, b) => a - b);
    const middle = Math.floor(values.length / 2);
    times[name] = {
      medianMs: Math.round(values.length % 2 ? values[middle] : (values[middle - 1] + values[middle]) / 2),
      maxMs: Math.max(...values),
    };
    rss[name] = Math.max(...samples.map(({ steps }) => steps[name].peakRssMiB));
  }
  return { times, stepPeakRssMiB: rss, peakRssMiB: Math.max(...samples.map(({ peakRssMiB }) => peakRssMiB)) };
}

export const environmentKeys = ["platform", "arch", "cpu", "parallelism", "ramRoundedMiB", "browser", "nodeMajor", "viewport", "deviceScaleFactor"];
export const limits = { latencyFactor: 1.35, latencyFloorMs: 200, rssFactor: 1.20, rssFloorMiB: 64 };

export function performanceRegressions(reference, result) {
  if (result.schema !== reference.schema) throw Error("Esquemas de benchmark incompatíveis.");
  for (const key of environmentKeys) {
    if (JSON.stringify(reference.environment[key]) !== JSON.stringify(result.environment[key]))
      throw Error(`Ambientes incompatíveis (${key}). Gere uma referência nesta máquina e com o mesmo navegador.`);
  }
  const problems = [];
  for (const item of result.results) {
    const ref = reference.results.find(({ id, mode }) => item.id === id && item.mode === mode);
    if (!ref) throw Error(`Referência ausente para ${item.id}/${item.mode}.`);
    if (ref.fixture.inputSha256 !== item.fixture.inputSha256 || ref.fixture.comparedSha256 !== item.fixture.comparedSha256)
      throw Error(`Arquivos de teste diferentes para ${item.id}/${item.mode}.`);
    if (!ref.summary || !item.summary || item.samples.length !== ref.samples.length)
      throw Error(`Use o mesmo número de amostras concluídas para ${item.id}/${item.mode}.`);
    if (Object.keys(ref.summary.times).length !== Object.keys(item.summary.times).length)
      throw Error(`Sequências de medição diferentes para ${item.id}/${item.mode}.`);
    for (const [step, { medianMs }] of Object.entries(item.summary.times)) {
      const before = ref.summary.times[step]?.medianMs;
      if (!Number.isFinite(before)) throw Error(`Métrica ${step} ausente na referência.`);
      const budget = Math.ceil(Math.max(before * limits.latencyFactor, before + limits.latencyFloorMs));
      if (medianMs > budget) problems.push(`${item.id}/${item.mode} ${step}: ${medianMs} ms > ${budget} ms`);
    }
    const before = ref.summary.peakRssMiB;
    if (!Number.isFinite(before) || !Number.isFinite(item.summary.peakRssMiB))
      throw Error(`Pico RSS inválido para ${item.id}/${item.mode}.`);
    const budget = Math.ceil(Math.max(before * limits.rssFactor, before + limits.rssFloorMiB));
    if (item.summary.peakRssMiB > budget)
      problems.push(`${item.id}/${item.mode} pico RSS: ${item.summary.peakRssMiB} MiB > ${budget} MiB`);
  }
  return problems;
}
