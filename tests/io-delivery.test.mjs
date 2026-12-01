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
