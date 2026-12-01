import assert from "node:assert/strict";
import test from "node:test";
import { deliver } from "../src/io.js";

test("cancelar diálogo não invoca escrita e a gravação desktop envia os bytes ao comando atômico", async (t) => {
  const calls = [];
  let destination;
  globalThis.isTauri = true;
  globalThis.window = { __TAURI_INTERNALS__: {
    async invoke(command, args, options) {
      calls.push({ command, args, options });
      if (command === "plugin:dialog|save") return destination;
      if (command !== "save_atomic") throw Error("Comando de gravação inesperado.");
    },
  } };
  t.after(() => { delete globalThis.window; delete globalThis.isTauri; });
  const source = "C:\\Pranchas\\Estrutura – A1.pdf";
  const blob = new Blob(["revisão"]);
  assert.equal(await deliver(blob, "Estrutura.revisa", source), false);
  assert.equal(calls.length, 1);
  destination = "C:\\Saída\\Estrutura.revisa";
  assert.equal(await deliver(blob, "Estrutura.revisa", source), true);
  const { command, args, options: { headers } } = calls.at(-1);
  assert.equal(command, "save_atomic");
  assert.deepEqual(args, new Uint8Array(await blob.arrayBuffer()));
  assert.equal(decodeURIComponent(headers["revisa-destination"]), destination);
  assert.equal(decodeURIComponent(headers["revisa-source"]), source);
  assert.equal(headers["revisa-extension"], "revisa");
});

test("permite exportar kit e identifica o PDF original de uma revisão reaberta", async (t) => {
  const calls = [];
  const hash = "a".repeat(64);
  globalThis.isTauri = true;
  globalThis.window = { __TAURI_INTERNALS__: {
    async invoke(command, args, options) {
      calls.push({ command, args, options });
      if (command === "plugin:dialog|save") return "/tmp/" + args.options.defaultPath;
      if (command === "draft_fingerprint") return hash;
      if (command !== "save_atomic") throw Error("Comando de gravação inesperado.");
    },
  } };
  t.after(() => { delete globalThis.window; delete globalThis.isTauri; });
  const blob = new Blob(["arquivo"]);
  assert.equal(await deliver(blob, "RevisaStruct.revisakit"), true);
  let headers = calls.at(-1).options.headers;
  assert.equal(headers["revisa-extension"], "revisakit");
  assert.ok(!("revisa-source" in headers) && !("revisa-source-sha256" in headers));

  const origin = new Uint8Array([37, 80, 68, 70]);
  await deliver(blob, "devolutiva.pdf", undefined, origin);
  await deliver(blob, "relatorio.pdf", undefined, origin);
  const fingerprints = calls.filter(({ command }) => command === "draft_fingerprint");
  assert.deepEqual(fingerprints.map(({ args }) => args), [origin]);
  headers = calls.at(-1).options.headers;
  assert.equal(headers["revisa-source-sha256"], hash);
  assert.equal(headers["revisa-source-size"], "4");
  assert.ok(!("revisa-source" in headers));
});
