import assert from "node:assert/strict";
import test from "node:test";
import { filterFindings, findingAuthors, findingLocation } from "../src/finding-list.js";

const finding = (id, page, author, comment, status = "Aberto", reply = "") => ({
  id, page, author, comment, status, reply,
});
const list = [
  finding(70, 1, "Ana Luiza", "Conferir detalhe"),
  finding(21, 2, "", "Checar seção"),
  finding(7, 3, "Ana", "Confirmar ancoragem", "Respondido", "Conferência concluída"),
  finding(11, 1, "Ana", "Revisar viga"),
  finding(9, 1, "Lúcia", "Precisa de revisão"),
];
const marks = [
  { findingId: null, page: 1, points: [[0.5, 0.5]], textAnchor: { quote: "Nota livre" } },
  { findingId: 7, page: 2, points: [[0.5, 0.5], [0.75, 0.75]], textAnchor: { quote: "Coeficiente de dilatação" } },
  { findingId: 7, page: 3, points: [[0.125, 0.25], [0.375, 0.5]] },
];
const search = (filters) => filterFindings(list, marks, filters).map(({ id }) => id);

test("busca a referência exata e encontra comentário, resposta e autor sem acentos", () => {
  assert.deepEqual(search({ query: " R-07 " }), [7]);
  assert.deepEqual(search({ query: "r007 CONFERENCIA" }), [7]);
  assert.deepEqual(search({ query: "lucia revisao" }), [9]);
  assert.deepEqual(search({ query: "ancoragem concluida" }), [7]);
  assert.deepEqual(search({ query: "ana" }), [7, 11, 70]);
  assert.deepEqual(search({ query: "coeficiente dilatacao", page: 2 }), [7]);
  assert.deepEqual(search({ query: "nota livre" }), []);
});

test("combina autor exato, folha e situação e inclui as folhas do grupo", () => {
  const filter = { author: "Ana", page: 2, status: "Respondido" };
  assert.deepEqual(search(filter), [7]);
  assert.deepEqual(search({ author: "Ana", page: 1 }), [11]);
  assert.deepEqual(search({ ...filter, author: "Ana Luiza" }), []);
  assert.deepEqual(search({ ...filter, status: "Verificado" }), []);
  assert.deepEqual(search({ author: "" }), [21]);
  assert.deepEqual(findingAuthors(list), ["", "Ana", "Ana Luiza", "Lúcia"]);
});

test("ordena sem alterar os registros e deixa marcas livres fora da lista", () => {
  assert.deepEqual(search({ sort: "id" }), [7, 9, 11, 21, 70]);
  assert.deepEqual(search({ sort: "page" }), [9, 11, 70, 21, 7]);
  assert.deepEqual(search({ sort: "page", page: 2 }), [7, 21]);
  assert.deepEqual(list.map(({ id }) => id), [70, 21, 7, 11, 9]);
  assert.deepEqual(search({ page: 0 }), []);
});

test("centraliza uma marca na folha escolhida e recorre à geometria disponível", () => {
  const pending = list.find(({ id }) => id === 7);
  assert.deepEqual(findingLocation(pending, marks), { page: 3, point: [0.25, 0.375] });
  assert.deepEqual(findingLocation(pending, marks, 2), { page: 2, point: [0.625, 0.625] });
  assert.deepEqual(findingLocation(pending, marks.slice(0, 2)), { page: 2, point: [0.625, 0.625] });
  assert.deepEqual(findingLocation(pending, marks.slice(0, 1)), { page: 3, point: null });
});
