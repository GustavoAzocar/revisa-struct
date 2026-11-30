import assert from "node:assert/strict";
import test from "node:test";
import { toolShortcut } from "../src/keyboard-tools.js";

const sheet = {};
const event = (key, extra = {}) => ({ key, target: sheet, ...extra });

test("as quatro teclas diretas funcionam com a folha em foco", () => {
  for (const [key, label] of [["l", "Ler"], ["v", "Selecionar"], ["s", "Seta"], ["d", "Destaque"]]) {
    assert.equal(toolShortcut(event(key), sheet), label);
  }
  assert.equal(toolShortcut(event("Enter"), sheet), undefined);
});

test("a seleção da folha não intercepta comandos reservados ou uma composição de texto", () => {
  for (const prop of ["ctrlKey", "metaKey", "shiftKey", "altKey", "isComposing", "defaultPrevented", "repeat"]) {
    assert.equal(toolShortcut(event("s", { [prop]: true }), sheet), undefined);
  }
});

test("teclas de ferramenta não disparam a partir de outro controle", () => {
  for (const name of ["comentário", "resposta", "busca", "seletor", "diálogo"]) {
    assert.equal(toolShortcut(event("d", { target: { name } }), sheet), undefined);
  }
});
